-- 238: no posting on an empty budget, and creators who work for free.
--
-- 1. Budget gate. Creator pay is only ever credited from the company's
--    balance (pay_assignment), so Noni never pays out money it was not paid.
--    But a creator could still hand in a post the company cannot pay for.
--    Now a post cannot be handed in unless the balance covers its post pay,
--    after setting aside the post pay of every post already handed in and
--    not paid yet. Company admins are not held back from their own posts.
--
-- 2. Unpaid creators. A person listed in company_unpaid_creators earns
--    nothing at that company: every post of theirs is stamped with zero pay,
--    so pay_assignment credits nothing and takes nothing from the balance.
--    A row names the person by id, or by full name for someone who has not
--    joined yet (matched against the profile name and the name on their ID).
--
-- 3. company_billing.budget_reminded_at: when the company's admins were last
--    emailed that the budget is used up (budget-reminder edge function).

create table if not exists public.company_unpaid_creators (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  creator_id uuid references public.profiles (id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  check (creator_id is not null or nullif(trim(full_name), '') is not null)
);
create index if not exists company_unpaid_creators_company_idx
  on public.company_unpaid_creators (company_id);

alter table public.company_unpaid_creators enable row level security;
revoke all on public.company_unpaid_creators from anon, authenticated;

alter table public.company_billing
  add column if not exists budget_reminded_at timestamptz;

create or replace function public.is_unpaid_creator(p_company uuid, p_creator uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.company_unpaid_creators u
    where u.company_id = p_company
      and (
        u.creator_id = p_creator
        or lower(trim(u.full_name)) in (
          select lower(trim(p.full_name)) from public.profiles p where p.id = p_creator
          union all
          select lower(trim(concat_ws(' ', l.legal_first_name, l.legal_last_name)))
          from public.creator_legal l where l.user_id = p_creator
        )
      )
  );
$$;
revoke all on function public.is_unpaid_creator(uuid, uuid) from public, anon, authenticated;

-- Laid over any pay terms, these pay nothing for any post type or view count.
create or replace function public.unpaid_pay_terms()
returns jsonb
language sql
immutable
set search_path to 'public'
as $$
  select jsonb_build_object(
    'video_post_cents', 0,
    'static_post_cents', 0,
    'cents_per_1k_views', 0,
    'view_pay_cap_cents', 0,
    'type_rates', '{}'::jsonb,
    'unpaid', true
  )
$$;

-- As in 226, with the unpaid terms laid over for a listed person.
create or replace function public.assignment_pay_rates(p_company uuid, p_creator uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.company_pay_rates(p_company) || coalesce((
    select s.pay_terms from public.signed_agreements s
    where s.company_id = p_company and s.creator_id = p_creator
      and s.pay_terms is not null
    -- An ended agreement still sets the pay for the posts made under it.
    order by (s.ended_at is null) desc, s.signed_at desc
    limit 1
  ), '{}'::jsonb)
  || case when public.is_unpaid_creator(p_company, p_creator)
       then public.unpaid_pay_terms() else '{}'::jsonb end;
$$;

-- As in 226, with the unpaid terms laid over for a listed person.
create or replace function public.stamp_assignment_terms()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_terms jsonb;
begin
  if new.pay_terms is not null or new.status not in ('submitted', 'approved', 'posted') then
    return new;
  end if;
  v_id := public.agreement_on(new.company_id, new.creator_id, public.company_local_date(new.company_id));
  if v_id is not null then
    select s.pay_terms into v_terms from public.signed_agreements s where s.id = v_id;
  end if;
  new.agreement_id := v_id;
  -- Someone who manages the company and signed nothing is paid the campaign's numbers.
  new.pay_terms := public.company_pay_rates(new.company_id) || coalesce(v_terms, '{}'::jsonb);
  if public.is_unpaid_creator(new.company_id, new.creator_id) then
    new.pay_terms := new.pay_terms || public.unpaid_pay_terms();
  end if;
  return new;
end;
$$;

-- What a post would be paid on going live, in cents.
create or replace function public.assignment_post_pay(p_assignment public.assignments)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.type_rate(
    public.creator_pay_rates()
      || coalesce(p_assignment.pay_terms,
           public.assignment_pay_rates(p_assignment.company_id, p_assignment.creator_id)),
    public.post_pay_key(p_assignment));
$$;
revoke all on function public.assignment_post_pay(public.assignments) from public, anon, authenticated;

-- The balance, less the post pay of posts handed in and not paid yet.
create or replace function public.company_post_funds(p_company uuid, p_except uuid default null)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $$
  select (
    coalesce((select b.credit_balance_cents from public.company_billing b where b.company_id = p_company), 0)
    - coalesce((
        select sum(public.assignment_post_pay(a))
        from public.assignments a
        where a.company_id = p_company
          and a.status in ('submitted', 'approved', 'posted')
          and a.base_paid_cents = 0
          and a.id is distinct from p_except
          and coalesce(a.publish_at, a.created_at) > now() - interval '30 days'
      ), 0)
  )::int;
$$;
revoke all on function public.company_post_funds(uuid, uuid) from public, anon, authenticated;

create or replace function public.require_budget_to_submit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_need int;
begin
  if new.status <> 'submitted' or (tg_op = 'UPDATE' and old.status is not distinct from 'submitted') then
    return new;
  end if;
  if exists (
    select 1 from public.company_members m
    where m.company_id = new.company_id and m.profile_id = new.creator_id
      and m.removed_at is null and m.role = 'company_admin') then
    return new;
  end if;
  v_need := public.assignment_post_pay(new);
  if v_need > 0 then
    -- One post at a time per company, so two cannot both take the last of the balance.
    perform 1 from public.company_billing b where b.company_id = new.company_id for update;
    if public.company_post_funds(new.company_id, new.id) < v_need then
      raise exception 'This campaign is out of budget' using hint = 'budget_empty';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists assignments_require_budget on public.assignments;
create trigger assignments_require_budget
  before insert or update of status on public.assignments
  for each row execute function public.require_budget_to_submit();

-- For the app: can the signed in person hand in a post at this company now?
create or replace function public.company_can_post(p_company uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_role text;
  v_need int;
begin
  select m.role into v_role from public.company_members m
  where m.company_id = p_company and m.profile_id = auth.uid() and m.removed_at is null;
  if v_role is null then
    return false;
  end if;
  if v_role = 'company_admin' then
    return true;
  end if;
  -- The dearest post type this person can make.
  select greatest(
    public.type_rate(r, 'video'), public.type_rate(r, 'slideshow'), public.type_rate(r, 'long_text'),
    public.type_rate(r, 'talking_head'), public.type_rate(r, 'green_screen'))
  into v_need
  from (select public.creator_pay_rates() || public.assignment_pay_rates(p_company, auth.uid()) as r) x;
  return v_need = 0 or public.company_post_funds(p_company) >= v_need;
end;
$$;
revoke all on function public.company_can_post(uuid) from public, anon;
grant execute on function public.company_can_post(uuid) to authenticated;

-- Inkbound AI: its founders and Daniel Guerrero create for free.
insert into public.company_unpaid_creators (company_id, full_name)
select c.id, n.full_name
from public.companies c
cross join (values ('Elan Romo'), ('Jacob Kubehl'), ('Jake Kubehl'), ('Daniel Guerrero')) as n (full_name)
where c.id = '2630cdbc-2ef5-47e4-8303-5e182e954090'
  and not exists (
    select 1 from public.company_unpaid_creators u
    where u.company_id = c.id and lower(u.full_name) = lower(n.full_name));

grant execute on function public.is_unpaid_creator(uuid, uuid) to service_role;
grant execute on function public.assignment_post_pay(public.assignments) to service_role;
grant execute on function public.company_post_funds(uuid, uuid) to service_role;
