# INNOVEXA.LMS — Frontend

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Start the frontend with `npm run dev`.

The public portal selector links to Student and Teacher sign-in. Admin sign-in is available directly at `/admin`; Admin registration is intentionally unavailable. On Vercel, set the project Root Directory to `frontend` so its `vercel.json` SPA rewrite serves direct routes such as `/admin`.

## Validation

- `npm run lint`
- `npm run build`

The frontend uses Supabase Auth and the Supabase database directly. Apply the SQL setup and migrations in the root [`README.md`](../README.md) before using the application. The self-hosted coding runner is a separate deployment prerequisite; it is not an Express API.
