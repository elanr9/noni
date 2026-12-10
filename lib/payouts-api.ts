/**
 * The creator's own payouts (Earnings tab): the wallet balance that may be
 * paid out, what is still clearing, and the payout history. Payout rails run
 * through the wallet row (invite sent, payout_ready); the onboarding link
 * itself is server only and never read here.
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
  if (w.mercury_invite_sent_at) return 'Setting up';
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

/** Where the person's one bank setup stands, whatever companies they create for. */
export type BankSetup = 'todo' | 'in_review' | 'done';

/** A bank is only asked for, or offered, once there is this much to send to it (owner 2026-12-09). */
export const BANK_MIN_CENTS = 1000;

/** Whether Connect bank is on show: always once setup has started or is done, else only with BANK_MIN_CENTS in the balance. */
export function bankOffered(started: boolean, availableCents: number): boolean {
  return started || availableCents >= BANK_MIN_CENTS;
}

/** The person's own bank setup row (creator_bank_setup, migration 193), as the app may read it. */
export type PersonBank = { payout_ready: boolean; mercury_invite_sent_at: string | null };

type PersonBankDb = {
  from(table: 'creator_bank_setup'): {
    select(columns: string): {
      eq(column: 'creator_id', value: string): { maybeSingle(): PromiseLike<{ data: PersonBank | null; error: { code?: string; message?: string } | null }> };
    };
  };
};

/** The person's row, or null when there is none. A table that is not there yet reads as no row. */
export async function loadPersonBank(creatorId: string): Promise<PersonBank | null> {
  const { data, error } = await (supabase as unknown as PersonBankDb)
    .from('creator_bank_setup')
    .select('payout_ready, mercury_invite_sent_at')
    .eq('creator_id', creatorId)
    .maybeSingle();
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '')) return null;
    throw new Error(error.message ?? 'Could not load bank setup');
  }
  return data ?? null;
}

/** Done when the person's row or any wallet is ready, in review while a link is out, else to do. */
export async function loadBankSetup(creatorId: string): Promise<BankSetup> {
  const [person, wallets] = await Promise.all([
    loadPersonBank(creatorId),
    supabase.from('creator_wallets').select('payout_ready, mercury_invite_sent_at').eq('creator_id', creatorId),
  ]);
  if (wallets.error) throw wallets.error;
  const rows = wallets.data ?? [];
  if (person?.payout_ready || rows.some((w) => w.payout_ready)) return 'done';
  if (person?.mercury_invite_sent_at || rows.some((w) => !!w.mercury_invite_sent_at)) return 'in_review';
  return 'todo';
}

type PayoutSetupResponse = { success?: boolean; already_set_up?: boolean; ready?: boolean; message?: string; error?: string; code?: string };

/** Why bank setup did not start: legal details missing, or the bank side is down. */
export type PayoutSetupCode = 'legal_required' | 'unavailable' | 'rejected';

export class PayoutSetupError extends Error {
  readonly code: PayoutSetupCode | null;
  constructor(message: string, code?: string | null) {
    super(message);
    this.name = 'PayoutSetupError';
    this.code = code === 'legal_required' || code === 'unavailable' || code === 'rejected' ? code : null;
  }
}

/**
 * Replaces a connected bank: a fresh secure link is emailed and payouts wait
 * until the new form is done. Resolves false when there is no real bank to
 * change (a test setup).
 */
export async function changePayoutBank(): Promise<boolean> {
  const res = await invokePayoutFunction('mercury-create-invite', { change: true });
  return res.already_set_up !== true;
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
 * covers every company the creator works with, and needs none of them yet.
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

/** Why a cash out did not go through. `nothing`: no balance yet. `no_bank`: no bank connected. `checking`: sent, not confirmed yet. */
export type CashOutCode = 'nothing' | 'no_bank' | 'checking' | 'unavailable';

export class CashOutError extends Error {
  readonly code: CashOutCode;
  constructor(message: string, code?: string | null) {
    super(message);
    this.name = 'CashOutError';
    this.code = code === 'nothing' || code === 'no_bank' || code === 'checking' ? code : 'unavailable';
  }
}

/**
 * Sends the creator's balance in these companies to their bank now
 * (creator-cash-out); the Sunday run still pays whatever is earned after.
 * Resolves with the cents sent.
 */
export async function cashOut(companyIds: string[]): Promise<number> {
  // A bank connected before a campaign was joined is carried to it first, so its balance can go too.
  await carryPayoutSetup().catch(() => false);
  const { data, error } = await supabase.functions.invoke('creator-cash-out', { body: { company_ids: companyIds } });
  if (!error) {
    const cents = Number((data as { paid_cents?: unknown } | null)?.paid_cents ?? 0);
    if (cents > 0) return cents;
    throw new CashOutError('Cash out is down. Try again soon.');
  }
  if (error instanceof FunctionsHttpError) {
    const body = (await (error.context as Response).json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new CashOutError(body?.error ?? 'Cash out is down. Try again soon.', body?.code);
  }
  throw new CashOutError('Could not reach Noni. Check your connection.');
}
