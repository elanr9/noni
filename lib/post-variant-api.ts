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
import { liveVariants } from './long-text';
import { livePool, nudgeClips, offlineSlot, variantClips, variantLongText } from './post-variant';
import { supabase } from './supabase';
import type { Database, Json } from './types';

type Row = Database['public']['Tables']['post_variants']['Row'];

/** What this creator records from. `longText` is set for a Long Text only; its clips carry the same text. */
export type CreatorVersion = { clips: BriefClip[]; longText: string | null };

/** `frozen`: the server holds this version. Not frozen: this device picked it while the server was out of reach. */
type Stored = CreatorVersion & { frozen: boolean };

/** How long opening a post waits for the server to write a pool before going on without it. */
const POOL_WAIT_MS = 25_000;
const POLL_MS = 3_000;
/** A claim or save that takes longer than this counts as offline. */
const RPC_WAIT_MS = 10_000;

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
    return { clips, longText: typeof v.longText === 'string' ? v.longText : null, frozen: v.frozen === true };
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

/** Hands the server the version this creator was shown. The row that comes back wins: another phone may have saved first. */
async function freeze(b: Brief, v: CreatorVersion): Promise<CreatorVersion | null> {
  const args = isLongText(b)
    ? { p_library_brief_id: b.id, p_long_text: v.longText ?? '' }
    : { p_library_brief_id: b.id, p_clips: v.clips as unknown as Json };
  const res = await within(supabase.rpc('save_post_variant', args), RPC_WAIT_MS);
  return res && !res.error && res.data ? frozenOf(res.data as Row, b) : null;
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
  if (livePool(b)) return b;
  const until = Date.now() + POOL_WAIT_MS;
  let state = await within(ensureClipVariants(b.id), POOL_WAIT_MS);
  // Another run is writing it: look again until it lands or the wait is over.
  while (state === 'pending' && Date.now() + POLL_MS < until) {
    await sleep(POLL_MS);
    const fresh = await within(refreshBrief(b.id), until - Date.now());
    if (fresh && livePool(fresh)) state = 'ready';
  }
  return libFind(b.id) ?? b;
}

/** The brief with enough copies of its text for this slot. One top up is asked for; a shorter pool is used as it is. */
async function withLongTextPool(b: Brief, slot: number): Promise<Brief> {
  if (liveVariants(b).length > slot) return b;
  const until = Date.now() + POOL_WAIT_MS;
  const res = await within(supabase.functions.invoke<{ pending?: boolean }>('long-text-variants', { body: { brief_id: b.id, min: slot + 1 }, timeout: 150_000 }), POOL_WAIT_MS);
  let fresh = (await within(refreshBrief(b.id), Math.max(1_000, until - Date.now()))) ?? libFind(b.id) ?? b;
  // Another run holds the brief: its copies are worth a short wait.
  while (res?.data?.pending && liveVariants(fresh).length <= slot && Date.now() + POLL_MS < until) {
    await sleep(POLL_MS);
    fresh = (await within(refreshBrief(b.id), until - Date.now())) ?? fresh;
  }
  return fresh;
}

async function load(brief: Brief, creatorId: string): Promise<CreatorVersion> {
  const cached = await readStored(creatorId, brief.id);
  if (cached?.frozen) {
    mem.set(memKey(creatorId, brief.id), cached);
    return cached;
  }

  const row = await claim(brief.id);
  if (!row) {
    // Out of reach: the version this device already picked, else one from a slot of its own.
    if (cached) return cached;
    const now = libFind(brief.id) ?? brief;
    const local = compute(now, offlineSlot(creatorId, brief.id));
    // A Long Text with no copies is the master: not a version worth keeping.
    if (!isLongText(now) || liveVariants(now).length > 0) store(creatorId, brief.id, { ...local, frozen: false });
    return local;
  }

  const kept = frozenOf(row, brief);
  if (kept) {
    store(creatorId, brief.id, { ...kept, frozen: true });
    return kept;
  }

  // The server has no version yet: one this device showed while offline is the one the creator knows.
  let mine: CreatorVersion;
  if (cached) {
    mine = cached;
  } else {
    const fresh = isLongText(brief) ? await withLongTextPool(brief, row.slot) : await withClipPool(brief);
    // A Long Text with no copies at all is the master, the same for everyone: show it, keep nothing, try again next time.
    if (isLongText(fresh) && liveVariants(fresh).length === 0) return compute(fresh, row.slot);
    mine = compute(fresh, row.slot);
  }
  const saved = await freeze(brief, mine);
  const out = saved ?? mine;
  store(creatorId, brief.id, { clips: out.clips, longText: out.longText, frozen: !!saved });
  return out;
}

/**
 * This creator's version of a guided brief: the clips to record from and, for
 * a Long Text, the text. Frozen on the server the first time it is shown and
 * read back from there (or from this device) ever after. One load per creator
 * and brief at a time. Never throws.
 */
export function loadCreatorVersion(brief: Brief, creatorId: string): Promise<CreatorVersion> {
  const k = memKey(creatorId, brief.id);
  const hit = mem.get(k);
  if (hit?.frozen) return Promise.resolve(hit);
  const running = runs.get(k);
  if (running) return running;
  const run = load(brief, creatorId)
    .catch((): CreatorVersion => mem.get(k) ?? compute(libFind(brief.id) ?? brief, offlineSlot(creatorId, brief.id)))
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
  const key = needs && creatorId && brief ? memKey(creatorId, brief.id) : null;
  const [got, setGot] = useState<{ key: string; version: CreatorVersion } | null>(null);

  useEffect(() => {
    if (!key || !creatorId || !briefId) return;
    const b = libFind(briefId);
    if (!b) return;
    let live = true;
    void loadCreatorVersion(b, creatorId).then((version) => {
      if (live) setGot({ key, version });
    });
    return () => {
      live = false;
    };
  }, [key, creatorId, briefId]);

  // A version already frozen this session is there on the first render.
  const frozen = key ? mem.get(key) : undefined;
  const version: CreatorVersion | null = key ? (got && got.key === key ? got.version : frozen?.frozen ? frozen : null) : null;
  const clips = version?.clips ?? null;
  const mine = useMemo(() => (brief && clips ? { ...brief, clips } : brief), [brief, clips]);
  return { brief: mine, ready: !needs || !!version, longText: version?.longText ?? null };
}
