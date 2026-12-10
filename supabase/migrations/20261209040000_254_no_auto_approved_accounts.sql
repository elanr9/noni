-- 254: no creator's accounts are approved without the full path.
-- Migration 209 (2026-12-02) let an invited creator's own connected accounts
-- count as approved at once (confirm_own_accounts), skipping warm up and
-- feeds. The owner reversed that on 2026-12-08, and the app stopped calling
-- it, but TestFlight builds from before still do: Sebastian Delacruz was
-- approved that way the day he joined Inkbound AI, with no warm up, so the
-- posting reminders counted him as due and told the managers he had not
-- posted. Now the function approves nothing, so an old build falls through
-- to the normal path (warm up, feeds, sent for review, approved by a manager).

create or replace function public.confirm_own_accounts(p_company_id uuid, p_tiktok text, p_instagram text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return false;
end;
$$;

-- Accounts approved by that shortcut go back to not sent: the creator is
-- back on warm up. Only rows the shortcut wrote, and only with no post made.
delete from public.creator_accounts ca
where ca.decision ->> 'by' = 'invited_connect'
  and not exists (
    select 1 from public.assignments a
    where a.company_id = ca.company_id and a.creator_id = ca.creator_id
  );
