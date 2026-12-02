/**
 * One version of a guided post per creator. Accounts were banned for posting
 * the same numbered video with the same words in the same order, so no two
 * creators film the same thing from one brief: the hook stays as written,
 * the points trade places, each on-screen text takes one of a few light
 * rewordings, and the numbers are put back by position so a list still reads
 * 1, 2, 3 from the top.
 *
 * Pure: the slot (0, 1, 2, ... in the order creators opened the brief) picks
 * the version, and two different slots never pick the same one until every
 * combination has been used. The pool of rewordings is written by the
 * clip-variants function (supabase/functions), which shares the fingerprint
 * and the number marker below byte for byte.
 */
import type { Brief, BriefClip, ClipPool, StText } from './brief-library';
import { slideOnScreen } from './brief-template-slides';
import { hash, liveVariants, longTextMaster, typedVersions } from './long-text';

/**
 * A number typed in front of a text: "1. ", "#1 ", "1) ", "Tip 2: ". Group 2
 * is the number. A match is only a marker when it has a prefix (group 1) or
 * punctuation (group 3): "10 minutes a day" is plain text. Use markerNumber.
 */
export const NUMBER_MARKER = /^\s*((?:#|no\.?\s*|tip\s*|number\s*)?)(\d{1,2})([.):]?)(\s+)/i;

/** More clips than this would give more orders than there will ever be creators; the rest stay put. */
const MAX_MOVABLE = 7;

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

/** The pool as the row carries it; null for anything that is not one. */
export function parseClipPool(v: unknown): ClipPool | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const p = v as { for?: unknown; at?: unknown; pending?: unknown; movable?: unknown; texts?: unknown };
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
    movable: Array.isArray(p.movable) ? p.movable.filter((id): id is string => typeof id === 'string') : [],
    texts,
  };
}

/** The pool written for the clips the brief holds now; null while a run is in flight or the clips changed since. */
export function livePool(b: Pick<Brief, 'clips' | 'clipVariants'>): ClipPool | null {
  const p = b.clipVariants;
  if (!p || p.pending || !b.clips?.length) return null;
  return p.for === clipsFingerprint(b.clips) ? p : null;
}

/** One on-screen text of a clip: an entry of its text document, or its single line. */
type Entry = { key: string; text: string; /** Index in doc.texts; -1 for onScreen. */ ti: number };

function entriesOf(c: BriefClip): Entry[] {
  if (c.doc?.texts?.length) return c.doc.texts.map((t, ti) => ({ key: `${c.id}/${t.id}`, text: t.text ?? '', ti }));
  return c.onScreen ? [{ key: `${c.id}/_`, text: c.onScreen, ti: -1 }] : [];
}

/** The text that carries the clip's number: the first one with a marker. */
function numberedEntry(c: BriefClip): { ti: number; marker: Marker } | null {
  for (const e of entriesOf(c)) {
    const marker = markerOf(e.text);
    if (marker) return { ti: e.ti, marker };
  }
  return null;
}

/**
 * With no pool yet, a plain numbered list can still trade places: the clips
 * after the hook that are numbered, when there are at least three and they
 * count 1, 2, 3 upward. Anything else keeps its order.
 */
