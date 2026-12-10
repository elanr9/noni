// The copies of a saved Guided post's clips. The manager's clips are the
// master; each creator films them with the on-screen texts lightly reworded
// and the points in their own order, so no two accounts post the same thing.
// This writes the pool both come from (library_briefs.clip_variants): a few
// rewordings per on-screen text and the clips that may trade places. Called
// with the brief id when the manager saves, and again by a creator's app when
// a brief has no pool for its current clips. The clips are always read from
// the saved brief, never from the request.
//
// A Talking Head keeps its clips in the manager's order for everyone: its pool
// lists no clip as movable, and holds rewordings of what the creator says on
// each clip after the hook, so the scripts differ instead. That pool is only
// good for the scripts it was written from (sayFor).
//
// Body: { brief_id, company_id?, grow? }   company_id only from cron
//   grow   add copies to a pool that is already written: more creators opened
//          the brief than it has versions
// Reply: { ok: true, ready: true }    a pool for the saved clips exists
//        { ok: true, pending: true }  a run is writing it; ask again shortly
//        { ok: true, ready: false }   nothing to vary on this brief
//        { error }
import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { aiCompany } from '../_shared/ai/spend.ts';
import { isMemberOf } from '../_shared/membership.ts';
import { clipsFingerprint, readClips, sayFingerprint, writeClipVariants, type ClipVariantPool } from '../_shared/ai/clipVariants.ts';

/** A run this recent is still writing; a second caller waits for it. */
const PENDING_MS = 150_000;

const COLUMNS = 'id, company_id, type, kind, title, clips, clip_variants';
type Row = { id: string; company_id: string; type: string; kind: string; title: string | null; clips: unknown; clip_variants: unknown };

type Have = { for: string; at: string; pending: boolean; movable: string[]; texts: Record<string, string[]>; sayFor: string | null; sayFrom: Record<string, string>; screen: boolean };

