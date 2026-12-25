-- INNOVEXA.LMS automated Teacher attendance.
-- Run after database/schema.sql, database/lms_management_schema.sql,
-- and database/attendance_schema.sql.

create extension if not exists btree_gist;
create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.is_valid_teacher_active_days(p_days smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    cardinality(p_days) between 1 and 7
    and p_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and cardinality(p_days) = (
      select count(distinct day_number)::integer
      from unnest(p_days) as days(day_number)
    ),
    false
  );
$$;

create table if not exists public.teacher_schedules (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  start_time time not null,
  end_time time not null,
  grace_minutes integer not null default 15 check (grace_minutes between 0 and 720),
  active_days smallint[] not null default array[1, 2, 3, 4, 5]::smallint[],
  effective_from date not null default current_date,
  effective_to date,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teacher_schedules_teacher_effective_from_key unique (teacher_id, effective_from),
  constraint teacher_schedules_effective_dates_check
    check (effective_to is null or effective_to >= effective_from),
  constraint teacher_schedules_shift_times_check check (start_time < end_time),
  constraint teacher_schedules_active_days_check
    check (public.is_valid_teacher_active_days(active_days))
);

create index if not exists teacher_schedules_teacher_dates_idx
  on public.teacher_schedules (teacher_id, effective_from, effective_to);

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.teacher_schedules'::regclass
      and conname = 'teacher_schedules_no_overlap'
  ) then
    alter table public.teacher_schedules
      add constraint teacher_schedules_no_overlap
      exclude using gist (
        teacher_id with =,
        (daterange(
          effective_from,
          case when effective_to is null then null else effective_to + 1 end,
          '[)'
        )) with &&
      );
  end if;
end;
$$;

