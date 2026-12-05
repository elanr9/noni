/** The creator's own earnings figures for Home (money is shown to creators, never on the admin app). */
import { supabase } from './supabase';
import { sunday } from './v2-format';

/** Cents credited to the creator's wallet in this company this week (from Sunday, as the week on Home runs). */
export async function earnedThisWeek(companyId: string, creatorId: string): Promise<number> {
  const { data, error } = await supabase
    .from('wallet_ledger')
    .select('amount_cents')
    .eq('company_id', companyId)
    .eq('creator_id', creatorId)
    .gt('amount_cents', 0)
    .gte('created_at', sunday(new Date()).toISOString());
  if (error) throw error;
  return (data ?? []).reduce((n, r) => n + r.amount_cents, 0);
}
