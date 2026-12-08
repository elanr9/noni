-- 242: the creator signs when they apply (owner, 2026-12-08).
--
-- Apply opens the agreement to sign. The signature rides with the application
-- and waits on the company: accepting is the company's signature, and the
-- creator is in at once, with nothing to go back and sign. Declined or
-- withdrawn, the signature was never an agreement.
--
-- The signature made at apply is held in its own columns (apply_*). The real
-- ones (signed_name, signed_at, signature_svg) are only set when the company
-- accepts, so the permanent copy in signed_agreements, the pay that reads it
-- and the signed copy email all still start at the yes, never at the apply.
--
-- Kept as they were:
--   * an invite, and the Sign the agreement step, sign with sign_creator_agreement;
--   * an application with no signature (an older build) is accepted to
--     'offered' and signed after, as before;
--   * terms changed between the apply and the yes: the signature is for the old
--     terms, so the yes writes the new agreement and the creator signs that one.

alter table public.marketplace_applications
  add column if not exists apply_signed_name text,
  add column if not exists apply_signature_svg text,
  add column if not exists apply_signed_at timestamptz,
  add column if not exists apply_signed_ip text,
  add column if not exists apply_signed_user_agent text;

comment on column public.marketplace_applications.apply_signed_at is
  'When the creator signed at apply. It becomes signed_at the moment the company accepts (migration 242).';

-- The signature carries the phone it was drawn on. When the company accepts an
-- application signed at apply, that is the creator's phone at apply, not the
-- manager's request that accepted it.
create or replace function public.stamp_signature()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $$
declare
  v_headers json;
