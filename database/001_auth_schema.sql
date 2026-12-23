create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 120),
  email text not null,
  password_hash text not null,
  role text not null check (role in ('admin', 'teacher', 'student')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists users_email_lower_unique
  on public.users (lower(email));

alter table public.users enable row level security;

revoke all on table public.users from anon, authenticated;
grant all on table public.users to service_role;
