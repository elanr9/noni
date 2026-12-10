-- 267: a profile the creator has been through counts as finished without an age (owner, 2026-12-10).
--
-- my_campaign_setup called a profile ready only with a birth year. The age is asked in the sign-up chat and
-- nowhere else: the profile editor never repeats it. A creator added to a team without the chat (Fabrizio at
-- Inkbound) filled in everything the editor asks and still read as unfinished, and build 104, which keeps the
-- app on the setup list until the profile is done, sent him back to Complete your profile. Nothing he wrote
-- was lost. Going through the profile (profiles.onboarding_answers.profile_confirmed) now counts in place of
-- the age; a TikTok or Instagram is still needed. Nothing else in the function changes.

CREATE OR REPLACE FUNCTION public.my_campaign_setup(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_full boolean;
  v_app public.marketplace_applications;
  v_listing uuid;
  v_cp public.creator_profiles;
  v_confirmed boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select m.role into v_role from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid and m.removed_at is null;
  v_full := v_role = 'creator';
  select * into v_cp from public.creator_profiles where user_id = v_uid;
  select (p.onboarding_answers ->> 'profile_confirmed') = 'true' into v_confirmed
    from public.profiles p where p.id = v_uid;
  v_confirmed := coalesce(v_confirmed, false);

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
    -- An age, or the creator has been through their own profile (migration 267): the editor never asks the
    -- age, so someone added to a team without the sign-up chat could not finish and was sent back to it.
    'profile_ready', (v_cp.birth_year is not null or v_confirmed)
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
$function$;
