-- Part of seed.sql (run after it). The hourly sign-up sync rebuilds
-- conversion_daily.new_accounts from signup_daily, and reads signup_daily from
-- Inkbound's own Supabase project. While mock data is on, that pull is paused
-- (sync_paused; the connection itself is never touched, or the website shows
-- the company as disconnected) and the mock sign-ups go into signup_daily,
-- where the rebuild keeps them. clear.sql puts both back.
begin;

do $$
declare
  c_id constant uuid := 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8';
begin
  perform setseed(0.77);
  if exists (select 1 from information_schema.tables where table_schema = 'mock_seed' and table_name = 'signup_backup') then
    raise exception 'Mock sign-ups are already in.';
  end if;

  create table mock_seed.signup_backup as select * from signup_daily where company_id = c_id;
  update company_signup_sources set sync_paused = true where company_id = c_id;

  insert into signup_daily (company_id, day, code, count)
  select c_id, day, '', round(views / 1000.0 * 1.7 * (0.6 + random() * 0.8))::int
  from (
    select (m.fetched_at at time zone 'America/New_York')::date as day,
      sum(m.views - coalesce(lag_views, 0)) as views
    from (
      select m.*, lag(m.views) over (partition by m.post_id order by m.fetched_at) as lag_views
      from post_metrics m
      join posts p on p.id = m.post_id
      join assignments a on a.id = p.assignment_id
      where a.creator_id in (select id from auth.users where email like '%@mock.usenoni.app')
    ) m
    group by 1
  ) d
  where views > 0 and day <= current_date
  on conflict (company_id, day, code) do update set count = signup_daily.count + excluded.count;

  perform refresh_signups(c_id, '2000-01-01');
end $$;

commit;
