-- Analytics > Budget: what a company's managers see of its creator budget.
-- company_billing is readable only with manage_billing, so campaign managers
-- (who all see financials, owner 2026-12-07) read it through this function:
-- the monthly budget, what is left to pay posts with (the same number the
-- hand in gate uses, company_post_funds), and when the next refill invoice goes.
create or replace function public.company_budget_summary(p_company uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_row public.company_billing%rowtype;
begin
  if not public.is_manager_of(p_company) then
    return null;
  end if;
  select * into v_row from public.company_billing b where b.company_id = p_company;
  return jsonb_build_object(
    'monthly_cents', coalesce(v_row.monthly_budget_cents, 0),
    'weekly_cents', coalesce(v_row.weekly_budget_cents, 0),
    'left_cents', greatest(public.company_post_funds(p_company), 0),
    'next_invoice_at', v_row.budget_next_invoice_at
  );
end;
$$;
revoke all on function public.company_budget_summary(uuid) from public, anon;
grant execute on function public.company_budget_summary(uuid) to authenticated;
