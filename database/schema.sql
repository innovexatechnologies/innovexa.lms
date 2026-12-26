-- INNOVEXA.LMS — Supabase PostgreSQL schema
-- Run this file in the Supabase SQL Editor before using the application.
-- New registrations are always pending. Admin accounts must be provisioned
-- through Supabase Auth and promoted manually using the setup steps in README.md.
-- Example promotion after creating a confirmed Auth user in the Supabase Dashboard:
-- update public.profiles p set role = 'admin', approval_status = 'approved',
--   approved_by = p.id, approved_at = now()
-- where p.id = (select id from auth.users where lower(email) = lower('admin@example.com'));

create extension if not exists pgcrypto;

create sequence if not exists public.student_code_seq start with 1;
create sequence if not exists public.teacher_code_seq start with 1;

do $$ begin
  create type public.user_role as enum ('admin', 'teacher', 'student');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.approval_status as enum ('pending', 'approved', 'rejected', 'suspended');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.enrollment_status as enum ('pending', 'approved', 'rejected', 'withdrawn');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.course_status as enum ('draft', 'published', 'archived');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.lesson_type as enum ('video', 'coding', 'reading', 'resource');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.assessment_status as enum ('draft', 'published', 'closed');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.submission_status as enum ('draft', 'submitted', 'late', 'graded', 'returned');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.question_type as enum ('mcq', 'true_false', 'short_answer');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.attempt_status as enum ('in_progress', 'submitted', 'graded', 'expired');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.certificate_status as enum ('active', 'revoked');
exception when duplicate_object then null;
end $$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  email text not null,
  role public.user_role not null default 'student',
  approval_status public.approval_status not null default 'pending',
  unique_code text,
  rejection_reason text,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists unique_code text;
create unique index if not exists profiles_unique_code_unique_idx
  on public.profiles (unique_code);
create unique index if not exists profiles_email_lower_unique on public.profiles (lower(email));
create index if not exists profiles_role_status_idx on public.profiles (role, approval_status);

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

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role text;
  profile_name text;
begin
  requested_role := new.raw_user_meta_data ->> 'requested_role';
  profile_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'New learner'
  );

  insert into public.profiles (id, full_name, email, role, approval_status)
  values (
    new.id,
    left(profile_name, 120),
    lower(coalesce(new.email, '')),
    case when requested_role = 'teacher' then 'teacher'::public.user_role
         else 'student'::public.user_role end,
    'pending'::public.approval_status
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.is_approved_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  );
$$;

create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' and new.email is distinct from old.email then
    raise exception 'Change email through Supabase Auth so the profile stays synchronized.'
      using errcode = '42501';
  end if;
  if auth.role() = 'authenticated' and not public.is_approved_admin()
     and (
       new.role is distinct from old.role
       or new.approval_status is distinct from old.approval_status
       or new.unique_code is distinct from old.unique_code
       or new.rejection_reason is distinct from old.rejection_reason
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
     ) then
    raise exception 'Only an approved administrator can change account roles or approval status.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_privileges on public.profiles;
create trigger guard_profile_privileges
before update on public.profiles
for each row execute function public.guard_profile_privileges();

create table if not exists public.course_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.course_categories(id) on delete restrict,
  teacher_id uuid references public.profiles(id) on delete set null,
  title text not null,
  slug text not null unique,
  description text not null default '',
  thumbnail_path text,
  duration_hours numeric(7,2) check (duration_hours is null or duration_hours >= 0),
  credit_hours numeric(5,2) check (credit_hours is null or credit_hours > 0),
  status public.course_status not null default 'draft',
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.courses
  add column if not exists teacher_id uuid references public.profiles(id) on delete set null;
create index if not exists courses_teacher_id_idx on public.courses (teacher_id);
create index if not exists courses_category_status_idx on public.courses (category_id, status);

-- Migrate legacy assignments only when a course has exactly one instructor.
-- Courses with multiple legacy instructors remain unassigned for Admin review.
do $$
begin
  if to_regclass('public.course_instructors') is not null then
    execute $migration$
      update public.courses c
      set teacher_id = legacy.teacher_id
      from (
        select course_id, min(teacher_id::text)::uuid as teacher_id
        from public.course_instructors
        group by course_id
        having count(*) = 1
      ) legacy
      where c.id = legacy.course_id
        and c.teacher_id is null
    $migration$;
  end if;
end;
$$;

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status public.enrollment_status not null default 'pending',
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  unique (course_id, student_id)
);
create unique index if not exists uq_enrollments_student_course
  on public.enrollments (student_id, course_id);
create index if not exists enrollments_course_status_idx on public.enrollments (course_id, status);
create index if not exists enrollments_student_status_idx on public.enrollments (student_id, status);

create or replace function public.is_approved_teacher_for(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.courses c
    join public.profiles p on p.id = c.teacher_id
    where c.id = p_course_id
      and c.teacher_id = (select auth.uid())
      and p.role = 'teacher'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  );
$$;

create or replace function public.is_approved_student_for(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.enrollments e
    join public.profiles p on p.id = e.student_id
    where e.course_id = p_course_id
      and e.student_id = (select auth.uid())
      and e.status = 'approved'::public.enrollment_status
      and p.role = 'student'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  );
$$;

create or replace function public.is_approved_teacher_for_student_profile(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.enrollments e
    join public.courses c on c.id = e.course_id
    join public.profiles teacher on teacher.id = c.teacher_id
    where e.student_id = p_student_id
      and e.status = 'approved'::public.enrollment_status
      and teacher.id = (select auth.uid())
      and teacher.role = 'teacher'::public.user_role
      and teacher.approval_status = 'approved'::public.approval_status
  );
$$;

create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  description text not null default '',
  position integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, position)
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.modules(id) on delete cascade,
  title text not null,
  description text not null default '',
  lesson_type public.lesson_type not null default 'reading',
  content text not null default '',
  video_url text,
  material_path text,
  source_code_path text,
  duration_minutes integer check (duration_minutes is null or duration_minutes >= 0),
  position integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (module_id, position)
);

create table if not exists public.lesson_progress (
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  completed_at timestamptz,
  last_viewed_at timestamptz not null default now(),
  primary key (lesson_id, student_id)
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  description text not null default '',
  instructions_path text,
  due_at timestamptz,
  total_marks numeric(8,2) not null check (total_marks > 0),
  status public.assessment_status not null default 'draft',
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists assignments_course_due_idx on public.assignments (course_id, due_at);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  text_response text not null default '',
  file_paths text[] not null default '{}',
  status public.submission_status not null default 'draft',
  submitted_at timestamptz,
  score numeric(8,2),
  feedback text,
  graded_by uuid references public.profiles(id) on delete set null,
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, student_id)
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  description text not null default '',
  instructions_path text,
  due_at timestamptz,
  total_marks numeric(8,2) not null check (total_marks > 0),
  status public.assessment_status not null default 'draft',
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_submissions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  description text not null default '',
  file_paths text[] not null default '{}',
  source_code_url text,
  status public.submission_status not null default 'draft',
  submitted_at timestamptz,
  score numeric(8,2),
  feedback text,
  graded_by uuid references public.profiles(id) on delete set null,
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, student_id)
);

