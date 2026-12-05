-- 224: the days a campaign posts on. A campaign asks for its posts a day on
-- chosen weekdays (Inkbound: Monday to Friday), not every day of the week.
--
-- 1. marketplace_listings.post_days: 0 Sunday to 6 Saturday, every day by default.
-- 2. The agreement says the days when they are not all seven. A seven day
--    campaign's agreement reads exactly as before, so nobody is asked to re-sign.
-- 3. The signed terms (pay_terms) now carry posts a day and the days, so what a
--    creator owes is what that creator signed.
-- 4. save_marketplace_listing takes post_days; posts_per_week follows it.

alter table public.marketplace_listings
  add column if not exists post_days smallint[] not null default '{0,1,2,3,4,5,6}';

alter table public.marketplace_listings drop constraint if exists marketplace_listings_post_days_check;
alter table public.marketplace_listings
  add constraint marketplace_listings_post_days_check
  check (cardinality(post_days) between 1 and 7 and post_days <@ '{0,1,2,3,4,5,6}'::smallint[]);

comment on column public.marketplace_listings.post_days is
  'Weekdays the campaign asks for posts on: 0 Sunday to 6 Saturday. All seven by default.';

-- "Monday to Friday", "Monday, Wednesday and Friday"; empty for all seven days.
create or replace function public.post_days_label(p_days smallint[])
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_names constant text[] := array['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  v_days smallint[];
  v_n int;
  v_out text := '';
  i int;
begin
  select array_agg(distinct d order by d) into v_days from unnest(p_days) d where d between 0 and 6;
  v_n := coalesce(cardinality(v_days), 0);
  if v_n = 0 or v_n = 7 then
    return '';
  end if;
  if v_n = 1 then
    return v_names[v_days[1] + 1];
  end if;
  -- A run of days in a row reads as a range.
  if v_n >= 3 and v_days[v_n] - v_days[1] = v_n - 1 then
    return v_names[v_days[1] + 1] || ' to ' || v_names[v_days[v_n] + 1];
  end if;
  for i in 1 .. v_n loop
    v_out := v_out || case when i = 1 then '' when i = v_n then ' and ' else ', ' end || v_names[v_days[i] + 1];
  end loop;
  return v_out;
end;
$$;

revoke all on function public.post_days_label(smallint[]) from public, anon, authenticated;

-- Rewrites one piece of a live function in place (the same helper as 204): a
-- missing piece stops the migration instead of passing quietly.
create function pg_temp.swap(p_fn text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into strict v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = p_fn;
  if position(p_new in v_def) > 0 then
    return;
  end if;
  if position(p_old in v_def) = 0 then
    raise exception '224: % no longer holds %', p_fn, p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- 2. The agreement: "The target is 2 to 3 posts a day, Monday to Friday."
select pg_temp.swap('listing_contract',
  $o$The target is %1$s a day. The first post$o$,
  $n$The target is %1$s a day%8$s. The first post$n$);
select pg_temp.swap('listing_contract',
  $o$      else 'once it is live' end
  ) || case$o$,
  $n$      else 'once it is live' end,
    case when public.post_days_label(l.post_days) = '' then '' else ', ' || public.post_days_label(l.post_days) end
  ) || case$n$);

-- 3. The signed terms.
create or replace function public.listing_pay_terms(l public.marketplace_listings)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'video_post_cents', l.video_post_cents,
    'static_post_cents', l.static_post_cents,
    'cents_per_1k_views', l.cents_per_1k_views,
    'view_pay_cap_cents', l.view_pay_cap_cents,
    'min_views', l.min_views,
    'posts_per_day_min', l.posts_per_day_min,
    'posts_per_day_max', l.posts_per_day_max,
    'post_days', to_jsonb(l.post_days)
  );
$$;

-- 4. Saving a campaign.
select pg_temp.swap('save_marketplace_listing',
  $o$  v_day_max int;
$o$,
  $n$  v_day_max int;
  v_days smallint[];
$n$);
select pg_temp.swap('save_marketplace_listing',
  $o$  v_day_max := least(7, greatest(v_day_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, v_row.posts_per_day_max)));
$o$,
  $n$  v_day_max := least(7, greatest(v_day_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, v_row.posts_per_day_max)));
  if jsonb_typeof(p_patch -> 'post_days') = 'array' then
    select array_agg(distinct d order by d) into v_days
    from (select (v)::smallint as d from jsonb_array_elements_text(p_patch -> 'post_days') v where v ~ '^[0-6]$') x;
  end if;
  if v_days is null or cardinality(v_days) = 0 then
    v_days := v_row.post_days;
  end if;
$n$);
select pg_temp.swap('save_marketplace_listing',
  $o$    posts_per_week = least(50, v_day_min * 7),$o$,
  $n$    post_days = v_days,
    posts_per_week = least(50, v_day_min * cardinality(v_days)),$n$);
