-- 193: a creator connects their bank before joining any campaign.
--
-- The bank setup was kept on creator_wallets, one row per company, so a person
-- who creates for no company yet had nowhere to hold it. creator_bank_setup is
-- the same record for the person: one row per creator, written when they set
-- up with no company, and kept in step when they set up through a wallet. A
-- finished row is carried to the wallet of every company they join.
--
-- What is kept where:
--   here     the Mercury recipient and invite ids, and where the setup stands
--   Mercury  the bank account and the W-9 or W-8BEN, with the SSN
-- Noni never receives or stores an SSN or a bank number.
--
-- Access: only the payout edge functions (service role) write. A creator
-- reads where their own setup stands and nothing else: the recipient id, the
-- invite id and the onboarding link are not granted to the app at all. The
-- link is a bearer capability that binds a bank account to a payout identity,
-- so it is only ever emailed.

create table if not exists public.creator_bank_setup (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  -- True once Mercury reports the invite completed.
  payout_ready boolean not null default false,
  payout_rail text not null default 'none' check (payout_rail in ('mercury', 'none')),
  mercury_recipient_id uuid,
  -- Text, not uuid: Mercury documents the invite id as a plain string.
  mercury_invite_id text,
  mercury_invite_status text not null default 'none' check (mercury_invite_status in ('none', 'created', 'completed', 'expired')),
  mercury_w9_status text not null default 'none' check (mercury_w9_status in ('none', 'submitted', 'unknown')),
  -- Server only. Cleared when the setup finishes.
  mercury_onboarding_url text,
  mercury_invite_sent_at timestamptz,
  mercury_invite_reminder_sent_at timestamptz,
  mercury_onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.creator_bank_setup is
  'A creator''s bank setup with Mercury, one row per person. Written only by the payout edge functions. A finished row is carried to creator_wallets for every company the person creates for.';

comment on column public.creator_bank_setup.mercury_onboarding_url is
  'Server only: never granted to anon or authenticated. The link is emailed to the creator and cleared once the setup finishes.';

comment on column public.creator_bank_setup.mercury_invite_id is
  'Mercury RecipientInviteId. Text, not uuid: the Mercury API documents this as a plain string.';

-- The sweep and the reminder read open invites.
create index if not exists creator_bank_setup_open_invite_idx
  on public.creator_bank_setup (mercury_invite_sent_at)
  where mercury_invite_status = 'created';

alter table public.creator_bank_setup enable row level security;

drop policy if exists creator_bank_setup_read on public.creator_bank_setup;
create policy creator_bank_setup_read on public.creator_bank_setup
  for select to authenticated
  using (creator_id = auth.uid() or public.is_platform_admin());

-- No insert, update or delete policy: the app never writes this table.
revoke all on public.creator_bank_setup from anon, authenticated;
grant select (
  creator_id,
  payout_ready,
  payout_rail,
  mercury_invite_status,
  mercury_w9_status,
  mercury_invite_sent_at,
  mercury_onboarded_at,
  created_at,
  updated_at
) on public.creator_bank_setup to authenticated;

grant all on public.creator_bank_setup to service_role;
