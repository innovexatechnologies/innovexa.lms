-- Per-user daily execution limits for the self-hosted coding exercise runner.
-- Run after student_teacher_workflows.sql.

create table if not exists public.coding_execution_usage (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  usage_date date not null,
  run_count integer not null default 0 check (run_count >= 0)
);

alter table public.coding_execution_usage enable row level security;
revoke all on table public.coding_execution_usage from public, anon, authenticated;

create or replace function public.reserve_coding_execution(p_exercise_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  caller_role public.user_role;
  daily_limit integer;
  exercise_course_id uuid;
  exercise_status text;
  reserved_runs integer;
  utc_date date := (statement_timestamp() at time zone 'UTC')::date;
begin
  if caller_id is null then
    raise exception 'Sign in to run code.'
      using errcode = '42501';
  end if;

  select p.role
    into caller_role
  from public.profiles p
  where p.id = caller_id
    and p.approval_status = 'approved'::public.approval_status;

  if caller_role = 'student'::public.user_role then
    daily_limit := 50;
  elsif caller_role = 'teacher'::public.user_role then
    daily_limit := 100;
  else
    raise exception 'Only approved Students and Teachers can run code.'
      using errcode = '42501';
  end if;

  select e.course_id, e.status
    into exercise_course_id, exercise_status
  from public.coding_exercises e
  where e.id = p_exercise_id;

  if not found
     or (
       caller_role = 'student'::public.user_role
       and (
         exercise_status <> 'published'
         or not public.is_approved_student_for(exercise_course_id)
       )
     )
     or (
       caller_role = 'teacher'::public.user_role
       and not public.is_approved_teacher_for(exercise_course_id)
     ) then
    raise exception 'This coding exercise is unavailable to your account.'
      using errcode = '42501';
  end if;

  insert into public.coding_execution_usage (user_id, usage_date, run_count)
  values (caller_id, utc_date, 1)
  on conflict (user_id) do update
    set usage_date = excluded.usage_date,
        run_count = case
          when public.coding_execution_usage.usage_date = excluded.usage_date
            then public.coding_execution_usage.run_count + 1
          else 1
        end
    where public.coding_execution_usage.usage_date <> excluded.usage_date
       or public.coding_execution_usage.run_count < daily_limit
  returning run_count into reserved_runs;

  if reserved_runs is null then
    raise exception 'Daily code execution limit reached. Try again tomorrow.'
      using errcode = 'P0001';
  end if;

  return reserved_runs;
end;
$$;

revoke all on function public.reserve_coding_execution(uuid) from public, anon;
grant execute on function public.reserve_coding_execution(uuid) to authenticated;
