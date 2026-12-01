-- The monthly AI spend cap. Every paid model call writes an ai_runs row with
-- its cost; before a call runs, the edge functions ask company_ai_spend() and
-- refuse the call once the company's month (New York time) has reached its
-- cap (supabase/functions/_shared/ai/spend.ts).
--
-- The cap is $10 for every company. A row in company_ai_caps gives one company
-- another figure. It is its own table, not a column on companies, because
-- company admins can update their companies row; nothing but the service role
-- reads or writes this one.

create table if not exists public.company_ai_caps (
  company_id uuid primary key references public.companies on delete cascade,
  cap_usd numeric(10, 2) not null check (cap_usd >= 0),
  note text,
  updated_at timestamptz not null default now()
);

-- Service role only: no policies.
alter table public.company_ai_caps enable row level security;
revoke all on public.company_ai_caps from anon, authenticated;

create or replace function public.company_ai_spend(p_company uuid)
returns table (spent numeric, cap numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((
      select sum(r.cost_usd)
      from public.ai_runs r
      where r.company_id = p_company
        and r.created_at >= date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York'
    ), 0)::numeric,
    coalesce((select c.cap_usd from public.company_ai_caps c where c.company_id = p_company), 10)::numeric;
$$;

revoke all on function public.company_ai_spend(uuid) from public, anon, authenticated;
grant execute on function public.company_ai_spend(uuid) to service_role;

comment on column public.ai_runs.cost_usd is
  'What the call counts for against the monthly AI cap: tokens at the price table in _shared/ai/spend.ts (an unknown model at the dearest rate) plus web search fees.';
