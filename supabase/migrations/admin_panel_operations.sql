-- Admin calendar and notification workflows.
-- Run after database/schema.sql and the assessments module migration.

alter table public.calendar_events enable row level security;
alter table public.notifications enable row level security;
alter table public.institute_settings enable row level security;

alter table public.notifications
  add column if not exists created_by uuid
    references public.profiles(id) on delete set null;

create index if not exists calendar_events_course_starts_idx
  on public.calendar_events(course_id, starts_at);
create index if not exists notifications_created_by_created_idx
  on public.notifications(created_by, created_at desc);

drop policy if exists notifications_admin_read on public.notifications;
create policy notifications_admin_read on public.notifications
for select to authenticated
using (public.is_approved_admin());

drop policy if exists notifications_admin_insert on public.notifications;
create policy notifications_admin_insert on public.notifications
for insert to authenticated
with check (public.is_approved_admin());

drop policy if exists notifications_admin_delete on public.notifications;
create policy notifications_admin_delete on public.notifications
for delete to authenticated
using (public.is_approved_admin());

create or replace function public.send_admin_notification(
  p_title text,
  p_body text,
  p_audience text,
  p_link_path text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient_roles public.user_role[];
  inserted_count integer;
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can send notifications.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_title), '') is null
     or char_length(trim(p_title)) > 180 then
    raise exception 'A title between 1 and 180 characters is required.'
      using errcode = '22023';
  end if;
  if nullif(trim(p_body), '') is null
     or char_length(trim(p_body)) > 20000 then
    raise exception 'A message between 1 and 20000 characters is required.'
      using errcode = '22023';
  end if;

  if p_audience = 'student' then
    recipient_roles := array['student'::public.user_role];
  elsif p_audience = 'teacher' then
    recipient_roles := array['teacher'::public.user_role];
  elsif p_audience = 'all' then
    recipient_roles := array[
      'student'::public.user_role,
      'teacher'::public.user_role
    ];
  else
    raise exception 'Choose students, teachers, or all approved learners and teachers.'
      using errcode = '22023';
  end if;

  if p_link_path is not null
     and (
       left(trim(p_link_path), 1) <> '/'
       or left(trim(p_link_path), 2) = '//'
       or char_length(trim(p_link_path)) > 500
     ) then
    raise exception 'Notification links must be relative paths within the application.'
      using errcode = '22023';
  end if;

  insert into public.notifications (
    recipient_id,
    title,
    body,
    link_path,
    created_by
  )
  select
    p.id,
    trim(p_title),
    trim(p_body),
    nullif(trim(p_link_path), ''),
    (select auth.uid())
  from public.profiles p
  where p.role = any(recipient_roles)
    and p.approval_status = 'approved'::public.approval_status;

  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    raise exception 'There are no approved recipients for this audience.'
      using errcode = 'P0001';
  end if;

  return inserted_count;
end;
$$;

revoke execute on function public.send_admin_notification(text, text, text, text)
  from public, anon;
grant execute on function public.send_admin_notification(text, text, text, text)
  to authenticated;
