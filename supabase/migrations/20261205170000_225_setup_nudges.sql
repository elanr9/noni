-- Setup nudges: a creator who stops part way through getting set up is
-- reminded by push.
--
-- Which step someone is on is worked out in the app from many places (the
-- agreement, the call, the connected accounts, the warm up clock, the review).
-- Rather than work it out a second time on the server, the app says which step
-- is in hand each time it reads the path, and since when. notify-reminders
-- reads this table once a day and nudges a step that has not moved: after one
-- day, again after three, and a last time after seven. A step that is waiting
-- on someone else (a review, the 48 hour warm up, an email to open) is never
-- nudged.
--
-- One row per creator and campaign, and one more (company_id null) for the
-- steps done once before any campaign: profile, ID, bank, call, first apply.

create table if not exists public.creator_setup_progress (
  creator_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid references public.companies (id) on delete cascade,
  step text not null,
  waiting boolean not null default false,
  -- When this became the step in hand; a change of step starts the clock again.
  since timestamptz not null default now(),
  nudges int not null default 0,
  nudged_at timestamptz,
  updated_at timestamptz not null default now()
);

create unique index if not exists creator_setup_progress_one
  on public.creator_setup_progress (creator_id, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.creator_setup_progress enable row level security;
-- No policies: written only through report_setup_step, read only by the server.

create or replace function public.report_setup_step(p_company uuid, p_step text, p_waiting boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_none constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  if v_uid is null then
    return;
  end if;
  -- Only for a campaign they are in.
  if p_company is not null and not exists (
    select 1 from public.company_members m
    where m.profile_id = v_uid and m.company_id = p_company and m.removed_at is null
  ) then
    return;
  end if;

  -- Nothing left to do: the row goes.
  if p_step is null or p_step = '' then
    delete from public.creator_setup_progress
    where creator_id = v_uid and coalesce(company_id, v_none) = coalesce(p_company, v_none);
    return;
  end if;

  update public.creator_setup_progress
  set waiting = coalesce(p_waiting, false),
      -- The same step keeps its clock and its count; a new step, or one that stopped waiting, starts over.
      since = case when step = left(p_step, 40) and waiting = coalesce(p_waiting, false) then since else now() end,
      nudges = case when step = left(p_step, 40) and waiting = coalesce(p_waiting, false) then nudges else 0 end,
      step = left(p_step, 40),
      updated_at = now()
  where creator_id = v_uid and coalesce(company_id, v_none) = coalesce(p_company, v_none);
  if not found then
    insert into public.creator_setup_progress (creator_id, company_id, step, waiting)
    values (v_uid, p_company, left(p_step, 40), coalesce(p_waiting, false))
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.report_setup_step(uuid, text, boolean) from public, anon;
grant execute on function public.report_setup_step(uuid, text, boolean) to authenticated;
