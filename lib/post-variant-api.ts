/**
 * A creator's own version of a guided post (lib/post-variant.ts picks it).
 * The server hands each creator a slot on the brief and keeps the version
 * they were first shown, so it is the same on every phone and in every
 * session. Loading never blocks a creator for good: with no network the
 * device picks a version itself, keeps showing it, and hands it to the server
 * the next time it can.
 */
import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { profileCanCreate } from './active-mode';
import { useAuth } from './auth';
import type { Brief, BriefClip } from './brief-library';
import { ensureClipVariants, libFind, refreshBrief, useLibStore } from './brief-library-api';
import { liveVariants, longTextMaster } from './long-text';
import { currentPool, livePool, nudgeClips, offlineSlot, variantClips, variantLongText } from './post-variant';
import { supabase } from './supabase';
import type { Database, Json } from './types';

type Row = Database['public']['Tables']['post_variants']['Row'];

/** What this creator records from. `longText` is set for a Long Text only; its clips carry the same text. */
export type CreatorVersion = { clips: BriefClip[]; longText: string | null };

/** `frozen`: the server holds this version. Not frozen: this device picked it while the server was out of reach. */
/** `at`: the brief's saved time this version was made from. A brief edited since makes it stale (migration 250 clears the server's copy too). */
type Stored = CreatorVersion & { frozen: boolean; at: number };

/** True while a kept version still matches the brief as it is saved now. */
const fresh = (v: Stored | undefined | null, b: Pick<Brief, 'ts'>): v is Stored => !!v && v.at >= b.ts;

/** How long opening a post waits for the server to write a pool before going on without it. */
const POOL_WAIT_MS = 25_000;
const POLL_MS = 3_000;
/** A claim or save that takes longer than this counts as offline. */
const RPC_WAIT_MS = 10_000;
/** How soon the hook looks again for a version that was not ready. */
const RETRY_MS = 5_000;

const KEY = (creatorId: string, briefId: string) => `noni.variant.${creatorId}.${briefId}`;
const memKey = (creatorId: string, briefId: string) => `${creatorId}:${briefId}`;

const mem = new Map<string, Stored>();
const runs = new Map<string, Promise<CreatorVersion>>();

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The promise's value, or null when it fails or takes longer than `ms`. */
function within<T>(p: PromiseLike<T>, ms: number): Promise<T | null> {
  return Promise.race([Promise.resolve(p).catch(() => null), sleep(Math.max(0, ms)).then(() => null)]);
}

const isLongText = (b: Pick<Brief, 'type'>) => b.type === 'Long Text';

/** A Long Text's clips with the creator's copy on them, so every reader of the brief sees the same words. */
function longTextClips(b: Brief, words: string): BriefClip[] {
  return (b.clips ?? []).map((c, i) => (i === 0 ? { ...c, onScreen: words } : c));
}

function validClips(v: unknown): BriefClip[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  return v.every((c) => c && typeof c === 'object' && typeof (c as { id?: unknown }).id === 'string') ? (v as BriefClip[]) : null;
}

/** The version a server row holds, when it holds one. */
function frozenOf(row: Row, b: Brief): CreatorVersion | null {
  if (isLongText(b)) return row.long_text && /\S/.test(row.long_text) ? { clips: longTextClips(b, row.long_text), longText: row.long_text } : null;
  const clips = validClips(row.clips);
  return clips ? { clips, longText: null } : null;
}

async function readStored(creatorId: string, briefId: string): Promise<Stored | null> {
  const hit = mem.get(memKey(creatorId, briefId));
  if (hit) return hit;
  try {
    const raw = await AsyncStorage.getItem(KEY(creatorId, briefId));
    const v = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
    const clips = validClips(v?.clips);
    if (!v || !clips) return null;
    return { clips, longText: typeof v.longText === 'string' ? v.longText : null, frozen: v.frozen === true, at: typeof v.at === 'number' ? v.at : 0 };
  } catch {
    return null;
  }
}

