# INNOVEXA.LMS

Responsive role-based LMS for App Development training. The active application uses:

- `frontend/` — React, TypeScript, Tailwind CSS, React Router, Lucide, and Supabase JS.
- `database/schema.sql` — Supabase PostgreSQL tables, triggers, RPCs, Storage buckets, and Row Level Security policies.
- `supabase/functions/` — privileged Supabase Edge Functions.
- `backend/` — notes for the Supabase-managed backend; there is no Express application server.

## Supabase setup — required before testing

1. Create a Supabase project.
2. Open the Supabase **SQL Editor** and run the complete [`database/schema.sql`](./database/schema.sql) file.
   This creates the full LMS database.
3. Run [`database/fix_profiles_rls_recursion.sql`](./database/fix_profiles_rls_recursion.sql) in the Supabase **SQL Editor** after the base schema. It replaces legacy `profiles` policies with the application's self/Admin/assigned-course access rules and removes the recursive-policy condition.
4. Run the complete [`database/lms_management_schema.sql`](./database/lms_management_schema.sql) file in the Supabase **SQL Editor**.
   This management migration adds the permanent `INX-STU-####` / `INX-TCH-####` ID trigger, direct `courses.teacher_id` assignment, enrollment uniqueness, and safe Admin deletion/RLS support. Run it after `database/schema.sql` and re-run it after updating the app.
5. Run [`database/course_cards_and_management.sql`](./database/course_cards_and_management.sql) in the Supabase **SQL Editor**.
   This adds validated course-card content, thumbnail Storage rules, date-derived course duration, date-range checks, the direct teacher foreign key, and enrollment visibility for each student's own request status. Course details are limited to 1,000 characters on insert or when edited. Existing legacy courses remain readable; title/summary checks apply to new or edited course-card content and before publication. Re-run this migration after updating its validation rules and before testing the course catalog.
6. Run [`database/attendance_schema.sql`](./database/attendance_schema.sql) in the Supabase **SQL Editor**.
   This adds student and teacher attendance records, date-unique upserts, audit timestamps, attendance indexes, and role-scoped RLS. Teachers can edit student marks for today and yesterday; Admins can manage any date.
7. Run [`database/teacher_attendance_automation.sql`](./database/teacher_attendance_automation.sql) in the Supabase **SQL Editor** after `database/attendance_schema.sql`.
   This migrates existing Teacher attendance safely, adds effective-dated schedules and leave/holiday records, server-time check-in/check-out RPCs, audited Admin overrides, the shared monthly summary view, and a five-minute `pg_cron` absence job. The project must have the Supabase `pg_cron` extension available. Times and dates use the PostgreSQL project timezone.
8. Run [`database/student_approved_leave.sql`](./database/student_approved_leave.sql) in the Supabase **SQL Editor** after `database/attendance_schema.sql` and `database/fix_profiles_rls_recursion.sql`.
   This adds Student leave requests and review RPC authorization, locks attendance on approved leave, and exposes the shared leave-adjusted attendance summary.
9. Run [`database/monthly_leave_quotas.sql`](./database/monthly_leave_quotas.sql) in the Supabase **SQL Editor** after `database/student_approved_leave.sql` and `database/teacher_attendance_automation.sql`.
   This adds Admin-configurable monthly Student/Teacher leave quotas, self-service Teacher leave requests, quota-checked review RPCs, and audited Admin quota overrides. The default is two calendar days per role per month; Admins can change each allowance in the Leave module.
10. Run [`supabase/migrations/assessments_module.sql`](./supabase/migrations/assessments_module.sql) in the Supabase **SQL Editor**.
   This creates the unified assessments/submissions model, server-side deadline/timer enforcement, private submission Storage policies, grading weights, publishable batch results, and audit logging.
11. Run [`database/course_credit_hours_gradebook.sql`](./database/course_credit_hours_gradebook.sql) in the Supabase **SQL Editor**.
   This adds official course credit hours, requires them before publishing a course, and enables credit-weighted cross-course grade reporting. Existing courses are not assigned assumed credits; edit each course and enter its approved credit value before its results can contribute to an overall grade.
12. Run [`supabase/migrations/student_teacher_workflows.sql`](./supabase/migrations/student_teacher_workflows.sql) in the Supabase **SQL Editor**.
   This adds course-scoped coding exercises and submissions, server-enforced late rules and grading RPC, and protected notification read-state updates.
13. Run [`supabase/migrations/coding_runner_limits.sql`](./supabase/migrations/coding_runner_limits.sql) in the Supabase **SQL Editor**.
   This adds the private, server-enforced daily code execution counters (50 runs per approved Student and 100 per approved Teacher, in UTC).
14. Run [`supabase/migrations/announcements_module.sql`](./supabase/migrations/announcements_module.sql) in the Supabase **SQL Editor**.
   This creates the unified Admin/Teacher announcement model, batch visibility, read tracking, indexes, updated-at trigger, and RLS policies.
