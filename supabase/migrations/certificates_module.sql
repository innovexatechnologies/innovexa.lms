-- INNOVEXA.LMS certificate approval and verification module
-- Run after database/schema.sql. This migration is idempotent.

do $$ begin
  create type public.certificate_type as enum (
    'completion', 'excellence', 'participation'
  );
exception when duplicate_object then null;
end $$;

create sequence if not exists public.certificate_code_seq start with 1;
revoke all on sequence public.certificate_code_seq from public, anon, authenticated;

-- Existing schema has public.certificates. Extend it without dropping history.
drop trigger if exists validate_certificate_issue on public.certificates;

alter table public.certificates
  add column if not exists certificate_code text,
  add column if not exists batch_id uuid,
  add column if not exists certificate_type public.certificate_type
    not null default 'completion'::public.certificate_type,
  add column if not exists student_name_snapshot text,
  add column if not exists course_title_snapshot text,
  add column if not exists batch_name_snapshot text,
  add column if not exists final_percentage numeric(5,2),
  add column if not exists final_grade text,
  add column if not exists rejection_reason text,
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists storage_path text,
  add column if not exists verification_hash text,
  add column if not exists created_at timestamptz,
  add column if not exists updated_at timestamptz;

-- Existing status was an enum with active/revoked. Convert it to workflow text.
alter table public.certificates
  alter column status drop default;
alter table public.certificates
  alter column status type text
  using status::text;

update public.certificates
set status = 'approved'
where status = 'active';

alter table public.certificates
  alter column status set default 'pending_approval',
  alter column status set not null;

alter table public.certificates
  drop constraint if exists certificates_status_check;
alter table public.certificates
  add constraint certificates_status_check
  check (
    status in (
      'pending_approval',
      'approved',
      'rejected',
      'revoked'
    )
  );

-- Existing issued fields can be null for pending approval requests.
alter table public.certificates
  alter column issued_by drop not null,
  alter column issued_at drop not null,
  alter column completion_confirmed_by drop not null,
  alter column completion_confirmed_at drop not null;

update public.certificates
set created_at = coalesce(created_at, issued_at, now()),
    updated_at = coalesce(updated_at, issued_at, created_at, now());

alter table public.certificates
  alter column created_at set default now(),
  alter column created_at set not null,
  alter column updated_at set default now(),
  alter column updated_at set not null;

update public.certificates c
set batch_id = coalesce(c.batch_id, c.course_id),
    certificate_code = coalesce(c.certificate_code, c.certificate_id),
    storage_path = coalesce(c.storage_path, c.pdf_path),
    verification_hash = coalesce(
      c.verification_hash,
      lower(replace(gen_random_uuid()::text, '-', ''))
    ),
    approved_by = coalesce(c.approved_by, c.issued_by),
    approved_at = coalesce(c.approved_at, c.issued_at);

update public.certificates c
set student_name_snapshot = coalesce(c.student_name_snapshot, p.full_name),
    course_title_snapshot = coalesce(c.course_title_snapshot, co.title),
    batch_name_snapshot = coalesce(c.batch_name_snapshot, co.title)
from public.profiles p, public.courses co
where p.id = c.student_id
  and co.id = c.course_id;

update public.certificates c
set final_percentage = coalesce(c.final_percentage, r.percentage),
    final_grade = coalesce(c.final_grade, r.grade)
from public.results r
where r.student_id = c.student_id
  and r.course_id = c.course_id;

alter table public.certificates
  alter column batch_id set not null,
  alter column student_name_snapshot set not null,
  alter column course_title_snapshot set not null,
  alter column batch_name_snapshot set not null,
  alter column verification_hash set not null;

alter table public.certificates
  drop constraint if exists certificates_batch_id_fkey,
  drop constraint if exists certificates_approved_by_fkey,
  drop constraint if exists certificates_batch_course_check;

alter table public.certificates
  add constraint certificates_batch_id_fkey
    foreign key (batch_id) references public.courses(id) on delete restrict,
  add constraint certificates_approved_by_fkey
    foreign key (approved_by) references public.profiles(id) on delete set null,
  add constraint certificates_batch_course_check
    check (batch_id = course_id);

