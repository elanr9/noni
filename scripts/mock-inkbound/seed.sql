-- Mock activity for Inkbound AI, so the admin website can be seen busy.
-- Run signups.sql right after this. Remove all of it with clear.sql. Every fake person is an auth user whose
-- email ends in @mock.usenoni.app; everything else hangs off those users or
-- carries the campaign / brief / notification markers cleared there.
--
-- Safe by construction:
--   posts have no provider_post_id  -> poll-metrics never reads them (no Apify)
--   wallets are payout_ready=false  -> mercury-weekly-payouts never pays them
--   fake users have no push token   -> reminder crons push nothing
--   triggers are off while seeding  -> no agreement emails, no invite joins
-- Inkbound's real conversion_daily rows are backed up to mock_seed first.

begin;
set local session_replication_role = replica;

create schema if not exists mock_seed;

do $$
declare
  c_id    constant uuid := 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8';
  l_id    constant uuid := 'a7e1a155-17f6-4d4b-9aa1-c8f8a4adc521';
  owner   constant uuid := 'a93bf9b6-1cd6-4e23-9ba1-3614ca2dd04e';
  camps   uuid[] := '{}';
  used    uuid[];
  wk      int;
  t0      date := current_date - 70;
  listing record;
  names text[] := array[
    'Maya Reyes','Jordan Ellis','Ava Brooks','Liam Carter','Sofia Martinez','Noah Bennett',
    'Isabella Cruz','Ethan Price','Mia Thompson','Lucas Rivera','Chloe Nguyen','Mason Hayes',
    'Emma Foster','Diego Alvarez','Harper Collins','Caleb Ward','Zoe Patel','Owen Fischer',
    'Lily Morgan','Gabriel Santos','Nora Kim','Tyler Reed',
    'Aaliyah James','Ben Walsh','Camila Ortiz','Dylan Shaw','Elena Rossi','Finn Doyle',
    'Grace Lin','Henry Cole','Ivy Park'];
  suffixes text[] := array['recruits','plays','soccer','d1bound','futbol','tothenext'];
  titles text[] := array[
    'What D1 coaches look at first in your highlight video',
    'I emailed 50 college coaches, this is what got replies',
    'The recruiting timeline nobody tells you about',
    'Junior year checklist for college soccer',
    'How to write a coach email that gets answered',
    'ID camps: worth it or not',
    'The stats coaches want on your profile',
    'D2 vs D3 vs NAIA in 30 seconds',
    'The one mistake that kills your recruiting',
    'Parents, stop doing this on the sideline',
    'How I got a roster spot without a showcase',
    'Build your recruiting list in one night',
    'What to say on your first coach call',
    'Make a highlight video in 3 minutes',
    'Scholarship money is not what you think',
    'Recruiting as a late bloomer',
    'How coaches find players on social',
    'The follow up email that works',
    'Questions to ask on an official visit',
    'Why your club coach matters more than you think'];
  hooks text[] := array[
    'Coaches decide in the first 20 seconds.',
    'Nobody answered my first 30 emails.',
    'If you are a sophomore, watch this.',
    'Save this before junior year.',
    'This email got me 6 replies.',
    'I spent $2,000 on ID camps. Here is the truth.',
    'Your profile is missing this.',
    'Most players pick the wrong level.',
    'I see this mistake every week.',
    'Your parents might be costing you offers.',
    'No showcase, still committed.',
    'One night, 40 schools.',
    'Say this in the first minute.',
    'Your highlight video is too long.',
    'Full rides are rare. This is not.',
    'Grew 4 inches senior year, here is what happened.',
    'Coaches are scrolling right now.',
    'Day 7 with no reply? Send this.',
    'Ask this on every visit.',
    'Your club coach is your agent.'];
  briefs uuid[] := '{}';
  formats text[] := '{}';
  mgrs uuid[] := '{}';
  uid uuid; app_id uuid; asg uuid; sub uuid; p_tt uuid; p_ig uuid;
  joined timestamptz; d date; posted timestamptz; fname text; handle text;
  rate float8; skill float8; v_tt bigint; v_ig bigint; total bigint;
  bi int; fmt text; base int; vpay int; off float8; f float8; at timestamptz;
  offsets float8[] := array[0.25,1,2,3,5,7,10,14,21,30,45];
  i int; k int; plat text; v bigint; pid uuid; vfinal bigint;
  accepted uuid[] := '{}';
