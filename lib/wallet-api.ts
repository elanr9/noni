import { supabase } from './supabase';
import type { Database } from './types';

type WalletRow = Database['public']['Tables']['creator_wallets']['Row'];

// The columns the app may read (migration 218 grants SELECT per column). The
// onboarding link and the Mercury/Stripe ids are server only, so select('*')
// on creator_wallets is refused.
const WALLET_COLUMNS =
  'id, company_id, creator_id, available_cents, pending_cents, payout_ready, payout_rail, mercury_invite_status, mercury_invite_sent_at, mercury_onboarded_at, mercury_w9_status';

export type CreatorWallet = Pick<
  WalletRow,
  | 'id'
  | 'company_id'
  | 'creator_id'
  | 'available_cents'
  | 'pending_cents'
  | 'payout_ready'
  | 'payout_rail'
  | 'mercury_invite_status'
  | 'mercury_invite_sent_at'
  | 'mercury_onboarded_at'
  | 'mercury_w9_status'
>;
export type WalletLedgerRow =
  Database['public']['Tables']['wallet_ledger']['Row'];
export type Payout = Database['public']['Tables']['payouts']['Row'];

export async function getOrCreateWallet(
  companyId: string,
  creatorId: string,
): Promise<CreatorWallet> {
  const { data: existing, error: readError } = await supabase
    .from('creator_wallets')
    .select(WALLET_COLUMNS)
    .eq('company_id', companyId)
    .eq('creator_id', creatorId)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return existing;

  const { data, error } = await supabase
    .from('creator_wallets')
    .insert({ company_id: companyId, creator_id: creatorId })
    .select(WALLET_COLUMNS)
    .single();
  if (error) {
    // Race: another request created it.
    const { data: again, error: againError } = await supabase
      .from('creator_wallets')
      .select(WALLET_COLUMNS)
      .eq('company_id', companyId)
      .eq('creator_id', creatorId)
      .single();
    if (againError) throw error;
    return again;
  }
  return data;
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
