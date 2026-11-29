-- 189: demo campaigns, and applying waits for legal details.
--
-- 1. A creator applies only once the profile AND the legal details are on
--    file (it used to be the profile alone; legal was asked at signing).
-- 2. Demo companies (companies.settings.demo = true) so a creator has open
--    campaigns to browse and apply to before real companies are live. Nobody
--    manages them, so they run themselves: an application is accepted on the
--    spot and warm-up proof is approved on the spot.
--
-- Take the demo companies out with:
--   delete from public.companies where settings ->> 'demo' = 'true';
-- (only while no creator has signed with one: signed agreements are kept.)
-- or close them: update public.marketplace_listings set status = 'closed'
--   where company_id in (select id from public.companies where settings ->> 'demo' = 'true');

-- 1. Demo flag -----------------------------------------------------------------

create or replace function public.is_demo_company(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select c.settings ->> 'demo' = 'true' from public.companies c where c.id = p_company_id), false);
$$;

revoke all on function public.is_demo_company(uuid) from public, anon;
grant execute on function public.is_demo_company(uuid) to authenticated;

-- 2. Apply: profile and legal details first --------------------------------------

create or replace function public.apply_to_listing(p_listing_id uuid, p_signed_name text default null, p_note text default null)
returns public.marketplace_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.marketplace_listings;
  v_profile public.profiles;
  v_cp public.creator_profiles;
  v_app public.marketplace_applications;
  v_age int;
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
    return public.sign_creator_agreement(v_app.id, p_signed_name);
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

  insert into public.marketplace_applications (listing_id, company_id, creator_id, origin, status, note)
  values (p_listing_id, v_listing.company_id, v_uid, 'applied', 'applied', nullif(left(trim(p_note), 600), ''))
  on conflict (listing_id, creator_id) do update
    set status = 'applied', origin = 'applied',
        note = coalesce(excluded.note, marketplace_applications.note),
        contract_title = null, contract_body = null, contract_version = null, contract_sha256 = null,
        signed_name = null, signed_at = null,
        decided_by = null, decided_at = null, decision_note = null, start_date = null,
        updated_at = now()
  returning * into v_app;

  perform public.marketplace_notify(
    v_listing.company_id, public.marketplace_manager_ids(v_listing.company_id), 'marketplace_application',
    coalesce(v_profile.full_name, 'A creator') || ' applied',
    'Accept or decline in Market.',
    'noni://manager/' || v_listing.company_id || '/market',
    jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id, 'creator_id', v_uid)
  );
  -- A demo campaign accepted it in the same breath: hand back the row as it stands.
  select * into v_app from public.marketplace_applications where id = v_app.id;
  return v_app;
end;
$$;

-- 3. Demo campaigns accept by themselves ----------------------------------------

create or replace function public.demo_accept_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_listing public.marketplace_listings;
  v_company public.companies;
  v_body text;
begin
  if new.status <> 'applied' or not public.is_demo_company(new.company_id) then
    return null;
  end if;
  select * into v_listing from public.marketplace_listings where id = new.listing_id;
  select * into v_company from public.companies where id = new.company_id;
  if length(trim(coalesce(v_listing.contract_body, ''))) < 40 then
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
    v_company.name || ' accepted you',
    'Sign your agreement to start.',
    'noni://creator/' || new.company_id || '/market/' || v_listing.id,
    jsonb_build_object('listing_id', v_listing.id, 'application_id', new.id)
  );
  return null;
end;
$$;

revoke all on function public.demo_accept_application() from public, anon, authenticated;

drop trigger if exists marketplace_applications_demo_accept on public.marketplace_applications;
create trigger marketplace_applications_demo_accept
  after insert or update of status on public.marketplace_applications
  for each row execute function public.demo_accept_application();

-- 4. Demo campaigns approve warm-up proof by themselves --------------------------

create or replace function public.demo_approve_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'pending' and public.is_demo_company(new.company_id) then
    new.status := 'approved';
    new.reason := null;
    new.decided_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.demo_approve_account() from public, anon, authenticated;

drop trigger if exists creator_accounts_demo_approve on public.creator_accounts;
create trigger creator_accounts_demo_approve
  before insert or update of status on public.creator_accounts
  for each row execute function public.demo_approve_account();

-- 5. The demo companies and their open campaigns ---------------------------------

do $$
declare
  r record;
  v_company uuid;
  v_listing public.marketplace_listings;
