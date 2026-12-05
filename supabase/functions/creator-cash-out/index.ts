// Cash out: the creator sends their own balance to their bank now, instead of
// waiting for the Sunday run.
//
// It is the same send as mercury-weekly-payouts (payCreator: claim, hold, move,
// send), for the caller's own wallets only. Nothing here can pay anyone else,
// and the amount is never taken from the request: it is the wallet's available
// balance, checked against the ledger before any money moves.
//
// One cash out per ledger state: the idempotency key names the newest ledger
// row, so a double tap or a retry collides on mercury_payouts' unique index.
// A cash out that went through writes a hold row, so the next one gets a new
// key. The Sunday run still pays whatever is left.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { etParts } from '../_shared/et-window.ts';
import { mercuryAccountId } from '../_shared/mercury.ts';
import { payCreator, type PayWallet } from '../_shared/mercury-pay.ts';
import { payoutCaller } from '../_shared/payout-caller.ts';

/** Under a dollar waits for the Sunday run. */
const MIN_CENTS = 100;

function payoutsArmed(): boolean {
  return Deno.env.get('MERCURY_PAYOUTS_ENABLED') === 'true';
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;

  try {
    const admin = adminClient();
    const caller = await payoutCaller(req, admin);
    if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
    // The app cashes out the campaign on screen; with no list, every campaign. Only the caller's own ever count.
    const body = (await req.json().catch(() => ({}))) as { company_ids?: unknown };
    const asked = Array.isArray(body.company_ids) ? body.company_ids.filter((x): x is string => typeof x === 'string') : null;
    const companyIds = asked ? caller.companyIds.filter((id) => asked.includes(id)) : caller.companyIds;
    if (companyIds.length === 0) {
      return jsonResponse({ error: 'Nothing to cash out yet.', code: 'nothing' }, 400);
    }

    const { data: rows, error: walletsError } = await admin
      .from('creator_wallets')
      .select('id, company_id, creator_id, available_cents, pending_cents, mercury_recipient_id, payout_ready, payout_rail')
      .eq('creator_id', caller.userId)
      .in('company_id', companyIds)
      .gt('available_cents', 0);
    if (walletsError) throw walletsError;

    const withMoney = rows ?? [];
    const total = withMoney.reduce((n, w) => n + (w.available_cents as number), 0);
    if (total < MIN_CENTS) {
      return jsonResponse({ error: 'Nothing to cash out yet.', code: 'nothing' }, 400);
    }
    // A placeholder recipient (the creator's own id, from old test setups) is not a bank.
    const payable = withMoney.filter(
      (w) =>
        w.payout_ready === true &&
        w.payout_rail === 'mercury' &&
        !!w.mercury_recipient_id &&
        w.mercury_recipient_id !== caller.userId,
    ) as (PayWallet & { payout_ready: boolean; payout_rail: string })[];
    if (payable.length === 0) {
      return jsonResponse({ error: 'Connect your bank first.', code: 'no_bank' }, 400);
    }

    const today = etParts().date;
    const armed = payoutsArmed();
    let paidCents = 0;
    let unsure = false;
    const problems: string[] = [];

    for (const w of payable) {
      const { data: company, error: companyError } = await admin
        .from('companies')
        .select('payout_test_mode')
        .eq('id', w.company_id)
        .maybeSingle();
      if (companyError) throw companyError;
      const testMode = company?.payout_test_mode === true;
      // The same kill switch as the Sunday run: real money only moves when it is armed.
      if (!testMode && !armed) {
        problems.push(`${w.company_id}: payouts are not armed`);
        continue;
      }

      const { data: last, error: lastError } = await admin
        .from('wallet_ledger')
        .select('id')
        .eq('company_id', w.company_id)
        .eq('creator_id', w.creator_id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastError) throw lastError;
      if (!last) {
        problems.push(`${w.company_id}: balance with no ledger`);
        continue;
      }

      const wallet: PayWallet = {
        id: w.id,
        company_id: w.company_id,
        creator_id: w.creator_id,
        available_cents: w.available_cents,
        pending_cents: w.pending_cents,
        mercury_recipient_id: w.mercury_recipient_id,
      };
      try {
        const result = await payCreator(
          admin,
          wallet,
          testMode ? 'test' : mercuryAccountId(),
          today,
          today,
          testMode,
          { key: `cashout:${last.id}` },
        );
        if (result.outcome === 'sent') paidCents += wallet.available_cents;
        else if (result.outcome === 'unknown') {
          unsure = true;
          problems.push(`${w.company_id}: ${result.reason}`);
        } else problems.push(`${w.company_id}: ${result.reason}`);
      } catch (e) {
        problems.push(`${w.company_id}: ${e instanceof Error ? e.message : 'cash out failed'}`);
      }
    }

    if (problems.length) console.error('creator-cash-out', caller.userId, problems.join('; '));
    if (paidCents > 0) return jsonResponse({ success: true, paid_cents: paidCents });
    // Mercury did not answer: the money is held, and a person checks it before anything else is sent.
    if (unsure) {
      return jsonResponse({ error: 'Noni is checking this cash out. Nothing is lost.', code: 'checking' }, 502);
    }
    return jsonResponse({ error: 'Cash out is down. Try again soon.', code: 'unavailable' }, 503);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'creator-cash-out failed';
    console.error('creator-cash-out', message);
    return jsonResponse({ error: 'Cash out is down. Try again soon.', code: 'unavailable' }, 500);
  }
});
