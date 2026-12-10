-- 268: posts start 2 days after a creator is accepted, and a creator can be
-- cleared ahead of time so sending their feed recordings opens posting.
--
-- Owner 2026-12-10: "start date is 2 days after not 3". The campaign default
-- was 3, and Inkbound AI's campaign carried it. Agreements already signed
-- keep the words they were signed with.
--
-- Owner 2026-12-10: "fabrizio should be able to start posting once he uploads
-- his fyp". Accounts sent for review wait on a manager. A row in
-- account_preapprovals (service role only, so no creator can write their own)
-- approves that creator's accounts the moment they are sent with both feed
-- recordings. It works on the builds already on phones.

alter table public.marketplace_listings alter column start_days set default 2;

update public.marketplace_listings
set start_days = 2,
    contract_body = replace(contract_body, 'The first post is due within 3 days of signing.', 'The first post is due within 2 days of signing.')
where start_days = 3;

-- The stand-in number where a campaign gives none.
do $$
declare
  r record;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('default_creator_contract', 'listing_contract')
  loop
    execute replace(replace(pg_get_functiondef(r.oid),
      'coalesce(p_start_days, 3)', 'coalesce(p_start_days, 2)'),
      'coalesce(l.start_days, 3)', 'coalesce(l.start_days, 2)');
  end loop;
end $$;

create table if not exists public.account_preapprovals (
  company_id uuid not null references public.companies(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (company_id, creator_id)
);
alter table public.account_preapprovals enable row level security;
revoke all on public.account_preapprovals from anon, authenticated;

create or replace function public.preapproved_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'pending'
     and new.tiktok_recording_path is not null
     and new.instagram_recording_path is not null
     and exists (select 1 from public.account_preapprovals p where p.company_id = new.company_id and p.creator_id = new.creator_id) then
    new.status := 'approved';
    new.reason := null;
    new.decision := jsonb_build_object('by', 'preapproved');
    new.decided_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists creator_accounts_preapproved on public.creator_accounts;
create trigger creator_accounts_preapproved
before insert or update on public.creator_accounts
for each row execute function public.preapproved_account();

insert into public.account_preapprovals (company_id, creator_id)
values ('2630cdbc-2ef5-47e4-8303-5e182e954090', '77a9665a-e8f1-4601-8f5b-198d013deee8')
on conflict do nothing;
