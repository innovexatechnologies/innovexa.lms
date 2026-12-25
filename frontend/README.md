# INNOVEXA.LMS — Frontend

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `VITE_API_URL` if the backend is not at `http://localhost:4000`.
3. Start the frontend with `npm run dev`.

The public portal selector links to Student and Teacher sign-in. Admin sign-in is available directly at `/admin`; Admin registration is intentionally unavailable. On Vercel, set the project Root Directory to `frontend` so its `vercel.json` SPA rewrite serves direct routes such as `/admin`.

## Validation

- `npm run lint`
- `npm run build`

Authentication requests are sent to the Express API. They require the backend configuration and the SQL migration in the root `database/` folder.