create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  description text not null default '',
  time_limit_minutes integer check (time_limit_minutes is null or time_limit_minutes > 0),
  total_marks numeric(8,2) not null check (total_marks > 0),
  passing_marks numeric(8,2) not null default 0 check (passing_marks >= 0),
  opens_at timestamptz,
  closes_at timestamptz,
  status public.assessment_status not null default 'draft',
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (passing_marks <= total_marks)
);

create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  question_type public.question_type not null,
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  answer_key jsonb not null,
  points numeric(8,2) not null check (points > 0),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (quiz_id, position)
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status public.attempt_status not null default 'in_progress',
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  auto_score numeric(8,2),
  manual_score numeric(8,2),
  feedback text,
  graded_by uuid references public.profiles(id) on delete set null,
  graded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists quiz_attempts_student_quiz_idx on public.quiz_attempts (student_id, quiz_id);

create table if not exists public.quiz_attempt_answers (
  attempt_id uuid not null references public.quiz_attempts(id) on delete cascade,
  question_id uuid not null references public.quiz_questions(id) on delete cascade,
  answer jsonb not null,
  awarded_marks numeric(8,2),
  teacher_feedback text,
  primary key (attempt_id, question_id)
);

create table if not exists public.results (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  assignment_marks numeric(10,2) not null default 0,
  project_marks numeric(10,2) not null default 0,
  quiz_marks numeric(10,2) not null default 0,
  exam_marks numeric(10,2) not null default 0,
  total_marks numeric(10,2) not null default 0,
  maximum_marks numeric(10,2) not null default 0,
  percentage numeric(5,2) generated always as (
    case when maximum_marks > 0 then round((total_marks / maximum_marks) * 100, 2) else 0 end
  ) stored,
  grade text,
  feedback text,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, student_id),
  check (total_marks >= 0 and maximum_marks >= 0 and total_marks <= maximum_marks)
);

create table if not exists public.certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_id text not null unique default ('INX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16))),
  student_id uuid not null references public.profiles(id) on delete restrict,
  course_id uuid not null references public.courses(id) on delete restrict,
  completion_date date not null default current_date,
  institute_name text not null default 'Innovexa Technologies',
  signature_name text not null default 'Authorized Signatory',
  pdf_path text,
  status public.certificate_status not null default 'active',
  issued_by uuid not null references public.profiles(id) on delete restrict,
  issued_at timestamptz not null default now(),
  completion_confirmed_by uuid not null references public.profiles(id) on delete restrict,
  completion_confirmed_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoke_reason text,
  unique (student_id, course_id)
);

alter table public.certificates
  add column if not exists completion_confirmed_by uuid references public.profiles(id) on delete restrict;
alter table public.certificates
  add column if not exists completion_confirmed_at timestamptz;
update public.certificates
set completion_confirmed_by = issued_by,
    completion_confirmed_at = issued_at
where completion_confirmed_by is null or completion_confirmed_at is null;
alter table public.certificates
  alter column completion_confirmed_by set not null,
  alter column completion_confirmed_at set default now(),
  alter column completion_confirmed_at set not null;

create or replace function public.validate_certificate_issue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.completion_date > current_date then
    raise exception 'Certificate completion dates cannot be in the future.'
      using errcode = '23514';
  end if;

  if nullif(trim(new.institute_name), '') is null
     or nullif(trim(new.signature_name), '') is null then
    raise exception 'Institute name and authorized signatory are required.'
      using errcode = '23514';
  end if;

  if auth.role() = 'authenticated'
     and new.completion_confirmed_by is distinct from (select auth.uid()) then
    raise exception 'The issuing administrator must confirm completion.'
      using errcode = '42501';
  end if;

  if new.issued_by is distinct from new.completion_confirmed_by then
    raise exception 'The issuer and completion confirmer must be the same administrator.'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = new.completion_confirmed_by
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'An approved administrator must confirm course completion.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = new.student_id
      and p.role = 'student'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Certificates can only be issued to approved students.'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.enrollments e
    where e.student_id = new.student_id
      and e.course_id = new.course_id
      and e.status = 'approved'::public.enrollment_status
  ) then
    raise exception 'The student must have an approved enrollment in the course.'
      using errcode = '23514';
  end if;

  new.completion_confirmed_at := now();
  return new;
end;
$$;

drop trigger if exists validate_certificate_issue on public.certificates;
create trigger validate_certificate_issue
before insert on public.certificates
for each row execute function public.validate_certificate_issue();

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

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  link_path text,
  created_at timestamptz not null default now()
);
create index if not exists notifications_recipient_created_idx on public.notifications (recipient_id, created_at desc);

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  course_id uuid references public.courses(id) on delete cascade,
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

create table if not exists public.institute_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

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

  delete from public.certificates
  where student_id = p_user_id;

  update public.courses
  set teacher_id = null
  where teacher_id = p_user_id;
  update public.courses
  set created_by = p_admin_id
  where created_by = p_user_id;
  update public.assignments
  set created_by = p_admin_id
  where created_by = p_user_id;
  update public.projects
  set created_by = p_admin_id
  where created_by = p_user_id;
  update public.quizzes
  set created_by = p_admin_id
  where created_by = p_user_id;
  update public.announcements
  set created_by = p_admin_id
  where created_by = p_user_id;
  update public.calendar_events
  set created_by = p_admin_id
  where created_by = p_user_id;
  update public.certificates
  set issued_by = p_admin_id
  where issued_by = p_user_id;
  update public.certificates
  set completion_confirmed_by = p_admin_id
  where completion_confirmed_by = p_user_id;

  return submission_paths;
end;
$$;

create or replace function public.guard_student_submission_grades()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent_course_id uuid;
  parent_total_marks numeric;
  parent_due_at timestamptz;
