// Scout: Noni finds creators for a company outside Noni. See engine.ts.
//
// POST { action: 'start', brief, platforms?, seeds?, min_followers?, max_followers?, want?, company_id?, search_id? }
//   Campaign managers for their company; the platform admin for any company
//   (company_id). Creates the run and plans it in the background.
//   search_id adds the run to that saved search ("Find more"); without it the
//   run starts a new saved search. A company gets SEARCHES_A_MONTH runs a
//   calendar month (New York); failed runs do not count. 200 { run }
//   `want` (words) and `filters` (values) say who the search must reach.
// POST { action: 'tick', run_id? }
//   Advances a run one step in the background. Cron (x-cron-secret) with no
//   run_id advances every active run. 202 { ok }
// POST { action: 'write', creator_id }
//   Writes the first message for one creator, the moment the company opens
//   them. 200 { dm, email_subject, email_body }

import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { aiCompany } from '../_shared/ai/spend.ts';
import { cleanHandle, makePlan, tick, writeOne, type Platform, type PoolFilters } from './engine.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const ACTIVE = ['planning', 'searching', 'enriching', 'vetting'];
/** Each search costs about $2 to $3 of Apify, so a company gets three a month. */
const SEARCHES_A_MONTH = 3;
type Body = {
  action?: string;
  company_id?: string;
  run_id?: string;
  brief?: string;
  platforms?: string[];
  seeds?: string[];
  min_followers?: number | null;
  max_followers?: number | null;
  /** Who the search must reach, from the board's filters. */
  want?: string;
  filters?: PoolFilters;
  creator_id?: string;
  search_id?: string;
};

