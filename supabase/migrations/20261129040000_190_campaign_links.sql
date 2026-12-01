-- 190: a campaign's links and its briefs, for the campaign page a creator
-- reads before applying.
--
-- 1. A campaign carries the company's website and its TikTok and Instagram
--    accounts. The company types them on the Links tab of its campaign; the
--    website starts as the one the company already gave Noni.
-- 2. The feed returns the links and how many briefs the company has ready.
-- 3. listing_briefs: the titles of those briefs, for the Brief sheet.

-- 1. Links -------------------------------------------------------------------------

alter table public.marketplace_listings
  add column if not exists website text,
  add column if not exists tiktok text,
  add column if not exists instagram text;

-- "@lumen", "tiktok.com/@lumen?x=1" and "https://www.instagram.com/lumen/" all
-- come out as "lumen". Anything that is not a handle comes out null.
create or replace function public.social_handle(p_value text)
returns text
language sql
immutable
set search_path = public
as $$
  with a as (
    select regexp_replace(trim(coalesce(p_value, '')), '^(https?://)?(www\.|m\.|vm\.)?(tiktok\.com|instagram\.com)/', '', 'i') as v
  ),
  b as (
    select regexp_replace(regexp_replace(v, '^@+', ''), '[/?#].*$', '') as v from a
  )
  select case when v ~ '^[A-Za-z0-9._]{1,30}$' then v else null end from b;
$$;

-- A web address with no scheme ("lumennotes.com/creators"), or null.
create or replace function public.site_address(p_value text)
returns text
language sql
immutable
set search_path = public
as $$
  with a as (
    select regexp_replace(regexp_replace(left(trim(coalesce(p_value, '')), 200), '^[a-zA-Z][a-zA-Z0-9+.-]*://', ''), '/+$', '') as v
  )
  select case when v ~ '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]+)?([/?#][^\s]*)?$' then v else null end from a;
$$;

revoke execute on function public.social_handle(text) from public, anon;
revoke execute on function public.site_address(text) from public, anon;
grant execute on function public.social_handle(text) to authenticated, service_role;
grant execute on function public.site_address(text) to authenticated, service_role;

-- A campaign starts with the website the company already gave Noni.
update public.marketplace_listings l
  set website = public.site_address(c.website)
  from public.companies c
  where c.id = l.company_id and l.website is null and public.site_address(c.website) is not null;

-- Saving a campaign: the same function as migration 187, plus the three links.
create or replace function public.save_marketplace_listing(p_id uuid, p_patch jsonb)
returns public.marketplace_listings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid := public.current_company_id();
  v_company public.companies;
  v_row public.marketplace_listings;
  v_status text;
  v_before text;
  v_body text;
  v_day_min int;
  v_day_max int;
  v_app public.marketplace_applications;
