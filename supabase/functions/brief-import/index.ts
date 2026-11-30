// Upload a brief, get a set of posts. The Briefs tab's "Upload brief" flow:
//
// POST { action: 'plan', files?: [{ path, name?, mime? }], links?: string[] }
//   Answers as server sent events, so the app shows each step as it happens:
//     sources  { read: [{ name, kind }], skipped: [{ name, reason }] }
//     post     { index, title, type, origin, angle, hook, source, direction }
//              one per post, the moment it is found
//     ready    { import_id }   the rules are stored; posts can be written now
//     result   { import_id, count, skipped }
//     error    { message }     a sentence the manager can act on
//   The documents decide how many posts there are.
// POST { action: 'write', import_id, post }
//   Writes one listed post (`post` is a post event, sent back as it came).
//   Answers the same body as brief-fill's guided mode
//   ({ title, phrase, clips, caption, tags, angle, hooks, warnings }), so the
//   app saves it exactly as it saves a Fill in with AI result.
// POST { action: 'done', import_id }
//   The manager saved or left: the uploaded files are removed.
//
// The website calls 'write' for every post at once and shows each as it lands,
// so no single request has to outlive the edge runtime's limit.
//
// The app runs the whole thing here instead, so the manager can leave:
// POST { action: 'plan', background: true, files?, links? }
//   Answers { import_id } at once. The posts are listed, each is written in
//   an invocation of its own (this function calls itself with the cron
//   secret), and a push says when they are all ready.
// POST { action: 'status', import_id }
//   { status: 'reading' | 'listed' | 'ready' | 'failed', reason, skipped,
//     posts: [{ index, ...post, status: 'queued' | 'writing' | 'done' | 'failed', result }] }
// POST { action: 'rewrite', import_id, index }   writes one post again
// POST { action: 'list' }   the caller's runs that are not done with

import { addSource } from '../_shared/ai/brain.ts';
import { type ImportPlan, type ImportPost, type ImportRules, ImportUnreadableError, liftRules, listPosts, tidyPost, writeImport } from '../_shared/ai/briefImport.ts';
import { DocReadError, type ImageType, type ReadDoc, readFile, readLinkAll, toBase64 } from '../_shared/ai/docText.ts';
import { managerLink } from '../_shared/deep-link.ts';
import { recipientsForProfiles, sendPush } from '../_shared/push.ts';
import { adminClient, authenticate, handleCors, jsonResponse, type SseEmit, sseResponse, streamJsonResponse, wantsSse } from '../_shared/wp8.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const BUCKET = 'brief-imports';
const MAX_SOURCES = 8;
/** Files of an import nobody finished are removed the next time the company uploads. */
const STALE_MS = 6 * 60 * 60 * 1000;

type Body = {
  action?: string;
  files?: Array<{ path?: unknown; name?: unknown; mime?: unknown }>;
  links?: unknown[];
  import_id?: unknown;
  post?: unknown;
  /** Builds from before posts were streamed name the post by its place in the stored list. */
  index?: unknown;
  /** The run goes on without the caller: answer at once, write every post here, push when ready. */
  background?: unknown;
};

/** A document as the import row keeps it, so every write can read it again. */
type StoredSource =
  // A Word file, a sheet or a text file is kept as its text; `path` is the upload it was read from, removed when the import is done.
  | { kind: 'text'; name: string; text: string; path?: string }
  | { kind: 'pdf'; name: string; path: string }
  | { kind: 'image'; name: string; path: string; mediaType: ImageType };

type Admin = ReturnType<typeof adminClient>;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const reasonOf = (e: unknown, fallback: string): string => (e instanceof DocReadError ? e.message : fallback);

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Where each document can be read again: text in the row, files in the bucket. */
async function storeSources(admin: Admin, companyId: string, importId: string, docs: { doc: ReadDoc; path: string | null }[]): Promise<StoredSource[]> {
  return await Promise.all(docs.map(async ({ doc, path }, i): Promise<StoredSource> => {
    if (doc.kind === 'text') return { kind: 'text', name: doc.name, text: doc.text, ...(path ? { path } : {}) };
    let at = path;
    if (!at) {
      // A file that came from a link has no copy in the bucket yet.
      at = `${companyId}/${importId}-${i}`;
      const { error } = await admin.storage.from(BUCKET).upload(at, fromBase64(doc.base64), { contentType: doc.kind === 'pdf' ? 'application/pdf' : doc.mediaType, upsert: true });
      if (error) throw new Error(`could not keep ${doc.name}: ${error.message}`);
    }
    return doc.kind === 'pdf' ? { kind: 'pdf', name: doc.name, path: at } : { kind: 'image', name: doc.name, path: at, mediaType: doc.mediaType };
  }));
}

