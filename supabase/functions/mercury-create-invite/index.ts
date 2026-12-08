// Creator taps "Set up payouts" in the Noni app.
//
// Creates a Mercury recipient invite and emails the creator the onboarding
// link. The link is never returned to the client: it is a bearer capability
// that binds a bank account and a signed W-9 to a payout identity, so it goes
// to the address the creator actually controls, not to whoever holds a session.
//
// The bank belongs to the person. With no company yet the setup is kept on
// their own row (creator_bank_setup, migration 193); once they create for a
// company a finished setup is carried to that company's wallet.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { bankSetupDone, bankSetupOpen, isMissingTable, mirrorBankSetup, readBankSetup, writeBankSetup } from '../_shared/bank-setup.ts';
import { createInviteForCreator, resendOpenInvite } from '../_shared/mercury-invite.ts';
import { callProxy, MercuryProxyError } from '../_shared/mercury.ts';
import { payoutCaller } from '../_shared/payout-caller.ts';

type WalletRow = {
  company_id: string;
  payout_ready: boolean;
  payout_rail: string | null;
  mercury_recipient_id: string | null;
  mercury_invite_id: string | null;
  mercury_invite_status: string | null;
  mercury_w9_status: string | null;
  mercury_onboarded_at: string | null;
};

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;

  try {
    const admin = adminClient();
    const me = await payoutCaller(req, admin);
    if (!me) return jsonResponse({ error: 'unauthorized' }, 401);
    const noCompany = me.companyIds.length === 0;
    // reuse_only: carry an existing bank setup over to a newly joined company,
    // and never start a new one or send an email.
    // change: replace a bank that is already connected (Settings, Bank).
    const body = (await req.json().catch(() => null)) as { reuse_only?: boolean; change?: boolean } | null;
    const reuseOnly = body?.reuse_only === true;
    const change = body?.change === true && !reuseOnly;

    const { data: walletRows, error: walletError } = await admin
      .from('creator_wallets')
      .select(
        'company_id, payout_ready, payout_rail, mercury_recipient_id, mercury_invite_id, mercury_invite_status, mercury_w9_status, mercury_onboarded_at',
      )
      .eq('creator_id', me.userId);
    if (walletError) throw walletError;
    const wallets = (walletRows ?? []) as WalletRow[];
    const byCompany = new Map(wallets.map((w) => [w.company_id, w]));

    const person = await readBankSetup(admin, me.userId);
    const personDone = bankSetupDone(person);

    // Already finished everywhere. Re-inviting would strand the completed
    // recipient and leave the creator unpayable until the next sweep.
    // A wallet marked ready by the old test mode holds the creator's own id as
    // its recipient, not a bank. It counts as not set up: every creator now
    // connects a real bank, in a test company too (owner, 2026-12-05). A test
    // company still pays on paper only; that is the payout run's rule, not this one's.
    const placeholder = (w: WalletRow | undefined) => !!w && w.mercury_recipient_id === me.userId;
    const pending = me.companyIds.filter((id) => byCompany.get(id)?.payout_ready !== true || placeholder(byCompany.get(id)));
    const allDone = noCompany ? personDone : pending.length === 0;
    if (allDone && !change) {
      return jsonResponse({ success: true, already_set_up: true });
    }

    // The ID check comes first (migration 240: it runs here, at the bank, and nowhere earlier). The app
    // runs it before it asks for this; the code is for a build that did not.
    const { data: legalReady, error: legalError } = await admin.rpc('creator_identity_ready', { p_user: me.userId });
    if (legalError) throw legalError;
    if (legalReady !== true) {
      return jsonResponse({ error: 'Verify your ID first.', code: 'legal_required' }, 400);
    }

    // Changing the bank. The new invite is made first, on the person row, so
    // a bank side that is down changes nothing. Only then do the real wallets
    // and the person row stop being payable: the Sunday run skips them, their
    // balance stays, and finishing the new form (mercury-verify-onboarding or
    // the sweep) writes the new recipient to all of them.
    if (change) {
      const realWallets = wallets.filter(
        (w) => w.payout_ready === true && w.payout_rail === 'mercury' && !!w.mercury_recipient_id && !placeholder(w),
      );
      if (realWallets.length > 0 || personDone) {
        await writeBankSetup(admin, me.userId, {});
        try {
          await callProxy('/recipient/00000000-0000-0000-0000-000000000000', 'GET', undefined, 6_000);
        } catch (e) {
          if (!(e instanceof MercuryProxyError) || e.isRetryable) throw e;
        }
        await createInviteForCreator(admin, me.userId, null);
        await writeBankSetup(admin, me.userId, { payout_ready: false });
        if (realWallets.length > 0) {
          const { error: pauseError } = await admin
            .from('creator_wallets')
            .update({ payout_ready: false, mercury_invite_id: null, mercury_invite_status: 'none', mercury_onboarding_url: null })
            .eq('creator_id', me.userId)
            .in('company_id', realWallets.map((w) => w.company_id));
          if (pauseError) throw pauseError;
        }
        return jsonResponse({ success: true });
      }
      // Nothing real connected yet: this is a first setup.
    }

    const now = new Date().toISOString();
    const rest = pending;

    // Already set up with Mercury for another company: the same bank account
    // and tax form cover these too, so there is nothing to fill in again.
    // An old test placeholder is never a source.
    const real = wallets.find(
      (w) =>
        w.payout_ready === true &&
        w.payout_rail === 'mercury' &&
        !!w.mercury_recipient_id &&
        !placeholder(w),
    );
    // Else the person's own finished setup, made before they joined anything.
    const source = real ?? (personDone ? person : null);
    if (source) {
      if (rest.length > 0) {
        const { error: reuseError } = await admin.from('creator_wallets').upsert(
          rest.map((companyId) => ({
            company_id: companyId,
            creator_id: me.userId,
            payout_ready: true,
            payout_rail: 'mercury',
            mercury_recipient_id: source.mercury_recipient_id,
            mercury_invite_status: 'completed',
            mercury_w9_status: source.mercury_w9_status ?? 'none',
            mercury_onboarded_at: source.mercury_onboarded_at ?? now,
            mercury_onboarding_url: null,
          })),
          { onConflict: 'company_id,creator_id' },
        );
        if (reuseError) throw reuseError;
      }
      // A setup finished through a wallet is the person's too.
      if (!personDone) {
        await mirrorBankSetup(admin, me.userId, {
          payout_ready: true,
          payout_rail: 'mercury',
          mercury_recipient_id: source.mercury_recipient_id,
          mercury_invite_status: 'completed',
          mercury_w9_status: source.mercury_w9_status ?? 'none',
          mercury_onboarded_at: source.mercury_onboarded_at ?? now,
          mercury_onboarding_url: null,
        });
      }
      return jsonResponse({ success: true, already_set_up: true });
    }

    if (reuseOnly) return jsonResponse({ success: true, already_set_up: false });

    // Team testing (platform_flags.bank_test_mode): someone with no company yet
    // is marked connected with no bank behind it. The row holds no recipient
    // and no rail, so it is never carried to a real company's wallet and no
    // payout run can pick it up. Turn the flag off and clear these rows
    // (payout_ready with payout_rail 'none') before real creators join.
    if (noCompany) {
      const { data: flag } = await admin.from('platform_flags').select('enabled').eq('key', 'bank_test_mode').maybeSingle();
      if (flag?.enabled === true) {
        await writeBankSetup(admin, me.userId, { payout_ready: true });
        return jsonResponse({ success: true, already_set_up: true, test_mode: true });
      }
    }

    // One invite covers every company. It is kept in one place: the person
    // row when they have no company or an invite is already open there (never
    // a second one beside it), else the wallet that already holds an open
    // invite, else the first.
    const holder: string | null =
      noCompany || bankSetupOpen(person)
        ? null
        : (rest.find((id) => byCompany.get(id)?.mercury_invite_status === 'created' && !!byCompany.get(id)?.mercury_invite_id) ??
          rest[0]);
    // The person row has to be writable before Mercury is asked for an invite
    // that could not be recorded.
    if (holder === null) await writeBankSetup(admin, me.userId, {});
    // Old test placeholders go before the real invite is written, so the wallet
    // reads as not connected until the bank form is done.
    const stale = wallets.filter((w) => placeholder(w)).map((w) => w.company_id);
    if (stale.length > 0) {
      const { error: clearError } = await admin
        .from('creator_wallets')
        .update({ payout_ready: false, mercury_recipient_id: null, mercury_invite_id: null, mercury_invite_status: 'none', mercury_onboarded_at: null, mercury_onboarding_url: null })
        .eq('creator_id', me.userId)
        .in('company_id', stale);
      if (clearError) throw clearError;
    }
    // A creator is waiting on this tap: when the bank side cannot be reached,
    // say so in seconds. The read is the liveness probe's, a recipient that
    // does not exist, so a 404 is the healthy answer.
    try {
      await callProxy('/recipient/00000000-0000-0000-0000-000000000000', 'GET', undefined, 6_000);
    } catch (e) {
      if (!(e instanceof MercuryProxyError) || e.isRetryable) throw e;
    }
    // An invite that is still open is reused: same link, nothing orphaned, and
    // no more than one email per cooldown however often the button is tapped.
    const open = await resendOpenInvite(admin, me.userId, holder);
    if (open === 'recently_sent') return jsonResponse({ success: true, recently_sent: true });
    if (open === 'resent') return jsonResponse({ success: true, resent: true });
    if (open === 'completed') return jsonResponse({ success: true, completed: true });

    await createInviteForCreator(admin, me.userId, holder);

    // Deliberately no onboardingUrl in the response.
    return jsonResponse({ success: true });
  } catch (e) {
    if (e instanceof MercuryProxyError) {
      console.error('mercury-create-invite proxy', e.status, e.message);
      return jsonResponse(
        {
          error: e.isClientError ? 'Bank setup could not start. Contact support.' : 'Bank setup is down. Try again soon.',
          code: e.isClientError ? 'rejected' : 'unavailable',
        },
        e.isClientError ? 400 : 503,
      );
    }
    if (isMissingTable(e as { code?: string; message?: string })) {
      console.error('mercury-create-invite: creator_bank_setup is missing, apply migration 193');
      return jsonResponse({ error: 'Bank setup is down. Try again soon.', code: 'unavailable' }, 503);
    }
    const message = e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? 'mercury-create-invite failed');
    console.error('mercury-create-invite', message);
    // Missing proxy settings are an outage to the creator, not their problem to read.
    if (/MERCURY_PROXY/.test(message)) {
      return jsonResponse({ error: 'Bank setup is down. Try again soon.', code: 'unavailable' }, 503);
    }
    // Details stay in the log; the app gets a message a creator can act on.
    return jsonResponse({ error: 'Bank setup could not start. Try again soon.' }, 500);
  }
});