begin
  if auth.uid() is null or v_company_id is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  select * into v_company from public.companies where id = v_company_id;

  if p_id is null then
    insert into public.marketplace_listings (company_id, title, created_by, brand_color, website)
    values (
      v_company_id,
      coalesce(nullif(trim(p_patch ->> 'title'), ''), v_company.name || ' creators'),
      auth.uid(),
      public.listing_color(v_company.name),
      public.site_address(v_company.website)
    )
    returning * into v_row;
  else
    select * into v_row from public.marketplace_listings
      where id = p_id and company_id = v_company_id for update;
    if v_row.id is null then
      raise exception 'listing not found';
    end if;
  end if;
  v_before := v_row.contract_body;

  v_status := coalesce(nullif(p_patch ->> 'status', ''), v_row.status);
  if v_status not in ('draft', 'open', 'paused', 'closed') then
    raise exception 'unknown status';
  end if;
  v_day_min := least(7, greatest(1, coalesce(nullif(p_patch ->> 'posts_per_day_min', '')::int, v_row.posts_per_day_min)));
  v_day_max := least(7, greatest(v_day_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, v_row.posts_per_day_max)));

  update public.marketplace_listings l set
    title = coalesce(nullif(left(trim(p_patch ->> 'title'), 80), ''), l.title),
    tagline = case when p_patch ? 'tagline' then nullif(left(trim(p_patch ->> 'tagline'), 140), '') else l.tagline end,
    about = case when p_patch ? 'about' then nullif(left(trim(p_patch ->> 'about'), 2000), '') else l.about end,
    requirements = case when p_patch ? 'requirements' then nullif(left(trim(p_patch ->> 'requirements'), 1000), '') else l.requirements end,
    niches = case when jsonb_typeof(p_patch -> 'niches') = 'array'
      then coalesce((select array_agg(distinct lower(trim(v))) from jsonb_array_elements_text(p_patch -> 'niches') v where trim(v) <> ''), '{}')
      else l.niches end,
    platforms = case when jsonb_typeof(p_patch -> 'platforms') = 'array'
      then coalesce((select array_agg(distinct lower(trim(v))) from jsonb_array_elements_text(p_patch -> 'platforms') v where trim(v) <> ''), '{}')
      else l.platforms end,
    posts_per_day_min = v_day_min,
    posts_per_day_max = v_day_max,
    posts_per_week = least(50, v_day_min * 7),
    video_post_cents = greatest(1000, coalesce(nullif(p_patch ->> 'video_post_cents', '')::int, l.video_post_cents)),
    static_post_cents = greatest(500, coalesce(nullif(p_patch ->> 'static_post_cents', '')::int, l.static_post_cents)),
    cents_per_1k_views = greatest(100, coalesce(nullif(p_patch ->> 'cents_per_1k_views', '')::int, l.cents_per_1k_views)),
    view_pay_cap_cents = greatest(0, coalesce(nullif(p_patch ->> 'view_pay_cap_cents', '')::int, l.view_pay_cap_cents)),
    min_views = greatest(0, coalesce(nullif(p_patch ->> 'min_views', '')::int, l.min_views)),
    brand_color = case when (p_patch ->> 'brand_color') ~ '^#[0-9a-fA-F]{6}$' then upper(p_patch ->> 'brand_color') else l.brand_color end,
    spots = case when p_patch ? 'spots' then nullif(p_patch ->> 'spots', '')::int else l.spots end,
    min_age = greatest(18, coalesce(nullif(p_patch ->> 'min_age', '')::int, l.min_age)),
    start_days = coalesce(nullif(p_patch ->> 'start_days', '')::int, l.start_days),
    contract_title = coalesce(nullif(left(trim(p_patch ->> 'contract_title'), 80), ''), l.contract_title),
    -- The company's own section. The standard terms are not the company's to edit:
    -- a contract_body sent by an older client is ignored.
    extra_terms = case when p_patch ? 'extra_terms' then nullif(left(trim(p_patch ->> 'extra_terms'), 4000), '') else l.extra_terms end,
    -- Links: cleaned to a bare address and bare handles; anything else is dropped.
    website = case when p_patch ? 'website' then public.site_address(p_patch ->> 'website') else l.website end,
    tiktok = case when p_patch ? 'tiktok' then public.social_handle(p_patch ->> 'tiktok') else l.tiktok end,
    instagram = case when p_patch ? 'instagram' then public.social_handle(p_patch ->> 'instagram') else l.instagram end,
    status = v_status,
    opened_at = case when v_status = 'open' and l.status <> 'open' then now() else l.opened_at end,
    updated_at = now()
  where l.id = v_row.id
  returning * into v_row;

  -- The agreement is always written from the campaign as it now stands.
  v_body := public.listing_contract(v_row, v_company.name);
  if v_body is distinct from v_row.contract_body then
    update public.marketplace_listings
      set contract_body = v_body,
          contract_version = case when p_id is null then contract_version else contract_version + 1 end
      where id = v_row.id returning * into v_row;
  end if;

  if p_id is not null and v_row.contract_body is distinct from v_before then
    -- Agreements still waiting on a signature follow the new terms.
    update public.marketplace_applications a
      set contract_title = v_row.contract_title,
          contract_body = public.creator_contract(v_row, a.creator_id),
          contract_version = v_row.contract_version,
          updated_at = now()
      where a.listing_id = v_row.id and a.status in ('offered', 'invited') and a.signed_at is null
        and a.contract_body is not null;

    -- Creators who signed the old terms get the new agreement to sign. Their
    -- signed copy stays in signed_agreements and keeps paying until they do.
    for v_app in
      select a.* from public.marketplace_applications a
      where a.listing_id = v_row.id and a.status = 'accepted' and a.signed_at is not null
        and exists (
          select 1 from public.company_members m
          where m.company_id = a.company_id and m.profile_id = a.creator_id
            and m.removed_at is null and m.role = 'creator')
      for update
    loop
      update public.marketplace_applications
        set status = 'offered',
            contract_title = v_row.contract_title,
            contract_body = public.creator_contract(v_row, v_app.creator_id),
            contract_version = v_row.contract_version,
            signed_name = null, signed_at = null,
            decided_by = auth.uid(), decided_at = now(),
            updated_at = now()
        where id = v_app.id;
      perform public.marketplace_notify(
        v_row.company_id, array[v_app.creator_id], 'marketplace_terms_changed',
        v_company.name || ' changed the terms',
        'Sign your new agreement.',
        'noni://creator/' || v_row.company_id || '/market/' || v_row.id,
        jsonb_build_object('listing_id', v_row.id, 'application_id', v_app.id)
      );
    end loop;
  end if;
  return v_row;
