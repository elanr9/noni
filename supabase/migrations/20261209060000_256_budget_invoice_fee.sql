-- 256: the card processing fee on a creator budget invoice.
--
-- A budget invoice now carries a 3% processing fee on top of the deposit.
-- A company's first deposit has no fee: Noni pays it. amount_cents stays
-- the deposit, which is what the balance is credited with; the company is
-- charged amount_cents + fee_cents.

alter table public.company_budget_invoices
  add column if not exists fee_cents int not null default 0,
  add column if not exists fee_waived boolean not null default false;

comment on column public.company_budget_invoices.fee_cents is
  'Processing fee charged on top of amount_cents. 0 on a first deposit.';
comment on column public.company_budget_invoices.fee_waived is
  'True when this was the company''s first deposit, so no fee was charged.';

-- Invoices sent before the fee existed carried none. The only one so far
-- was a first deposit, so it reads as waived.
update public.company_budget_invoices
set fee_waived = true
where status in ('open', 'billing', 'paid') and fee_cents = 0;
