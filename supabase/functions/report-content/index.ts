// report-content: a signed-in user reports a message, a campaign listing or a
// creator profile (App Store guideline 1.2). The function checks the reporter
// can see the thing, stores who wrote it with an excerpt in content_reports
// (migration 179) and emails the founders, who act within 24 hours.
//
// Body: { kind, target_id, reason }
//   kind: 'message' | 'manager_message' | 'marketplace_message' | 'listing' | 'creator'
//   reason: 'spam' | 'harassment' | 'sexual' | 'violence' | 'other'
// At most 20 reports an hour per person.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { sendEmail } from '../_shared/email.ts';

const KINDS = ['message', 'manager_message', 'marketplace_message', 'listing', 'creator'] as const;
const REASONS = ['spam', 'harassment', 'sexual', 'violence', 'other'] as const;
type Kind = (typeof KINDS)[number];
type Reason = (typeof REASONS)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PER_HOUR = 20;
const OPS_URL = 'https://www.usenoni.app/ops';

type Target = { userId: string | null; companyId: string | null; excerpt: string };

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);

  const admin = adminClient();
  const authHeader = req.headers.get('Authorization') ?? '';
  const { data: auth } = await admin.auth.getUser(authHeader.replace('Bearer ', ''));
  const user = auth?.user;
  if (!user) return jsonResponse({ error: 'unauthorized' }, 401);

  const body = (await req.json().catch(() => null)) as { kind?: unknown; target_id?: unknown; reason?: unknown } | null;
  const kind = String(body?.kind ?? '') as Kind;
  const targetId = String(body?.target_id ?? '');
  const reason = String(body?.reason ?? '') as Reason;
  if (!KINDS.includes(kind) || !REASONS.includes(reason) || !UUID_RE.test(targetId)) {
    return jsonResponse({ error: 'bad_request' }, 400);
  }

  try {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin
      .from('content_reports')
      .select('id', { count: 'exact', head: true })
      .eq('reporter_id', user.id)
      .gte('created_at', since);
    if ((count ?? 0) >= PER_HOUR) return jsonResponse({ ok: true });

    const memberOf = async (companyId: string | null): Promise<boolean> => {
      if (!companyId) return false;
      const { data } = await admin
        .from('company_members')
        .select('profile_id')
        .eq('company_id', companyId)
        .eq('profile_id', user.id)
        .is('removed_at', null)
        .maybeSingle();
      return !!data;
    };

    let target: Target | null = null;
    if (kind === 'message') {
      const { data } = await admin.from('messages').select('author_id, creator_id, company_id, body').eq('id', targetId).maybeSingle();
      if (data && (data.creator_id === user.id || (await memberOf(data.company_id as string)))) {
        target = { userId: data.author_id as string | null, companyId: data.company_id as string | null, excerpt: String(data.body ?? '') };
      }
    } else if (kind === 'manager_message') {
      const { data } = await admin.from('manager_messages').select('author_id, company_id, body, media_kind').eq('id', targetId).maybeSingle();
      if (data && (await memberOf(data.company_id as string))) {
        target = { userId: data.author_id as string | null, companyId: data.company_id as string | null, excerpt: String(data.body ?? '') || `[${data.media_kind ?? 'media'}]` };
      }
    } else if (kind === 'marketplace_message') {
      const { data } = await admin.from('marketplace_messages').select('sender_id, company_id, application_id, body').eq('id', targetId).maybeSingle();
      if (data) {
        const { data: app } = await admin.from('marketplace_applications').select('creator_id').eq('id', data.application_id as string).maybeSingle();
        if (app?.creator_id === user.id || (await memberOf(data.company_id as string))) {
          target = { userId: data.sender_id as string | null, companyId: data.company_id as string | null, excerpt: String(data.body ?? '') };
        }
      }
    } else if (kind === 'listing') {
      const { data } = await admin.from('marketplace_listings').select('company_id, created_by, title, tagline').eq('id', targetId).maybeSingle();
      if (data) {
        target = { userId: data.created_by as string | null, companyId: data.company_id as string | null, excerpt: [data.title, data.tagline].filter(Boolean).join(' / ') };
      }
    } else {
      const { data } = await admin.from('profiles').select('id, full_name').eq('id', targetId).maybeSingle();
      if (data) target = { userId: data.id as string, companyId: null, excerpt: String(data.full_name ?? '') };
    }
    if (!target) return jsonResponse({ error: 'not_found' }, 404);

    const excerpt = target.excerpt.slice(0, 500);
    const { data: row, error } = await admin
      .from('content_reports')
      .insert({
        reporter_id: user.id,
        kind,
        target_id: targetId,
        target_user_id: target.userId,
        company_id: target.companyId,
        reason,
        excerpt,
      })
      .select('id')
      .single();
    if (error) throw error;

    // The report is saved either way; the email is how the founders hear at once.
    try {
      const names = new Map<string, string>();
      const ids = [user.id, target.userId].filter((v): v is string => !!v);
      const { data: people } = await admin.from('profiles').select('id, full_name').in('id', ids);
      for (const p of people ?? []) names.set(p.id as string, String(p.full_name ?? ''));
      await sendEmail({
        to: Deno.env.get('LEADS_TO_EMAIL') ?? 'founders@usenoni.app',
        subject: `Content reported in Noni: ${reason}`,
        content: {
          preview: 'Review within 24 hours',
          heading: `Reported for ${reason}`,
          paragraphs: [
            `Reported by ${names.get(user.id) || user.email || user.id}.`,
            `About ${target.userId ? names.get(target.userId) || target.userId : 'a company'} (${kind}).`,
            excerpt ? `"${excerpt}"` : 'No text.',
            `Report ${row.id}. Remove the content and the account if it breaks the terms.`,
          ],
          cta: { label: 'Open ops', url: OPS_URL },
        },
      });
    } catch (e) {
      console.error('report-content email', e instanceof Error ? e.message : e);
    }

    return jsonResponse({ ok: true });
  } catch (e) {
    console.error('report-content', e instanceof Error ? e.message : e);
    return jsonResponse({ error: 'failed' }, 500);
  }
});
