-- Add official course credit hours for cross-course weighted grade reporting.
-- Run after supabase/migrations/assessments_module.sql.

begin;

alter table public.courses
  add column if not exists credit_hours numeric(5,2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'courses_credit_hours_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_credit_hours_check
      check (credit_hours is null or credit_hours > 0);
  end if;
end;
$$;

create or replace function public.require_course_credit_hours_for_publish()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'published'::public.course_status
    and (new.credit_hours is null or new.credit_hours <= 0) then
    if tg_op = 'INSERT' then
      raise exception 'Set valid credit hours before publishing this course.'
        using errcode = '23514',
          constraint = 'courses_credit_hours_required_for_publish';
    elsif old.status is distinct from new.status
      or old.credit_hours is distinct from new.credit_hours then
      raise exception 'Set valid credit hours before publishing this course.'
        using errcode = '23514',
          constraint = 'courses_credit_hours_required_for_publish';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_require_course_credit_hours_for_publish on public.courses;
create trigger trg_require_course_credit_hours_for_publish
before insert or update on public.courses
for each row execute function public.require_course_credit_hours_for_publish();

drop policy if exists courses_read_published_results on public.courses;
create policy courses_read_published_results on public.courses
for select to authenticated
using (
  exists (
    select 1
    from public.batch_results br
    where br.batch_id = public.courses.id
      and br.student_id = (select auth.uid())
      and br.published
  )
);

commit;
