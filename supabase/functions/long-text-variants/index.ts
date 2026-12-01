// The copies of a saved Long Text post. The manager's text is the master;
// each creator films under a copy with a few small changes so no two accounts
// post the same string. Called with the brief id when the manager saves, and
// again by a creator's app when a brief has no copies for its current text.
// The master is always read from the saved brief, never from the request.
//
// Each creator holds a numbered place in the pool (post_variants.slot), so the
// app may ask for a pool of at least `min` copies. More copies are only ever
// added at the end: a copy never moves once a creator films under it.
import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { aiCompany } from '../_shared/ai/spend.ts';
import { isMemberOf } from '../_shared/membership.ts';
import { VARIANT_MAX, VARIANT_MIN, VARIANT_TARGET, plainLongText, writeVariants, type VariantPool } from '../_shared/ai/longText.ts';

/** A run this recent is still writing; a second caller waits for it. */
const PENDING_MS = 150_000;

type Row = { id: string; company_id: string; type: string; kind: string; clips: unknown; lt: unknown; variants: unknown };

function masterOf(row: Row): string {
  const clips = Array.isArray(row.clips) ? (row.clips as { onScreen?: unknown }[]) : [];
  const lt = row.lt && typeof row.lt === 'object' ? (row.lt as { onScreen?: unknown }) : null;
  const first = typeof clips[0]?.onScreen === 'string' ? clips[0].onScreen : '';
  return plainLongText(first || (typeof lt?.onScreen === 'string' ? lt.onScreen : ''));
}

function poolOf(value: unknown): VariantPool | null {
  const p = value && typeof value === 'object' ? (value as Partial<VariantPool>) : null;
  if (!p || typeof p.for !== 'string') return null;
  return { for: p.for, texts: Array.isArray(p.texts) ? p.texts.filter((t): t is string => typeof t === 'string') : [], at: typeof p.at === 'string' ? p.at : '', pending: p.pending === true };
}

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as { brief_id?: unknown; company_id?: unknown; min?: unknown };
  const briefId = typeof body.brief_id === 'string' ? body.brief_id.slice(0, 80) : '';
  if (!briefId) return jsonResponse({ error: 'brief_id is required' }, 400);
  const min = typeof body.min === 'number' && Number.isFinite(body.min) ? Math.max(0, Math.min(VARIANT_MAX, Math.floor(body.min))) : 0;

  const { data: row } = await admin.from('library_briefs').select('id, company_id, type, kind, clips, lt, variants').eq('id', briefId).maybeSingle<Row>();
  if (!row) return jsonResponse({ error: 'not found' }, 404);
  // The brief's own company, not the caller's active one: a creator works for several companies at once.
  const allowed = caller.kind === 'cron' ? body.company_id === row.company_id : await isMemberOf(admin, caller.userId, row.company_id, caller.platformAdmin);
  if (!allowed) return jsonResponse({ error: 'not found' }, 404);
  aiCompany(row.company_id);
  if (row.type !== 'Long Text' || row.kind !== 'Guided') return jsonResponse({ for: '', texts: [] });

  const master = masterOf(row);
  if (!master) return jsonResponse({ for: '', texts: [] });
  const have = poolOf(row.variants);
  // Copies written for the text still saved are kept, whatever state the last run left them in.
  const kept = have && have.for === master ? have.texts : [];
  if (kept.length >= Math.max(VARIANT_MIN, min)) return jsonResponse({ for: master, texts: kept });
  if (have && have.for === master && have.pending && Date.now() - new Date(have.at).getTime() < PENDING_MS) return jsonResponse({ for: master, texts: kept, pending: true });

  const mark: VariantPool = { for: master, texts: kept, at: new Date().toISOString(), pending: true };
  await admin.from('library_briefs').update({ variants: mark }).eq('id', row.id);
  const { data: company } = await admin.from('companies').select('name').eq('id', row.company_id).maybeSingle<{ name: string | null }>();
  const fresh = await writeVariants({ master, productName: company?.name ?? '', companyId: row.company_id, taken: kept, ...(min > VARIANT_TARGET || kept.length ? { target: Math.max(VARIANT_TARGET, min) } : {}) });

  // The manager may have saved a new text while this ran: only a pool for the text still saved is kept.
  const { data: now } = await admin.from('library_briefs').select('id, company_id, type, kind, clips, lt, variants').eq('id', row.id).maybeSingle<Row>();
  if (!now || masterOf(now) !== master) return jsonResponse({ for: master, texts: [...kept, ...fresh] });
  // Added after whatever is stored now, so a copy another run saved in the meantime keeps its place too.
  const stored = poolOf(now.variants);
  const base = stored && stored.for === master ? stored.texts : [];
  const texts = [...base, ...fresh.filter((t) => !base.includes(t))].slice(0, VARIANT_MAX);
  const pool: VariantPool = { for: master, texts, at: new Date().toISOString() };
  await admin.from('library_briefs').update({ variants: pool }).eq('id', row.id);
  return jsonResponse({ for: master, texts });
});
