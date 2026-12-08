-- 237: a Scout search Noni already paid for outlives its company (owner,
-- 2026-12-07). When a company is deleted to start over, its finished search
-- and the creators it found are copied aside first (scout_kept_runs,
-- scout_kept_creators, made by hand that day). When a company with the same
-- website starts its first search, the scout function plays the kept one
-- back as that search instead of paying for it again: the run walks through
-- its stages, then scout_restore_kept puts the creators on it. A kept search
-- is used once.

create table if not exists public.scout_kept_runs (like public.scout_runs);
alter table public.scout_kept_runs add column if not exists kept_website text;
alter table public.scout_kept_runs add column if not exists kept_at timestamptz default now();
create table if not exists public.scout_kept_creators (like public.scout_creators);
alter table public.scout_kept_creators add column if not exists kept_at timestamptz default now();
alter table public.scout_kept_runs enable row level security;
alter table public.scout_kept_creators enable row level security;
revoke all on public.scout_kept_runs, public.scout_kept_creators from anon, authenticated;

-- A website as typed, down to its bare host: "https://www.Inkbound.ai/" is "inkbound.ai".
create or replace function public.site_host(p_site text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(lower(regexp_replace(regexp_replace(trim(coalesce(p_site, '')), '^https?://(www\.)?', '', 'i'), '[/?#].*$', '')), '');
$$;

-- The kept search waiting for this company, if its website has one and the
-- company has never searched.
create or replace function public.scout_kept_for(p_company uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select k.id
  from public.scout_kept_runs k
  join public.companies c on c.id = p_company
  where public.site_host(k.kept_website) = public.site_host(c.website)
    and not exists (select 1 from public.scout_runs r where r.company_id = p_company)
  order by k.kept_at desc
  limit 1;
$$;
revoke all on function public.scout_kept_for(uuid) from public, anon, authenticated;

-- Finishes a played back search: the kept creators land on the run's company
-- and the run reads as the search that found them. Safe to call twice.
create or replace function public.scout_restore_kept(p_run uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.scout_runs;
  v_kept public.scout_kept_runs;
  v_n int := 0;
begin
  select * into v_run from public.scout_runs where id = p_run for update;
  if not found or v_run.status = 'done' then
    return 0;
  end if;
  select * into v_kept from public.scout_kept_runs k
  where k.id = nullif(v_run.jobs ->> 'replay', '')::uuid;
  if not found then
    return 0;
  end if;

  insert into public.scout_creators (
    id, company_id, run_id, source, platform, handle, name, avatar_url, bio, followers, median_views,
    posts_found, email, videos, score, why, tags, dm, email_subject, email_body, likely_minor, status, code,
    posts_per_week, last_post_at, engagement_rate, kind, on_camera, gender, age)
  select
    k.id, v_run.company_id, v_run.id, k.source, k.platform, k.handle, k.name, k.avatar_url, k.bio, k.followers, k.median_views,
    k.posts_found, k.email, k.videos, k.score, k.why, k.tags, k.dm, k.email_subject, k.email_body, k.likely_minor,
    k.status, k.code,
    k.posts_per_week, k.last_post_at, k.engagement_rate, k.kind, k.on_camera, k.gender, k.age
  from public.scout_kept_creators k
  where k.run_id = v_kept.id
  on conflict do nothing;
  get diagnostics v_n = row_count;

  update public.scout_runs set
    status = 'done', plan = v_kept.plan, title = coalesce(title, v_kept.title), counts = v_kept.counts,
    jobs = '{}'::jsonb, error = null, lease_until = null, finished_at = now(), updated_at = now()
  where id = v_run.id;

  delete from public.scout_kept_creators where run_id = v_kept.id;
  delete from public.scout_kept_runs where id = v_kept.id;
  return v_n;
end;
$$;
revoke all on function public.scout_restore_kept(uuid) from public, anon, authenticated;
