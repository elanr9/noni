// A company whose creator budget is used up cannot take new posts (migration
// 238: the database refuses the hand in). The creator is told, and one tap
// emails the company's admins and Noni to refill it (budget-reminder).

import { dialog } from '../components/v2/Dialog';

import { supabase } from './supabase';

/** The database's refusal when the budget cannot pay for the post. */
export function isBudgetError(e: unknown): boolean {
  const message = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  return /out of budget/i.test(message);
}

async function remind(companyId: string): Promise<void> {
  const { error } = await supabase.functions.invoke('budget-reminder', { body: { company_id: companyId } });
  dialog.alert(error ? 'That did not send' : 'Reminder sent');
}

/** Tells the creator why the post did not go, with the reminder one tap away. */
export async function budgetBlocked(companyId: string): Promise<void> {
  const { data } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle();
  const name = (data?.name as string | undefined)?.trim() || 'This campaign';
  dialog.alert('Out of budget', `${name} has to refill before you can post. Your post is saved.`, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Send reminder', onPress: () => void remind(companyId) },
  ]);
}