async function loadSources(admin: Admin, sources: StoredSource[]): Promise<ReadDoc[]> {
  const docs = await Promise.all(sources.map(async (s): Promise<ReadDoc | null> => {
    if (s.kind === 'text') return { kind: 'text', name: s.name, text: s.text };
    const { data, error } = await admin.storage.from(BUCKET).download(s.path);
    if (error || !data) {
      console.error('brief-import: stored file not read', s.path, error);
      return null;
    }
    const base64 = toBase64(new Uint8Array(await data.arrayBuffer()));
    return s.kind === 'pdf' ? { kind: 'pdf', name: s.name, base64 } : { kind: 'image', name: s.name, base64, mediaType: s.mediaType };
  }));
  return docs.filter((d): d is ReadDoc => !!d);
}

const pathsOf = (sources: unknown): string[] =>
  (Array.isArray(sources) ? sources : []).flatMap((s) => (s && typeof s.path === 'string' ? [s.path as string] : []));

/** Removes files left in the company's folder by imports nobody finished. Never throws. */
async function sweep(admin: Admin, companyId: string, keep: Set<string>): Promise<void> {
  try {
    const { data } = await admin.storage.from(BUCKET).list(companyId, { limit: 200 });
    const old = (data ?? [])
      .filter((f) => f.created_at && Date.now() - new Date(f.created_at).getTime() > STALE_MS)
      .map((f) => `${companyId}/${f.name}`)
      .filter((p) => !keep.has(p));
    if (old.length) await admin.storage.from(BUCKET).remove(old);
  } catch (e) {
    console.error('brief-import: sweep failed', e);
  }
}

// ---------------------------------------------------------------- a run that goes on without the caller

/** Posts of a run written at once. Each is its own invocation. */
const WRITE_PARALLEL = 10;
/** The first write reads the documents and leaves them cached; the rest start this long after it. */
const WARM_MS = 2500;
/** A step still marked running after this long was cut off. */
const STALE_MS_RUN = 6 * 60 * 1000;
const READ_FAILED = "Couldn't read that brief. Try again.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PostRow = { import_id: string; index: number; post: ImportPost; status: 'queued' | 'writing' | 'done' | 'failed'; result: Record<string, unknown> | null; updated_at: string };
type RunRow = { id: string; company_id: string; created_by: string | null; status: 'reading' | 'listed' | 'ready' | 'failed' | null; error: string | null; name: string | null; skipped: unknown; plan: ImportPlan; sources: StoredSource[]; created_at: string; updated_at: string };

const stamp = () => new Date().toISOString();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function fillBody(result: Awaited<ReturnType<typeof writeImport>>): Record<string, unknown> {
  return {
    title: result.title,
    phrase: result.phrase,
    clips: result.clips,
    caption: result.caption,
    tags: result.tags,
    outline_note: result.outline_note ?? '',
    angle: result.angle,
    hooks: result.hooks,
    kill_reason: null,
    questions: [],
    reference_note: null,
    warnings: result.warnings ?? [],
  };
}

async function kickWrite(importId: string, index: number): Promise<void> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/brief-import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ action: 'write', import_id: importId, index, background: true }),
  });
  if (!res.ok) throw new Error(`write step refused: ${res.status}`);
  await res.body?.cancel();
}

/** Starts queued posts while there is room. Each is claimed in one update, so it is written once. */
async function pump(admin: Admin, importId: string, room = WRITE_PARALLEL): Promise<void> {
  const { data } = await admin.from('brief_import_posts').select('index, status').eq('import_id', importId).in('status', ['queued', 'writing']).order('index');
  const rows = (data ?? []) as { index: number; status: string }[];
  let free = room - rows.filter((r) => r.status === 'writing').length;
  for (const r of rows) {
    if (free <= 0) break;
    if (r.status !== 'queued') continue;
    const { data: got } = await admin.from('brief_import_posts').update({ status: 'writing', updated_at: stamp() }).eq('import_id', importId).eq('index', r.index).eq('status', 'queued').select('index');
    if (!got?.length) continue;
    free -= 1;
    await kickWrite(importId, r.index).catch(async (e) => {
      console.error('brief-import: write not started', e instanceof Error ? e.message : e);
      await admin.from('brief_import_posts').update({ status: 'failed', updated_at: stamp() }).eq('import_id', importId).eq('index', r.index).eq('status', 'writing');
    });
  }
}

