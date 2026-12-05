-- 234: a creator under a signed agreement asks to leave; it ends 7 days later.
--
-- Until now a creator left a campaign with one tap (leave_campaign, 162) and
-- section 13 of the agreement said so. Owner 2026-12-05: a creator under
-- contract cannot just leave. Now:
--   * the creator asks to leave with a reason (request_leave). The managers
--     get a push. The agreement ends 7 days later (the company's own days),
--     and the creator keeps posting until then.
--   * a manager can let them go at once (release_creator).
--   * the creator can take it back while it runs (cancel_leave_request).
--   * leave_campaign only works where no notice is owed: no signed agreement
--     in effect, or a new agreement is waiting that the creator will not sign.
--   * section 13 of the agreement says the same. Campaigns re-send the
--     agreement on their next save, as with any wording change (229).

-- ---------------------------------------------------------------- the table
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'released', 'ended', 'cancelled')),
  -- The agreement's last day is the day before; the creator is out from this day.
  ends_on date not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid
);

create unique index if not exists leave_requests_one_pending
  on public.leave_requests (company_id, creator_id) where status = 'pending';
create index if not exists leave_requests_creator_idx on public.leave_requests (creator_id);

alter table public.leave_requests enable row level security;

drop policy if exists leave_requests_read on public.leave_requests;
create policy leave_requests_read on public.leave_requests for select to authenticated
  using (
    creator_id = (select auth.uid())
    or public.is_platform_admin()
    or (company_id = public.current_company_id() and public.is_campaign_manager())
  );

revoke all on public.leave_requests from anon, authenticated;
grant select on public.leave_requests to authenticated;

-- ------------------------------------------------- why an agreement ended
-- A leave that ran its 7 days, or that the company let go early, is the
-- creator leaving, whoever's hand made the last change.
create or replace function public.end_agreement_on_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
begin
  if tg_op = 'DELETE' then
    update public.signed_agreements
      set ended_at = now(), ended_reason = 'creator_left'
      where company_id = old.company_id and creator_id = old.profile_id and ended_at is null;
    return old;
  end if;
  if old.removed_at is null and new.removed_at is not null then
    v_reason := case
      when current_setting('noni.creator_left', true) = '1' then 'creator_left'
      when auth.uid() = new.profile_id then 'creator_left'
      else 'company_removed' end;
    update public.signed_agreements
      set ended_at = now(), ended_reason = v_reason
      where company_id = new.company_id and creator_id = new.profile_id and ended_at is null;
    -- Coming back means a new agreement.
    update public.marketplace_applications
      set status = 'withdrawn', updated_at = now()
      where company_id = new.company_id and creator_id = new.profile_id
        and status in ('accepted', 'offered', 'invited');
    -- Gone some other way: an open request to leave has nothing left to ask.
    update public.leave_requests
      set status = 'cancelled', closed_at = now()
      where company_id = new.company_id and creator_id = new.profile_id and status = 'pending';
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------------ ask to leave
create or replace function public.request_leave(p_company_id uuid, p_reason text)
returns date
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ends date;
  v_reason text := left(trim(coalesce(p_reason, '')), 600);
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid
      and m.removed_at is null and m.role = 'creator'
  ) then
    raise exception 'You are not a creator on this campaign';
  end if;

  select r.ends_on into v_ends from public.leave_requests r
    where r.company_id = p_company_id and r.creator_id = v_uid and r.status = 'pending';
  if found then
    return v_ends;
  end if;

  v_ends := public.company_local_date(p_company_id) + 7;
  insert into public.leave_requests (company_id, creator_id, reason, ends_on)
    values (p_company_id, v_uid, v_reason, v_ends);

  perform public.marketplace_notify(
    p_company_id, public.marketplace_manager_ids(p_company_id), 'marketplace_leave_requested',
    public.creator_push_name(v_uid) || ' asked to leave!',
    'Click here to view ' || public.creator_push_pronoun(v_uid) || ' request',
    'noni://manager/' || p_company_id || '/creator/' || v_uid,
    jsonb_build_object('creator_id', v_uid, 'ends_on', v_ends)
  );
  return v_ends;
end;
$$;

revoke all on function public.request_leave(uuid, text) from public, anon;
grant execute on function public.request_leave(uuid, text) to authenticated;

