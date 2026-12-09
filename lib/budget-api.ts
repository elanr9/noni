// A company's creator budget, for Analytics > Budget (migration 249): the
// monthly budget, what is left to pay posts with, and the next refill. Null
// when it cannot be read (not a manager, or the function is not there yet).
import { useEffect, useState } from 'react';

import { supabase } from './supabase';

export type BudgetSummary = {
  monthlyCents: number;
  weeklyCents: number;
  leftCents: number;
  nextInvoiceAt: Date | null;
};

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

export async function fetchBudget(companyId: string): Promise<BudgetSummary | null> {
  const { data, error } = await (supabase.rpc as unknown as Rpc)('company_budget_summary', { p_company: companyId });
  if (error || !data || typeof data !== 'object') return null;
  const d = data as { monthly_cents?: unknown; weekly_cents?: unknown; left_cents?: unknown; next_invoice_at?: unknown };
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const at = typeof d.next_invoice_at === 'string' ? new Date(d.next_invoice_at) : null;
  return {
    monthlyCents: num(d.monthly_cents),
    weeklyCents: num(d.weekly_cents),
    leftCents: num(d.left_cents),
    nextInvoiceAt: at && !Number.isNaN(at.getTime()) ? at : null,
  };
}

/** Reads the budget for a company, again whenever `stamp` changes (a pull to refresh). */
export function useBudget(companyId: string | null | undefined, stamp: unknown = 0): BudgetSummary | null {
  const [budget, setBudget] = useState<BudgetSummary | null>(null);
  useEffect(() => {
    if (!companyId) {
      setBudget(null);
      return;
    }
    let live = true;
    void fetchBudget(companyId)
      .catch(() => null)
      .then((b) => {
        if (live) setBudget(b);
      });
    return () => {
      live = false;
    };
  }, [companyId, stamp]);
  return budget;
}
