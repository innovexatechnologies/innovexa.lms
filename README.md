# INNOVEXA.LMS

The initial project is organized into three main areas:

- `frontend/` — React, TypeScript, Tailwind CSS, React Router, and Lucide icons.
- `backend/` — Express API and TypeScript authentication logic.
- `database/` — PostgreSQL SQL for Supabase.

## Supabase setup

1. Create a Supabase project.
2. Run `database/001_auth_schema.sql` in the Supabase SQL Editor.
3. Copy `backend/.env.example` to `backend/.env`.
4. Set `SUPABASE_URL`, the **server-only** `SUPABASE_SERVICE_ROLE_KEY`, and a random `SESSION_SECRET` of at least 32 characters.
5. Never put the service-role key in `frontend/.env` or any `VITE_*` variable.

The Express API is the only application component that accesses the database. The `users` table has Row Level Security enabled and does not grant access to browser roles.

## Create the first Admin

Set `ADMIN_FULL_NAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` in `backend/.env`, then run `npm run admin:create` from `backend/`. This one-time server-side script hashes the password and creates an active Admin; there is no public Admin registration route. Remove the three `ADMIN_*` values from the environment after creation.

## Run locally

Use two terminals:

1. In `backend/`, run `npm install`, then `npm run dev`.
2. In `frontend/`, run `npm install`, copy `.env.example` to `.env` if the default API URL needs changing, then run `npm run dev`.

Student and Teacher sign-ups create accounts in the `pending` state. They can sign in after an administrator approves them. Approval management and role dashboards are subsequent development steps; the current milestone provides the portal selector and authentication screens.

## Checks

- Frontend: `npm run lint` and `npm run build` from `frontend/`.
- Backend: `npm run build` from `backend/`.
