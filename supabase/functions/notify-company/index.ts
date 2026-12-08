// notify-company: emails a company's admins when something happens with a
// creator (migration 241):
//
//   applied  a creator applied to the company's campaign
//   joined   a creator the company invited by email made their account and
//            joined
//
// Fired by triggers on marketplace_applications and company_invites through
// pg_net with the cron secret. Cron secret only. The person the email is
// about never gets it, so an admin who applies to their own campaign is not
// emailed about themselves.
//
// Body: { kind: 'applied' | 'joined', company_id, creator_id?, name, note? }
//
// Env: RESEND_API_KEY, INVITE_FROM_EMAIL, CRON_SECRET.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { sendEmail, type EmailContent } from '../_shared/email.ts';

const WEB_URL = 'https://www.usenoni.app';

interface Body {
  kind?: unknown;
  company_id?: unknown;
  creator_id?: unknown;
  name?: unknown;
  note?: unknown;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);

  try {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('x-cron-secret') !== secret) {
      return jsonResponse({ error: 'unauthorized' }, 401);
    }

    const body = ((await req.json().catch(() => null)) ?? {}) as Body;
    const kind = text(body.kind);
    const companyId = text(body.company_id);
    const creatorId = text(body.creator_id);
    const who = text(body.name) || 'A creator';
    const note = text(body.note);
    if ((kind !== 'applied' && kind !== 'joined') || !companyId) {
      return jsonResponse({ error: 'kind and company_id are required' }, 400);
    }

    const admin = adminClient();
    const [{ data: company }, { data: admins, error }] = await Promise.all([
      admin.from('companies').select('name').eq('id', companyId).maybeSingle(),
      admin.from('company_members').select('profile_id').eq('company_id', companyId).eq('role', 'company_admin').is('removed_at', null),
    ]);
    if (error) throw error;
    const companyName = String(company?.name ?? '').trim() || 'your company';

    const subject = kind === 'applied' ? `${who} applied to your campaign!` : `${who} joined ${companyName}!`;
    const content: EmailContent =
      kind === 'applied'
        ? {
            preview: note || companyName,
            heading: subject,
            paragraphs: note ? [note] : [],
            cta: { label: 'View application', url: `${WEB_URL}/manager` },
          }
        : {
            preview: companyName,
            heading: subject,
            paragraphs: [],
            cta: { label: 'View creators', url: `${WEB_URL}/admin/team` },
          };

    let sent = 0;
    for (const a of admins ?? []) {
      if (a.profile_id === creatorId) continue;
      const { data: person } = await admin.auth.admin.getUserById(a.profile_id as string);
      const to = person.user?.email;
      if (!to) continue;
      try {
        await sendEmail({ to, subject, content });
        sent += 1;
      } catch (e) {
        console.error('notify-company email', kind, companyId, e instanceof Error ? e.message : e);
      }
    }
    return jsonResponse({ ok: true, sent });
  } catch (e) {
    console.error('notify-company', e instanceof Error ? e.message : e);
    return jsonResponse({ error: e instanceof Error ? e.message : 'failed' }, 500);
  }
});
