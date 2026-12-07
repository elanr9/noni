// budget-reminder: a creator who cannot post because the company's creator
// budget is used up (migration 238) asks for it to be refilled.
//
// Emails every admin of the company, and Noni ops, who send the invoice that
// refills it (/ops/invoices). When an invoice is already out and unpaid, the
// admin's button pays that invoice.
//
// Body: { company_id }. Caller: a signed in member of the company.
// Answers { ok: true, sent: boolean }; sent is false when the admins were
// already emailed in the last 24 hours, or the budget is no longer empty.
//
// Env: RESEND_API_KEY, STRIPE_SECRET_KEY (for the invoice link, optional),
// LEADS_TO_EMAIL (ops inbox, optional).

import { adminClient, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { greet, sendEmail } from '../_shared/email.ts';

const WEB_URL = 'https://www.usenoni.app';
const OPS_TO = 'founders@usenoni.app';
const QUIET_MS = 24 * 60 * 60_000;

/** Where the admin pays the newest unpaid budget invoice, if there is one. */
async function openInvoiceUrl(admin: ReturnType<typeof adminClient>, companyId: string): Promise<string | null> {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return null;
  const { data } = await admin
    .from('company_budget_invoices')
    .select('stripe_invoice_id')
    .eq('company_id', companyId)
    .eq('status', 'open')
    .not('stripe_invoice_id', 'is', null)
    .order('period_start', { ascending: false })
    .limit(1)
    .maybeSingle();
  const id = data?.stripe_invoice_id as string | undefined;
  if (!id) return null;
  try {
    const res = await fetch(`https://api.stripe.com/v1/invoices/${id}`, { headers: { Authorization: `Bearer ${key}` } });
    const invoice = (await res.json()) as { status?: string; hosted_invoice_url?: string | null };
    return invoice.status === 'open' ? (invoice.hosted_invoice_url ?? null) : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);

  try {
    const admin = adminClient();
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: auth } = await admin.auth.getUser(token);
    const user = auth?.user;
    if (!user) return jsonResponse({ error: 'unauthorized' }, 401);

    const body = (await req.json().catch(() => null)) as { company_id?: unknown } | null;
    const companyId = typeof body?.company_id === 'string' ? body.company_id : '';
    if (!companyId) return jsonResponse({ error: 'company_id is required' }, 400);

    const { data: member } = await admin
      .from('company_members')
      .select('role')
      .eq('company_id', companyId)
      .eq('profile_id', user.id)
      .is('removed_at', null)
      .maybeSingle();
    if (!member) return jsonResponse({ error: 'forbidden' }, 403);

    // Only when the budget really cannot pay for one more post.
    const [{ data: funds, error: fundsError }, { data: rates, error: ratesError }] = await Promise.all([
      admin.rpc('company_post_funds', { p_company: companyId }),
      admin.rpc('company_pay_rates', { p_company_id: companyId }),
    ]);
    if (fundsError) throw fundsError;
    if (ratesError) throw ratesError;
    const r = (rates ?? {}) as { video_post_cents?: number; static_post_cents?: number; type_rates?: Record<string, number> };
    const need = Math.max(r.video_post_cents ?? 0, r.static_post_cents ?? 0, ...Object.values(r.type_rates ?? {}).map(Number).filter(Number.isFinite));
    if (Number(funds ?? 0) >= need) return jsonResponse({ ok: true, sent: false, funded: true });

    // One email a day per company: the claim is the lock.
    const now = new Date();
    const { data: claimed, error: claimError } = await admin
      .from('company_billing')
      .update({ budget_reminded_at: now.toISOString() })
      .eq('company_id', companyId)
      .or(`budget_reminded_at.is.null,budget_reminded_at.lt.${new Date(now.getTime() - QUIET_MS).toISOString()}`)
      .select('company_id');
    if (claimError) throw claimError;
    if (!claimed?.length) return jsonResponse({ ok: true, sent: false });

    const [{ data: company }, { data: creator }, { data: admins }, payUrl] = await Promise.all([
      admin.from('companies').select('name').eq('id', companyId).maybeSingle(),
      admin.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
      admin.from('company_members').select('profile_id').eq('company_id', companyId).eq('role', 'company_admin').is('removed_at', null),
      openInvoiceUrl(admin, companyId),
    ]);
    const name = String(company?.name ?? 'Your company');
    const who = String(creator?.full_name ?? '').trim() || 'A creator';

    let sent = 0;
    for (const a of admins ?? []) {
      const [{ data: person }, { data: profile }] = await Promise.all([
        admin.auth.admin.getUserById(a.profile_id as string),
        admin.from('profiles').select('full_name').eq('id', a.profile_id).maybeSingle(),
      ]);
      const to = person.user?.email;
      if (!to) continue;
      try {
        await sendEmail({
          to,
          subject: `${name}'s creator budget is used up`,
          content: {
            preview: `${who} could not post.`,
            heading: 'Your creator budget is used up',
            paragraphs: [
              greet(profile?.full_name as string | null, `${who} tried to post for ${name} and could not.`),
              'Creators post again as soon as the budget is refilled.',
            ],
            cta: payUrl ? { label: 'Pay invoice', url: payUrl } : { label: 'Open billing', url: `${WEB_URL}/admin/billing` },
          },
        });
        sent += 1;
      } catch (e) {
        console.error('budget-reminder admin email', companyId, e instanceof Error ? e.message : e);
      }
    }

    try {
      await sendEmail({
        to: Deno.env.get('LEADS_TO_EMAIL') ?? OPS_TO,
        subject: `${name} is out of creator budget`,
        content: {
          preview: `${who} could not post.`,
          heading: `${name} is out of budget`,
          paragraphs: [
            `${who} tried to post and could not.`,
            payUrl ? 'An invoice is out and not paid yet.' : 'No invoice is out. Send one to refill the balance.',
          ],
          cta: { label: 'Open invoices', url: `${WEB_URL}/ops/invoices` },
        },
      });
    } catch (e) {
      console.error('budget-reminder ops email', companyId, e instanceof Error ? e.message : e);
    }

    // Nobody was reached: let the next press try again.
    if (sent === 0) {
      await admin.from('company_billing').update({ budget_reminded_at: null }).eq('company_id', companyId);
    }
    return jsonResponse({ ok: true, sent: sent > 0 });
  } catch (e) {
    console.error('budget-reminder', e instanceof Error ? e.message : e);
    return jsonResponse({ error: 'failed' }, 500);
  }
});
