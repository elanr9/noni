// Sending one creator's balance to their bank over Mercury: the one send path,
// shared by the Sunday run (mercury-weekly-payouts) and a cash out the creator
// asks for (creator-cash-out).
//
// Ledger model (invariant: sum(wallet_ledger.amount_cents) == available_cents):
//   send      payout_hold -amount, available -= amount, pending += amount
//   settled   webhook clears pending. NO second ledger row: the hold was the
//             debit.
//   failed    webhook writes payout_failed +amount and restores available.

import { adminClient } from './wp8.ts';
import {
  callProxy,
  centsToDollars,
  computeIdempotencyKey,
  MercuryProxyError,
  type MercuryTransaction,
} from './mercury.ts';

export type PayWallet = {
  id: string;
  company_id: string;
  creator_id: string;
  available_cents: number;
  pending_cents: number;
  mercury_recipient_id: string | null;
};

export type PayResult =
  | { outcome: 'sent'; transactionId: string }
  | { outcome: 'rejected'; reason: string }
  | { outcome: 'unknown'; reason: string }
  | { outcome: 'skipped'; reason: string };

/**
 * A payout the creator asked for themselves (creator-cash-out), outside the
 * Sunday run. `key` stands in for the week in the idempotency key: it names
 * the wallet's ledger as it stood when they asked, so a double tap or a retry
 * collides on the unique index, and a later cash out (new ledger rows since)
 * gets a key of its own.
 */
export type CashOut = { key: string };

/**
 * Pay one creator.
 *
 * The mercury_payouts row and the hold are written BEFORE Mercury is called.
 * Mercury has no cancel endpoint and no way to look a payment up by idempotency
 * key, so a crash between "called" and "recorded" must never be able to look
 * like "not yet sent" — otherwise the next run pays again.
 */
