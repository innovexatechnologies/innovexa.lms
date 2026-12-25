-- Repair recursive/legacy RLS policies on public.profiles.
-- Run after database/schema.sql in the Supabase SQL Editor.

begin;

alter table public.profiles enable row level security;
alter table public.profiles no force row level security;

create or replace function public.is_approved_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'::public.user_role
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

revoke execute on function public.is_approved_admin() from public, anon;
grant execute on function public.is_approved_admin() to authenticated;
revoke execute on function public.is_approved_teacher_for_student_profile(uuid) from public, anon;
grant execute on function public.is_approved_teacher_for_student_profile(uuid) to authenticated;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
  loop
    execute format('drop policy %I on public.profiles', existing_policy.policyname);
  end loop;
end;
$$;

create policy profiles_select_self_or_admin on public.profiles
for select to authenticated
using (
  id = (select auth.uid())
  or (select public.is_approved_admin())
);

create policy profiles_teacher_course_students on public.profiles
for select to authenticated
using (
  role = 'student'::public.user_role
  and (select public.is_approved_teacher_for_student_profile(profiles.id))
);

create policy profiles_update_self_or_admin on public.profiles
for update to authenticated
using (
  id = (select auth.uid())
  or (select public.is_approved_admin())
)
with check (
  id = (select auth.uid())
  or (select public.is_approved_admin())
);

commit;
