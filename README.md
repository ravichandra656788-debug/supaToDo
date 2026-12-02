# SupaTasks Workspace

A responsive task and priority planner backed by an Express security proxy and Supabase PostgREST.

## Security & Secret Rotation Notice

- **Environment Variables**: All database connection URLs and API keys (`SUPABASE_URL`, `SUPABASE_ANON_KEY`) are loaded exclusively on the server via `process.env` (`.env` / AI Studio Secrets panel) and are never exposed to the browser bundle.
- **Credential Rotation Reminder**: If any Supabase key or token was previously committed to version control history, rotate the key immediately in your **Supabase Dashboard → Project Settings → API** and update `SUPABASE_ANON_KEY` in your environment secrets.
- **Row Level Security (RLS)**: Ensure RLS is enabled on `public.todos` in your Supabase project so table access remains restricted to authorized policies.