alter table public.certificates
  drop constraint if exists certificates_student_id_course_id_key;

create unique index if not exists certificates_certificate_code_unique
  on public.certificates(certificate_code)
  where certificate_code is not null;
create unique index if not exists certificates_verification_hash_unique
  on public.certificates(verification_hash);
create unique index if not exists certificates_active_student_batch_unique
  on public.certificates(student_id, batch_id)
  where status in ('pending_approval', 'approved');
create index if not exists certificates_batch_status_idx
  on public.certificates(batch_id, status, created_at desc);
create index if not exists certificates_student_status_idx
  on public.certificates(student_id, status, created_at desc);

create or replace function public.generate_certificate_code(p_batch_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_title text;
  course_slug text;
  sequence_value bigint;
begin
  select co.title
    into batch_title
  from public.courses co
  where co.id = p_batch_id;

  if not found then
    raise exception 'Certificate batch does not exist.'
      using errcode = 'P0002';
  end if;

  course_slug := upper(
    regexp_replace(
      regexp_replace(trim(batch_title), '[^a-zA-Z0-9]+', '-', 'g'),
      '(^-|-$)',
      '',
      'g'
    )
  );
  course_slug := substring(course_slug from 1 for 20);
  if course_slug = '' then
    course_slug := 'COURSE';
  end if;

  sequence_value := nextval('public.certificate_code_seq'::regclass);
  return 'INV-' ||
    extract(year from now())::text ||
    '-' || course_slug ||
    '-' || lpad(sequence_value::text, 4, '0');
end;
$$;

create or replace function public.create_certificate_request(
  p_student_id uuid,
  p_batch_id uuid,
  p_certificate_type text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  requester_role public.user_role;
  requester_approved boolean;
  requested_type public.certificate_type;
  student_name text;
  course_title text;
  final_percentage numeric;
  final_grade text;
  certificate_id uuid;
begin
  select p.role, p.approval_status = 'approved'::public.approval_status
    into requester_role, requester_approved
  from public.profiles p
  where p.id = (select auth.uid());

  if not found or not requester_approved then
    raise exception 'A signed-in approved user is required.'
      using errcode = '42501';
  end if;

  if requester_role = 'teacher'::public.user_role then
    if not public.is_approved_teacher_for(p_batch_id) then
      raise exception 'Teachers can only request certificates for assigned batches.'
        using errcode = '42501';
    end if;
  elsif requester_role <> 'admin'::public.user_role then
    raise exception 'Only administrators and assigned teachers can request certificates.'
      using errcode = '42501';
  end if;

  if p_certificate_type not in ('completion', 'excellence', 'participation') then
    raise exception 'Invalid certificate type.'
      using errcode = '22023';
  end if;
  requested_type := p_certificate_type::public.certificate_type;

  if not exists (
    select 1
    from public.enrollments e
    where e.student_id = p_student_id
      and e.course_id = p_batch_id
      and e.status = 'approved'::public.enrollment_status
  ) then
    raise exception 'The student is not approved for this batch.'
      using errcode = 'P0001';
  end if;

  select p.full_name, co.title, r.percentage, r.grade
    into student_name, course_title, final_percentage, final_grade
  from public.profiles p
  join public.courses co on co.id = p_batch_id
  left join public.results r
    on r.student_id = p.id
    and r.course_id = p_batch_id
  where p.id = p_student_id
    and p.role = 'student'::public.user_role
    and p.approval_status = 'approved'::public.approval_status;

  if not found then
    raise exception 'The student profile or batch is unavailable.'
      using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from public.certificates c
    where c.student_id = p_student_id
      and c.batch_id = p_batch_id
      and c.status in ('pending_approval', 'approved')
  ) then
    raise exception 'A pending or approved certificate already exists for this student and batch.'
      using errcode = '23505';
  end if;

  perform set_config('innovexa.certificate_workflow', 'true', true);
  insert into public.certificates (
    certificate_id,
    student_id,
    course_id,
    batch_id,
    certificate_type,
    student_name_snapshot,
    course_title_snapshot,
    batch_name_snapshot,
    final_percentage,
    final_grade,
    completion_date,
    status,
    verification_hash
  )
  values (
    'PENDING-' || upper(replace(gen_random_uuid()::text, '-', '')),
    p_student_id,
    p_batch_id,
    p_batch_id,
    requested_type,
    student_name,
    course_title,
    course_title,
    final_percentage,
    final_grade,
    current_date,
    'pending_approval',
    lower(replace(gen_random_uuid()::text, '-', ''))
  )
  returning id into certificate_id;

  return certificate_id;
end;
$$;

create or replace function public.approve_certificate(
  p_certificate_id uuid,
  p_admin_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  certificate_record record;
  generated_code text;
begin
  if auth.role() <> 'service_role'
     and (select auth.uid()) is distinct from p_admin_id then
    raise exception 'Administrator identity does not match the signed-in user.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = p_admin_id
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can approve certificates.'
      using errcode = '42501';
  end if;

  select c.id, c.status, c.certificate_code, c.batch_id
    into certificate_record
  from public.certificates c
  where c.id = p_certificate_id
  for update;

  if not found then
    raise exception 'Certificate request does not exist.'
      using errcode = 'P0002';
  end if;

  if certificate_record.status = 'approved'
     and certificate_record.certificate_code is not null then
    return certificate_record.certificate_code;
  end if;

  if certificate_record.status not in ('pending_approval', 'rejected') then
    raise exception 'Only pending or rejected certificate requests can be approved.'
      using errcode = 'P0001';
  end if;

  generated_code := public.generate_certificate_code(certificate_record.batch_id);
  perform set_config('innovexa.certificate_workflow', 'true', true);
  update public.certificates
  set certificate_code = generated_code,
      certificate_id = generated_code,
      status = 'approved',
      approved_by = p_admin_id,
      approved_at = now(),
      issued_by = p_admin_id,
      issued_at = now(),
      completion_confirmed_by = p_admin_id,
      completion_confirmed_at = now(),
      rejection_reason = null,
      revoked_by = null,
      revoked_at = null,
      revoke_reason = null,
      storage_path = batch_id::text || '/' ||
        student_id::text || '/' ||
        generated_code || '.pdf',
      updated_at = now()
  where id = p_certificate_id;

  return generated_code;
end;
$$;

create or replace function public.reject_certificate(
  p_certificate_id uuid,
  p_admin_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role'
     and (select auth.uid()) is distinct from p_admin_id then
    raise exception 'Administrator identity does not match the signed-in user.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'A rejection reason is required.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id = p_admin_id
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can reject certificates.'
      using errcode = '42501';
  end if;
  perform set_config('innovexa.certificate_workflow', 'true', true);

  update public.certificates
  set status = 'rejected',
      rejection_reason = trim(p_reason),
      approved_by = null,
      approved_at = null,
      updated_at = now()
  where id = p_certificate_id
    and status = 'pending_approval';

  if not found then
    raise exception 'Only pending certificate requests can be rejected.'
      using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.revoke_certificate(
  p_certificate_id uuid,
  p_admin_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role'
     and (select auth.uid()) is distinct from p_admin_id then
    raise exception 'Administrator identity does not match the signed-in user.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'A revoke reason is required.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id = p_admin_id
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can revoke certificates.'
      using errcode = '42501';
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
    raise exception 'Only approved certificates can be revoked.'
      using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.mark_certificate_storage_path(
  p_certificate_id uuid,
  p_admin_id uuid,
  p_storage_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role'
     and (select auth.uid()) is distinct from p_admin_id then
    raise exception 'Administrator identity does not match the signed-in user.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = p_admin_id
      and p.role = 'admin'::public.user_role
      and p.approval_status = 'approved'::public.approval_status
  ) then
    raise exception 'Only an approved administrator can update certificate storage.'
      using errcode = '42501';
  end if;
  if nullif(trim(p_storage_path), '') is null then
    raise exception 'A certificate storage path is required.'
      using errcode = '22023';
  end if;
  perform set_config('innovexa.certificate_workflow', 'true', true);

  update public.certificates
  set storage_path = trim(p_storage_path),
      updated_at = now()
  where id = p_certificate_id
    and status = 'approved';

  if not found then
    raise exception 'An approved certificate is required.'
      using errcode = 'P0001';
  end if;
end;
$$;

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
  return new;
end;
$$;

drop trigger if exists guard_certificate_workflow on public.certificates;
create trigger guard_certificate_workflow
before insert or update on public.certificates
for each row execute function public.guard_certificate_workflow();

drop function if exists public.verify_certificate_code(text);
create function public.verify_certificate_code(p_certificate_code text)
returns table (
  verification_status text,
  certificate_code text,
  student_name_snapshot text,
  course_title_snapshot text,
  certificate_type text,
  approved_at timestamptz,
  revoked_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when c.status = 'approved' then 'valid'
      when c.status = 'revoked' then 'revoked'
      else 'not_found'
    end,
    c.certificate_code,
    c.student_name_snapshot,
    c.course_title_snapshot,
    c.certificate_type::text,
    c.approved_at,
    c.revoked_at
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
    null::timestamptz,
    null::timestamptz
  where not exists (
    select 1
    from public.certificates c
    where c.certificate_code = p_certificate_code
      and c.status in ('approved', 'revoked')
  );
$$;

-- Retire the legacy verifier, which returned student unique IDs and institute details.
revoke execute on function public.verify_certificate(text)
  from public, anon, authenticated;

-- RLS
alter table public.certificates enable row level security;

drop policy if exists certificates_read_scoped on public.certificates;
drop policy if exists certificates_admin_manage on public.certificates;
drop policy if exists certificates_student_read on public.certificates;
drop policy if exists certificates_teacher_read on public.certificates;

create policy certificates_read_scoped on public.certificates
for select to authenticated
using (
  public.is_approved_admin()
  or (
    student_id = (select auth.uid())
    and status in ('approved', 'revoked')
    and public.is_approved_student_for(batch_id)
  )
  or public.is_approved_teacher_for(batch_id)
);

-- Private certificate PDF bucket. The Edge Function writes with service_role.
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'certificates',
  'certificates',
  false,
  10485760,
  array['application/pdf']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists certificates_storage_read on storage.objects;
create policy certificates_storage_read on storage.objects
for select to authenticated
using (
  bucket_id = 'certificates'
  and (
    public.is_approved_admin()
    or (
      (storage.foldername(name))[2] = (select auth.uid())::text
      and exists (
        select 1
        from public.certificates c
        where c.batch_id::text = (storage.foldername(name))[1]
          and c.student_id = (select auth.uid())
          and c.status in ('approved', 'revoked')
          and c.storage_path = name
          and public.is_approved_student_for(c.batch_id)
      )
    )
    or exists (
      select 1
      from public.certificates c
      where c.batch_id::text = (storage.foldername(name))[1]
        and public.is_approved_teacher_for(c.batch_id)
        and c.storage_path = name
    )
  )
);

revoke execute on function public.generate_certificate_code(uuid) from public, anon, authenticated;
revoke execute on function public.guard_certificate_workflow() from public, anon, authenticated;
revoke execute on function public.create_certificate_request(uuid, uuid, text) from public, anon;
revoke execute on function public.approve_certificate(uuid, uuid) from public, anon;
revoke execute on function public.reject_certificate(uuid, uuid, text) from public, anon;
revoke execute on function public.revoke_certificate(uuid, uuid, text) from public, anon;
revoke execute on function public.mark_certificate_storage_path(uuid, uuid, text) from public, anon;
revoke execute on function public.verify_certificate_code(text) from public, anon;

grant execute on function public.create_certificate_request(uuid, uuid, text) to authenticated;
grant execute on function public.approve_certificate(uuid, uuid) to authenticated;
grant execute on function public.reject_certificate(uuid, uuid, text) to authenticated;
grant execute on function public.revoke_certificate(uuid, uuid, text) to authenticated;
grant execute on function public.mark_certificate_storage_path(uuid, uuid, text) to authenticated;
grant execute on function public.verify_certificate_code(text) to anon, authenticated;
