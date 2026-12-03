-- A company asks for a new Scout search instead of starting one itself (each
-- search costs Apify money). One open request per company; Noni runs the
-- search from ops, which closes the request. Service role only.
create table if not exists public.scout_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  brief text not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create unique index if not exists scout_requests_one_open
  on public.scout_requests (company_id) where handled_at is null;
alter table public.scout_requests enable row level security;
revoke all on public.scout_requests from anon, authenticated;
grant all on public.scout_requests to service_role;

-- Emails the founders, the way a new lead does.
create or replace function public.notify_scout_request_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/notify-lead',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('scout_request_id', new.id),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.notify_scout_request_created() from public, anon, authenticated;

drop trigger if exists scout_requests_notify_created on public.scout_requests;
create trigger scout_requests_notify_created
  after insert on public.scout_requests
  for each row execute function public.notify_scout_request_created();