function poolOf(value: unknown): Have | null {
  const p = value && typeof value === 'object' ? (value as { for?: unknown; at?: unknown; pending?: unknown; movable?: unknown; texts?: unknown; sayFor?: unknown; sayFrom?: unknown; screen?: unknown }) : null;
  if (!p || typeof p.for !== 'string') return null;
  const texts: Record<string, string[]> = {};
  if (p.texts && typeof p.texts === 'object' && !Array.isArray(p.texts)) {
    for (const [key, copies] of Object.entries(p.texts as Record<string, unknown>)) if (Array.isArray(copies)) texts[key] = copies.filter((t): t is string => typeof t === 'string');
  }
  return { for: p.for, at: typeof p.at === 'string' ? p.at : '', pending: p.pending === true, movable: Array.isArray(p.movable) ? p.movable.filter((id): id is string => typeof id === 'string') : [], texts, sayFor: typeof p.sayFor === 'string' ? p.sayFor : null, sayFrom: p.sayFrom && typeof p.sayFrom === 'object' && !Array.isArray(p.sayFrom) ? Object.fromEntries(Object.entries(p.sayFrom as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string')) : {}, screen: p.screen === true };
}

/** The clips to vary, or null when this brief has none: only Guided video and slideshow posts of two clips or more. */
function clipsOf(row: Row): unknown[] | null {
  if (row.kind !== 'Guided' || row.type === 'Long Text') return null;
  return Array.isArray(row.clips) && row.clips.length >= 2 && row.clips.every((c) => c && typeof c === 'object') ? row.clips : null;
}

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as { brief_id?: unknown; company_id?: unknown; grow?: unknown };
  const briefId = typeof body.brief_id === 'string' ? body.brief_id.slice(0, 80) : '';
  if (!briefId) return jsonResponse({ error: 'brief_id is required' }, 400);

  const { data: row } = await admin.from('library_briefs').select(COLUMNS).eq('id', briefId).maybeSingle<Row>();
  if (!row) return jsonResponse({ error: 'not found' }, 404);
  // The brief's own company, not the caller's active one: a creator works for several companies at once.
  const allowed = caller.kind === 'cron' ? body.company_id === row.company_id : await isMemberOf(admin, caller.userId, row.company_id, caller.platformAdmin);
  if (!allowed) return jsonResponse({ error: 'not found' }, 404);
  aiCompany(row.company_id);

  const clips = clipsOf(row);
  if (!clips) return jsonResponse({ ok: true, ready: false });
  const print = clipsFingerprint(clips);
  // Every brief keeps its clip order and has only its teleprompter lines reworded (owner 2026-12-08), so every pool
  // has to be for the scripts as they stand. sayFrom keeps each line's words, so an edit rewrites only the lines it changed.
  const talking = true;
  const sayPrint = sayFingerprint(clips);
  const sayFrom = Object.fromEntries(readClips(clips, { say: true, onlySay: true }).texts.map((t) => [t.key, t.body]));
  const said = { sayFor: sayPrint, sayFrom, ...(row.type === 'Slideshow' ? { screen: true as const } : {}) };
  const found = poolOf(row.clip_variants);
  // A slideshow posts only its words: its pool has to hold rewordings of them, which one written before 2026-12-09 does not.
  const screen = row.type === 'Slideshow';
  const have = found && found.for === print && found.sayFor === sayPrint && (!screen || found.screen) ? found : null;
  if (have) {
    if (!have.pending && body.grow !== true) return jsonResponse({ ok: true, ready: true });
    if (Date.now() - new Date(have.at).getTime() < PENDING_MS) return jsonResponse({ ok: true, pending: true });
  }

  // A pool being grown stays usable while the new copies are written.
  const grow = have && !have.pending && body.grow === true ? { movable: have.movable, texts: have.texts } : null;
  // Copies of lines the edit left alone carry over, so creators keep their wording of those while the rest is written.
  const keep: Record<string, string[]> = {};
  if (found && !grow) for (const [k, body] of Object.entries(sayFrom)) if (found.sayFrom[k] === body && found.texts[k]?.length) keep[k] = found.texts[k];
  // Slide words not edited since (the same clips fingerprint) keep their copies too.
  if (found && !grow && screen && found.for === print) for (const [k, copies] of Object.entries(found.texts)) if (!k.endsWith('/say') && copies.length) keep[k] = copies;
  const mark: ClipVariantPool = { for: print, at: new Date().toISOString(), pending: true, movable: [], texts: grow?.texts ?? keep, ...said };
  await admin.from('library_briefs').update({ clip_variants: mark }).eq('id', row.id);
  const { data: company } = await admin.from('companies').select('name, settings').eq('id', row.company_id).maybeSingle<{ name: string | null; settings: unknown }>();
  const settings = company?.settings && typeof company.settings === 'object' ? (company.settings as { product_name?: unknown }) : null;
  const productName = (typeof settings?.product_name === 'string' && settings.product_name.trim()) || company?.name || '';
  const made = await writeClipVariants({ title: row.title ?? '', productName, clips, companyId: row.company_id, talkingHead: talking, onScreen: screen, ...(grow ? { grow } : { keep }) });
  // The model never answered. The marker stays and runs out, so the next ask after that tries again.
  if (!made.answered) return jsonResponse({ ok: true, pending: true });

  // The manager may have saved new clips while this ran: only a pool for the clips still saved is kept.
  const { data: now } = await admin.from('library_briefs').select(COLUMNS).eq('id', row.id).maybeSingle<Row>();
  const current = now ? clipsOf(now) : null;
  const moved = !current || clipsFingerprint(current) !== print || now?.type !== row.type || sayFingerprint(current) !== sayPrint;
  if (moved) return jsonResponse(current ? { ok: true, pending: true } : { ok: true, ready: false });
  // Saved even when nothing passed the checks, so the app stops asking for these clips.
  const pool: ClipVariantPool = { for: print, at: new Date().toISOString(), movable: [], texts: made.texts, ...said };
  await admin.from('library_briefs').update({ clip_variants: pool }).eq('id', row.id);
  return jsonResponse({ ok: true, ready: true });
});
