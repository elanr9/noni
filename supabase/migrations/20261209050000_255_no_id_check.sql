-- No ID check (owner, 2026-12-09): Connect bank goes straight to Mercury.
--
-- Nothing in the law asks Noni for a photo ID before paying a creator. The W-9
-- (name, SSN, address) is collected by Mercury at bank setup, and Mercury does
-- the bank's own identity and sanctions checks. So the Stripe Identity step
-- that stood in front of bank setup (migration 240) goes.
--
-- creator_identity_ready() is asked by mercury-create-invite and read by the
-- app through my_legal_status(). It now always says yes, so every build,
-- old TestFlight ones too, opens the bank setup at once.

create or replace function public.creator_identity_ready(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select true;
$$;

revoke all on function public.creator_identity_ready(uuid) from public, anon, authenticated;
grant execute on function public.creator_identity_ready(uuid) to service_role;

update public.platform_flags set enabled = false where key = 'require_identity';
