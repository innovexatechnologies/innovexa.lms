-- Student and Teacher coding exercises, notification read state, and analytics support.
-- Run after database/schema.sql and assessments_module.sql.

alter table public.notifications
  add column if not exists created_by uuid
    references public.profiles(id) on delete set null;

create table if not exists public.coding_exercises (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 2 and 160),
  language text not null default 'javascript'
    check (language in ('javascript', 'typescript', 'python', 'dart', 'kotlin', 'swift')),
  prompt text not null check (char_length(trim(prompt)) between 1 and 20000),
  instructions text not null default '',
  starter_code text not null default '',
  due_at timestamptz,
  allow_late_submission boolean not null default false,
  late_until timestamptz,
  max_marks numeric(10,2) not null default 100 check (max_marks > 0),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (late_until is null or due_at is null or late_until >= due_at),
  check (char_length(starter_code) <= 100000),
  check (char_length(instructions) <= 20000)
);

create index if not exists coding_exercises_course_status_due_idx
  on public.coding_exercises(course_id, status, due_at);

create table if not exists public.coding_exercise_submissions (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.coding_exercises(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  attempt_number integer not null default 1 check (attempt_number > 0),
  retry_pending boolean not null default false,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'returned', 'graded')),
  source_code text not null default '',
  notes text not null default '',
  submitted_at timestamptz,
  is_late boolean not null default false,
  late_by_minutes integer not null default 0 check (late_by_minutes >= 0),
  marks numeric(10,2),
  feedback text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exercise_id, student_id),
  check (marks is null or marks >= 0),
  check (char_length(source_code) <= 100000),
  check (char_length(notes) <= 5000),
  check (feedback is null or char_length(feedback) <= 5000),
  check (
    (status = 'graded' and marks is not null and reviewed_at is not null)
    or status <> 'graded'
  )
);

alter table public.coding_exercise_submissions
  add column if not exists retry_pending boolean not null default false;

create index if not exists coding_exercise_submissions_student_status_idx
  on public.coding_exercise_submissions(student_id, status, updated_at desc);

create index if not exists coding_exercise_submissions_exercise_status_idx
  on public.coding_exercise_submissions(exercise_id, status, submitted_at desc);

drop trigger if exists coding_exercises_set_updated_at on public.coding_exercises;
create trigger coding_exercises_set_updated_at
before update on public.coding_exercises
for each row execute function public.set_updated_at();

drop trigger if exists coding_exercise_submissions_set_updated_at
  on public.coding_exercise_submissions;
create trigger coding_exercise_submissions_set_updated_at
before update on public.coding_exercise_submissions
for each row execute function public.set_updated_at();

create or replace function public.guard_coding_exercise_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.created_by <> (select auth.uid())
       or not public.is_approved_teacher_for(new.course_id) then
      raise exception 'Only the assigned approved teacher can create this exercise.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.created_by is distinct from old.created_by
     or not public.is_approved_teacher_for(old.course_id)
     or not public.is_approved_teacher_for(new.course_id) then
    raise exception 'Only an assigned approved teacher can manage this exercise.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_coding_exercise_changes on public.coding_exercises;
create trigger guard_coding_exercise_changes
before insert or update on public.coding_exercises
for each row execute function public.guard_coding_exercise_changes();

create or replace function public.guard_coding_exercise_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  exercise_course_id uuid;
  exercise_status text;
  exercise_due_at timestamptz;
  exercise_late_allowed boolean;
  exercise_late_until timestamptz;
  submitted_time timestamptz;
