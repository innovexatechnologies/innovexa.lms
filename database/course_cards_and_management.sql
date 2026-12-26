-- INNOVEXA.LMS course cards and catalog validation.
-- Run after database/schema.sql and database/lms_management_schema.sql.
-- This migration is additive and does not create a course_teachers table.

begin;

create sequence if not exists public.student_code_seq start with 1;
create sequence if not exists public.teacher_code_seq start with 1;

alter table public.profiles
  add column if not exists unique_code text;

create unique index if not exists profiles_unique_code_unique_idx
  on public.profiles (unique_code);

create or replace function public.assign_unique_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_value bigint;
begin
  if tg_op = 'UPDATE' and old.unique_code is not null then
    if new.unique_code is distinct from old.unique_code then
      raise exception 'A user unique code cannot be changed.'
        using errcode = '23514';
    end if;
    if new.role is distinct from old.role then
      raise exception 'A user role cannot be changed after a unique code is assigned.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  new.unique_code := null;
  if new.approval_status = 'approved'::public.approval_status then
    if new.role = 'student'::public.user_role then
      next_value := nextval('public.student_code_seq'::regclass);
      new.unique_code := 'INX-STU-' ||
        lpad(next_value::text, greatest(4, char_length(next_value::text)), '0');
    elsif new.role = 'teacher'::public.user_role then
      next_value := nextval('public.teacher_code_seq'::regclass);
      new.unique_code := 'INX-TCH-' ||
        lpad(next_value::text, greatest(4, char_length(next_value::text)), '0');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_assign_unique_code on public.profiles;
create trigger trg_assign_unique_code
before insert or update on public.profiles
for each row execute function public.assign_unique_code();

do $$
declare
  max_code bigint;
  sequence_value bigint;
  sequence_called boolean;
  profile_record record;
begin
  select coalesce(max(substring(unique_code from '^INX-STU-([0-9]+)$')::bigint), 0)
    into max_code
    from public.profiles
    where unique_code ~ '^INX-STU-[0-9]+$';
  select last_value, is_called into sequence_value, sequence_called
    from public.student_code_seq;
  if max_code > 0 and (not sequence_called or sequence_value < max_code) then
    perform setval('public.student_code_seq'::regclass, max_code, true);
  end if;

  select coalesce(max(substring(unique_code from '^INX-TCH-([0-9]+)$')::bigint), 0)
    into max_code
    from public.profiles
    where unique_code ~ '^INX-TCH-[0-9]+$';
  select last_value, is_called into sequence_value, sequence_called
    from public.teacher_code_seq;
  if max_code > 0 and (not sequence_called or sequence_value < max_code) then
    perform setval('public.teacher_code_seq'::regclass, max_code, true);
  end if;

  for profile_record in
    select id
    from public.profiles
    where approval_status = 'approved'::public.approval_status
      and role in ('student'::public.user_role, 'teacher'::public.user_role)
      and unique_code is null
    order by role, created_at, id
  loop
    update public.profiles p
    set approval_status = p.approval_status
    where p.id = profile_record.id;
  end loop;
end;
$$;

alter table public.courses
  add column if not exists teacher_id uuid,
  add column if not exists short_description text,
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists duration_months integer,
  add column if not exists course_card_validated boolean not null default false;

alter table public.courses
  drop constraint if exists courses_teacher_id_fkey;
alter table public.courses
  add constraint courses_teacher_id_fkey
  foreign key (teacher_id) references public.profiles(id) on delete set null;

create index if not exists courses_teacher_id_idx
  on public.courses (teacher_id);
