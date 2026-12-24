# Backend services

INNOVEXA.LMS uses Supabase Auth, PostgreSQL, Row Level Security, private Storage, and Supabase Edge Functions. There is no Express server in the current architecture.

Privileged account creation is implemented in [`supabase/functions/admin-create-user`](../supabase/functions/admin-create-user/index.ts). Deploy it with the Supabase CLI and configure its server-side secrets through Supabase; never add the service-role key to frontend variables.
