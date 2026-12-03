// company-lead: the company side of the app's Get Started chat, before any
// account exists. The same as the website's (noni-web app/apply/company/
// actions.ts): each answer is saved on a company_leads row as it is given,
// so a lead that stops halfway still reaches ops, and a finished one tells
// the founders at once (a leads row kind "call", sent on by notify-lead).
// Companies never make an account here: ops invites them after the call.
//
// POST { action: 'save', id: string | null, name, field, value }   -> { id }
//      The first save (the work email) makes the lead.
// POST { action: 'finish', id }                                    -> { id }
// POST { action: 'booked', id }                                    -> { id }
//
// The row id (a random uuid the app holds) is the only handle; a lead can
// only be changed for two days and until ops has invited it.

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';

type Field = 'email' | 'company' | 'website' | 'role';
const FIELDS: ReadonlySet<string> = new Set<Field>(['email', 'company', 'website', 'role']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f-]{36}$/;
const EXPIRED = 'This chat has expired. Start again from Get started.';

function clean(value: unknown, max = 200): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, max);
}

/** "acme.com", "https://acme.com/x" give "www.acme.com", as the website stores it. */
function wwwHost(url: string): string {
  const host = url
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
  if (!host) return '';
  return host.startsWith('www.') ? host : `www.${host}`;
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);

  const db = adminClient();
  const body = ((await req.json().catch(() => null)) ?? {}) as { action?: string; id?: string | null; name?: string; field?: string; value?: unknown };

  const openLead = async (id: unknown) => {
    if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
    const { data } = await db.from('company_leads').select('id, name, email, company, website, answers, status, finished_at, created_at').eq('id', id).maybeSingle();
    if (!data) return null;
    const fresh = Date.parse(data.created_at) > Date.now() - 2 * 86400_000;
    const editable = data.status === 'new' || data.status === 'call_booked';
    return fresh && editable ? data : null;
  };

  if (body.action === 'save') {
    const field = String(body.field ?? '');
    if (!FIELDS.has(field)) return jsonResponse({ error: 'Unknown question' }, 400);
    let value = clean(body.value);
    if (field === 'website') value = wwwHost(value);
    if (field === 'email') {
      value = value.toLowerCase();
      if (!EMAIL_RE.test(value)) return jsonResponse({ error: 'That email does not look right.' }, 400);
    }
    if (!value) return jsonResponse({ error: 'Type an answer.' }, 400);

    if (!body.id) {
      if (field !== 'email') return jsonResponse({ error: 'Start with your work email.' }, 400);
      const ua = req.headers.get('user-agent')?.slice(0, 300) ?? null;
      const { data, error } = await db
        .from('company_leads')
        .insert({ name: clean(body.name, 60) || null, email: value, user_agent: ua ? `app ${ua}` : 'app' })
        .select('id')
        .single();
      if (error || !data) return jsonResponse({ error: 'That did not save. Try again.' }, 500);
      return jsonResponse({ id: data.id, value });
    }

    const lead = await openLead(body.id);
    if (!lead) return jsonResponse({ error: EXPIRED }, 410);
    const { error } = await db
      .from('company_leads')
      .update({ [field]: value, updated_at: new Date().toISOString() })
      .eq('id', lead.id);
    if (error) return jsonResponse({ error: 'That did not save. Try again.' }, 500);
    return jsonResponse({ id: lead.id, value });
  }

  if (body.action === 'finish') {
    const lead = await openLead(body.id);
    if (!lead) return jsonResponse({ error: EXPIRED }, 410);
    if (lead.finished_at) return jsonResponse({ id: lead.id });
    await db.from('company_leads').update({ finished_at: new Date().toISOString() }).eq('id', lead.id);
    await db.from('leads').insert({
      kind: 'call',
      name: lead.name || lead.email || 'New company',
      email: lead.email ?? '',
      company: lead.company,
      website: lead.website,
      message: 'Finished the Get started chat in the app. Booking their call now.',
      source: 'get_started',
    });
    return jsonResponse({ id: lead.id });
  }

  if (body.action === 'booked') {
    const lead = await openLead(body.id);
    if (!lead) return jsonResponse({ error: 'Not found.' }, 404);
    const now = new Date().toISOString();
    await db.from('company_leads').update({ status: 'call_booked', call_booked_at: now, updated_at: now }).eq('id', lead.id).eq('status', 'new');
    return jsonResponse({ id: lead.id });
  }

  return jsonResponse({ error: 'Unknown action' }, 400);
});
