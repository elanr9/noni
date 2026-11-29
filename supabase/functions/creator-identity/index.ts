// creator-identity: the ID and selfie check in a creator's one-time legal
// setup (migration 181), run by Stripe Identity on Stripe's own page.
//
// Noni never sees the document or the selfie. It keeps the session id and the
// result on creator_legal: verified or not, and whether the name on the ID
// matches the legal name the creator gave.
//
// Body: { action: 'start' | 'check' | 'probe' }
//   probe  -> { available: boolean }: is Stripe Identity switched on
//   start  -> { url } to open, or { verified: true }, { pending: true } while
//             Stripe is still reading the last attempt, or { available: false }
//             when Stripe Identity is not switched on for the account yet
//   check  -> { status: 'none' | 'pending' | 'verified' | 'failed', message? }
//
// The first time Stripe answers a start, the require_identity flag turns on:
// from then on signing and payouts need a passed check.
//
// Env: STRIPE_SECRET_KEY.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';

const STRIPE_API = 'https://api.stripe.com/v1';
/** The site page that hands the creator back to the app. */
const RETURN_URL = 'https://www.usenoni.app/verified';

type StripeError = { error?: { code?: string; message?: string } };
type Session = {
  id: string;
  url: string | null;
  status: 'requires_input' | 'processing' | 'verified' | 'canceled';
  last_error?: { code?: string; reason?: string } | null;
  verified_outputs?: { first_name?: string | null; last_name?: string | null } | null;
} & StripeError;

async function stripe(path: string, method: 'GET' | 'POST', form?: Record<string, string>): Promise<Session> {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) throw new Error('STRIPE_SECRET_KEY missing');
  const res = await fetch(`${STRIPE_API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  return (await res.json()) as Session;
}

/** Letters only, lower case: "José-Luis" and "JOSE LUIS" compare equal. */
function plain(value: string | null | undefined): string {
  return String(value ?? '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
}

/** Records a passed check, and whether the name on the ID is the legal name given. */
async function markVerified(
  admin: ReturnType<typeof adminClient>,
  userId: string,
  legal: { legal_first_name: string; legal_last_name: string },
  session: Session,
): Promise<void> {
  const first = plain(session.verified_outputs?.first_name);
  const last = plain(session.verified_outputs?.last_name);
  const match = first && last ? plain(legal.legal_first_name).startsWith(first.slice(0, 3)) && last === plain(legal.legal_last_name) : null;
  const now = new Date().toISOString();
  const { error } = await admin
    .from('creator_legal')
    .update({ identity_status: 'verified', identity_verified_at: now, identity_name_match: match, identity_error: null, updated_at: now })
    .eq('user_id', userId);
  if (error) throw error;
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);

  const admin = adminClient();
  const authHeader = req.headers.get('Authorization') ?? '';
  const { data: auth } = await admin.auth.getUser(authHeader.replace('Bearer ', ''));
  const user = auth?.user;
  if (!user) return jsonResponse({ error: 'unauthorized' }, 401);

  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = String(body?.action ?? '');
  if (action !== 'start' && action !== 'check' && action !== 'probe') return jsonResponse({ error: 'bad_request' }, 400);

  try {
    if (action === 'probe') {
      const probe = await stripe('/identity/verification_sessions?limit=1', 'GET');
      return jsonResponse({ available: !probe.error });
    }

    const { data: legal, error } = await admin
      .from('creator_legal')
      .select('user_id, legal_first_name, legal_last_name, country, completed_at, identity_status, identity_session_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (!legal?.completed_at) return jsonResponse({ error: 'legal_required', message: 'Add your legal details first.' }, 400);

    if (legal.identity_status === 'verified') {
      return jsonResponse(action === 'start' ? { verified: true } : { status: 'verified' });
    }

    if (action === 'start') {
      // An open session is picked up again, so one person is one check.
      if (legal.identity_session_id) {
        const open = await stripe(`/identity/verification_sessions/${legal.identity_session_id}?expand[]=verified_outputs`, 'GET');
        if (open.status === 'processing') return jsonResponse({ pending: true });
        if (open.status === 'verified') {
          await markVerified(admin, user.id, legal, open);
          return jsonResponse({ verified: true });
        }
        if (open.status === 'requires_input' && open.url) {
          await admin.from('creator_legal').update({ identity_status: 'pending', identity_error: null, updated_at: new Date().toISOString() }).eq('user_id', user.id);
          return jsonResponse({ url: open.url });
        }
      }
      const session = await stripe('/identity/verification_sessions', 'POST', {
        type: 'document',
        'options[document][require_matching_selfie]': 'true',
        'options[document][require_live_capture]': 'true',
        // US creators also give their SSN to Stripe, which checks it against the
        // name and birth date on the ID. Noni never receives the number.
        ...(legal.country === 'US' ? { 'options[document][require_id_number]': 'true' } : {}),
        'metadata[user_id]': user.id,
        client_reference_id: user.id,
        return_url: RETURN_URL,
      });
      if (session.error) {
        if (session.error.code === 'identity_api_invalid_application') return jsonResponse({ available: false });
        throw new Error(session.error.message ?? 'Stripe Identity failed');
      }
      if (!session.url) throw new Error('Stripe returned no verification page');

      const { error: saveError } = await admin
        .from('creator_legal')
        .update({ identity_status: 'pending', identity_session_id: session.id, identity_error: null, updated_at: new Date().toISOString() })
        .eq('user_id', user.id);
      if (saveError) throw saveError;
      // Stripe Identity works for this account: the check is required from now on.
      await admin.from('platform_flags').update({ enabled: true, updated_at: new Date().toISOString() }).eq('key', 'require_identity').eq('enabled', false);
      return jsonResponse({ url: session.url });
    }

    // check
    if (!legal.identity_session_id) return jsonResponse({ status: 'none' });
    const session = await stripe(`/identity/verification_sessions/${legal.identity_session_id}?expand[]=verified_outputs`, 'GET');
    if (session.error) throw new Error(session.error.message ?? 'Stripe Identity failed');

    if (session.status === 'verified') {
      await markVerified(admin, user.id, legal, session);
      return jsonResponse({ status: 'verified' });
    }
    if (session.status === 'processing') return jsonResponse({ status: 'pending' });
    if (session.status === 'requires_input' && session.last_error) {
      const message = session.last_error.reason ?? 'The check did not pass.';
      await admin
        .from('creator_legal')
        .update({ identity_status: 'failed', identity_error: `${session.last_error.code ?? ''} ${message}`.trim().slice(0, 300), updated_at: new Date().toISOString() })
        .eq('user_id', user.id);
      return jsonResponse({ status: 'failed', message });
    }
    if (session.status === 'canceled') {
      await admin.from('creator_legal').update({ identity_status: 'none', identity_session_id: null, updated_at: new Date().toISOString() }).eq('user_id', user.id);
      return jsonResponse({ status: 'none' });
    }
    // Opened and not finished.
    return jsonResponse({ status: 'none' });
  } catch (e) {
    console.error('creator-identity', e instanceof Error ? e.message : e);
    return jsonResponse({ error: 'failed', message: 'The ID check is not available right now. Try again.' }, 500);
  }
});
