-- INNOVEXA.LMS announcement module repair
-- This migration is idempotent and can be run after database/schema.sql.

begin;

do $$ begin
  create type public.announcement_author_role as enum ('admin', 'teacher');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.announcement_scope as enum (
    'global', 'students_only', 'teachers_only', 'batch'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.announcement_category as enum (
    'holiday', 'urgent', 'general', 'class_update', 'exam'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.announcement_status as enum (
    'published', 'hidden', 'archived'
  );
exception when duplicate_object then null;
end $$;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  course_id uuid references public.courses(id) on delete cascade,
  audience_roles public.user_role[] not null default array['admin','teacher','student']::public.user_role[],
  published_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.announcements
  add column if not exists author_id uuid,
  add column if not exists author_role public.announcement_author_role,
  add column if not exists scope public.announcement_scope,
  add column if not exists batch_id uuid,
  add column if not exists category public.announcement_category,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists status public.announcement_status,
  add column if not exists expires_at timestamptz;

update public.announcements a
set author_id = coalesce(a.author_id, a.created_by),
    author_role = coalesce(
      a.author_role,
      case
        when p.role = 'teacher'::public.user_role then 'teacher'::public.announcement_author_role
        else 'admin'::public.announcement_author_role
      end
    ),
    scope = coalesce(
      a.scope,
      case
        when a.course_id is null then 'global'::public.announcement_scope
        else 'batch'::public.announcement_scope
      end
    ),
    batch_id = coalesce(a.batch_id, a.course_id),
    category = coalesce(a.category, 'general'::public.announcement_category),
    status = coalesce(
      a.status,
      case
        when a.published_at is not null then 'published'::public.announcement_status
        else 'hidden'::public.announcement_status
      end
    )
from public.profiles p
where p.id = a.created_by;

alter table public.announcements
  alter column author_id set not null,
  alter column author_role set not null,
  alter column scope set not null,
  alter column category set not null,
  alter column status set not null;

alter table public.announcements
  drop constraint if exists announcements_author_id_fkey,
  drop constraint if exists announcements_batch_id_fkey,
  drop constraint if exists announcements_scope_batch_check,
  drop constraint if exists announcements_author_role_check;

alter table public.announcements
  add constraint announcements_author_id_fkey
    foreign key (author_id) references public.profiles(id) on delete cascade,
  add constraint announcements_batch_id_fkey
    foreign key (batch_id) references public.courses(id) on delete cascade,
  add constraint announcements_scope_batch_check
    check (
      (scope = 'batch'::public.announcement_scope and batch_id is not null)
      or (scope <> 'batch'::public.announcement_scope and batch_id is null)
    ),
  add constraint announcements_author_role_check
    check (
      (author_role = 'admin'::public.announcement_author_role)
      or (author_role = 'teacher'::public.announcement_author_role)
    );

create index if not exists announcements_feed_idx
  on public.announcements(status, scope, batch_id, is_pinned desc, created_at desc)
  where status = 'published'::public.announcement_status;
create index if not exists announcements_author_idx
  on public.announcements(author_id, author_role, created_at desc);
create index if not exists announcements_category_idx
  on public.announcements(category, status, created_at desc);

create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create index if not exists announcement_reads_user_idx
  on public.announcement_reads(user_id, read_at desc);

create or replace function public.guard_announcement_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_role public.user_role;
begin
  if tg_op = 'UPDATE'
     and (
       new.author_id is distinct from old.author_id
       or new.author_role is distinct from old.author_role
     ) then
    raise exception 'Announcement author identity cannot be changed.'
      using errcode = '42501';
  end if;

  select p.role
    into profile_role
  from public.profiles p
  where p.id = new.author_id;

  if not found then
    raise exception 'Announcement author profile does not exist.'
      using errcode = 'P0002';
  end if;

  if (
    profile_role = 'admin'::public.user_role
    and new.author_role <> 'admin'::public.announcement_author_role
  ) or (
    profile_role = 'teacher'::public.user_role
    and new.author_role <> 'teacher'::public.announcement_author_role
  ) or (
    profile_role not in ('admin'::public.user_role, 'teacher'::public.user_role)
  ) then
    raise exception 'Announcement author role does not match the profile role.'
      using errcode = '42501';
  end if;

  if new.author_role = 'teacher'::public.announcement_author_role
     and new.scope <> 'batch'::public.announcement_scope then
    raise exception 'Teachers can only create batch announcements.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_announcement_author on public.announcements;
create trigger guard_announcement_author
before insert or update of author_id, author_role, scope on public.announcements
for each row execute function public.guard_announcement_author();

create or replace function public.sync_announcement_published_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'published'::public.announcement_status then
    if new.published_at is null then
      new.published_at = now();
    end if;
  else
    new.published_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_announcement_published_at on public.announcements;
create trigger sync_announcement_published_at
before insert or update of status, published_at on public.announcements
for each row execute function public.sync_announcement_published_at();

create or replace function public.set_announcements_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_announcements_updated_at on public.announcements;
create trigger set_announcements_updated_at
before update on public.announcements
for each row execute function public.set_announcements_updated_at();

alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;

drop policy if exists announcements_read_scoped on public.announcements;
drop policy if exists announcements_admin_insert on public.announcements;
drop policy if exists announcements_admin_update on public.announcements;
drop policy if exists announcements_admin_delete on public.announcements;
drop policy if exists announcements_teacher_create on public.announcements;
drop policy if exists announcements_teacher_update on public.announcements;
drop policy if exists announcements_teacher_delete on public.announcements;

create policy announcements_read_scoped on public.announcements
for select to authenticated
using (
  public.is_approved_admin()
  or (
    status = 'published'::public.announcement_status
    and (expires_at is null or expires_at > now())
    and (
      (
        author_role = 'admin'::public.announcement_author_role
        and (
          scope = 'global'::public.announcement_scope
          or (
            scope = 'teachers_only'::public.announcement_scope
            and exists (
              select 1
              from public.profiles p
              where p.id = (select auth.uid())
                and p.role = 'teacher'::public.user_role
                and p.approval_status = 'approved'::public.approval_status
            )
          )
          or (
            scope = 'students_only'::public.announcement_scope
            and exists (
              select 1
              from public.profiles p
              where p.id = (select auth.uid())
                and p.role = 'student'::public.user_role
                and p.approval_status = 'approved'::public.approval_status
            )
          )
          or (
            scope = 'batch'::public.announcement_scope
            and (
              public.is_approved_student_for(batch_id)
              or public.is_approved_teacher_for(batch_id)
            )
          )
        )
      )
      or (
        author_role = 'teacher'::public.announcement_author_role
        and scope = 'batch'::public.announcement_scope
        and (
          (
            author_id = (select auth.uid())
            and public.is_approved_teacher_for(batch_id)
          )
          or public.is_approved_student_for(batch_id)
        )
      )
    )
  )
);

create policy announcements_admin_insert on public.announcements
for insert to authenticated
with check (
  public.is_approved_admin()
  and author_id = (select auth.uid())
  and author_role = 'admin'::public.announcement_author_role
);

create policy announcements_admin_update on public.announcements
for update to authenticated
using (public.is_approved_admin())
with check (
  public.is_approved_admin()
  and author_id is not null
  and author_role in (
    'admin'::public.announcement_author_role,
    'teacher'::public.announcement_author_role
  )
);

create policy announcements_admin_delete on public.announcements
for delete to authenticated
using (public.is_approved_admin());

create policy announcements_teacher_create on public.announcements
for insert to authenticated
with check (
  author_id = (select auth.uid())
  and author_role = 'teacher'::public.announcement_author_role
  and scope = 'batch'::public.announcement_scope
  and batch_id is not null
  and public.is_approved_teacher_for(batch_id)
);

create policy announcements_teacher_update on public.announcements
for update to authenticated
using (
  author_id = (select auth.uid())
  and author_role = 'teacher'::public.announcement_author_role
  and scope = 'batch'::public.announcement_scope
  and public.is_approved_teacher_for(batch_id)
)
with check (
  author_id = (select auth.uid())
  and author_role = 'teacher'::public.announcement_author_role
  and scope = 'batch'::public.announcement_scope
  and batch_id is not null
  and public.is_approved_teacher_for(batch_id)
);

create policy announcements_teacher_delete on public.announcements
for delete to authenticated
using (
  author_id = (select auth.uid())
  and author_role = 'teacher'::public.announcement_author_role
  and scope = 'batch'::public.announcement_scope
  and public.is_approved_teacher_for(batch_id)
);

drop policy if exists announcement_reads_read_own on public.announcement_reads;
drop policy if exists announcement_reads_manage_own on public.announcement_reads;
drop policy if exists announcement_reads_admin_read on public.announcement_reads;

create policy announcement_reads_read_own on public.announcement_reads
for select to authenticated
using (user_id = (select auth.uid()));

create policy announcement_reads_manage_own on public.announcement_reads
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.announcements a
    where a.id = announcement_id
  )
);

create policy announcement_reads_admin_read on public.announcement_reads
for select to authenticated
using (public.is_approved_admin());

grant select, insert, update, delete on public.announcements to authenticated;
grant select, insert, update, delete on public.announcement_reads to authenticated;

commit;
