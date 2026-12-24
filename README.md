# INNOVEXA.LMS

Responsive role-based LMS for App Development training. The active application uses:

- `frontend/` — React, TypeScript, Tailwind CSS, React Router, Lucide, and Supabase JS.
- `database/schema.sql` — Supabase PostgreSQL tables, triggers, RPCs, Storage buckets, and Row Level Security policies.
- `supabase/functions/` — privileged Supabase Edge Functions.
- `backend/` — notes for the Supabase-managed backend; there is no Express application server.

## Supabase setup — required before testing

1. Create a Supabase project.
2. Open the Supabase **SQL Editor** and run the complete [`database/schema.sql`](./database/schema.sql) file.
3. In **Authentication → URL Configuration**, set the local Site URL to `http://localhost:5173` and allow the redirect URL `http://localhost:5173/reset-password` (add your deployed URLs when hosting).
4. Copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public client values. **Never** use a service-role or `sb_secret_` key in a `VITE_*` variable.
5. In `frontend/`, run `npm install`, then `npm run dev`. Open the Vite URL shown in the terminal.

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

Public signup accepts only Student or Teacher as a requested role. The database trigger creates those profiles as `pending`; profile approval is separate from course enrollment approval. The Admin Students and Teachers pages approve or reject requests. Pending users see their own status page; rejected accounts remain blocked from portal data. An Admin can create an already-approved Student or Teacher with the `admin-create-user` Edge Function.

Deploy the function with the Supabase CLI from the repository root:

```powershell
supabase functions deploy admin-create-user
```

The hosted Supabase Edge Function supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`; configure `FRONTEND_ORIGIN` for the deployed application as needed. The service-role key remains server-side. Do not add it to frontend env files or source control.

## Existing legacy data

The earlier setup created a private custom `public.users` table and a non-Supabase-Auth Admin record. The current app uses `auth.users` plus `public.profiles`; no password or account is migrated automatically. The old table is not queried by the current app. After confirming it contains no needed records, an administrator can remove the old `public.users` table from the Supabase SQL Editor. Do not run the old setup or Admin scripts.

## Current implementation coverage

Implemented: Supabase Auth signup/login/password recovery/logout, role and approval route guards, pending/rejected account pages, RLS-backed Admin approval queues and enrollment decisions, data-driven course categories/course creation, teacher assignment, course publishing, learner enrollment requests, scoped live dashboard data, profile editing, teacher lesson/module publishing with protected material uploads, student lesson progress, assignment/project create-submit-download-grade workflows, teacher quiz authoring, timed student quiz attempts with protected answer keys and automatic MCQ/True-False marks, transactional manual short-answer grading, Admin certificate issue/revoke with completion-confirmation audit, student certificate views, branded local PDF generation with QR verification links, public certificate verification, and announcements.

Calendar is no longer exposed in the portal navigation. Its database table and policies remain in the schema so existing calendar data is not deleted.

If the schema was already installed, re-run [`database/schema.sql`](./database/schema.sql) after updating the app. The idempotent script adds certificate completion-audit fields, backfills existing certificate records, and installs server-side checks for approved learners and course enrollments.

Still required before describing the LMS as complete: gradebook aggregation, coding-exercise execution, notification/read-state UX, and full institute-settings management. Some administrative editing and course-catalog workflows also remain. The SQL schema includes tables/policies for unfinished areas, but schema coverage does not mean those end-user workflows are complete. No live Supabase SQL/RLS or Edge Function workflow has been validated in this workspace.

## Validation

From `frontend/`:

```powershell
npm run lint
npm run build
```

Database policies require validation in your Supabase project after running the schema; do not treat a frontend build as a database/security test.
