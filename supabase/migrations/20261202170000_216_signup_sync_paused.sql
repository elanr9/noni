-- A way to hold the hourly sign-up pull for one company without touching its
-- Supabase connection. project_ref used to be nulled for that, which made the
-- website read the company as disconnected and reopened its onboarding step.
alter table public.company_signup_sources
  add column if not exists sync_paused boolean not null default false;