end;
$$;

-- 2. The feed: the same rows as migration 169, plus the links and the brief count ----

drop function if exists public.marketplace_feed();

create function public.marketplace_feed()
returns table (
  id uuid, company_id uuid, company_name text, company_website text, status text, title text, tagline text,
  about text, requirements text, niches text[], platforms text[], posts_per_week integer, spots integer,
  spots_left integer, min_age integer, start_days integer, contract_title text, contract_body text,
  contract_version integer, opened_at timestamptz, creator_count integer, is_member boolean,
  application_id uuid, application_status text, application_origin text, invite_message text,
  signed_at timestamptz, start_date date, decision_note text, niche_overlap integer, logo_path text,
  brand_color text, posts_per_day_min integer, posts_per_day_max integer, video_post_cents integer,
  static_post_cents integer, cents_per_1k_views integer, view_pay_cap_cents integer, min_views integer,
  company_tiktok text, company_instagram text, brief_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    l.id, l.company_id, c.name, coalesce(l.website, public.site_address(c.website)),
    l.status, l.title, l.tagline, l.about, l.requirements,
    l.niches, l.platforms, l.posts_per_week, l.spots,
    case when l.spots is null then null
      else greatest(0, l.spots - (select count(*)::int from public.marketplace_applications x where x.listing_id = l.id and x.status in ('accepted', 'offered'))) end,
    l.min_age, l.start_days,
    -- An offer or an invite carries the creator's own agreement, ready to sign.
    coalesce(a.contract_title, l.contract_title),
    case when a.status in ('offered', 'invited', 'accepted') and a.contract_body is not null then a.contract_body else l.contract_body end,
    coalesce(a.contract_version, l.contract_version),
    l.opened_at,
    (select count(*)::int from public.company_members m
      where m.company_id = l.company_id and m.removed_at is null and (m.role = 'creator' or m.can_create)),
    exists (select 1 from public.company_members m
      where m.company_id = l.company_id and m.profile_id = auth.uid() and m.removed_at is null),
    a.id, a.status, a.origin, a.invite_message, a.signed_at, a.start_date, a.decision_note,
    (select count(*)::int from unnest(l.niches) n where n = any (coalesce(cp.niches, '{}'))),
    c.logo_path, coalesce(l.brand_color, public.listing_color(c.name)), l.posts_per_day_min, l.posts_per_day_max,
    l.video_post_cents, l.static_post_cents, l.cents_per_1k_views, l.view_pay_cap_cents, l.min_views,
    l.tiktok, l.instagram,
    (select count(*)::int from public.briefs b
      where b.company_id = l.company_id and b.status = 'ready' and b.archived_at is null)
  from public.marketplace_listings l
  join public.companies c on c.id = l.company_id
  left join public.marketplace_applications a on a.listing_id = l.id and a.creator_id = auth.uid()
  left join public.creator_profiles cp on cp.user_id = auth.uid()
  where auth.uid() is not null
    and (l.status = 'open' or a.id is not null)
  order by (a.status in ('offered', 'invited')) desc nulls last, l.opened_at desc nulls last;
$$;

revoke execute on function public.marketplace_feed() from public, anon;
grant execute on function public.marketplace_feed() to authenticated;

-- 3. The campaign's briefs -----------------------------------------------------------
--
-- Only the title and the kind of post leave the function: enough to see what
-- the work is, not the script. The same people may ask as for the feed row: a
-- signed in user, about a campaign that is open or one they have an
-- application on.

create or replace function public.listing_briefs(p_listing_id uuid)
returns table (
  title text,
  format text
)
language sql
stable
security definer
set search_path = public
as $$
  select b.title, b.format
  from public.marketplace_listings l
  join public.briefs b on b.company_id = l.company_id
  where l.id = p_listing_id
    and auth.uid() is not null
    and (
      l.status = 'open'
      or exists (
        select 1 from public.marketplace_applications x
        where x.listing_id = l.id and x.creator_id = auth.uid()
      )
    )
    and b.status = 'ready'
    and b.archived_at is null
    and nullif(trim(b.title), '') is not null
  order by b.created_at desc nulls last
  limit 12;
$$;

revoke execute on function public.listing_briefs(uuid) from public, anon;
grant execute on function public.listing_briefs(uuid) to authenticated;
