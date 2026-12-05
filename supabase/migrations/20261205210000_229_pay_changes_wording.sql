-- 229: pay changes, second pass.
--
--   1. A change to the standard wording is a new agreement too. Migration 227
--      made the posts a day a requirement and left it to the next save to send
--      creators the new text; 226 only sent an agreement when a number moved.
--      Now saving a campaign sends a new agreement to every creator whose
--      signed copy is not what the campaign says, and the company sees
--      "Agreement wording" in the review before it saves. A week's notice,
--      like any change against the creator. A copy already waiting on a
--      creator is left alone, so their time to sign keeps running.
--   2. A pay line turned off reads "None", not "$0", and the days read short
--      ("Mon to Fri") so the line fits a phone.

-- An agreement without the line that only speaks to a brand new creator.
create or replace function public.contract_core(p_body text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(trim(coalesce(p_body, '')), ' The first post is due within \d+ days of signing\.', '');
$$;

revoke all on function public.contract_core(text) from public, anon, authenticated;

-- "Monday to Friday" as "Mon to Fri"; every day when there is no label.
create or replace function public.short_days(p_label text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when coalesce(p_label, '') = '' then 'Every day'
    else regexp_replace(p_label, '(Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*day', '\1', 'g') end;
$$;

revoke all on function public.short_days(text) from public, anon, authenticated;

create or replace function public.terms_lines(p_old jsonb, p_new jsonb)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  v jsonb := '[]'::jsonb;
  o int;
  n int;
  o2 int;
  n2 int;
  v_old_views boolean;
  v_new_views boolean;
  posts text;
begin
  o := coalesce((p_old ->> 'video_post_cents')::int, 0);
  n := coalesce((p_new ->> 'video_post_cents')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'video', 'label', 'A video',
      'from', case when o = 0 then 'None' else public.cents_label(o) end,
      'to', case when n = 0 then 'None' else public.cents_label(n) end, 'worse', n < o);
  end if;

  o := coalesce((p_old ->> 'static_post_cents')::int, 0);
  n := coalesce((p_new ->> 'static_post_cents')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'slideshow', 'label', 'A slideshow',
      'from', case when o = 0 then 'None' else public.cents_label(o) end,
      'to', case when n = 0 then 'None' else public.cents_label(n) end, 'worse', n < o);
  end if;

  -- View pay is off when either number is zero.
  o := coalesce((p_old ->> 'cents_per_1k_views')::int, 0);
  n := coalesce((p_new ->> 'cents_per_1k_views')::int, 0);
  o2 := coalesce((p_old ->> 'view_pay_cap_cents')::int, 0);
  n2 := coalesce((p_new ->> 'view_pay_cap_cents')::int, 0);
  v_old_views := o > 0 and o2 > 0;
  v_new_views := n > 0 and n2 > 0;
  if v_old_views <> v_new_views then
    v := v || jsonb_build_object('key', 'views', 'label', 'Per 1,000 views',
      'from', case when v_old_views then public.cents_label(o) else 'None' end,
      'to', case when v_new_views then public.cents_label(n) else 'None' end,
      'worse', v_old_views);
    if v_new_views then
      v := v || jsonb_build_object('key', 'cap', 'label', 'Most view pay a post',
        'from', 'None', 'to', public.cents_label(n2), 'worse', false);
    end if;
  elsif v_new_views then
    if o <> n then
      v := v || jsonb_build_object('key', 'views', 'label', 'Per 1,000 views',
        'from', public.cents_label(o), 'to', public.cents_label(n), 'worse', n < o);
    end if;
    if o2 <> n2 then
      v := v || jsonb_build_object('key', 'cap', 'label', 'Most view pay a post',
        'from', public.cents_label(o2), 'to', public.cents_label(n2), 'worse', n2 < o2);
    end if;
  end if;

  o := coalesce((p_old ->> 'min_views')::int, 0);
  n := coalesce((p_new ->> 'min_views')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'min_views', 'label', 'Views to get paid',
      'from', to_char(o, 'FM999,999,990'), 'to', to_char(n, 'FM999,999,990'), 'worse', n > o);
  end if;

  if p_old ? 'posts_per_day_min' and p_new ? 'posts_per_day_min' then
    o := (p_old ->> 'posts_per_day_min')::int;
    n := (p_new ->> 'posts_per_day_min')::int;
    o2 := greatest(o, coalesce((p_old ->> 'posts_per_day_max')::int, o));
    n2 := greatest(n, coalesce((p_new ->> 'posts_per_day_max')::int, n));
    if o <> n or o2 <> n2 then
      v := v || jsonb_build_object('key', 'posts', 'label', 'Posts a day',
        'from', case when o2 > o then o || ' to ' || o2 else o::text end,
        'to', case when n2 > n then n || ' to ' || n2 else n::text end,
        -- More asked for, or fewer paid for.
        'worse', n > o or n2 < o2);
    end if;
  end if;

  if p_old ? 'post_days' and p_new ? 'post_days' and (p_old -> 'post_days') <> (p_new -> 'post_days') then
    v := v || jsonb_build_object('key', 'days', 'label', 'Days',
      'from', public.short_days(public.post_days_label(array(select jsonb_array_elements_text(p_old -> 'post_days')::smallint))),
      'to', public.short_days(public.post_days_label(array(select jsonb_array_elements_text(p_new -> 'post_days')::smallint))),
      'worse', true);
  end if;

  if p_old ? 'extra' and p_new ? 'extra' and (p_old ->> 'extra') <> (p_new ->> 'extra') then
    v := v || jsonb_build_object('key', 'extra', 'label', 'Company terms',
      'from', null, 'to', 'Changed', 'worse', true);
  end if;
  return v;
end;
$$;

create or replace function public.campaign_terms_changed(
  p_old public.marketplace_listings,
  p_new public.marketplace_listings,
  p_actor uuid,
  p_via text,
  p_start date,
  p_request uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company public.companies;
  v_before jsonb := public.listing_terms(p_old);
  v_after jsonb := public.listing_terms(p_new);
  v_today date := public.company_local_date(p_new.company_id);
  v_lines jsonb;
  v_worse boolean;
  v_min date;
  v_start date;
  v_by date;
  v_change uuid;
  v_app public.marketplace_applications;
  v_live public.signed_agreements;
  v_mine jsonb;
  v_my_start date;
  v_body text;
  v_update uuid;
  v_core text := public.contract_core(p_new.contract_body);
  v_behind boolean;
  v_text_line constant jsonb := jsonb_build_array(jsonb_build_object(
    'key', 'text', 'label', 'Agreement wording', 'from', null, 'to', 'Updated', 'worse', true));
begin
  if p_new.contract_body is distinct from p_old.contract_body
     or p_new.contract_title is distinct from p_old.contract_title
     or p_new.title is distinct from p_old.title then
    update public.marketplace_applications a
      set contract_title = p_new.contract_title,
          contract_body = public.creator_contract(p_new, a.creator_id),
          contract_version = p_new.contract_version,
          updated_at = now()
      where a.listing_id = p_new.id and a.status in ('offered', 'invited') and a.signed_at is null
        and a.contract_body is not null;
  end if;

  -- Is anyone's signed agreement not what the campaign now says, with no copy of it already waiting on them?
  select exists (
    select 1 from public.marketplace_applications a
    where a.listing_id = p_new.id and a.status = 'accepted' and a.signed_at is not null
      and right(public.contract_core(a.contract_body), length(v_core)) <> v_core
      and exists (
        select 1 from public.company_members m
        where m.company_id = a.company_id and m.profile_id = a.creator_id and m.removed_at is null)
      and not exists (
        select 1 from public.agreement_updates u
        where u.application_id = a.id and u.status in ('pending', 'overdue')
          and right(public.contract_core(u.contract_body), length(v_core)) = v_core)
  ) into v_behind;
  -- Nothing a creator signed has moved: not the numbers, not the wording.
  if v_before = v_after and not v_behind then
    return null;
  end if;

  select * into v_company from public.companies where id = p_new.company_id;
  v_lines := public.terms_lines(v_before, v_after);
  -- The standard wording changed and no number did: that is still a new agreement to sign.
  if jsonb_array_length(v_lines) = 0 then
    v_lines := v_text_line;
  end if;
  v_worse := exists (select 1 from jsonb_array_elements(v_lines) e where (e ->> 'worse')::boolean);
  -- Worse on any line: a week's notice. Better on every line: as soon as today.
  v_min := v_today + case when v_worse then 7 else 0 end;
  v_start := least(greatest(coalesce(p_start, v_min), v_min), v_today + 90);
  -- Everyone gets a week to sign, however soon it starts.
  v_by := greatest(v_start, v_today + 7);

  insert into public.campaign_term_changes (
    listing_id, company_id, changed_by, via, request_id, before, after, lines, worse,
    starts_on, sign_by, contract_version
  ) values (
    p_new.id, p_new.company_id, p_actor, coalesce(p_via, 'company'), p_request, v_before, v_after, v_lines, v_worse,
    v_start, v_by, p_new.contract_version
  ) returning id into v_change;

  for v_app in
    select a.* from public.marketplace_applications a
    where a.listing_id = p_new.id and a.status = 'accepted' and a.signed_at is not null
      and exists (
        select 1 from public.company_members m
        where m.company_id = a.company_id and m.profile_id = a.creator_id and m.removed_at is null)
    for update
  loop
    -- These exact terms are already waiting on this creator: their time to sign keeps running.
    if exists (
      select 1 from public.agreement_updates u
      where u.application_id = v_app.id and u.status in ('pending', 'overdue')
        and right(public.contract_core(u.contract_body), length(v_core)) = v_core
    ) then
      continue;
    end if;
    -- A newer change replaces one still waiting on this creator.
    update public.agreement_updates
      set status = 'superseded', updated_at = now()
      where application_id = v_app.id and status = 'pending';

    select * into v_live from public.signed_agreements s
      where s.company_id = v_app.company_id and s.creator_id = v_app.creator_id and s.ended_at is null
      order by s.signed_at desc limit 1;

    -- Against what this creator signed, not against the campaign: someone who
    -- never signed the last change sees the whole move.
    v_mine := public.terms_lines(v_before || coalesce(v_live.pay_terms, v_app.pay_terms, '{}'::jsonb), v_after);

    if exists (select 1 from public.agreement_updates u where u.application_id = v_app.id and u.status = 'overdue') then
      -- Their old agreement already ended: this one replaces the one they owe,
      -- and pays from the day they sign.
      update public.agreement_updates
        set status = 'superseded', updated_at = now()
        where application_id = v_app.id and status = 'overdue';
    elsif right(public.contract_core(v_app.contract_body), length(v_core)) = v_core then
      -- This creator already signed these exact terms: nothing to send.
      continue;
    end if;
    if jsonb_array_length(v_mine) = 0 then
      v_mine := v_text_line;
    end if;
    -- With no agreement standing, the new one pays from the day it is signed.
    v_my_start := case when v_live.id is null then v_today else v_start end;

    v_body := public.update_contract(p_new, v_app.creator_id, v_my_start, v_app.signed_at);
    insert into public.agreement_updates (
      change_id, application_id, listing_id, company_id, creator_id, status,
      contract_title, contract_body, contract_version, contract_sha256, pay_terms,
      lines, worse, starts_on, sign_by, overdue_at
    ) values (
      v_change, v_app.id, p_new.id, p_new.company_id, v_app.creator_id,
      case when v_live.id is null then 'overdue' else 'pending' end,
      p_new.contract_title, v_body, p_new.contract_version,
      encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
      public.listing_pay_terms(p_new),
      v_mine,
      exists (select 1 from jsonb_array_elements(v_mine) e where (e ->> 'worse')::boolean),
      v_my_start,
      case when v_live.id is null then v_today else v_by end,
      case when v_live.id is null then now() end
    ) returning id into v_update;

    perform public.marketplace_notify(
      p_new.company_id, array[v_app.creator_id], 'marketplace_terms_changed',
      v_company.name || ' updated your agreement!',
      'Click here to sign the new one',
      'noni://creator/' || p_new.company_id || '/agreement/' || v_update,
      jsonb_build_object('listing_id', p_new.id, 'application_id', v_app.id, 'update_id', v_update)
    );
  end loop;
  return v_change;
end;
$$;

create or replace function public.terms_preview(p_listing_id uuid, p_patch jsonb, p_floors boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.marketplace_listings;
  v_new public.marketplace_listings;
  v_today date;
  v_lines jsonb;
  v_worse boolean;
  v_min date;
  v_start date;
  v_creators int;
begin
  select * into v_row from public.marketplace_listings where id = p_listing_id;
  if v_row.id is null then
    raise exception 'listing not found';
  end if;
  v_new := public.listing_with_terms(v_row, coalesce(p_patch, '{}'::jsonb), p_floors);
  v_today := public.company_local_date(v_row.company_id);
  v_lines := public.terms_lines(public.listing_terms(v_row), public.listing_terms(v_new));
  -- Someone signed wording the campaign has since moved on from: saving sends them the new agreement.
  if jsonb_array_length(v_lines) = 0 and exists (
    select 1 from public.marketplace_applications a
    cross join lateral (select public.contract_core(public.listing_contract(
      v_new, (select c.name from public.companies c where c.id = v_row.company_id))) as core) n
    where a.listing_id = v_row.id and a.status = 'accepted' and a.signed_at is not null
      and right(public.contract_core(a.contract_body), length(n.core)) <> n.core
      and exists (
        select 1 from public.company_members m
        where m.company_id = a.company_id and m.profile_id = a.creator_id and m.removed_at is null)
      and not exists (
        select 1 from public.agreement_updates u
        where u.application_id = a.id and u.status in ('pending', 'overdue')
          and right(public.contract_core(u.contract_body), length(n.core)) = n.core)
  ) then
    v_lines := jsonb_build_array(jsonb_build_object(
      'key', 'text', 'label', 'Agreement wording', 'from', null, 'to', 'Updated', 'worse', true));
  end if;
  v_worse := exists (select 1 from jsonb_array_elements(v_lines) e where (e ->> 'worse')::boolean);
  v_min := v_today + case when v_worse then 7 else 0 end;
  v_start := least(greatest(coalesce(nullif(p_patch ->> 'terms_start', '')::date, v_min), v_min), v_today + 90);
  select count(*)::int into v_creators from public.marketplace_applications a
    where a.listing_id = v_row.id and a.status = 'accepted' and a.signed_at is not null
      and exists (
        select 1 from public.company_members m
        where m.company_id = a.company_id and m.profile_id = a.creator_id and m.removed_at is null);
  return jsonb_build_object(
    'lines', v_lines,
    'worse', v_worse,
    'creators', v_creators,
    'today', v_today,
    'min_start', v_min,
    'max_start', v_today + 90,
    'starts_on', v_start,
    'sign_by', greatest(v_start, v_today + 7)
  );
end;
$$;

