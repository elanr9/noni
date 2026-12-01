-- 196: a paid budget invoice credits the balance in one step.
--
-- The web Stripe webhook used to write the ledger row, read the balance and
-- write it back as three calls. A failure between them lost the credit for
-- good (the retry found the ledger row and stopped), and a creator payment
-- landing between the read and the write was overwritten. This does all of
-- it under the same row lock pay_assignment takes.
--
-- Returns false when that Stripe invoice was credited already.

create or replace function public.credit_company_balance(
  p_company uuid,
  p_cents int,
  p_kind text,
  p_invoice text default null
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_cents is null or p_cents <= 0 then
    raise exception 'credit must be positive';
  end if;

  insert into public.company_billing (company_id) values (p_company)
  on conflict (company_id) do nothing;
  perform 1 from public.company_billing where company_id = p_company for update;

  begin
    insert into public.company_credit_ledger (company_id, kind, amount_cents, stripe_invoice_id)
    values (p_company, p_kind, p_cents, p_invoice);
  exception when unique_violation then
    return false;
  end;

  update public.company_billing
  set credit_balance_cents = credit_balance_cents + p_cents, updated_at = now()
  where company_id = p_company;
  return true;
end;
$$;

revoke all on function public.credit_company_balance(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.credit_company_balance(uuid, int, text, text) to service_role;
