-- INNOVEXA.LMS attendance schema.
-- Run after database/schema.sql and database/lms_management_schema.sql.

create table if not exists public.student_attendance (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  attendance_date date not null,
  status text not null check (status in ('present', 'absent', 'late', 'excused')),
  note text check (note is null or char_length(note) <= 500),
  marked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_attendance_course_student_date_key
    unique (course_id, student_id, attendance_date)
);

create table if not exists public.teacher_attendance (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  attendance_date date not null,
  status text not null check (status in ('present', 'absent', 'late', 'leave')),
  note text check (note is null or char_length(note) <= 500),
  marked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teacher_attendance_teacher_date_key
    unique (teacher_id, attendance_date)
);

create index if not exists student_attendance_course_date_idx
  on public.student_attendance (course_id, attendance_date);
create index if not exists student_attendance_student_date_idx
  on public.student_attendance (student_id, attendance_date desc);
create index if not exists student_attendance_date_status_idx
  on public.student_attendance (attendance_date, status);
create index if not exists teacher_attendance_date_status_idx
  on public.teacher_attendance (attendance_date, status);

drop trigger if exists student_attendance_set_updated_at on public.student_attendance;
create trigger student_attendance_set_updated_at
before update on public.student_attendance
for each row execute function public.set_updated_at();

drop trigger if exists teacher_attendance_set_updated_at on public.teacher_attendance;
create trigger teacher_attendance_set_updated_at
before update on public.teacher_attendance
for each row execute function public.set_updated_at();

alter table public.student_attendance enable row level security;
alter table public.teacher_attendance enable row level security;

drop policy if exists student_attendance_admin_manage on public.student_attendance;
create policy student_attendance_admin_manage on public.student_attendance
for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists student_attendance_student_read_own on public.student_attendance;
create policy student_attendance_student_read_own on public.student_attendance
for select to authenticated
using (
  student_id = (select auth.uid())
  and (select public.is_approved_student_for(course_id))
);

drop policy if exists student_attendance_teacher_read_assigned on public.student_attendance;
create policy student_attendance_teacher_read_assigned on public.student_attendance
for select to authenticated
using (
  (select public.is_approved_teacher_for(course_id))
  and exists (
    select 1
    from public.enrollments e
    where e.course_id = student_attendance.course_id
      and e.student_id = student_attendance.student_id
      and e.status = 'approved'::public.enrollment_status
  )
);

drop policy if exists student_attendance_teacher_insert_recent on public.student_attendance;
create policy student_attendance_teacher_insert_recent on public.student_attendance
for insert to authenticated
with check (
  marked_by = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
  and attendance_date between ((now() at time zone 'UTC')::date - 1)
                           and (now() at time zone 'UTC')::date
  and exists (
    select 1
    from public.enrollments e
    where e.course_id = student_attendance.course_id
      and e.student_id = student_attendance.student_id
      and e.status = 'approved'::public.enrollment_status
  )
);

drop policy if exists student_attendance_teacher_update_recent on public.student_attendance;
create policy student_attendance_teacher_update_recent on public.student_attendance
for update to authenticated
using (
  (select public.is_approved_teacher_for(course_id))
  and attendance_date between ((now() at time zone 'UTC')::date - 1)
                           and (now() at time zone 'UTC')::date
  and exists (
    select 1
    from public.enrollments e
    where e.course_id = student_attendance.course_id
      and e.student_id = student_attendance.student_id
      and e.status = 'approved'::public.enrollment_status
  )
)
with check (
  marked_by = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
  and attendance_date between ((now() at time zone 'UTC')::date - 1)
                           and (now() at time zone 'UTC')::date
  and exists (
    select 1
    from public.enrollments e
    where e.course_id = student_attendance.course_id
      and e.student_id = student_attendance.student_id
      and e.status = 'approved'::public.enrollment_status
  )
);

drop policy if exists teacher_attendance_admin_manage on public.teacher_attendance;
create policy teacher_attendance_admin_manage on public.teacher_attendance
for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists teacher_attendance_teacher_read_own on public.teacher_attendance;
create policy teacher_attendance_teacher_read_own on public.teacher_attendance
for select to authenticated
using (
  teacher_id = (select auth.uid())
  and exists (
    select 1
    from public.profiles p
    where p.id = teacher_attendance.teacher_id
      and p.role = 'teacher'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  )
);

grant select, insert, update, delete
  on table public.student_attendance, public.teacher_attendance
  to authenticated;
