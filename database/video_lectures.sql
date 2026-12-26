begin;

create table if not exists public.video_lectures (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(title) between 5 and 140),
  short_description text not null default ''
    check (char_length(short_description) <= 500),
  topic text check (topic is null or char_length(topic) <= 120),
  lecture_date date not null default current_date,
  duration_minutes integer check (
    duration_minutes is null or duration_minutes between 1 and 1440
  ),
  youtube_url text not null
    check (youtube_url ~ '^https://www[.]youtube[.]com/watch[?]v=[A-Za-z0-9_-]{11}$'),
  thumbnail_path text,
  status text not null default 'draft'
    check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists video_lectures_course_id_idx
  on public.video_lectures (course_id);
create index if not exists video_lectures_teacher_id_idx
  on public.video_lectures (teacher_id);
create index if not exists video_lectures_status_idx
  on public.video_lectures (status);
create index if not exists video_lectures_course_status_idx
  on public.video_lectures (course_id, status);

drop trigger if exists video_lectures_set_updated_at on public.video_lectures;
create trigger video_lectures_set_updated_at
before update on public.video_lectures
for each row execute function public.set_updated_at();

alter table public.video_lectures enable row level security;

drop policy if exists video_lectures_student_read on public.video_lectures;
create policy video_lectures_student_read on public.video_lectures
for select to authenticated
using (
  status = 'published'
  and (select public.is_approved_student_for(course_id))
);

drop policy if exists video_lectures_teacher_read on public.video_lectures;
create policy video_lectures_teacher_read on public.video_lectures
for select to authenticated
using (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
);

drop policy if exists video_lectures_teacher_insert on public.video_lectures;
create policy video_lectures_teacher_insert on public.video_lectures
for insert to authenticated
with check (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
);

drop policy if exists video_lectures_teacher_update on public.video_lectures;
create policy video_lectures_teacher_update on public.video_lectures
for update to authenticated
using (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
)
with check (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
);

drop policy if exists video_lectures_teacher_delete on public.video_lectures;
create policy video_lectures_teacher_delete on public.video_lectures
for delete to authenticated
using (
  teacher_id = (select auth.uid())
  and (select public.is_approved_teacher_for(course_id))
);

drop policy if exists video_lectures_admin_read on public.video_lectures;
create policy video_lectures_admin_read on public.video_lectures
for select to authenticated
using ((select public.is_approved_admin()));

drop policy if exists video_lectures_admin_update on public.video_lectures;
create policy video_lectures_admin_update on public.video_lectures
for update to authenticated
using ((select public.is_approved_admin()))
with check ((select public.is_approved_admin()));

drop policy if exists video_lectures_admin_delete on public.video_lectures;
create policy video_lectures_admin_delete on public.video_lectures
for delete to authenticated
using ((select public.is_approved_admin()));

grant select, insert, update, delete on public.video_lectures to authenticated;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'video-lecture-covers',
  'video-lecture-covers',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists video_lecture_covers_public_read on storage.objects;
create policy video_lecture_covers_public_read on storage.objects
for select to anon, authenticated
using (bucket_id = 'video-lecture-covers');

drop policy if exists video_lecture_covers_insert on storage.objects;
create policy video_lecture_covers_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'video-lecture-covers'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_approved_admin())
  )
);

drop policy if exists video_lecture_covers_update on storage.objects;
create policy video_lecture_covers_update on storage.objects
for update to authenticated
using (
  bucket_id = 'video-lecture-covers'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_approved_admin())
  )
)
with check (
  bucket_id = 'video-lecture-covers'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_approved_admin())
  )
);

drop policy if exists video_lecture_covers_delete on storage.objects;
create policy video_lecture_covers_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'video-lecture-covers'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_approved_admin())
  )
);

commit;
