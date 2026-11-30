// Creator taps "Set up payouts" in the Noni app.
//
// Creates a Mercury recipient invite and emails the creator the onboarding
// link. The link is never returned to the client: it is a bearer capability
// that binds a bank account and a signed W-9 to a payout identity, so it goes
// to the address the creator actually controls, not to whoever holds a session.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { createInviteForCreator } from '../_shared/mercury-invite.ts';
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
    if (me.companyIds.length === 0) {
      return jsonResponse({ error: 'Join a campaign first', code: 'no_campaign' }, 400);
    }
    // reuse_only: carry an existing bank setup over to a newly joined company,
    // and never start a new one or send an email.
    const body = (await req.json().catch(() => null)) as { reuse_only?: boolean } | null;
    const reuseOnly = body?.reuse_only === true;

    const { data: walletRows, error: walletError } = await admin
      .from('creator_wallets')
      .select(
        'company_id, payout_ready, payout_rail, mercury_recipient_id, mercury_invite_id, mercury_invite_status, mercury_w9_status, mercury_onboarded_at',
      )
      .eq('creator_id', me.userId);
    if (walletError) throw walletError;
    const wallets = (walletRows ?? []) as WalletRow[];
    const byCompany = new Map(wallets.map((w) => [w.company_id, w]));

    // Already finished everywhere. Re-inviting would strand the completed
    // recipient and leave the creator unpayable until the next sweep.
    const pending = me.companyIds.filter((id) => byCompany.get(id)?.payout_ready !== true);
    if (pending.length === 0) {
      return jsonResponse({ success: true, already_set_up: true });
    }

    // Legal details come first (migration 181): given once, for every company.
    const { data: legalReady, error: legalError } = await admin.rpc('creator_legal_ready', { p_user: me.userId });
    if (legalError) throw legalError;
    if (legalReady !== true) {
      return jsonResponse({ error: 'Add your legal details first.', code: 'legal_required' }, 400);
    }

    const { data: testCompanies, error: testError } = await admin
      .from('companies')
      .select('id')
      .eq('payout_test_mode', true)
      .in('id', [...new Set([...me.companyIds, ...wallets.map((w) => w.company_id)])]);
    if (testError) throw testError;
    const testIds = new Set((testCompanies ?? []).map((c) => c.id as string));

    // Test company (migration 146): no bank exists yet, so the creator is
    // marked ready with a placeholder recipient. The payout run pays test
    // companies on paper only, so this id is never sent to Mercury.
    const now = new Date().toISOString();
    const pendingTest = pending.filter((id) => testIds.has(id));
    if (pendingTest.length > 0) {
      const { error: upsertError } = await admin.from('creator_wallets').upsert(
        pendingTest.map((companyId) => ({
          company_id: companyId,
          creator_id: me.userId,
          payout_ready: true,
          payout_rail: 'mercury',
          // The column is a uuid, and this id is never sent to Mercury.
          mercury_recipient_id: me.userId,
          mercury_invite_status: 'completed',
          mercury_invite_sent_at: now,
          mercury_onboarded_at: now,
        })),
        { onConflict: 'company_id,creator_id' },
      );
      if (upsertError) throw upsertError;
    }
    const rest = pending.filter((id) => !testIds.has(id));
    if (rest.length === 0) {
      return jsonResponse({ success: true, already_set_up: true, test_mode: true });
    }

    // Already set up with Mercury for another company: the same bank account
    // and tax form cover these too, so there is nothing to fill in again.
    // A test company's recipient is a placeholder, never a real Mercury one.
    const real = wallets.find(
      (w) =>
        w.payout_ready === true &&
        w.payout_rail === 'mercury' &&
        !!w.mercury_recipient_id &&
        !testIds.has(w.company_id),
    );
    if (real) {
      const { error: reuseError } = await admin.from('creator_wallets').upsert(
        rest.map((companyId) => ({
          company_id: companyId,
          creator_id: me.userId,
          payout_ready: true,
          payout_rail: 'mercury',
          mercury_recipient_id: real.mercury_recipient_id,
          mercury_invite_status: 'completed',
          mercury_w9_status: real.mercury_w9_status,
          mercury_onboarded_at: real.mercury_onboarded_at ?? now,
        })),
        { onConflict: 'company_id,creator_id' },
      );
      if (reuseError) throw reuseError;
      return jsonResponse({ success: true, already_set_up: true });
    }

    if (reuseOnly) return jsonResponse({ success: true, already_set_up: false });

    // One invite covers every company. It is kept on one wallet: the one that
    // already holds an open invite, else the first.
    const holder =
      rest.find((id) => byCompany.get(id)?.mercury_invite_status === 'created' && !!byCompany.get(id)?.mercury_invite_id) ??
      rest[0];
    // A creator is waiting on this tap: when the bank side cannot be reached,
    // say so in seconds. The read is the liveness probe's, a recipient that
    // does not exist, so a 404 is the healthy answer.
    try {
      await callProxy('/recipient/00000000-0000-0000-0000-000000000000', 'GET', undefined, 6_000);
    } catch (e) {
      if (!(e instanceof MercuryProxyError) || e.isRetryable) throw e;
    }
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
    const message = e instanceof Error ? e.message : 'mercury-create-invite failed';
    console.error('mercury-create-invite', message);
    // Missing proxy settings are an outage to the creator, not their problem to read.
    if (/MERCURY_PROXY/.test(message)) {
      return jsonResponse({ error: 'Bank setup is down. Try again soon.', code: 'unavailable' }, 503);
    }
    return jsonResponse({ error: message }, 500);
  }
});