/** Every post is listed and none is still being written: the run is ready, and its push goes out once. */
async function settle(admin: Admin, importId: string): Promise<void> {
  const { data: left } = await admin.from('brief_import_posts').select('index').eq('import_id', importId).in('status', ['queued', 'writing']).limit(1);
  if (left?.length) return;
  const { data: claimed } = await admin.from('brief_imports').update({ status: 'ready', updated_at: stamp() }).eq('id', importId).eq('status', 'listed').select('company_id, created_by, name');
  const run = claimed?.[0] as { company_id: string; created_by: string | null; name: string | null } | undefined;
  if (!run?.created_by) return;
  const { count } = await admin.from('brief_import_posts').select('index', { count: 'exact', head: true }).eq('import_id', importId).eq('status', 'done');
  if (!count) return;
  try {
    const line = count === 1 ? 'Your post is ready!' : 'Your posts are ready!';
    await sendPush(admin, await recipientsForProfiles(admin, [run.created_by]), {
      title: line,
      body: run.name ? `${count === 1 ? '1 post' : `${count} posts`} from ${run.name}` : line,
      data: { event: 'brief_import_ready', company_id: run.company_id, deep_link: managerLink(run.company_id, 'brief-import', importId), import_id: importId },
    });
  } catch (e) {
    console.error('brief-import: push failed', e instanceof Error ? e.message : e);
  }
}

/** One post of a run, written and stored. Never throws. */
async function writeStored(admin: Admin, importId: string, index: number): Promise<void> {
  const done = (values: Record<string, unknown>) => admin.from('brief_import_posts').update({ ...values, updated_at: stamp() }).eq('import_id', importId).eq('index', index).eq('status', 'writing');
  try {
    const [{ data: run }, { data: row }] = await Promise.all([
      admin.from('brief_imports').select('company_id, plan, sources').eq('id', importId).maybeSingle(),
      admin.from('brief_import_posts').select('post, status').eq('import_id', importId).eq('index', index).maybeSingle(),
    ]);
    const post = tidyPost((row as { post?: Partial<ImportPost> } | null)?.post);
    if (!run || !post || (row as { status?: string }).status !== 'writing') return;
    const plan = run.plan as ImportPlan;
    const docs = await loadSources(admin, (run.sources ?? []) as StoredSource[]);
    const rules: ImportRules = { product: plan.product ?? '', guidance: plan.guidance ?? '', claims: Array.isArray(plan.claims) ? plan.claims : [] };
    let result: Record<string, unknown> | null = null;
    // A write that drops is tried once more.
    for (let attempt = 0; attempt < 2 && !result; attempt += 1) {
      try {
        result = fillBody(await writeImport(admin, { companyId: run.company_id as string, rules, post, docs }));
      } catch (e) {
        console.error('brief-import: post not written', index, e instanceof Error ? e.message : e);
      }
    }
    await done(result ? { status: 'done', result } : { status: 'failed' });
  } catch (e) {
    console.error('brief-import: write crashed', index, e instanceof Error ? e.message : e);
    await done({ status: 'failed' });
  }
  await pump(admin, importId).catch(() => undefined);
  await settle(admin, importId).catch(() => undefined);
}

/** Where a run stands, with anything that was cut off marked as failed and anything waiting moved on. */
async function standing(admin: Admin, run: RunRow): Promise<Record<string, unknown>> {
  let status = run.status;
  let error = run.error;
  if (status === 'reading' && Date.now() - Date.parse(run.created_at) > STALE_MS_RUN) {
    status = 'failed';
    error = READ_FAILED;
    await admin.from('brief_imports').update({ status, error, updated_at: stamp() }).eq('id', run.id).eq('status', 'reading');
  }
  const { data } = await admin.from('brief_import_posts').select('import_id, index, post, status, result, updated_at').eq('import_id', run.id).order('index');
  const rows = (data ?? []) as PostRow[];
  const cut = rows.filter((r) => r.status === 'writing' && Date.now() - Date.parse(r.updated_at) > STALE_MS_RUN);
  for (const r of cut) {
    r.status = 'failed';
    await admin.from('brief_import_posts').update({ status: 'failed', updated_at: stamp() }).eq('import_id', run.id).eq('index', r.index).eq('status', 'writing');
  }
  if (status === 'listed') {
    if (rows.some((r) => r.status === 'queued')) await pump(admin, run.id).catch(() => undefined);
    else if (!rows.some((r) => r.status === 'writing')) {
      await settle(admin, run.id).catch(() => undefined);
      status = 'ready';
    }
  }
  return {
    import_id: run.id,
    name: run.name ?? '',
    status,
    // Not `error`: the app's caller throws on a body that carries one.
    reason: error,
    skipped: Array.isArray(run.skipped) ? run.skipped : [],
    posts: rows.map((r) => ({ index: r.index, ...r.post, status: r.status, result: r.status === 'done' ? r.result : null })),
  };
}

