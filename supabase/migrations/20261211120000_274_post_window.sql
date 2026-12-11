-- 274: a post belongs to the day it goes out (owner 2026-12-11).
--
-- Posts go out between 10am and 9pm New York time. Until now a post sent or
-- approved after 9pm quietly went out the next day while still counting as a
-- post for the day it was sent, so a creator could not tell which day it was
-- for and could stack four posts on one day.
--
-- * A post whose time lands on a later day is stamped with that day
--   (post_day, scheduled_date): it is that day's post everywhere. This happens
--   when it is sent after 9pm, when it is approved after 9pm, and at 9pm for
--   every post still waiting for approval (roll_waiting_posts, every 15
--   minutes outside the window).
-- * A post that rolls forward lands on the next day the campaign posts on, so
--   a Friday night post goes out on Monday for a Monday to Friday campaign.
-- * No two posts of a company go out at the same time. A day is tried with 20
--   minutes between any two posts (90 for the same creator), then with 5 (45),
--   and when it is full the post takes the next posting day. It never settles
--   for a taken time.

create or replace function public.next_post_day(p_company uuid, p_from date)
 returns date
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_days smallint[];
  v_day  date := p_from;
begin
  select l.post_days into v_days
    from public.marketplace_listings l
   where l.company_id = p_company
   order by (l.status = 'open') desc, l.updated_at desc
   limit 1;
  if v_days is null or cardinality(v_days) = 0 then
    return v_day;
  end if;
  for i in 1..7 loop
    exit when extract(dow from v_day)::smallint = any (v_days);
    v_day := v_day + 1;
  end loop;
  return v_day;
end;
$function$;

revoke all on function public.next_post_day(uuid, date) from public, anon, authenticated;

create or replace function public.pick_assignment_publish_slot(p_assignment_id uuid, p_company uuid, p_creator uuid, p_scheduled date)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_now       timestamp := now() at time zone 'America/New_York';
  v_day       date := greatest(v_now::date, p_scheduled);
  v_open      timestamp;
  v_close     timestamp;
  v_from      timestamp;
  v_span      interval;
  v_own       interval;
  v_any       interval;
  v_step      int;
  v_candidate timestamptz;
  v_days      int := 0;
begin
  -- Past 9pm: today is gone.
  if v_day = v_now::date and v_now + interval '2 minutes' >= v_day::timestamp + interval '21 hours' then
    v_day := public.next_post_day(p_company, v_day + 1);
  end if;
  loop
    v_open := v_day::timestamp + interval '10 hours';
    v_close := v_day::timestamp + interval '21 hours';
    for v_try in 0..79 loop
      -- First with room around every post, then closer together, never on top of one another.
      if v_try < 40 then
        v_own := interval '90 minutes';
        v_any := interval '20 minutes';
      else
        v_own := interval '45 minutes';
        v_any := interval '5 minutes';
      end if;
      v_step := v_try % 40;
      if v_day = v_now::date and v_now >= v_open then
        -- Inside today's window: right away, then a little later when that time is taken.
        v_from := v_now + interval '2 minutes';
        v_span := v_close - v_from;
        if v_step < 8 then
          v_span := least(interval '8 minutes', v_span);
        elsif v_step < 20 then
          v_span := least(interval '2 hours', v_span);
        end if;
        v_candidate := (v_from + random() * v_span) at time zone 'America/New_York';
      else
        -- Before 10am today, or a later day: any time in that day's window.
        v_candidate := (v_open + random() * (v_close - v_open)) at time zone 'America/New_York';
      end if;
      if not exists (
        select 1
        from public.assignments a
        where a.company_id = p_company
          and a.id <> p_assignment_id
          and a.publish_at is not null
          and a.status in ('submitted', 'approved', 'posted')
          and (
            (a.creator_id = p_creator
               and abs(extract(epoch from (a.publish_at - v_candidate))) < extract(epoch from v_own))
            or abs(extract(epoch from (a.publish_at - v_candidate))) < extract(epoch from v_any)
          )
      ) then
        return v_candidate;
      end if;
    end loop;
    -- The day is full: the next day the campaign posts on.
    v_days := v_days + 1;
    if v_days >= 21 then
      return v_candidate;
    end if;
    v_day := public.next_post_day(p_company, v_day + 1);
  end loop;
end;
$function$;

-- The day a time falls on in New York, when that makes the post another day's: a later day, or today before the window opens.
create or replace function public.post_day_for_slot(p_slot timestamptz)
 returns date
 language sql
 stable
 set search_path to 'public'
as $function$
  select case
    when (p_slot at time zone 'America/New_York')::date > (now() at time zone 'America/New_York')::date
      or (now() at time zone 'America/New_York')::time < time '10:00'
    then (p_slot at time zone 'America/New_York')::date
  end;
$function$;

