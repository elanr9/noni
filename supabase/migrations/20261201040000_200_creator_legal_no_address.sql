-- 200: the home address is no longer part of a creator's legal details.
-- Noni asks the legal name and date of birth, then Stripe checks the ID. The
-- tax form (W-9), which carries the address a 1099 needs, is taken by Mercury
-- at bank setup. Nothing in Noni read the address, so the columns stay for
-- the creators who already gave one and become optional for everyone else.
-- save_creator_legal is the function from 181 with the address made optional.

alter table public.creator_legal
  alter column address_line1 drop not null,
  alter column city drop not null;

create or replace function public.save_creator_legal(
  p_first_name text,
  p_last_name text,
  p_date_of_birth date,
  p_country text,
  p_address_line1 text,
  p_address_line2 text,
  p_city text,
  p_region text,
  p_postal_code text,
  p_attest boolean
)
returns public.creator_legal
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_first text := regexp_replace(trim(coalesce(p_first_name, '')), '\s+', ' ', 'g');
  v_last text := regexp_replace(trim(coalesce(p_last_name, '')), '\s+', ' ', 'g');
  v_country text := upper(trim(coalesce(p_country, '')));
  v_line1 text := trim(coalesce(p_address_line1, ''));
  v_line2 text := nullif(trim(coalesce(p_address_line2, '')), '');
  v_city text := trim(coalesce(p_city, ''));
  v_region text := nullif(upper(trim(coalesce(p_region, ''))), '');
  v_postal text := nullif(upper(trim(coalesce(p_postal_code, ''))), '');
  v_old public.creator_legal;
  v_row public.creator_legal;
  v_renamed boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if length(v_first) < 1 or length(v_last) < 1 or length(v_first) > 80 or length(v_last) > 80 then
    raise exception 'Enter your legal first and last name';
  end if;
  if p_date_of_birth is null or p_date_of_birth > current_date - interval '18 years' then
    raise exception 'You must be 18 or older';
  end if;
  if p_date_of_birth < date '1900-01-01' then
    raise exception 'Check your date of birth';
  end if;
  if v_country !~ '^[A-Z]{2}$' then
    raise exception 'Pick your country';
  end if;
  -- The home address is no longer asked (200). One that is sent is still checked.
  if v_line1 <> '' or v_city <> '' or v_line2 is not null or v_region is not null or v_postal is not null then
    if length(v_line1) < 3 or length(v_line1) > 200 or length(v_city) < 1 or length(v_city) > 100
       or length(coalesce(v_line2, '')) > 200 or length(coalesce(v_region, '')) > 100 or length(coalesce(v_postal, '')) > 20 then
      raise exception 'Enter your home address';
    end if;
    if v_country = 'US' then
      if v_region is null or v_region !~ '^[A-Z]{2}$' then
        raise exception 'Pick your state';
      end if;
      if v_postal is null or v_postal !~ '^\d{5}(-\d{4})?$' then
        raise exception 'Check your ZIP code';
      end if;
    end if;
  end if;
  if p_attest is not true then
    raise exception 'Confirm your details to continue';
  end if;

  select * into v_old from public.creator_legal where user_id = v_uid;
  v_renamed := v_old.user_id is not null
    and (lower(v_old.legal_first_name) <> lower(v_first) or lower(v_old.legal_last_name) <> lower(v_last)
         or v_old.date_of_birth <> p_date_of_birth);

  insert into public.creator_legal as l (
    user_id, legal_first_name, legal_last_name, date_of_birth, country,
    address_line1, address_line2, city, region, postal_code, attested_at, completed_at
  ) values (
    v_uid, v_first, v_last, p_date_of_birth, v_country,
    nullif(v_line1, ''), v_line2, nullif(v_city, ''), v_region, v_postal, now(), now()
  )
  on conflict (user_id) do update set
    legal_first_name = excluded.legal_first_name,
    legal_last_name = excluded.legal_last_name,
    date_of_birth = excluded.date_of_birth,
    country = excluded.country,
    address_line1 = excluded.address_line1,
    address_line2 = excluded.address_line2,
    city = excluded.city,
    region = excluded.region,
    postal_code = excluded.postal_code,
    attested_at = now(),
    completed_at = coalesce(l.completed_at, now()),
    -- A new name or birth date is a new person as far as the ID check goes.
    identity_status = case when v_renamed then 'none' else l.identity_status end,
    identity_session_id = case when v_renamed then null else l.identity_session_id end,
    identity_verified_at = case when v_renamed then null else l.identity_verified_at end,
    identity_name_match = case when v_renamed then null else l.identity_name_match end,
    identity_error = case when v_renamed then null else l.identity_error end,
    updated_at = now()
  returning * into v_row;

  -- The marketplace age rule reads the birth year from the creator profile.
  update public.creator_profiles
    set birth_year = extract(year from p_date_of_birth)::int
    where user_id = v_uid;

  return v_row;
end;
$$;

revoke all on function public.save_creator_legal(text, text, date, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.save_creator_legal(text, text, date, text, text, text, text, text, text, boolean) to authenticated;
