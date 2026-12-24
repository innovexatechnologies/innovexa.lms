-- INNOVEXA.LMS — course, enrollment, unique-ID, and safe-delete migration
-- Run this file in the Supabase SQL Editor after database/schema.sql.
-- It is idempotent and does not create a course_teachers junction table.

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

-- A course has one direct assigned teacher. Deleting a teacher unassigns the course.
alter table public.courses
  add column if not exists teacher_id uuid;
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'courses_teacher_id_fkey'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_teacher_id_fkey
      foreign key (teacher_id) references public.profiles(id)
      on delete set null;
  end if;
end;
$$;
create index if not exists courses_teacher_id_idx on public.courses (teacher_id);

-- One Student has one enrollment row per course.
create unique index if not exists uq_enrollments_student_course
  on public.enrollments (student_id, course_id);

-- Admins may directly enroll approved students and remove course enrollment rows.
drop policy if exists enrollments_admin_add_approved_student on public.enrollments;
create policy enrollments_admin_add_approved_student on public.enrollments for insert to authenticated
with check (
  (select public.is_approved_admin())
  and status = 'approved'::public.enrollment_status
  and exists (
    select 1
    from public.profiles student
    where student.id = student_id
      and student.role = 'student'::public.user_role
      and student.approval_status = 'approved'::public.approval_status
  )
);
drop policy if exists enrollments_admin_delete on public.enrollments;
create policy enrollments_admin_delete on public.enrollments for delete to authenticated
using ((select public.is_approved_admin()));

-- This service-role-only RPC prepares related records before Auth deletion.
-- auth.users deletion cascades profiles and related student records. Course
-- teacher assignments are set to null, and course/content ownership is reassigned
-- to the deleting administrator before the Auth user is removed.
create or replace function public.admin_prepare_user_deletion(
  p_user_id uuid,
  p_admin_id uuid
)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role public.user_role;
  submission_paths text[];
begin
  if p_user_id is null or p_admin_id is null or p_user_id = p_admin_id then
    raise exception 'A valid non-self user deletion request is required.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.profiles admin_profile
    where admin_profile.id = p_admin_id
      and admin_profile.role = 'admin'::public.user_role
      and admin_profile.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can prepare user deletion.'
      using errcode = '42501';
  end if;

  select target.role
  into target_role
  from public.profiles target
  where target.id = p_user_id
  for update;

  if not found then
    raise exception 'The user profile does not exist.'
      using errcode = 'P0002';
  end if;
  if target_role not in ('student'::public.user_role, 'teacher'::public.user_role) then
    raise exception 'Only Student and Teacher accounts can be deleted here.'
      using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct file_row.path), array[]::text[])
  into submission_paths
  from (
    select unnest(submission.file_paths) as path
    from public.submissions submission
    where submission.student_id = p_user_id
    union all
    select unnest(project_submission.file_paths) as path
    from public.project_submissions project_submission
    where project_submission.student_id = p_user_id
  ) file_row
  where file_row.path is not null;

  delete from public.certificates where student_id = p_user_id;

  update public.courses set teacher_id = null where teacher_id = p_user_id;
  update public.courses set created_by = p_admin_id where created_by = p_user_id;
  update public.assignments set created_by = p_admin_id where created_by = p_user_id;
  update public.projects set created_by = p_admin_id where created_by = p_user_id;
  update public.quizzes set created_by = p_admin_id where created_by = p_user_id;
  update public.announcements set created_by = p_admin_id where created_by = p_user_id;
  update public.calendar_events set created_by = p_admin_id where created_by = p_user_id;
  update public.certificates set issued_by = p_admin_id where issued_by = p_user_id;
  update public.certificates
    set completion_confirmed_by = p_admin_id
    where completion_confirmed_by = p_user_id;

  return submission_paths;
end;
$$;

revoke execute on function public.assign_unique_code() from public, anon, authenticated;
revoke execute on function public.admin_prepare_user_deletion(uuid, uuid) from public, anon, authenticated;
revoke all on sequence public.student_code_seq, public.teacher_code_seq from public, anon, authenticated;
grant execute on function public.admin_prepare_user_deletion(uuid, uuid) to service_role;