begin
  if auth.role() is distinct from 'authenticated'
     or current_setting('innovexa.coding_submission_rpc', true) = 'true' then
    return new;
  end if;

  select e.course_id, e.status, e.due_at, e.allow_late_submission, e.late_until
    into exercise_course_id, exercise_status, exercise_due_at,
         exercise_late_allowed, exercise_late_until
  from public.coding_exercises e
  where e.id = new.exercise_id;

  if not found
     or exercise_status <> 'published'
     or new.student_id <> (select auth.uid())
     or not public.is_approved_student_for(exercise_course_id) then
    raise exception 'This coding exercise is unavailable to the current student.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft'
       or new.attempt_number <> 1
       or new.retry_pending
       or new.marks is not null
       or new.feedback is not null
       or new.reviewed_by is not null
       or new.reviewed_at is not null
       or new.submitted_at is not null
       or new.is_late
       or new.late_by_minutes <> 0 then
      raise exception 'A student submission must start as an ungraded draft.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.exercise_id is distinct from old.exercise_id
     or new.student_id is distinct from old.student_id
     or new.marks is distinct from old.marks
     or new.feedback is distinct from old.feedback
     or new.reviewed_by is distinct from old.reviewed_by
     or new.reviewed_at is distinct from old.reviewed_at
     or old.status not in ('draft', 'returned')
     or new.status not in ('draft', 'submitted') then
    raise exception 'Students may only edit their own draft or returned submission.'
      using errcode = '42501';
  end if;

  if old.status = 'returned' and new.status = 'submitted' then
    new.attempt_number := old.attempt_number + 1;
    new.retry_pending := false;
  elsif old.status = 'returned' then
    new.attempt_number := old.attempt_number;
    new.retry_pending := true;
  elsif old.retry_pending and new.status = 'submitted' then
    new.attempt_number := old.attempt_number + 1;
    new.retry_pending := false;
  else
    new.attempt_number := old.attempt_number;
    new.retry_pending := old.retry_pending;
  end if;

  if new.status = 'submitted' then
    submitted_time := now();
    if exercise_due_at is not null and submitted_time > exercise_due_at then
      if not exercise_late_allowed
         or (exercise_late_until is not null and submitted_time > exercise_late_until) then
        raise exception 'The submission deadline has passed.'
          using errcode = 'P0001';
      end if;
      new.is_late := true;
      new.late_by_minutes := ceil(
        extract(epoch from (submitted_time - exercise_due_at)) / 60
      )::integer;
    else
      new.is_late := false;
      new.late_by_minutes := 0;
    end if;
    new.submitted_at := submitted_time;
  else
    new.submitted_at := null;
    new.is_late := false;
    new.late_by_minutes := 0;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_coding_exercise_submission
  on public.coding_exercise_submissions;
create trigger guard_coding_exercise_submission
before insert or update on public.coding_exercise_submissions
for each row execute function public.guard_coding_exercise_submission();

create or replace function public.grade_coding_exercise_submission(
  p_submission_id uuid,
  p_status text,
  p_marks numeric,
  p_feedback text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  exercise_course_id uuid;
  exercise_max_marks numeric;
  submission_status text;
begin
  if p_status is null or p_status not in ('graded', 'returned') then
    raise exception 'Choose graded or returned as the review outcome.'
      using errcode = '22023';
  end if;

  select e.course_id, e.max_marks, s.status
    into exercise_course_id, exercise_max_marks, submission_status
  from public.coding_exercise_submissions s
  join public.coding_exercises e on e.id = s.exercise_id
  where s.id = p_submission_id;

  if not found
     or not public.is_approved_teacher_for(exercise_course_id)
     or submission_status not in ('submitted', 'graded', 'returned') then
    raise exception 'This submission is unavailable for review.'
      using errcode = '42501';
  end if;

  if p_status = 'graded'
     and (p_marks is null or p_marks < 0 or p_marks > exercise_max_marks) then
    raise exception 'Marks must be between zero and the exercise maximum.'
      using errcode = '22023';
  end if;

  perform set_config('innovexa.coding_submission_rpc', 'true', true);
  update public.coding_exercise_submissions
  set status = p_status,
      marks = case when p_status = 'graded' then p_marks else null end,
      feedback = nullif(trim(p_feedback), ''),
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where id = p_submission_id;

  return p_submission_id;
end;
$$;

alter table public.coding_exercises enable row level security;
alter table public.coding_exercise_submissions enable row level security;

drop policy if exists coding_exercises_read_scoped on public.coding_exercises;
create policy coding_exercises_read_scoped on public.coding_exercises
for select to authenticated
using (
  public.is_approved_admin()
  or public.is_approved_teacher_for(course_id)
  or (
    status = 'published'
    and public.is_approved_student_for(course_id)
  )
);

drop policy if exists coding_exercises_teacher_insert on public.coding_exercises;
create policy coding_exercises_teacher_insert on public.coding_exercises
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and public.is_approved_teacher_for(course_id)
);

