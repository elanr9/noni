// Saturday 15:00 America/New_York — safety net for payout onboarding.
//
// Two jobs:
//   1. Catch creators who finished Mercury onboarding but never came back to
//      tap "I'm done". Mercury has no recipient webhook, so without this they
//      would sit unpayable until they happened to reopen the app.
//   2. Nudge creators whose invite has been sitting untouched for three days.
//
// Runs the day before the Sunday payout so anyone swept in gets paid that week.

import {
  adminClient,
  authenticate,
  handleCors,
  jsonResponse,
} from '../_shared/wp8.ts';
import { etParts, inEtWindow } from '../_shared/et-window.ts';
import {
  callProxy,
  getCreatorEmail,
  type MercuryInvite,
  type MercuryInviteList,
} from '../_shared/mercury.ts';
import { isMissingTable, mirrorBankSetup } from '../_shared/bank-setup.ts';
import { sendMercuryReminderEmail } from '../_shared/mercury-emails.ts';

const SWEEP_WEEKDAY = 'Sat';
const SWEEP_HOUR = 15;
const REMINDER_AFTER_DAYS = 3;
// Bounds a runaway page walk. Anything beyond this is reported, never silently
// dropped — see the capped flag in the response.
const MAX_PAGES = 20;
const PAGE_SIZE = 1000;

type PendingWallet = {
  /** Null when the invite is held on the person row (creator_bank_setup). */
  id: string | null;
  creator_id: string;
  mercury_invite_id: string;
};

type DoneSetup = {
  creator_id: string;
  mercury_recipient_id: string;
  mercury_w9_status: string | null;
  mercury_onboarded_at: string | null;
};

/**
 * A setup finished before joining covers every company joined since: give the
 * wallet of each company the person creates for the same recipient, so the
 * Sunday run pays them without the app being opened. Test companies are left
 * to their placeholder.
 */
async function carryFinished(admin: ReturnType<typeof adminClient>): Promise<Record<string, unknown>> {
  const { data: doneRows, error } = await admin
    .from('creator_bank_setup')
    .select('creator_id, mercury_recipient_id, mercury_w9_status, mercury_onboarded_at')
    .eq('payout_ready', true)
    .eq('payout_rail', 'mercury')
    .not('mercury_recipient_id', 'is', null);
  if (error) {
    if (isMissingTable(error)) return { carried: 0 };
    throw error;
  }
  const done = new Map(((doneRows ?? []) as DoneSetup[]).map((r) => [r.creator_id, r]));
  if (done.size === 0) return { carried: 0 };
  const ids = [...done.keys()];

  const [members, wallets] = await Promise.all([
    admin
      .from('company_members')
      .select('company_id, profile_id, role, can_create, companies!inner(payout_test_mode)')
      .in('profile_id', ids)
      .is('removed_at', null),
    admin.from('creator_wallets').select('company_id, creator_id').in('creator_id', ids).eq('payout_ready', true),
  ]);
  if (members.error) throw members.error;
  if (wallets.error) throw wallets.error;
  const ready = new Set((wallets.data ?? []).map((w) => `${w.company_id}:${w.creator_id}`));

  const rows = ((members.data ?? []) as unknown as {
    company_id: string;
    profile_id: string;
    role: string;
    can_create: boolean | null;
    companies: { payout_test_mode: boolean | null } | { payout_test_mode: boolean | null }[] | null;
  }[])
    .filter((m) => m.role === 'creator' || m.can_create === true)
    .filter((m) => {
      const company = Array.isArray(m.companies) ? m.companies[0] : m.companies;
      return company?.payout_test_mode !== true;
    })
    .filter((m) => !ready.has(`${m.company_id}:${m.profile_id}`))
    .map((m) => {
      const setup = done.get(m.profile_id) as DoneSetup;
      return {
        company_id: m.company_id,
        creator_id: m.profile_id,
        payout_ready: true,
        payout_rail: 'mercury',
        mercury_recipient_id: setup.mercury_recipient_id,
        mercury_invite_status: 'completed',
        mercury_w9_status: setup.mercury_w9_status ?? 'none',
        mercury_onboarded_at: setup.mercury_onboarded_at ?? new Date().toISOString(),
        mercury_onboarding_url: null,
      };
    });
  if (rows.length === 0) return { carried: 0 };
  const { error: upsertError } = await admin.from('creator_wallets').upsert(rows, { onConflict: 'company_id,creator_id' });
  if (upsertError) throw upsertError;
  return { carried: rows.length };
}

