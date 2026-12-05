// Sunday 20:00 America/New_York — the Mercury payout run.
//
// Replaces weekly-payouts (Stripe) for creators on payout_rail='mercury'.
// Cron fires hourly; this gates on the Eastern window so the schedule survives
// daylight saving without edits.
//
// Ledger model (invariant: sum(wallet_ledger.amount_cents) == available_cents):
//   send      payout_hold -amount, available -= amount, pending += amount
//   settled   webhook clears pending. NO second ledger row — the hold was the
//             debit. A payout_paid -amount here would double-debit the creator,
//             which is exactly the drift the Stripe rail has today.
//   failed    webhook writes payout_failed +amount and restores available.

import {
  adminClient,
  authenticate,
  handleCors,
  jsonResponse,
} from '../_shared/wp8.ts';
import { formatCentsDollars } from '../_shared/credits.ts';
import { creatorRecipients, recipientsForProfiles, sendPush, sendPushWithPrefs } from '../_shared/push.ts';
import { sendMissedPayoutEmail } from '../_shared/mercury-emails.ts';
import { bankSetupDone, readBankSetup } from '../_shared/bank-setup.ts';
import { addDays, etParts, inEtWindow } from '../_shared/et-window.ts';
import { getCreatorEmail, mercuryAccountId } from '../_shared/mercury.ts';
import { payCreator, type PayWallet as Wallet } from '../_shared/mercury-pay.ts';

const PAYOUT_WEEKDAY = 'Sun';
const PAYOUT_HOUR = 20;

/**
 * Master kill switch, checked before anything is read or sent.
 *
 * Fails closed: only the exact string 'true' arms the run. Unset, 'false', or
 * any typo leaves it dormant, so the cron can be deployed and left in place
 * while the rail is still being validated. Flipping this is the single action
 * that takes Noni live on Mercury — and the fastest way to stop it again.
 */
function payoutsArmed(): boolean {
  return Deno.env.get('MERCURY_PAYOUTS_ENABLED') === 'true';
}

/** A notice sent in the last 20 hours means this Sunday is covered (the cron fires twice in the hour). */
const MISSED_NOTICE_WINDOW_MS = 20 * 3_600_000;

/**
 * After the run: every creator with money waiting and no bank set up hears
 * that this week's payout went out without them. One push (and feed row) and
 * one email per person, the total across companies. Test companies pay on
 * paper, so their balances are left out.
 */
