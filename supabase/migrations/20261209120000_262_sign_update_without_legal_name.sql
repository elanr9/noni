-- 262: a creator with no legal name on file can sign a new agreement (owner, 2026-12-09).
--
-- sign_agreement_update still compared the typed name to creator_legal's name. Since 240 nobody is asked for legal
-- details before signing, so that name is empty and every signature was refused with "Sign with your legal name:
-- <NULL>". It now does what apply_to_listing and sign_creator_agreement do: the legal name is only enforced when
-- there is one.

CREATE OR REPLACE FUNCTION public.sign_agreement_update(p_id uuid, p_signed_name text, p_signature text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_u public.agreement_updates;
  v_app public.marketplace_applications;
  v_legal public.creator_legal;
  v_legal_name text;
  v_name text := regexp_replace(trim(coalesce(p_signed_name, '')), '\s+', ' ', 'g');
  v_signature text := nullif(trim(coalesce(p_signature, '')), '');
  v_from date;
  v_signed uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select * into v_u from public.agreement_updates where id = p_id and creator_id = v_uid for update;
  if v_u.id is null then
    raise exception 'agreement not found';
  end if;
  if v_u.status = 'signed' then
    return jsonb_build_object('status', 'signed', 'pay_from', (
      select s.pay_from from public.signed_agreements s where s.id = v_u.signed_agreement_id));
  end if;
  if v_u.status not in ('pending', 'overdue') then
    raise exception 'A newer agreement replaced this one. Go back and open it.';
  end if;
  if not exists (
    select 1 from public.company_members m
    where m.company_id = v_u.company_id and m.profile_id = v_uid and m.removed_at is null
  ) then
    raise exception 'You are no longer in this campaign';
  end if;

  select * into v_legal from public.creator_legal where user_id = v_uid;
  if not public.creator_legal_ready(v_uid) then
    raise exception 'Add your legal details in the Noni app before you sign';
  end if;
  if length(v_name) < 3 or position(' ' in v_name) = 0 then
    raise exception 'Type your full legal name to sign';
  end if;
  -- With a legal name on file, the signature is that name, as the agreement names them. Legal details are no longer
  -- asked for before signing (240), so most creators have none: they sign with the name they type, as when they applied.
  v_legal_name := nullif(trim(coalesce(v_legal.legal_first_name, '') || ' ' || coalesce(v_legal.legal_last_name, '')), '');
  if v_legal_name is not null then
    if public.signature_name_key(v_name) <> public.signature_name_key(v_legal_name) then
      raise exception 'Sign with your legal name: %', v_legal_name;
    end if;
    v_name := v_legal_name;
  end if;
  if v_signature is not null and (length(v_signature) < 12 or length(v_signature) > 24000 or v_signature !~ '^[ML0-9 .]+$') then
    raise exception 'Draw your signature again';
  end if;

  -- Never before the day it was sent for, never before today.
  v_from := greatest(v_u.starts_on, public.company_local_date(v_u.company_id));

  -- The working row takes the new text and signature; the archive trigger
  -- ends the copy it replaces and writes the new permanent one.
  update public.marketplace_applications
    set status = 'accepted',
        contract_title = v_u.contract_title, contract_body = v_u.contract_body,
        contract_version = v_u.contract_version, contract_sha256 = v_u.contract_sha256,
        signed_name = v_name, signed_at = clock_timestamp(), signature_svg = v_signature,
        terms_from = v_from, updated_at = now()
    where id = v_u.application_id and creator_id = v_uid
    returning * into v_app;
  if v_app.id is null then
    raise exception 'agreement not found';
  end if;
  -- The row's pay is read from the campaign as it stands; it has to be what was shown.
  if v_app.pay_terms is distinct from v_u.pay_terms then
    raise exception 'A newer agreement replaced this one. Go back and open it.';
  end if;

  select s.id into v_signed from public.signed_agreements s
    where s.application_id = v_app.id and s.ended_at is null
    order by s.signed_at desc limit 1;

  update public.agreement_updates
    set status = 'signed', signed_at = now(), signed_agreement_id = v_signed, updated_at = now()
    where id = v_u.id;

  perform public.marketplace_notify(
    v_u.company_id, public.marketplace_manager_ids(v_u.company_id), 'marketplace_update_signed',
    public.creator_push_name(v_uid) || ' signed the new agreement!',
    'Click here to view ' || public.creator_push_pronoun(v_uid) || ' profile',
    'noni://manager/' || v_u.company_id || '/creator/' || v_uid,
    jsonb_build_object('listing_id', v_u.listing_id, 'application_id', v_app.id, 'creator_id', v_uid, 'update_id', v_u.id)
  );
  return jsonb_build_object('status', 'signed', 'pay_from', v_from);
end;
$function$;
