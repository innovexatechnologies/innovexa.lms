-- INNOVEXA.LMS unified assessments module
-- Run after database/schema.sql. This migration is idempotent.

do $$ begin
  create type public.assessment_type as enum ('assignment', 'project', 'quiz', 'test');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.assessment_mode as enum ('file', 'online');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.assessment_question_type as enum ('mcq', 'true_false', 'short_answer');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.assessment_submission_status as enum (
    'draft', 'submitted', 'expired', 'graded', 'returned'
  );
exception when duplicate_object then null;
end $$;

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.courses(id) on delete cascade,
  type public.assessment_type not null,
  mode public.assessment_mode not null,
  title text not null check (char_length(title) between 2 and 160),
  description text not null default '',
  instructions_path text,
  due_at timestamptz,
  duration_mins integer check (duration_mins is null or duration_mins > 0),
  allow_late_submission boolean not null default false,
  late_until timestamptz,
  strict_deadline boolean not null default true,
  allow_reattempt boolean not null default false,
  total_marks numeric(10,2) not null check (total_marks > 0),
  passing_marks numeric(10,2) not null default 0 check (passing_marks >= 0),
  status public.assessment_status not null default 'draft',
  created_by uuid not null references public.profiles(id) on delete restrict,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (passing_marks <= total_marks),
  check (late_until is null or due_at is null or late_until >= due_at),
  check (
    (type in ('quiz', 'test') and mode = 'online' and duration_mins is not null)
    or (type in ('assignment', 'project') and mode = 'file')
    or (type = 'test' and mode = 'file')
  )
);

create index if not exists assessments_batch_type_status_idx
  on public.assessments(batch_id, type, status, due_at);

create table if not exists public.assessment_questions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  question_type public.assessment_question_type not null,
  prompt text not null check (char_length(prompt) > 0),
  options jsonb not null default '[]'::jsonb,
  correct_option text,
  points numeric(8,2) not null check (points > 0),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (assessment_id, position),
  check (
    question_type = 'short_answer'::public.assessment_question_type
    or correct_option is not null
  )
);

create or replace function public.guard_assessment_question_marks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  maximum_marks numeric;
  current_points numeric;
begin
  select a.total_marks
    into maximum_marks
  from public.assessments a
  where a.id = new.assessment_id;

  if not found then
    raise exception 'Assessment does not exist.' using errcode = 'P0002';
  end if;
  if new.correct_option is null or char_length(trim(new.correct_option)) = 0 then
    raise exception 'Every question requires a correct answer.'
      using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(sum(q.points), 0)
      into current_points
    from public.assessment_questions q
    where q.assessment_id = new.assessment_id
      and q.id <> old.id;
  else
    select coalesce(sum(q.points), 0)
      into current_points
    from public.assessment_questions q
    where q.assessment_id = new.assessment_id;
  end if;

  if current_points + new.points > maximum_marks then
    raise exception 'Question points exceed the assessment total.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_assessment_question_marks on public.assessment_questions;
create trigger guard_assessment_question_marks
before insert or update on public.assessment_questions
for each row execute function public.guard_assessment_question_marks();

create table if not exists public.assessment_submissions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  attempt_number integer not null default 1 check (attempt_number > 0),
  status public.assessment_submission_status not null default 'draft',
  text_response text not null default '',
  file_path text,
  submitted_at timestamptz,
  attempt_started_at timestamptz,
  attempt_ends_at timestamptz,
  is_late boolean not null default false,
  late_by_minutes integer not null default 0 check (late_by_minutes >= 0),
  auto_score numeric(10,2),
  manual_score numeric(10,2),
  total_score numeric(10,2),
  feedback text,
  graded_by uuid references public.profiles(id) on delete set null,
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assessment_id, student_id, attempt_number),
  check (attempt_ends_at is null or attempt_started_at is null or attempt_ends_at > attempt_started_at)
);

create index if not exists assessment_submissions_assessment_status_idx
  on public.assessment_submissions(assessment_id, status, submitted_at);
create index if not exists assessment_submissions_student_idx
  on public.assessment_submissions(student_id, assessment_id, attempt_number desc);