create or replace function public.assignments_slot_on_submit()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_day date;
begin
  if new.status = 'submitted'
     and (old.status is distinct from 'submitted')
     and (new.publish_at is null or new.publish_at < now()) then
    new.publish_at := public.pick_assignment_publish_slot(
      new.id, new.company_id, new.creator_id, new.scheduled_date);
    new.publish_claimed_at := null;
    new.publish_error := null;
    -- Sent after 9pm: it is the next day's post.
    v_day := public.post_day_for_slot(new.publish_at);
    if v_day is not null then
      new.post_day := v_day;
      new.scheduled_date := v_day;
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.schedule_assignment_publish(p_assignment_id uuid)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_creator   uuid;
  v_company   uuid;
  v_scheduled date;
  v_existing  timestamptz;
  v_candidate timestamptz;
  v_day       date;
begin
  if not public.is_campaign_manager() then
    raise exception 'forbidden';
  end if;

  select creator_id, company_id, scheduled_date, publish_at
    into v_creator, v_company, v_scheduled, v_existing
  from public.assignments
  where id = p_assignment_id
    and company_id = public.current_company_id()
    and status = 'approved';
  if not found then
    return null;
  end if;

  if v_existing is not null and v_existing > now() then
    v_candidate := v_existing;
  else
    v_candidate := public.pick_assignment_publish_slot(p_assignment_id, v_company, v_creator, v_scheduled);
  end if;
  v_day := public.post_day_for_slot(v_candidate);

  update public.assignments
  set publish_at = v_candidate,
      publish_claimed_at = null,
      publish_error = null,
      post_day = coalesce(v_day, post_day),
      scheduled_date = coalesce(v_day, scheduled_date)
  where id = p_assignment_id
    and company_id = v_company;
  return v_candidate;
end;
$function$;

create or replace function public.schedule_assignment_publish_system(p_assignment_id uuid)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_creator   uuid;
  v_company   uuid;
  v_scheduled date;
  v_candidate timestamptz;
  v_day       date;
begin
  select creator_id, company_id, scheduled_date
    into v_creator, v_company, v_scheduled
  from public.assignments
  where id = p_assignment_id
    and status = 'approved';
  if not found then
    return null;
  end if;

  v_candidate := public.pick_assignment_publish_slot(p_assignment_id, v_company, v_creator, v_scheduled);
  v_day := public.post_day_for_slot(v_candidate);

  update public.assignments
  set publish_at = v_candidate,
      publish_claimed_at = null,
      publish_error = null,
      post_day = coalesce(v_day, post_day),
      scheduled_date = coalesce(v_day, scheduled_date)
  where id = p_assignment_id
    and company_id = v_company;
  return v_candidate;
end;
$function$;

-- Outside the window, a post still waiting for approval whose time has passed
-- cannot go out today any more: it takes a time on the next posting day and
-- becomes that day's post.
create or replace function public.roll_waiting_posts()
 returns int
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_time  time := (now() at time zone 'America/New_York')::time;
  v_row   record;
  v_slot  timestamptz;
  v_day   date;
  v_count int := 0;
begin
  if v_time >= time '10:00' and v_time < time '20:58' then
    return 0;
  end if;
  for v_row in
    select a.id, a.company_id, a.creator_id, a.scheduled_date
      from public.assignments a
     where a.status = 'submitted'
       and a.publish_at is not null
       and a.publish_at < now()
       and a.post_url is null
     order by a.publish_at
  loop
    v_slot := public.pick_assignment_publish_slot(v_row.id, v_row.company_id, v_row.creator_id, v_row.scheduled_date);
    v_day := public.post_day_for_slot(v_slot);
    update public.assignments
       set publish_at = v_slot,
           post_day = coalesce(v_day, post_day),
           scheduled_date = coalesce(v_day, scheduled_date)
     where id = v_row.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

revoke all on function public.roll_waiting_posts() from public, anon, authenticated;

select cron.unschedule('noni-roll-waiting-posts') where exists (select 1 from cron.job where jobname = 'noni-roll-waiting-posts');
select cron.schedule('noni-roll-waiting-posts', '*/15 * * * *', 'select public.roll_waiting_posts();');

-- Posts already waiting to go out on a later day are that day's posts
-- (Fabrizio's two from the evening of 2026-12-10 go out, and count, on the 11th).
update public.assignments a
   set post_day = (a.publish_at at time zone 'America/New_York')::date,
       scheduled_date = (a.publish_at at time zone 'America/New_York')::date
  from public.submissions s
 where s.id = a.submission_id
   and a.status in ('submitted', 'approved')
   and a.post_url is null
   and a.publish_claimed_at is null
   and a.publish_at > now()
   and (a.publish_at at time zone 'America/New_York')::date > (s.created_at at time zone 'America/New_York')::date;

select public.roll_waiting_posts();
