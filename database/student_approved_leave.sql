-- INNOVEXA.LMS approved Student leave and attendance integration.
-- Run after database/attendance_schema.sql and database/fix_profiles_rls_recursion.sql.

begin;

create extension if not exists btree_gist;

create table if not exists public.student_leaves (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  leave_type text not null check (leave_type in ('sick', 'personal', 'emergency', 'other')),
  reason text not null check (char_length(trim(reason)) between 2 and 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text check (review_note is null or char_length(trim(review_note)) <= 1000),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_leaves_date_range_check check (end_date >= start_date),
  constraint student_leaves_review_metadata_check check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
  )
);

create index if not exists student_leaves_student_dates_idx
  on public.student_leaves (student_id, start_date, end_date);
create index if not exists student_leaves_status_dates_idx
  on public.student_leaves (status, start_date, end_date);

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.student_leaves'::regclass
      and conname = 'student_leaves_no_overlapping_active'
  ) then
    alter table public.student_leaves
      add constraint student_leaves_no_overlapping_active
      exclude using gist (
        student_id with =,
        (daterange(start_date, end_date + 1, '[)')) with &&
      )
      where (status in ('pending', 'approved'));
  end if;
end;
$$;

drop trigger if exists student_leaves_set_updated_at on public.student_leaves;
create trigger student_leaves_set_updated_at
before update on public.student_leaves
for each row execute function public.set_updated_at();

do $$
declare
  status_constraint record;
begin
  for status_constraint in
    select conname
    from pg_catalog.pg_constraint
    where conrelid = 'public.student_attendance'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute pg_catalog.format(
      'alter table public.student_attendance drop constraint %I',
      status_constraint.conname
    );
  end loop;
end;
$$;

alter table public.student_attendance
  drop constraint if exists student_attendance_status_check;

alter table public.student_attendance
  add constraint student_attendance_status_check
    check (status in ('present', 'absent', 'late', 'excused', 'leave'));

create or replace function public.is_approved_student()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles student
    where student.id = (select auth.uid())
      and student.role = 'student'::public.user_role
      and student.approval_status = 'approved'::public.approval_status
  );
$$;

create or replace function public.enforce_approved_student_leave_attendance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform leave_request.id
  from public.student_leaves leave_request
  where leave_request.student_id = new.student_id
    and leave_request.status in ('pending', 'approved')
    and new.attendance_date between leave_request.start_date and leave_request.end_date
  for share;

  if exists (
    select 1
    from public.student_leaves leave_request
    where leave_request.student_id = new.student_id
      and leave_request.status = 'approved'
      and new.attendance_date between leave_request.start_date and leave_request.end_date
  ) then
    new.status := 'leave';
  elsif new.status = 'leave' then
    raise exception 'Leave attendance can only be recorded for an approved Student leave.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists student_attendance_enforce_approved_leave on public.student_attendance;
create trigger student_attendance_enforce_approved_leave
before insert or update of student_id, attendance_date, status
on public.student_attendance
for each row execute function public.enforce_approved_student_leave_attendance();

create or replace function public.review_student_leave(
  p_leave_id uuid,
  p_decision text,
  p_review_note text default null
)
returns public.student_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  leave_request public.student_leaves%rowtype;
  saved_request public.student_leaves%rowtype;
  normalized_note text := nullif(trim(p_review_note), '');
begin
  if actor_id is null
     or (not public.is_approved_admin()
         and not exists (
           select 1
           from public.student_leaves request_row
           where request_row.id = p_leave_id
             and public.is_approved_teacher_for_student_profile(request_row.student_id)
         )) then
    raise exception 'Only an Admin or a Teacher assigned to this Student can review this request.'
      using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Choose approve or reject for this leave request.'
      using errcode = '22023';
  end if;
  if p_review_note is not null and char_length(trim(p_review_note)) > 1000 then
    raise exception 'Review notes must be 1000 characters or fewer.'
      using errcode = '22023';
  end if;

  select request_row.*
    into leave_request
  from public.student_leaves request_row
  where request_row.id = p_leave_id
  for update;

  if not found then
    raise exception 'The Student leave request was not found.'
      using errcode = 'P0002';
  end if;
  if leave_request.status <> 'pending' then
    raise exception 'This leave request has already been reviewed.'
      using errcode = '22023';
  end if;
  if not public.is_approved_admin()
     and not public.is_approved_teacher_for_student_profile(leave_request.student_id) then
    raise exception 'This Student is not enrolled in a course assigned to you.'
      using errcode = '42501';
  end if;

  update public.student_leaves request_row
  set status = p_decision,
      review_note = normalized_note,
      reviewed_by = actor_id,
      reviewed_at = now()
  where request_row.id = p_leave_id
  returning * into saved_request;

  if p_decision = 'approved' then
    insert into public.student_attendance (
      course_id,
      student_id,
      attendance_date,
      status,
      note,
      marked_by
    )
    select
      enrollment.course_id,
      leave_request.student_id,
      days.leave_day::date,
      'leave',
      'Approved Student leave',
      actor_id
    from public.enrollments enrollment
    cross join pg_catalog.generate_series(
      leave_request.start_date::timestamp,
      leave_request.end_date::timestamp,
      interval '1 day'
    ) as days(leave_day)
    where enrollment.student_id = leave_request.student_id
      and enrollment.status = 'approved'::public.enrollment_status
    on conflict (course_id, student_id, attendance_date)
    do update set
      status = 'leave',
      note = coalesce(public.student_attendance.note, excluded.note),
      marked_by = excluded.marked_by;
  end if;

  return saved_request;