begin
  if auth.role() is distinct from 'authenticated' then
    return new;
  end if;
  if current_setting('innovexa.submit_quiz_attempt', true) = 'true' then
    return new;
  end if;

  if tg_table_name = 'submissions' then
    select a.course_id, a.total_marks, a.due_at
      into parent_course_id, parent_total_marks, parent_due_at
    from public.assignments a where a.id = new.assignment_id;
  else
    select p.course_id, p.total_marks, p.due_at
      into parent_course_id, parent_total_marks, parent_due_at
    from public.projects p where p.id = new.project_id;
  end if;

  if tg_op = 'INSERT' then
    if not public.is_approved_teacher_for(parent_course_id) then
      if new.score is not null or new.feedback is not null
         or new.graded_by is not null or new.graded_at is not null then
        raise exception 'Students cannot set marks or teacher feedback.'
          using errcode = '42501';
      end if;
      new.status := coalesce(new.status, 'draft'::public.submission_status);
      if new.status in ('submitted', 'late') then
        new.submitted_at := now();
        new.status := case
          when parent_due_at is not null and now() > parent_due_at
            then 'late'::public.submission_status
          else 'submitted'::public.submission_status
        end;
      end if;
    end if;
    return new;
  end if;

  if new.student_id is distinct from old.student_id
     or (tg_table_name = 'submissions' and new.assignment_id is distinct from old.assignment_id)
     or (tg_table_name = 'project_submissions' and new.project_id is distinct from old.project_id) then
    raise exception 'Submission ownership and assessment cannot be changed.'
      using errcode = '42501';
  end if;

  if not public.is_approved_teacher_for(parent_course_id) then
    if new.score is distinct from old.score
       or new.feedback is distinct from old.feedback
       or new.graded_by is distinct from old.graded_by
       or new.graded_at is distinct from old.graded_at then
      raise exception 'Only the assigned teacher can grade a submission.'
        using errcode = '42501';
    end if;
    if new.status in ('submitted', 'late') then
      new.submitted_at := now();
      new.status := case
        when parent_due_at is not null and now() > parent_due_at
          then 'late'::public.submission_status
        else 'submitted'::public.submission_status
      end;
    end if;
  else
    if (tg_table_name = 'submissions' and (
          new.text_response is distinct from old.text_response
          or new.file_paths is distinct from old.file_paths
          or new.submitted_at is distinct from old.submitted_at
        ))
       or (tg_table_name = 'project_submissions' and (
          new.description is distinct from old.description
          or new.file_paths is distinct from old.file_paths
          or new.source_code_url is distinct from old.source_code_url
          or new.submitted_at is distinct from old.submitted_at
        )) then
      raise exception 'Teachers cannot alter student submission content.'
        using errcode = '42501';
    end if;
    if new.score is not null and (new.score < 0 or new.score > parent_total_marks) then
      raise exception 'Marks must be between zero and the assessment total.'
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_submission_grades on public.submissions;
create trigger guard_submission_grades
before insert or update on public.submissions
for each row execute function public.guard_student_submission_grades();

drop trigger if exists guard_project_submission_grades on public.project_submissions;
create trigger guard_project_submission_grades
before insert or update on public.project_submissions
for each row execute function public.guard_student_submission_grades();

create or replace function public.guard_quiz_attempt_grades()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  quiz_course_id uuid;
  quiz_total_marks numeric;
begin
  if auth.role() is distinct from 'authenticated' then
    return new;
  end if;
  if current_setting('innovexa.submit_quiz_attempt', true) = 'true' then
    return new;
  end if;

  select q.course_id, q.total_marks into quiz_course_id, quiz_total_marks
  from public.quizzes q where q.id = new.quiz_id;

  if tg_op = 'INSERT' then
    if new.student_id <> (select auth.uid())
       or not public.is_approved_student_for(quiz_course_id) then
      raise exception 'Quiz attempt is unavailable.' using errcode = '42501';
    end if;
    new.status := 'in_progress'::public.attempt_status;
    new.started_at := now();
    new.submitted_at := null;
    new.auto_score := null;
    new.manual_score := null;
    new.feedback := null;
    new.graded_by := null;
    new.graded_at := null;
    return new;
  end if;

  if new.quiz_id is distinct from old.quiz_id
     or new.student_id is distinct from old.student_id then
    raise exception 'Quiz attempt ownership cannot be changed.'
      using errcode = '42501';
  end if;

  if not public.is_approved_teacher_for(quiz_course_id)
     and (
       new.auto_score is distinct from old.auto_score
       or new.manual_score is distinct from old.manual_score
       or new.feedback is distinct from old.feedback
       or new.graded_by is distinct from old.graded_by
       or new.graded_at is distinct from old.graded_at
     ) then
    raise exception 'Students cannot modify quiz scores or teacher feedback.'
      using errcode = '42501';
  end if;

  if public.is_approved_teacher_for(quiz_course_id)
     and (
       coalesce(new.auto_score, 0) < 0
       or coalesce(new.manual_score, 0) < 0
       or coalesce(new.auto_score, 0) + coalesce(new.manual_score, 0) > quiz_total_marks
     ) then
    raise exception 'Quiz marks cannot exceed the quiz total.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_quiz_attempt_grades on public.quiz_attempts;
create trigger guard_quiz_attempt_grades
before insert or update on public.quiz_attempts
for each row execute function public.guard_quiz_attempt_grades();

create or replace function public.guard_quiz_answer_grades()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_owner uuid;
  attempt_course_id uuid;
  attempt_quiz_id uuid;
  question_quiz_id uuid;
  question_points numeric;
