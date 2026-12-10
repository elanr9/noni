// Add link, start to finish on the server: a manager pastes a TikTok or
// Instagram post and can leave. The post is read, the new post is written,
// and a push says it is ready. Campaign managers.
//
//   POST { url, note?, auto? }  starts a run, answers { id } at once (auto: nobody waits on it, no push)
//   POST { id }             where the run stands:
//                             { status: 'reading', phase }
//                             { status: 'writing', brief_type, analysis }
//                             { status: 'ready', brief_type, analysis, result }   result is what brief-fill answers
//                             { status: 'failed', error }
//   POST { list: true }     the caller's runs for this company, newest first
//   POST { dismiss: id }    forgets a run (saved, or left)
//
// The read and the write each run in their own invocation, so neither is cut
// off by the other's share of the wall clock: when the read ends, this
// function calls itself (cron secret) with { id, step: 'write' }.

import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { aiCompany } from '../_shared/ai/spend.ts';
import { recipientsForProfiles, sendPush } from '../_shared/push.ts';
import { managerLink } from '../_shared/deep-link.ts';
import { socialHost } from '../_shared/scrapeSocial.ts';
import { writeBrief } from '../_shared/ai/briefEngine.ts';
import type { ReferenceAnalysis } from '../_shared/ai/contracts.ts';
import { analyzeReference, briefTypeOf, getAnalysisState, markAnalysisPending, REFERENCE_ANALYSIS_VERSION, STALE_RUN_MS } from '../_shared/ai/reference.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

type Admin = ReturnType<typeof adminClient>;
type Status = 'reading' | 'writing' | 'ready' | 'failed';
type Row = {
  id: string;
  company_id: string;
  created_by: string;
  url: string;
  note: string;
  auto: boolean;
  status: Status;
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};
type Body = { url?: string; note?: string; auto?: boolean; id?: string; list?: boolean; dismiss?: string; step?: string };

const COLUMNS = 'id, company_id, created_by, url, note, auto, status, result, error, created_at, updated_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const READ_FAILED = "Couldn't read that post. Try again.";
const WRITE_FAILED = "Couldn't write that post. Try again.";
/** A write still marked running after this long was cut off. */
const STALE_WRITE_MS = 6 * 60 * 1000;

const now = () => new Date().toISOString();

async function patch(admin: Admin, id: string, values: Record<string, unknown>, from?: Status): Promise<boolean> {
  let q = admin.from('reference_posts').update({ ...values, updated_at: now() }).eq('id', id);
  if (from) q = q.eq('status', from);
  const { data, error } = await q.select('id');
  if (error) console.error('reference-post update failed:', error.message);
  return (data ?? []).length > 0;
}

