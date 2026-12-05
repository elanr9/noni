import { supabase } from './supabase';
import type { Database } from './types';

export type CreatorWallet =
  Database['public']['Tables']['creator_wallets']['Row'];
export type WalletLedgerRow =
  Database['public']['Tables']['wallet_ledger']['Row'];
export type Payout = Database['public']['Tables']['payouts']['Row'];

/**
 * The wallet columns the app may read. The rest (the Mercury recipient, invite
 * and onboarding link, the Stripe account) are server only, so asking for
 * every column is refused outright.
 */
const WALLET_COLUMNS =
  'id, company_id, creator_id, available_cents, pending_cents, payout_ready, payout_rail, mercury_invite_status, mercury_w9_status, mercury_invite_sent_at, mercury_onboarded_at';

type WalletRead = Pick<
  CreatorWallet,
  'id' | 'company_id' | 'creator_id' | 'available_cents' | 'pending_cents' | 'payout_ready' | 'payout_rail' | 'mercury_invite_status' | 'mercury_w9_status' | 'mercury_invite_sent_at' | 'mercury_onboarded_at'
>;

/** The server only columns read as empty, so the row keeps its full shape. */
function fullWallet(row: WalletRead): CreatorWallet {
  return { stripe_connect_account_id: null, mercury_recipient_id: null, mercury_invite_id: null, mercury_onboarding_url: null, mercury_invite_reminder_sent_at: null, ...row } as CreatorWallet;
}

export async function getOrCreateWallet(
  companyId: string,
  creatorId: string,
): Promise<CreatorWallet> {
  const read = () =>
    supabase
      .from('creator_wallets')
      .select(WALLET_COLUMNS)
      .eq('company_id', companyId)
      .eq('creator_id', creatorId)
      .maybeSingle();
  const { data: existing, error: readError } = await read();
  if (readError) throw readError;
  if (existing) return fullWallet(existing);

  const { error } = await supabase
    .from('creator_wallets')
    .insert({ company_id: companyId, creator_id: creatorId });
  // A failed insert is a race when the row is there now: another request created it.
  const { data: made, error: againError } = await read();
  if (againError || !made) throw error ?? againError ?? new Error('Could not open your wallet');
  return fullWallet(made);
}

export async function listLedger(
  companyId: string,
  creatorId: string,
  limit = 50,
): Promise<WalletLedgerRow[]> {
  const { data, error } = await supabase
    .from('wallet_ledger')
    .select('*')
    .eq('company_id', companyId)
    .eq('creator_id', creatorId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export function formatCents(cents: number): string {
  const dollars = cents / 100;
  return dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

export function ledgerKindLabel(kind: string): string {
  switch (kind) {
    case 'bounty_credit':
      return 'Post earnings';
    case 'streak_bonus':
      return 'Streak bonus';
    case 'payout_hold':
      return 'Cash out hold';
    case 'payout_paid':
      return 'Cash out paid';
    case 'payout_failed':
      return 'Cash out failed';
    case 'adjustment':
      return 'Adjustment';
    default:
      return kind;
  }
}
