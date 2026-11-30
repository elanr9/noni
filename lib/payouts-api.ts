/**
 * The creator's own payouts (Earnings tab): the wallet balance that may be
 * paid out, what is still clearing, and the payout history. Payout rails run
 * through the wallet row (Mercury onboarding URL, payout_ready).
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';
import { getOrCreateWallet, type CreatorWallet } from './wallet-api';

/**
 * One payout to the creator's bank, from either rail: Mercury (mercury_payouts,
 * current) or the old Stripe rail (payouts). completed_at is set once the
 * money has landed.
 */
export type Payout = {
  id: string;
  amount_cents: number;
  status: string;
  created_at: string | null;
  completed_at: string | null;
};
export type PayoutStatus = 'paid' | 'on_the_way' | 'failed';

export type PayoutSummary = {
  wallet: CreatorWallet;
  payouts: Payout[];
  /** Completed payouts, cents, all time. */
  paidCents: number;
};

export function payoutStatus(p: Payout): PayoutStatus {
  if (p.completed_at || p.status === 'completed' || p.status === 'paid') return 'paid';
  if (p.status === 'failed') return 'failed';
  return 'on_the_way';
}

export function payoutStatusLabel(s: PayoutStatus): string {
  return s === 'paid' ? 'Paid' : s === 'failed' ? 'Failed' : 'On the way';
}

/** "Not set up", "Setting up" or "Ready": where the creator's payout account stands. */
export function payoutSetupLabel(w: CreatorWallet): 'Not set up' | 'Setting up' | 'Ready' {
  if (w.payout_ready) return 'Ready';
  if (w.mercury_onboarding_url || w.mercury_invite_sent_at) return 'Setting up';
  return 'Not set up';
}

export async function listPayouts(companyId: string, creatorId: string, limit = 50): Promise<Payout[]> {
  const [mercury, stripe] = await Promise.all([
    supabase
      .from('mercury_payouts')
      .select('id, amount_cents, status, created_at, settled_at')
      .eq('company_id', companyId)
      .eq('creator_id', creatorId)
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase
      .from('payouts')
      .select('id, amount_cents, status, created_at, completed_at')
      .eq('company_id', companyId)
      .eq('creator_id', creatorId)
      .order('created_at', { ascending: false })
      .limit(limit),
  ]);
  if (mercury.error) throw mercury.error;
  if (stripe.error) throw stripe.error;
  const rows: Payout[] = [
    // Mercury: 'sent' + settled_at is money in the bank; 'reversed' came back.
    ...(mercury.data ?? []).map((m) => ({
      id: m.id,
      amount_cents: m.amount_cents,
      status: m.status === 'reversed' ? 'failed' : m.status,
      created_at: m.created_at,
      completed_at: m.status === 'sent' ? m.settled_at : null,
    })),
    ...(stripe.data ?? []).map((p) => ({
      id: p.id,
      amount_cents: p.amount_cents,
      status: p.status,
      created_at: p.created_at,
      completed_at: p.completed_at,
    })),
  ];
  rows.sort((x, y) => (y.created_at ?? '').localeCompare(x.created_at ?? ''));
  return rows.slice(0, limit);
}

export async function loadPayoutSummary(companyId: string, creatorId: string): Promise<PayoutSummary> {
  const [wallet, payouts] = await Promise.all([getOrCreateWallet(companyId, creatorId), listPayouts(companyId, creatorId)]);
  const paidCents = payouts.filter((p) => payoutStatus(p) === 'paid').reduce((n, p) => n + p.amount_cents, 0);
  return { wallet, payouts, paidCents };
}