/** Starts the write in an invocation of its own. */
async function kickWrite(id: string): Promise<void> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/reference-post`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ id, step: 'write' }),
  });
  if (!res.ok) throw new Error(`write step refused: ${res.status}`);
  await res.body?.cancel();
}

/** What the app shows about the post that was read. */
function seen(analysis: ReferenceAnalysis): Record<string, unknown> {
  const a = analysis as ReferenceAnalysis & { slides?: unknown[] };
  return {
    brief_type: briefTypeOf(analysis),
    analysis: { platform: a.platform, media: a.media, author: a.author, duration_ms: a.duration_ms, slides: Array.isArray(a.slides) ? a.slides.length : 0, metrics: { views: a.metrics?.views ?? null } },
  };
}

/**
 * Moves a run on from where the read left it and answers where it stands.
 * Safe to call from anywhere, any number of times: the step from reading to
 * writing is claimed in one update, so the write starts once.
 */
async function advance(admin: Admin, row: Row): Promise<Record<string, unknown>> {
  const base = { id: row.id, url: row.url, note: row.note };
  if (row.status === 'failed') return { ...base, status: 'failed', error: row.error ?? READ_FAILED };

  const state = await getAnalysisState(admin, row.company_id, row.url, REFERENCE_ANALYSIS_VERSION);
  const read = state.status === 'done' ? seen(state.analysis) : {};

  if (row.status === 'ready') return { ...base, ...read, status: 'ready', result: row.result };

  if (row.status === 'writing') {
    if (Date.now() - Date.parse(row.updated_at) > STALE_WRITE_MS) {
      await patch(admin, row.id, { status: 'failed', error: WRITE_FAILED }, 'writing');
      return { ...base, status: 'failed', error: WRITE_FAILED };
    }
    return { ...base, ...read, status: 'writing' };
  }

  // reading
  if (state.status === 'done') {
    if (await patch(admin, row.id, { status: 'writing' }, 'reading')) {
      await kickWrite(row.id).catch(async (e) => {
        console.error('reference-post write start failed:', e instanceof Error ? e.message : e);
        await patch(admin, row.id, { status: 'failed', error: WRITE_FAILED }, 'writing');
      });
    }
    return { ...base, ...read, status: 'writing' };
  }
  if (state.status === 'failed') {
    await patch(admin, row.id, { status: 'failed', error: state.reason }, 'reading');
    return { ...base, status: 'failed', error: state.reason };
  }
  const startedAt = state.status === 'pending' && state.started_at ? Date.parse(state.started_at) : Date.parse(row.created_at);
  if (Date.now() - startedAt > STALE_RUN_MS) {
    await patch(admin, row.id, { status: 'failed', error: READ_FAILED }, 'reading');
    return { ...base, status: 'failed', error: READ_FAILED };
  }
  return { ...base, status: 'reading', phase: state.status === 'pending' ? state.phase : 'reading' };
}

/** Every run waiting on this post moves on. */
async function advanceWaiting(admin: Admin, companyId: string, url: string): Promise<void> {
  const { data } = await admin.from('reference_posts').select(COLUMNS).eq('company_id', companyId).eq('url', url).eq('status', 'reading');
  for (const row of (data ?? []) as Row[]) {
    await advance(admin, row).catch((e) => console.error('reference-post advance failed:', e instanceof Error ? e.message : e));
  }
}

/** Waits on a read someone else started (the web, a second run of the same link). */
async function waitForRead(admin: Admin, companyId: string, url: string): Promise<void> {
  const until = Date.now() + 4 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000));
    const state = await getAnalysisState(admin, companyId, url, REFERENCE_ANALYSIS_VERSION);
    if (state.status !== 'pending') return;
  }
}

async function write(admin: Admin, row: Row): Promise<void> {
  let result: Record<string, unknown> | null = null;
  let failure = WRITE_FAILED;
  // A write that drops is tried once more.
  for (let attempt = 0; attempt < 2 && !result; attempt += 1) {
    try {
      const out = await writeBrief(admin, { companyId: row.company_id, mode: 'guided', type: 'auto', copy: true, link: row.url, linkNotes: row.note.slice(0, 1000), userId: row.created_by });
      if ('titles' in out) throw new Error('no post written');
      result = {
        title: out.title,
        phrase: out.phrase,
        clips: out.clips,
        caption: out.caption,
        tags: out.tags,
        outline_note: out.outline_note ?? '',
        angle: out.angle,
        hooks: out.hooks,
        kill_reason: null,
        questions: [],
        reference_note: out.reference_note ?? null,
        warnings: out.warnings ?? [],
        type: out.type ?? 'Talking Head',
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      console.error('reference-post write failed:', message);
      if (/could not be read|could not be opened/i.test(message)) failure = message;
    }
  }
  if (!result) {
    await patch(admin, row.id, { status: 'failed', error: failure }, 'writing');
    return;
  }
  if (!(await patch(admin, row.id, { status: 'ready', result, error: null }, 'writing'))) return;
  // A reference video made into a post on its own: the app saves it, nobody is told.
  if (row.auto) return;
  try {
    const title = typeof result.title === 'string' ? result.title.trim() : '';
    await sendPush(admin, await recipientsForProfiles(admin, [row.created_by]), {
      title: 'Your post is ready!',
      body: title || 'Your post is ready!',
      data: { event: 'link_post_ready', company_id: row.company_id, deep_link: managerLink(row.company_id, 'link-post', row.id), reference_post_id: row.id },
    });
  } catch (e) {
    console.error('reference-post push failed:', e instanceof Error ? e.message : e);
  }
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as Body;

  // The write step, called by this function on itself.
  if (caller.kind === 'cron') {
    if (body.step !== 'write' || !body.id || !UUID.test(body.id)) return jsonResponse({ error: 'bad request' }, 400);
    const { data } = await admin.from('reference_posts').select(COLUMNS).eq('id', body.id).maybeSingle();
    const row = data as Row | null;
    if (!row || row.status !== 'writing') return jsonResponse({ error: 'not waiting on a write' }, 409);
    aiCompany(row.company_id);
    EdgeRuntime.waitUntil(
      write(admin, row).catch(async (e) => {
        console.error('reference-post write crashed:', e instanceof Error ? e.message : e);
        await patch(admin, row.id, { status: 'failed', error: WRITE_FAILED }, 'writing');
      }),
    );
    return jsonResponse({ status: 'writing' }, 202);
  }

  if (caller.role !== 'campaign_manager') return jsonResponse({ error: 'forbidden' }, 403);
  if (!caller.companyId) return jsonResponse({ error: 'no active company' }, 400);
  const companyId = caller.companyId;
  aiCompany(companyId);
  const mine = () => admin.from('reference_posts').select(COLUMNS).eq('company_id', companyId).eq('created_by', caller.userId);

  try {
    if (body.list) {
      const { data, error } = await mine().order('created_at', { ascending: false }).limit(20);
      if (error) throw new Error(error.message);
      const posts = [];
      for (const row of (data ?? []) as Row[]) {
        const at = await advance(admin, row);
        const result = at.result as { title?: unknown } | undefined;
        posts.push({ id: row.id, url: row.url, auto: row.auto, error: at.status === 'failed' ? (at.error ?? null) : null, status: at.status, title: typeof result?.title === 'string' ? result.title : null });
      }
      return jsonResponse({ posts });
    }

    if (body.dismiss) {
      if (!UUID.test(body.dismiss)) return jsonResponse({ error: 'bad request' }, 400);
      await admin.from('reference_posts').delete().eq('id', body.dismiss).eq('company_id', companyId).eq('created_by', caller.userId);
      return jsonResponse({ ok: true });
    }

    if (body.id) {
      if (!UUID.test(body.id)) return jsonResponse({ error: 'bad request' }, 400);
      const { data, error } = await mine().eq('id', body.id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return jsonResponse({ status: 'failed', error: READ_FAILED });
      return jsonResponse(await advance(admin, data as Row));
    }

    const url = body.url?.trim();
    if (!url || socialHost(url) === null) return jsonResponse({ error: 'Paste a TikTok or Instagram link.' }, 400);
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';

    const state = await getAnalysisState(admin, companyId, url, REFERENCE_ANALYSIS_VERSION);
    const running = state.status === 'pending' && Date.now() - (state.started_at ? Date.parse(state.started_at) : 0) < STALE_RUN_MS;
    // A post never read, or one whose last read failed, is read now.
    if (state.status !== 'done' && !running) await markAnalysisPending(admin, companyId, url);

    const { data: made, error } = await admin.from('reference_posts').insert({ company_id: companyId, created_by: caller.userId, url, note, auto: body.auto === true }).select(COLUMNS).single();
    if (error || !made) throw new Error(error?.message ?? 'no row');
    const row = made as Row;

    if (state.status === 'done') {
      await advance(admin, row);
    } else {
      EdgeRuntime.waitUntil(
        (running ? waitForRead(admin, companyId, url) : analyzeReference(admin, { companyId, url, force: true }).then(() => undefined))
          // The reason a read failed is stored on its row; advance carries it to the run.
          .catch(() => undefined)
          .then(() => advanceWaiting(admin, companyId, url)),
      );
    }
    return jsonResponse({ id: row.id }, 202);
  } catch (e) {
    console.error('reference-post failed:', e instanceof Error ? e.message : e);
    return jsonResponse({ error: 'Something went wrong. Try again.' }, 500);
  }
});
