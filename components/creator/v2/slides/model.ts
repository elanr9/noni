// The slideshow maker's local model: one slide per template clip with the
// picked photo, the on-screen text document and the crop. Drafts live in
// AsyncStorage under the brief id so closing the app keeps the work.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { clipOverlays, clipTexts, fitLabel, shortLabel, stText, type Brief, type ClipDoc } from '../../../../lib/brief-library';
import { toTextOverlay } from '../../../../lib/brief-template-doc';
import { parseOverlayCrop, type SlideImage } from '../../../../lib/edit-document';
import type { OverlayBox } from '../../../../lib/overlay-boxes';
import type { PickedPhoto, SlideshowSlideInput } from '../../../../lib/submissions';
import { centeredCrop, refitCrop, type PhotoCrop } from '../../slides/photo-crop';

/** Zoom and pan as the crop step holds them: scale about the centre, then a translate in percent of the frame. */
export type SlideCrop = { z: number; x: number; y: number };

export type Slide = {
  id: string;
  photo: PickedPhoto | null;
  /** Flat text for thumbnails and the submit caption; the doc is the truth. */
  text: string;
  doc: ClipDoc | null;
  crop: SlideCrop | null;
};

export const FRAME_ASPECT = 9 / 16;
// v2: drafts saved before creators had their own version hold the master's words and are dropped.
export const slidesDraftKey = (briefId: string) => `noni.slides.v2.${briefId}`;
const KEY = slidesDraftKey;

export function slidesFromBrief(b: Brief): Slide[] {
  const clips = b.clips ?? [];
  return clips.map((c, i) => ({ id: `s${i}`, photo: null, text: c.onScreen || shortLabel(c.text) || '', doc: c.doc ? { texts: clipTexts(c), overlays: clipOverlays(c) } : null, crop: null }));
}

export function slideDoc(s: Slide): ClipDoc {
  return s.doc ?? { texts: s.text ? [stText(s.text, fitLabel(s.text))] : [], overlays: [] };
}

export async function loadSlidesDraft(briefId: string): Promise<Slide[] | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY(briefId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Slide[];
    return Array.isArray(parsed) && parsed.length ? parsed : null;
  } catch {
    return null;
  }
}

/** Told each time a slideshow draft is written or dropped, with the place it is kept under: a cover on show reads it again. */
const watchers = new Set<(briefId: string) => void>();
export function onSlidesDraftChange(fn: (briefId: string) => void): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}
const changed = (briefId: string) => watchers.forEach((fn) => fn(briefId));

export function saveSlidesDraft(briefId: string, slides: Slide[]): Promise<void> {
  return AsyncStorage.setItem(KEY(briefId), JSON.stringify(slides))
    .catch(() => undefined)
    .then(() => changed(briefId));
}

export function clearSlidesDraft(briefId: string): void {
  AsyncStorage.removeItem(KEY(briefId))
    .catch(() => undefined)
    .then(() => changed(briefId));
}

/**
 * How far a photo may be moved each way at a zoom, in the crop's own percent of the frame. A photo is drawn to cover
 * the frame, so one wider than the frame has more of itself to the left and right (and a taller one above and below)
 * even before it is zoomed: `aspect` is the photo's width over its height, and without it the photo is taken to be
 * the frame's own shape. Runs on the UI thread too.
 */
export function cropRoom(z: number, aspect?: number | null): { x: number; y: number } {
  'worklet';
  const a = aspect && aspect > 0 ? aspect : FRAME_ASPECT;
  const wide = Math.max(1, a / FRAME_ASPECT);
  const tall = Math.max(1, FRAME_ASPECT / a);
  return { x: Math.max(0, (50 * (wide * z - 1)) / z), y: Math.max(0, (50 * (tall * z - 1)) / z) };
}

/** Keep zoom in 1..3 and the frame inside the photo, all of which can be reached. */
export function clampCrop(n: SlideCrop, aspect?: number | null): SlideCrop {
  'worklet';
  const z = Math.max(1, Math.min(3, n.z));
  const lim = cropRoom(z, aspect);
  return { z, x: Math.max(-lim.x, Math.min(lim.x, n.x)), y: Math.max(-lim.y, Math.min(lim.y, n.y)) };
}

/** The window of the source photo that fills the frame after zoom and pan, as fractions of the source. */
export function cropWindow(crop: SlideCrop | null, source: { width: number; height: number }): PhotoCrop {
  const cover = centeredCrop(source, FRAME_ASPECT);
  if (!crop) return cover;
  const w = cover.width / crop.z;
  const h = cover.height / crop.z;
  const x = cover.x + cover.width * (0.5 - crop.x / 100) - w / 2;
  const y = cover.y + cover.height * (0.5 - crop.y / 100) - h / 2;
  return { x: Math.max(0, Math.min(1 - w, x)), y: Math.max(0, Math.min(1 - h, y)), width: w, height: h };
}

/** Photos ready to submit: the TikTok cut from the crop step, and the same centre and zoom refit to 4:5 for Instagram. */
export function photosForSubmit(slides: Slide[]): PickedPhoto[] {
  return slides.flatMap((s) => {
    if (!s.photo) return [];
    if (!s.photo.source) return [s.photo];
    const crop = cropWindow(s.crop, s.photo.source);
    return [{ ...s.photo, crop, cropInstagram: s.photo.cropInstagram ?? refitCrop(crop, s.photo.source, 4 / 5) }];
  });
}

/** The slide's words as render boxes: same place, size and colors the Story editor shows. */
export function slideBoxes(s: Slide): OverlayBox[] {
  return slideDoc(s)
    .texts.filter((t) => t.text.trim().length > 0)
    .map((t) => {
      const { kind: _kind, startMs: _s, endMs: _e, ...box } = toTextOverlay(t, 0, 0);
      return box;
    });
}

/**
 * Pictures placed on the slide, as the slide shows them: a crop goes with its picture, and a screen recording is its
 * still (a slide is a photo; the recording's own file would be left off the post). Brand gradients have no file and stay off.
 */
export function slidePics(s: Slide): SlideImage[] {
  return slideDoc(s)
    .overlays.map((o) => ({ o, path: o.kind === 'video' ? (o.poster ?? '') : o.src }))
    .filter(({ path }) => !!path && !/^grad:/.test(path))
    .map(({ o, path }) => {
      const crop = parseOverlayCrop(o.crop);
      return { path, x: o.x / 100, y: o.y / 100, width: o.w / 100, ...(crop ? { crop } : {}) };
    });
}

/** Every filled slide ready for submitSlideshow: the cropped photo, its words and pictures. */
export function slidesForSubmit(slides: Slide[]): SlideshowSlideInput[] {
  const photos = photosForSubmit(slides);
  const filled = slides.filter((s) => s.photo);
  return filled.map((s, i) => ({ photo: photos[i], boxes: slideBoxes(s), pics: slidePics(s) }));
}