begin
  perform setseed(0.4242);

  if exists (select 1 from auth.users where email like '%@mock.usenoni.app') then
    raise exception 'Mock data is already in. Run clear.sql first.';
  end if;

  select * into listing from marketplace_listings where id = l_id;

  drop table if exists mock_seed.conversion_backup;
  create table mock_seed.conversion_backup as
    select * from conversion_daily where company_id = c_id;
  drop table if exists mock_seed.marker;
  create table mock_seed.marker (kind text, id uuid);

  -- One campaign a week, like the weekly drops
  for k in 0..10 loop
    uid := gen_random_uuid();
    insert into campaigns (id, company_id, name, goal, starts_on, ends_on, status, published_at, created_at,
      video_target, slideshow_target, week_started_at)
    values (uid, c_id, 'Week of ' || to_char(t0 + k * 7, 'Mon FMDD'), 'Sign ups from high school players and parents',
      t0 + k * 7, t0 + k * 7 + 6, 'published', (t0 + k * 7 - 1)::timestamptz, (t0 + k * 7 - 2)::timestamptz,
      14, 6, (t0 + k * 7)::timestamptz);
    insert into mock_seed.marker values ('campaign', uid);
    camps := camps || uid;
  end loop;

  -- Managers
  for i in 1..2 loop
    uid := gen_random_uuid();
    fname := (array['Riley Chen','Sam Okafor'])[i];
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      lower(split_part(fname,' ',1)) || '.manager@mock.usenoni.app', '', t0 - 5,
      '{"provider":"email","providers":["email"],"noni_mock":true}', jsonb_build_object('full_name', fname),
      t0 - 5, t0 - 5, '', '', '', '');
    insert into profiles (id, active_company_id, role, full_name, onboarded, created_at)
    values (uid, c_id, 'campaign_manager', fname, true, t0 - 5);
    insert into company_members (company_id, profile_id, role, created_at, last_active_at,
      permissions)
    values (c_id, uid, 'campaign_manager', t0 - 5, now() - make_interval(hours => i * 3),
      '{"manage_brand":true,"invite_members":true,"manage_features":true}');
    mgrs := mgrs || uid;
  end loop;

  -- Briefs
  for i in 1..array_length(titles, 1) loop
    uid := gen_random_uuid();
    fmt := case when i % 3 = 0 then 'photo_carousel' else 'video' end;
    insert into briefs (id, company_id, format, title, hook, caption, created_by, created_at, kind, status, hashtags)
    values (uid, c_id, fmt, titles[i], hooks[i],
      hooks[i] || ' Inkbound runs your whole recruiting list for you.',
      mgrs[1 + (i % 2)], t0 + (i - 1) * 3, case when fmt = 'video' then 'handheld' end, 'ready',
      array['collegesoccer','recruiting','d1soccer']);
    briefs := briefs || uid;
    formats := formats || fmt;
  end loop;

  -- Creators
  for i in 1..array_length(names, 1) loop
    uid := gen_random_uuid();
    fname := names[i];
    handle := lower(split_part(fname, ' ', 1)) || '.' || suffixes[1 + (i % 6)];
    if i <= 22 then
      joined := (t0 + 2)::timestamptz + make_interval(days => ((i - 1) * 60) / 22, hours => 15 + (i % 6));
    elsif i <= 28 then
      joined := now() - make_interval(hours => 4 + (i - 22) * 11);
    else
      joined := now() - make_interval(days => 2 + (i - 28));
    end if;

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      replace(lower(fname), ' ', '.') || '@mock.usenoni.app', '', joined - interval '2 days',
      '{"provider":"email","providers":["email"],"noni_mock":true}', jsonb_build_object('full_name', fname),
      joined - interval '2 days', joined - interval '2 days', '', '', '', '');
    insert into profiles (id, active_company_id, role, full_name, onboarded, created_at, available, birthday)
    values (uid, case when i <= 22 then c_id end, 'creator', fname, true, joined - interval '2 days', true,
      date '2005-01-01' - (i * 97));

    app_id := gen_random_uuid();
    if i <= 22 then
      accepted := accepted || uid;
      insert into company_members (company_id, profile_id, role, created_at, last_active_at, can_create)
      values (c_id, uid, 'creator', joined, now() - make_interval(mins => 10 + i * 37), true);
      insert into creator_accounts (company_id, creator_id, status, tiktok_handle, instagram_handle, decided_by, decided_at, created_at, updated_at)
      values (c_id, uid, 'approved', handle, replace(handle, '.', '_'), owner, joined + interval '1 day', joined, joined + interval '1 day');
      insert into creator_wallets (company_id, creator_id, available_cents, pending_cents, payout_ready, payout_rail)
      values (c_id, uid, 0, 0, false, 'none');
      insert into marketplace_applications (id, listing_id, company_id, creator_id, origin, status, note,
        contract_title, contract_body, contract_version, contract_sha256, signed_name, signed_at,
        decided_by, decided_at, start_date, created_at, updated_at, pay_terms)
      values (app_id, l_id, c_id, uid, 'applied', 'accepted', 'I played club for 6 years and post about recruiting.',
        listing.contract_title, listing.contract_body, listing.contract_version,
        encode(sha256(convert_to(listing.contract_body, 'UTF8')), 'hex'), fname, joined,
        owner, joined - interval '20 hours', joined::date, joined - interval '1 day', joined,
        jsonb_build_object('min_views', listing.min_views, 'video_post_cents', listing.video_post_cents,
          'static_post_cents', listing.static_post_cents, 'cents_per_1k_views', listing.cents_per_1k_views,
          'view_pay_cap_cents', listing.view_pay_cap_cents));
      insert into signed_agreements (application_id, listing_id, company_id, creator_id, company_name, creator_name,
        campaign_title, contract_title, contract_body, contract_version, contract_sha256, pay_terms,
        signed_name, signed_at, company_signed_by, company_signed_name, company_signed_at, start_date, created_at)
      select app_id, l_id, c_id, uid, 'Inkbound AI', fname, listing.title, listing.contract_title,
        listing.contract_body, listing.contract_version, encode(sha256(convert_to(listing.contract_body, 'UTF8')), 'hex'),
        ma.pay_terms, fname, joined, owner, 'Elan', joined - interval '20 hours', joined::date, joined
      from marketplace_applications ma where ma.id = app_id;

      -- Posting history
      rate := 0.35 + random() * 0.45;
      skill := 0.5 + random() * 1.8;
      d := joined::date + 3;
      used := '{}';
      while d < current_date loop
        if (d - t0) % 7 = 0 or d = joined::date + 3 then used := '{}'; end if;
        if random() < rate then
          wk := (d - t0) / 7;
          loop
            bi := 1 + floor(random() * array_length(briefs, 1))::int;
            exit when not (briefs[bi] = any(used));
          end loop;
          used := used || briefs[bi];
          fmt := formats[bi];
          posted := d::timestamptz + make_interval(hours => 14 + floor(random() * 9)::int, mins => floor(random() * 60)::int);
          v_tt := round(skill * (400 + random() * 2600) * (1 + 0.9 * (d - t0) / 70.0));
          if random() < 0.06 then v_tt := round(v_tt * (15 + random() * 60)); end if;
          if fmt = 'photo_carousel' then v_tt := round(v_tt * 0.6); end if;
          v_ig := round(v_tt * (0.25 + random() * 0.5));
          asg := gen_random_uuid(); sub := gen_random_uuid(); p_tt := gen_random_uuid(); p_ig := gen_random_uuid();
          base := case when fmt = 'video' then listing.video_post_cents else listing.static_post_cents end;
          total := v_tt + v_ig;
          vpay := case when greatest(v_tt, v_ig) >= listing.min_views
                       then least(listing.view_pay_cap_cents, (total / 1000) * listing.cents_per_1k_views) else 0 end;

          insert into submissions (id, creator_id, video_path, duration_seconds, version, created_at, assignment_id)
          values (sub, uid, 'mock/' || asg || '.mp4', 18 + floor(random() * 30)::int, 1, posted - interval '3 hours', asg);
          insert into assignments (id, company_id, campaign_id, brief_id, creator_id, scheduled_date, slot_index, status,
            submission_id, post_url, bounty_credited_at, bounty_amount_cents, created_at, caption,
            base_paid_cents, view_paid_cents, paid_views, metrics)
          values (asg, c_id, camps[wk + 1], briefs[bi], uid, d, 0, 'posted', sub,
            'https://www.tiktok.com/@' || handle || '/video/75' || lpad(floor(random() * 1e15)::bigint::text, 17, '0'),
            posted, base, d - 1, hooks[bi], base, vpay, case when vpay > 0 then total else 0 end,
            jsonb_build_object('views', total));

          foreach plat in array array['tiktok','instagram'] loop
            pid := case when plat = 'tiktok' then p_tt else p_ig end;
            vfinal := case when plat = 'tiktok' then v_tt else v_ig end;
            insert into posts (id, assignment_id, submission_id, platform, post_url, status, posted_at, metrics_checked_at)
            values (pid, asg, sub, plat,
              case when plat = 'tiktok'
                then 'https://www.tiktok.com/@' || handle || '/video/75' || lpad(floor(random() * 1e15)::bigint::text, 17, '0')
                else 'https://www.instagram.com/reel/' || substr(md5(random()::text), 1, 11) || '/' end,
              'posted', posted, now());
            foreach off in array offsets loop
              at := posted + make_interval(secs => off * 86400);
              exit when at > now();
              f := (1 - exp(-off / 2.2)) / (1 - exp(-45 / 2.2));
              v := round(vfinal * f);
              insert into post_metrics (post_id, views, likes, comments, shares, saves, fetched_at)
              values (pid, v, round(v * (0.06 + random() * 0.05)), round(v * (0.003 + random() * 0.004)),
                round(v * (0.006 + random() * 0.01)), round(v * (0.01 + random() * 0.012)), at);
            end loop;
            if posted > now() - interval '7 days' then
              v := round(vfinal * (1 - exp(-extract(epoch from now() - posted) / 86400 / 2.2)) / (1 - exp(-45 / 2.2)));
              insert into post_metrics (post_id, views, likes, comments, shares, saves, fetched_at)
              values (pid, v, round(v * 0.08), round(v * 0.005), round(v * 0.01), round(v * 0.016), now() - interval '20 minutes');
            end if;
          end loop;

          insert into wallet_ledger (company_id, creator_id, kind, amount_cents, post_id, assignment_id, pay_part, note, created_at)
          values (c_id, uid, 'bounty_credit', base, p_tt, asg, 'base', 'Post pay', posted + interval '1 hour');
          if vpay > 0 then
            insert into wallet_ledger (company_id, creator_id, kind, amount_cents, post_id, assignment_id, pay_part, note, created_at)
            values (c_id, uid, 'bounty_credit', vpay, p_tt, asg, 'views', 'View pay',
              least(posted + interval '7 days', now() - interval '1 hour'));
          end if;
        end if;
        d := d + 1;
      end loop;

      -- Today: some to post, some ready
      if random() < 0.55 then
        loop
          bi := 1 + floor(random() * array_length(briefs, 1))::int;
          exit when not (briefs[bi] = any(used));
        end loop;
        insert into assignments (company_id, campaign_id, brief_id, creator_id, scheduled_date, slot_index, status, created_at)
        values (c_id, camps[(current_date - t0) / 7 + 1], briefs[bi], uid, current_date, 0, case when random() < 0.35 then 'approved' else 'assigned' end, current_date - 1);
      end if;

    elsif i <= 28 then
      insert into marketplace_applications (id, listing_id, company_id, creator_id, origin, status, note, created_at, updated_at)
      values (app_id, l_id, c_id, uid, 'applied', 'applied',
        (array['I coach U14 girls and post recruiting tips every week.',
               'Committed D2 player, my TikTok is all about the process.',
               'Parent of two recruits, I post what we learned.',
               'High school senior, 12k followers on TikTok.',
               'Former D1 keeper, I make highlight video tips.',
               'I run a recruiting page for club players in Texas.'])[i - 22],
        joined, joined);
    else
      insert into marketplace_applications (id, listing_id, company_id, creator_id, origin, status, note,
        contract_title, contract_body, contract_version, decided_by, decided_at, start_date, created_at, updated_at, pay_terms)
      values (app_id, l_id, c_id, uid, 'applied', 'offered', 'I film every weekend at showcases.',
        listing.contract_title, listing.contract_body, listing.contract_version, owner, joined + interval '6 hours',
        current_date + 3, joined, joined + interval '6 hours',
        jsonb_build_object('min_views', listing.min_views, 'video_post_cents', listing.video_post_cents,
          'static_post_cents', listing.static_post_cents, 'cents_per_1k_views', listing.cents_per_1k_views,
          'view_pay_cap_cents', listing.view_pay_cap_cents));
    end if;
  end loop;

  -- Sign ups and revenue, per creator, from the views each creator got that day
  create temp table mock_daily on commit drop as
  with snaps as (
    select a.creator_id, m.fetched_at,
      m.views - coalesce(lag(m.views) over (partition by m.post_id order by m.fetched_at), 0) as dv
    from post_metrics m
    join posts p on p.id = m.post_id
    join assignments a on a.id = p.assignment_id
    where a.creator_id = any(accepted)
  )
  select creator_id, (fetched_at at time zone 'America/New_York')::date as day, sum(dv)::bigint as views
  from snaps group by 1, 2 having sum(dv) > 0;

  insert into conversion_daily (company_id, creator_id, day, new_accounts, free_trials, sales_count, sales_cents, synced_at)
  select c_id, creator_id, day, na, round(na * 0.35), sc,
    sc * (case when random() < 0.65 then 1999 else 4999 end), now()
  from (
    select creator_id, day,
      round(views / 1000.0 * 1.7 * (0.6 + random() * 0.8))::int as na,
      round(views / 1000.0 * 0.14 * (0.4 + random() * 1.2))::int as sc
    from mock_daily
  ) x
  where day <= current_date;

  insert into conversion_daily (company_id, creator_id, day, new_accounts, free_trials, sales_count, sales_cents, synced_at)
  select c_id, null, day, sum(new_accounts), sum(free_trials), sum(sales_count), sum(sales_cents), now()
  from conversion_daily
  where company_id = c_id and creator_id = any(accepted)
  group by day
  on conflict (company_id, day, creator_id) do update set
    new_accounts = coalesce(conversion_daily.new_accounts, 0) + excluded.new_accounts,
    free_trials  = coalesce(conversion_daily.free_trials, 0)  + excluded.free_trials,
    sales_count  = coalesce(conversion_daily.sales_count, 0)  + excluded.sales_count,
    sales_cents  = coalesce(conversion_daily.sales_cents, 0)  + excluded.sales_cents;

  -- Pending invites
  for i in 1..3 loop
    insert into company_invites (company_id, email, role, token, invited_by, expires_at, created_at, invited_name)
    values (c_id, (array['jade.wilson','marcus.hill','tess.lane'])[i] || '@mock.usenoni.app', 'creator',
      md5(random()::text || clock_timestamp()::text), owner, now() + interval '10 days', now() - make_interval(hours => i * 9),
      (array['Jade Wilson','Marcus Hill','Tess Lane'])[i]);
  end loop;

  -- Notifications for the owner
  insert into notifications (company_id, profile_id, event, title, body, deep_link, data, read_at, created_at)
  select c_id, owner, n.event, n.title, n.body,
    'noni://manager/' || c_id || '/' || n.screen || coalesce('/' || n.target, ''),
    jsonb_build_object('mock', true, 'event', n.event), n.read_at, n.created_at
  from (values
    ('milestone',   'Maya Reyes hit 250k views!',          'The recruiting timeline nobody tells you about', 'creator', accepted[1]::text,  null::timestamptz, now() - interval '12 minutes'),
    ('applied',     'Aaliyah James applied to Inkbound AI!', 'Click here to view the application',          'creator', null,               null,  now() - interval '40 minutes'),
    ('post_live',   'Jordan Ellis posted!',                 'How to write a coach email that gets answered', 'creator', accepted[2]::text,  null,  now() - interval '1 hour'),
    ('applied',     'Ben Walsh applied to Inkbound AI!',    'Click here to view the application',            'creator', null,               null,  now() - interval '3 hours'),
    ('milestone',   'Diego Alvarez hit 100k views!',        'ID camps: worth it or not',                     'creator', accepted[14]::text, null,  now() - interval '5 hours'),
    ('post_live',   'Sofia Martinez posted!',               'Junior year checklist for college soccer',      'creator', accepted[5]::text,  now() - interval '2 hours', now() - interval '7 hours'),
    ('signed',      'Tyler Reed signed the agreement!',     'Starts posting in 3 days',                      'creator', accepted[22]::text, now() - interval '20 hours', now() - interval '1 day'),
    ('accounts',    'Nora Kim''s accounts are ready!',       'Click here to review them',                     'account-approval', accepted[21]::text, now() - interval '20 hours', now() - interval '1 day 2 hours'),
    ('milestone',   'Chloe Nguyen hit 50k views!',          'Scholarship money is not what you think',       'creator', accepted[11]::text, now() - interval '1 day', now() - interval '1 day 6 hours'),
    ('post_live',   'Liam Carter posted!',                  'The stats coaches want on your profile',        'creator', accepted[4]::text,  now() - interval '1 day', now() - interval '1 day 9 hours'),
    ('weekly',      'Your week on Noni is in!',             'Click here to view analytics',                    'analytics', null,             now() - interval '2 days', now() - interval '2 days 3 hours'),
    ('milestone',   'Ethan Price hit 500k views!',          'I emailed 50 college coaches, this is what got replies', 'creator', accepted[8]::text, now() - interval '3 days', now() - interval '3 days')
  ) as n(event, title, body, screen, target, read_at, created_at);

  -- Point the applied notifications at the applicants
  update notifications set deep_link = 'noni://manager/' || c_id || '/creator/' || p.id
  from profiles p
  where notifications.company_id = c_id and notifications.data->>'mock' = 'true'
    and notifications.event = 'applied' and p.full_name = split_part(notifications.title, ' applied', 1)
    and p.id in (select id from auth.users where email like '%@mock.usenoni.app');
end $$;

commit;
