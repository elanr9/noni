-- Hide the payout secrets on creator_wallets from the app.
--
-- 173 locked wallet writes down, and 193 keeps the person's own bank setup
-- (creator_bank_setup) out of the app's reach: the onboarding link and the
-- Mercury ids are "server only". The same columns on creator_wallets were
-- still readable through the table-wide SELECT grant, so a creator (and every
-- campaign manager in the company, through "admins read wallets") could read
-- the onboarding link back out. That link is a bearer capability that binds a
-- bank account and a W-9 to the payout identity; it is meant to reach the
-- creator only by email, so a stolen session cannot claim it.
--
-- SELECT becomes column-level and leaves out:
--   mercury_onboarding_url           the bearer link
--   mercury_recipient_id             the payout destination
--   mercury_invite_id                Mercury's handle on the invite
--   stripe_connect_account_id        the old rail's payout destination
--   mercury_invite_reminder_sent_at  internal bookkeeping
--
-- The app and the website read only the columns granted below (the app moved
-- off select('*') in the same change). Edge functions and the website's ops
-- pages use service_role, which keeps its table grants and bypasses RLS.
-- Writes are unchanged: 173 already governs them.

-- A column grant has no effect while a table-level grant of the same privilege
-- exists, so the table-level SELECT goes first.
revoke select on public.creator_wallets from anon, authenticated;

grant select (
  id,
  company_id,
  creator_id,
  available_cents,
  pending_cents,
  payout_ready,
  payout_rail,
  mercury_invite_status,
  mercury_invite_sent_at,
  mercury_onboarded_at,
  mercury_w9_status
) on public.creator_wallets to authenticated;

-- anon has no session, so RLS already returns no rows; leave it nothing at all.
revoke insert on public.creator_wallets from anon;
