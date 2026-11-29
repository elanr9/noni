// Time scale shared by every lane on the timeline. Inside the scrolled
// content a time sits at x = ms / msPerPx. The strip is drawn at
// originPx + that, and the scroll offset is the x under the fixed centre
// playhead, so offset = originPx + ms / msPerPx. The origin exists so a zoom
// or a trim from the left can keep a chosen point still on screen in the same
// render as the layout change, without touching the scroll offset.
import { create } from 'zustand';

export const DEFAULT_PX_PER_SEC = 56;
export const MIN_PX_PER_SEC = 24;
export const MAX_PX_PER_SEC = 320;

export const DEFAULT_MS_PER_PX = 1000 / DEFAULT_PX_PER_SEC;
export const MIN_MS_PER_PX = 1000 / MAX_PX_PER_SEC;
export const MAX_MS_PER_PX = 1000 / MIN_PX_PER_SEC;

export type Scale = { msPerPx: number; originPx: number };

type TimelineScaleState = Scale & {
  setScale(scale: Scale): void;
  reset(): void;
};

export function clampMsPerPx(msPerPx: number): number {
  if (!Number.isFinite(msPerPx) || msPerPx <= 0) return DEFAULT_MS_PER_PX;
  return Math.max(MIN_MS_PER_PX, Math.min(MAX_MS_PER_PX, msPerPx));
}

export const useTimelineScale = create<TimelineScaleState>((set) => ({
  msPerPx: DEFAULT_MS_PER_PX,
  originPx: 0,
  setScale(scale) {
    set({ msPerPx: clampMsPerPx(scale.msPerPx), originPx: Number.isFinite(scale.originPx) ? scale.originPx : 0 });
  },
  reset() {
    set({ msPerPx: DEFAULT_MS_PER_PX, originPx: 0 });
  },
}));

export function msToPx(ms: number, msPerPx: number): number {
  return ms / msPerPx;
}

export function pxToMs(px: number, msPerPx: number): number {
  return px * msPerPx;
}

/** Scroll offset that puts `ms` under the playhead. */
export function offsetForMs(ms: number, scale: Scale): number {
  return scale.originPx + ms / scale.msPerPx;
}

/** Time under the playhead at a scroll offset, kept inside the video. */
export function msForOffset(offsetPx: number, scale: Scale, totalMs: number): number {
  const ms = Math.round((offsetPx - scale.originPx) * scale.msPerPx);
  return Math.max(0, Math.min(totalMs, ms));
}

/** A new zoom that leaves the time under `offsetPx` where it is on screen. */
export function zoomAround(scale: Scale, offsetPx: number, msPerPx: number): Scale {
  const next = clampMsPerPx(msPerPx);
  const ms = (offsetPx - scale.originPx) * scale.msPerPx;
  return { msPerPx: next, originPx: offsetPx - ms / next };
}

/** After `removedMs` came off the timeline before a point, the origin that keeps everything after it still. */
export function originAfterCut(scale: Scale, removedMs: number): Scale {
  return { msPerPx: scale.msPerPx, originPx: scale.originPx + removedMs / scale.msPerPx };
}

/** Ruler label spacing for a zoom: 1, 2, 5 or 10 seconds, so labels never crowd. */
export function rulerStepMs(msPerPx: number): number {
  const pxPerSec = 1000 / msPerPx;
  if (pxPerSec >= 110) return 1000;
  if (pxPerSec >= 50) return 2000;
  if (pxPerSec >= 28) return 5000;
  return 10000;
}