begin
  if auth.role() is distinct from 'authenticated' then
    return new;
  end if;
  if current_setting('innovexa.submit_quiz_attempt', true) = 'true' then
    return new;
  end if;

  select a.student_id, a.quiz_id, q.course_id
  into attempt_owner, attempt_quiz_id, attempt_course_id
  from public.quiz_attempts a
  join public.quizzes q on q.id = a.quiz_id
  where a.id = new.attempt_id;

  select qq.quiz_id, qq.points into question_quiz_id, question_points
  from public.quiz_questions qq
  where qq.id = new.question_id;

  if attempt_quiz_id is null or question_quiz_id is distinct from attempt_quiz_id then
    raise exception 'Question does not belong to this quiz attempt.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and (
    new.attempt_id is distinct from old.attempt_id
    or new.question_id is distinct from old.question_id
  ) then
    raise exception 'Quiz answer ownership cannot be changed.'
      using errcode = '42501';
  end if;

  if attempt_owner = (select auth.uid())
     and not public.is_approved_teacher_for(attempt_course_id)
     and (
       (tg_op = 'INSERT' and (new.awarded_marks is not null or new.teacher_feedback is not null))
       or (tg_op = 'UPDATE' and (
         new.awarded_marks is distinct from old.awarded_marks
         or new.teacher_feedback is distinct from old.teacher_feedback
       ))
     ) then
    raise exception 'Students cannot assign marks or teacher feedback.'
      using errcode = '42501';
  end if;
  if public.is_approved_teacher_for(attempt_course_id)
     and (
       new.awarded_marks is distinct from old.awarded_marks
       or new.teacher_feedback is distinct from old.teacher_feedback
     )
     and current_setting('innovexa.grade_quiz_attempt', true) is distinct from 'true' then
    raise exception 'Use the secure quiz grading function to evaluate written answers.'
      using errcode = '42501';
  end if;
  if public.is_approved_teacher_for(attempt_course_id)
     and new.awarded_marks is not null
     and (new.awarded_marks < 0 or new.awarded_marks > question_points) then
    raise exception 'Awarded marks must be between zero and the question total.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create or replace function public.grade_quiz_attempt(
  p_attempt_id uuid,
  p_grades jsonb,
  p_feedback text default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_record record;
  short_question_count integer;
  grade_count integer;
  distinct_grade_count integer;
  manual_total numeric;
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null then
    raise exception 'A signed-in teacher is required.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_grades) is distinct from 'array' then
    raise exception 'Quiz grades must be supplied as an array.' using errcode = '22023';
  end if;

  select a.id, a.quiz_id, a.status, a.auto_score, q.course_id, q.total_marks
    into attempt_record
  from public.quiz_attempts a
  join public.quizzes q on q.id = a.quiz_id
  where a.id = p_attempt_id
  for update of a;

  if not found
     or attempt_record.status not in (
       'submitted'::public.attempt_status,
       'expired'::public.attempt_status,
       'graded'::public.attempt_status
     )
     or not public.is_approved_teacher_for(attempt_record.course_id) then
    raise exception 'Quiz attempt is unavailable for grading.' using errcode = '42501';
  end if;

  select count(*) into short_question_count
  from public.quiz_questions qq
  where qq.quiz_id = attempt_record.quiz_id
    and qq.question_type = 'short_answer'::public.question_type;

  select count(*), count(distinct g.question_id)
    into grade_count, distinct_grade_count
  from jsonb_to_recordset(p_grades) as g(
    question_id uuid,
    awarded_marks numeric,
    teacher_feedback text
  );

  if grade_count <> short_question_count or distinct_grade_count <> grade_count then
    raise exception 'Provide exactly one grade for every written question.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_grades) as g(
      question_id uuid,
      awarded_marks numeric,
      teacher_feedback text
    )
    left join public.quiz_questions qq
      on qq.id = g.question_id and qq.quiz_id = attempt_record.quiz_id
    left join public.quiz_attempt_answers aa
      on aa.attempt_id = p_attempt_id and aa.question_id = g.question_id
    where qq.id is null
      or qq.question_type <> 'short_answer'::public.question_type
      or g.awarded_marks is null
      or g.awarded_marks < 0
      or g.awarded_marks > qq.points
      or (aa.question_id is null and g.awarded_marks <> 0)
  ) then
    raise exception 'A written-answer mark is invalid or exceeds its question total.'
      using errcode = '22023';
  end if;

  select coalesce(sum(g.awarded_marks), 0) into manual_total
  from jsonb_to_recordset(p_grades) as g(
    question_id uuid,
    awarded_marks numeric,
    teacher_feedback text
  );
  if coalesce(attempt_record.auto_score, 0) + manual_total > attempt_record.total_marks then
    raise exception 'Combined quiz marks exceed the quiz total.' using errcode = '22023';
  end if;

  perform set_config('innovexa.grade_quiz_attempt', 'true', true);
  update public.quiz_attempt_answers aa
  set awarded_marks = g.awarded_marks,
      teacher_feedback = g.teacher_feedback
  from jsonb_to_recordset(p_grades) as g(
    question_id uuid,
    awarded_marks numeric,
    teacher_feedback text
  )
  where aa.attempt_id = p_attempt_id
    and aa.question_id = g.question_id;

  update public.quiz_attempts
  set manual_score = manual_total,
      feedback = nullif(trim(p_feedback), ''),
      graded_by = (select auth.uid()),
      graded_at = now(),
      status = 'graded'::public.attempt_status
  where id = p_attempt_id;
  return manual_total;
end;
$$;

drop trigger if exists guard_quiz_answer_grades on public.quiz_attempt_answers;
create trigger guard_quiz_answer_grades
before insert or update on public.quiz_attempt_answers
for each row execute function public.guard_quiz_answer_grades();

create or replace function public.sync_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set email = lower(coalesce(new.email, email)),
      updated_at = now()
  where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
after update of email on auth.users
for each row
when (old.email is distinct from new.email)
execute function public.sync_auth_user_profile();

