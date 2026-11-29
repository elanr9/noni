-- 184: what a creator still owes a campaign before the first post, in one
-- read, and the agreement for creators who joined without signing one.
--
-- Until now only a creator who came in through the marketplace signed an
-- agreement. Someone who joined by a team invite or a join code signed
-- nothing, and the app's setup list asked for accounts and warm up only.
-- The list now asks every creator for the same things, in order:
--   profile -> legal details -> agreement -> accounts -> warm up
--
--   * my_campaign_setup(company): read only. Says whether this person owes
--     the full list (a plain creator does; someone who manages the company
--     and also posts for it signs nothing with themselves), and where the
--     profile, the legal details and the agreement stand.
--   * start_campaign_agreement(company): writes this creator's own agreement
--     from the company's campaign as an offer, exactly as an accept does, so
--     the existing signing screen and sign_creator_agreement() finish it.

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
      when not coalesce(v_full, false) then 'none'
      when v_app.status = 'accepted' and v_app.signed_at is not null then 'signed'
      when v_app.id is not null or v_listing is not null then 'to_sign'
      -- A company with no campaign written yet has nothing to sign.
      else 'none'
    end,
    'application_id', v_app.id,
    'listing_id', coalesce(v_app.listing_id, v_listing)
  );
end;
$$;

revoke all on function public.my_campaign_setup(uuid) from public, anon;
grant execute on function public.my_campaign_setup(uuid) to authenticated;

create or replace function public.start_campaign_agreement(p_company_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_app public.marketplace_applications;
  v_listing public.marketplace_listings;
  v_body text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid
      and m.removed_at is null and m.role = 'creator'
  ) then
    raise exception 'You are not a creator in this campaign';
  end if;

  select * into v_app from public.marketplace_applications a
    where a.company_id = p_company_id and a.creator_id = v_uid
      and a.status in ('accepted', 'offered', 'invited')
    order by (a.status = 'accepted' and a.signed_at is not null) desc, a.updated_at desc
    limit 1;
  if v_app.id is not null then
    return jsonb_build_object('application_id', v_app.id, 'listing_id', v_app.listing_id,
      'signed', v_app.status = 'accepted' and v_app.signed_at is not null);
  end if;

  select * into v_listing from public.marketplace_listings l
    where l.company_id = p_company_id and length(trim(coalesce(l.contract_body, ''))) >= 40
    order by (l.status = 'open') desc, l.created_at
    limit 1;
  if v_listing.id is null then
    raise exception 'This campaign has no agreement yet';
  end if;

  v_body := public.creator_contract(v_listing, v_uid);
  insert into public.marketplace_applications as a (
    listing_id, company_id, creator_id, origin, status,
    contract_title, contract_body, contract_version, contract_sha256,
    decided_at, start_date
  )
  values (
    v_listing.id, p_company_id, v_uid, 'invited', 'offered',
    v_listing.contract_title, v_body, v_listing.contract_version,
    encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
    now(), current_date
  )
  -- An old application they withdrew or that was declined becomes the offer.
  on conflict (listing_id, creator_id) do update
    set status = 'offered',
        contract_title = excluded.contract_title, contract_body = excluded.contract_body,
        contract_version = excluded.contract_version, contract_sha256 = excluded.contract_sha256,
        signed_name = null, signed_at = null,
        decided_at = now(), start_date = current_date, updated_at = now()
  returning * into v_app;

  return jsonb_build_object('application_id', v_app.id, 'listing_id', v_app.listing_id, 'signed', false);
end;
$$;

revoke all on function public.start_campaign_agreement(uuid) from public, anon;
grant execute on function public.start_campaign_agreement(uuid) to authenticated;
