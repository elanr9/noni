-- 181: a creator's legal details, given once.
-- Before a creator signs their first agreement or sets up payouts they give
-- their legal name, date of birth and home address, and confirm they are an
-- independent contractor. It is asked once and reused for every company.
--
-- What is kept where:
--   here (creator_legal)  legal name, date of birth, home address, the
--                         confirmation, and the state of the identity check
--   Stripe Identity       the ID document and selfie (Noni keeps the result)
--   Mercury               the bank account and the W-9 or W-8BEN, with the SSN
-- Noni never receives or stores an SSN, an ID image or a bank number.
--
-- Access: a creator reads only their own row and writes it only through
-- save_creator_legal(); the platform admin reads for 1099 filing. Companies
-- and other creators have no access at all. The identity columns are written
-- only by the creator-identity edge function (service role).

create table if not exists public.platform_flags (
  key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.platform_flags enable row level security;

drop policy if exists platform_flags_read on public.platform_flags;
create policy platform_flags_read on public.platform_flags
  for select to authenticated using (true);

revoke all on public.platform_flags from anon, authenticated;
grant select on public.platform_flags to authenticated;

-- require_identity: signing and payouts also need a passed ID check. Turned on
-- by creator-identity the first time Stripe Identity answers for this account.
insert into public.platform_flags (key, enabled) values ('require_identity', false)
on conflict (key) do nothing;

create table if not exists public.creator_legal (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  legal_first_name text not null,
  legal_last_name text not null,
  date_of_birth date not null,
  country text not null check (country ~ '^[A-Z]{2}$'),
  address_line1 text not null,
  address_line2 text,
  city text not null,
  region text,
  postal_code text,
  -- The creator confirmed the details are true and that they work as an
  -- independent contractor.
  attested_at timestamptz,
  completed_at timestamptz,
  identity_status text not null default 'none' check (identity_status in ('none', 'pending', 'verified', 'failed')),
  identity_session_id text,
  identity_verified_at timestamptz,
  -- The name on the ID matched the legal name given here. Null: not compared.
  identity_name_match boolean,
  identity_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.creator_legal enable row level security;

drop policy if exists creator_legal_read on public.creator_legal;
create policy creator_legal_read on public.creator_legal
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

revoke all on public.creator_legal from anon, authenticated;
grant select on public.creator_legal to authenticated;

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
    v_line1, v_line2, v_city, v_region, v_postal, now(), now()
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

/** True when this creator may sign and be paid: details given, and the ID check passed when it is required. */
create or replace function public.creator_legal_ready(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.creator_legal l
    where l.user_id = p_user
      and l.completed_at is not null
      and (
        l.identity_status = 'verified'
        or not coalesce((select f.enabled from public.platform_flags f where f.key = 'require_identity'), false)
      )
  );
$$;

revoke all on function public.creator_legal_ready(uuid) from public, anon, authenticated;

/** The signed-in creator's own standing, for the app. */
create or replace function public.my_legal_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'completed', exists (select 1 from public.creator_legal l where l.user_id = auth.uid() and l.completed_at is not null),
    'identity_status', coalesce((select l.identity_status from public.creator_legal l where l.user_id = auth.uid()), 'none'),
    'identity_required', coalesce((select f.enabled from public.platform_flags f where f.key = 'require_identity'), false),
    'ready', public.creator_legal_ready(auth.uid())
  );
$$;

revoke all on function public.my_legal_status() from public, anon;
grant execute on function public.my_legal_status() to authenticated;

-- No agreement is signed without the legal details on file.
create or replace function public.require_legal_before_signing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.signed_at is not null and old.signed_at is null and not public.creator_legal_ready(new.creator_id) then
    raise exception 'Add your legal details in the Noni app before you sign';
  end if;
  return new;
end;
$$;

drop trigger if exists marketplace_applications_require_legal on public.marketplace_applications;
create trigger marketplace_applications_require_legal
  before update of signed_at on public.marketplace_applications
  for each row execute function public.require_legal_before_signing();

-- The edge functions (service role) read readiness and write the ID result.
grant execute on function public.creator_legal_ready(uuid) to service_role;
grant all on public.creator_legal, public.platform_flags to service_role;