create or replace function public.submit_quiz_attempt(p_attempt_id uuid)
returns table (attempt_status public.attempt_status, auto_score numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_record record;
  calculated_score numeric;
  question_total numeric;
  timed_out boolean;
begin
  select a.id, a.quiz_id, a.student_id, a.started_at, a.status,
         q.course_id, q.time_limit_minutes
  into attempt_record
  from public.quiz_attempts a
  join public.quizzes q on q.id = a.quiz_id
  where a.id = p_attempt_id
  for update of a;

  if not found then
    raise exception 'Quiz attempt is unavailable.' using errcode = '42501';
  end if;

  if attempt_record.student_id <> (select auth.uid())
     or attempt_record.status <> 'in_progress'::public.attempt_status
     or not public.is_approved_student_for(attempt_record.course_id) then
    raise exception 'Quiz attempt is unavailable.' using errcode = '42501';
  end if;

  timed_out := attempt_record.time_limit_minutes is not null
    and now() > attempt_record.started_at + make_interval(mins => attempt_record.time_limit_minutes);

  select coalesce(sum(qq.points), 0) into question_total
  from public.quiz_questions qq
  where qq.quiz_id = attempt_record.quiz_id;
  if question_total > (
    select q.total_marks from public.quizzes q where q.id = attempt_record.quiz_id
  ) then
    raise exception 'Quiz question marks exceed the configured quiz total.'
      using errcode = '22023';
  end if;

  perform set_config('innovexa.submit_quiz_attempt', 'true', true);
  update public.quiz_attempt_answers aa
  set awarded_marks = case
    when qq.question_type in ('mcq'::public.question_type, 'true_false'::public.question_type)
      then case when aa.answer = qq.answer_key then qq.points else 0 end
    else null
  end
  from public.quiz_questions qq
  where aa.attempt_id = p_attempt_id
    and qq.id = aa.question_id;

  select coalesce(sum(aa.awarded_marks), 0) into calculated_score
  from public.quiz_attempt_answers aa
  join public.quiz_questions qq on qq.id = aa.question_id
  where aa.attempt_id = p_attempt_id
    and qq.question_type in ('mcq'::public.question_type, 'true_false'::public.question_type);

  update public.quiz_attempts a
  set auto_score = calculated_score,
      status = case when timed_out then 'expired'::public.attempt_status
                    else 'submitted'::public.attempt_status end,
      submitted_at = now()
  where a.id = p_attempt_id;

  return query select
    case when timed_out then 'expired'::public.attempt_status
         else 'submitted'::public.attempt_status end,
    calculated_score;
end;
$$;

-- Publicly safe quiz question data: answer_key is never returned to students.
create or replace function public.get_quiz_questions(p_quiz_id uuid)
returns table (
  question_id uuid,
  question_type public.question_type,
  prompt text,
  options jsonb,
  points numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  quiz_course_id uuid;
  quiz_time_limit integer;
begin
  select q.course_id, q.time_limit_minutes
    into quiz_course_id, quiz_time_limit
  from public.quizzes q
  where q.id = p_quiz_id and q.status = 'published'::public.assessment_status;

  if quiz_course_id is null or not public.is_approved_student_for(quiz_course_id) then
    raise exception 'Quiz is unavailable.' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.quiz_attempts a
    where a.quiz_id = p_quiz_id
      and a.student_id = (select auth.uid())
      and a.status = 'in_progress'::public.attempt_status
      and (
        quiz_time_limit is null
        or now() <= a.started_at + make_interval(mins => quiz_time_limit)
      )
  ) then
    raise exception 'Start an available quiz attempt before viewing its questions.'
      using errcode = '42501';
  end if;

  return query
    select qq.id, qq.question_type, qq.prompt, qq.options, qq.points
    from public.quiz_questions qq
    where qq.quiz_id = p_quiz_id
    order by qq.position;
end;
$$;

drop function if exists public.verify_certificate(text);
create function public.verify_certificate(p_certificate_id text)
returns table (
  is_valid boolean,
  certificate_id text,
  student_name text,
  student_code text,
  course_title text,
  completion_date date,
  institute_name text,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.status::text in ('active', 'approved'),
    c.certificate_id,
    p.full_name,
    p.unique_code,
    co.title,
    c.completion_date,
    c.institute_name,
    c.status::text
  from public.certificates c
  join public.profiles p on p.id = c.student_id
  join public.courses co on co.id = c.course_id
  where c.certificate_id = p_certificate_id;
$$;
revoke all on function public.verify_certificate(text) from public, anon, authenticated;

-- Enable RLS on every application table.
alter table public.profiles enable row level security;
alter table public.profiles no force row level security;
alter table public.course_categories enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;
alter table public.modules enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_progress enable row level security;
alter table public.assignments enable row level security;
alter table public.submissions enable row level security;
alter table public.projects enable row level security;
alter table public.project_submissions enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_attempt_answers enable row level security;
alter table public.results enable row level security;
alter table public.certificates enable row level security;
alter table public.announcements enable row level security;
alter table public.notifications enable row level security;
alter table public.calendar_events enable row level security;
alter table public.institute_settings enable row level security;

-- Profiles: users can view/edit their own basic profile; administrators manage approvals.
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select public.is_approved_admin()));
drop policy if exists profiles_teacher_course_students on public.profiles;
create policy profiles_teacher_course_students on public.profiles for select to authenticated
using (
  role = 'student'::public.user_role
  and (select public.is_approved_teacher_for_student_profile(profiles.id))
);
drop policy if exists profiles_update_self_or_admin on public.profiles;
create policy profiles_update_self_or_admin on public.profiles for update to authenticated
using (id = (select auth.uid()) or (select public.is_approved_admin()))
with check (id = (select auth.uid()) or (select public.is_approved_admin()));

drop policy if exists categories_read_authenticated on public.course_categories;
create policy categories_read_authenticated on public.course_categories for select to authenticated
using (is_active or (select public.is_approved_admin()));
drop policy if exists categories_admin_manage on public.course_categories;
create policy categories_admin_manage on public.course_categories for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists courses_read_scoped on public.courses;
create policy courses_read_scoped on public.courses for select to authenticated
using (
  (select public.is_approved_admin())
  or (
    status = 'published'
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.approval_status = 'approved'
    )
  )
  or (select public.is_approved_teacher_for(id))
);
drop policy if exists courses_admin_manage on public.courses;
create policy courses_admin_manage on public.courses for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

-- Retire legacy instructor-assignment policies without deleting their data.
do $$
begin
  if to_regclass('public.course_instructors') is not null then
    execute 'alter table public.course_instructors enable row level security';
    execute 'revoke all on table public.course_instructors from public, anon, authenticated';
    execute 'drop policy if exists instructors_read_scoped on public.course_instructors';
    execute 'drop policy if exists instructors_admin_manage on public.course_instructors';
  end if;
end;
$$;

drop policy if exists enrollments_read_scoped on public.enrollments;
create policy enrollments_read_scoped on public.enrollments for select to authenticated
using (
  (student_id = (select auth.uid()) and (select public.is_approved_student_for(course_id)))
  or (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
);
drop policy if exists enrollments_student_request on public.enrollments;
create policy enrollments_student_request on public.enrollments for insert to authenticated
with check (
  student_id = (select auth.uid())
  and status = 'pending'
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'student' and p.approval_status = 'approved'
  )
);
drop policy if exists enrollments_admin_manage on public.enrollments;
create policy enrollments_admin_manage on public.enrollments for update to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));
drop policy if exists enrollments_admin_add_approved_student on public.enrollments;
create policy enrollments_admin_add_approved_student on public.enrollments for insert to authenticated
with check (
  (select public.is_approved_admin())
  and status = 'approved'::public.enrollment_status
  and exists (
    select 1 from public.profiles student
    where student.id = student_id
      and student.role = 'student'::public.user_role
      and student.approval_status = 'approved'::public.approval_status
  )
);
drop policy if exists enrollments_admin_delete on public.enrollments;
create policy enrollments_admin_delete on public.enrollments for delete to authenticated
using ((select public.is_approved_admin()));