create table if not exists public.teacher_leaves (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid references public.profiles(id) on delete cascade,
  leave_date date not null,
  leave_kind text not null check (leave_kind in ('leave', 'holiday')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reason text not null check (char_length(trim(reason)) between 2 and 1000),
  created_by uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teacher_leaves_scope_check check (
    (leave_kind = 'leave' and teacher_id is not null)
    or (leave_kind = 'holiday' and teacher_id is null)
  )
);

create unique index if not exists teacher_leaves_teacher_date_unique
  on public.teacher_leaves (teacher_id, leave_date)
  where leave_kind = 'leave' and teacher_id is not null;
create unique index if not exists teacher_leaves_holiday_date_unique
  on public.teacher_leaves (leave_date)
  where leave_kind = 'holiday' and teacher_id is null;
create index if not exists teacher_leaves_date_status_idx
  on public.teacher_leaves (leave_date, status);

alter table public.teacher_attendance
  add column if not exists check_in_at timestamptz,
  add column if not exists check_out_at timestamptz,
  add column if not exists worked_minutes integer,
  add column if not exists mark_source text not null default 'admin',
  add column if not exists marked_by_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists overridden_by uuid references public.profiles(id) on delete set null,
  add column if not exists overridden_at timestamptz,
  add column if not exists override_reason text,
  add column if not exists previous_status text;

do $$
declare
  marked_by_foreign_key record;
begin
  for marked_by_foreign_key in
    select distinct constraint_row.conname
    from pg_catalog.pg_constraint constraint_row
    cross join lateral unnest(constraint_row.conkey) as key_row(attnum)
    join pg_catalog.pg_attribute attribute_row
      on attribute_row.attrelid = constraint_row.conrelid
      and attribute_row.attnum = key_row.attnum
    where constraint_row.conrelid = 'public.teacher_attendance'::regclass
      and constraint_row.contype = 'f'
      and attribute_row.attname = 'marked_by'
  loop
    execute pg_catalog.format(
      'alter table public.teacher_attendance drop constraint %I',
      marked_by_foreign_key.conname
    );
  end loop;
end;
$$;

alter table public.teacher_attendance
  alter column marked_by type text using marked_by::text;

update public.teacher_attendance
set marked_by_profile_id = marked_by::uuid
where marked_by_profile_id is null
  and marked_by ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

insert into public.teacher_leaves (
  teacher_id,
  leave_date,
  leave_kind,
  status,
  reason,
  created_by,
  reviewed_by,
  reviewed_at
)
select
  attendance.teacher_id,
  attendance.attendance_date,
  'leave',
  'approved',
  'Migrated from an existing Admin-marked leave attendance record.',
  attendance.teacher_id,
  attendance.marked_by_profile_id,
  attendance.created_at
from public.teacher_attendance attendance
where attendance.status = 'leave'
on conflict do nothing;

do $$
declare
  status_constraint record;
begin
  for status_constraint in
    select conname
    from pg_catalog.pg_constraint
    where conrelid = 'public.teacher_attendance'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute pg_catalog.format(
      'alter table public.teacher_attendance drop constraint %I',
      status_constraint.conname
    );
  end loop;
end;
$$;

update public.teacher_attendance
set status = 'approved_leave'
where status = 'leave';

alter table public.teacher_attendance
  drop constraint if exists teacher_attendance_status_check,
  drop constraint if exists teacher_attendance_mark_source_check,
  drop constraint if exists teacher_attendance_worked_minutes_check,
  drop constraint if exists teacher_attendance_checkout_requires_checkin,
  drop constraint if exists teacher_attendance_checkout_after_checkin,
  drop constraint if exists teacher_attendance_override_audit_check;

alter table public.teacher_attendance
  add constraint teacher_attendance_status_check
    check (status in ('present', 'late', 'absent', 'approved_leave')),
  add constraint teacher_attendance_mark_source_check
    check (mark_source in ('teacher', 'admin', 'system')),
  add constraint teacher_attendance_worked_minutes_check
    check (worked_minutes is null or worked_minutes >= 0),
  add constraint teacher_attendance_checkout_requires_checkin
    check (check_out_at is null or check_in_at is not null),
  add constraint teacher_attendance_checkout_after_checkin
    check (check_out_at is null or check_out_at >= check_in_at),
  add constraint teacher_attendance_override_audit_check
    check (
      (overridden_by is null and overridden_at is null and override_reason is null)
      or (
        overridden_by is not null
        and overridden_at is not null
        and override_reason is not null
        and char_length(trim(override_reason)) between 2 and 1000
      )
    );

create unique index if not exists teacher_attendance_teacher_date_unique
  on public.teacher_attendance (teacher_id, attendance_date);
create index if not exists teacher_attendance_date_status_idx
  on public.teacher_attendance (attendance_date, status);
create index if not exists teacher_attendance_teacher_date_status_idx
  on public.teacher_attendance (teacher_id, attendance_date desc, status);

create table if not exists public.teacher_attendance_audit (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.teacher_attendance(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  attendance_date date not null,
  previous_status text,
  new_status text not null check (new_status in ('present', 'late', 'absent', 'approved_leave')),
  previous_check_in_at timestamptz,
  previous_check_out_at timestamptz,
  check_in_at timestamptz,
  check_out_at timestamptz,
  overridden_by uuid not null references public.profiles(id) on delete restrict,
  overridden_at timestamptz not null default now(),
  override_reason text not null check (char_length(trim(override_reason)) between 2 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists teacher_attendance_audit_date_idx
  on public.teacher_attendance_audit (attendance_date desc, overridden_at desc);
create index if not exists teacher_attendance_audit_teacher_date_idx
  on public.teacher_attendance_audit (teacher_id, attendance_date desc);

drop trigger if exists teacher_schedules_set_updated_at on public.teacher_schedules;
create trigger teacher_schedules_set_updated_at
before update on public.teacher_schedules
for each row execute function public.set_updated_at();

drop trigger if exists teacher_leaves_set_updated_at on public.teacher_leaves;
create trigger teacher_leaves_set_updated_at
before update on public.teacher_leaves
for each row execute function public.set_updated_at();

drop trigger if exists teacher_attendance_set_updated_at on public.teacher_attendance;
create trigger teacher_attendance_set_updated_at
before update on public.teacher_attendance
for each row execute function public.set_updated_at();

create or replace function public.is_approved_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles teacher
    where teacher.id = (select auth.uid())
      and teacher.role = 'teacher'::public.user_role
      and teacher.approval_status = 'approved'::public.approval_status
  );
$$;

create or replace function public.admin_save_teacher_schedule(
  p_teacher_id uuid,
  p_start_time time,
  p_end_time time,
  p_grace_minutes integer,
  p_active_days smallint[],
  p_effective_from date,
  p_effective_to date
)
returns public.teacher_schedules
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  next_schedule_start date;
  resolved_effective_to date;
  saved_schedule public.teacher_schedules%rowtype;
begin
  if actor_id is null or not public.is_approved_admin() then
    raise exception 'Only an approved Admin can assign Teacher schedules.'
      using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles teacher
    where teacher.id = p_teacher_id
      and teacher.role = 'teacher'::public.user_role
      and teacher.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Choose an approved Teacher.'
      using errcode = '22023';
  end if;
  if p_start_time is null or p_end_time is null or p_start_time >= p_end_time then
    raise exception 'Shift end time must be later than shift start time.'
      using errcode = '22023';
  end if;
  if p_grace_minutes is null or p_grace_minutes not between 0 and 720 then
    raise exception 'Grace minutes must be between 0 and 720.'
      using errcode = '22023';
  end if;
  if not public.is_valid_teacher_active_days(p_active_days) then
    raise exception 'Select one or more valid active weekdays.'
      using errcode = '22023';
  end if;
  if p_effective_from is null
     or p_effective_from < current_date
     or (p_effective_to is not null and p_effective_to < p_effective_from) then
    raise exception 'Schedule dates must start today or later and end on or after the start date.'
      using errcode = '22023';
  end if;

  select min(schedule.effective_from)
    into next_schedule_start
  from public.teacher_schedules schedule
  where schedule.teacher_id = p_teacher_id
    and schedule.effective_from > p_effective_from;

  resolved_effective_to := p_effective_to;
  if resolved_effective_to is null and next_schedule_start is not null then
    resolved_effective_to := next_schedule_start - 1;
  end if;
  if resolved_effective_to is not null and resolved_effective_to < p_effective_from then
    raise exception 'The schedule dates overlap an existing schedule.'
      using errcode = '23P01';
  end if;

  update public.teacher_schedules schedule
  set effective_to = p_effective_from - 1
  where schedule.teacher_id = p_teacher_id
    and schedule.effective_from < p_effective_from
    and (schedule.effective_to is null or schedule.effective_to >= p_effective_from);

  insert into public.teacher_schedules (
    teacher_id,
    start_time,
    end_time,
    grace_minutes,
    active_days,
    effective_from,
    effective_to,
    created_by
  )
  values (
    p_teacher_id,
    p_start_time,
    p_end_time,
    p_grace_minutes,
    p_active_days,
    p_effective_from,
    resolved_effective_to,
    actor_id
  )
  on conflict (teacher_id, effective_from) do update
    set start_time = excluded.start_time,
        end_time = excluded.end_time,
        grace_minutes = excluded.grace_minutes,
        active_days = excluded.active_days,
        effective_to = excluded.effective_to,
        created_by = excluded.created_by
  returning * into saved_schedule;

  return saved_schedule;
end;
$$;

create or replace function public.teacher_attendance_today()
returns table (
  attendance_date date,
  is_scheduled boolean,
  shift_start time,
  shift_end time,
  grace_minutes integer,
  approved_leave boolean,
  holiday boolean,
  attendance_id uuid,
  status text,
  check_in_at timestamptz,
  check_out_at timestamptz,
  worked_minutes integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  today_date date := current_date;
begin
  if actor_id is null or not public.is_approved_teacher() then
    raise exception 'Only an approved Teacher can view Teacher attendance.'
      using errcode = '42501';
  end if;

  return query
  select
    today_date,
    coalesce(
      schedule.id is not null
      and today_date between schedule.effective_from and coalesce(schedule.effective_to, today_date)
      and extract(isodow from today_date)::smallint = any(schedule.active_days),
      false
    ),
    schedule.start_time,
    schedule.end_time,
    schedule.grace_minutes,
    exists (
      select 1 from public.teacher_leaves leave_row
      where leave_row.teacher_id = actor_id
        and leave_row.leave_date = today_date
        and leave_row.leave_kind = 'leave'
        and leave_row.status = 'approved'
    ),
    exists (
      select 1 from public.teacher_leaves holiday_row
      where holiday_row.teacher_id is null
        and holiday_row.leave_date = today_date
        and holiday_row.leave_kind = 'holiday'
        and holiday_row.status = 'approved'
    ),
    attendance.id,
    attendance.status,
    attendance.check_in_at,
    attendance.check_out_at,
    attendance.worked_minutes
  from (select today_date as day_value) current_day
  left join lateral (
    select assigned_schedule.*
    from public.teacher_schedules assigned_schedule
    where assigned_schedule.teacher_id = actor_id
      and current_day.day_value >= assigned_schedule.effective_from
      and (assigned_schedule.effective_to is null or current_day.day_value <= assigned_schedule.effective_to)
    order by assigned_schedule.effective_from desc
    limit 1
  ) schedule on true
  left join public.teacher_attendance attendance
    on attendance.teacher_id = actor_id
    and attendance.attendance_date = current_day.day_value;
end;
$$;

create or replace function public.admin_teacher_attendance_today()
returns table (
  attendance_date date,
  present_count integer,
  late_count integer,
  absent_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null or not public.is_approved_admin() then
    raise exception 'Only an approved Admin can view the daily Teacher attendance summary.'
      using errcode = '42501';
  end if;

  return query
  select
    current_date,
    count(*) filter (where attendance.status = 'present')::integer,
    count(*) filter (where attendance.status = 'late')::integer,
    count(*) filter (where attendance.status = 'absent')::integer
  from public.teacher_attendance attendance
  where attendance.attendance_date = current_date;
end;
$$;

create or replace function public.teacher_check_in()
returns public.teacher_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  server_now timestamptz := now();
  server_local timestamp := localtimestamp;
  today_date date := current_date;
  assigned_schedule public.teacher_schedules%rowtype;
  new_status text;
  saved_attendance public.teacher_attendance%rowtype;
begin
  if actor_id is null or not public.is_approved_teacher() then
    raise exception 'Only an approved Teacher can check in.'
      using errcode = '42501';
  end if;

  select schedule.*
    into assigned_schedule
  from public.teacher_schedules schedule
  where schedule.teacher_id = actor_id
    and today_date >= schedule.effective_from
    and (schedule.effective_to is null or today_date <= schedule.effective_to)
    and extract(isodow from today_date)::smallint = any(schedule.active_days)
  order by schedule.effective_from desc
  limit 1;

  if not found then
    raise exception 'No active shift is scheduled for today.'
      using errcode = '22023';
  end if;
  if exists (
    select 1 from public.teacher_leaves leave_row
    where leave_row.leave_date = today_date
      and leave_row.status = 'approved'
      and (
        (leave_row.leave_kind = 'leave' and leave_row.teacher_id = actor_id)
        or (leave_row.leave_kind = 'holiday' and leave_row.teacher_id is null)
      )
  ) then
    raise exception 'Check-in is disabled for an approved leave or holiday.'
      using errcode = '22023';
  end if;
  if server_local > (today_date + assigned_schedule.end_time) then
    raise exception 'The scheduled shift has ended. Contact an Admin if this record needs correction.'
      using errcode = '22023';
  end if;

  new_status := case
    when server_local <= (
      today_date + assigned_schedule.start_time
      + make_interval(mins => assigned_schedule.grace_minutes)
    ) then 'present'
    else 'late'
  end;

  insert into public.teacher_attendance (
    teacher_id,
    attendance_date,
    status,
    check_in_at,
    mark_source,
    marked_by,
    marked_by_profile_id
  )
  values (
    actor_id,
    today_date,
    new_status,
    server_now,
    'teacher',
    actor_id::text,
    actor_id
  )
  returning * into saved_attendance;

  return saved_attendance;
exception
  when unique_violation then
    raise exception 'A check-in or attendance record already exists for today.'
      using errcode = '23505';
end;
$$;

create or replace function public.teacher_check_out()
returns public.teacher_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  server_now timestamptz := now();
  today_date date := current_date;
  attendance_row public.teacher_attendance%rowtype;
begin
  if actor_id is null or not public.is_approved_teacher() then
    raise exception 'Only an approved Teacher can check out.'
      using errcode = '42501';
  end if;

  select attendance.*
    into attendance_row
  from public.teacher_attendance attendance
  where attendance.teacher_id = actor_id
    and attendance.attendance_date = today_date
  for update;

  if not found or attendance_row.check_in_at is null then
    raise exception 'Check in before checking out.'
      using errcode = '22023';
  end if;
  if attendance_row.check_out_at is not null then
    raise exception 'You have already checked out today.'
      using errcode = '23505';
  end if;

  update public.teacher_attendance attendance
  set check_out_at = server_now,
      worked_minutes = greatest(
        0,
        floor(extract(epoch from (server_now - attendance.check_in_at)) / 60)::integer
      )
  where attendance.id = attendance_row.id
  returning * into attendance_row;

  return attendance_row;
end;
$$;

create or replace function public.admin_override_attendance(
  p_teacher_id uuid,
  p_attendance_date date,
  p_status text,
  p_check_in_at timestamptz,
  p_check_out_at timestamptz,
  p_override_reason text
)
returns public.teacher_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  previous_row public.teacher_attendance%rowtype;
  saved_row public.teacher_attendance%rowtype;
  had_previous boolean := false;
  calculated_minutes integer;
  now_at timestamptz := now();
begin
  if actor_id is null or not public.is_approved_admin() then
    raise exception 'Only an approved Admin can override Teacher attendance.'
      using errcode = '42501';
  end if;
  if p_teacher_id is null or p_attendance_date is null or p_status is null
     or p_status not in ('present', 'late', 'absent', 'approved_leave') then
    raise exception 'Choose a Teacher, date, and valid attendance status.'
      using errcode = '22023';
  end if;
  if p_override_reason is null
     or char_length(trim(p_override_reason)) not between 2 and 1000 then
    raise exception 'An override reason of 2 to 1000 characters is required.'
      using errcode = '22023';
  end if;
  if p_check_out_at is not null
     and (p_check_in_at is null or p_check_out_at < p_check_in_at) then
    raise exception 'Check-out must be on or after a valid check-in.'
      using errcode = '22023';
  end if;
  if p_status = 'approved_leave' and not exists (
    select 1 from public.teacher_leaves leave_row
    where leave_row.teacher_id = p_teacher_id
      and leave_row.leave_date = p_attendance_date
      and leave_row.leave_kind = 'leave'
      and leave_row.status = 'approved'
  ) then
    raise exception 'Approve a Teacher leave record before overriding attendance to approved leave.'
      using errcode = '22023';
  end if;
  if p_status = 'approved_leave' and (p_check_in_at is not null or p_check_out_at is not null) then
    raise exception 'Approved leave cannot include check-in or check-out times.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.profiles teacher
    where teacher.id = p_teacher_id
      and teacher.role = 'teacher'::public.user_role
  ) then
    raise exception 'The selected Teacher account does not exist.'
      using errcode = '22023';
  end if;

  select attendance.*
    into previous_row
  from public.teacher_attendance attendance
  where attendance.teacher_id = p_teacher_id
    and attendance.attendance_date = p_attendance_date
  for update;
  had_previous := found;

  if p_check_in_at is not null and p_check_out_at is not null then
    calculated_minutes := greatest(
      0,
      floor(extract(epoch from (p_check_out_at - p_check_in_at)) / 60)::integer
    );
  else
    calculated_minutes := null;
  end if;

  if had_previous then
    update public.teacher_attendance attendance
    set status = p_status,
        check_in_at = p_check_in_at,
        check_out_at = p_check_out_at,
        worked_minutes = calculated_minutes,
        mark_source = 'admin',
        marked_by = actor_id::text,
        marked_by_profile_id = actor_id,
        previous_status = previous_row.status,
        overridden_by = actor_id,
        overridden_at = now_at,
        override_reason = trim(p_override_reason)
    where attendance.id = previous_row.id
    returning * into saved_row;
  else
    insert into public.teacher_attendance (
      teacher_id,
      attendance_date,
      status,
      check_in_at,
      check_out_at,
      worked_minutes,
      mark_source,
      marked_by,
      marked_by_profile_id,
      previous_status,
      overridden_by,
      overridden_at,
      override_reason
    )
    values (
      p_teacher_id,
      p_attendance_date,
      p_status,
      p_check_in_at,
      p_check_out_at,
      calculated_minutes,
      'admin',
      actor_id::text,
      actor_id,
      null,
      actor_id,
      now_at,
      trim(p_override_reason)
    )
    returning * into saved_row;
  end if;

  insert into public.teacher_attendance_audit (
    attendance_id,
    teacher_id,
    attendance_date,
    previous_status,
    new_status,
    previous_check_in_at,
    previous_check_out_at,
    check_in_at,
    check_out_at,
    overridden_by,
    overridden_at,
    override_reason
  )
  values (
    saved_row.id,
    p_teacher_id,
    p_attendance_date,
    case when had_previous then previous_row.status else null end,
    p_status,
    case when had_previous then previous_row.check_in_at else null end,
    case when had_previous then previous_row.check_out_at else null end,
    saved_row.check_in_at,
    saved_row.check_out_at,
    actor_id,
    now_at,
    trim(p_override_reason)
  );

  return saved_row;
end;
$$;

create or replace function public.process_teacher_attendance_absences()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_count integer;
  today_date date := current_date;
begin
  insert into public.teacher_attendance (
    teacher_id,
    attendance_date,
    status,
    mark_source,
    marked_by,
    marked_by_profile_id
  )
  select
    schedule.teacher_id,
    today_date,
    'absent',
    'system',
    'system',
    null
  from public.teacher_schedules schedule
  join public.profiles teacher on teacher.id = schedule.teacher_id
  where today_date >= schedule.effective_from
    and (schedule.effective_to is null or today_date <= schedule.effective_to)
    and extract(isodow from today_date)::smallint = any(schedule.active_days)
    and localtime >= schedule.end_time
    and teacher.role = 'teacher'::public.user_role
    and teacher.approval_status = 'approved'::public.approval_status
    and not exists (
      select 1
      from public.teacher_attendance existing
      where existing.teacher_id = schedule.teacher_id
        and existing.attendance_date = today_date
    )
    and not exists (
      select 1
      from public.teacher_leaves leave_row
      where leave_row.leave_date = today_date
        and leave_row.status = 'approved'
        and (
          (leave_row.leave_kind = 'leave' and leave_row.teacher_id = schedule.teacher_id)
          or (leave_row.leave_kind = 'holiday' and leave_row.teacher_id is null)
        )
    )
  on conflict (teacher_id, attendance_date) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

create or replace view public.teacher_attendance_summary
with (security_invoker = true)
as
with scheduled_days as (
  select
    schedule.teacher_id,
    generated_day::date as scheduled_date,
    exists (
      select 1
      from public.teacher_leaves leave_row
      where leave_row.teacher_id = schedule.teacher_id
        and leave_row.leave_kind = 'leave'
        and leave_row.status = 'approved'
        and leave_row.leave_date = generated_day::date
    ) as is_approved_leave
  from public.teacher_schedules schedule
  cross join lateral generate_series(
    schedule.effective_from::timestamp,
    least(coalesce(schedule.effective_to, current_date), current_date)::timestamp,
    interval '1 day'
  ) as generated(generated_day)
  where extract(isodow from generated_day)::smallint = any(schedule.active_days)
    and not exists (
      select 1
      from public.teacher_leaves holiday
      where holiday.teacher_id is null
        and holiday.leave_kind = 'holiday'
        and holiday.status = 'approved'
        and holiday.leave_date = generated_day::date
    )
),
monthly_totals as (
  select
    scheduled.teacher_id,
    date_trunc('month', scheduled.scheduled_date)::date as attendance_month,
    count(*)::integer as scheduled_days,
    count(*) filter (where scheduled.is_approved_leave)::integer as approved_leave_days,
    count(*) filter (
      where not scheduled.is_approved_leave and attendance.status = 'present'
    )::integer as present_count,
    count(*) filter (
      where not scheduled.is_approved_leave and attendance.status = 'late'
    )::integer as late_count,
    count(*) filter (
      where not scheduled.is_approved_leave and attendance.status = 'absent'
    )::integer as absent_count,
    coalesce(sum(attendance.worked_minutes), 0)::integer as worked_minutes
  from scheduled_days scheduled
  left join public.teacher_attendance attendance
    on attendance.teacher_id = scheduled.teacher_id
    and attendance.attendance_date = scheduled.scheduled_date
  group by scheduled.teacher_id, date_trunc('month', scheduled.scheduled_date)::date
)
select
  totals.teacher_id,
  teacher.full_name as teacher_name,
  teacher.unique_code as teacher_unique_code,
  totals.attendance_month,
  totals.scheduled_days,
  totals.approved_leave_days,
  totals.present_count,
  totals.late_count,
  totals.absent_count,
  totals.worked_minutes,
  round(
    100.0 * (totals.present_count + totals.late_count)
    / nullif(totals.scheduled_days - totals.approved_leave_days, 0),
    2
  ) as attendance_percentage
from monthly_totals totals
join public.profiles teacher on teacher.id = totals.teacher_id;

alter table public.teacher_schedules enable row level security;
alter table public.teacher_leaves enable row level security;
alter table public.teacher_attendance enable row level security;
alter table public.teacher_attendance_audit enable row level security;

-- Attendance records are read-only through table access; state changes use the secured RPCs below.
-- Teachers read their own rows, while Admins can read all rows and audit history.
do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname, tablename
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename in ('teacher_schedules', 'teacher_leaves', 'teacher_attendance', 'teacher_attendance_audit')
  loop
    execute pg_catalog.format(
      'drop policy %I on public.%I',
      existing_policy.policyname,
      existing_policy.tablename
    );
  end loop;
end;
$$;

create policy teacher_schedules_admin_manage on public.teacher_schedules
for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

create policy teacher_schedules_teacher_read_own on public.teacher_schedules
for select to authenticated
using (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher())
);

create policy teacher_leaves_admin_manage on public.teacher_leaves
for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

create policy teacher_leaves_teacher_read_own_or_holiday on public.teacher_leaves
for select to authenticated
using (
  (select public.is_approved_teacher())
  and (
    teacher_id = (select auth.uid())
    or (teacher_id is null and leave_kind = 'holiday' and status = 'approved')
  )
);

create policy teacher_attendance_admin_read on public.teacher_attendance
for select to authenticated
using ((select public.is_approved_admin()));

create policy teacher_attendance_teacher_read_own on public.teacher_attendance
for select to authenticated
using (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher())
);

create policy teacher_attendance_audit_admin_read on public.teacher_attendance_audit
for select to authenticated
using ((select public.is_approved_admin()));

revoke all on table public.teacher_attendance from public, anon, authenticated;
grant select on table public.teacher_attendance to authenticated;
revoke all on table public.teacher_attendance_audit from public, anon, authenticated;
grant select on table public.teacher_attendance_audit to authenticated;
revoke all on table public.teacher_schedules from public, anon, authenticated;
grant select on table public.teacher_schedules to authenticated;
revoke all on table public.teacher_leaves from public, anon, authenticated;
grant select, insert, update, delete on table public.teacher_leaves to authenticated;
grant select on public.teacher_attendance_summary to authenticated;

revoke execute on function public.is_approved_teacher() from public, anon;
grant execute on function public.is_approved_teacher() to authenticated;
revoke execute on function public.is_valid_teacher_active_days(smallint[]) from public, anon, authenticated;
revoke execute on function public.admin_save_teacher_schedule(uuid, time, time, integer, smallint[], date, date)
  from public, anon;
revoke execute on function public.teacher_attendance_today() from public, anon;
revoke execute on function public.admin_teacher_attendance_today() from public, anon;
revoke execute on function public.teacher_check_in() from public, anon;
revoke execute on function public.teacher_check_out() from public, anon;
revoke execute on function public.admin_override_attendance(uuid, date, text, timestamptz, timestamptz, text)
  from public, anon;
revoke all on function public.process_teacher_attendance_absences() from public, anon, authenticated;

grant execute on function public.admin_save_teacher_schedule(uuid, time, time, integer, smallint[], date, date)
  to authenticated;
grant execute on function public.teacher_attendance_today() to authenticated;
grant execute on function public.admin_teacher_attendance_today() to authenticated;
grant execute on function public.teacher_check_in() to authenticated;
grant execute on function public.teacher_check_out() to authenticated;
grant execute on function public.admin_override_attendance(uuid, date, text, timestamptz, timestamptz, text)
  to authenticated;

do $$
declare
  existing_job record;
begin
  for existing_job in
    select jobid
    from cron.job
    where jobname = 'teacher-attendance-auto-absence'
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;
end;
$$;

select cron.schedule(
  'teacher-attendance-auto-absence',
  '*/5 * * * *',
  'select public.process_teacher_attendance_absences();'
);