/** One summary over several companies: balances added, payouts side by side, ready only when every wallet is. */
export async function loadPayoutSummaryAll(companyIds: string[], creatorId: string): Promise<PayoutSummary | null> {
  if (companyIds.length === 0) return null;
  if (companyIds.length === 1) return loadPayoutSummary(companyIds[0], creatorId);
  const parts = await Promise.all(companyIds.map((id) => loadPayoutSummary(id, creatorId)));
  const first = parts[0].wallet;
  const wallet: CreatorWallet = {
    ...first,
    available_cents: parts.reduce((n, p) => n + p.wallet.available_cents, 0),
    pending_cents: parts.reduce((n, p) => n + p.wallet.pending_cents, 0),
    payout_ready: parts.every((p) => p.wallet.payout_ready),
    mercury_onboarding_url: parts.find((p) => p.wallet.mercury_onboarding_url)?.wallet.mercury_onboarding_url ?? null,
    mercury_invite_sent_at: parts.find((p) => p.wallet.mercury_invite_sent_at)?.wallet.mercury_invite_sent_at ?? null,
  };
  const payouts = parts.flatMap((p) => p.payouts).sort((x, y) => (y.created_at ?? '').localeCompare(x.created_at ?? ''));
  return { wallet, payouts, paidCents: parts.reduce((n, p) => n + p.paidCents, 0) };
}

/** Completed payouts whose day falls in [from, to), cents. */
export function paidBetween(payouts: Payout[], from: Date, to: Date): number {
  return payouts.reduce((n, p) => {
    if (payoutStatus(p) !== 'paid') return n;
    const at = new Date(p.completed_at ?? p.created_at ?? 0);
    return at >= from && at < to ? n + p.amount_cents : n;
  }, 0);
}

type PayoutSetupResponse = { success?: boolean; already_set_up?: boolean; ready?: boolean; message?: string; error?: string; code?: string };

/** Why bank setup did not start: no campaign yet, legal details missing, or the bank side is down. */
export type PayoutSetupCode = 'no_campaign' | 'legal_required' | 'unavailable' | 'rejected';

export class PayoutSetupError extends Error {
  readonly code: PayoutSetupCode | null;
  constructor(message: string, code?: string | null) {
    super(message);
    this.name = 'PayoutSetupError';
    this.code = code === 'no_campaign' || code === 'legal_required' || code === 'unavailable' || code === 'rejected' ? code : null;
  }
}

async function invokePayoutFunction(name: 'mercury-create-invite' | 'mercury-verify-onboarding', payload: Record<string, unknown> = {}): Promise<PayoutSetupResponse> {
  const { data, error } = await supabase.functions.invoke(name, { body: payload });
  if (!error) return (data ?? {}) as PayoutSetupResponse;
  if (error instanceof FunctionsHttpError) {
    const body = (await (error.context as Response).json().catch(() => null)) as PayoutSetupResponse | null;
    // verify-onboarding answers "start setup first" as a 400 with a message.
    if (body?.message && !body.error) return body;
    throw new PayoutSetupError(body?.error ?? body?.message ?? 'Bank setup is down. Try again soon.', body?.code);
  }
  throw new PayoutSetupError('Could not reach Noni. Check your connection.');
}

/**
 * Starts bank setup: Mercury emails the creator a secure link to add their
 * bank and tax details. Safe to call again; it sends a fresh link. One setup
 * covers every company the creator works with.
 * Resolves with whether the creator is already set up.
 */
export async function startPayoutSetup(): Promise<{ alreadySetUp: boolean }> {
  const res = await invokePayoutFunction('mercury-create-invite');
  return { alreadySetUp: res.already_set_up === true };
}

/**
 * A bank that is already set up is carried to a company joined since. Never
 * starts a setup and never sends an email. Resolves true when that happened.
 */
export async function carryPayoutSetup(): Promise<boolean> {
  const res = await invokePayoutFunction('mercury-create-invite', { reuse_only: true });
  return res.already_set_up === true;
}

/** After the creator finishes Mercury's form: confirms it and marks them payable. */
export async function checkPayoutSetup(): Promise<{ ready: boolean; message: string }> {
  const res = await invokePayoutFunction('mercury-verify-onboarding');
  return {
    ready: res.ready === true,
    message: res.message ?? (res.ready ? "You're all set. Payouts run Sunday evenings." : 'Not finished yet.'),
  };
}