-- Course content is editable by assigned, approved teachers and readable by enrolled students.
drop policy if exists modules_read_scoped on public.modules;
create policy modules_read_scoped on public.modules for select to authenticated
using (
  (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
  or (is_published and (select public.is_approved_student_for(course_id)))
);
drop policy if exists modules_teacher_manage on public.modules;
create policy modules_teacher_manage on public.modules for all to authenticated
using ((select public.is_approved_teacher_for(course_id)))
with check ((select public.is_approved_teacher_for(course_id)));
drop policy if exists modules_admin_manage on public.modules;
create policy modules_admin_manage on public.modules for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists lessons_read_scoped on public.lessons;
create policy lessons_read_scoped on public.lessons for select to authenticated
using (
  exists (
    select 1 from public.modules m
    where m.id = module_id
      and (
        (select public.is_approved_admin())
        or (select public.is_approved_teacher_for(m.course_id))
        or (m.is_published and is_published and (select public.is_approved_student_for(m.course_id)))
      )
  )
);
drop policy if exists lessons_teacher_manage on public.lessons;
create policy lessons_teacher_manage on public.lessons for all to authenticated
using (exists (
  select 1 from public.modules m
  where m.id = module_id and (select public.is_approved_teacher_for(m.course_id))
))
with check (exists (
  select 1 from public.modules m
  where m.id = module_id and (select public.is_approved_teacher_for(m.course_id))
));
drop policy if exists lessons_admin_manage on public.lessons;
create policy lessons_admin_manage on public.lessons for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists progress_read_scoped on public.lesson_progress;
create policy progress_read_scoped on public.lesson_progress for select to authenticated
using (
  (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.lessons l join public.modules m on m.id = l.module_id
      where l.id = lesson_id and (select public.is_approved_student_for(m.course_id))
    )
  )
  or (select public.is_approved_admin())
  or exists (
    select 1 from public.lessons l join public.modules m on m.id = l.module_id
    where l.id = lesson_id and (select public.is_approved_teacher_for(m.course_id))
  )
);
drop policy if exists progress_student_manage on public.lesson_progress;
create policy progress_student_manage on public.lesson_progress for all to authenticated
using (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.lessons l join public.modules m on m.id = l.module_id
    where l.id = lesson_id and (select public.is_approved_student_for(m.course_id))
  )
)
with check (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.lessons l join public.modules m on m.id = l.module_id
    where l.id = lesson_id and (select public.is_approved_student_for(m.course_id))
  )
);

-- Assessments are teacher-managed; administrators have read-only oversight.
drop policy if exists assignments_read_scoped on public.assignments;
create policy assignments_read_scoped on public.assignments for select to authenticated
using (
  (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
  or (status = 'published' and (select public.is_approved_student_for(course_id)))
);
drop policy if exists assignments_teacher_manage on public.assignments;
create policy assignments_teacher_manage on public.assignments for all to authenticated
using ((select public.is_approved_teacher_for(course_id)))
with check ((select public.is_approved_teacher_for(course_id)));

drop policy if exists submissions_read_scoped on public.submissions;
create policy submissions_read_scoped on public.submissions for select to authenticated
using (
  (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.assignments a
      where a.id = assignment_id and (select public.is_approved_student_for(a.course_id))
    )
  )
  or (select public.is_approved_admin())
  or exists (
    select 1 from public.assignments a
    where a.id = assignment_id and (select public.is_approved_teacher_for(a.course_id))
  )
);
drop policy if exists submissions_student_create on public.submissions;
create policy submissions_student_create on public.submissions for insert to authenticated
with check (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.assignments a
    where a.id = assignment_id
      and a.status = 'published'
      and (select public.is_approved_student_for(a.course_id))
  )
);
drop policy if exists submissions_student_edit on public.submissions;
create policy submissions_student_edit on public.submissions for update to authenticated
using (
  student_id = (select auth.uid())
  and status in ('draft', 'returned')
  and exists (
    select 1 from public.assignments a
    where a.id = assignment_id
      and a.status = 'published'
      and (select public.is_approved_student_for(a.course_id))
  )
)
with check (
  student_id = (select auth.uid())
  and status in ('draft', 'submitted', 'late', 'returned')
  and exists (
    select 1 from public.assignments a
    where a.id = assignment_id
      and a.status = 'published'
      and (select public.is_approved_student_for(a.course_id))
  )
);
drop policy if exists submissions_teacher_grade on public.submissions;
create policy submissions_teacher_grade on public.submissions for update to authenticated
using (exists (
  select 1 from public.assignments a
  where a.id = assignment_id and (select public.is_approved_teacher_for(a.course_id))
))
with check (exists (
  select 1 from public.assignments a
  where a.id = assignment_id and (select public.is_approved_teacher_for(a.course_id))
));

drop policy if exists projects_read_scoped on public.projects;
create policy projects_read_scoped on public.projects for select to authenticated
using (
  (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
  or (status = 'published' and (select public.is_approved_student_for(course_id)))
);
drop policy if exists projects_teacher_manage on public.projects;
create policy projects_teacher_manage on public.projects for all to authenticated
using ((select public.is_approved_teacher_for(course_id)))
with check ((select public.is_approved_teacher_for(course_id)));

drop policy if exists project_submissions_read_scoped on public.project_submissions;
create policy project_submissions_read_scoped on public.project_submissions for select to authenticated
using (
  (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id and (select public.is_approved_student_for(p.course_id))
    )
  )
  or (select public.is_approved_admin())
  or exists (
    select 1 from public.projects p
    where p.id = project_id and (select public.is_approved_teacher_for(p.course_id))
  )
);
drop policy if exists project_submissions_student_create on public.project_submissions;
create policy project_submissions_student_create on public.project_submissions for insert to authenticated
with check (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.status = 'published'
      and (select public.is_approved_student_for(p.course_id))
  )
);
drop policy if exists project_submissions_student_edit on public.project_submissions;
create policy project_submissions_student_edit on public.project_submissions for update to authenticated
using (
  student_id = (select auth.uid())
  and status in ('draft', 'returned')
  and exists (
    select 1 from public.projects p
    where p.id = project_id
      and p.status = 'published'
      and (select public.is_approved_student_for(p.course_id))
  )
)
with check (
  student_id = (select auth.uid())
  and status in ('draft', 'submitted', 'late', 'returned')
  and exists (
    select 1 from public.projects p
    where p.id = project_id
      and p.status = 'published'
      and (select public.is_approved_student_for(p.course_id))
  )
);
drop policy if exists project_submissions_teacher_grade on public.project_submissions;
create policy project_submissions_teacher_grade on public.project_submissions for update to authenticated
using (exists (
  select 1 from public.projects p
  where p.id = project_id and (select public.is_approved_teacher_for(p.course_id))
))
with check (exists (
  select 1 from public.projects p
  where p.id = project_id and (select public.is_approved_teacher_for(p.course_id))
));

