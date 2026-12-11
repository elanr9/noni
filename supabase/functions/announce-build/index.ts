// announce-build: tells everyone on Noni (creators and managers) there is a new version of Noni on
// TestFlight, with the link that opens it. One short email each, sent once
// per build: a build number already announced is not sent again.
//
// Body: { build: number, dry?: boolean }
//   build   the build number being announced (kept so a second call sends nothing)
//   dry     answer who would be emailed, send nothing
// Caller: cron (x-cron-secret), a platform admin, or the project's own service key.
// The email comes from Jake, Noni's CEO (owner 2026-12-11).
// Reply: { ok: true, sent: number, failed: string[], skipped?: 'already announced' } | { error }
//
// Env: RESEND_API_KEY.
import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { greet, sendEmail } from '../_shared/email.ts';

/** The public TestFlight link: it installs Noni and, for someone who has it, opens the update. */
const TESTFLIGHT_URL = 'https://testflight.apple.com/join/ZKwc5GCM';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return jsonResponse({ error: 'POST only' }, 405);
  const admin = adminClient();
  // The project's own service key counts, as it does for render-submission.
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const internal = serviceKey.length > 0 && token === serviceKey;
  const caller = internal ? null : await authenticate(req, admin);
  if (!internal && (!caller || (caller.kind !== 'cron' && !caller.platformAdmin))) return jsonResponse({ error: 'unauthorized' }, 401);

  const body = ((await req.json().catch(() => null)) ?? {}) as { build?: unknown; dry?: unknown };
  const build = typeof body.build === 'number' && Number.isInteger(body.build) && body.build > 0 ? body.build : null;
  if (!build) return jsonResponse({ error: 'build is required' }, 400);
  const dry = body.dry === true;

  // Everyone on Noni: creators and the people who manage them.
  const { data: members, error } = await admin.from('company_members').select('profile_id').is('removed_at', null);
  if (error) return jsonResponse({ error: error.message }, 500);
  const ids = [...new Set((members ?? []).map((m) => m.profile_id as string))];
  const { data: profiles } = await admin.from('profiles').select('id, full_name, onboarding_answers').in('id', ids);
  const people: { id: string; name: string | null; email: string; answers: Record<string, unknown> }[] = [];
  for (const p of profiles ?? []) {
    const { data } = await admin.auth.admin.getUserById(p.id as string);
    const email = data?.user?.email?.trim();
    if (!email) continue;
    const answers = p.onboarding_answers && typeof p.onboarding_answers === 'object' && !Array.isArray(p.onboarding_answers) ? (p.onboarding_answers as Record<string, unknown>) : {};
    people.push({ id: p.id as string, name: (p.full_name as string | null) ?? null, email, answers });
  }
  const due = people.filter((p) => !(typeof p.answers.build_announced === 'number' && p.answers.build_announced >= build));
  if (dry) return jsonResponse({ ok: true, would_send: due.length, already: people.length - due.length });

  let sent = 0;
  const failed: string[] = [];
  for (const p of due) {
    try {
      await sendEmail({
        to: p.email,
        fromName: 'Jake from Noni',
        subject: 'New Noni update',
        content: {
          preview: 'Please download the new Noni update.',
          heading: 'Update Noni',
          paragraphs: [greet(p.name, 'there is a new Noni update. Please download it in TestFlight.'), 'Jake, CEO of Noni'],
          cta: { label: 'Update in TestFlight', url: TESTFLIGHT_URL },
          steps: ['Open the link on your iPhone.', 'Tap Update next to Noni.'],
        },
      });
      sent += 1;
      await admin.from('profiles').update({ onboarding_answers: { ...p.answers, build_announced: build } }).eq('id', p.id);
    } catch (e) {
      console.error('announce-build: not sent', p.id, e);
      failed.push(p.id);
    }
  }
  return jsonResponse({ ok: true, sent, failed });
});
