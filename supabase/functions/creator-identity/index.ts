// creator-identity: the ID and selfie check in a creator's one-time legal
// setup (migration 181), run by Stripe Identity on Stripe's own page.
//
// Noni never sees the document or the selfie. It keeps the session id and the
// result on creator_legal: verified or not, and the name on the ID, which is
// the creator's legal name from then on (migration 202: the app no longer asks
// for it). A creator who typed a name before 202 keeps it, with whether the ID
// matched. The record starts with the creator's contractor confirmation
// (attest_creator_legal) and is complete once the check passes.
//
// The birth date on the ID is a sensitive result Stripe only gives a
// restricted key. With STRIPE_IDENTITY_KEY set it is read, saved, and a
// creator under 18 does not pass. Without it the age is the one given at
// sign up.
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
// Env: STRIPE_SECRET_KEY, and optionally STRIPE_IDENTITY_KEY (a restricted
// key with Identity verification results and recent detailed results: read).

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
  verified_outputs?: { first_name?: string | null; last_name?: string | null; dob?: { day?: number | null; month?: number | null; year?: number | null } | null } | null;
} & StripeError;

async function stripe(path: string, method: 'GET' | 'POST', form?: Record<string, string>, withKey?: string): Promise<Session> {
  const key = withKey ?? Deno.env.get('STRIPE_SECRET_KEY');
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

/** A name as written, not shouted: an ID prints "ELAN ROMO", the record keeps "Elan Romo". Mixed case is left alone. */
function asWritten(value: string | null | undefined): string {
  const v = String(value ?? '').trim().replace(/\s+/g, ' ');
  return v && v === v.toUpperCase() ? v.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : v;
}

type LegalRow = { legal_first_name: string | null; legal_last_name: string | null; date_of_birth: string | null; completed_at: string | null };

/** The birth date on the ID, as YYYY-MM-DD. Null without the restricted key, or when Stripe gives none. */
async function birthDateOnId(sessionId: string): Promise<string | null> {
  const key = Deno.env.get('STRIPE_IDENTITY_KEY');
  if (!key) return null;
  const s = await stripe(`/identity/verification_sessions/${sessionId}?expand[]=verified_outputs.dob`, 'GET', undefined, key).catch(() => null);
  const dob = s?.verified_outputs?.dob;
  if (!dob?.year || !dob.month || !dob.day) return null;
  return `${dob.year}-${String(dob.month).padStart(2, '0')}-${String(dob.day).padStart(2, '0')}`;
}

function ageOn(iso: string, today = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number);
  const had = today.getUTCMonth() + 1 > m || (today.getUTCMonth() + 1 === m && today.getUTCDate() >= d);
  return today.getUTCFullYear() - y - (had ? 0 : 1);
}

/**
 * Records a passed check and completes the legal record: the name on the ID
 * becomes the legal name (a name typed before 202 is kept, with whether the ID
 * matched it). Answers with a message instead when the record cannot be
 * completed: the creator is under 18, or the ID gave no name.
 */
async function markVerified(admin: ReturnType<typeof adminClient>, userId: string, legal: LegalRow, session: Session): Promise<string | null> {
  const now = new Date().toISOString();
  const fail = async (code: string, message: string): Promise<string> => {
    await admin.from('creator_legal').update({ identity_status: 'failed', identity_error: `${code} ${message}`.slice(0, 300), updated_at: now }).eq('user_id', userId);
    return message;
  };

  const idFirst = asWritten(session.verified_outputs?.first_name);
  const idLast = asWritten(session.verified_outputs?.last_name);
  const typed = !!legal.legal_first_name?.trim() && !!legal.legal_last_name?.trim();
  if (!typed && (!idFirst || !idLast)) return fail('no_name', 'The name on your ID could not be read. Try again.');

  const born = legal.date_of_birth ?? (await birthDateOnId(session.id));
  if (born && ageOn(born) < 18) return fail('under_18', 'You must be 18 or older.');

  const first = plain(idFirst);
  const last = plain(idLast);
  const match = typed && first && last ? plain(legal.legal_first_name).startsWith(first.slice(0, 3)) && last === plain(legal.legal_last_name) : null;
  const { error } = await admin
    .from('creator_legal')
    .update({
      ...(typed ? {} : { legal_first_name: idFirst.slice(0, 80), legal_last_name: idLast.slice(0, 80) }),
      ...(born && !legal.date_of_birth ? { date_of_birth: born } : {}),
      identity_status: 'verified',
      identity_verified_at: now,
      identity_name_match: match,
      identity_error: null,
      completed_at: legal.completed_at ?? now,
      updated_at: now,
    })
    .eq('user_id', userId);
  if (error) throw error;
  // The marketplace age rule reads the birth year from the creator profile.
  if (born) await admin.from('creator_profiles').update({ birth_year: Number(born.slice(0, 4)) }).eq('user_id', userId);
  return null;
}

/** Plain words for the failures a creator can fix themselves. Anything else shows Stripe's sentence. */
const REASONS: Record<string, string> = {
  id_number_mismatch: 'The SSN did not match the name and birth date on your ID. Check the number and try again.',
};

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
      .select('user_id, legal_first_name, legal_last_name, date_of_birth, country, completed_at, attested_at, identity_status, identity_session_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    // The contractor confirmation comes first; a record completed before 202 carries it too.
    if (!legal?.attested_at && !legal?.completed_at) return jsonResponse({ error: 'legal_required', message: 'Confirm your details first.' }, 400);

    if (legal.identity_status === 'verified') {
      return jsonResponse(action === 'start' ? { verified: true } : { status: 'verified' });
    }

    if (action === 'start') {
      // An open session is picked up again, so one person is one check.
      if (legal.identity_session_id) {
        const open = await stripe(`/identity/verification_sessions/${legal.identity_session_id}?expand[]=verified_outputs`, 'GET');
        if (open.status === 'processing') return jsonResponse({ pending: true });
        if (open.status === 'verified') {
          const problem = await markVerified(admin, user.id, legal, open);
          return jsonResponse(problem ? { status: 'failed', message: problem } : { verified: true });
        }
        // A check opened in the hour the selfie was off (2026-12-08) is left behind: a new one is made with it.
        const hasSelfie = (open as { options?: { document?: { require_matching_selfie?: boolean } } }).options?.document?.require_matching_selfie === true;
        if (open.status === 'requires_input' && open.url && hasSelfie) {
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
      const problem = await markVerified(admin, user.id, legal, session);
      return jsonResponse(problem ? { status: 'failed', message: problem } : { status: 'verified' });
    }
    if (session.status === 'processing') return jsonResponse({ status: 'pending' });
    if (session.status === 'requires_input' && session.last_error) {
      // Stripe's own sentence, except where it reads like a machine wrote it.
      const message = REASONS[session.last_error.code ?? ''] ?? session.last_error.reason ?? 'The check did not pass.';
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