15. Run [`supabase/migrations/certificates_module.sql`](./supabase/migrations/certificates_module.sql) in the Supabase **SQL Editor**.
   This extends the existing certificate register with pending approval, snapshots, unique codes/hash, public verification RPC, private PDF storage, and RLS.
16. Run [`supabase/migrations/admin_panel_operations.sql`](./supabase/migrations/admin_panel_operations.sql) in the Supabase **SQL Editor**.
   This enables the Admin calendar, editable institute settings, and role-targeted notification delivery/read monitoring, including the notification RPC and RLS policies.
17. Run [`database/profile_avatars.sql`](./database/profile_avatars.sql) in the Supabase **SQL Editor**.
   This reuses `profiles.avatar_path`, creates the public `avatars` bucket with a 2 MB image limit, and restricts uploads, replacements, and deletions to each authenticated user's own folder.
18. In Supabase **Authentication → URL Configuration**, set **Site URL** to your production Vercel origin (for example, `https://your-app.vercel.app`). Add that origin and its `/reset-password` URL to **Redirect URLs**. Keep `http://localhost:5173` and `http://localhost:5173/reset-password` there for local development. `/admin` is an application route and does not need a separate Supabase redirect URL.
19. Copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public client values. **Never** use a service-role or `sb_secret_` key in a `VITE_*` variable.
20. In `frontend/`, run `npm install`, then `npm run dev`. Open the Vite URL shown in the terminal.

Vite reads `frontend/.env.local` at startup. Restart the dev server after changing it. Do not use VS Code Live Server for this React/Vite application.

The public landing page offers Student and Teacher access only. Admins can open the dedicated sign-in page directly at `https://your-app.vercel.app/admin`; no Supabase SQL changes are needed for this route. Vercel serves direct routes using `frontend/vercel.json` when the project Root Directory is `frontend`, or the root-level `vercel.json` when the Root Directory is the repository.

## First Admin account

There is no public Admin sign-up. In Supabase **Authentication → Users**, create the initial Admin user with a strong password and confirmed email. Normally the database signup trigger creates an unprivileged pending Student profile. If the Auth user was created before the profile trigger was installed, that profile may be missing. Run this statement for only the known Admin email; it creates the missing profile or promotes the existing profile:

```sql
insert into public.profiles (
  id, full_name, email, role, approval_status, approved_by, approved_at
)
select
  u.id,
  left(coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Institute Administrator'
  ), 120),
  lower(u.email),
  'admin'::public.user_role,
  'approved'::public.approval_status,
  u.id,
  now()
from auth.users u
where lower(u.email) = lower('your-admin-email@example.com')
on conflict (id) do update
set role = excluded.role,
    approval_status = excluded.approval_status,
    rejection_reason = null,
    approved_by = excluded.approved_by,
    approved_at = excluded.approved_at
returning id, email, role, approval_status;
```

Replace the example email and verify exactly one row is returned. A zero-row result means that email does not exist in **Authentication → Users**; an error means the existing profile needs review rather than role bypass. Store the Admin password securely; it cannot be recovered from the database. The earlier Express-based `public.users` account is not a Supabase Auth account and will not sign in to the current app.

## Account approval

Public signup accepts only Student or Teacher as a requested role. The database trigger creates those profiles as `pending`; profile approval is separate from course enrollment approval. Users must first confirm the email sent by Supabase. An unconfirmed sign-in shows a resend-confirmation action; after confirmation, signing in routes approved users to their role dashboard, pending users to their status page, and rejected users to their rejection reason. The Admin Students and Teachers pages approve or reject requests. Pending and rejected accounts remain blocked from portal data. An Admin can create an already-approved Student or Teacher with the `admin-create-user` Edge Function.

Deploy the function with the Supabase CLI from the repository root:

```powershell
supabase functions deploy admin-create-user
supabase functions deploy admin-delete-user
supabase functions deploy admin-approve-certificate
supabase functions deploy run-coding-exercise
```

The hosted Supabase Edge Function supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY`; other privileged functions also use the server-only `SUPABASE_SERVICE_ROLE_KEY`. Configure `FRONTEND_ORIGIN` for the deployed application. Do not add any server secrets to frontend env files or source control.

## Self-hosted coding runner

Student and Teacher code is executed only by the institute's Piston runner, never in the browser or through a public execution API. Deploy [`runner/docker-compose.yml`](./runner/docker-compose.yml) and [`runner/Caddyfile`](./runner/Caddyfile) on a dedicated Linux host with Docker and cgroup v2. The upstream Piston API uses a privileged container for its Isolate sandbox; isolate this host, keep its packages patched, and do not expose port 2000 publicly. The included compose file binds that port to loopback only and exposes the execution route through HTTPS Caddy Basic Auth.

1. Point a DNS name at the runner host. In `runner/`, copy `.env.example` to `.env`, set `RUNNER_DOMAIN` and `RUNNER_USER`, and replace `RUNNER_PASSWORD_HASH` with a Caddy hash for a long random password (keep the hash single-quoted in `.env`). Keep the matching un-hashed password only as a Supabase Function secret; do not commit it or put it in frontend configuration.
2. Start the services with `docker compose --env-file .env up -d`. Use the official Piston CLI to install the required runtimes into the persistent Piston package volume: `node`, `typescript`, `python`, `dart`, `kotlin`, and `swift`. For example, from the official Piston checkout's `cli/` directory, run `npm install` and then `node index.js -u http://127.0.0.1:2000 ppman install python` (repeat for each package). From the runner host, verify all six runtime names with `curl http://127.0.0.1:2000/api/v2/runtimes` before enabling execution; the runtime-management endpoints are intentionally not exposed through Caddy.
3. In Supabase **Project Settings → Edge Functions → Secrets**, set `CODE_RUNNER_URL` to `https://runner.example.com/api/v2/execute`, `CODE_RUNNER_USER` to the configured runner user, and `CODE_RUNNER_PASSWORD` to the matching un-hashed password. Set `FRONTEND_ORIGIN` to the deployed web-app origin as well.

