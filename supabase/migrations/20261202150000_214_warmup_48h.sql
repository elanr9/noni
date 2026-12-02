-- 214: warming up takes 48 hours. A creator who finishes the warm up guide
-- starts a 48 hour warm up for that company: Send your accounts stays locked
-- until it ends, and through it notify-reminders sends warm up pushes at random
-- daytime moments (four windows a day between 9am and 9pm Eastern), then one
-- when the 48 hours are up. Starting again never restarts the clock.

create table if not exists public.creator_warmups (
  company_id uuid not null references public.companies(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ping_times timestamptz[] not null default '{}',
  pings_sent int not null default 0,
  done_sent boolean not null default false,
  primary key (company_id, creator_id)
);

alter table public.creator_warmups enable row level security;

drop policy if exists creator_warmups_own on public.creator_warmups;
create policy creator_warmups_own on public.creator_warmups
  for select to authenticated
  using (creator_id = auth.uid());

-- Writes go through start_warmup and the reminders job only.
revoke insert, update, delete on public.creator_warmups from authenticated, anon;

create or replace function public.start_warmup(p_company_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_ends timestamptz := now() + interval '48 hours';
  v_day date := (now() at time zone 'America/New_York')::date;
  v_pings timestamptz[] := '{}';
  v_t timestamptz;
  v_ends_at timestamptz;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid and m.removed_at is null
  ) then
    raise exception 'not a member of this company' using errcode = '42501';
  end if;

  -- Already warming up (or done): keep the clock that is running.
  select w.ends_at into v_ends_at from public.creator_warmups w
    where w.company_id = p_company_id and w.creator_id = v_uid;
  if found then
    return v_ends_at;
  end if;

  -- One random moment in each three hour window from 9am to 9pm Eastern, over the 48 hours.
  for d in 0..2 loop
    for w in 0..3 loop
      v_t := ((v_day + d)::timestamp + make_interval(hours => 9 + w * 3) + random() * interval '3 hours')
        at time zone 'America/New_York';
      if v_t > v_now + interval '20 minutes' and v_t < v_ends then
        v_pings := v_pings || v_t;
      end if;
    end loop;
  end loop;

  insert into public.creator_warmups (company_id, creator_id, started_at, ends_at, ping_times)
  values (p_company_id, v_uid, v_now, v_ends, v_pings);
  return v_ends;
end;
$$;

revoke execute on function public.start_warmup(uuid) from public, anon;
grant execute on function public.start_warmup(uuid) to authenticated;
