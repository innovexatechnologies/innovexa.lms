-- INNOVEXA.LMS certificate lifecycle extension
-- Run after supabase/migrations/certificates_module.sql.

begin;

alter table public.profiles
  add column if not exists father_name text;

alter table public.certificates
  add column if not exists father_name_snapshot text,
  add column if not exists issued_by_override boolean not null default false,
  add column if not exists override_reason text,
  add column if not exists issued_by_admin_id uuid,
  add column if not exists reissue_of uuid,
  add column if not exists institute_name text not null default 'INNOVEXA.LMS',
  add column if not exists coordinator_name text not null default 'Instructor / Coordinator',
  add column if not exists authorized_signatory_name text not null default 'Authorized Signatory';

update public.certificates c
set father_name_snapshot = coalesce(c.father_name_snapshot, p.father_name)
from public.profiles p
where p.id = c.student_id;

alter table public.certificates
  drop constraint if exists certificates_issued_by_admin_id_fkey,
  drop constraint if exists certificates_reissue_of_fkey,
  drop constraint if exists certificates_override_reason_check;

alter table public.certificates
  add constraint certificates_issued_by_admin_id_fkey
    foreign key (issued_by_admin_id) references public.profiles(id) on delete set null,
  add constraint certificates_reissue_of_fkey
    foreign key (reissue_of) references public.certificates(id) on delete set null,
  add constraint certificates_override_reason_check
    check (
      (issued_by_override = false and override_reason is null)
      or (issued_by_override = true and nullif(trim(override_reason), '') is not null)
    );

create index if not exists certificates_issued_by_admin_idx
  on public.certificates(issued_by_admin_id, issued_at desc);
create index if not exists certificates_reissue_idx
  on public.certificates(reissue_of);

