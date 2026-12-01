-- 197: a creator's LinkedIn and X usernames.
-- The profile questions ask which socials a creator uses (Instagram, TikTok,
-- YouTube, LinkedIn, X) and then a username for each one picked. The first
-- three already have columns; these are the other two. save_creator_profile
-- is the same function as in 160 with the two new fields added.

alter table public.creator_profiles
  add column if not exists linkedin text,
  add column if not exists x text;

create or replace function public.save_creator_profile(p_patch jsonb)
returns public.creator_profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.creator_profiles;
  v_year int;
  v_gender text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  v_year := nullif(p_patch ->> 'birth_year', '')::int;
  if v_year is not null and (v_year < 1920 or v_year > extract(year from now())::int) then
    raise exception 'That age does not look right';
  end if;
  v_gender := nullif(p_patch ->> 'gender', '');
  if v_gender is not null and v_gender not in ('female', 'male', 'nonbinary', 'undisclosed') then
    raise exception 'unknown gender value';
  end if;

  insert into public.creator_profiles (user_id) values (v_uid)
  on conflict (user_id) do nothing;

  update public.creator_profiles c set
    instagram = case when p_patch ? 'instagram' then nullif(trim(leading '@' from trim(p_patch ->> 'instagram')), '') else c.instagram end,
    tiktok = case when p_patch ? 'tiktok' then nullif(trim(leading '@' from trim(p_patch ->> 'tiktok')), '') else c.tiktok end,
    youtube = case when p_patch ? 'youtube' then nullif(trim(leading '@' from trim(p_patch ->> 'youtube')), '') else c.youtube end,
    linkedin = case when p_patch ? 'linkedin' then nullif(left(trim(leading '@' from trim(p_patch ->> 'linkedin')), 60), '') else c.linkedin end,
    x = case when p_patch ? 'x' then nullif(left(trim(leading '@' from trim(p_patch ->> 'x')), 60), '') else c.x end,
    experience = case when p_patch ->> 'experience' in ('pro', 'some', 'new') then p_patch ->> 'experience' else c.experience end,
    best_campaign = case when p_patch ? 'best_campaign' then nullif(trim(p_patch ->> 'best_campaign'), '') else c.best_campaign end,
    niches = case when jsonb_typeof(p_patch -> 'niches') = 'array'
      then coalesce((select (array_agg(distinct lower(trim(v))))[1:5] from jsonb_array_elements_text(p_patch -> 'niches') v where trim(v) <> ''), '{}')
      else c.niches end,
    languages = case when jsonb_typeof(p_patch -> 'languages') = 'array'
      then coalesce((select (array_agg(distinct lower(trim(v))))[1:5] from jsonb_array_elements_text(p_patch -> 'languages') v where trim(v) <> ''), '{}')
      else c.languages end,
    portfolio = case when jsonb_typeof(p_patch -> 'portfolio') = 'array'
      then coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(p_patch -> 'portfolio') e limit 3) x), '[]'::jsonb)
      else c.portfolio end,
    bio = case when p_patch ? 'bio' then nullif(left(trim(p_patch ->> 'bio'), 600), '') else c.bio end,
    gender = case when p_patch ? 'gender' then v_gender else c.gender end,
    birth_year = case when p_patch ? 'birth_year' then v_year else c.birth_year end,
    country = case when p_patch ? 'country' then nullif(left(trim(p_patch ->> 'country'), 60), '') else c.country end,
    location = case when p_patch ? 'location' then nullif(left(trim(p_patch ->> 'location'), 80), '') else c.location end,
    tiktok_followers = case when p_patch ? 'tiktok_followers' then greatest(0, nullif(p_patch ->> 'tiktok_followers', '')::int) else c.tiktok_followers end,
    instagram_followers = case when p_patch ? 'instagram_followers' then greatest(0, nullif(p_patch ->> 'instagram_followers', '')::int) else c.instagram_followers end,
    youtube_followers = case when p_patch ? 'youtube_followers' then greatest(0, nullif(p_patch ->> 'youtube_followers', '')::int) else c.youtube_followers end,
    listed = case when jsonb_typeof(p_patch -> 'listed') = 'boolean' then (p_patch ->> 'listed')::boolean else c.listed end,
    updated_at = now()
  where c.user_id = v_uid
  returning * into v_row;
  return v_row;
end;
$$;
