-- A creator the company brought onto its team can sign without an age on the profile. Fabrizio Cubeddu at
-- Inkbound AI could not sign (2026-12-10): sign_creator_agreement raised "Add your age to your profile before you
-- sign", and the age is only asked in the sign-up chat he never went through (the profile editor does not ask it).
-- An invited creator with no age signs; one with an age is still checked against the campaign's minimum, and an
-- applicant still needs an age.

CREATE OR REPLACE FUNCTION public.sign_creator_agreement(p_application_id uuid, p_signed_name text, p_signature text DEFAULT NULL::text)
 RETURNS marketplace_applications
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- The age is only asked in the sign-up chat. A creator the company put on its team never went through it and
  -- has nowhere to give it, so the company's invite stands in; an applicant still needs theirs.
  if v_cp.birth_year is null and coalesce(v_app.origin, '') <> 'invited' then
    raise exception 'Add your age to your profile before you sign';
  end if;
  if v_cp.birth_year is not null and extract(year from now())::int - v_cp.birth_year < greatest(18, v_listing.min_age) then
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
$function$;