end;
$$;

create or replace view public.student_attendance_summary
with (security_invoker = true)
as
with course_totals as (
  select
    attendance.student_id,
    attendance.course_id,
    course.title as course_title,
    count(*)::integer as total_classes,
    count(*) filter (where attendance.status = 'present')::integer as present_count,
    count(*) filter (where attendance.status = 'late')::integer as late_count,
    count(*) filter (where attendance.status = 'absent')::integer as absent_count,
    count(*) filter (
      where attendance.status = 'leave'
        or exists (
          select 1
          from public.student_leaves leave_request
          where leave_request.student_id = attendance.student_id
            and leave_request.status = 'approved'
            and attendance.attendance_date between leave_request.start_date and leave_request.end_date
        )
    )::integer as approved_leave_days
  from public.student_attendance attendance
  join public.courses course on course.id = attendance.course_id
  group by attendance.student_id, attendance.course_id, course.title
),
all_course_totals as (
  select
    totals.student_id,
    null::uuid as course_id,
    'Overall'::text as course_title,
    sum(totals.total_classes)::integer as total_classes,
    sum(totals.present_count)::integer as present_count,
    sum(totals.late_count)::integer as late_count,
    sum(totals.absent_count)::integer as absent_count,
    sum(totals.approved_leave_days)::integer as approved_leave_days
  from course_totals totals
  group by totals.student_id
),
all_totals as (
  select * from course_totals
  union all
  select * from all_course_totals
)
select
  totals.student_id,
  student.full_name as student_name,
  student.unique_code as student_unique_code,
  totals.course_id,
  totals.course_title,
  totals.total_classes,
  totals.present_count,
  totals.late_count,
  totals.absent_count,
  totals.approved_leave_days,
  round(
    100.0 * (totals.present_count + totals.late_count)
    / nullif(totals.total_classes - totals.approved_leave_days, 0),
    2
  ) as attendance_percentage
from all_totals totals
join public.profiles student on student.id = totals.student_id;

alter table public.student_leaves enable row level security;

drop policy if exists student_leaves_student_read_own on public.student_leaves;
create policy student_leaves_student_read_own on public.student_leaves
for select to authenticated
using (
  student_id = (select auth.uid())
  and (select public.is_approved_student())
);

drop policy if exists student_leaves_student_insert_pending on public.student_leaves;
create policy student_leaves_student_insert_pending on public.student_leaves
for insert to authenticated
with check (
  student_id = (select auth.uid())
  and status = 'pending'
  and review_note is null
  and reviewed_by is null
  and reviewed_at is null
  and (select public.is_approved_student())
);

drop policy if exists student_leaves_admin_read on public.student_leaves;
create policy student_leaves_admin_read on public.student_leaves
for select to authenticated
using ((select public.is_approved_admin()));

drop policy if exists student_leaves_assigned_teacher_read on public.student_leaves;
create policy student_leaves_assigned_teacher_read on public.student_leaves
for select to authenticated
using ((select public.is_approved_teacher_for_student_profile(student_id)));

revoke all on table public.student_leaves from public, anon, authenticated;
grant select on table public.student_leaves to authenticated;
grant insert (student_id, start_date, end_date, leave_type, reason)
  on table public.student_leaves to authenticated;
grant select on public.student_attendance_summary to authenticated;

revoke execute on function public.is_approved_student() from public, anon;
grant execute on function public.is_approved_student() to authenticated;
revoke execute on function public.enforce_approved_student_leave_attendance() from public, anon;
revoke execute on function public.review_student_leave(uuid, text, text) from public, anon;
grant execute on function public.review_student_leave(uuid, text, text) to authenticated;

commit;
