-- The ID check moves to the first cash out (owner, 2026-12-08).
--
-- Nothing in the law asks for an ID check before a creator applies, signs or
-- posts; what is needed (the W-9) is needed before the first payment. So the
-- Stripe check no longer stands in front of applying or signing: it runs when
-- the creator connects a bank, and only bank setup waits for it.
--
-- creator_legal_ready() is called by every apply, sign and setup function
-- (181, 184, 187, 189, 208, 209, 226). It now always says yes, so none of
-- them has to change. The old rule lives on as creator_identity_ready(),
-- which mercury-create-invite asks before it starts bank setup.

create or replace function public.creator_identity_ready(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.creator_legal l
    where l.user_id = p_user
      and l.completed_at is not null
      and (
        l.identity_status = 'verified'
        or not coalesce((select f.enabled from public.platform_flags f where f.key = 'require_identity'), false)
      )
  );
$$;

revoke all on function public.creator_identity_ready(uuid) from public, anon, authenticated;
grant execute on function public.creator_identity_ready(uuid) to service_role;

/** Applying and signing no longer wait for anything legal. Kept so its callers stay as they are. */
create or replace function public.creator_legal_ready(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select true;
$$;

-- ready: may apply and sign (always, now). identity_ready: may set up a bank.
create or replace function public.my_legal_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'completed', exists (select 1 from public.creator_legal l where l.user_id = auth.uid() and l.completed_at is not null),
    'attested', exists (select 1 from public.creator_legal l where l.user_id = auth.uid() and l.attested_at is not null),
    'identity_status', coalesce((select l.identity_status from public.creator_legal l where l.user_id = auth.uid()), 'none'),
    'identity_required', coalesce((select f.enabled from public.platform_flags f where f.key = 'require_identity'), false),
    'ready', public.creator_legal_ready(auth.uid()),
    'identity_ready', public.creator_identity_ready(auth.uid())
  );
$$;

revoke all on function public.my_legal_status() from public, anon;
grant execute on function public.my_legal_status() to authenticated;
