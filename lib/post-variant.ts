/**
 * One version of a guided post per creator. Accounts were banned for posting
 * the same numbered video with the same words in the same order, so no two
 * creators film the same thing from one brief: the hook stays as written,
 * the points trade places, each on-screen text takes one of a few light
 * rewordings, and the numbers are put back by position so a list still reads
 * 1, 2, 3 from the top.
 *
 * A Talking Head is the exception on order: its clips stay exactly where the
 * manager put them for every creator. What differs there is the script: each
 * line after the hook takes one of a few light rewordings, so two creators
 * say the same thing in slightly different words.
 *
 * Pure: the slot (0, 1, 2, ... in the order creators opened the brief) picks
 * the version, and two different slots never pick the same one until every
 * combination has been used. The pool of rewordings is written by the
 * clip-variants function (supabase/functions), which shares the fingerprint
 * and the number marker below byte for byte.
 */
import type { Brief, BriefClip, ClipPool } from './brief-library';
import { hash, liveVariants, longTextMaster, typedVersions } from './long-text';

/**
 * A number typed in front of a text: "1. ", "#1 ", "1) ", "Tip 2: ". Group 2
 * is the number. A match is only a marker when it has a prefix (group 1) or
 * punctuation (group 3): "10 minutes a day" is plain text. Use markerNumber.
 */
