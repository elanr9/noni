// agreement-signed: emails both sides their copy of a creator agreement the
// moment it is signed. Called by the database (archive_signed_agreement,
// migration 188) with the cron secret, never by a client.
//
// The creator gets it at their sign-in address; the company's admins and the
// manager who accepted the creator get it at theirs. The button opens the
// permanent signed copy on the site (www.usenoni.app/agreements/<id>), which
// only the creator, the company's managers and Noni can open.
//
// Body: { agreement_id: string }   a signed_agreements id.

import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { sendEmail } from '../_shared/email.ts';

const WEB_URL = 'https://www.usenoni.app';

type Agreement = {
  id: string;
  company_id: string;
  creator_id: string;
  company_name: string;
  signed_name: string;
  campaign_title: string | null;
  contract_title: string;
  signed_at: string;
  company_signed_by: string | null;
};

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);

  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller || caller.kind !== 'cron') return jsonResponse({ error: 'unauthorized' }, 401);

  const body = (await req.json().catch(() => null)) as { agreement_id?: unknown } | null;
  const id = String(body?.agreement_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonResponse({ error: 'agreement_id required' }, 400);

  const { data } = await admin
    .from('signed_agreements')
    .select('id, company_id, creator_id, company_name, signed_name, campaign_title, contract_title, signed_at, company_signed_by')
    .eq('id', id)
    .maybeSingle();
  const a = data as Agreement | null;
  if (!a) return jsonResponse({ error: 'not found' }, 404);

  const url = `${WEB_URL}/agreements/${a.id}`;
  const day = new Date(a.signed_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const campaign = a.campaign_title?.trim() || a.company_name;

  const emailOf = async (userId: string): Promise<string | null> => {
    const { data: u } = await admin.auth.admin.getUserById(userId);
    return u.user?.email?.trim().toLowerCase() || null;
  };

  const { data: members } = await admin
    .from('company_members')
    .select('profile_id, role')
    .eq('company_id', a.company_id)
    .is('removed_at', null)
    .eq('role', 'company_admin');
  const companyIds = new Set<string>(((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id));
  if (a.company_signed_by) companyIds.add(a.company_signed_by);
  companyIds.delete(a.creator_id);

  let sent = 0;
  const failed: string[] = [];
  const send = async (to: string | null, subject: string, paragraph: string) => {
    if (!to) return;
    try {
      await sendEmail({
        to,
        subject,
        content: {
          preview: subject,
          heading: 'Agreement signed',
          paragraphs: [paragraph],
          cta: { label: 'Open agreement', url },
          footnote: 'Keep this email. The link opens your signed copy.',
        },
      });
      sent += 1;
    } catch (e) {
      failed.push(e instanceof Error ? e.message : String(e));
    }
  };

  await send(
    await emailOf(a.creator_id),
    `Your signed agreement with ${a.company_name}`,
    `You signed the ${a.contract_title} with ${a.company_name} for ${campaign} on ${day}.`,
  );
  for (const profileId of companyIds) {
    await send(
      await emailOf(profileId),
      `${a.signed_name} signed`,
      `${a.signed_name} signed the ${a.contract_title} for ${campaign} on ${day}.`,
    );
  }

  if (failed.length) console.error('agreement-signed', a.id, failed.join('; '));
  return jsonResponse({ ok: failed.length === 0, sent });
});