const RUN_COLUMNS = 'id, company_id, created_by, status, error, name, skipped, plan, sources, created_at, updated_at';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);

  // One post of a run, started by this function on itself.
  if (caller.kind === 'cron') {
    const step = ((await req.json().catch(() => null)) ?? {}) as Body;
    const importId = str(step.import_id, 60);
    const index = Number(step.index);
    if (step.action !== 'write' || !UUID.test(importId) || !Number.isInteger(index) || index < 0) return jsonResponse({ error: 'bad request' }, 400);
    EdgeRuntime.waitUntil(writeStored(admin, importId, index));
    return jsonResponse({ status: 'writing' }, 202);
  }
  if (caller.role !== 'campaign_manager') return jsonResponse({ error: 'forbidden' }, 403);
  if (!caller.companyId) return jsonResponse({ error: 'no active company' }, 400);
  const companyId = caller.companyId;

  const body = ((await req.json().catch(() => null)) ?? {}) as Body;

  if (body.action === 'write') {
    const importId = str(body.import_id, 60);
    const sent = tidyPost(body.post as Partial<ImportPost>);
    const index = Number(body.index);
    if (!importId || (!sent && !(Number.isInteger(index) && index >= 0))) return jsonResponse({ error: 'import_id and post are required' }, 400);
    return streamJsonResponse(async () => {
      const { data: row } = await admin.from('brief_imports').select('plan, sources').eq('id', importId).eq('company_id', companyId).maybeSingle();
      if (!row) return { error: 'That upload was not found. Add the brief again.' };
      const plan = row.plan as ImportPlan;
      const docs = await loadSources(admin, (row.sources ?? []) as StoredSource[]);
      const rules: ImportRules = { product: plan.product ?? '', guidance: plan.guidance ?? '', claims: Array.isArray(plan.claims) ? plan.claims : [] };
      const post = sent ?? tidyPost(plan.posts?.[index]);
      if (!post) return { error: 'That post was not found. Add the brief again.' };
      const result = await writeImport(admin, { companyId, rules, post, docs });
      return {
        title: result.title,
        phrase: result.phrase,
        clips: result.clips,
        caption: result.caption,
        tags: result.tags,
        outline_note: result.outline_note ?? '',
        angle: result.angle,
        hooks: result.hooks,
        kill_reason: null,
        questions: [],
        reference_note: null,
        warnings: result.warnings ?? [],
      };
    });
  }

  if (body.action === 'done') {
    const importId = str(body.import_id, 60);
    if (!importId) return jsonResponse({ error: 'import_id is required' }, 400);
    const { data: row } = await admin.from('brief_imports').select('sources').eq('id', importId).eq('company_id', companyId).maybeSingle();
    const paths = pathsOf(row?.sources).filter((p) => p.startsWith(`${companyId}/`));
    if (paths.length) await admin.storage.from(BUCKET).remove(paths).catch(() => undefined);
    if (UUID.test(importId)) await admin.from('brief_imports').update({ done_at: stamp() }).eq('id', importId).eq('company_id', companyId);
    return jsonResponse({ ok: true });
  }

  if (body.action === 'status' || body.action === 'rewrite') {
    const importId = str(body.import_id, 60);
    if (!UUID.test(importId)) return jsonResponse({ error: 'import_id is required' }, 400);
    const { data: run } = await admin.from('brief_imports').select(RUN_COLUMNS).eq('id', importId).eq('company_id', companyId).maybeSingle();
    if (!run || !(run as RunRow).status) return jsonResponse({ status: 'failed', reason: 'That upload was not found. Add the brief again.', posts: [] });
    if (body.action === 'rewrite') {
      const index = Number(body.index);
      if (!Number.isInteger(index) || index < 0) return jsonResponse({ error: 'index is required' }, 400);
      await admin.from('brief_import_posts').update({ status: 'queued', result: null, updated_at: stamp() }).eq('import_id', importId).eq('index', index).in('status', ['failed', 'done']);
      // Back to waiting on a post, so the push goes out again only if the manager is away when it lands.
      await admin.from('brief_imports').update({ status: 'listed', updated_at: stamp() }).eq('id', importId).eq('status', 'ready');
      await pump(admin, importId).catch(() => undefined);
      return jsonResponse({ ok: true });
    }
    return jsonResponse(await standing(admin, run as RunRow));
  }

  if (body.action === 'list') {
    const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const { data } = await admin.from('brief_imports').select(RUN_COLUMNS).eq('company_id', companyId).eq('created_by', caller.userId).not('status', 'is', null).is('done_at', null).gte('created_at', since).order('created_at', { ascending: false }).limit(5);
    const imports = [];
    for (const run of (data ?? []) as RunRow[]) {
      const at = await standing(admin, run);
      const made = (at.posts as { status: string }[]).filter((p) => p.status === 'done').length;
      imports.push({ id: run.id, name: run.name ?? '', status: at.status === 'ready' ? (made ? 'ready' : 'failed') : at.status === 'failed' ? 'failed' : 'making', count: made });
    }
    return jsonResponse({ imports });
  }

  if (body.action !== 'plan') return jsonResponse({ error: 'unknown action' }, 400);

  const files = (Array.isArray(body.files) ? body.files : [])
    .map((f) => ({ path: str(f?.path, 400), name: str(f?.name, 200), mime: str(f?.mime, 100) }))
    .filter((f) => f.path)
    .slice(0, MAX_SOURCES);
  const links = (Array.isArray(body.links) ? body.links : []).map((l) => str(l, 800)).filter(Boolean).slice(0, MAX_SOURCES);
  if (!files.length && !links.length) return jsonResponse({ error: 'Add a file or a link first.' }, 400);
  for (const f of files) {
    if (!f.path.startsWith(`${companyId}/`) || f.path.includes('..')) return jsonResponse({ error: 'That file belongs to another company.' }, 403);
  }

  const background = body.background === true;
  const importId = crypto.randomUUID();

  const work = async (emit: SseEmit): Promise<Record<string, unknown>> => {
    void sweep(admin, companyId, new Set(files.map((f) => f.path)));
    const skipped: Array<{ name: string; reason: string }> = [];

    const read = (await Promise.all([
      ...files.map(async (f) => {
        const name = f.name || f.path.split('/').pop() || 'Document';
        try {
          const { data, error } = await admin.storage.from(BUCKET).download(f.path);
          if (error || !data) throw new DocReadError(`${name} did not finish uploading. Try it again.`);
          // The upload is the file itself; what is found inside it (pictures, link addresses) has no copy in the bucket yet.
          return readFile(new Uint8Array(await data.arrayBuffer()), name, f.mime).map((doc, i) => ({ doc, path: i === 0 ? (f.path as string | null) : null, main: i === 0 }));
        } catch (e) {
          console.error('brief-import: file not read', name, e);
          skipped.push({ name, reason: reasonOf(e, `${name} could not be read. Export it as a PDF and try again.`) });
          return [];
        }
      }),
      ...links.map(async (link) => {
        try {
          return (await readLinkAll(link)).map((doc, i) => ({ doc, path: null as string | null, main: i === 0 }));
        } catch (e) {
          console.error('brief-import: link not read', link, e);
          skipped.push({ name: link, reason: reasonOf(e, 'That link could not be read. Add the file instead.') });
          return [];
        }
      }),
    ])).flat();

    emit('sources', { read: read.filter((r) => r.main).map((r) => ({ name: r.doc.name, kind: r.doc.kind })), skipped });
    if (background) await admin.from('brief_imports').update({ skipped, name: read.find((r) => r.main)?.doc.name ?? null, updated_at: stamp() }).eq('id', importId);
    if (!read.length) throw new Error(skipped[0]?.reason ?? 'Nothing could be read.');
    const docs = read.map((r) => r.doc);
    // A run that goes on without the caller keeps each post as it is found and writes it here.
    let rulesStored: Promise<unknown> = Promise.resolve();
    let warmed: Promise<void> | null = null;
    const keeping: Promise<unknown>[] = [];
    const keep = (post: ImportPost, index: number) => {
      keeping.push(
        (async () => {
          const { error } = await admin.from('brief_import_posts').upsert({ import_id: importId, index, post, status: 'queued', updated_at: stamp() }, { onConflict: 'import_id,index', ignoreDuplicates: true });
          if (error) return console.error('brief-import: post not kept', error.message);
          await rulesStored;
          // The first write goes alone for a moment so the rest read what it cached.
          warmed ??= pump(admin, importId, 1).then(() => sleep(WARM_MS));
          await warmed;
          await pump(admin, importId);
        })().catch((e) => console.error('brief-import: post not started', e instanceof Error ? e.message : e)),
      );
    };

    try {
      // The posts are named and the rules lifted side by side. Posts show as
      // they are found; they can be written once the rules are stored.
      const listing = listPosts(admin, {
        companyId,
        docs,
        onPost: (post, index) => {
          emit('post', { index, ...post });
          if (background) keep(post, index);
        },
      });
      // Handled below; this keeps a failure here from going unhandled while the rules are still being lifted.
      listing.catch(() => undefined);
      const stored = (async () => {
        const [rules, sources] = await Promise.all([liftRules({ companyId, docs }), storeSources(admin, companyId, importId, read)]);
        const { error } = background
          ? await admin.from('brief_imports').update({ sources, plan: { ...rules, posts: [] } satisfies ImportPlan, updated_at: stamp() }).eq('id', importId)
          : await admin.from('brief_imports').insert({ id: importId, company_id: companyId, created_by: caller.userId, sources, plan: { ...rules, posts: [] } satisfies ImportPlan });
        if (error) throw new Error(error.message);
        emit('ready', { import_id: importId });
        return rules;
      })();
      rulesStored = stored.catch(() => undefined);
      const [posts, rules] = await Promise.all([listing, stored]);

      await admin.from('brief_imports').update({ plan: { ...rules, posts } satisfies ImportPlan, ...(background ? { status: 'listed', updated_at: stamp() } : {}) }).eq('id', importId);
      if (background) {
        await Promise.all(keeping);
        await pump(admin, importId).catch(() => undefined);
        await settle(admin, importId).catch(() => undefined);
      }

      // What the brief says is company knowledge: the brain reads it on its next scan.
      for (const { doc: d, main } of read) {
        if (d.kind !== 'text' || !main) continue;
        void addSource(admin, { companyId, kind: 'upload', content: d.text, title: d.name, createdBy: caller.userId, meta: { via: 'brief-import', import_id: importId } })
          .catch((e) => console.error('brief-import: brain source not added', e));
      }

      return { import_id: importId, count: posts.length, skipped, posts: posts.map((p, index) => ({ index, ...p })), summary: '' };
    } catch (e) {
      if (e instanceof ImportUnreadableError) throw e;
      console.error('brief-import: plan failed', e);
      throw new Error("Couldn't read that brief. Try again.");
    }
  };
  if (background) {
    const { error } = await admin.from('brief_imports').insert({ id: importId, company_id: companyId, created_by: caller.userId, status: 'reading', sources: [], plan: { product: '', guidance: '', claims: [], posts: [] } satisfies ImportPlan });
    if (error) {
      console.error('brief-import: run not started', error.message);
      return jsonResponse({ error: READ_FAILED }, 500);
    }
    EdgeRuntime.waitUntil(
      work(() => undefined).catch(async (e) => {
        // Posts already found are kept and written; with none, the run failed and says why.
        const { count } = await admin.from('brief_import_posts').select('index', { count: 'exact', head: true }).eq('import_id', importId);
        if (count) {
          await admin.from('brief_imports').update({ status: 'listed', updated_at: stamp() }).eq('id', importId).eq('status', 'reading');
          await pump(admin, importId).catch(() => undefined);
          await settle(admin, importId).catch(() => undefined);
        } else {
          await admin.from('brief_imports').update({ status: 'failed', error: e instanceof Error && e.message ? e.message : READ_FAILED, updated_at: stamp() }).eq('id', importId);
        }
      }),
    );
    return jsonResponse({ import_id: importId }, 202);
  }
  // A build from before the stream asks for one JSON body and gets the whole list at the end.
  return wantsSse(req) ? sseResponse(work) : streamJsonResponse(() => work(() => undefined));
});