export const NUMBER_MARKER = /^\s*((?:#|no\.?\s*|tip\s*|number\s*)?)(\d{1,2})([.):]?)(\s+)/i;

/** The number in front of a text when it is a list marker, else null. */
export function markerNumber(text: string | null | undefined): number | null {
  const m = markerOf(text);
  return m ? Number(m.num) : null;
}

type Marker = { /** The whole marker as typed, spacing included. */ raw: string; /** Its digits. */ num: string; /** Where the digits start in `raw`. */ at: number };

function markerOf(text: string | null | undefined): Marker | null {
  const m = NUMBER_MARKER.exec(text ?? '');
  if (!m || (!m[1] && !m[3])) return null;
  return { raw: m[0], num: m[2], at: m[0].length - (m[1].length + m[2].length + m[3].length + m[4].length) + m[1].length };
}

/** What the master clips say, as one short string. A pool is only used for the clips it was written from. */
export function clipsFingerprint(clips: BriefClip[]): string {
  return hash(JSON.stringify(clips.map((c) => [c.id, c.cta === true, c.doc?.texts?.length ? c.doc.texts.map((t) => [t.id, t.text]) : [['_', c.onScreen ?? '']]]))).toString(16);
}

/**
 * What a Talking Head's script rewordings were written from: every clip's id
 * and what the creator says on it. The clip-variants function prints the same
 * value for the same clips.
 */
export function sayFingerprint(clips: BriefClip[]): string {
  return hash(JSON.stringify(clips.map((c) => [c.id, typeof c.text === 'string' ? c.text : '']))).toString(16);
}

/** The pool as the row carries it; null for anything that is not one. */
export function parseClipPool(v: unknown): ClipPool | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const p = v as { for?: unknown; at?: unknown; pending?: unknown; movable?: unknown; texts?: unknown; sayFor?: unknown; sayFrom?: unknown; screen?: unknown };
  if (typeof p.for !== 'string') return null;
  const texts: Record<string, string[]> = {};
  if (p.texts && typeof p.texts === 'object' && !Array.isArray(p.texts)) {
    for (const [k, list] of Object.entries(p.texts as Record<string, unknown>)) {
      if (Array.isArray(list)) texts[k] = list.filter((t): t is string => typeof t === 'string');
    }
  }
  return {
    for: p.for,
    ...(typeof p.at === 'string' ? { at: p.at } : {}),
    ...(p.pending === true ? { pending: true } : {}),
    ...(p.screen === true ? { screen: true } : {}),
    movable: Array.isArray(p.movable) ? p.movable.filter((id): id is string => typeof id === 'string') : [],
    texts,
    ...(typeof p.sayFor === 'string' ? { sayFor: p.sayFor } : {}),
    ...(p.sayFrom && typeof p.sayFrom === 'object' && !Array.isArray(p.sayFrom)
      ? { sayFrom: Object.fromEntries(Object.entries(p.sayFrom as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string')) }
      : {}),
  };
}

/** The pool written for the clips the brief holds now; null while a run is in flight or the clips changed since. */
export function livePool(b: Pick<Brief, 'clips' | 'clipVariants'>): ClipPool | null {
  const p = b.clipVariants;
  if (!p || p.pending || !b.clips?.length) return null;
  return p.for === clipsFingerprint(b.clips) ? p : null;
}

/** The key a clip's script rewordings sit under in the pool. */
const sayKey = (c: BriefClip): string => `${c.id}/say`;

/** True when the pool holds rewordings of the scripts as they stand now. */
function sayLive(b: Pick<Brief, 'clips'>, pool: ClipPool | null): pool is ClipPool {
  return !!pool && !!b.clips?.length && pool.sayFor === sayFingerprint(b.clips);
}

/** True when a brief has teleprompter lines after the hook to reword. */
export function hasScripts(b: Pick<Brief, 'clips'>): boolean {
  return (b.clips ?? []).slice(1).some((c) => /\S/.test(c.text ?? ''));
}

/**
 * The pool, when it is everything this brief's versions are drawn from. For a
 * Talking Head that takes script rewordings for the scripts as they are now:
 * a pool from before scripts were reworded, or from before a script was
 * edited, is asked for again.
 */
export function currentPool(b: Pick<Brief, 'type' | 'clips' | 'clipVariants'>): ClipPool | null {
  const pool = livePool(b);
  if (!pool) return null;
  // A slideshow's pool has to hold rewordings of its slides: one from before they were reworded is asked for again.
  if (wantsScreen(b) && !pool.screen) return null;
  return sayLive(b, pool) ? pool : null;
}

/** A clip's texts on screen as the pool keys them: its placed texts by id, else its one line under `_`. */
function screenTexts(c: BriefClip): { key: string; id: string; text: string }[] {
  const placed = c.doc?.texts?.length ? c.doc.texts.map((t) => ({ id: t.id, text: t.text ?? '' })) : [{ id: '_', text: c.onScreen ?? '' }];
  return placed.filter((t) => t.id && /\S/.test(t.text)).map((t) => ({ key: `${c.id}/${t.id}`, id: t.id, text: t.text }));
}

/**
 * True for a slideshow with words on a slide after the first. Nothing is said on a slideshow, so its words are all
 * that tells two creators' posts apart: every creator gets them reworded (owner 2026-12-09: a little different for
 * each creator, no matter what, or the accounts are flagged).
 */
export function wantsScreen(b: Pick<Brief, 'type' | 'clips'>): boolean {
  return b.type === 'Slideshow' && (b.clips ?? []).slice(1).some((c) => screenTexts(c).length > 0);
}

/** True when a brief gives each creator their own words: scripts to reword, or a slideshow's slides. */
export function varies(b: Pick<Brief, 'type' | 'clips'>): boolean {
  return hasScripts(b) || wantsScreen(b);
}

/** The rewordings on offer for each slide text after the first slide, by key; empty when none can be used. */
function screenOptions(brief: VariantBrief): Map<string, string[]> {
  const options = new Map<string, string[]>();
  if (!wantsScreen(brief)) return options;
  const pool = livePool(brief);
  if (!pool?.screen) return options;
  (brief.clips ?? []).forEach((c, i) => {
    if (i === 0) return;
    for (const t of screenTexts(c)) {
      const m = markerOf(t.text);
      const alts = rewordings(pool.texts[t.key], (m ? t.text.slice(m.raw.length) : t.text).trim());
      if (alts.length) options.set(t.key, alts);
    }
  });
  return options;
}

function factorial(n: number): number {
  let f = 1;
  for (let i = 2; i <= n; i += 1) f *= i;
  return f;
}

/** The permutation of 0..k-1 with this rank (Lehmer code), so every order has exactly one rank. */
export function unrankPermutation(rank: number, k: number): number[] {
  const left = Array.from({ length: k }, (_, i) => i);
  const out: number[] = [];
  let r = rank;
  for (let i = k; i >= 1; i -= 1) {
    const f = factorial(i - 1);
    out.push(left.splice(Math.floor(r / f), 1)[0]);
    r %= f;
  }
  return out;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  const zero = BigInt(0);
  while (y !== zero) [x, y] = [y, x % y];
  return x;
}

/** 64 bits from a string, so the multiplier is spread over totals larger than one hash. */
function seed(s: string): bigint {
  return BigInt(hash(s)) * BigInt(4294967296) + BigInt(hash(`${s}#`));
}

/**
 * Slot to choice number, one to one on [0, total): slot * A + B mod total with
 * A coprime to total. A and B come from the brief id, so two briefs do not
 * hand the same slot the same shuffle. Slots past the total wrap.
 */
export function scrambleSlot(slot: number, total: bigint, briefId: string): bigint {
  const one = BigInt(1);
  if (total <= one) return BigInt(0);
  let a = seed(`${briefId}:a`) % total;
  if (a < one) a = one;
  while (gcd(a, total) !== one) a = a + one >= total ? one : a + one;
  const b = seed(`${briefId}:b`) % total;
  const s = BigInt(Math.max(0, Math.floor(Number.isFinite(slot) ? slot : 0))) % total;
  return (s * a + b) % total;
}

/** A pool's rewordings for one text: real strings, no repeats, none equal to the original wording. */
function rewordings(list: string[] | undefined, original: string): string[] {
  const seen = new Set([original.trim()]);
  const out: string[] = [];
  for (const t of list ?? []) {
    if (typeof t !== 'string' || !/\S/.test(t) || seen.has(t.trim())) continue;
    seen.add(t.trim());
    out.push(t);
  }
  return out;
}

type VariantBrief = Pick<Brief, 'id' | 'type' | 'clips' | 'clipVariants'>;

/** The rewordings on offer for each teleprompter line after the hook, by key; empty when none can be used. */
function sayOptions(brief: VariantBrief): Map<string, string[]> {
  const options = new Map<string, string[]>();
  const clips = brief.clips ?? [];
  if (clips.length < 2 || brief.type === 'Long Text') return options;
  const raw = brief.clipVariants;
  const byLine = !!raw?.sayFrom;
  const pool = byLine ? raw : livePool(brief);
  if (!pool || (!byLine && !sayLive(brief, pool))) return options;
  clips.forEach((c, i) => {
    if (i === 0 || !/\S/.test(c.text ?? '')) return;
    const m = markerOf(c.text);
    const body = (m ? c.text.slice(m.raw.length) : c.text).trim();
    if (byLine && pool.sayFrom?.[sayKey(c)] !== body) return;
    const alts = rewordings(pool.texts[sayKey(c)], body);
    if (alts.length) options.set(sayKey(c), alts);
  });
  return options;
}

/** How many different scripts the brief can give out now: once more creators than this open it, the pool needs to grow. */
export function versionCount(brief: VariantBrief): number {
  let n = 1;
  for (const alts of sayOptions(brief).values()) n *= alts.length + 1;
  // A slide text with rewordings is never given out as the manager wrote it.
  for (const alts of screenOptions(brief).values()) n *= alts.length;
  return n;
}

/**
 * The clips this creator records from: the manager's clips exactly, in the
 * manager's order, with what is said on the teleprompter reworded (owner
 * 2026-12-08: never change the order of a brief's clips, only randomize the
 * teleprompter words). The hook's script is never reworded. On-screen text,
 * pictures and order stay as the manager made them. The input is never
 * changed and every clip keeps its id.
 */
export function variantClips(brief: VariantBrief, slot: number): BriefClip[] {
  const clips = brief.clips ?? [];
  if (clips.length < 2 || brief.type === 'Long Text') return clips.slice();
  const options = sayOptions(brief);
  const screen = screenOptions(brief);
  for (const [k, alts] of screen) options.set(k, alts);
  const keys = [...options.keys()].sort();
  if (!keys.length) return clips.slice();

  // The choices as one mixed radix number, one digit per line: two slots never pick the same set until all are used.
  // A script may stay as written (choice 0); a slide text always takes a rewording.
  const radices = keys.map((k) => (options.get(k)?.length ?? 0) + (screen.has(k) ? 0 : 1));
  const total = radices.reduce((t, r) => t * BigInt(r), BigInt(1));
  let n = scrambleSlot(slot, total, brief.id);
  const pick = new Map<string, number>();
  keys.forEach((k, i) => {
    pick.set(k, Number(n % BigInt(radices[i])));
    n /= BigInt(radices[i]);
  });

  return clips.map((c, i) => {
    if (i === 0) return c;
    const choice = pick.get(sayKey(c)) ?? 0;
    const alt = choice > 0 ? options.get(sayKey(c))?.[choice - 1] : undefined;
    const said = alt ? { ...c, text: (markerOf(c.text)?.raw ?? '') + alt } : c;
    // The slide's own words: each text takes its rewording, with the number it was typed with put back.
    const mine = new Map<string, string>();
    for (const t of screenTexts(c)) {
      const to = screen.get(t.key)?.[pick.get(t.key) ?? 0];
      if (to) mine.set(t.id, (markerOf(t.text)?.raw ?? '') + to);
    }
    if (!mine.size) return said;
    if (!said.doc?.texts?.length) return { ...said, onScreen: mine.get('_') ?? said.onScreen };
    // A colour span is counted in letters of the old wording, so a reworded text drops its spans.
    const texts = said.doc.texts.map((t) => (mine.has(t.id) ? { ...t, text: mine.get(t.id) as string, spans: [] } : t));
    return { ...said, doc: { ...said.doc, texts }, onScreen: texts.map((t) => t.text).join(' · ') };
  });
}

/** A steady number in [-1, 1] for one creator, brief and thing. */
function sway(briefId: string, slot: number, key: string): number {
  return (hash(`${briefId}:${slot}:${key}`) % 2001) / 1000 - 1;
}

const within = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** How far a text or picture may sit from where the manager put it, in percent of the frame. */
const NUDGE = 1.5;
/** How much wider or narrower a picture may be, as a share of its width. */
const NUDGE_WIDTH = 0.03;

/**
 * The same clips with every placed text and picture moved a hair, a different
 * hair per creator. The words and the screenshots of a brief are the same
 * files for everyone, so two creators' frames would otherwise carry them in
 * the same pixels; this is too small to see and enough to make every post's
 * frames its own. Clips with no text document are left as they are. The
 * input is never changed.
 */
export function nudgeClips(clips: BriefClip[], briefId: string, slot: number): BriefClip[] {
  return clips.map((c) => {
    if (!c.doc || (!c.doc.texts.length && !c.doc.overlays.length)) return c;
    const texts = c.doc.texts.map((t) => ({
      ...t,
      // 46 was the old default, a little left of centre; default placed text is centred (see clipTexts).
      x: round1(within((t.x === 46 && t.align === 'center' ? 50 : t.x) + sway(briefId, slot, `${c.id}/${t.id}/x`) * NUDGE, 0, 100)),
      y: round1(within(t.y + sway(briefId, slot, `${c.id}/${t.id}/y`) * NUDGE, 0, 100)),
    }));
    const overlays = c.doc.overlays.map((o) => ({
      ...o,
      x: round1(within(o.x + sway(briefId, slot, `${c.id}/${o.id}/x`) * NUDGE, 0, 100)),
      y: round1(within(o.y + sway(briefId, slot, `${c.id}/${o.id}/y`) * NUDGE, 0, 100)),
      w: round1(within(o.w * (1 + sway(briefId, slot, `${c.id}/${o.id}/w`) * NUDGE_WIDTH), 1, 100)),
    }));
    return { ...c, doc: { ...c.doc, texts, overlays } };
  });
}

/**
 * This creator's Long Text. Never the manager's text as it stands, and never
 * the same characters for two slots until every version is used: the written
 * copies first, one per creator, then each copy again with a small typed
 * difference (typedVersions). With no copies yet the manager's text itself
 * takes the typed differences, so even then no creator films the original.
 */
export function variantLongText(brief: Pick<Brief, 'clips' | 'lt' | 'title' | 'variants'>, slot: number): string {
  const pool = liveVariants(brief);
  const n = Math.max(0, Math.floor(Number.isFinite(slot) ? slot : 0));
  if (!pool.length) {
    const typed = typedVersions(longTextMaster(brief) || brief.title).slice(1);
    return typed.length ? typed[n % typed.length] : longTextMaster(brief) || brief.title;
  }
  const copy = pool[n % pool.length];
  const lap = Math.floor(n / pool.length);
  if (lap === 0) return copy;
  const typed = typedVersions(copy);
  return typed[lap % typed.length];
}

/** How many different Long Texts the brief can hand out before one repeats. */
export function longTextVersions(brief: Pick<Brief, 'clips' | 'lt' | 'title' | 'variants'>): number {
  const pool = liveVariants(brief);
  if (!pool.length) return Math.max(1, typedVersions(longTextMaster(brief) || brief.title).length - 1);
  return pool.length * Math.min(...pool.map((c) => typedVersions(c).length));
}

/** The slot a device falls back to when it cannot reach the server: steady per creator and brief. */
/** Where a script names whoever films it: Noni puts each creator's own name there. Other bracketed facts ([your school]) are theirs to say. */
const NAME_TOKEN = /\[your name\]/gi;

/** A text with the creator's own name where the script asks for it. Left as it is when the name is not known. */
export function withName(text: string, name: string | null | undefined): string {
  const n = (name ?? '').trim();
  return n && text ? text.replace(NAME_TOKEN, n) : text;
}

/** The clips as this creator films them: their own name wherever the script says [your name], spoken or on screen. */
export function personalClips(clips: BriefClip[], name: string | null | undefined): BriefClip[] {
  if (!(name ?? '').trim() || !clips.some((c) => /\[your name\]/i.test(`${c.text} ${c.onScreen} ${(c.doc?.texts ?? []).map((t) => t.text).join(' ')}`))) return clips;
  return clips.map((c) => ({
    ...c,
    text: withName(c.text, name),
    onScreen: withName(c.onScreen, name),
    doc: c.doc ? { ...c.doc, texts: c.doc.texts.map((t) => ({ ...t, text: withName(t.text, name) })) } : c.doc,
  }));
}

export function offlineSlot(creatorId: string, briefId: string): number {
  return hash(`${creatorId}:${briefId}`);
}
