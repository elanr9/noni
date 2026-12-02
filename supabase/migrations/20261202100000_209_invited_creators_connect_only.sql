-- 209: creators a company brings in (an email invite or a campaign invite, so
-- no application of their own) already have their accounts. Their campaign path
-- is the agreement and connecting those accounts: no new accounts, no warm up,
-- no screen recordings, no review. Creators who applied keep the full path.
--
-- my_campaign_setup says 'invited'. confirm_own_accounts is called by the app
-- once both accounts are linked: for an invited creator it writes their
-- creator_accounts row as approved, which is what publish-campaign assigns by.

create or replace function public.my_campaign_setup(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_full boolean;
  v_app public.marketplace_applications;
  v_listing uuid;
  v_cp public.creator_profiles;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select m.role into v_role from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid and m.removed_at is null;
  v_full := v_role = 'creator';
  select * into v_cp from public.creator_profiles where user_id = v_uid;

  -- Any member's own application: a manager who signed shows it signed.
  select * into v_app from public.marketplace_applications a
    where a.company_id = p_company_id and a.creator_id = v_uid
      and a.status = 'accepted' and a.signed_at is not null
    order by a.updated_at desc
    limit 1;

  if v_full then
    select * into v_app from public.marketplace_applications a
      where a.company_id = p_company_id and a.creator_id = v_uid
        and a.status in ('accepted', 'offered', 'invited')
      order by (a.status = 'accepted' and a.signed_at is not null) desc, a.updated_at desc
      limit 1;
    select l.id into v_listing from public.marketplace_listings l
      where l.company_id = p_company_id and length(trim(coalesce(l.contract_body, ''))) >= 40
      order by (l.status = 'open') desc, l.created_at
      limit 1;
  end if;

  return jsonb_build_object(
    'full', coalesce(v_full, false),
    'profile_ready', v_cp.birth_year is not null
      and (nullif(trim(coalesce(v_cp.tiktok, '')), '') is not null
        or nullif(trim(coalesce(v_cp.instagram, '')), '') is not null),
    'legal_ready', public.creator_legal_ready(v_uid),
    'agreement', case
      when v_app.status = 'accepted' and v_app.signed_at is not null then 'signed'
      when not coalesce(v_full, false) then 'none'
      when v_app.status = 'accepted' and v_app.signed_at is not null then 'signed'
      -- Every creator signs. start_campaign_agreement writes the campaign
      -- when the company has none yet.
      else 'to_sign'
    end,
    'invited', coalesce(v_full, false) and not exists (
      select 1 from public.marketplace_applications x
      where x.company_id = p_company_id and x.creator_id = v_uid and x.origin = 'applied'
    ),
    'application_id', v_app.id,
    'listing_id', coalesce(v_app.listing_id, v_listing)
  );
end;
$$;

create or replace function public.confirm_own_accounts(p_company_id uuid, p_tiktok text, p_instagram text)
returns boolean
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
  -- A creator on this company who never applied to it: brought in by the company.
  if not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid and m.removed_at is null and m.role = 'creator'
  ) or exists (
    select 1 from public.marketplace_applications a
    where a.company_id = p_company_id and a.creator_id = v_uid and a.origin = 'applied'
  ) then
    return false;
  end if;

  insert into public.creator_accounts (company_id, creator_id, status, tiktok_handle, instagram_handle, decision, decided_at)
  values (
    p_company_id, v_uid, 'approved',
    nullif(trim(coalesce(p_tiktok, '')), ''), nullif(trim(coalesce(p_instagram, '')), ''),
    jsonb_build_object('by', 'invited_connect'), now()
  )
  on conflict (company_id, creator_id) do update
    set status = 'approved',
        tiktok_handle = coalesce(excluded.tiktok_handle, public.creator_accounts.tiktok_handle),
        instagram_handle = coalesce(excluded.instagram_handle, public.creator_accounts.instagram_handle),
        reason = null,
        decision = excluded.decision,
        decided_at = now(),
        updated_at = now();
  return true;
end;
$$;

revoke execute on function public.confirm_own_accounts(uuid, text, text) from public, anon;
grant execute on function public.confirm_own_accounts(uuid, text, text) to authenticated;