drop policy if exists quizzes_read_scoped on public.quizzes;
create policy quizzes_read_scoped on public.quizzes for select to authenticated
using (
  (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
  or (status = 'published' and (select public.is_approved_student_for(course_id)))
);
drop policy if exists quizzes_teacher_manage on public.quizzes;
create policy quizzes_teacher_manage on public.quizzes for all to authenticated
using ((select public.is_approved_teacher_for(course_id)))
with check ((select public.is_approved_teacher_for(course_id)));

drop policy if exists questions_staff_read on public.quiz_questions;
create policy questions_staff_read on public.quiz_questions for select to authenticated
using (
  (select public.is_approved_admin())
  or exists (
    select 1 from public.quizzes q
    where q.id = quiz_id and (select public.is_approved_teacher_for(q.course_id))
  )
);
drop policy if exists questions_teacher_manage on public.quiz_questions;
create policy questions_teacher_manage on public.quiz_questions for all to authenticated
using (exists (
  select 1 from public.quizzes q
  where q.id = quiz_id and (select public.is_approved_teacher_for(q.course_id))
))
with check (exists (
  select 1 from public.quizzes q
  where q.id = quiz_id and (select public.is_approved_teacher_for(q.course_id))
));

drop policy if exists attempts_read_scoped on public.quiz_attempts;
create policy attempts_read_scoped on public.quiz_attempts for select to authenticated
using (
  (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.quizzes q
      where q.id = quiz_id and (select public.is_approved_student_for(q.course_id))
    )
  )
  or (select public.is_approved_admin())
  or exists (
    select 1 from public.quizzes q
    where q.id = quiz_id and (select public.is_approved_teacher_for(q.course_id))
  )
);
drop policy if exists attempts_student_start on public.quiz_attempts;
create policy attempts_student_start on public.quiz_attempts for insert to authenticated
with check (
  student_id = (select auth.uid())
  and status = 'in_progress'
  and exists (
    select 1 from public.quizzes q
    where q.id = quiz_id and q.status = 'published'
      and (q.opens_at is null or q.opens_at <= now())
      and (q.closes_at is null or q.closes_at > now())
      and (select public.is_approved_student_for(q.course_id))
  )
);
drop policy if exists attempts_teacher_grade on public.quiz_attempts;
create policy attempts_teacher_grade on public.quiz_attempts for update to authenticated
using (exists (
  select 1 from public.quizzes q
  where q.id = quiz_id and (select public.is_approved_teacher_for(q.course_id))
))
with check (exists (
  select 1 from public.quizzes q
  where q.id = quiz_id and (select public.is_approved_teacher_for(q.course_id))
));

drop policy if exists attempt_answers_read_scoped on public.quiz_attempt_answers;
create policy attempt_answers_read_scoped on public.quiz_attempt_answers for select to authenticated
using (exists (
  select 1 from public.quiz_attempts a
  where a.id = attempt_id
    and (
      a.student_id = (select auth.uid())
      and exists (
        select 1 from public.quizzes q
        where q.id = a.quiz_id and (select public.is_approved_student_for(q.course_id))
      )
      or (select public.is_approved_admin())
      or exists (
        select 1 from public.quizzes q
        where q.id = a.quiz_id and (select public.is_approved_teacher_for(q.course_id))
      )
    )
));
drop policy if exists attempt_answers_student_manage on public.quiz_attempt_answers;
create policy attempt_answers_student_manage on public.quiz_attempt_answers for insert to authenticated
with check (exists (
  select 1 from public.quiz_attempts a
  where a.id = attempt_id and a.student_id = (select auth.uid())
    and a.status = 'in_progress'
    and exists (
      select 1 from public.quizzes q
      where q.id = a.quiz_id and (select public.is_approved_student_for(q.course_id))
    )
));
drop policy if exists attempt_answers_student_edit on public.quiz_attempt_answers;
create policy attempt_answers_student_edit on public.quiz_attempt_answers for update to authenticated
using (exists (
  select 1 from public.quiz_attempts a
  where a.id = attempt_id and a.student_id = (select auth.uid()) and a.status = 'in_progress'
    and exists (
      select 1 from public.quizzes q
      where q.id = a.quiz_id and (select public.is_approved_student_for(q.course_id))
    )
))
with check (exists (
  select 1 from public.quiz_attempts a
  where a.id = attempt_id and a.student_id = (select auth.uid()) and a.status = 'in_progress'
    and exists (
      select 1 from public.quizzes q
      where q.id = a.quiz_id and (select public.is_approved_student_for(q.course_id))
    )
));
drop policy if exists attempt_answers_teacher_grade on public.quiz_attempt_answers;
create policy attempt_answers_teacher_grade on public.quiz_attempt_answers for update to authenticated
using (exists (
  select 1
  from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id
  where a.id = attempt_id and (select public.is_approved_teacher_for(q.course_id))
))
with check (exists (
  select 1
  from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id
  where a.id = attempt_id and (select public.is_approved_teacher_for(q.course_id))
));

drop policy if exists results_read_scoped on public.results;
create policy results_read_scoped on public.results for select to authenticated
using (
  (student_id = (select auth.uid()) and (select public.is_approved_student_for(course_id)))
  or (select public.is_approved_admin())
  or (select public.is_approved_teacher_for(course_id))
);
drop policy if exists results_teacher_manage on public.results;
create policy results_teacher_manage on public.results for all to authenticated
using (
  (select public.is_approved_teacher_for(course_id))
  and exists (
    select 1 from public.enrollments e
    where e.course_id = results.course_id
      and e.student_id = results.student_id
      and e.status = 'approved'
  )
)
with check (
  (select public.is_approved_teacher_for(course_id))
  and exists (
    select 1 from public.enrollments e
    where e.course_id = results.course_id
      and e.student_id = results.student_id
      and e.status = 'approved'
  )
);

drop policy if exists certificates_read_scoped on public.certificates;
create policy certificates_read_scoped on public.certificates for select to authenticated
using (
  (student_id = (select auth.uid()) and (select public.is_approved_student_for(course_id)))
  or (select public.is_approved_admin())
);
drop policy if exists certificates_admin_manage on public.certificates;
create policy certificates_admin_manage on public.certificates for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists announcements_read_scoped on public.announcements;
create policy announcements_read_scoped on public.announcements for select to authenticated
using (
  published_at is not null
  and published_at <= now()
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.approval_status = 'approved'
      and p.role = any(audience_roles)
  )
  and (
    course_id is null
    or (select public.is_approved_admin())
    or (select public.is_approved_teacher_for(course_id))
    or (select public.is_approved_student_for(course_id))
  )
);
drop policy if exists announcements_admin_manage on public.announcements;
create policy announcements_admin_manage on public.announcements for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));
drop policy if exists announcements_teacher_create on public.announcements;
create policy announcements_teacher_create on public.announcements for insert to authenticated
with check (
  created_by = (select auth.uid())
  and course_id is not null
  and (select public.is_approved_teacher_for(course_id))
);
drop policy if exists announcements_teacher_update on public.announcements;
create policy announcements_teacher_update on public.announcements for update to authenticated
using (created_by = (select auth.uid()) and (select public.is_approved_teacher_for(course_id)))
with check (created_by = (select auth.uid()) and (select public.is_approved_teacher_for(course_id)));

drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
using (
  (recipient_id = (select auth.uid()) and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  ))
  or (select public.is_approved_admin())
);
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated
using (
  recipient_id = (select auth.uid())
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  )
)
with check (
  recipient_id = (select auth.uid())
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  )
);
drop policy if exists notifications_admin_insert on public.notifications;
create policy notifications_admin_insert on public.notifications for insert to authenticated
with check ((select public.is_approved_admin()));