begin
  for r in
    select * from (values
      ('lumen-notes', 'Lumen Notes', '#6D4AE0',
        'Study app creators',
        'Videos about the app that turns lecture notes into flashcards.',
        'Lumen Notes turns a photo of your notes into flashcards and practice tests. 60,000 students study with it every week.',
        'Students who post study, school or day in the life content.',
        array['education', 'tech']::text[], 2, 3, 1000, 500, 100, 30000, 500, 40, 0),
      ('stride-club', 'Stride Club', '#F97316',
        'Running creators',
        'Videos about training for your first race with a plan that adapts.',
        'Stride Club builds a running plan around your week and changes it when you miss a day. Runners in 40 countries train with it.',
        'Runners at any pace who film their runs, gym days or race prep.',
        array['fitness', 'sports']::text[], 1, 2, 1500, 750, 150, 50000, 500, 25, 1),
      ('pantry-pal', 'Pantry Pal', '#16A34A',
        'Home cooking creators',
        'Videos about cooking dinner from what is already in the fridge.',
        'Pantry Pal reads what is in your kitchen and gives you three dinners you can make tonight.',
        'People who cook at home and film it. No pro kitchen needed.',
        array['food', 'home_family']::text[], 1, 2, 1200, 600, 100, 25000, 500, null, 2),
      ('driftwood', 'Driftwood', '#0D9488',
        'Travel creators',
        'Videos about weekend trips planned in one tap.',
        'Driftwood plans a full weekend trip from one sentence: where to stay, what to eat, what to skip.',
        'Creators who post travel, city guides or weekend trips.',
        array['travel', 'lifestyle']::text[], 1, 1, 2000, 1000, 200, 100000, 1000, 15, 3),
      ('pocket-budget', 'Pocket Budget', '#2563EB',
        'Money creators',
        'Videos about seeing where your paycheck goes.',
        'Pocket Budget sorts every purchase by itself and shows what is left to spend this week.',
        'Creators who talk about money, saving or life in your twenties.',
        array['finance', 'lifestyle']::text[], 2, 3, 1250, 600, 100, 20000, 500, null, 4),
      ('glow-lab', 'Glow Lab', '#E11D48',
        'Skincare creators',
        'Videos about a routine built from a selfie.',
        'Glow Lab reads your skin from one selfie and builds a morning and night routine from products you already own.',
        'Creators who post skincare, get ready with me or beauty content.',
        array['fashion_beauty', 'lifestyle']::text[], 1, 2, 2500, 1000, 200, 50000, 500, 20, 6),
      ('looplay', 'Looplay', '#9333EA',
        'Music creators',
        'Videos about making a beat on your phone in a minute.',
        'Looplay is a beat maker for your phone. Hum a melody and it builds the track around it.',
        'Musicians, singers and producers at any level.',
        array['music', 'entertainment']::text[], 1, 2, 1500, 750, 150, 75000, 500, 30, 8),
      ('kickback', 'Kickback', '#111827',
        'Gaming creators',
        'Videos about clips cut from your stream by AI.',
        'Kickback watches your stream and cuts the best moments into clips ready to post.',
        'Streamers and gamers who post clips.',
        array['gaming', 'entertainment']::text[], 2, 3, 1000, 500, 100, 30000, 500, null, 10)
    ) as t(slug, name, brand, title, tagline, about, requirements, niches,
           per_day_min, per_day_max, video_cents, static_cents, cpm_cents, cap_cents, min_views, spots, days_ago)
  loop
    select id into v_company from public.companies where slug = 'demo-' || r.slug;
    if v_company is null then
      insert into public.companies (name, slug, settings, does_ugc, onboarded_at)
      values (r.name, 'demo-' || r.slug,
        jsonb_build_object('demo', true, 'overlay_theme', jsonb_build_object('color', r.brand, 'source', 'demo')),
        true, now())
      returning id into v_company;
    end if;

    if not exists (select 1 from public.marketplace_listings where company_id = v_company) then
      insert into public.marketplace_listings (
        company_id, status, title, tagline, about, requirements, niches, platforms,
        posts_per_week, spots, posts_per_day_min, posts_per_day_max,
        video_post_cents, static_post_cents, cents_per_1k_views, view_pay_cap_cents, min_views,
        brand_color, opened_at
      )
      values (
        v_company, 'open', r.title, r.tagline, r.about, r.requirements, r.niches, array['tiktok', 'instagram'],
        r.per_day_min * 7, r.spots, r.per_day_min, r.per_day_max,
        r.video_cents, r.static_cents, r.cpm_cents, r.cap_cents, r.min_views,
        r.brand, now() - make_interval(days => r.days_ago)
      )
      returning * into v_listing;
      update public.marketplace_listings
        set contract_body = public.listing_contract(v_listing, r.name)
        where id = v_listing.id;
    end if;
  end loop;
end;
$$;