function store(creatorId: string, briefId: string, v: Stored): void {
  mem.set(memKey(creatorId, briefId), v);
  AsyncStorage.setItem(KEY(creatorId, briefId), JSON.stringify(v)).catch(() => undefined);
}

async function claim(briefId: string): Promise<Row | null> {
  const res = await within(supabase.rpc('claim_post_variant', { p_library_brief_id: briefId }), RPC_WAIT_MS);
  return res && !res.error && res.data ? (res.data as Row) : null;
}

/**
 * Hands the server the version this creator was shown. The row that comes
 * back wins: another phone may have saved first. 'taken' means another
 * creator on the brief already holds these exact words in this order
 * (migration 212), so a different version has to be picked. `force` saves it
 * anyway, for a brief with no other version left. Null: out of reach.
 */
async function freeze(b: Brief, v: CreatorVersion, force = false): Promise<CreatorVersion | 'taken' | null> {
  const args = {
    p_library_brief_id: b.id,
    ...(isLongText(b) ? { p_long_text: v.longText ?? '' } : { p_clips: v.clips as unknown as Json }),
    ...(force ? { p_force: true } : {}),
  };
  const rpc = supabase.rpc as unknown as (fn: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const res = await within(rpc.call(supabase, 'save_post_variant', args), RPC_WAIT_MS);
  if (res?.error && /version taken/i.test(res.error.message)) return 'taken';
  return res && !res.error && res.data ? frozenOf(res.data as Row, b) : null;
}

/** Thrown while a brief that needs its own wording per creator has none to give yet. The hook tries again. */
export class VersionNotReady extends Error {}

/** Other places in the brief's versions to look when a creator's own is taken. */
const RETRIES = 6;
const STEP = 7919;

/** True when the brief's pool is there to draw from (even an empty one: the server found nothing to vary). */
function hasPool(b: Brief): boolean {
  return isLongText(b) ? liveVariants(b).length > 0 : !!livePool(b);
}

/** The brief with more copies in its pool: every version it had is in use. Waits for the new ones; never throws. */
async function grown(b: Brief): Promise<Brief> {
  const until = Date.now() + POOL_WAIT_MS * 2;
  if (isLongText(b)) {
    await within(supabase.functions.invoke('long-text-variants', { body: { brief_id: b.id, min: liveVariants(b).length + COPY_BATCH }, timeout: 150_000 }), POOL_WAIT_MS * 2);
  } else {
    await within(supabase.functions.invoke('clip-variants', { body: { brief_id: b.id, grow: true }, timeout: 150_000 }), POOL_WAIT_MS * 2);
  }
  let fresh = (await within(refreshBrief(b.id), Math.max(1_000, until - Date.now()))) ?? libFind(b.id) ?? b;
  while (!hasPool(fresh) && Date.now() + POLL_MS < until) {
    await sleep(POLL_MS);
    fresh = (await within(refreshBrief(b.id), until - Date.now())) ?? fresh;
  }
  return fresh;
}

/**
 * Freezes a version nobody else on the brief holds. When the creator's own is
 * taken it looks further along the brief's versions, then asks for a bigger
 * pool and looks again. Only a brief that truly has nothing else to give
 * (its pool is written and used up) saves a version someone else has.
 */
async function freezeOwn(b: Brief, slot: number, first: CreatorVersion): Promise<{ version: CreatorVersion; saved: boolean }> {
  let cur = b;
  let mine = first;
  let res = await freeze(cur, mine);
  for (let round = 0; round < 2 && res === 'taken'; round += 1) {
    for (let k = 1; k <= RETRIES && res === 'taken'; k += 1) {
      mine = compute(cur, slot + (round * RETRIES + k) * STEP);
      res = await freeze(cur, mine);
    }
    if (res === 'taken' && round === 0) cur = await grown(cur);
  }
  if (res === 'taken') {
    // No pool at all means the copies are still being written, not that the brief ran out.
    if (!hasPool(cur) && wantsPool(cur)) throw new VersionNotReady();
    // A Long Text is one text on screen: the same one on two accounts is a ban. It waits for a new copy, however long.
    if (isLongText(cur)) throw new VersionNotReady();
    res = await freeze(cur, mine, true);
  }
  return res && res !== 'taken' ? { version: res, saved: true } : { version: mine, saved: false };
}

/** A brief whose words the server can vary: a Long Text long enough to reword, or clips with text after the hook. */
function wantsPool(b: Brief): boolean {
  if (isLongText(b)) return /\S/.test(longTextMaster(b));
  // A Talking Head's script is varied as well as what is on screen.
  return (b.clips ?? []).slice(1).some((c) => (c.doc?.texts?.some((t) => /\S/.test(t.text ?? '')) ?? false) || /\S/.test(c.onScreen ?? '') || (b.type === 'Talking Head' && /\S/.test(c.text ?? '')));
}

function compute(b: Brief, slot: number): CreatorVersion {
  if (isLongText(b)) {
    const words = variantLongText(b, slot);
    return { clips: nudgeClips(longTextClips(b, words), b.id, slot), longText: words };
  }
  // Their own order and wording, then every text and picture placed a hair differently.
  return { clips: nudgeClips(variantClips(b, slot), b.id, slot), longText: null };
}

/** The brief with a live pool of orders and rewordings, waiting a while for the server to write one. */
async function withClipPool(b: Brief): Promise<Brief> {
  if (currentPool(b)) return b;
  const until = Date.now() + POOL_WAIT_MS;
  let state = await within(ensureClipVariants(b.id), POOL_WAIT_MS);
  // Another run is writing it: look again until it lands or the wait is over.
  while (state === 'pending' && Date.now() + POLL_MS < until) {
    await sleep(POLL_MS);
    const fresh = await within(refreshBrief(b.id), until - Date.now());
    if (fresh && currentPool(fresh)) state = 'ready';
  }
  return libFind(b.id) ?? b;
}

/** Written copies are asked for this many at a time: one model call covers the next sixteen creators, never one call each. */
const COPY_BATCH = 16;

/**
 * The brief with a written copy of its text for this slot. One top up is
 * asked for, a whole batch at a time; a shorter pool is used as it is, and
 * the slots past it take a copy with a typed difference (variantLongText).
 */
async function withLongTextPool(b: Brief, slot: number): Promise<Brief> {
  if (liveVariants(b).length > slot) return b;
  const until = Date.now() + POOL_WAIT_MS;
  const min = Math.ceil((slot + 1) / COPY_BATCH) * COPY_BATCH;
  const res = await within(supabase.functions.invoke<{ pending?: boolean }>('long-text-variants', { body: { brief_id: b.id, min }, timeout: 150_000 }), POOL_WAIT_MS);
  let fresh = (await within(refreshBrief(b.id), Math.max(1_000, until - Date.now()))) ?? libFind(b.id) ?? b;
  // Another run holds the brief: its copies are worth a short wait.
  while (res?.data?.pending && liveVariants(fresh).length <= slot && Date.now() + POLL_MS < until) {
    await sleep(POLL_MS);
    fresh = (await within(refreshBrief(b.id), until - Date.now())) ?? fresh;
  }
  return fresh;
}

async function load(brief: Brief, creatorId: string): Promise<CreatorVersion> {
  const stored = await readStored(creatorId, brief.id);
  // A version from before the manager's last edit is not the brief anymore: built again from the brief as it is.
  const cached = fresh(stored, brief) ? stored : null;
  if (cached?.frozen) {
    mem.set(memKey(creatorId, brief.id), cached);
    return cached;
  }

  const row = await claim(brief.id);
  if (!row) {
    // Out of reach: the version this device already picked, else one from a slot of its own.
    // Only the server can promise a Long Text nobody else has, so it is never picked offline.
    if (isLongText(brief)) throw new VersionNotReady();
    if (cached) return cached;
    const now = libFind(brief.id) ?? brief;
    const local = compute(now, offlineSlot(creatorId, brief.id));
    // A Long Text with no copies is the master: not a version worth keeping.
    if (!isLongText(now) || liveVariants(now).length > 0) store(creatorId, brief.id, { ...local, frozen: false, at: now.ts });
    return local;
  }

  const kept = frozenOf(row, brief);
  if (kept) {
    store(creatorId, brief.id, { ...kept, frozen: true, at: brief.ts });
    return kept;
  }

  // The server has no version yet: one this device showed while offline is the one the creator knows.
  let mine: CreatorVersion;
  // A Long Text this device picked on its own is not kept: the server's slot decides, so no two creators match.
  if (cached && !isLongText(brief)) {
    mine = cached;
  } else {
    const fresh = isLongText(brief) ? await withLongTextPool(brief, row.slot) : await withClipPool(brief);
        // A Long Text with no written copies yet still gets its own typed version of the text, never the text as it stands.
    mine = compute(fresh, row.slot);
  }
  const { version: out, saved } = await freezeOwn(libFind(brief.id) ?? brief, row.slot, mine);
  store(creatorId, brief.id, { clips: out.clips, longText: out.longText, frozen: saved, at: brief.ts });
  return out;
}

/**
 * This creator's version of a guided brief: the clips to record from and, for
 * a Long Text, the text. Frozen on the server the first time it is shown and
 * read back from there (or from this device) ever after. One load per creator
 * and brief at a time. Throws only VersionNotReady: the brief's copies are
 * still being written and showing the manager's own words would put the same
 * post on two accounts.
 */
export function loadCreatorVersion(brief: Brief, creatorId: string): Promise<CreatorVersion> {
  const k = memKey(creatorId, brief.id);
  const hit = mem.get(k);
  if (hit?.frozen && fresh(hit, brief)) return Promise.resolve(hit);
  const running = runs.get(k);
  if (running) return running;
  const run = load(brief, creatorId)
    .catch((e): CreatorVersion => {
      if (e instanceof VersionNotReady) throw e;
      return mem.get(k) ?? compute(libFind(brief.id) ?? brief, offlineSlot(creatorId, brief.id));
    })
    .finally(() => runs.delete(k));
  runs.set(k, run);
  return run;
}

/**
 * The brief as this creator records it: the store's brief with their clips in
 * place of the master's. `ready` is false while their version loads; do not
 * show the brief's clips or text until then. Only people who make posts get a
 * version: a manager looking at a brief sees the master, and so does anything
 * that is not a guided brief.
 */
export function useCreatorBrief(briefId: string | null | undefined): { brief: Brief | undefined; ready: boolean; /** Long Text: this creator's text. */ longText: string | null } {
  const { profile } = useAuth();
  const brief = useLibStore((s) => (briefId ? s.briefs.find((b) => b.id === briefId) : undefined));
  const creatorId = profile && profileCanCreate(profile) ? profile.id : null;
  const needs = !!brief && !!creatorId && brief.kind === 'Guided' && !!brief.clips?.length;
  // The brief's saved time is in the key, so an edit that lands while it is open loads their version again.
  const key = needs && creatorId && brief ? `${memKey(creatorId, brief.id)}@${brief.ts}` : null;
  const [got, setGot] = useState<{ key: string; version: CreatorVersion } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key || !creatorId || !briefId) return;
    const b = libFind(briefId);
    if (!b) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void loadCreatorVersion(b, creatorId).then(
      (version) => {
        if (live) setGot({ key, version });
      },
      // Their version is not ready: keep the loading state and look again shortly.
      () => {
        if (live) timer = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
      },
    );
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [key, creatorId, briefId, attempt]);

  // A version already frozen this session is there on the first render.
  const frozen = key && creatorId && brief ? mem.get(memKey(creatorId, brief.id)) : undefined;
  const version: CreatorVersion | null = key ? (got && got.key === key ? got.version : frozen?.frozen && brief && fresh(frozen, brief) ? frozen : null) : null;
  const clips = version?.clips ?? null;
  const mine = useMemo(() => (brief && clips ? { ...brief, clips } : brief), [brief, clips]);
  return { brief: mine, ready: !needs || !!version, longText: version?.longText ?? null };
}
