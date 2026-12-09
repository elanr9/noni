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
import { clipsFingerprint, sayFingerprint, writeClipVariants, type ClipVariantPool } from '../_shared/ai/clipVariants.ts';

/** A run this recent is still writing; a second caller waits for it. */
const PENDING_MS = 150_000;

const COLUMNS = 'id, company_id, type, kind, title, clips, clip_variants';
type Row = { id: string; company_id: string; type: string; kind: string; title: string | null; clips: unknown; clip_variants: unknown };

type Have = { for: string; at: string; pending: boolean; movable: string[]; texts: Record<string, string[]>; sayFor: string | null };

function poolOf(value: unknown): Have | null {
  const p = value && typeof value === 'object' ? (value as { for?: unknown; at?: unknown; pending?: unknown; movable?: unknown; texts?: unknown; sayFor?: unknown }) : null;
  if (!p || typeof p.for !== 'string') return null;
  const texts: Record<string, string[]> = {};
  if (p.texts && typeof p.texts === 'object' && !Array.isArray(p.texts)) {
    for (const [key, copies] of Object.entries(p.texts as Record<string, unknown>)) if (Array.isArray(copies)) texts[key] = copies.filter((t): t is string => typeof t === 'string');
  }
  return { for: p.for, at: typeof p.at === 'string' ? p.at : '', pending: p.pending === true, movable: Array.isArray(p.movable) ? p.movable.filter((id): id is string => typeof id === 'string') : [], texts, sayFor: typeof p.sayFor === 'string' ? p.sayFor : null };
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
  const talking = row.type === 'Talking Head';
  // A Talking Head's pool also has to be for the scripts as they stand, and one written before scripts were reworded is not.
  const sayPrint = talking ? sayFingerprint(clips) : null;
  const said = sayPrint ? { sayFor: sayPrint } : {};
  const found = poolOf(row.clip_variants);
  const have = found && found.for === print && found.sayFor === sayPrint ? found : null;
  if (have) {
    if (!have.pending && body.grow !== true) return jsonResponse({ ok: true, ready: true });
    if (Date.now() - new Date(have.at).getTime() < PENDING_MS) return jsonResponse({ ok: true, pending: true });
  }

  // A pool being grown stays usable while the new copies are written.
  const grow = have && !have.pending && body.grow === true ? { movable: have.movable, texts: have.texts } : null;
  const mark: ClipVariantPool = { for: print, at: new Date().toISOString(), pending: true, movable: grow?.movable ?? [], texts: grow?.texts ?? {}, ...said };
  await admin.from('library_briefs').update({ clip_variants: mark }).eq('id', row.id);
  const { data: company } = await admin.from('companies').select('name, settings').eq('id', row.company_id).maybeSingle<{ name: string | null; settings: unknown }>();
  const settings = company?.settings && typeof company.settings === 'object' ? (company.settings as { product_name?: unknown }) : null;
  const productName = (typeof settings?.product_name === 'string' && settings.product_name.trim()) || company?.name || '';
  const made = await writeClipVariants({ title: row.title ?? '', productName, clips, companyId: row.company_id, talkingHead: talking, ...(grow ? { grow } : {}) });
  // The model never answered. The marker stays and runs out, so the next ask after that tries again.
  if (!made.answered) return jsonResponse({ ok: true, pending: true });

  // The manager may have saved new clips while this ran: only a pool for the clips still saved is kept.
  const { data: now } = await admin.from('library_briefs').select(COLUMNS).eq('id', row.id).maybeSingle<Row>();
  const current = now ? clipsOf(now) : null;
  const moved = !current || clipsFingerprint(current) !== print || now?.type !== row.type || (talking && sayFingerprint(current) !== sayPrint);
  if (moved) return jsonResponse(current ? { ok: true, pending: true } : { ok: true, ready: false });
  // Saved even when nothing passed the checks, so the app stops asking for these clips.
  const pool: ClipVariantPool = { for: print, at: new Date().toISOString(), movable: made.movable, texts: made.texts, ...said };
  await admin.from('library_briefs').update({ clip_variants: pool }).eq('id', row.id);
  return jsonResponse({ ok: true, ready: true });
});