create or replace function public.generate_certificate_code(p_batch_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sequence_value bigint;
begin
  if not exists (
    select 1
    from public.courses co
    where co.id = p_batch_id
  ) then
    raise exception 'Certificate batch does not exist.'
      using errcode = 'P0002';
  end if;
  sequence_value := nextval('public.certificate_code_seq'::regclass);
  return 'INVX-' ||
    extract(year from now())::text ||
    '-' || lpad(sequence_value::text, 4, '0');
end;
$$;

create table if not exists public.certificate_audit_log (
  id uuid primary key default gen_random_uuid(),
  certificate_id uuid references public.certificates(id) on delete set null,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null check (action in (
    'issued', 'override_issued', 'reissued', 'revoked', 'rejected', 'pdf_regenerated'
  )),
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists certificate_audit_certificate_idx
  on public.certificate_audit_log(certificate_id, created_at desc);

alter table public.certificate_audit_log enable row level security;
drop policy if exists certificate_audit_admin_read on public.certificate_audit_log;
create policy certificate_audit_admin_read on public.certificate_audit_log
for select to authenticated
using (public.is_approved_admin());

grant select on public.certificate_audit_log to authenticated;

create or replace function public.admin_issue_certificate_override(
  p_student_id uuid,
  p_batch_id uuid,
  p_certificate_type text,
  p_override_reason text,
  p_admin_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  certificate_id uuid;
  father_name text;
begin
  if auth.role() <> 'service_role'
     and (select auth.uid()) is distinct from p_admin_id then
    raise exception 'Administrator identity does not match the signed-in user.'
      using errcode = '42501';
  end if;
  if nullif(trim(p_override_reason), '') is null then
    raise exception 'An override reason is required.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id = p_admin_id
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can issue certificate overrides.'
      using errcode = '42501';
  end if;

  select p.father_name
    into father_name
  from public.profiles p
  where p.id = p_student_id
    and p.role = 'student'::public.user_role
    and p.approval_status = 'approved'::public.approval_status;
  if not found or nullif(trim(father_name), '') is null then
    raise exception 'The student profile requires a father name before certificate issuance.'
      using errcode = 'P0001';
  end if;

  certificate_id := public.create_certificate_request(
    p_student_id,
    p_batch_id,
    p_certificate_type
  );

  perform set_config('innovexa.certificate_workflow', 'true', true);
  update public.certificates
  set father_name_snapshot = father_name,
      issued_by_override = true,
      override_reason = trim(p_override_reason),
      issued_by_admin_id = p_admin_id
  where id = certificate_id;

  perform public.approve_certificate(certificate_id, p_admin_id);

  insert into public.certificate_audit_log (
    certificate_id, actor_id, action, reason, metadata
  )
  values (
    certificate_id,
    p_admin_id,
    'override_issued',
    trim(p_override_reason),
    jsonb_build_object(
      'student_id', p_student_id,
      'batch_id', p_batch_id,
      'certificate_type', p_certificate_type
    )
  );

  return certificate_id;
end;
$$;

create or replace function public.reissue_certificate(
  p_certificate_id uuid,
  p_admin_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_record record;
  new_id uuid;
begin
  if auth.role() <> 'service_role'
     and (select auth.uid()) is distinct from p_admin_id then
    raise exception 'Administrator identity does not match the signed-in user.'
      using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'A reissue reason is required.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id = p_admin_id
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can reissue certificates.'
      using errcode = '42501';
  end if;

  select *
    into old_record
  from public.certificates
  where id = p_certificate_id
  for update;
  if not found then
    raise exception 'Certificate does not exist.'
      using errcode = 'P0002';
  end if;

  perform set_config('innovexa.certificate_workflow', 'true', true);
  update public.certificates
  set status = 'revoked',
      revoked_by = p_admin_id,
      revoked_at = now(),
      revoke_reason = trim(p_reason),
      updated_at = now()
  where id = p_certificate_id
    and status = 'approved';
  if not found then
    raise exception 'Only approved certificates can be reissued.'
      using errcode = 'P0001';
  end if;

  insert into public.certificates (
    certificate_id,
    student_id,
    course_id,
    batch_id,
    certificate_type,
    student_name_snapshot,
    father_name_snapshot,
    course_title_snapshot,
    batch_name_snapshot,
    final_percentage,
    final_grade,
    completion_date,
    status,
    verification_hash,
    reissue_of,
    institute_name,
    coordinator_name,
    authorized_signatory_name
  )
  values (
    'PENDING-' || upper(replace(gen_random_uuid()::text, '-', '')),
    old_record.student_id,
    old_record.course_id,
    old_record.batch_id,
    old_record.certificate_type,
    old_record.student_name_snapshot,
    old_record.father_name_snapshot,
    old_record.course_title_snapshot,
    old_record.batch_name_snapshot,
    old_record.final_percentage,
    old_record.final_grade,
    old_record.completion_date,
    'pending_approval',
    lower(replace(gen_random_uuid()::text, '-', '')),
    p_certificate_id,
    old_record.institute_name,
    old_record.coordinator_name,
    old_record.authorized_signatory_name
  )
  returning id into new_id;

  perform public.approve_certificate(new_id, p_admin_id);
  update public.certificates
  set issued_by_override = true,
      override_reason = trim(p_reason),
      issued_by_admin_id = p_admin_id
  where id = new_id;

  insert into public.certificate_audit_log (
    certificate_id, actor_id, action, reason, metadata
  )
  values (
    new_id,
    p_admin_id,
    'reissued',
    trim(p_reason),
    jsonb_build_object('reissue_of', p_certificate_id)
  );

  return new_id;
end;
$$;

revoke execute on function public.admin_issue_certificate_override(uuid, uuid, text, text, uuid)
  from public, anon;
revoke execute on function public.reissue_certificate(uuid, uuid, text)
  from public, anon;

grant execute on function public.admin_issue_certificate_override(uuid, uuid, text, text, uuid)
  to authenticated;
grant execute on function public.reissue_certificate(uuid, uuid, text)
  to authenticated;

create or replace function public.guard_certificate_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated'
     and current_setting('innovexa.certificate_workflow', true) is distinct from 'true' then
    raise exception 'Certificate workflow changes must use an approved server RPC.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and old.issued_at is not null
     and (
       new.student_name_snapshot is distinct from old.student_name_snapshot
       or new.father_name_snapshot is distinct from old.father_name_snapshot
       or new.course_title_snapshot is distinct from old.course_title_snapshot
       or new.batch_name_snapshot is distinct from old.batch_name_snapshot
       or new.issued_at is distinct from old.issued_at
     ) then
    raise exception 'Issued certificate snapshots cannot be changed.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop policy if exists certificates_read_scoped on public.certificates;
create policy certificates_read_scoped on public.certificates
for select to authenticated
using (
  public.is_approved_admin()
  or (
    student_id = (select auth.uid())
    and status in ('pending_approval', 'approved', 'revoked')
    and public.is_approved_student_for(batch_id)
  )
  or public.is_approved_teacher_for(batch_id)
);

drop function if exists public.verify_certificate_code(text);
create function public.verify_certificate_code(p_certificate_code text)
returns table (
  verification_status text,
  certificate_code text,
  student_name_snapshot text,
  course_title_snapshot text,
  batch_name_snapshot text,
  certificate_type text,
  approved_at timestamptz,
  issued_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when c.status = 'approved' then 'active'
      when c.status = 'revoked' then 'revoked'
      else 'not_found'
    end,
    c.certificate_code,
    regexp_replace(
      trim(c.student_name_snapshot),
      '(^| )[[:alpha:]]',
      '\1*',
      'g'
    ),
    c.course_title_snapshot,
    c.batch_name_snapshot,
    c.certificate_type::text,
    c.approved_at,
    c.issued_at,
    c.revoked_at,
    c.revoke_reason
  from public.certificates c
  where c.certificate_code = p_certificate_code
    and c.status in ('approved', 'revoked')

  union all

  select
    'not_found'::text,
    p_certificate_code,
    null::text,
    null::text,
    null::text,
    null::text,
    null::timestamptz,
    null::timestamptz,
    null::timestamptz,
    null::text
  where not exists (
    select 1
    from public.certificates c
    where c.certificate_code = p_certificate_code
      and c.status in ('approved', 'revoked')
  );
$$;

revoke execute on function public.verify_certificate_code(text)
  from public, anon;
grant execute on function public.verify_certificate_code(text)
  to anon, authenticated;

commit;