create index if not exists courses_category_status_idx
  on public.courses (category_id, status);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'uq_enrollments_student_course'
      and conrelid = 'public.enrollments'::regclass
  ) then
    if to_regclass('public.uq_enrollments_student_course') is not null then
      alter table public.enrollments
        add constraint uq_enrollments_student_course
        unique using index uq_enrollments_student_course;
    else
      alter table public.enrollments
        add constraint uq_enrollments_student_course
        unique (student_id, course_id);
    end if;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'courses_title_length_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_title_length_check
      check (
        not course_card_validated
        or char_length(btrim(title)) between 5 and 60
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'courses_short_description_length_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_short_description_length_check
      check (
        not course_card_validated
        or coalesce(char_length(btrim(short_description)), 0) between 40 and 160
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'courses_date_range_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_date_range_check
      check (start_date is null or end_date is null or end_date >= start_date);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'courses_duration_months_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_duration_months_check
      check (duration_months is null or duration_months >= 0);
  end if;
end;
$$;

create or replace function public.prepare_course_card_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  validate_card boolean := false;
begin
  if tg_op = 'INSERT' then
    validate_card := true;
  else
    validate_card :=
      old.course_card_validated
      or new.title is distinct from old.title
      or new.short_description is distinct from old.short_description
      or new.description is distinct from old.description
      or new.thumbnail_path is distinct from old.thumbnail_path
      or new.duration_hours is distinct from old.duration_hours
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or (
        new.status = 'published'::public.course_status
        and old.status is distinct from new.status
      );
  end if;

  if new.start_date is not null
    and new.end_date is not null
    and new.end_date < new.start_date then
    raise exception 'Course end date must be on or after the start date.'
      using errcode = '23514', constraint = 'courses_date_range_check';
  end if;

  if new.start_date is not null and new.end_date is not null then
    new.duration_months := round(
      (new.end_date - new.start_date)::numeric / (365.2425::numeric / 12)
    )::integer;
  else
    new.duration_months := null;
  end if;

  if validate_card then
    if char_length(btrim(new.title)) not between 5 and 60 then
      raise exception 'Course title must be between 5 and 60 characters.'
        using errcode = '23514', constraint = 'courses_title_length_check';
    end if;
    if (tg_op = 'INSERT' or new.description is distinct from old.description)
      and char_length(coalesce(new.description, '')) > 1000 then
      raise exception 'Course details must be 1000 characters or fewer.'
        using errcode = '23514', constraint = 'courses_description_length_check';
    end if;
    if coalesce(char_length(btrim(new.short_description)), 0) not between 40 and 160 then
      raise exception 'Short description must be between 40 and 160 characters.'
        using errcode = '23514', constraint = 'courses_short_description_length_check';
    end if;
    new.course_card_validated := true;
  else
    new.course_card_validated := old.course_card_validated;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_prepare_course_card_fields on public.courses;
create trigger trg_prepare_course_card_fields
before insert or update on public.courses
for each row execute function public.prepare_course_card_fields();

-- Existing rows remain readable, but new rows and edited/published card content
-- must satisfy the length checks. This avoids blocking unrelated updates to
-- older catalog entries while requiring valid content before new publication.

drop policy if exists enrollments_read_scoped on public.enrollments;
create policy enrollments_read_scoped on public.enrollments
for select to authenticated
using (
  (
    student_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'::public.user_role
        and p.approval_status = 'approved'::public.approval_status
    )
  )
  or (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
);

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'course-thumbnails',
  'course-thumbnails',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists course_thumbnails_public_read on storage.objects;

drop policy if exists course_thumbnails_admin_upload on storage.objects;
create policy course_thumbnails_admin_upload on storage.objects
for insert to authenticated
with check (
  bucket_id = 'course-thumbnails'
  and (select public.is_approved_admin())
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists course_thumbnails_admin_delete on storage.objects;
create policy course_thumbnails_admin_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'course-thumbnails'
  and (select public.is_approved_admin())
);

commit;

-- RLS/access notes:
-- * Admin course management remains governed by courses_admin_manage.
-- * Teachers can read/manage only courses where courses.teacher_id = auth.uid().
-- * Students see only published catalog rows; course content remains gated by
--   approved enrollments through the existing course-scoped policies.
-- * Student My Courses is loaded only from approved enrollment rows. This
--   migration also lets a student read their own pending/rejected request state.
-- * Thumbnail files are publicly fetchable because course-card imagery is
--   non-sensitive; no bucket-listing SELECT policy is granted. Only approved
--   Admins can upload, and upload paths start with their profile ID.
-- * No course_teachers junction table is created.
