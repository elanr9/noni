// The 4:5 Instagram copy of a 9:16 slide. Instagram's publishing API takes a
// feed image no taller than 4:5 and crops every carousel item to the first
// one, so each slide gets its own 1080x1350 file: the creator's framing refit
// to the shorter frame, and the same words laid out so they never collide.

import type { SlideCrop } from './editDocument.ts';
import { textBand, type SegmentBox } from './renderTimeline.ts';

export type SourceSize = { width: number; height: number };
type Frame = { width: number; height: number };

const MAX_ZOOM = 5;
/** Pixels kept between two stacked text boxes, and between text and the frame edge. */
const BOX_GAP_PX = 12;
const EDGE_MARGIN_PX = 24;
/** The frame textBand measures against. */
const BAND_FRAME_HEIGHT = 1920;

/** Widest window of the source with the given aspect (width over height), in source pixels. */
function coverSize(source: SourceSize, aspect: number): SourceSize {
  return source.width / source.height >= aspect
    ? { width: source.height * aspect, height: source.height }
    : { width: source.width, height: source.width / aspect };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * The creator's window refit to another aspect: same centre, same zoom, kept
 * inside the photo. Mirror of refitCrop in the app (components/creator/slides/photo-crop.ts).
 */
export function refitCropToAspect(crop: SlideCrop, source: SourceSize, aspect: number): SlideCrop {
  const cover = coverSize(source, aspect);
  const zoom = clamp(Math.min(cover.width / crop.width, cover.height / crop.height), 1, MAX_ZOOM);
  const width = cover.width / zoom;
  const height = cover.height / zoom;
  return {
    x: Math.round(clamp(crop.x + crop.width / 2 - width / 2, 0, source.width - width)),
    y: Math.round(clamp(crop.y + crop.height / 2 - height / 2, 0, source.height - height)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * True when a crop is just the middle of the whole photo at the given aspect.
 * The app sent that as every slide's Instagram crop whatever the creator
 * framed, so it says nothing about what they wanted.
 */
export function isCentredCover(crop: SlideCrop, source: SourceSize, aspect: number): boolean {
  const cover = coverSize(source, aspect);
  const near = (a: number, b: number) => Math.abs(a - b) <= 2;
  return (
    near(crop.width, cover.width) &&
    near(crop.height, cover.height) &&
    near(crop.x, (source.width - cover.width) / 2) &&
    near(crop.y, (source.height - cover.height) / 2)
  );
}

/**
 * The window of the photo the Instagram copy shows. A crop the creator set
 * for Instagram is kept; otherwise their 9:16 window is refit, so a zoomed
 * or panned slide shows the same subject on both platforms. Null when there
 * is nothing to work from.
 */
export function instagramCropFor(params: {
  crop: SlideCrop | null;
  instagramCrop: SlideCrop | null;
  source: SourceSize | null;
  aspect: number;
}): SlideCrop | null {
  const { crop, instagramCrop, source, aspect } = params;
  const sized = source && source.width > 0 && source.height > 0 ? source : null;
  if (instagramCrop && (!sized || !isCentredCover(instagramCrop, sized, aspect))) return instagramCrop;
  if (crop && sized && crop.width > 0 && crop.height > 0) return refitCropToAspect(crop, sized, aspect);
  if (instagramCrop) return instagramCrop;
  if (!sized) return null;
  const cover = coverSize(sized, aspect);
  return {
    x: Math.round((sized.width - cover.width) / 2),
    y: Math.round((sized.height - cover.height) / 2),
    width: Math.round(cover.width),
    height: Math.round(cover.height),
  };
}

/**
 * Text boxes placed on the 9:16 frame, laid out for a shorter frame. Each box
 * keeps its place as a fraction of the height, which keeps it over the same
 * part of the photo. The glyphs do not shrink with the frame though, so two
 * boxes stacked close on 9:16 would run into each other: those are spread
 * back to the spacing they had (never wider), the stack stays centred where
 * it was, and the whole of it is kept inside the frame.
 */
export function boxesForFrame<T extends SegmentBox>(boxes: T[], to: Frame): T[] {
  if (boxes.length === 0) return boxes;
  const items = boxes
    .map((box, index) => {
      const band = textBand(box);
      return {
        index,
        from: box.y * BAND_FRAME_HEIGHT,
        centre: box.y * to.height,
        height: (band.bottom - band.top) * BAND_FRAME_HEIGHT,
      };
    })
    .sort((a, b) => a.from - b.from);
  const wanted = items.reduce((sum, item) => sum + item.centre, 0) / items.length;
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1];
    const cur = items[i];
    const clear = (prev.height + cur.height) / 2 + BOX_GAP_PX;
    const need = Math.min(cur.from - prev.from, clear);
    if (cur.centre - prev.centre < need) cur.centre = prev.centre + need;
  }
  const mean = items.reduce((sum, item) => sum + item.centre, 0) / items.length;
  let shift = wanted - mean;
  const top = Math.min(...items.map((item) => item.centre - item.height / 2)) + shift;
  const bottom = Math.max(...items.map((item) => item.centre + item.height / 2)) + shift;
  if (bottom - top > to.height - 2 * EDGE_MARGIN_PX) {
    // Taller than the frame: centre it and let both ends share the overflow.
    shift += to.height / 2 - (top + bottom) / 2;
  } else if (top < EDGE_MARGIN_PX) {
    shift += EDGE_MARGIN_PX - top;
  } else if (bottom > to.height - EDGE_MARGIN_PX) {
    shift -= bottom - (to.height - EDGE_MARGIN_PX);
  }
  const out = boxes.slice();
  for (const item of items) {
    out[item.index] = { ...boxes[item.index], y: (item.centre + shift) / to.height };
  }
  return out;
}