begin
  if new.signed_at is null then
    new.signed_ip := null;
    new.signed_user_agent := null;
    new.signature_svg := null;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.signed_at is not distinct from old.signed_at then
    return new;
  end if;
  if new.apply_signed_at is not null and new.signed_at = new.apply_signed_at then
    new.signed_ip := new.apply_signed_ip;
    new.signed_user_agent := new.apply_signed_user_agent;
    return new;
  end if;
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  new.signed_ip := left(nullif(trim(split_part(
    coalesce(nullif(v_headers ->> 'x-signer-ip', ''), v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''), 64);
  new.signed_user_agent := left(nullif(trim(
    coalesce(nullif(v_headers ->> 'x-signer-agent', ''), v_headers ->> 'user-agent', '')), ''), 400);
  return new;
end;
$$;

-- An application signed at apply, for the terms the campaign still has, is
-- taken on: the creator joins and the held signature becomes the agreement's.
-- Hands back null when there is nothing signed to take on (the caller offers
-- the agreement to sign instead).
create or replace function public.accept_signed_application(p_id uuid, p_decided_by uuid, p_note text default null, p_start_date date default null)
 returns public.marketplace_applications
 language plpgsql
 security definer
 set search_path to 'public'
as $$
declare
  v_app public.marketplace_applications;
  v_listing public.marketplace_listings;
  v_start date;
begin
  select * into v_app from public.marketplace_applications where id = p_id for update;
  if v_app.id is null or v_app.status <> 'applied' then
    return null;
  end if;
  select * into v_listing from public.marketplace_listings where id = v_app.listing_id;
  if v_app.apply_signed_at is null or v_app.apply_signed_name is null
     or v_app.contract_body is null or length(trim(v_app.contract_body)) < 40
     or v_app.contract_version is distinct from v_listing.contract_version
     or v_app.pay_terms is distinct from public.listing_pay_terms(v_listing) then
    return null;
  end if;

  v_start := greatest(coalesce(p_start_date, current_date + v_listing.start_days), current_date);
  perform public.marketplace_join(v_app.company_id, v_app.creator_id);
  update public.marketplace_applications
    set status = 'accepted',
        signed_name = v_app.apply_signed_name, signed_at = v_app.apply_signed_at,
        signature_svg = v_app.apply_signature_svg,
        decided_by = p_decided_by, decided_at = now(),
        decision_note = nullif(trim(p_note), ''),
        start_date = v_start, terms_from = null, updated_at = now()
    where id = v_app.id returning * into v_app;
  return v_app;
end;
$$;

revoke all on function public.accept_signed_application(uuid, uuid, text, date) from public, anon, authenticated;

-- Apply takes the signature. The old three argument form goes: the new one
-- answers the same call (the signature defaults to none).
drop function if exists public.apply_to_listing(uuid, text, text);

create or replace function public.apply_to_listing(p_listing_id uuid, p_signed_name text default null, p_note text default null, p_signature text default null)
 returns public.marketplace_applications
 language plpgsql
 security definer
 set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.marketplace_listings;
  v_profile public.profiles;
  v_cp public.creator_profiles;
  v_app public.marketplace_applications;
  v_age int;
  v_name text := nullif(regexp_replace(trim(coalesce(p_signed_name, '')), '\s+', ' ', 'g'), '');
  v_signature text := nullif(trim(coalesce(p_signature, '')), '');
  v_legal_name text;
  v_body text;
  v_headers json;
  v_ip text;
  v_agent text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if v_profile.id is null then
    raise exception 'Your account is still in review';
  end if;
  select * into v_listing from public.marketplace_listings where id = p_listing_id;
  if v_listing.id is null then
    raise exception 'campaign not found';
  end if;
  select * into v_app from public.marketplace_applications
    where listing_id = p_listing_id and creator_id = v_uid for update;

  if v_app.id is not null and v_app.status in ('invited', 'offered') then
    return public.sign_creator_agreement(v_app.id, p_signed_name, p_signature);
  end if;
  if v_listing.status <> 'open' then
    raise exception 'This campaign is not taking applications right now';
  end if;
  if v_app.id is not null and v_app.status in ('applied', 'accepted') then
    return v_app;
  end if;
  if exists (
    select 1 from public.company_members m
    where m.company_id = v_listing.company_id and m.profile_id = v_uid
      and m.removed_at is null and (m.role = 'creator' or m.can_create)
  ) then
    raise exception 'You already create for this company';
  end if;

  select * into v_cp from public.creator_profiles where user_id = v_uid;
  if v_cp.birth_year is null then
    raise exception 'Add your age to your profile before you apply';
  end if;
  v_age := extract(year from now())::int - v_cp.birth_year;
  if v_age < greatest(18, v_listing.min_age) then
    raise exception 'This campaign is for creators % and older', greatest(18, v_listing.min_age);
  end if;
  if coalesce(v_cp.tiktok, v_cp.instagram) is null then
    raise exception 'Add your TikTok or Instagram to your profile before you apply';
  end if;
  if not public.creator_legal_ready(v_uid) then
    raise exception 'Add your legal details in the Noni app before you apply';
  end if;

  -- Signed with the application: the agreement is written now, for this creator.
  if v_name is not null and length(trim(coalesce(v_listing.contract_body, ''))) >= 40 then
    if length(v_name) < 3 or position(' ' in v_name) = 0 then
      raise exception 'Type your full legal name to sign';
    end if;
    -- With a legal name on file, the signature is that name, as the agreement names them.
    select nullif(trim(g.legal_first_name || ' ' || g.legal_last_name), '') into v_legal_name
      from public.creator_legal g where g.user_id = v_uid;
    if v_legal_name is not null then
      if public.signature_name_key(v_name) <> public.signature_name_key(v_legal_name) then
        raise exception 'Sign with your legal name: %', v_legal_name;
      end if;
      v_name := v_legal_name;
    end if;
    if v_signature is null then
      raise exception 'Draw your signature to apply';
    end if;
    -- The drawn signature: SVG path data in a 320 by 120 box, nothing else.
    if length(v_signature) < 12 or length(v_signature) > 24000 or v_signature !~ '^[ML0-9 .]+$' then
      raise exception 'Draw your signature again';
    end if;
    -- Nothing starts until the company says yes.
    v_body := replace(
      public.creator_contract(v_listing, v_uid),
      'It starts the day the Creator signs.',
      'The Creator signed it with their application. It starts the day the Company accepts.');
    begin
      v_headers := nullif(current_setting('request.headers', true), '')::json;
    exception when others then
      v_headers := null;
    end;
    v_ip := left(nullif(trim(split_part(
      coalesce(nullif(v_headers ->> 'x-signer-ip', ''), v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''), 64);
    v_agent := left(nullif(trim(
      coalesce(nullif(v_headers ->> 'x-signer-agent', ''), v_headers ->> 'user-agent', '')), ''), 400);
  else
    v_name := null;
    v_signature := null;
  end if;

  insert into public.marketplace_applications (
    listing_id, company_id, creator_id, origin, status, note,
    contract_title, contract_body, contract_version,
    apply_signed_name, apply_signature_svg, apply_signed_at, apply_signed_ip, apply_signed_user_agent
  )
  values (
    p_listing_id, v_listing.company_id, v_uid, 'applied', 'applied', nullif(left(trim(p_note), 600), ''),
    case when v_body is null then null else v_listing.contract_title end, v_body,
    case when v_body is null then null else v_listing.contract_version end,
    v_name, v_signature, case when v_name is null then null else now() end, v_ip, v_agent
  )
  on conflict (listing_id, creator_id) do update
    set status = 'applied', origin = 'applied',
        note = coalesce(excluded.note, marketplace_applications.note),
        contract_title = excluded.contract_title, contract_body = excluded.contract_body,
        contract_version = excluded.contract_version,
        contract_sha256 = case when excluded.contract_body is null then null
          else encode(sha256(convert_to(excluded.contract_body, 'UTF8')), 'hex') end,
        signed_name = null, signed_at = null,
        apply_signed_name = excluded.apply_signed_name, apply_signature_svg = excluded.apply_signature_svg,
        apply_signed_at = excluded.apply_signed_at, apply_signed_ip = excluded.apply_signed_ip,
        apply_signed_user_agent = excluded.apply_signed_user_agent,
        decided_by = null, decided_at = null, decision_note = null, start_date = null,
        updated_at = now()
  returning * into v_app;

  perform public.marketplace_notify(
    v_listing.company_id, public.marketplace_manager_ids(v_listing.company_id), 'marketplace_application',
    public.creator_push_name(v_uid) || ' applied to your campaign!',
    'Click here to view ' || public.creator_push_pronoun(v_uid) || ' application',
    'noni://manager/' || v_listing.company_id || '/market/' || v_uid,
    jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id, 'creator_id', v_uid)
  );
  -- A demo campaign accepted it in the same breath: hand back the row as it stands.
  select * into v_app from public.marketplace_applications where id = v_app.id;
  return v_app;
end;
$$;

revoke all on function public.apply_to_listing(uuid, text, text, text) from public, anon;
grant execute on function public.apply_to_listing(uuid, text, text, text) to authenticated;

-- The company's yes. Signed at apply: the creator is in. Not signed: the
-- agreement is offered for them to sign, as before.
create or replace function public.decide_marketplace_application(p_id uuid, p_accept boolean, p_note text default null, p_start_date date default null)
 returns public.marketplace_applications
 language plpgsql
 security definer
 set search_path to 'public'
as $$
declare
  v_app public.marketplace_applications;
  v_listing public.marketplace_listings;
  v_company public.companies;
  v_body text;
  v_in public.marketplace_applications;
begin
  if auth.uid() is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  select * into v_app from public.marketplace_applications
    where id = p_id and company_id = public.current_company_id() for update;
  if v_app.id is null then
    raise exception 'application not found';
  end if;
  if v_app.status = 'accepted' or (v_app.status = 'offered' and p_accept) then
    return v_app;
  end if;
  if v_app.status not in ('applied', 'offered') then
    raise exception 'This application is not waiting on you';
  end if;
  select * into v_listing from public.marketplace_listings where id = v_app.listing_id;
  select * into v_company from public.companies where id = v_app.company_id;

  if p_accept then
    if length(trim(v_listing.contract_body)) < 40 then
      raise exception 'Add the agreement creators sign before accepting';
    end if;
    if v_listing.spots is not null and (
      select count(*) from public.marketplace_applications a
      where a.listing_id = v_listing.id and a.status in ('accepted', 'offered')
    ) >= v_listing.spots then
      raise exception 'Every spot on this campaign is taken. Raise the number of spots to accept more.';
    end if;

    v_in := public.accept_signed_application(p_id, auth.uid(), p_note, p_start_date);
    if v_in.id is not null then
      perform public.marketplace_notify(
        v_in.company_id, array[v_in.creator_id], 'marketplace_accepted',
        v_company.name || ' accepted you!',
        'Time to start earning!',
        'noni://creator/' || v_in.company_id || '/market/' || v_listing.id,
        jsonb_build_object('listing_id', v_listing.id, 'application_id', v_in.id)
      );
      return v_in;
    end if;

    v_body := public.creator_contract(v_listing, v_app.creator_id);
    update public.marketplace_applications
      set status = 'offered', decided_by = auth.uid(), decided_at = now(),
          decision_note = nullif(trim(p_note), ''),
          -- A start date the manager picked is kept; otherwise it is set at signing.
          start_date = p_start_date,
          contract_title = v_listing.contract_title, contract_body = v_body,
          contract_version = v_listing.contract_version,
          contract_sha256 = encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
          signed_name = null, signed_at = null,
          updated_at = now()
      where id = p_id returning * into v_app;
    perform public.marketplace_notify(
      v_app.company_id, array[v_app.creator_id], 'marketplace_accepted',
      v_company.name || ' accepted you!',
      'Sign your agreement, time to start earning!',
      'noni://creator/' || v_app.company_id || '/market/' || v_listing.id,
      jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id)
    );
  else
    update public.marketplace_applications
      set status = 'declined', decided_by = auth.uid(), decided_at = now(),
          decision_note = nullif(trim(p_note), ''), updated_at = now()
      where id = p_id returning * into v_app;
    perform public.marketplace_notify(
      v_app.company_id, array[v_app.creator_id], 'marketplace_declined',
      v_company.name || ' passed this time',
      'Plenty more campaigns are open in the marketplace.',
      'noni://creator/' || v_app.company_id || '/market',
      jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id)
    );
  end if;
  return v_app;
end;
$$;

-- A demo campaign says yes on the spot, the same two ways.
create or replace function public.demo_accept_application()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $$
declare
  v_listing public.marketplace_listings;
  v_company public.companies;
  v_body text;
  v_in public.marketplace_applications;
begin
  if new.status <> 'applied' or not public.is_demo_company(new.company_id) then
    return null;
  end if;
  select * into v_listing from public.marketplace_listings where id = new.listing_id;
  select * into v_company from public.companies where id = new.company_id;
  if length(trim(coalesce(v_listing.contract_body, ''))) < 40 then
    return null;
  end if;

  v_in := public.accept_signed_application(new.id, null);
  if v_in.id is not null then
    perform public.marketplace_notify(
      new.company_id, array[new.creator_id], 'marketplace_accepted',
      v_company.name || ' accepted you!',
      'Time to start earning!',
      'noni://creator/' || new.company_id || '/market/' || v_listing.id,
      jsonb_build_object('listing_id', v_listing.id, 'application_id', new.id)
    );
    return null;
  end if;

  v_body := public.creator_contract(v_listing, new.creator_id);
  update public.marketplace_applications
    set status = 'offered', decided_at = now(),
        contract_title = v_listing.contract_title, contract_body = v_body,
        contract_version = v_listing.contract_version,
        contract_sha256 = encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
        signed_name = null, signed_at = null,
        updated_at = now()
    where id = new.id;
  perform public.marketplace_notify(
    new.company_id, array[new.creator_id], 'marketplace_accepted',
    v_company.name || ' accepted you!',
    'Sign your agreement, time to start earning!',
    'noni://creator/' || new.company_id || '/market/' || v_listing.id,
    jsonb_build_object('listing_id', v_listing.id, 'application_id', new.id)
  );
  return null;
end;
$$;

-- Signing after an invite or a yes. Since migration 240 nobody gives legal
-- details before signing, so there is often no legal name on file: the name
-- they signed with is the one kept (it was being lost, and with it the
-- permanent copy).
create or replace function public.sign_creator_agreement(p_application_id uuid, p_signed_name text, p_signature text default null::text)
 returns public.marketplace_applications
 language plpgsql
 security definer
 set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_app public.marketplace_applications;
  v_listing public.marketplace_listings;
  v_cp public.creator_profiles;
  v_legal_name text;
  v_name text := regexp_replace(trim(coalesce(p_signed_name, '')), '\s+', ' ', 'g');
  v_start date;
  v_invited boolean;
  v_signature text := nullif(trim(coalesce(p_signature, '')), '');
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select * into v_app from public.marketplace_applications
    where id = p_application_id and creator_id = v_uid for update;
  if v_app.id is null then
    raise exception 'agreement not found';
  end if;
  if v_app.status = 'accepted' and v_app.signed_at is not null then
    return v_app;
  end if;
  if v_app.status not in ('offered', 'invited') then
    raise exception 'There is nothing to sign yet';
  end if;
  v_invited := v_app.status = 'invited';
  select * into v_listing from public.marketplace_listings where id = v_app.listing_id;
  select * into v_cp from public.creator_profiles where user_id = v_uid;

  if not public.creator_legal_ready(v_uid) then
    raise exception 'Add your legal details in the Noni app before you sign';
  end if;
  if v_cp.birth_year is null then
    raise exception 'Add your age to your profile before you sign';
  end if;
  if extract(year from now())::int - v_cp.birth_year < greatest(18, v_listing.min_age) then
    raise exception 'This campaign is for creators % and older', greatest(18, v_listing.min_age);
  end if;
  if length(v_name) < 3 or position(' ' in v_name) = 0 then
    raise exception 'Type your full legal name to sign';
  end if;
  -- With a legal name on file, the signature is that name, as the agreement names them.
  select nullif(trim(g.legal_first_name || ' ' || g.legal_last_name), '') into v_legal_name
    from public.creator_legal g where g.user_id = v_uid;
  if v_legal_name is not null then
    if public.signature_name_key(v_name) <> public.signature_name_key(v_legal_name) then
      raise exception 'Sign with your legal name: %', v_legal_name;
    end if;
    v_name := v_legal_name;
  end if;
  -- The drawn signature: SVG path data in a 320 by 120 box, nothing else.
  if v_signature is not null and (length(v_signature) < 12 or length(v_signature) > 24000 or v_signature !~ '^[ML0-9 .]+$') then
    raise exception 'Draw your signature again';
  end if;
  if v_app.contract_body is null or length(trim(v_app.contract_body)) < 40 then
    v_app.contract_body := public.creator_contract(v_listing, v_uid);
    v_app.contract_title := v_listing.contract_title;
    v_app.contract_version := v_listing.contract_version;
  end if;

  v_start := greatest(coalesce(v_app.start_date, current_date + v_listing.start_days), current_date);
  perform public.marketplace_join(v_app.company_id, v_uid);
  update public.marketplace_applications
    set status = 'accepted',
        contract_title = v_app.contract_title, contract_body = v_app.contract_body,
        contract_version = v_app.contract_version,
        contract_sha256 = encode(sha256(convert_to(v_app.contract_body, 'UTF8')), 'hex'),
        signed_name = v_name, signed_at = now(), signature_svg = v_signature,
        -- A signature held from an older apply is not this one.
        apply_signed_name = null, apply_signature_svg = null, apply_signed_at = null,
        apply_signed_ip = null, apply_signed_user_agent = null,
        decided_by = coalesce(decided_by, invited_by), decided_at = coalesce(decided_at, now()),
        start_date = v_start, terms_from = null, updated_at = now()
    where id = v_app.id returning * into v_app;

  perform public.marketplace_notify(
    v_app.company_id, public.marketplace_manager_ids(v_app.company_id),
    case when v_invited then 'marketplace_invite_accepted' else 'marketplace_signed' end,
    public.creator_push_name(v_uid) || ' signed ' || public.creator_push_pronoun(v_uid) || ' agreement!',
    'Starting ' || to_char(v_start, 'FMMonth FMDD') || '. Click here to view ' || public.creator_push_pronoun(v_uid) || ' profile',
    'noni://manager/' || v_app.company_id || '/creator/' || v_uid,
    jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id, 'creator_id', v_uid)
  );
  return v_app;
end;
$$;