The Edge Function verifies the signed-in approved Student/Teacher and course access, then reserves the role's daily quota in PostgreSQL before forwarding code. It limits source to 100 KB, stdin to 4 KB, compile time to 10 seconds, run time to 3 seconds, compile memory to 512 MiB, and run memory to 256 MiB. Failed and timed-out runner calls count toward the quota. Source/stdin are not persisted by the execution path; normal exercise submission storage remains separate. Piston packages must be installed by the operator, not from student requests.

## Existing legacy data

The earlier setup created a private custom `public.users` table and a non-Supabase-Auth Admin record. The current app uses `auth.users` plus `public.profiles`; no password or account is migrated automatically. The old table is not queried by the current app. After confirming it contains no needed records, an administrator can remove the old `public.users` table from the Supabase SQL Editor. Do not run the old setup or Admin scripts.

## Current implementation coverage

Implemented: Supabase Auth signup/login/password recovery/logout, role and approval route guards, pending/rejected account pages, RLS-backed Admin approval queues and enrollment decisions, data-driven course categories and validated course cards with 16:9 thumbnail uploads, date-derived duration, edit/publish/archive controls, direct teacher assignment, Admin student enrollment management, and Student/Teacher course scoping, student attendance marking/history/leave-aware percentage summaries with RLS, Student leave requests and Teacher self-service leave with Admin/assigned-Teacher review, attendance synchronization, monthly role quotas and reasoned/audited Admin overrides, consolidated Admin Attendance and Leave modules, automated Teacher attendance with dynamic schedules, server-time check-in/out, cron-generated absences, approved leave/holiday handling, shared monthly metrics and audited Admin overrides, editable institute settings, Admin calendar events and assessment-deadline monitoring, role-targeted Admin notifications with read monitoring, Student/Teacher calendar and notification inboxes with protected read-state updates, per-course Student progress and Teacher progress/grading analytics, course-scoped coding exercise authoring/draft/submission/review/grading and isolated Piston execution with server-enforced role quotas and resource limits, scoped live dashboard data, profile editing, teacher lesson/module publishing with protected material uploads, student lesson progress, assignment/project create-submit-download-grade workflows, teacher quiz authoring, timed student quiz attempts with protected answer keys and automatic MCQ/True-False marks, transactional manual short-answer grading, batch-weighted/publishable results, Admin certificate approval/issue/revoke with audit, student certificate views, downloadable PDFs with QR verification links, public certificate verification, and announcements.

The Admin calendar combines managed events with assessment deadlines. Student and Teacher calendars show role-scoped events and published assessment deadlines. Student course completion is calculated from published lessons completed and published assessments submitted; Teacher analytics are restricted to assigned courses and approved enrollees.

The Results page provides a cross-course gradebook using published per-course results weighted by each course's configured credit hours. Overall averages are withheld when any published result lacks configured credits; unpublished results are listed separately and do not affect the average.

If you re-run [`database/schema.sql`](./database/schema.sql) after it has already been installed, re-run the module migrations above afterward in the same order. In particular, `certificates_module.sql` must be run after the base schema because it installs the scoped public verification RPC and certificate workflow policies.

## Multi-course identities and assignments

Each approved Student or Teacher keeps one Auth account and receives one immutable sequential `unique_code` (`INX-STU-0001` or `INX-TCH-0001`). That ID is assigned when the profile is approved and is shared across all courses. Students enroll in multiple courses through `enrollments`; each student/course pair is unique. A Teacher can teach multiple courses through `courses.teacher_id`, with one assigned teacher per course. No `course_teachers` table is used. The migration carries forward a legacy course assignment only when exactly one instructor was assigned; courses with multiple legacy instructors are left unassigned for an Admin to review. The legacy `course_instructors` table is retained but locked down rather than deleted.

Still required before describing the LMS as fully live: deploy the self-hosted runner and its six language runtimes, configure the Supabase Edge Function secrets, and validate SQL/RLS/Edge Functions in the live Supabase project. These are external deployment and verification steps; the runner integration and cross-course gradebook code are implemented.

## Validation

From `frontend/`:

```powershell
npm run lint
npm run build
```

Database policies require validation in your Supabase project after running the schema; do not treat a frontend build as a database/security test.