async function noticeMissedPayouts(admin: ReturnType<typeof adminClient>): Promise<Record<string, unknown>> {
  const { data: testRows, error: testError } = await admin
    .from('companies')
    .select('id')
    .eq('payout_test_mode', true);
  if (testError) throw testError;
  const testIds = new Set((testRows ?? []).map((r) => r.id as string));

  const { data: rows, error } = await admin
    .from('creator_wallets')
    .select('creator_id, company_id, available_cents')
    .or('payout_ready.is.null,payout_ready.eq.false')
    .gt('available_cents', 0);
  if (error) throw error;

  // Per person: the total waiting, and the company holding the most (the push is filed there).
  const waiting = new Map<string, { cents: number; companyId: string; top: number }>();
  for (const r of rows ?? []) {
    const companyId = r.company_id as string;
    if (testIds.has(companyId)) continue;
    const cents = Number(r.available_cents) || 0;
    const prev = waiting.get(r.creator_id as string);
    if (!prev) waiting.set(r.creator_id as string, { cents, companyId, top: cents });
    else {
      prev.cents += cents;
      if (cents > prev.top) Object.assign(prev, { companyId, top: cents });
    }
  }
  if (waiting.size === 0) return { notified: 0 };

  const since = new Date(Date.now() - MISSED_NOTICE_WINDOW_MS).toISOString();
  const { data: recent, error: recentError } = await admin
    .from('notifications')
    .select('profile_id')
    .eq('event', 'payout_missed')
    .gte('created_at', since)
    .in('profile_id', [...waiting.keys()]);
  if (recentError) throw recentError;
  const already = new Set((recent ?? []).map((r) => r.profile_id as string));

  let notified = 0;
  const failures: string[] = [];
  for (const [creatorId, w] of waiting) {
    if (already.has(creatorId)) continue;
    try {
      // Finished setup that has not reached this wallet yet: the hourly sweep carries it.
      if (bankSetupDone(await readBankSetup(admin, creatorId))) continue;
      const amount = formatCentsDollars(w.cents);
      // Money, so it ignores the earnings mute like a billing notice. The feed row is the weekly claim.
      await sendPush(admin, await recipientsForProfiles(admin, [creatorId]), {
        title: 'You missed a payout',
        body: `Connect your bank to get ${amount} next Sunday.`,
        data: {
          event: 'payout_missed',
          company_id: w.companyId,
          deep_link: `noni://creator/${w.companyId}/bank`,
          amount_cents: String(w.cents),
        },
      });
      notified += 1;
      try {
        const { data: profile } = await admin.from('profiles').select('full_name').eq('id', creatorId).maybeSingle();
        await sendMissedPayoutEmail(await getCreatorEmail(admin, creatorId), profile?.full_name ?? null, amount);
      } catch (e) {
        failures.push(`${creatorId} email: ${e instanceof Error ? e.message : 'failed'}`);
      }
    } catch (e) {
      failures.push(`${creatorId}: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }
  return { notified, ...(failures.length ? { failures } : {}) };
}

async function processCompany(
  admin: ReturnType<typeof adminClient>,
  companyId: string,
  accountId: string,
  periodStart: string,
  periodEnd: string,
  testMode = false,
  manual = false,
): Promise<Record<string, unknown>> {
  // One run per company per week; the unique (company_id, period_end) index
  // makes a duplicate hourly firing a no-op. An ops-run test payout skips the
  // claim so it can be repeated; the per-payout key still guards each send.
  if (testMode && manual) {
    return payWallets(admin, companyId, accountId, periodStart, periodEnd, null, true);
  }
  const { data: run, error: claimError } = await admin
    .from('company_payout_runs')
    .insert({
      company_id: companyId,
      period_start: periodStart,
      period_end: periodEnd,
      status: 'pending',
      charged_cents: 0,
      creators_paid: 0,
    })
    .select('id')
    .maybeSingle();
  if (claimError) {
    if (claimError.code === '23505') {
      return { company_id: companyId, skipped: true, reason: 'already claimed' };
    }
    throw claimError;
  }
  if (!run) return { company_id: companyId, skipped: true, reason: 'already claimed' };
  return payWallets(admin, companyId, accountId, periodStart, periodEnd, run.id as string, testMode);
}

async function payWallets(
  admin: ReturnType<typeof adminClient>,
  companyId: string,
  accountId: string,
  periodStart: string,
  periodEnd: string,
  runId: string | null,
  testMode: boolean,
): Promise<Record<string, unknown>> {
  const { data: wallets, error: walletsError } = await admin
    .from('creator_wallets')
    .select('id, company_id, creator_id, available_cents, pending_cents, mercury_recipient_id')
    .eq('company_id', companyId)
    .eq('payout_ready', true)
    .eq('payout_rail', 'mercury')
    .gt('available_cents', 0);
  if (walletsError) throw walletsError;

  const payable = ((wallets ?? []) as Wallet[]).filter((w) => {
    if (!w.mercury_recipient_id) {
      console.error(
        `mercury-weekly-payouts: wallet ${w.id} is payout_ready with no recipient id`,
      );
      return false;
    }
    return true;
  });

  let sentCents = 0;
  let creatorsPaid = 0;
  const rejected: string[] = [];
  const unresolved: string[] = [];
  const skipped: string[] = [];

  for (const wallet of payable) {
    try {
      const result = await payCreator(admin, wallet, accountId, periodStart, periodEnd, testMode);
      if (result.outcome === 'sent') {
        creatorsPaid += 1;
        sentCents += wallet.available_cents;
        // The money already moved: a failed push must never read as a failed payout.
        try {
          await sendPushWithPrefs(
            admin,
            await creatorRecipients(admin, wallet.creator_id, wallet.company_id),
            {
              title: 'You got paid!',
              body: `${formatCentsDollars(wallet.available_cents)} is on its way to your bank.`,
              data: {
                event: 'payout_sent',
                company_id: wallet.company_id,
                deep_link: `noni://creator/${wallet.company_id}/earnings`,
                amount_cents: String(wallet.available_cents),
              },
            },
          );
        } catch (e) {
          console.error(`payout push ${wallet.creator_id}:`, e);
        }
      } else if (result.outcome === 'rejected') {
        rejected.push(`${wallet.creator_id}: ${result.reason}`);
      } else if (result.outcome === 'unknown') {
        unresolved.push(`${wallet.creator_id}: ${result.reason}`);
      } else {
        skipped.push(`${wallet.creator_id}: ${result.reason}`);
      }
    } catch (e) {
      rejected.push(`${wallet.creator_id}: ${e instanceof Error ? e.message : 'payout failed'}`);
    }
  }

  const problems = [...rejected, ...unresolved];
  if (runId) {
    await admin
      .from('company_payout_runs')
      .update({
        status: problems.length && creatorsPaid === 0 ? 'failed' : 'transferred',
        charged_cents: sentCents,
        creators_paid: creatorsPaid,
        error: problems.length ? problems.join('; ').slice(0, 2000) : null,
      })
      .eq('id', runId);
  }

  return {
    company_id: companyId,
    run_id: runId,
    ...(testMode ? { test_mode: true } : {}),
    eligible: payable.length,
    creators_paid: creatorsPaid,
    sent_cents: sentCents,
    ...(rejected.length ? { rejected } : {}),
    ...(unresolved.length ? { needs_reconciliation: unresolved } : {}),
    ...(skipped.length ? { skipped } : {}),
  };
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);

    const body = (await req.json().catch(() => ({}))) as {
      force?: boolean;
      company_id?: string;
    };

    // Ops "Pay out now" on a test company (migration 146): the platform admin
    // may run one test company at any hour. Nothing else is open to a user.
    const manual = caller.kind === 'user';
    if (manual) {
      if (!caller.platformAdmin || !body.company_id) {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      const { data: c, error } = await admin
        .from('companies')
        .select('payout_test_mode')
        .eq('id', body.company_id)
        .maybeSingle();
      if (error) throw error;
      if (c?.payout_test_mode !== true) {
        return jsonResponse({ error: 'Only a test company can be paid out by hand.' }, 403);
      }
    }

    const et = etParts();
    if (!manual && body.force !== true && !inEtWindow(PAYOUT_WEEKDAY, PAYOUT_HOUR)) {
      return jsonResponse({
        skipped: true,
        reason: `outside ${PAYOUT_WEEKDAY} ${PAYOUT_HOUR}:00-${PAYOUT_HOUR}:59 America/New_York`,
        et_weekday: et.weekday,
        et_hour: et.hour,
        et_date: et.date,
      });
    }

    const periodEnd = et.date;
    const periodStart = addDays(periodEnd, -6);

    let companyIds: string[];
    if (body.company_id) {
      companyIds = [body.company_id];
    } else {
      const { data: rows, error } = await admin
        .from('creator_wallets')
        .select('company_id')
        .eq('payout_ready', true)
        .eq('payout_rail', 'mercury')
        .gt('available_cents', 0);
      if (error) throw error;
      companyIds = [...new Set((rows ?? []).map((r) => r.company_id as string))];
    }

    // The kill switch guards real money only. Test companies pay on paper, so
    // they run either way; real companies are skipped (before any read or
    // send) until MERCURY_PAYOUTS_ENABLED is 'true'.
    const armed = payoutsArmed();
    const results: Record<string, unknown>[] = [];
    for (const companyId of companyIds) {
      const { data: company, error: companyError } = await admin
        .from('companies')
        .select('payout_test_mode')
        .eq('id', companyId)
        .maybeSingle();
      if (companyError) throw companyError;
      if (!company) continue;
      const testMode = company.payout_test_mode === true;
      if (!testMode && !armed) {
        results.push({
          company_id: companyId,
          skipped: true,
          reason: "payouts disabled: set MERCURY_PAYOUTS_ENABLED='true' to arm real payouts",
        });
        continue;
      }
      // Credits are prepaid and already debited when a post earned, so a real
      // company needs no further gate here. (companies.payouts_enabled was the
      // old Stripe Connect flag and is never set on this rail.)
      results.push(
        await processCompany(
          admin,
          companyId,
          testMode ? 'test' : mercuryAccountId(),
          periodStart,
          periodEnd,
          testMode,
          manual,
        ),
      );
    }

    // The scheduled run only: a test payout or a one-company run tells no one they missed out.
    let missed: Record<string, unknown> | undefined;
    if (!manual && !body.company_id && armed) {
      try {
        missed = await noticeMissedPayouts(admin);
      } catch (e) {
        console.error('mercury-weekly-payouts missed notices', e);
        missed = { error: e instanceof Error ? e.message : 'missed notices failed' };
      }
    }

    return jsonResponse({
      period_start: periodStart,
      period_end: periodEnd,
      companies: results.length,
      results,
      ...(missed ? { missed_payouts: missed } : {}),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'mercury-weekly-payouts failed';
    console.error('mercury-weekly-payouts', message);
    return jsonResponse({ error: message }, 500);
  }
});
