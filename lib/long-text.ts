/**
 * Long Text posts: one 6 second clip with a text on it that takes two or
 * three watches to read. The text a manager saves is the master. Each creator
 * films under their own copy of it, a few small changes written and checked
 * by the long-text-variants function and kept on the brief, so no two
 * accounts post the same string (ensureLongTextVariants in
 * brief-library-api.ts asks for them).
 *
 * The text always sits in the same place: centred, 84% wide, its middle a
 * little above the middle of the frame, sized down until it clears the top
 * bar and the caption. The render centres a text on its y; the in app
 * previews place the first line, so the two are worked out together here.
 */
import { stText, type Brief, type StText } from './brief-library';
import { OVERLAY_TEXT_SPEC } from './overlay-boxes';
import { wrapOverlayLines } from './overlay-text-metrics';

export const LONG_TEXT_SECONDS = 6;
export const LONG_TEXT_NOTES = 'Film 6 seconds of anything.';

/** A 6 second clip under one text: a guided Long Text, or an outline one where the creator writes the text. */
export function isSixSecond(b: Pick<Brief, 'type' | 'clips'> | null | undefined): boolean {
  return !!b && b.type === 'Long Text' && !!b.clips?.length;
}

export type LongTextVariants = { for: string; texts: string[] };

/** Sizes are px at a 300 wide frame, as in StText. */
const FRAME_W = 300;
const FRAME_ASPECT = 9 / 16;
/** Where the middle of the text sits, percent from the top. */
const CENTER_Y = 45;
/** The tallest the text may run, as a share of the frame height. */
const MAX_HEIGHT = 0.62;
const SIZE = 15;
const SIZE_SHORT = 22;
const SIZE_MIN = 8.5;

export type LongTextLayout = { size: number; lines: string[]; /** Percent from the top to the middle of the text. */ cy: number; /** Percent from the top to the middle of the first line. */ firstY: number };

/** The size and place of a long text, wrapped exactly as the render wraps it. */
export function longTextLayout(text: string): LongTextLayout {
  const t = text.trim();
  const wrap = (size: number) => wrapOverlayLines(t, OVERLAY_TEXT_SPEC.maxWidth / (size / FRAME_W), 'condensed');
  const pitch = (size: number) => (size / FRAME_W) * OVERLAY_TEXT_SPEC.condensed.lineHeight * FRAME_ASPECT;
  let size = SIZE_SHORT;
  let lines = wrap(size);
  // A line or two reads big; anything longer starts at the long text size.
  if (lines.length > 3) {
    size = SIZE;
    lines = wrap(size);
    while (size > SIZE_MIN && lines.length * pitch(size) > MAX_HEIGHT) {
      size -= 0.5;
      lines = wrap(size);
    }
  }
  const firstY = CENTER_Y - ((lines.length - 1) / 2) * pitch(size) * 100;
  return { size, lines, cy: CENTER_Y, firstY };
}

/** The text as the in app previews draw it: already wrapped, placed by its first line. */
export function longTextPreview(text: string, id = 'lt'): StText {
  const l = longTextLayout(text);
  return stText(l.lines.join('\n'), { id, x: 50, y: l.firstY, w: 98, size: l.size, style: 'outline' });
}

/** The text as the timeline carries it to the render, which wraps and centres it on y. */
export function longTextOverlay(text: string, id = 'lt'): StText {
  const l = longTextLayout(text);
  return stText(text.trim(), { id, x: 50, y: l.cy, w: OVERLAY_TEXT_SPEC.maxWidth * 100, size: l.size, style: 'outline' });
}

/** Mirrors plainLongText in supabase/functions/_shared/ai/longText.ts; the two must agree on what the master is. */
export function plainLongText(text: string): string {
  return (text ?? '')
    .replace(/\{([^{}]*)\}/g, (_, g: string) => g.split('|')[0] ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The master text of a Long Text brief. */
export function longTextMaster(b: Pick<Brief, 'clips' | 'lt' | 'title'>): string {
  return plainLongText(b.clips?.[0]?.onScreen || b.lt?.onScreen || '');
}

/** The copies written for the text the brief holds now; none when the text changed since. */
export function liveVariants(b: Pick<Brief, 'clips' | 'lt' | 'title' | 'variants'>): string[] {
  const v = b.variants;
  return v && v.for === longTextMaster(b) ? v.texts.filter((t) => typeof t === 'string' && /\S/.test(t)) : [];
}

/** FNV-1a, 32 bit, over UTF-16 code units. The clip pool fingerprint in post-variant.ts and on the server uses the same one. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** This creator's copy: always the same one for the same creator and brief; the master until copies exist. */
export function creatorLongText(b: Pick<Brief, 'id' | 'clips' | 'lt' | 'title' | 'variants'>, creatorId: string | null | undefined): string {
  const pool = liveVariants(b);
  if (!pool.length) return longTextMaster(b) || b.title;
  return pool[hash(`${creatorId ?? ''}:${b.id}`) % pool.length];
}