export async function payCreator(
  admin: ReturnType<typeof adminClient>,
  wallet: PayWallet,
  accountId: string,
  periodStart: string,
  periodEnd: string,
  testMode = false,
  cashOut: CashOut | null = null,
): Promise<PayResult> {
  const amountCents = wallet.available_cents;

  // Never send a balance the ledger cannot account for. Every cent in
  // available_cents has a ledger row behind it (pay credits in, holds out), so
  // a mismatch means the wallet was changed some other way. It is left unpaid
  // and reported on the run for a person to look at.
  const { data: ledgerCents, error: ledgerError } = await admin.rpc('wallet_ledger_balance', {
    p_company: wallet.company_id,
    p_creator: wallet.creator_id,
  });
  if (ledgerError) throw ledgerError;
  if (Number(ledgerCents) !== amountCents) {
    return {
      outcome: 'rejected',
      reason: `balance ${amountCents} does not match ledger ${ledgerCents}; not paid`,
    };
  }

  // A test company can be paid out more than once a day from ops, so its key
  // carries the run time; real payouts stay one per creator per week.
  const idempotencyKey = await computeIdempotencyKey(
    wallet.creator_id,
    wallet.company_id,
    cashOut ? cashOut.key : testMode ? `${periodEnd}-test-${Date.now()}` : periodEnd,
  );

  // 1. Claim the payout. The unique index on idempotency_key is the real
  //    guard: a concurrent or retried run collides here, before money moves.
  const { data: payout, error: payoutError } = await admin
    .from('mercury_payouts')
    .insert({
      company_id: wallet.company_id,
      creator_id: wallet.creator_id,
      amount_cents: amountCents,
      idempotency_key: idempotencyKey,
      status: 'scheduled',
      period_start: periodStart,
      period_end: periodEnd,
    })
    .select('id')
    .single();
  if (payoutError) {
    if (payoutError.code === '23505') {
      return { outcome: 'skipped', reason: 'already attempted for this period' };
    }
    throw payoutError;
  }

  // 2. Hold: the single debit against available_cents.
  const { error: holdError } = await admin.from('wallet_ledger').insert({
    company_id: wallet.company_id,
    creator_id: wallet.creator_id,
    kind: 'payout_hold',
    amount_cents: -amountCents,
    mercury_payout_id: payout.id,
    note: cashOut ? `Mercury payout hold for cash out on ${periodEnd}` : `Mercury payout hold for week ending ${periodEnd}`,
  });
  if (holdError) {
    await admin.from('mercury_payouts').delete().eq('id', payout.id);
    throw holdError;
  }

  // 3. Move the money out of available. Optimistic on available_cents so a
  //    concurrent credit cannot be silently overwritten.
  const { data: held, error: balError } = await admin
    .from('creator_wallets')
    .update({
      available_cents: wallet.available_cents - amountCents,
      pending_cents: wallet.pending_cents + amountCents,
    })
    .eq('id', wallet.id)
    .eq('available_cents', wallet.available_cents)
    .select('id');
  if (balError) throw balError;
  if (!held?.length) {
    // Nothing was sent, so unwind completely rather than leaving a phantom hold.
    await admin.from('wallet_ledger').delete().eq('mercury_payout_id', payout.id);
    await admin.from('mercury_payouts').delete().eq('id', payout.id);
    return { outcome: 'skipped', reason: 'balance changed mid-run' };
  }

  // 4t. Test company (migration 146): no money moves. Record the payout as
  //     sent and settled at once, the same end state the webhook writes for a
  //     real ACH that cleared.
  if (testMode) {
    const now = new Date().toISOString();
    const { error: settleError } = await admin.rpc('wallet_move', {
      p_wallet: wallet.id,
      p_available: 0,
      p_pending: -amountCents,
    });
    if (settleError) throw settleError;
    const { error: testError } = await admin
      .from('mercury_payouts')
      .update({
        status: 'sent',
        mercury_transaction_id: `test_${payout.id}`,
        sent_at: now,
        settled_at: now,
        failure_reason: null,
      })
      .eq('id', payout.id);
    if (testError) throw testError;
    return { outcome: 'sent', transactionId: `test_${payout.id}` };
  }

  // 4. Send.
  let txn: MercuryTransaction;
  try {
    txn = await callProxy<MercuryTransaction>('/send-money', 'POST', {
      accountId,
      recipientId: wallet.mercury_recipient_id,
      amount: centsToDollars(amountCents),
      idempotencyKey,
      paymentMethod: 'ach',
      externalMemo: 'Noni creator payout',
      note: cashOut ? `Cash out ${periodEnd}` : `Week ending ${periodEnd}`,
    });
  } catch (e) {
    const reason = e instanceof Error ? e.message : 'send failed';

    // A 4xx is Mercury refusing the request outright — nothing moved, so it is
    // safe to reverse the hold and hand the money back.
    if (e instanceof MercuryProxyError && e.isClientError) {
      await admin.from('wallet_ledger').insert({
        company_id: wallet.company_id,
        creator_id: wallet.creator_id,
        kind: 'payout_failed',
        amount_cents: amountCents,
        mercury_payout_id: payout.id,
        note: reason.slice(0, 500),
      });
      // Relative, so pay credited since the hold is kept.
      await admin.rpc('wallet_move', {
        p_wallet: wallet.id,
        p_available: amountCents,
        p_pending: -amountCents,
      });
      await admin
        .from('mercury_payouts')
        .update({ status: 'failed', failure_reason: reason.slice(0, 500) })
        .eq('id', payout.id);
      return { outcome: 'rejected', reason };
    }

    // Timeout, 502, proxy down: we do NOT know whether Mercury accepted it.
    // Leave the hold in place — that is what stops next week's run from paying
    // the same money again — and leave the row 'scheduled' so it surfaces in
    // mercury_payouts_unsettled_idx for a human to reconcile against the
    // Mercury dashboard. Reversing here would risk paying twice.
    await admin
      .from('mercury_payouts')
      .update({ failure_reason: `UNRESOLVED — verify in Mercury before acting: ${reason}`.slice(0, 500) })
      .eq('id', payout.id);
    return { outcome: 'unknown', reason };
  }

  // 5. Accepted. Mercury reports 'pending' for an ACH in flight; our local
  //    equivalent is 'sending' until the webhook says otherwise.
  const { error: updError } = await admin
    .from('mercury_payouts')
    .update({
      status: 'sending',
      mercury_transaction_id: txn.id,
      sent_at: new Date().toISOString(),
    })
    .eq('id', payout.id);
  if (updError) throw updError;

  return { outcome: 'sent', transactionId: txn.id };
}
