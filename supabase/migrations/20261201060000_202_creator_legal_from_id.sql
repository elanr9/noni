-- 202: a creator's legal details come from the ID check, not from a form.
-- The app no longer asks for a legal name or a date of birth. The creator
-- confirms they work as an independent contractor (and accepts the Terms),
-- Stripe checks their ID, and creator-identity writes the name on the ID to
-- creator_legal and marks the details complete. The tax form (W-9), with the
-- SSN and the address a 1099 needs, is taken by Mercury at bank setup.
--
-- So a row now starts with only the confirmation on it: the name and birth
-- date become optional, and completed_at is set when the ID check passes.
-- Nothing reads a row before it is complete (creator_legal_ready).

alter table public.creator_legal
  alter column legal_first_name drop not null,
  alter column legal_last_name drop not null,
  alter column date_of_birth drop not null;

/** The creator confirms they are an independent contractor. Starts their legal record; the ID check finishes it. */
create or replace function public.attest_creator_legal()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  insert into public.creator_legal as l (user_id, country, attested_at)
  values (v_uid, 'US', now())
  on conflict (user_id) do update set attested_at = now(), updated_at = now();
end;
$$;

revoke all on function public.attest_creator_legal() from public, anon;
grant execute on function public.attest_creator_legal() to authenticated;

-- The app also needs to know the confirmation is given, to pick the ID check up where it was left.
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
    'ready', public.creator_legal_ready(auth.uid())
  );
$$;

revoke all on function public.my_legal_status() from public, anon;
grant execute on function public.my_legal_status() to authenticated;
