-- Monthly leave quotas and audited approval for Student and Teacher leave.
-- Run after database/student_approved_leave.sql and database/teacher_attendance_automation.sql.

begin;

create table if not exists public.leave_monthly_quotas (
  role public.user_role primary key
    check (role in ('student'::public.user_role, 'teacher'::public.user_role)),
  monthly_days integer not null default 2
    check (monthly_days between 0 and 31),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.leave_monthly_quotas (role, monthly_days)
values
  ('student'::public.user_role, 2),
  ('teacher'::public.user_role, 2)
on conflict (role) do nothing;

drop trigger if exists leave_monthly_quotas_set_updated_at on public.leave_monthly_quotas;
create trigger leave_monthly_quotas_set_updated_at
before update on public.leave_monthly_quotas
for each row execute function public.set_updated_at();

alter table public.student_leaves
  add column if not exists quota_override_by uuid references public.profiles(id) on delete set null,
  add column if not exists quota_override_at timestamptz,
  add column if not exists quota_override_reason text;

alter table public.teacher_leaves
  add column if not exists review_note text,
  add column if not exists quota_override_by uuid references public.profiles(id) on delete set null,
  add column if not exists quota_override_at timestamptz,
  add column if not exists quota_override_reason text;

alter table public.student_leaves
  drop constraint if exists student_leaves_quota_override_metadata_check,
  add constraint student_leaves_quota_override_metadata_check check (
    (
      quota_override_by is null
      and quota_override_at is null
      and quota_override_reason is null
    )
    or (
      quota_override_at is not null
      and status = 'approved'
      and quota_override_reason is not null
      and char_length(trim(quota_override_reason)) between 2 and 1000
    )
  );

alter table public.teacher_leaves
  drop constraint if exists teacher_leaves_quota_override_metadata_check,
  add constraint teacher_leaves_quota_override_metadata_check check (
    (
      quota_override_by is null
      and quota_override_at is null
      and quota_override_reason is null
    )
    or (
      quota_override_at is not null
      and status = 'approved'
      and quota_override_reason is not null
      and char_length(trim(quota_override_reason)) between 2 and 1000
    )
  ),
  drop constraint if exists teacher_leaves_review_note_length_check,
  add constraint teacher_leaves_review_note_length_check check (
    review_note is null or char_length(trim(review_note)) <= 1000
  );

create or replace function public.leave_days_in_month(
  p_start_date date,
  p_end_date date,
  p_month date
)
returns integer
language sql
immutable
set search_path = ''
as $$
  select greatest(
    0,
    least(
      p_end_date,
      (date_trunc('month', p_month)::date + interval '1 month - 1 day')::date
    )
    - greatest(p_start_date, date_trunc('month', p_month)::date)
    + 1
  )::integer;
$$;

alter table public.leave_monthly_quotas enable row level security;

drop policy if exists leave_monthly_quotas_read_authenticated on public.leave_monthly_quotas;
create policy leave_monthly_quotas_read_authenticated on public.leave_monthly_quotas
for select to authenticated
using (true);

drop policy if exists leave_monthly_quotas_admin_manage on public.leave_monthly_quotas;
create policy leave_monthly_quotas_admin_manage on public.leave_monthly_quotas
for all to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

revoke all on table public.leave_monthly_quotas from public, anon, authenticated;
grant select, insert, update on table public.leave_monthly_quotas to authenticated;

drop function if exists public.review_student_leave(uuid, text, text);
drop function if exists public.review_student_leave(uuid, text, text, boolean, text);
create function public.review_student_leave(
  p_leave_id uuid,
  p_decision text,
  p_review_note text default null,
  p_allow_quota_override boolean default false,
  p_quota_override_reason text default null
)
returns public.student_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  is_admin boolean := public.is_approved_admin();
  leave_request public.student_leaves%rowtype;
  saved_request public.student_leaves%rowtype;
  normalized_note text := nullif(trim(p_review_note), '');
  normalized_override_reason text := nullif(trim(p_quota_override_reason), '');
  month_cursor date;
  last_month date;
  monthly_quota integer;
  used_days integer;
  requested_days integer;
  exceeds_quota boolean := false;
begin
  if actor_id is null
     or (not is_admin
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
  if not is_admin
     and not public.is_approved_teacher_for_student_profile(leave_request.student_id) then
    raise exception 'This Student is not enrolled in a course assigned to you.'
      using errcode = '42501';
  end if;

  if p_decision = 'approved' then
    select quota.monthly_days
      into monthly_quota
    from public.leave_monthly_quotas quota
    where quota.role = 'student'::public.user_role
    for update;
    monthly_quota := coalesce(monthly_quota, 2);

    month_cursor := date_trunc('month', leave_request.start_date)::date;
    last_month := date_trunc('month', leave_request.end_date)::date;
    while month_cursor <= last_month loop
      requested_days := public.leave_days_in_month(
        leave_request.start_date,
        leave_request.end_date,
        month_cursor
      );
      select coalesce(sum(public.leave_days_in_month(
        existing.start_date,
        existing.end_date,
        month_cursor
      )), 0)::integer
        into used_days
      from public.student_leaves existing
      where existing.student_id = leave_request.student_id
        and existing.status = 'approved'
        and existing.id <> leave_request.id
        and existing.start_date <= (month_cursor + interval '1 month - 1 day')::date
        and existing.end_date >= month_cursor;

      if used_days + requested_days > monthly_quota then
        exceeds_quota := true;
        exit;
      end if;
      month_cursor := (month_cursor + interval '1 month')::date;
    end loop;

    if exceeds_quota then
      if not is_admin
         or not coalesce(p_allow_quota_override, false)
         or normalized_override_reason is null
         or char_length(normalized_override_reason) < 2
         or char_length(normalized_override_reason) > 1000 then
        raise exception 'This approval exceeds the monthly Student leave quota. An Admin must provide a reasoned quota override.'
          using errcode = '22023';
      end if;
    elsif coalesce(p_allow_quota_override, false) then
      raise exception 'A quota override is only valid when the request exceeds its monthly allowance.'
        using errcode = '22023';
    end if;
  elsif coalesce(p_allow_quota_override, false)
        or normalized_override_reason is not null then
    raise exception 'Quota overrides can only be used when approving a leave request.'
      using errcode = '22023';
  end if;

  update public.student_leaves request_row
  set status = p_decision,
      review_note = normalized_note,
      reviewed_by = actor_id,
      reviewed_at = now(),
      quota_override_by = case when exceeds_quota then actor_id else null end,
      quota_override_at = case when exceeds_quota then now() else null end,
      quota_override_reason = case when exceeds_quota then normalized_override_reason else null end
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

create or replace function public.review_teacher_leave(
  p_leave_id uuid,
  p_decision text,
  p_review_note text default null,
  p_allow_quota_override boolean default false,
  p_quota_override_reason text default null
)
returns public.teacher_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  leave_request public.teacher_leaves%rowtype;
  saved_request public.teacher_leaves%rowtype;
  normalized_note text := nullif(trim(p_review_note), '');
  normalized_override_reason text := nullif(trim(p_quota_override_reason), '');
  monthly_quota integer;
  used_days integer;
  exceeds_quota boolean := false;
begin
  if actor_id is null or not public.is_approved_admin() then
    raise exception 'Only an approved Admin can review Teacher leave requests.'
      using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Choose approve or reject for this Teacher leave request.'
      using errcode = '22023';
  end if;
  if p_review_note is not null and char_length(trim(p_review_note)) > 1000 then
    raise exception 'Review notes must be 1000 characters or fewer.'
      using errcode = '22023';
  end if;

  select request_row.*
    into leave_request
  from public.teacher_leaves request_row
  where request_row.id = p_leave_id
    and request_row.leave_kind = 'leave'
  for update;

  if not found then
    raise exception 'The Teacher leave request was not found.'
      using errcode = 'P0002';
  end if;
  if leave_request.status <> 'pending' then
    raise exception 'This Teacher leave request has already been reviewed.'
      using errcode = '22023';
  end if;

  if p_decision = 'approved' then
    if exists (
      select 1
      from public.teacher_leaves holiday
      where holiday.leave_kind = 'holiday'
        and holiday.teacher_id is null
        and holiday.status = 'approved'
        and holiday.leave_date = leave_request.leave_date
    ) then
      raise exception 'This date is already an approved institute holiday.'
        using errcode = '22023';
    end if;

    select quota.monthly_days
      into monthly_quota
    from public.leave_monthly_quotas quota
    where quota.role = 'teacher'::public.user_role
    for update;
    monthly_quota := coalesce(monthly_quota, 2);

    select count(*)::integer
      into used_days
    from public.teacher_leaves existing
    where existing.teacher_id = leave_request.teacher_id
      and existing.leave_kind = 'leave'
      and existing.status = 'approved'
      and existing.leave_date >= date_trunc('month', leave_request.leave_date)::date
      and existing.leave_date < (date_trunc('month', leave_request.leave_date) + interval '1 month')::date;

    exceeds_quota := used_days + 1 > monthly_quota;
    if exceeds_quota then
      if not coalesce(p_allow_quota_override, false)
         or normalized_override_reason is null
         or char_length(normalized_override_reason) < 2
         or char_length(normalized_override_reason) > 1000 then
        raise exception 'This approval exceeds the monthly Teacher leave quota. An Admin must provide a reasoned quota override.'
          using errcode = '22023';
      end if;
    elsif coalesce(p_allow_quota_override, false) then
      raise exception 'A quota override is only valid when the request exceeds its monthly allowance.'
        using errcode = '22023';
    end if;
  elsif coalesce(p_allow_quota_override, false)
        or normalized_override_reason is not null then
    raise exception 'Quota overrides can only be used when approving a leave request.'
      using errcode = '22023';
  end if;

  update public.teacher_leaves request_row
  set status = p_decision,
      review_note = normalized_note,
      reviewed_by = actor_id,
      reviewed_at = now(),
      quota_override_by = case when exceeds_quota then actor_id else null end,
      quota_override_at = case when exceeds_quota then now() else null end,
      quota_override_reason = case when exceeds_quota then normalized_override_reason else null end
  where request_row.id = p_leave_id
  returning * into saved_request;

  if p_decision = 'approved' then
    perform public.admin_override_attendance(
      leave_request.teacher_id,
      leave_request.leave_date,
      'approved_leave',
      null,
      null,
      case
        when exceeds_quota then 'Approved leave quota override: ' || normalized_override_reason
        else 'Approved Teacher leave request'
      end
    );
  end if;

  return saved_request;
end;
$$;

drop policy if exists teacher_leaves_admin_manage on public.teacher_leaves;
drop policy if exists teacher_leaves_admin_read on public.teacher_leaves;
create policy teacher_leaves_admin_read on public.teacher_leaves
for select to authenticated
using ((select public.is_approved_admin()));

drop policy if exists teacher_leaves_admin_holiday_insert on public.teacher_leaves;
create policy teacher_leaves_admin_holiday_insert on public.teacher_leaves
for insert to authenticated
with check (
  (select public.is_approved_admin())
  and leave_kind = 'holiday'
  and teacher_id is null
);

drop policy if exists teacher_leaves_admin_holiday_update on public.teacher_leaves;
create policy teacher_leaves_admin_holiday_update on public.teacher_leaves
for update to authenticated
using (
  (select public.is_approved_admin())
  and leave_kind = 'holiday'
  and teacher_id is null
)
with check (
  (select public.is_approved_admin())
  and leave_kind = 'holiday'
  and teacher_id is null
);

drop policy if exists teacher_leaves_admin_holiday_delete on public.teacher_leaves;
create policy teacher_leaves_admin_holiday_delete on public.teacher_leaves
for delete to authenticated
using (
  (select public.is_approved_admin())
  and leave_kind = 'holiday'
  and teacher_id is null
);

drop policy if exists teacher_leaves_teacher_read_own_or_holiday on public.teacher_leaves;
create policy teacher_leaves_teacher_read_own_or_holiday on public.teacher_leaves
for select to authenticated
using (
  (select public.is_approved_teacher())
  and (
    teacher_id = (select auth.uid())
    or (teacher_id is null and leave_kind = 'holiday' and status = 'approved')
  )
);

drop policy if exists teacher_leaves_teacher_insert_pending on public.teacher_leaves;
create policy teacher_leaves_teacher_insert_pending on public.teacher_leaves
for insert to authenticated
with check (
  teacher_id = (select auth.uid())
  and leave_kind = 'leave'
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
  and quota_override_by is null
  and quota_override_at is null
  and quota_override_reason is null
  and created_by = (select auth.uid())
  and (select public.is_approved_teacher())
);

revoke all on table public.leave_monthly_quotas from public, anon, authenticated;
grant select, insert, update on table public.leave_monthly_quotas to authenticated;
revoke execute on function public.leave_days_in_month(date, date, date) from public, anon;
grant execute on function public.leave_days_in_month(date, date, date) to authenticated;
revoke execute on function public.review_student_leave(uuid, text, text, boolean, text) from public, anon;
grant execute on function public.review_student_leave(uuid, text, text, boolean, text) to authenticated;
revoke execute on function public.review_teacher_leave(uuid, text, text, boolean, text) from public, anon;
grant execute on function public.review_teacher_leave(uuid, text, text, boolean, text) to authenticated;

commit;