drop policy if exists coding_exercises_teacher_update on public.coding_exercises;
create policy coding_exercises_teacher_update on public.coding_exercises
for update to authenticated
using (public.is_approved_teacher_for(course_id))
with check (
  public.is_approved_teacher_for(course_id)
  and created_by = (select auth.uid())
);

drop policy if exists coding_submissions_read_scoped
  on public.coding_exercise_submissions;
create policy coding_submissions_read_scoped on public.coding_exercise_submissions
for select to authenticated
using (
  public.is_approved_admin()
  or (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.coding_exercises e
      where e.id = exercise_id
        and public.is_approved_student_for(e.course_id)
    )
  )
  or exists (
    select 1 from public.coding_exercises e
    where e.id = coding_exercise_submissions.exercise_id
      and coding_exercise_submissions.status in ('submitted', 'returned', 'graded')
      and public.is_approved_teacher_for(e.course_id)
  )
);

drop policy if exists coding_submissions_student_insert
  on public.coding_exercise_submissions;
create policy coding_submissions_student_insert
on public.coding_exercise_submissions
for insert to authenticated
with check (
  student_id = (select auth.uid())
  and status = 'draft'
  and exists (
    select 1 from public.coding_exercises e
    where e.id = exercise_id
      and e.status = 'published'
      and public.is_approved_student_for(e.course_id)
  )
);

drop policy if exists coding_submissions_student_update
  on public.coding_exercise_submissions;
create policy coding_submissions_student_update
on public.coding_exercise_submissions
for update to authenticated
using (
  student_id = (select auth.uid())
  and status in ('draft', 'returned')
  and exists (
    select 1 from public.coding_exercises e
    where e.id = exercise_id
      and e.status = 'published'
      and public.is_approved_student_for(e.course_id)
  )
)
with check (
  student_id = (select auth.uid())
  and status in ('draft', 'submitted')
  and exists (
    select 1 from public.coding_exercises e
    where e.id = exercise_id
      and e.status = 'published'
      and public.is_approved_student_for(e.course_id)
  )
);

create or replace function public.mark_notification_read(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed_count bigint;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.approval_status = 'approved'::public.approval_status
      and p.role in ('student'::public.user_role, 'teacher'::public.user_role)
  ) then
    raise exception 'Only approved Students and Teachers can mark notifications read.'
      using errcode = '42501';
  end if;

  perform set_config('innovexa.mark_notification_read', 'true', true);
  update public.notifications n
  set read_at = coalesce(n.read_at, now())
  where n.id = p_notification_id
    and n.recipient_id = (select auth.uid());
  get diagnostics changed_count = row_count;
  return changed_count > 0;
end;
$$;

create or replace function public.guard_notification_read_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or public.is_approved_admin() then
    return new;
  end if;

  if current_setting('innovexa.mark_notification_read', true) = 'true'
     and new.id is not distinct from old.id
     and new.recipient_id is not distinct from old.recipient_id
     and new.title is not distinct from old.title
     and new.body is not distinct from old.body
     and new.link_path is not distinct from old.link_path
     and new.created_by is not distinct from old.created_by
     and new.created_at is not distinct from old.created_at
     and new.read_at is not null then
    return new;
  end if;

  raise exception 'Recipients may only mark their own notification as read.'
    using errcode = '42501';
end;
$$;

drop trigger if exists guard_notification_read_update on public.notifications;
create trigger guard_notification_read_update
before update on public.notifications
for each row execute function public.guard_notification_read_update();

revoke execute on function public.guard_coding_exercise_changes()
  from public, anon, authenticated;
revoke execute on function public.guard_coding_exercise_submission()
  from public, anon, authenticated;
revoke execute on function public.grade_coding_exercise_submission(uuid, text, numeric, text)
  from public, anon;
grant execute on function public.grade_coding_exercise_submission(uuid, text, numeric, text)
  to authenticated;
revoke execute on function public.mark_notification_read(uuid)
  from public, anon;
grant execute on function public.mark_notification_read(uuid)
  to authenticated;
revoke execute on function public.guard_notification_read_update()
  from public, anon, authenticated;