/**
 * Walk Mercury's completed invites and flip any wallet still marked 'created'.
 *
 * Paging stops as soon as every locally-pending invite has been matched, so the
 * common case (nothing new) costs a single request even after the completed
 * list has grown for years.
 */
async function sweepCompleted(
  admin: ReturnType<typeof adminClient>,
): Promise<Record<string, unknown>> {
  const { data: pendingRows, error } = await admin
    .from('creator_wallets')
    .select('id, creator_id, mercury_invite_id')
    .eq('mercury_invite_status', 'created')
    .not('mercury_invite_id', 'is', null);
  if (error) throw error;
  // Invites held on the person row: creators who set up before any campaign.
  const { data: personRows, error: personError } = await admin
    .from('creator_bank_setup')
    .select('creator_id, mercury_invite_id')
    .eq('mercury_invite_status', 'created')
    .not('mercury_invite_id', 'is', null);
  if (personError && !isMissingTable(personError)) throw personError;

  const pending = new Map<string, PendingWallet>();
  for (const w of (pendingRows ?? []) as PendingWallet[]) {
    pending.set(w.mercury_invite_id, w);
  }
  for (const p of (personRows ?? []) as { creator_id: string; mercury_invite_id: string }[]) {
    pending.set(p.mercury_invite_id, { id: null, creator_id: p.creator_id, mercury_invite_id: p.mercury_invite_id });
  }
  if (pending.size === 0) {
    return { swept: 0, pending_before: 0, pages: 0, capped: false };
  }

  const matched: MercuryInvite[] = [];
  let cursor: string | undefined;
  let pages = 0;
  let capped = false;

  while (pending.size > matched.length) {
    if (pages >= MAX_PAGES) {
      capped = true;
      break;
    }
    const query = new URLSearchParams({
      status: 'completed',
      limit: String(PAGE_SIZE),
      order: 'desc',
    });
    if (cursor) query.set('start_after', cursor);

    const page = await callProxy<MercuryInviteList>(`/invites?${query}`, 'GET');
    pages += 1;

    const invites = page?.invites ?? [];
    for (const invite of invites) {
      if (pending.has(invite.id)) matched.push(invite);
    }
    cursor = page?.page?.nextPage;
    if (!cursor || invites.length === 0) break;
  }

  let swept = 0;
  const failures: string[] = [];
  for (const invite of matched) {
    const wallet = pending.get(invite.id);
    if (!wallet) continue;
    // No payout run can pay a creator with no recipient id; leave the row
    // pending and report it rather than marking a dead end ready.
    if (!invite.recipientId) {
      failures.push(`${wallet.creator_id}: invite ${invite.id} completed with no recipientId`);
      continue;
    }
    const done = {
      mercury_invite_status: 'completed',
      mercury_recipient_id: invite.recipientId,
      mercury_onboarded_at: new Date().toISOString(),
      payout_ready: true,
      payout_rail: 'mercury',
      mercury_onboarding_url: null,
    };
    // Do not clobber a row the app already verified between our read and
    // this write.
    const { error: updateError } = wallet.id
      ? await admin.from('creator_wallets').update(done).eq('id', wallet.id).eq('mercury_invite_status', 'created')
      : await admin
          .from('creator_bank_setup')
          .update({ ...done, updated_at: done.mercury_onboarded_at })
          .eq('creator_id', wallet.creator_id)
          .eq('mercury_invite_status', 'created');
    if (updateError) {
      failures.push(`${wallet.creator_id}: ${updateError.message}`);
      continue;
    }
    swept += 1;
    // A setup finished through a wallet is the person's too, for companies
    // joined later.
    if (wallet.id) {
      try {
        await mirrorBankSetup(admin, wallet.creator_id, done);
      } catch (e) {
        failures.push(`${wallet.creator_id} (person row): ${e instanceof Error ? e.message : ((e as { message?: string })?.message ?? 'failed')}`);
      }
    }
    // One bank account covers every company the creator works with: carry it
    // to their other wallets that are still waiting.
    let others = admin.from('creator_wallets').update(done).eq('creator_id', wallet.creator_id).eq('payout_ready', false);
    if (wallet.id) others = others.neq('id', wallet.id);
    const { error: othersError } = await others;
    if (othersError) failures.push(`${wallet.creator_id} (other companies): ${othersError.message}`);
  }

  return {
    swept,
    pending_before: pending.size,
    pages,
    capped,
    ...(capped
      ? { warning: `stopped after ${MAX_PAGES} pages; ${pending.size - matched.length} invites unchecked` }
      : {}),
    ...(failures.length ? { failures } : {}),
  };
}

