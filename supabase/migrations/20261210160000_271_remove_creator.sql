-- 271: a manager takes a creator off the campaign from the app (owner 2026-12-10).
--
-- The Creators tab opens a creator's profile and posts; from there a manager
-- can remove them. The seat is closed the same way a leave closes it
-- (company_members.removed_at), and the trigger from 234 does the rest: the
-- agreement ends as company_removed, an accepted application is withdrawn and
-- an open request to leave is closed. Their posts and what they earned stay.

create or replace function public.remove_creator(p_creator_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_company_id();
  v_company text;
  v_done int;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if v_company_id is null or not (public.is_platform_admin() or public.is_campaign_manager()) then
    raise exception 'Only a manager can do that' using errcode = '42501';
  end if;
  if p_creator_id = v_uid then
    raise exception 'You cannot remove yourself';
  end if;

  update public.company_members
    set removed_at = now()
    where company_id = v_company_id and profile_id = p_creator_id
      and removed_at is null and role = 'creator';
  get diagnostics v_done = row_count;
  if v_done = 0 then
    raise exception 'That creator is not on this campaign';
  end if;

  select c.name into v_company from public.companies c where c.id = v_company_id;
  perform public.marketplace_notify(
    v_company_id, array[p_creator_id], 'marketplace_creator_removed',
    split_part(public.creator_push_name(p_creator_id), ' ', 1) || ', your campaign with ' || v_company || ' ended today',
    'Click here to view your campaigns',
    'noni://creator/' || v_company_id || '/market',
    jsonb_build_object('company_id', v_company_id)
  );
end;
$$;

revoke all on function public.remove_creator(uuid) from public, anon;
grant execute on function public.remove_creator(uuid) to authenticated;