create table if not exists public.assessment_answers (
  submission_id uuid not null references public.assessment_submissions(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id) on delete cascade,
  answer jsonb not null,
  awarded_marks numeric(8,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (submission_id, question_id)
);

create table if not exists public.batch_grading_weights (
  batch_id uuid primary key references public.courses(id) on delete cascade,
  assignment_weight numeric(5,2) not null default 20 check (assignment_weight >= 0),
  project_weight numeric(5,2) not null default 20 check (project_weight >= 0),
  quiz_weight numeric(5,2) not null default 30 check (quiz_weight >= 0),
  test_weight numeric(5,2) not null default 30 check (test_weight >= 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (
    assignment_weight + project_weight + quiz_weight + test_weight = 100
  )
);

create table if not exists public.batch_results (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  assignment_score numeric(7,2) not null default 0,
  project_score numeric(7,2) not null default 0,
  quiz_score numeric(7,2) not null default 0,
  test_score numeric(7,2) not null default 0,
  final_percentage numeric(5,2) not null default 0 check (final_percentage >= 0 and final_percentage <= 100),
  grade text,
  missing_count integer not null default 0 check (missing_count >= 0),
  ungraded_count integer not null default 0 check (ungraded_count >= 0),
  late_count integer not null default 0 check (late_count >= 0),
  published boolean not null default false,
  published_at timestamptz,
  calculated_at timestamptz not null default now(),
  calculated_by uuid references public.profiles(id) on delete set null,
  unique (batch_id, student_id)
);

create index if not exists batch_results_batch_published_idx
  on public.batch_results(batch_id, published, final_percentage desc);

create table if not exists public.assessment_audit_logs (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid references public.assessments(id) on delete set null,
  submission_id uuid references public.assessment_submissions(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists assessment_audit_logs_assessment_idx
  on public.assessment_audit_logs(assessment_id, created_at desc);
create index if not exists assessment_audit_logs_submission_idx
  on public.assessment_audit_logs(submission_id, created_at desc);

create or replace function public.set_assessment_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_assessment_updated_at on public.assessments;
create trigger set_assessment_updated_at
before update on public.assessments
for each row execute function public.set_assessment_updated_at();

drop trigger if exists set_assessment_submission_updated_at on public.assessment_submissions;
create trigger set_assessment_submission_updated_at
before update on public.assessment_submissions
for each row execute function public.set_assessment_updated_at();

create or replace function public.guard_assessment_submission_deadline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_record record;
begin
  if new.status <> 'submitted'::public.assessment_submission_status then
    return new;
  end if;

  select a.due_at, a.allow_late_submission, a.late_until, a.strict_deadline
    into assessment_record
  from public.assessments a
  where a.id = new.assessment_id;

  if assessment_record.due_at is null or now() <= assessment_record.due_at then
    new.is_late := false;
    new.late_by_minutes := 0;
    return new;
  end if;

  if assessment_record.strict_deadline then
    raise exception 'The assessment deadline has passed.'
      using errcode = 'P0001';
  end if;

  if not assessment_record.allow_late_submission
     or (
       assessment_record.late_until is not null
       and now() > assessment_record.late_until
     ) then
    raise exception 'Late submission is not allowed.'
      using errcode = 'P0001';
  end if;

  new.is_late := true;
  new.late_by_minutes := greatest(
    0,
    ceil(extract(epoch from (now() - assessment_record.due_at)) / 60)::integer
  );
  return new;
end;
$$;

drop trigger if exists guard_assessment_submission_deadline on public.assessment_submissions;
create trigger guard_assessment_submission_deadline
before insert or update of status, submitted_at on public.assessment_submissions
for each row execute function public.guard_assessment_submission_deadline();

create or replace function public.guard_assessment_submission_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_teacher boolean;
begin
  if auth.role() is distinct from 'authenticated' then
    return new;
  end if;

  if current_setting('innovexa.assessment_submit', true) = 'true' then
    return new;
  end if;

  select public.is_approved_teacher_for(a.batch_id)
    into is_teacher
  from public.assessments a
  where a.id = new.assessment_id;

  if is_teacher then
    if tg_op = 'UPDATE'
       and (
         new.assessment_id is distinct from old.assessment_id
         or new.student_id is distinct from old.student_id
         or new.attempt_number is distinct from old.attempt_number
         or new.file_path is distinct from old.file_path
         or new.text_response is distinct from old.text_response
         or new.attempt_started_at is distinct from old.attempt_started_at
         or new.attempt_ends_at is distinct from old.attempt_ends_at
       ) then
      raise exception 'Teachers cannot replace a student submission.'
        using errcode = '42501';
    end if;
    if new.status not in (
      'graded'::public.assessment_submission_status,
      'returned'::public.assessment_submission_status
    ) then
      raise exception 'Teachers may only grade or return submissions.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.student_id = (select auth.uid()) then
    if tg_op = 'UPDATE'
       and (
         new.auto_score is distinct from old.auto_score
         or new.manual_score is distinct from old.manual_score
         or new.total_score is distinct from old.total_score
         or new.feedback is distinct from old.feedback
         or new.graded_by is distinct from old.graded_by
         or new.graded_at is distinct from old.graded_at
         or new.status = 'graded'::public.assessment_submission_status
       ) then
      raise exception 'Students cannot change grading fields.'
        using errcode = '42501';
    end if;
    if new.status not in (
      'draft'::public.assessment_submission_status,
      'submitted'::public.assessment_submission_status,
      'returned'::public.assessment_submission_status
    ) then
      raise exception 'Invalid student submission status.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'This submission cannot be changed by the current user.'
    using errcode = '42501';
end;
$$;

drop trigger if exists guard_assessment_submission_fields on public.assessment_submissions;
create trigger guard_assessment_submission_fields
before insert or update on public.assessment_submissions
for each row execute function public.guard_assessment_submission_fields();

create or replace function public.audit_assessment_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT'
     or (
       tg_op = 'UPDATE'
       and (
         new.status is distinct from old.status
         or new.total_score is distinct from old.total_score
         or new.is_late is distinct from old.is_late
       )
     ) then
    insert into public.assessment_audit_logs(
      assessment_id, submission_id, actor_id, action, details
    )
    values (
      new.assessment_id,
      new.id,
      (select auth.uid()),
      case when tg_op = 'INSERT' then 'submission_created' else 'submission_updated' end,
      jsonb_build_object(
        'status', new.status,
        'total_score', new.total_score,
        'is_late', new.is_late,
        'late_by_minutes', new.late_by_minutes,
        'attempt_number', new.attempt_number
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists audit_assessment_submission on public.assessment_submissions;
create trigger audit_assessment_submission
after insert or update on public.assessment_submissions
for each row execute function public.audit_assessment_submission();

create or replace function public.start_assessment_attempt(p_assessment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_record record;
  existing_submission uuid;
  next_attempt integer;
begin
  select a.id, a.batch_id, a.type, a.mode, a.status, a.duration_mins,
         a.due_at, a.allow_late_submission, a.late_until,
         a.strict_deadline, a.allow_reattempt
    into assessment_record
  from public.assessments a
  where a.id = p_assessment_id
  for update;

  if not found
     or assessment_record.type not in ('quiz', 'test')
     or assessment_record.mode <> 'online'
     or assessment_record.status <> 'published'
     or not public.is_approved_student_for(assessment_record.batch_id) then
    raise exception 'Assessment is unavailable.' using errcode = '42501';
  end if;

  if assessment_record.due_at is not null
     and now() > assessment_record.due_at
     and (
       assessment_record.strict_deadline
       or not assessment_record.allow_late_submission
       or (
         assessment_record.late_until is not null
         and now() > assessment_record.late_until
       )
     ) then
    raise exception 'The assessment deadline has passed.' using errcode = 'P0001';
  end if;

  select s.id
    into existing_submission
  from public.assessment_submissions s
  where s.assessment_id = p_assessment_id
    and s.student_id = (select auth.uid())
    and s.status = 'draft'
  order by s.attempt_number desc
  limit 1;

  if existing_submission is not null then
    return existing_submission;
  end if;

  select coalesce(max(s.attempt_number), 0) + 1
    into next_attempt
  from public.assessment_submissions s
  where s.assessment_id = p_assessment_id
    and s.student_id = (select auth.uid());

  if next_attempt > 1 and not assessment_record.allow_reattempt then
    raise exception 'A re-attempt is not allowed.' using errcode = 'P0001';
  end if;

  insert into public.assessment_submissions(
    assessment_id, student_id, attempt_number, status,
    attempt_started_at, attempt_ends_at
  )
  values (
    p_assessment_id,
    (select auth.uid()),
    next_attempt,
    'draft',
    now(),
    now() + make_interval(mins => assessment_record.duration_mins)
  )
  returning id into existing_submission;

  return existing_submission;
end;
$$;

create or replace function public.get_assessment_questions(p_assessment_id uuid)
returns table (
  question_id uuid,
  question_type public.assessment_question_type,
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
  assessment_record record;
begin
  select a.batch_id, a.type, a.mode, a.status
    into assessment_record
  from public.assessments a
  where a.id = p_assessment_id;

  if not found
     or assessment_record.status <> 'published'
     or assessment_record.type not in ('quiz', 'test')
     or assessment_record.mode <> 'online'
     or not public.is_approved_student_for(assessment_record.batch_id) then
    raise exception 'Assessment questions are unavailable.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.assessment_submissions s
    where s.assessment_id = p_assessment_id
      and s.student_id = (select auth.uid())
      and s.status = 'draft'
      and s.attempt_ends_at > now()
  ) then
    raise exception 'Start an active attempt before viewing questions.'
      using errcode = '42501';
  end if;

  return query
    select q.id, q.question_type, q.prompt, q.options, q.points
    from public.assessment_questions q
    where q.assessment_id = p_assessment_id
    order by q.position;
end;
$$;

create or replace function public.submit_assessment_attempt(p_submission_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  submission_record record;
  final_score numeric;
  timed_out boolean;
begin
  select s.id, s.assessment_id, s.student_id, s.status,
         s.attempt_ends_at, a.batch_id, a.type, a.mode,
         a.status as assessment_status
    into submission_record
  from public.assessment_submissions s
  join public.assessments a on a.id = s.assessment_id
  where s.id = p_submission_id
  for update of s;

  if not found
     or submission_record.student_id <> (select auth.uid())
     or submission_record.status <> 'draft'
     or submission_record.assessment_status <> 'published'
     or submission_record.type not in ('quiz', 'test')
     or submission_record.mode <> 'online'
     or not public.is_approved_student_for(submission_record.batch_id) then
    raise exception 'Assessment attempt is unavailable.' using errcode = '42501';
  end if;

  timed_out := submission_record.attempt_ends_at is not null
    and now() > submission_record.attempt_ends_at;

  if current_setting('innovexa.assessment_submit', true) is distinct from 'true' then
    perform set_config('innovexa.assessment_submit', 'true', true);
  end if;

  update public.assessment_answers aa
  set awarded_marks = case
    when lower(trim(aa.answer #>> '{}')) =
         lower(trim(q.correct_option))
      then q.points
      else 0
  end
  from public.assessment_questions q
  where aa.submission_id = p_submission_id
    and q.id = aa.question_id
    and q.question_type in (
      'mcq'::public.assessment_question_type,
      'true_false'::public.assessment_question_type,
      'short_answer'::public.assessment_question_type
    );

  select coalesce(sum(aa.awarded_marks), 0)
    into final_score
  from public.assessment_answers aa
  where aa.submission_id = p_submission_id;

  update public.assessment_submissions
  set auto_score = final_score,
      total_score = final_score,
      status = case
        when timed_out then 'expired'::public.assessment_submission_status
        else 'submitted'::public.assessment_submission_status
      end,
      submitted_at = now()
  where id = p_submission_id;

  return final_score;
end;
$$;

create or replace function public.submit_assessment_submission(
  p_assessment_id uuid,
  p_file_path text,
  p_text_response text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_record record;
  existing_submission record;
  next_attempt integer;
begin
  select a.id, a.batch_id, a.type, a.mode, a.status, a.allow_reattempt
    into assessment_record
  from public.assessments a
  where a.id = p_assessment_id
  for update;

  if not found
     or assessment_record.type not in ('assignment', 'project', 'test')
     or assessment_record.mode <> 'file'
     or assessment_record.status <> 'published'
     or not public.is_approved_student_for(assessment_record.batch_id) then
    raise exception 'Assessment is unavailable.' using errcode = '42501';
  end if;

  if p_file_path is null
     or p_file_path not like (
       assessment_record.batch_id::text || '/' ||
       p_assessment_id::text || '/' ||
       (select auth.uid())::text || '/%'
     ) then
    raise exception 'The submitted file path is invalid.' using errcode = '22023';
  end if;

  select s.id, s.status, s.attempt_number
    into existing_submission
  from public.assessment_submissions s
  where s.assessment_id = p_assessment_id
    and s.student_id = (select auth.uid())
  order by s.attempt_number desc
  limit 1;

  if found and existing_submission.status = 'returned' then
    update public.assessment_submissions
    set status = 'submitted',
        file_path = p_file_path,
        text_response = coalesce(p_text_response, ''),
        submitted_at = now(),
        feedback = null
    where id = existing_submission.id;
    return existing_submission.id;
  end if;

  if found and existing_submission.status in ('submitted', 'graded') then
    if not assessment_record.allow_reattempt then
      raise exception 'A re-attempt is not allowed.' using errcode = 'P0001';
    end if;
    next_attempt := existing_submission.attempt_number + 1;
  else
    next_attempt := 1;
  end if;

  insert into public.assessment_submissions(
    assessment_id, student_id, attempt_number, status,
    file_path, text_response, submitted_at
  )
  values (
    p_assessment_id,
    (select auth.uid()),
    next_attempt,
    'submitted',
    p_file_path,
    coalesce(p_text_response, ''),
    now()
  )
  returning id into existing_submission.id;

  return existing_submission.id;
end;
$$;

create or replace function public.grade_assessment_submission(
  p_submission_id uuid,
  p_score numeric,
  p_feedback text default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  submission_record record;
begin
  select s.id, s.assessment_id, s.student_id, s.status,
         a.batch_id, a.total_marks
    into submission_record
  from public.assessment_submissions s
  join public.assessments a on a.id = s.assessment_id
  where s.id = p_submission_id
  for update of s;

  if not found
     or submission_record.status not in ('submitted', 'expired', 'graded')
     or not public.is_approved_teacher_for(submission_record.batch_id) then
    raise exception 'Submission is unavailable for grading.' using errcode = '42501';
  end if;
  if p_score is null or p_score < 0 or p_score > submission_record.total_marks then
    raise exception 'The grade is outside the assessment total.'
      using errcode = '22023';
  end if;

  update public.assessment_submissions
  set manual_score = p_score,
      total_score = p_score,
      feedback = nullif(trim(p_feedback), ''),
      graded_by = (select auth.uid()),
      graded_at = now(),
      status = 'graded'
  where id = p_submission_id;

  return p_score;
end;
$$;

create or replace function public.calculate_batch_results(p_batch_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  student_record record;
  result_count integer := 0;
  assignment_weight numeric;
  project_weight numeric;
  quiz_weight numeric;
  test_weight numeric;
  assignment_percent numeric;
  project_percent numeric;
  quiz_percent numeric;
  test_percent numeric;
  final_percent numeric;
  missing integer;
  ungraded integer;
  late integer;
begin
  if not public.is_approved_admin()
     and not public.is_approved_teacher_for(p_batch_id) then
    raise exception 'Only an assigned teacher or administrator can calculate results.'
      using errcode = '42501';
  end if;

  select w.assignment_weight, w.project_weight, w.quiz_weight, w.test_weight
    into assignment_weight, project_weight, quiz_weight, test_weight
  from public.batch_grading_weights w
  where w.batch_id = p_batch_id;

  if not found then
    insert into public.batch_grading_weights(batch_id)
    values (p_batch_id);
    assignment_weight := 20;
    project_weight := 20;
    quiz_weight := 30;
    test_weight := 30;
  end if;

  for student_record in
    select e.student_id
    from public.enrollments e
    where e.course_id = p_batch_id
      and e.status = 'approved'
  loop
      select
        coalesce(
          sum(s.total_score) filter (where a.type = 'assignment')
          / nullif(sum(a.total_marks) filter (where a.type = 'assignment'), 0) * 100,
          0
        ),
        coalesce(
          sum(s.total_score) filter (where a.type = 'project')
          / nullif(sum(a.total_marks) filter (where a.type = 'project'), 0) * 100,
          0
        ),
        coalesce(
          sum(s.total_score) filter (where a.type = 'quiz')
          / nullif(sum(a.total_marks) filter (where a.type = 'quiz'), 0) * 100,
          0
        ),
        coalesce(
          sum(s.total_score) filter (where a.type = 'test')
          / nullif(sum(a.total_marks) filter (where a.type = 'test'), 0) * 100,
          0
        )
    into assignment_percent, project_percent, quiz_percent, test_percent
    from public.assessments a
    left join lateral (
      select s.total_score
      from public.assessment_submissions s
      where s.assessment_id = a.id
        and s.student_id = student_record.student_id
        and s.status = 'graded'
      order by s.attempt_number desc
      limit 1
    ) s on true
    where a.batch_id = p_batch_id
      and a.status = 'published';

    select count(*) into missing
    from public.assessments a
    where a.batch_id = p_batch_id
      and a.status = 'published'
      and not exists (
        select 1
        from public.assessment_submissions s
        where s.assessment_id = a.id
          and s.student_id = student_record.student_id
      );

    select count(*) into ungraded
    from public.assessments a
    where a.batch_id = p_batch_id
      and a.status = 'published'
      and exists (
        select 1
        from public.assessment_submissions s
        where s.assessment_id = a.id
          and s.student_id = student_record.student_id
          and s.status in ('submitted', 'expired', 'returned')
      );

    select count(*) into late
    from public.assessment_submissions s
    join public.assessments a on a.id = s.assessment_id
    where a.batch_id = p_batch_id
      and s.student_id = student_record.student_id
      and s.is_late;

    final_percent :=
      assignment_percent * assignment_weight / 100 +
      project_percent * project_weight / 100 +
      quiz_percent * quiz_weight / 100 +
      test_percent * test_weight / 100;

    insert into public.batch_results(
      batch_id, student_id, assignment_score, project_score, quiz_score,
      test_score, final_percentage, grade, missing_count, ungraded_count,
      late_count, published, published_at, calculated_by
    )
    values (
      p_batch_id,
      student_record.student_id,
      assignment_percent,
      project_percent,
      quiz_percent,
      test_percent,
      final_percent,
      case
        when final_percent >= 90 then 'A'
        when final_percent >= 80 then 'B'
        when final_percent >= 70 then 'C'
        when final_percent >= 60 then 'D'
        else 'F'
      end,
      missing,
      ungraded,
      late,
      false,
      null,
      (select auth.uid())
    )
    on conflict (batch_id, student_id) do update
    set assignment_score = excluded.assignment_score,
        project_score = excluded.project_score,
        quiz_score = excluded.quiz_score,
        test_score = excluded.test_score,
        final_percentage = excluded.final_percentage,
        grade = excluded.grade,
        missing_count = excluded.missing_count,
        ungraded_count = excluded.ungraded_count,
        late_count = excluded.late_count,
        published = false,
        published_at = null,
        calculated_at = now(),
        calculated_by = excluded.calculated_by;
    result_count := result_count + 1;
  end loop;

  return result_count;
end;
$$;

create or replace function public.publish_batch_results(p_batch_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_count integer;
begin
  if not public.is_approved_admin()
     and not public.is_approved_teacher_for(p_batch_id) then
    raise exception 'Only an assigned teacher or administrator can publish results.'
      using errcode = '42501';
  end if;

  update public.batch_results
  set published = true,
      published_at = now()
  where batch_id = p_batch_id;
  get diagnostics updated_count = row_count;

  if updated_count = 0 then
    raise exception 'Calculate batch results before publishing.'
      using errcode = 'P0001';
  end if;
  return updated_count;
end;
$$;

-- RLS
alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.assessment_submissions enable row level security;
alter table public.assessment_answers enable row level security;
alter table public.batch_grading_weights enable row level security;
alter table public.batch_results enable row level security;
alter table public.assessment_audit_logs enable row level security;

drop policy if exists assessments_read_scoped on public.assessments;
create policy assessments_read_scoped on public.assessments for select to authenticated
using (
  public.is_approved_admin()
  or public.is_approved_teacher_for(batch_id)
  or (
    status = 'published'
    and public.is_approved_student_for(batch_id)
  )
);

drop policy if exists assessments_teacher_manage on public.assessments;
create policy assessments_teacher_manage on public.assessments for all to authenticated
using (public.is_approved_teacher_for(batch_id))
with check (public.is_approved_teacher_for(batch_id));

drop policy if exists assessment_questions_staff_read on public.assessment_questions;
create policy assessment_questions_staff_read on public.assessment_questions for select to authenticated
using (
  public.is_approved_admin()
  or exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and public.is_approved_teacher_for(a.batch_id)
  )
);

drop policy if exists assessment_questions_teacher_manage on public.assessment_questions;
create policy assessment_questions_teacher_manage on public.assessment_questions for all to authenticated
using (exists (
  select 1 from public.assessments a
  where a.id = assessment_id
    and public.is_approved_teacher_for(a.batch_id)
))
with check (exists (
  select 1 from public.assessments a
  where a.id = assessment_id
    and public.is_approved_teacher_for(a.batch_id)
));

drop policy if exists assessment_submissions_read_scoped on public.assessment_submissions;
create policy assessment_submissions_read_scoped on public.assessment_submissions for select to authenticated
using (
  public.is_approved_admin()
  or (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.assessments a
      where a.id = assessment_id
        and public.is_approved_student_for(a.batch_id)
    )
  )
  or exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and public.is_approved_teacher_for(a.batch_id)
  )
);

drop policy if exists assessment_submissions_student_manage on public.assessment_submissions;
create policy assessment_submissions_student_manage on public.assessment_submissions for insert to authenticated
with check (
  student_id = (select auth.uid())
  and status in ('draft', 'submitted', 'returned')
  and exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and a.status = 'published'
      and public.is_approved_student_for(a.batch_id)
  )
);

drop policy if exists assessment_submissions_student_update on public.assessment_submissions;
create policy assessment_submissions_student_update on public.assessment_submissions for update to authenticated
using (
  student_id = (select auth.uid())
  and status in ('draft', 'returned')
)
with check (
  student_id = (select auth.uid())
  and status in ('draft', 'submitted', 'returned')
);

drop policy if exists assessment_submissions_teacher_grade on public.assessment_submissions;
create policy assessment_submissions_teacher_grade on public.assessment_submissions for update to authenticated
using (exists (
  select 1 from public.assessments a
  where a.id = assessment_id
    and public.is_approved_teacher_for(a.batch_id)
))
with check (exists (
  select 1 from public.assessments a
  where a.id = assessment_id
    and public.is_approved_teacher_for(a.batch_id)
));

drop policy if exists assessment_answers_read_scoped on public.assessment_answers;
create policy assessment_answers_read_scoped on public.assessment_answers for select to authenticated
using (
  public.is_approved_admin()
  or exists (
    select 1
    from public.assessment_submissions s
    join public.assessments a on a.id = s.assessment_id
    where s.id = submission_id
      and (
        s.student_id = (select auth.uid())
        or public.is_approved_teacher_for(a.batch_id)
      )
  )
);

drop policy if exists assessment_answers_student_manage on public.assessment_answers;
create policy assessment_answers_student_manage on public.assessment_answers for all to authenticated
using (exists (
  select 1
  from public.assessment_submissions s
  join public.assessments a on a.id = s.assessment_id
  where s.id = submission_id
    and s.student_id = (select auth.uid())
    and s.status = 'draft'
    and public.is_approved_student_for(a.batch_id)
))
with check (exists (
  select 1
  from public.assessment_submissions s
  join public.assessments a on a.id = s.assessment_id
  where s.id = submission_id
    and s.student_id = (select auth.uid())
    and s.status = 'draft'
    and public.is_approved_student_for(a.batch_id)
));

drop policy if exists batch_weights_read on public.batch_grading_weights;
create policy batch_weights_read on public.batch_grading_weights for select to authenticated
using (
  public.is_approved_admin()
  or public.is_approved_teacher_for(batch_id)
);

drop policy if exists batch_weights_manage on public.batch_grading_weights;
create policy batch_weights_manage on public.batch_grading_weights for all to authenticated
using (
  public.is_approved_admin()
  or public.is_approved_teacher_for(batch_id)
)
with check (
  public.is_approved_admin()
  or public.is_approved_teacher_for(batch_id)
);

drop policy if exists batch_results_read_scoped on public.batch_results;
create policy batch_results_read_scoped on public.batch_results for select to authenticated
using (
  public.is_approved_admin()
  or public.is_approved_teacher_for(batch_id)
  or (
    published
    and student_id = (select auth.uid())
    and public.is_approved_student_for(batch_id)
  )
);

drop policy if exists assessment_audit_read on public.assessment_audit_logs;
create policy assessment_audit_read on public.assessment_audit_logs for select to authenticated
using (
  public.is_approved_admin()
  or exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and public.is_approved_teacher_for(a.batch_id)
  )
);

-- Private assessment submission bucket and path-scoped policies.
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'assessment-submissions',
  'assessment-submissions',
  false,
  52428800,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'application/zip',
    'application/json'
  ]::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists assessment_submissions_storage_read on storage.objects;
create policy assessment_submissions_storage_read on storage.objects for select to authenticated
using (
  bucket_id = 'assessment-submissions'
  and (
    public.is_approved_admin()
    or (
      (storage.foldername(name))[3] = (select auth.uid())::text
      and exists (
        select 1 from public.assessments a
        where a.id::text = (storage.foldername(name))[2]
          and a.batch_id::text = (storage.foldername(name))[1]
          and public.is_approved_student_for(a.batch_id)
      )
    )
    or exists (
      select 1 from public.assessments a
      where a.id::text = (storage.foldername(name))[2]
        and a.batch_id::text = (storage.foldername(name))[1]
        and public.is_approved_teacher_for(a.batch_id)
    )
  )
);

drop policy if exists assessment_submissions_storage_insert on storage.objects;
create policy assessment_submissions_storage_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'assessment-submissions'
  and (storage.foldername(name))[3] = (select auth.uid())::text
  and exists (
    select 1 from public.assessments a
    where a.id::text = (storage.foldername(name))[2]
      and a.batch_id::text = (storage.foldername(name))[1]
      and a.status = 'published'
      and public.is_approved_student_for(a.batch_id)
  )
);

drop policy if exists assessment_submissions_storage_update on storage.objects;
create policy assessment_submissions_storage_update on storage.objects for update to authenticated
using (
  bucket_id = 'assessment-submissions'
  and (storage.foldername(name))[3] = (select auth.uid())::text
)
with check (
  bucket_id = 'assessment-submissions'
  and (storage.foldername(name))[3] = (select auth.uid())::text
  and exists (
    select 1 from public.assessments a
    where a.id::text = (storage.foldername(name))[2]
      and a.batch_id::text = (storage.foldername(name))[1]
      and public.is_approved_student_for(a.batch_id)
  )
);

drop policy if exists assessment_submissions_storage_delete on storage.objects;
create policy assessment_submissions_storage_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'assessment-submissions'
  and (storage.foldername(name))[3] = (select auth.uid())::text
);

revoke execute on function public.start_assessment_attempt(uuid) from public, anon;
revoke execute on function public.get_assessment_questions(uuid) from public, anon;
revoke execute on function public.submit_assessment_attempt(uuid) from public, anon;
revoke execute on function public.submit_assessment_submission(uuid, text, text) from public, anon;
revoke execute on function public.grade_assessment_submission(uuid, numeric, text) from public, anon;
revoke execute on function public.calculate_batch_results(uuid) from public, anon;
revoke execute on function public.publish_batch_results(uuid) from public, anon;

grant execute on function public.start_assessment_attempt(uuid) to authenticated;
grant execute on function public.get_assessment_questions(uuid) to authenticated;
grant execute on function public.submit_assessment_attempt(uuid) to authenticated;
grant execute on function public.submit_assessment_submission(uuid, text, text) to authenticated;
grant execute on function public.grade_assessment_submission(uuid, numeric, text) to authenticated;
grant execute on function public.calculate_batch_results(uuid) to authenticated;
grant execute on function public.publish_batch_results(uuid) to authenticated;
