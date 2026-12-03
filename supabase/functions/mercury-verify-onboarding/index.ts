// Creator taps "I'm done setting up" in the Noni app.
//
// Mercury emits no webhook when a recipient completes onboarding — the Events
// API covers transactions and account balances only — so completion has to be
// pulled. This is the fast path; mercury-onboarding-sweep is the safety net for
// creators who never come back and tap the button.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import {
  callProxy,
  MercuryProxyError,
  type MercuryInvite,
  type MercuryRecipient,
} from '../_shared/mercury.ts';
import { bankSetupDone, mirrorBankSetup, readBankSetup, writeBankSetup } from '../_shared/bank-setup.ts';
import { createInviteForCreator } from '../_shared/mercury-invite.ts';
import { payoutCaller } from '../_shared/payout-caller.ts';

/**
 * Mercury exposes no verified/approved state for tax documents — only the
 * presence of an attachment and its classified formType. 'submitted' means a
 * W-9 is on file; 'unknown' means something was uploaded that Mercury could not
 * classify. Neither is a statement that the form is valid.
 */
function w9StatusFrom(recipient: MercuryRecipient | null): 'none' | 'submitted' | 'unknown' {
  const attachments = recipient?.attachments ?? [];
  if (attachments.length === 0) return 'none';
  if (attachments.some((a) => a.formType === 'w9')) return 'submitted';
  return 'unknown';
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;

  try {
    const admin = adminClient();
    const me = await payoutCaller(req, admin);
    if (!me) return jsonResponse({ error: 'unauthorized' }, 401);
    const noCompany = me.companyIds.length === 0;

    let wallets: { id: string; company_id: string; mercury_invite_id: string | null; mercury_invite_sent_at: string | null; payout_ready: boolean }[] = [];
    if (!noCompany) {
      const { data: walletRows, error: walletError } = await admin
        .from('creator_wallets')
        .select('id, company_id, mercury_invite_id, mercury_invite_sent_at, payout_ready')
        .eq('creator_id', me.userId)
        .in('company_id', me.companyIds);
      if (walletError) throw walletError;
      wallets = walletRows ?? [];
    }
    const readyIds = new Set(wallets.filter((w) => w.payout_ready === true).map((w) => w.company_id as string));
    const pendingIds = me.companyIds.filter((id) => !readyIds.has(id));
    // The person's own row (migration 193): the setup of someone with no
    // company yet, and the one invite when it was started there.
    const person = await readBankSetup(admin, me.userId);

    if (noCompany ? bankSetupDone(person) : pendingIds.length === 0) {
      return jsonResponse({ ready: true, message: 'You are all set up for payouts.' });
    }
    // Finished before joining: the same bank covers the companies joined since.
    if (bankSetupDone(person)) {
      const { error: carryError } = await admin.from('creator_wallets').upsert(
        pendingIds.map((companyId) => ({
          company_id: companyId,
          creator_id: me.userId,
          payout_ready: true,
          payout_rail: 'mercury',
          mercury_recipient_id: person.mercury_recipient_id,
          mercury_invite_status: 'completed',
          mercury_w9_status: person.mercury_w9_status ?? 'none',
          mercury_onboarded_at: person.mercury_onboarded_at ?? new Date().toISOString(),
          mercury_onboarding_url: null,
        })),
        { onConflict: 'company_id,creator_id' },
      );
      if (carryError) throw carryError;
      return jsonResponse({ ready: true, message: "You're all set. Payouts run Sunday evenings." });
    }

    // The newest open invite; one invite covers every company. companyId is
    // null when it is held on the person row.
    const open: { companyId: string | null; walletId: string | null; inviteId: string; sentAt: string }[] = wallets
      .filter((w) => w.payout_ready !== true && !!w.mercury_invite_id)
      .map((w) => ({ companyId: w.company_id, walletId: w.id, inviteId: w.mercury_invite_id as string, sentAt: String(w.mercury_invite_sent_at ?? '') }));
    if (person && person.payout_ready !== true && person.mercury_invite_id) {
      open.push({ companyId: null, walletId: null, inviteId: person.mercury_invite_id, sentAt: String(person.mercury_invite_sent_at ?? '') });
    }
    const holder = open.sort((x, y) => y.sentAt.localeCompare(x.sentAt))[0];
    if (!holder) {
      return jsonResponse(
        { ready: false, message: 'Start payout setup first.' },
        400,
      );
    }

    const invite = await callProxy<MercuryInvite>(
      `/invite-status/${holder.inviteId}`,
      'GET',
    );

    if (invite.status === 'created') {
      return jsonResponse({
        ready: false,
        message: "We don't see your info yet, double check the link in your email",
      });
    }

    if (invite.status === 'expired') {
      // Issue a fresh invite and email it. The old row is overwritten by
      // createInviteForCreator, which also resets the reminder clock.
      await createInviteForCreator(admin, me.userId, holder.companyId);
      return jsonResponse({
        ready: false,
        message: 'Link expired, we sent a new one',
      });
    }

    // completed. Without a recipient id no payout run can pay this creator, so
    // marking them ready would only hide the problem.
    if (!invite.recipientId) {
      console.error(`mercury-verify-onboarding: invite ${holder.inviteId} completed with no recipientId`);
      return jsonResponse({ ready: false, message: 'Still finishing. Check again in a few minutes.' });
    }

    // Pull the recipient so the W-9 state is recorded alongside.
    let recipient: MercuryRecipient | null = null;
    if (invite.recipientId) {
      try {
        recipient = await callProxy<MercuryRecipient>(
          `/recipient/${invite.recipientId}`,
          'GET',
        );
      } catch (e) {
        // A recipient read failure must not block payout readiness — the invite
        // itself is Mercury's statement that onboarding finished. w9_status
        // stays 'none' and the sweep will fill it in later.
        console.error('mercury-verify-onboarding recipient read', e);
      }
    }

    const done = {
      mercury_invite_status: 'completed',
      mercury_recipient_id: invite.recipientId,
      mercury_w9_status: w9StatusFrom(recipient),
      mercury_onboarded_at: new Date().toISOString(),
      payout_ready: true,
      payout_rail: 'mercury',
    };
    if (holder.walletId) {
      const { error: updateError } = await admin
        .from('creator_wallets')
        // The link is spent; do not keep a live capability at rest.
        .update({ ...done, mercury_onboarding_url: null })
        .eq('id', holder.walletId)
        // Only the invite just checked: a newer invite's recipient is the one that counts.
        .eq('mercury_invite_id', holder.inviteId);
      if (updateError) throw updateError;
    } else {
      await writeBankSetup(admin, me.userId, { ...done, mercury_onboarding_url: null });
    }

    // The same bank account and tax form cover every other company they create for.
    const others = pendingIds.filter((id) => id !== holder.companyId);
    if (others.length > 0) {
      const { error: othersError } = await admin.from('creator_wallets').upsert(
        others.map((companyId) => ({ company_id: companyId, creator_id: me.userId, ...done, mercury_onboarding_url: null })),
        { onConflict: 'company_id,creator_id' },
      );
      if (othersError) throw othersError;
    }
    // And the person keeps it, for companies joined later.
    if (holder.walletId) await mirrorBankSetup(admin, me.userId, { ...done, mercury_onboarding_url: null });

    return jsonResponse({
      ready: true,
      message: "You're all set. Payouts run Sunday evenings.",
    });
  } catch (e) {
    if (e instanceof MercuryProxyError) {
      console.error('mercury-verify-onboarding proxy', e.status, e.message);
      return jsonResponse(
        {
          ready: false,
          error: e.isClientError
            ? 'Bank setup could not be checked. Contact support.'
            : 'Bank setup is down. Try again soon.',
        },
        e.isClientError ? 400 : 503,
      );
    }
    const message = e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? 'mercury-verify-onboarding failed');
    console.error('mercury-verify-onboarding', message);
    // Details stay in the log; the app gets a message a creator can act on.
    return jsonResponse({ error: 'Bank setup could not be checked. Try again soon.' }, 500);
  }
});