function listPositions(clips: BriefClip[]): number[] {
  const pos: number[] = [];
  const nums: number[] = [];
  clips.forEach((c, i) => {
    const n = i > 0 ? numberedEntry(c) : null;
    if (n) {
      pos.push(i);
      nums.push(Number(n.marker.num));
    }
  });
  return pos.length >= 3 && nums.every((n, j) => n === j + 1) ? pos : [];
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

/**
 * The clips this creator records from. The hook is clip 0 and comes back
 * untouched; movable clips trade places among their own positions; texts with
 * rewordings take one of them; numbers follow position. The input is never
 * changed and every clip keeps its id.
 */
export function variantClips(brief: VariantBrief, slot: number): BriefClip[] {
  const clips = brief.clips ?? [];
  if (clips.length < 2 || brief.type === 'Long Text') return clips.slice();
  const pool = livePool(brief);

  let pos: number[];
  if (pool) {
    const ids = new Set(pool.movable);
    pos = clips.map((c, i) => (i > 0 && ids.has(c.id) ? i : -1)).filter((i) => i > 0);
  } else {
    pos = listPositions(clips);
  }
  pos = pos.length >= 2 ? pos.slice(0, MAX_MOVABLE) : [];

  // The wordings on offer per text: none for the hook, which is never reworded.
  const options = new Map<string, string[]>();
  if (pool) {
    clips.forEach((c, i) => {
      if (i === 0) return;
      for (const e of entriesOf(c)) {
        const m = markerOf(e.text);
        const alts = rewordings(pool.texts[e.key], m ? e.text.slice(m.raw.length) : e.text);
        if (alts.length) options.set(e.key, alts);
      }
    });
  }
  const keys = [...options.keys()].sort();

  // The choices as one mixed radix number: the order first, then one digit per text.
  const radices = [factorial(pos.length), ...keys.map((k) => (options.get(k)?.length ?? 0) + 1)];
  const total = radices.reduce((t, r) => t * BigInt(r), BigInt(1));
  let n = scrambleSlot(slot, total, brief.id);
  const digits = radices.map((r) => {
    const d = Number(n % BigInt(r));
    n /= BigInt(r);
    return d;
  });
  const pick = new Map(keys.map((k, i) => [k, digits[i + 1]]));

  const order = clips.slice();
  unrankPermutation(digits[0], pos.length).forEach((src, i) => {
    order[pos[i]] = clips[pos[src]];
  });

  // The markers as the master shows them top to bottom; the numbered clips take them back in their new order.
  const markers: Marker[] = [];
  clips.forEach((c, i) => {
    const num = i > 0 ? numberedEntry(c) : null;
    if (num) markers.push(num.marker);
  });
  let next = 0;

  return order.map((c, i) => {
    if (i === 0) return c;
    const own = numberedEntry(c);
    const placed = own ? (markers[next++] ?? own.marker) : null;
    const hasDoc = !!c.doc?.texts?.length;
    let changed = false;
    let line = c.onScreen;
    const texts: StText[] | null = hasDoc && c.doc ? c.doc.texts.slice() : null;

    for (const e of entriesOf(c)) {
      const m = markerOf(e.text);
      const choice = pick.get(e.key) ?? 0;
      // The clip's number follows its position; any other number typed in front of a text stays as it is.
      const front = m ? (own && placed && e.ti === own.ti ? placed.raw : m.raw) : '';
      const body = choice > 0 ? (options.get(e.key)?.[choice - 1] ?? '') : m ? e.text.slice(m.raw.length) : e.text;
      const text = front + body;
      if (text === e.text) continue;
      changed = true;
      if (texts && e.ti >= 0) {
        const t = texts[e.ti];
        // Coloured word ranges only still line up when the wording stayed and the number is as wide as before.
        const keepSpans = choice === 0 && front.length === (m?.raw.length ?? 0);
        texts[e.ti] = { ...t, text, spans: keepSpans ? t.spans : [] };
      } else {
        line = text;
      }
    }

    // A number said out loud follows the one on screen.
    let script = c.text;
    if (own && placed && placed.num !== own.marker.num) {
      const sm = markerOf(c.text);
      if (sm && Number(sm.num) === Number(own.marker.num)) {
        script = c.text.slice(0, sm.at) + placed.num + c.text.slice(sm.at + sm.num.length);
        changed = true;
      }
    }

    if (!changed) return c;
    if (texts && c.doc) {
      const doc = { ...c.doc, texts };
      // The same line both template editors write on save: the texts joined.
      return { ...c, text: script, doc, onScreen: slideOnScreen(doc) };
    }
    return { ...c, text: script, onScreen: line };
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
export function offlineSlot(creatorId: string, briefId: string): number {
  return hash(`${creatorId}:${briefId}`);
}