drop policy if exists calendar_read_scoped on public.calendar_events;
create policy calendar_read_scoped on public.calendar_events for select to authenticated
using (
  (select public.is_approved_admin())
  or (
    course_id is null
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.approval_status = 'approved'
    )
  )
  or (select public.is_approved_teacher_for(course_id))
  or (select public.is_approved_student_for(course_id))
);
drop policy if exists calendar_admin_manage on public.calendar_events;
create policy calendar_admin_manage on public.calendar_events for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));
drop policy if exists calendar_teacher_manage on public.calendar_events;
create policy calendar_teacher_manage on public.calendar_events for all to authenticated
using (course_id is not null and (select public.is_approved_teacher_for(course_id)))
with check (course_id is not null and (select public.is_approved_teacher_for(course_id)));

drop policy if exists settings_read_authenticated on public.institute_settings;
create policy settings_read_authenticated on public.institute_settings for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  )
);
drop policy if exists settings_admin_manage on public.institute_settings;
create policy settings_admin_manage on public.institute_settings for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

-- Storage buckets are private. Use paths:
-- course-materials/<course-id>/<module-id>/<filename>
-- submissions/<student-id>/<course-id>/<filename>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('course-materials', 'course-materials', false, 52428800,
   array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'text/plain','text/markdown','text/javascript','application/javascript','application/json',
         'text/x-python','text/html','text/css','application/zip','image/jpeg','image/png','video/mp4','video/webm']),
  ('submissions', 'submissions', false, 104857600,
   array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'application/zip','text/plain','text/x-python','text/javascript','application/javascript',
         'application/json','text/html','text/css','image/jpeg','image/png','video/mp4'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists course_materials_read_scoped on storage.objects;
create policy course_materials_read_scoped on storage.objects for select to authenticated
using (
  bucket_id = 'course-materials'
  and (
    (select public.is_approved_admin())
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[1]
        and (select public.is_approved_teacher_for(c.id))
    )
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[1]
        and (select public.is_approved_student_for(c.id))
    )
  )
);
drop policy if exists course_materials_teacher_insert on storage.objects;
create policy course_materials_teacher_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'course-materials'
  and (
    (select public.is_approved_admin())
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[1]
        and (select public.is_approved_teacher_for(c.id))
    )
  )
);
drop policy if exists course_materials_teacher_update on storage.objects;
create policy course_materials_teacher_update on storage.objects for update to authenticated
using (
  bucket_id = 'course-materials'
  and (
    (select public.is_approved_admin())
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[1]
        and (select public.is_approved_teacher_for(c.id))
    )
  )
)
with check (
  bucket_id = 'course-materials'
  and (
    (select public.is_approved_admin())
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[1]
        and (select public.is_approved_teacher_for(c.id))
    )
  )
);
drop policy if exists course_materials_teacher_delete on storage.objects;
create policy course_materials_teacher_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'course-materials'
  and (
    (select public.is_approved_admin())
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[1]
        and (select public.is_approved_teacher_for(c.id))
    )
  )
);

drop policy if exists submissions_read_scoped on storage.objects;
create policy submissions_read_scoped on storage.objects for select to authenticated
using (
  bucket_id = 'submissions'
  and (
    (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and exists (
        select 1 from public.courses c
        where c.id::text = (storage.foldername(name))[2]
          and (select public.is_approved_student_for(c.id))
      )
    )
    or (select public.is_approved_admin())
    or exists (
      select 1 from public.courses c
      where c.id::text = (storage.foldername(name))[2]
        and (select public.is_approved_teacher_for(c.id))
    )
  )
);
drop policy if exists submissions_student_insert on storage.objects;
create policy submissions_student_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'submissions'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.courses c
    where c.id::text = (storage.foldername(name))[2]
      and (select public.is_approved_student_for(c.id))
  )
);
drop policy if exists submissions_student_update on storage.objects;
create policy submissions_student_update on storage.objects for update to authenticated
using (
  bucket_id = 'submissions'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.courses c
    where c.id::text = (storage.foldername(name))[2]
      and (select public.is_approved_student_for(c.id))
  )
)
with check (
  bucket_id = 'submissions'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.courses c
    where c.id::text = (storage.foldername(name))[2]
      and (select public.is_approved_student_for(c.id))
  )
);
drop policy if exists submissions_student_delete on storage.objects;
create policy submissions_student_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'submissions'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.courses c
    where c.id::text = (storage.foldername(name))[2]
      and (select public.is_approved_student_for(c.id))
  )
);

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke execute on function public.is_approved_admin() from public, anon;
revoke execute on function public.is_approved_teacher_for(uuid) from public, anon;
revoke execute on function public.is_approved_student_for(uuid) from public, anon;
revoke execute on function public.is_approved_teacher_for_student_profile(uuid) from public, anon;
revoke execute on function public.guard_profile_privileges() from public, anon, authenticated;
revoke execute on function public.assign_unique_code() from public, anon, authenticated;
revoke execute on function public.admin_prepare_user_deletion(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.guard_student_submission_grades() from public, anon, authenticated;
revoke execute on function public.guard_quiz_attempt_grades() from public, anon, authenticated;
revoke execute on function public.guard_quiz_answer_grades() from public, anon, authenticated;
revoke execute on function public.validate_certificate_issue() from public, anon, authenticated;
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke all on sequence public.student_code_seq, public.teacher_code_seq from public, anon, authenticated;
grant execute on function public.is_approved_admin() to authenticated;
grant execute on function public.is_approved_teacher_for(uuid) to authenticated;
grant execute on function public.is_approved_student_for(uuid) to authenticated;
grant execute on function public.is_approved_teacher_for_student_profile(uuid) to authenticated;
grant execute on function public.admin_prepare_user_deletion(uuid, uuid) to service_role;
revoke execute on function public.submit_quiz_attempt(uuid) from public, anon;
revoke execute on function public.get_quiz_questions(uuid) from public, anon;
revoke execute on function public.grade_quiz_attempt(uuid, jsonb, text) from public, anon;
grant execute on function public.submit_quiz_attempt(uuid) to authenticated;
grant execute on function public.get_quiz_questions(uuid) to authenticated;
grant execute on function public.grade_quiz_attempt(uuid, jsonb, text) to authenticated;
grant execute on function public.sync_auth_user_profile() to service_role;
grant execute on function public.set_updated_at() to service_role;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'course_categories', 'courses', 'modules', 'lessons',
    'assignments', 'submissions', 'projects', 'project_submissions',
    'quizzes', 'results', 'announcements', 'calendar_events'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', table_name);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      table_name
    );
  end loop;
end;
$$;

-- Seed the initial, data-driven App Development category (safe to re-run).
insert into public.course_categories (name, slug, description)
values ('App Development', 'app-development', 'Build modern mobile and web applications.')
on conflict (slug) do nothing;
