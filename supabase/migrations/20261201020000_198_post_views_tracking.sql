-- Views that hold up: today is read through the day, every past day keeps one
-- number per post.
--
-- 1. A 5 minute job reads views for the live posts read longest ago (none
--    more than once in 55 minutes), so "today so far" is never more than
--    about an hour old and a day's views land on the day they were gained.
--    The 08:00 daily job stays: it pays and sends the milestone pushes.
-- 2. record_post_metrics files one reading: views never go down, a reading
--    that changes nothing is not stored, and the assignment's total is redone
--    from every platform's last reading.
-- 3. compact_post_metrics runs each night: for every day before today (New
--    York), only the last reading of each post that day is kept.

create index if not exists post_metrics_post_fetched_idx
  on public.post_metrics (post_id, fetched_at desc);

alter table public.posts add column if not exists metrics_checked_at timestamptz;

create index if not exists posts_metrics_due_idx
  on public.posts (metrics_checked_at nulls first)
  where status = 'posted' and provider_post_id is not null;

create or replace function public.record_post_metrics(
  p_post uuid,
  p_views bigint,
  p_likes bigint,
  p_comments bigint,
  p_shares bigint,
  p_saves bigint
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assignment uuid;
  v_last public.post_metrics%rowtype;
  v_views bigint;
  v_sum_views bigint;
  v_sum_likes bigint;
begin
  -- The post row is the lock: two readings of one post never interleave.
  select assignment_id into v_assignment from public.posts where id = p_post for update;
  if not found then
    return null;
  end if;

  select * into v_last
  from public.post_metrics
  where post_id = p_post
  order by fetched_at desc, views desc nulls last
  limit 1;

  -- A platform that under-reports on one read never takes views away.
  v_views := greatest(coalesce(p_views, 0), coalesce(v_last.views, 0));

  if v_last.id is null
    or v_views is distinct from v_last.views
    or coalesce(p_likes, 0) is distinct from coalesce(v_last.likes, 0)
    or coalesce(p_comments, 0) is distinct from coalesce(v_last.comments, 0)
    or coalesce(p_shares, 0) is distinct from coalesce(v_last.shares, 0)
    or p_saves is distinct from v_last.saves
  then
    insert into public.post_metrics (post_id, views, likes, comments, shares, saves, fetched_at)
    values (p_post, v_views, coalesce(p_likes, 0), coalesce(p_comments, 0), coalesce(p_shares, 0), p_saves, clock_timestamp());
  end if;

  update public.posts set metrics_checked_at = clock_timestamp() where id = p_post;

  if v_assignment is not null then
    select coalesce(sum(m.views), 0), coalesce(sum(m.likes), 0)
    into v_sum_views, v_sum_likes
    from public.posts p
    cross join lateral (
      select views, likes
      from public.post_metrics
      where post_id = p.id
      order by fetched_at desc, views desc nulls last
      limit 1
    ) m
    where p.assignment_id = v_assignment and p.status <> 'failed';

    update public.assignments
    set metrics = coalesce(metrics, '{}'::jsonb)
      || jsonb_build_object('views', v_sum_views, 'likes', v_sum_likes)
    where id = v_assignment
      and (
        metrics is null
        or (metrics ->> 'views') is distinct from v_sum_views::text
        or (metrics ->> 'likes') is distinct from v_sum_likes::text
      );
  end if;

  return v_views;
end;
$$;

revoke all on function public.record_post_metrics(uuid, bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.record_post_metrics(uuid, bigint, bigint, bigint, bigint, bigint) to service_role;

-- Live posts due a reading: not read in the last 55 minutes, posts from the
-- last 30 days first, then whichever was read longest ago.
create or replace function public.posts_due_for_metrics(p_limit integer)
returns table (id uuid, platform text, provider_post_id text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.platform::text, p.provider_post_id::text
  from public.posts p
  where p.status = 'posted'
    and p.provider_post_id is not null
    and (p.metrics_checked_at is null or p.metrics_checked_at < now() - interval '55 minutes')
  order by
    (coalesce(p.posted_at, now()) < now() - interval '30 days'),
    p.metrics_checked_at asc nulls first,
    p.id
  limit greatest(p_limit, 0);
$$;

revoke all on function public.posts_due_for_metrics(integer) from public, anon, authenticated;
grant execute on function public.posts_due_for_metrics(integer) to service_role;

-- One number per post per past day: the last reading of that New York day.
-- Today's readings are left alone. Looks back a week, so a missed night is
-- picked up by the next.
create or replace function public.compact_post_metrics()
returns integer
language sql
security definer
set search_path = public
as $$
  with bounds as (
    select date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' as today
  ),
  ranked as (
    select m.id,
      row_number() over (
        partition by m.post_id, (m.fetched_at at time zone 'America/New_York')::date
        order by m.fetched_at desc, m.views desc nulls last, m.id
      ) as rn
    from public.post_metrics m, bounds b
    where m.fetched_at < b.today
      and m.fetched_at >= b.today - interval '7 days'
  ),
  gone as (
    delete from public.post_metrics m
    using ranked r
    where m.id = r.id and r.rn > 1
    returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.compact_post_metrics() from public, anon, authenticated;
grant execute on function public.compact_post_metrics() to service_role;

-- Auth: x-cron-secret from Vault, as the daily job.
select cron.schedule(
  'noni-poll-metrics-tick',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/poll-metrics',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{"source":"cron","scope":"tick"}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);

-- 06:20 UTC is past midnight in New York all year.
select cron.schedule(
  'noni-compact-post-metrics',
  '20 6 * * *',
  $$ select public.compact_post_metrics(); $$
);