const strings = (v: unknown, allowed: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)) : []);

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as Body;

  // ---------------------------------------------------------------- tick
  if (body.action === 'tick') {
    let ids: string[] = [];
    if (body.run_id) {
      const { data: run } = await admin.from('scout_runs').select('id, company_id').eq('id', body.run_id).maybeSingle();
      if (!run) return jsonResponse({ error: 'not found' }, 404);
      if (caller.kind === 'user' && !caller.platformAdmin && (caller.companyId !== run.company_id || caller.role !== 'campaign_manager')) {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      ids = [run.id];
    } else {
      if (caller.kind !== 'cron') return jsonResponse({ error: 'run_id is required' }, 400);
      const { data } = await admin.from('scout_runs').select('id').in('status', ACTIVE).limit(20);
      ids = (data ?? []).map((r) => r.id as string);
    }
    EdgeRuntime.waitUntil(Promise.all(ids.map((id) => tick(admin, id))));
    return jsonResponse({ ok: true, runs: ids.length }, 202);
  }

  // ---------------------------------------------------------------- write
  if (body.action === 'write') {
    if (caller.kind !== 'user' || !body.creator_id) return jsonResponse({ error: 'unauthorized' }, 401);
    const { data: row } = await admin.from('scout_creators').select('id, company_id').eq('id', body.creator_id).maybeSingle();
    if (!row) return jsonResponse({ error: 'not found' }, 404);
    if (!caller.platformAdmin && (caller.companyId !== row.company_id || caller.role !== 'campaign_manager')) {
      return jsonResponse({ error: 'forbidden' }, 403);
    }
    try {
      const written = await writeOne(admin, row.id as string);
      return jsonResponse(written ?? { error: 'not found' }, written ? 200 : 404);
    } catch (e) {
      console.error('scout write', e instanceof Error ? e.message : e);
      return jsonResponse({ error: 'Could not write the message. Try again.' }, 500);
    }
  }

  // ---------------------------------------------------------------- start
  if (body.action !== 'start') return jsonResponse({ error: 'unknown action' }, 400);
  if (caller.kind !== 'user') return jsonResponse({ error: 'unauthorized' }, 401);
  let companyId = caller.companyId;
  if (caller.platformAdmin && body.company_id) companyId = body.company_id;
  else if (caller.role !== 'campaign_manager') return jsonResponse({ error: 'forbidden' }, 403);
  if (!companyId) return jsonResponse({ error: 'no active company' }, 400);
  aiCompany(companyId);

  const { data: active } = await admin.from('scout_runs').select('*').eq('company_id', companyId).in('status', ACTIVE)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (active) return jsonResponse({ run: active, started: false });

  // A search Noni already paid for, kept when its company was deleted to
  // start over (migration 237), is played back for the company that comes
  // back with the same website: the run walks through the stages a search
  // goes through, a little over a minute in all, then the kept creators land
  // on it. Nothing is searched and nothing is spent. A first search only.
  if (!body.search_id) {
    const { data: keptId } = await admin.rpc('scout_kept_for', { p_company: companyId });
    if (typeof keptId === 'string' && keptId) {
      const { data: kept } = await admin.from('scout_kept_runs').select('brief, plan, title, counts').eq('id', keptId).maybeSingle();
      const { data: run, error } = await admin.from('scout_runs').insert({
        company_id: companyId,
        brief: (body.brief ?? '').trim().slice(0, 600) || (kept?.brief ?? ''),
        plan: {},
        status: 'planning',
        jobs: { replay: keptId },
        created_by: caller.userId,
        // Held for the whole playback so the cron leaves it alone.
        lease_until: new Date(Date.now() + 240_000).toISOString(),
      }).select('*').single();
      if (error || !run) return jsonResponse({ error: error?.message ?? 'Could not start' }, 500);
      const c = (kept?.counts ?? {}) as Record<string, number>;
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      EdgeRuntime.waitUntil((async () => {
        try {
          const set = (status: string, counts: Record<string, number>, more: Record<string, unknown> = {}) =>
            admin.from('scout_runs').update({ status, counts, ...more, updated_at: new Date().toISOString() }).eq('id', run.id).neq('status', 'done');
          await wait(12_000);
          await set('searching', { pool: c.pool ?? 0, shortlisted: c.pool ?? 0 }, { plan: kept?.plan ?? {}, title: kept?.title ?? null });
          await wait(18_000);
          await set('searching', { pool: c.pool ?? 0, accounts: Math.round((c.accounts ?? 0) * 0.6), shortlisted: Math.round((c.shortlisted ?? 0) * 0.4) });
          await wait(18_000);
          await set('enriching', { pool: c.pool ?? 0, accounts: c.accounts ?? 0, posts: Math.round((c.posts ?? 0) * 0.5), shortlisted: c.shortlisted ?? 0 });
          await wait(18_000);
          await set('vetting', { pool: c.pool ?? 0, accounts: c.accounts ?? 0, posts: c.posts ?? 0, shortlisted: c.shortlisted ?? 0, vetted: Math.round((c.vetted ?? 0) * 0.5), matches: Math.round((c.matches ?? 0) * 0.5) });
          await wait(14_000);
        } finally {
          await admin.rpc('scout_restore_kept', { p_run: run.id });
        }
      })());
      return jsonResponse({ run, started: true });
    }
  }

  if (!caller.platformAdmin) {
    // The month starts at midnight in New York, not 7pm the day before.
    const [m, y] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric', year: 'numeric' }).format(new Date()).split('/').map(Number);
    const month = new Date(Date.UTC(y, m - 1, 1, 5)).toISOString();
    const { count } = await admin.from('scout_runs').select('id', { count: 'exact', head: true })
      .eq('company_id', companyId).neq('status', 'failed').gte('created_at', month);
    if ((count ?? 0) >= SEARCHES_A_MONTH) return jsonResponse({ error: 'No searches left this month.' }, 429);
  }

  // Find more: the run joins a saved search of this company.
  let searchId: string | null = null;
  if (body.search_id) {
    const { data: head } = await admin.from('scout_runs').select('id, search_id, company_id').eq('id', body.search_id).maybeSingle();
    if (!head || head.company_id !== companyId) return jsonResponse({ error: 'Search not found' }, 404);
    searchId = (head.search_id as string | null) ?? (head.id as string);
  }

  const platforms = (body.platforms ?? ['tiktok', 'instagram']).filter((p): p is Platform => p === 'tiktok' || p === 'instagram');
  if (!platforms.length) return jsonResponse({ error: 'Pick TikTok or Instagram' }, 400);
  const seeds = [...new Set((body.seeds ?? []).map(cleanHandle).filter((s) => /^[a-z0-9._]{2,40}$/.test(s)))].slice(0, 5);
  const brief = (body.brief ?? '').trim().slice(0, 600);
  const want = typeof body.want === 'string' ? body.want.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  const f = body.filters ?? {};
  const filters: PoolFilters = {
    gender: strings(f.gender, ['female', 'male']),
    age: strings(f.age, ['18-24', '25-34', '35+']),
    kind: strings(f.kind, ['ugc', 'creator', 'niche']),
    on_camera: f.on_camera === true,
  };
  const bound = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

  const { data: run, error } = await admin.from('scout_runs').insert({
    company_id: companyId,
    brief,
    plan: {},
    status: 'planning',
    search_id: searchId,
    created_by: caller.userId,
    // Held while the plan is written so the cron does not plan it twice.
    lease_until: new Date(Date.now() + 140_000).toISOString(),
  }).select('*').single();
  if (error || !run) return jsonResponse({ error: error?.message ?? 'Could not start' }, 500);

  EdgeRuntime.waitUntil((async () => {
    try {
      const plan = await makePlan(admin, companyId, brief, {
        platforms,
        seeds,
        min_followers: bound(body.min_followers),
        max_followers: bound(body.max_followers),
        ...(want ? { want } : {}),
        filters,
      });
      await admin.from('scout_runs').update({
        plan,
        // A new saved search is named by its plan.
        ...(searchId ? {} : { title: plan.title || null }),
        lease_until: null,
        updated_at: new Date().toISOString(),
      }).eq('id', run.id);
      await tick(admin, run.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error('scout plan', message);
      await admin.from('scout_runs').update({ status: 'failed', error: message.slice(0, 500), lease_until: null }).eq('id', run.id);
    }
  })());
  return jsonResponse({ run, started: true });
});
