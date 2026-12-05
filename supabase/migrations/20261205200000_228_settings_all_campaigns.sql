-- 228: Settings works across every campaign a creator is in.
--
-- Two things were pinned to the one company the app has open:
--
--   * A creator's own money rows (wallet, ledger, payouts). Payouts adds up
--     every company the person creates for, so with a second campaign the
--     read of the other wallet found nothing, the app tried to open a wallet
--     there, and the whole page failed. A creator now reads their own rows in
--     any company, and may open an empty wallet in any company they create for.
--
--   * The linked TikTok and Instagram. One publishing profile was kept per
--     person (profiles.upload_post_profile), so someone in two campaigns
--     published both to the same accounts. Creators make accounts for each
--     campaign, so the link is now kept per person and company. The table is
--     written and read only by the edge functions (social-connect,
--     post-approved).

-- Same function migration 180 defines, so 180 still applies cleanly later.
create or replace function public.can_create_in(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members m
    where m.profile_id = auth.uid()
      and m.company_id = p_company_id
      and m.removed_at is null
      and (m.role = 'creator' or m.can_create)
  )
$$;

grant execute on function public.can_create_in(uuid) to authenticated;

drop policy if exists "creators read own wallet" on public.creator_wallets;
create policy "creators read own wallet" on public.creator_wallets
  for select
  using (creator_id = auth.uid());

drop policy if exists "creators insert own wallet" on public.creator_wallets;
create policy "creators insert own wallet" on public.creator_wallets
  for insert
  with check (
    creator_id = auth.uid()
    and public.can_create_in(company_id)
    and available_cents = 0
    and pending_cents = 0
    and payout_ready = false
    and payout_rail = 'stripe'
    and stripe_connect_account_id is null
    and mercury_recipient_id is null
    and mercury_invite_id is null
    and mercury_onboarding_url is null
    and mercury_invite_status = 'none'
    and mercury_w9_status = 'none'
    and mercury_invite_sent_at is null
    and mercury_invite_reminder_sent_at is null
    and mercury_onboarded_at is null
  );

drop policy if exists "creators read own ledger" on public.wallet_ledger;
create policy "creators read own ledger" on public.wallet_ledger
  for select
  using (creator_id = auth.uid());

drop policy if exists "creators read own payouts" on public.payouts;
create policy "creators read own payouts" on public.payouts
  for select
  using (creator_id = auth.uid());

drop policy if exists "creators read own mercury payouts" on public.mercury_payouts;
create policy "creators read own mercury payouts" on public.mercury_payouts
  for select
  using (creator_id = auth.uid());

create table if not exists public.creator_social_profiles (
  creator_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  upload_post_profile text not null unique,
  created_at timestamptz not null default now(),
  primary key (creator_id, company_id)
);

comment on table public.creator_social_profiles is
  'The Upload-Post profile holding a creator''s linked TikTok and Instagram for one company. Server only: written by social-connect, read by post-approved.';

alter table public.creator_social_profiles enable row level security;
revoke all on public.creator_social_profiles from anon, authenticated;
grant all on public.creator_social_profiles to service_role;

-- What is linked today stays linked: it goes to the company the person has
-- open when they create for it, else the first company they create for.
insert into public.creator_social_profiles (creator_id, company_id, upload_post_profile)
select p.id, c.company_id, p.upload_post_profile
from public.profiles p
join lateral (
  select m.company_id
  from public.company_members m
  where m.profile_id = p.id
    and m.removed_at is null
    and (m.role = 'creator' or m.can_create)
  order by (m.company_id = p.active_company_id) desc, m.created_at
  limit 1
) c on true
where p.upload_post_profile is not null
on conflict do nothing;
