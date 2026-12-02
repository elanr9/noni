-- 208: someone who manages a company and also signed its creator agreement
-- sees that agreement as signed on their campaign path. Before, my_campaign_setup
-- only looked for an application when the member's role was 'creator', so a
-- manager who signed saw the step vanish. A manager who has not signed still
-- owes nothing ('none').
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
    'application_id', v_app.id,
    'listing_id', coalesce(v_app.listing_id, v_listing)
  );
end;
$$;

