-- 265: an approved post goes out the same day.
--
-- pick_assignment_publish_slot gave every approved post a random time on the
-- NEXT day at the earliest, so a manager who approved a post saw nothing
-- happen until the following evening (owner 2026-12-10: "i just tried
-- approving a post yesterday and it didn't get posted to my accounts").
--
-- Now the first choice is today: a few minutes to three quarters of an hour
-- from now, when that is inside the posting window (9am to 9pm New York).
-- The spacing rules are unchanged: 90 minutes from the same creator's other
-- posts, 20 minutes from anyone else's in the company. When today has no free
-- time left the post takes a random time in what is left of today, and after
-- that a random time on the next day, as before.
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
    v_open := v_day::timestamp + interval '9 hours';
    v_close := v_day::timestamp + interval '21 hours';
    -- Today starts a few minutes from now, never in the past.
    if v_day = v_now::date then
      v_open := greatest(v_open, v_now + interval '4 minutes');
    end if;
    if v_open >= v_close then
      -- Nothing left of this day.
      v_day := v_day + 1;
      continue;
    end if;
    if v_day = v_now::date and v_attempt < 12 then
      -- Soon: within three quarters of an hour of now (or of 9am).
      v_candidate := (v_open + random() * least(interval '45 minutes', v_close - v_open)) at time zone 'America/New_York';
    else
      v_candidate := (v_open + random() * (v_close - v_open)) at time zone 'America/New_York';
    end if;
    exit when v_attempt >= 40 or not exists (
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
    -- Today is full: the next day, at any time in its window.
    if v_day = v_now::date and v_attempt >= 24 then
      v_day := v_day + 1;
    end if;
  end loop;
  return v_candidate;
end;
$function$;

-- Inkbound AI posts twice a day, Monday to Friday; weekends are days off (owner 2026-12-10).
update public.marketplace_listings
   set post_days = '{1,2,3,4,5}'::smallint[], posts_per_day_min = 2, posts_per_day_max = 2
 where company_id = '2630cdbc-2ef5-47e4-8303-5e182e954090';

-- Posts already approved and still waiting for a later day take a slot under the new rule.
update public.assignments a
   set publish_at = public.pick_assignment_publish_slot(a.id, a.company_id, a.creator_id, a.scheduled_date)
 where a.status = 'approved'
   and a.publish_claimed_at is null
   and a.post_url is null
   and a.publish_at > now();
