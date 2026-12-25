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
3. Run the complete [`database/lms_management_schema.sql`](./database/lms_management_schema.sql) file in the Supabase **SQL Editor**.
   This management migration adds the permanent `INX-STU-####` / `INX-TCH-####` ID trigger, direct `courses.teacher_id` assignment, enrollment uniqueness, and safe Admin deletion/RLS support. Run it after `database/schema.sql` and re-run it after updating the app.
4. Run [`supabase/migrations/assessments_module.sql`](./supabase/migrations/assessments_module.sql) in the Supabase **SQL Editor**.
   This creates the unified assessments/submissions model, server-side deadline/timer enforcement, private submission Storage policies, grading weights, publishable batch results, and audit logging.
5. Run [`supabase/migrations/announcements_module.sql`](./supabase/migrations/announcements_module.sql) in the Supabase **SQL Editor**.
   This creates the unified Admin/Teacher announcement model, batch visibility, read tracking, indexes, updated-at trigger, and RLS policies.
6. Run [`supabase/migrations/certificates_module.sql`](./supabase/migrations/certificates_module.sql) in the Supabase **SQL Editor**.
   This extends the existing certificate register with pending approval, snapshots, unique codes/hash, public verification RPC, private PDF storage, and RLS.
7. Run [`supabase/migrations/admin_panel_operations.sql`](./supabase/migrations/admin_panel_operations.sql) in the Supabase **SQL Editor**.
   This enables the Admin calendar, editable institute settings, and role-targeted notification delivery/read monitoring, including the notification RPC and RLS policies.
8. In **Authentication → URL Configuration**, set the local Site URL to `http://localhost:5173` and allow the redirect URL `http://localhost:5173/reset-password` (add your deployed URLs when hosting). Keep Email confirmation enabled so users verify their address before signing in.
9. Copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public client values. **Never** use a service-role or `sb_secret_` key in a `VITE_*` variable.
10. In `frontend/`, run `npm install`, then `npm run dev`. Open the Vite URL shown in the terminal.

Vite reads `frontend/.env.local` at startup. Restart the dev server after changing it. Do not use VS Code Live Server for this React/Vite application.

## First Admin account

There is no public Admin sign-up. In Supabase **Authentication → Users**, create the initial Admin user with a strong password and confirmed email. The database signup trigger initially creates an unprivileged pending Student profile. Then, in the SQL Editor, promote only that known Auth user:

```sql
update public.profiles p
set role = 'admin',
    approval_status = 'approved',
    approved_by = p.id,
    approved_at = now()
where p.id = (
  select u.id
  from auth.users u
  where lower(u.email) = lower('your-admin-email@example.com')
);
```

Verify exactly one row was updated. Store the Admin password securely; it cannot be recovered from the database. The earlier Express-based `public.users` account is not a Supabase Auth account and will not sign in to the current app.

## Account approval

Public signup accepts only Student or Teacher as a requested role. The database trigger creates those profiles as `pending`; profile approval is separate from course enrollment approval. Users must first confirm the email sent by Supabase. An unconfirmed sign-in shows a resend-confirmation action; after confirmation, signing in routes approved users to their role dashboard, pending users to their status page, and rejected users to their rejection reason. The Admin Students and Teachers pages approve or reject requests. Pending and rejected accounts remain blocked from portal data. An Admin can create an already-approved Student or Teacher with the `admin-create-user` Edge Function.

Deploy the function with the Supabase CLI from the repository root:

```powershell
supabase functions deploy admin-create-user
supabase functions deploy admin-delete-user
supabase functions deploy admin-approve-certificate
```

The hosted Supabase Edge Function supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`; configure `FRONTEND_ORIGIN` for the deployed application as needed. The service-role key remains server-side. Do not add it to frontend env files or source control.

## Existing legacy data

The earlier setup created a private custom `public.users` table and a non-Supabase-Auth Admin record. The current app uses `auth.users` plus `public.profiles`; no password or account is migrated automatically. The old table is not queried by the current app. After confirming it contains no needed records, an administrator can remove the old `public.users` table from the Supabase SQL Editor. Do not run the old setup or Admin scripts.

## Current implementation coverage

Implemented: Supabase Auth signup/login/password recovery/logout, role and approval route guards, pending/rejected account pages, RLS-backed Admin approval queues and enrollment decisions, data-driven course categories/course creation/editing, teacher assignment, course publishing/archive, learner enrollment requests, editable institute settings, Admin calendar events and assessment-deadline monitoring, role-targeted Admin notifications with read monitoring, scoped live dashboard data, profile editing, teacher lesson/module publishing with protected material uploads, student lesson progress, assignment/project create-submit-download-grade workflows, teacher quiz authoring, timed student quiz attempts with protected answer keys and automatic MCQ/True-False marks, transactional manual short-answer grading, batch-weighted/publishable results, Admin certificate approval/issue/revoke with audit, student certificate views, downloadable PDFs with QR verification links, public certificate verification, and announcements.

The Admin calendar is exposed in the Admin navigation and combines managed events with assessment deadlines. Calendar views for Students and Teachers remain part of their subsequent panel work.

If you re-run [`database/schema.sql`](./database/schema.sql) after it has already been installed, re-run the module migrations above afterward in the same order. In particular, `certificates_module.sql` must be run after the base schema because it replaces the legacy public verifier and removes the old certificate policy/issue trigger.

## Multi-course identities and assignments

Each approved Student or Teacher keeps one Auth account and receives one immutable sequential `unique_code` (`INX-STU-0001` or `INX-TCH-0001`). That ID is assigned when the profile is approved and is shared across all courses. Students enroll in multiple courses through `enrollments`; each student/course pair is unique. A Teacher can teach multiple courses through `courses.teacher_id`, with one assigned teacher per course. No `course_teachers` table is used. The migration carries forward a legacy course assignment only when exactly one instructor was assigned; courses with multiple legacy instructors are left unassigned for an Admin to review. The legacy `course_instructors` table is retained but locked down rather than deleted.

Still required before describing the LMS as complete: gradebook aggregation, coding-exercise execution, Student/Teacher notification inbox and read-state UX, and Student/Teacher calendar workflows. The Admin course catalog editing/archive, settings CRUD, calendar, and notification delivery/monitoring workflows are implemented. The SQL schema includes tables/policies for unfinished areas, but schema coverage does not mean those end-user workflows are complete. No live Supabase SQL/RLS or Edge Function workflow has been validated in this workspace.

## Validation

From `frontend/`:

```powershell
npm run lint
npm run build
```

Database policies require validation in your Supabase project after running the schema; do not treat a frontend build as a database/security test.