-- The creator changed their mind: they stay.
create or replace function public.cancel_leave_request(p_company_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  update public.leave_requests
    set status = 'cancelled', closed_at = now(), closed_by = v_uid
    where company_id = p_company_id and creator_id = v_uid and status = 'pending';
  if not found then
    return;
  end if;
  perform public.marketplace_notify(
    p_company_id, public.marketplace_manager_ids(p_company_id), 'marketplace_leave_cancelled',
    public.creator_push_name(v_uid) || ' is staying!',
    'Click here to view ' || public.creator_push_pronoun(v_uid) || ' profile',
    'noni://manager/' || p_company_id || '/creator/' || v_uid,
    jsonb_build_object('creator_id', v_uid)
  );
end;
$$;

revoke all on function public.cancel_leave_request(uuid) from public, anon;
grant execute on function public.cancel_leave_request(uuid) to authenticated;

-- A manager lets the creator go now instead of on the 7th day.
create or replace function public.release_creator(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_r public.leave_requests;
  v_company text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select * into v_r from public.leave_requests where id = p_request_id for update;
  if not found or v_r.status <> 'pending' then
    raise exception 'That request is closed';
  end if;
  if not (public.is_platform_admin()
      or (v_r.company_id = public.current_company_id() and public.is_campaign_manager())) then
    raise exception 'Only a manager can do that' using errcode = '42501';
  end if;

  update public.leave_requests
    set status = 'released', closed_at = now(), closed_by = v_uid
    where id = v_r.id;
  perform set_config('noni.creator_left', '1', true);
  update public.company_members
    set removed_at = now()
    where company_id = v_r.company_id and profile_id = v_r.creator_id
      and removed_at is null and role = 'creator';
  perform set_config('noni.creator_left', '', true);

  select c.name into v_company from public.companies c where c.id = v_r.company_id;
  perform public.marketplace_notify(
    v_r.company_id, array[v_r.creator_id], 'marketplace_leave_released',
    split_part(public.creator_push_name(v_r.creator_id), ' ', 1) || ', ' || v_company || ' let you leave today!',
    'Click here to view your campaigns',
    'noni://creator/' || v_r.company_id || '/market',
    jsonb_build_object('request_id', v_r.id)
  );
end;
$$;

revoke all on function public.release_creator(uuid) from public, anon;
grant execute on function public.release_creator(uuid) to authenticated;

-- ------------------------------------------------------------ the 7th day
-- Hourly. A request ends on its day once it is morning where the company is,
-- so nobody is told at midnight.
create or replace function public.leave_requests_sweep()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_r record;
  v_hour int;
  v_ended int := 0;
begin
  for v_r in
    select r.*, c.name as company_name,
      coalesce(nullif(trim(c.settings ->> 'timezone'), ''), 'America/Chicago') as tz
    from public.leave_requests r
    join public.companies c on c.id = r.company_id
    where r.status = 'pending'
    for update of r
  loop
    v_hour := extract(hour from now() at time zone v_r.tz)::int;
    if (now() at time zone v_r.tz)::date < v_r.ends_on or v_hour < 9 or v_hour >= 20 then
      continue;
    end if;

    update public.leave_requests set status = 'ended', closed_at = now() where id = v_r.id;
    perform set_config('noni.creator_left', '1', true);
    update public.company_members
      set removed_at = now()
      where company_id = v_r.company_id and profile_id = v_r.creator_id
        and removed_at is null and role = 'creator';
    perform set_config('noni.creator_left', '', true);
    v_ended := v_ended + 1;

    perform public.marketplace_notify(
      v_r.company_id, array[v_r.creator_id], 'marketplace_leave_ended',
      split_part(public.creator_push_name(v_r.creator_id), ' ', 1) || ', you''ve left ' || v_r.company_name || '!',
      'Click here to view your campaigns',
      'noni://creator/' || v_r.company_id || '/market',
      jsonb_build_object('request_id', v_r.id)
    );
    perform public.marketplace_notify(
      v_r.company_id, public.marketplace_manager_ids(v_r.company_id), 'marketplace_creator_left',
      public.creator_push_name(v_r.creator_id) || ' left the campaign!',
      'Click here to view ' || public.creator_push_pronoun(v_r.creator_id) || ' profile',
      'noni://manager/' || v_r.company_id || '/creator/' || v_r.creator_id,
      jsonb_build_object('creator_id', v_r.creator_id, 'request_id', v_r.id)
    );
  end loop;
  return jsonb_build_object('ended', v_ended);
end;
$$;

revoke all on function public.leave_requests_sweep() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'noni-leave-requests-hourly';
select cron.schedule('noni-leave-requests-hourly', '4 * * * *', 'select public.leave_requests_sweep();');

-- --------------------------------------------------- leaving with one call
-- Only where no notice is owed. Builds from before this still show a Leave
-- button: under a signed agreement it now answers with where to ask.
create or replace function public.leave_campaign(p_company_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if exists (
    select 1 from public.signed_agreements s
    where s.company_id = p_company_id and s.creator_id = v_uid and s.ended_at is null
  ) and not exists (
    -- A new agreement the creator will not sign: section 14 lets them go.
    select 1 from public.agreement_updates u
    where u.company_id = p_company_id and u.creator_id = v_uid and u.status in ('pending', 'overdue')
  ) then
    raise exception 'You signed an agreement. Ask to leave in Campaigns, it ends 7 days later.';
  end if;
  update public.company_members
    set removed_at = now()
    where company_id = p_company_id and profile_id = v_uid
      and removed_at is null and role = 'creator';
  if not found then
    raise exception 'You are not a creator on this campaign';
  end if;
end;
$$;

-- ---------------------------------------------------------- the agreement
-- Section 13, in place, so the rest of listing_contract stays as it is.
do $do$
declare
  v_def text := pg_get_functiondef('public.listing_contract(public.marketplace_listings, text)'::regprocedure);
  v_old text := '13. Ending it. Either side can end this agreement at any time in Noni: the Company by removing the Creator, the Creator by leaving the campaign. Posts handed in';
  v_new text := '13. Ending it. The Company can end this agreement at any time in Noni by removing the Creator. The Creator can end it by asking to leave in Noni: it then ends 7 days later, or sooner if the Company lets the Creator go, and until it ends the Creator keeps posting as section 1 requires. Posts handed in';
begin
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'listing_contract: section 13 is not worded as expected';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$do$;