/** Nudge invites still outstanding after REMINDER_AFTER_DAYS. */
async function sendReminders(
  admin: ReturnType<typeof adminClient>,
): Promise<Record<string, unknown>> {
  const cutoff = new Date(Date.now() - REMINDER_AFTER_DAYS * 86_400_000).toISOString();

  const { data: stale, error } = await admin
    .from('creator_wallets')
    .select('id, creator_id, mercury_onboarding_url')
    .eq('mercury_invite_status', 'created')
    .lt('mercury_invite_sent_at', cutoff)
    .is('mercury_invite_reminder_sent_at', null)
    .not('mercury_onboarding_url', 'is', null);
  if (error) throw error;
  // The same nudge for an invite held on the person row.
  const { data: stalePeople, error: peopleError } = await admin
    .from('creator_bank_setup')
    .select('creator_id, mercury_onboarding_url')
    .eq('mercury_invite_status', 'created')
    .lt('mercury_invite_sent_at', cutoff)
    .is('mercury_invite_reminder_sent_at', null)
    .not('mercury_onboarding_url', 'is', null);
  if (peopleError && !isMissingTable(peopleError)) throw peopleError;
  const candidates: { id: string | null; creator_id: string; mercury_onboarding_url: string }[] = [
    ...((stale ?? []) as { id: string; creator_id: string; mercury_onboarding_url: string }[]),
    ...((stalePeople ?? []) as { creator_id: string; mercury_onboarding_url: string }[]).map((p) => ({ id: null, ...p })),
  ];

  let sent = 0;
  const failures: string[] = [];
  for (const wallet of candidates) {
    try {
      const email = await getCreatorEmail(admin, wallet.creator_id as string);
      const { data: profile } = await admin
        .from('profiles')
        .select('full_name')
        .eq('id', wallet.creator_id)
        .maybeSingle();

      await sendMercuryReminderEmail(
        email,
        profile?.full_name ?? null,
        wallet.mercury_onboarding_url as string,
      );

      // Stamped only after a successful send, so a Resend outage retries next
      // week rather than silently burning the one reminder a creator gets.
      const stamp = { mercury_invite_reminder_sent_at: new Date().toISOString() };
      const { error: stampError } = wallet.id
        ? await admin.from('creator_wallets').update(stamp).eq('id', wallet.id)
        : await admin.from('creator_bank_setup').update(stamp).eq('creator_id', wallet.creator_id);
      if (stampError) throw stampError;
      sent += 1;
    } catch (e) {
      failures.push(
        `${wallet.creator_id}: ${e instanceof Error ? e.message : 'reminder failed'}`,
      );
    }
  }

  return { reminders_sent: sent, candidates: candidates.length, ...(failures.length ? { failures } : {}) };
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
    if (caller.kind !== 'cron') {
      return jsonResponse({ error: 'forbidden' }, 403);
    }

    const body = (await req.json().catch(() => ({}))) as { force?: boolean };
    const et = etParts();
    if (body.force !== true && !inEtWindow(SWEEP_WEEKDAY, SWEEP_HOUR)) {
      return jsonResponse({
        skipped: true,
        reason: `outside ${SWEEP_WEEKDAY} ${SWEEP_HOUR}:00-${SWEEP_HOUR}:59 America/New_York`,
        et_weekday: et.weekday,
        et_hour: et.hour,
      });
    }

    // Reminders run even if the sweep throws — a Mercury outage should not also
    // cost creators their nudge.
    let sweep: Record<string, unknown>;
    try {
      sweep = await sweepCompleted(admin);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'sweep failed';
      console.error('mercury-onboarding-sweep sweep', message);
      sweep = { error: message };
    }

    // After the sweep, so a setup it just finished is carried the same run.
    let carry: Record<string, unknown>;
    try {
      carry = await carryFinished(admin);
    } catch (e) {
      const message = e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? 'carry failed');
      console.error('mercury-onboarding-sweep carry', message);
      carry = { error: message };
    }

    const reminders = await sendReminders(admin);

    return jsonResponse({ et_date: et.date, sweep, carry, reminders });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'mercury-onboarding-sweep failed';
    console.error('mercury-onboarding-sweep', message);
    return jsonResponse({ error: message }, 500);
  }
});
