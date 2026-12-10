-- 266: a creator can make a post for a day ahead, and posts go out between
-- 10am and 9pm New York time (owner 2026-12-10).
--
-- * assignments.post_day: the day the creator made the post for, when they
--   picked one ahead. Null for a post made for the day it is sent. The post
--   counts toward that day and is published on it.
-- * set_creator_post_day: the creator stamps their own open post with a day,
--   today to two weeks ahead.
-- * pick_assignment_publish_slot: the window is 10am to 9pm New York. A post
--   for today approved inside the window goes out right away (a few minutes
--   from now); before 10am it takes a random time in today's window; after
--   9pm today is gone and it takes a random time the next day. A post for a
--   day ahead takes a random time in that day's window. Spacing is unchanged:
--   90 minutes from the same creator's other posts, 20 from anyone else's in
--   the company.
alter table public.assignments add column if not exists post_day date;

create or replace function public.set_creator_post_day(p_assignment_id uuid, p_day date)
 returns public.assignments
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_today date := (now() at time zone 'America/New_York')::date;
  v_row   public.assignments;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  -- A creator west of New York can still be on yesterday's date; two weeks ahead is the most.
  if p_day is null or p_day < v_today - 1 or p_day > v_today + 14 then
    raise exception 'that day cannot be picked';
  end if;
  update public.assignments
     set post_day = case when p_day > v_today then p_day else null end,
         scheduled_date = p_day
   where id = p_assignment_id
     and creator_id = auth.uid()
     and status in ('assigned', 'recorded', 'changes_requested', 'submitted')
  returning * into v_row;
  if not found then
    raise exception 'post not found';
  end if;
  return v_row;
end;
$function$;

revoke all on function public.set_creator_post_day(uuid, date) from public, anon;
grant execute on function public.set_creator_post_day(uuid, date) to authenticated;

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
  v_candidate timestamptz;
  v_attempt   int := 0;
begin
  loop
    v_open := v_day::timestamp + interval '10 hours';
    v_close := v_day::timestamp + interval '21 hours';
    if v_day = v_now::date and v_now + interval '2 minutes' >= v_close then
      -- Past 9pm: today is gone.
      v_day := v_day + 1;
      continue;
    end if;
    if v_day = v_now::date and v_now >= v_open then
      -- Inside today's window: right away, then a little later when that time is taken.
      if v_attempt < 8 then
        v_candidate := (v_now + interval '2 minutes' + random() * least(interval '8 minutes', v_close - v_now - interval '2 minutes')) at time zone 'America/New_York';
      elsif v_attempt < 20 then
        v_candidate := (v_now + interval '2 minutes' + random() * least(interval '2 hours', v_close - v_now - interval '2 minutes')) at time zone 'America/New_York';
      else
        v_candidate := (v_now + interval '2 minutes' + random() * (v_close - v_now - interval '2 minutes')) at time zone 'America/New_York';
      end if;
    else
      -- Before 10am today, or a day ahead: any time in that day's window.
      v_candidate := (v_open + random() * (v_close - v_open)) at time zone 'America/New_York';
    end if;
    exit when v_attempt >= 60 or not exists (
      select 1
      from public.assignments a
      where a.company_id = p_company
        and a.id <> p_assignment_id
        and a.publish_at is not null
        and a.status in ('submitted', 'approved', 'posted')
        and (
          (a.creator_id = p_creator
             and abs(extract(epoch from (a.publish_at - v_candidate))) < 90 * 60)
          or abs(extract(epoch from (a.publish_at - v_candidate))) < 20 * 60
        )
    );
    v_attempt := v_attempt + 1;
    -- Today has no free time left: the next day.
    if v_day = v_now::date and v_attempt >= 40 then
      v_day := v_day + 1;
    end if;
  end loop;
  return v_candidate;
end;
$function$;

-- The owner's own creator account on Inkbound AI starts today, not tomorrow, so posts are due now.
update public.marketplace_applications
   set start_date = (now() at time zone 'America/New_York')::date
 where creator_id = '3fd2195a-0d98-453f-9a0d-cff585ccd0df'
   and company_id = '2630cdbc-2ef5-47e4-8303-5e182e954090'
   and start_date > (now() at time zone 'America/New_York')::date;

-- Posts already approved and still waiting take a slot under the new rule.
update public.assignments a
   set publish_at = public.pick_assignment_publish_slot(a.id, a.company_id, a.creator_id, a.scheduled_date)
 where a.status = 'approved'
   and a.publish_claimed_at is null
   and a.post_url is null
   and a.publish_at > now();
