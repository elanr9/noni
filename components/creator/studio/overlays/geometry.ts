// Placement maths shared by the stage items. Every function is a worklet so
// the gesture callbacks can call it on the UI thread.
import { CENTER_SNAP, PLACE_EDGE } from '../../slides/frame';

/** Server clamp for a picture pop-up width (same as the legacy inset). */
export const MIN_IMAGE_WIDTH = 0.15;
export const MAX_IMAGE_WIDTH = 0.95;
/** Corner radius and shadow as fractions of the frame width: the render's 2.5 vmin corners and its 40% black shadow blurred 4 vmin (ffmpegOverlay.ts). */
export const IMAGE_CORNER_RADIUS = 0.025;
export const IMAGE_SHADOW_ALPHA = 0.4;
export const IMAGE_SHADOW_BLUR = 0.04;
/** A pinch does nothing until the fingers have moved this much, so two fingers resting on an item never resize it. */
const PINCH_SNAP = 0.02;

export function clampValue(n: number, lo: number, hi: number): number {
  'worklet';
  return Math.max(lo, Math.min(hi, n));
}

export function clampCenter(x: number, y: number): { x: number; y: number } {
  'worklet';
  return {
    x: clampValue(x, PLACE_EDGE, 1 - PLACE_EDGE),
    y: clampValue(y, PLACE_EDGE, 1 - PLACE_EDGE),
  };
}

export function snapCenterX(x: number): number {
  'worklet';
  return Math.abs(x - 0.5) < CENTER_SNAP ? 0.5 : x;
}

/** The frame is taller than it is wide, so the same finger distance is a smaller fraction of it. */
const CENTER_SNAP_Y = 0.014;

export function snapCenterY(y: number): number {
  'worklet';
  return Math.abs(y - 0.5) < CENTER_SNAP_Y ? 0.5 : y;
}

/** An item whose centre is dragged below this fraction of the frame is over the bin. */
export const BIN_Y = 0.89;

/** Past that the size picks up from where it was, with no jump: the slack is taken off, not skipped over. */
export function snapRatio(ratio: number): number {
  'worklet';
  const d = ratio - 1;
  if (Math.abs(d) < PINCH_SNAP) return 1;
  return d > 0 ? ratio - PINCH_SNAP : ratio + PINCH_SNAP;
}
