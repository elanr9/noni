// The timeline: a ruler, the overlay bars, the filmstrip of clips with an add
// tile at its end and the sound lane, all sliding under a fixed centre
// playhead. One gesture surface covers it. A touch is read once at touch
// down: on a handle of the selected clip it trims, on the selected overlay
// bar it moves or resizes that overlay, held still on a clip it picks the
// clips up as tiles to reorder, anywhere else it scrubs. A tap selects.
//
// The scroll offset lives on the UI thread and only ever slides the strip.
// Anything that changes the layout (zoom, a trim from the left) keeps its
// anchor still through the scale's origin, which renders with the layout.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Image, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withDecay,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import {
  assetById,
  blockRanges,
  moveBlock,
  trimCell,
  updateOverlay,
  type VideoDocument,
} from '../../../../lib/edit-document';
import { onVideo, useStudioStore } from '../../../../lib/studio-store';
import { formatSeconds } from '../../../../lib/video-edit';
import { color, editor } from '../../../../theme/v2';
import { Icon } from '../../../v2/Icon';
import { useEvent } from '../../editor/useEvent';
import { soft, thud, tick } from '../haptics';
import { BlockThumbs } from './BlockThumbs';
import {
  ADD_W,
  AUDIO_H,
  AUDIO_TOP,
  BAR_HANDLE_W,
  BAR_REACH_IN,
  BAR_REACH_OUT,
  buildModel,
  CELL_GAP,
  CLIP_H,
  CLIP_INSET,
  CLIP_RADIUS,
  CLIP_TOP,
  dragOverlayWindow,
  grabAt,
  HANDLE_REACH_IN,
  HANDLE_REACH_OUT,
  HANDLE_W,
  hitTest,
  LANE_SLOP,
  NO_BOX,
  overlaySnapTargets,
  reorderSlot,
  RULER_H,
  selectedBox,
  TILE_GAP,
  TILE_PITCH,
  TILE_W,
  tileRowStart,
  tileSlot,
  TIMELINE_H,
  type BarBox,
  type ClipBox,
  type OverlayDrag,
  type TimelineModel,
} from './layout';
import { msForOffset, offsetForMs, originAfterCut, rulerStepMs, useTimelineScale, zoomAround, type Scale } from './scale';
import { useAssetFrames } from './useAssetFrames';

const SCRUB_THROTTLE_MS = 33;
const HOLD_MS = 280;
const SNAP_PX = 7;
const EDGE_PX = 44;
const EDGE_SPEED = 0.45;

// What the one pan is doing. Decided at touch down, entered when the finger moves.
const IDLE = 0;
const PENDING = 1;
const SCRUB = 2;
const TRIM_IN = 3;
const TRIM_OUT = 4;
const OV_MOVE = 5;
const OV_START = 6;
const OV_END = 7;
const REORDER = 8;

type Busy = 'idle' | 'scrub' | 'trim' | 'overlay' | 'reorder' | 'pinch';

export type TimelineStripProps = {
  doc: VideoDocument;
  /** Hold to reorder lands here instead of a plain move (a reel keeps a locked plug in place). */
  onReorder?: (blockId: string, toIndex: number) => void;
  /** The add tile after the last clip; without it there is no tile. */
  onAddClip?: () => void;
  addLabel?: string;
  /** The sound lane; without it the lane is not drawn. `title` null is the empty lane. */
  sound?: { title: string | null };
  onSound?: () => void;
  /** Assets this phone can neither play nor upload; their clips are marked. */
  missing?: readonly string[];
};

const Ruler = memo(function Ruler({ totalMs, msPerPx }: { totalMs: number; msPerPx: number }): JSX.Element {
  const stepMs = rulerStepMs(msPerPx);
  const marks: JSX.Element[] = [];
  for (let t = 0; t <= totalMs; t += stepMs) {
    const x = t / msPerPx;
    marks.push(
      <Text key={`l${t}`} style={[styles.rulerLabel, { left: x - 22 }]}>
        {`${Math.floor(t / 60000)}:${String(Math.floor(t / 1000) % 60).padStart(2, '0')}`}
      </Text>,
    );
    const mid = t + stepMs / 2;
    if (mid < totalMs) marks.push(<View key={`t${t}`} style={[styles.rulerDot, { left: mid / msPerPx - 1 }]} />);
  }
  return (
    <View style={[styles.ruler, { width: totalMs / msPerPx + 44 }]} pointerEvents="none">
      {marks}
    </View>
  );
});

const Clip = memo(function Clip(props: { doc: VideoDocument; box: ClipBox; msPerPx: number; missing: boolean }): JSX.Element | null {
  const { doc, box, msPerPx, missing } = props;
  const block = doc.blocks.find((b) => b.id === box.blockId);
  if (!block) return null;
  const laneH = block.cells.length > 1 ? (CLIP_H - CELL_GAP) / 2 : CLIP_H;
  const width = Math.max(1, box.width - CLIP_INSET * 2);
  return (
    <View style={[styles.clip, { left: box.x + CLIP_INSET, width }]} pointerEvents="none">
      {block.cells.map((cell, i) => (
        <View key={cell.id} style={[styles.cell, { top: i * (laneH + CELL_GAP), height: laneH }]}>
          <BlockThumbs asset={assetById(doc, cell.assetId)} clip={cell} width={width} height={laneH} msPerPx={msPerPx} />
        </View>
      ))}
      {missing ? (
        <View style={styles.clipMissing}>
          <Icon name="error" size={16} color={editor.warn} />
        </View>
      ) : null}
    </View>
  );
});

/** The selected clip: a white frame with a grab handle outside each end, and its length. */
function ClipFrame({ box, cellIndex }: { box: ClipBox; cellIndex: number }): JSX.Element {
  const split = box.cells > 1;
  const laneH = split ? (CLIP_H - CELL_GAP) / 2 : CLIP_H;
  const top = CLIP_TOP + (split ? cellIndex * (laneH + CELL_GAP) : 0);
  return (
    <View pointerEvents="none" style={[styles.frame, { left: box.x - HANDLE_W, width: box.width + HANDLE_W * 2, top, height: laneH }]}>
      <View style={[styles.handle, styles.handleL]}>
        <View style={styles.grip} />
      </View>
      <View style={styles.frameMid}>
        {box.width > 44 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{formatSeconds(box.endMs - box.startMs)}</Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.handle, styles.handleR]}>
        <View style={styles.grip} />
      </View>
    </View>
  );
}

const Bar = memo(function Bar({ bar, label, selected }: { bar: BarBox; label: string; selected: boolean }): JSX.Element {
  const tint = bar.kind === 'text' ? editor.laneText : editor.laneImage;
  const roomy = bar.height >= 14;
  return (
    <View
      pointerEvents="none"
      style={[styles.bar, { left: bar.x, width: bar.width, top: bar.y, height: bar.height, backgroundColor: tint, borderRadius: Math.min(6, bar.height / 2) }, selected ? styles.barOn : null]}
    >
      {selected ? <View style={[styles.barHandle, styles.barHandleL]} /> : null}
      {roomy && bar.width > 34 ? (
        <View style={[styles.barBody, selected ? { paddingHorizontal: BAR_HANDLE_W + 2 } : null]}>
          <Icon name={bar.kind === 'text' ? 'title' : 'image'} size={11} color={editor.white} />
          <Text numberOfLines={1} style={styles.barText}>
            {label}
          </Text>
        </View>
      ) : null}
      {selected ? <View style={[styles.barHandle, styles.barHandleR]} /> : null}
    </View>
  );
});

/** The sound lane. Its label stays in view while the lane slides under it. */
function AudioLane(props: { title: string | null; totalPx: number; offset: SharedValue<number>; origin: SharedValue<number>; centre: SharedValue<number> }): JSX.Element {
  const { title, totalPx, offset, origin, centre } = props;
  const width = Math.max(totalPx, 120);
  const label = useAnimatedStyle(() => {
    const left = offset.get() - origin.get() - centre.get() + 10;
    return { transform: [{ translateX: Math.max(0, Math.min(Math.max(0, width - 110), left)) }] };
  });
  return (
    <View pointerEvents="none" style={[styles.audio, { width, backgroundColor: title ? editor.laneAudio : editor.laneGhost }]}>
      <Animated.View style={[styles.audioLabel, label]}>
        <Icon name={title ? 'music_note' : 'add'} size={13} color={title ? editor.white : editor.w60} />
        <Text numberOfLines={1} style={[styles.audioText, { color: title ? editor.white : editor.w60 }]}>
          {title ?? 'Add sound'}
        </Text>
      </Animated.View>
    </View>
  );
}

type ReorderState = { blockId: string; held: number };

function Tile(props: { doc: VideoDocument; blockId: string; index: number; held: number; target: SharedValue<number>; dragX: SharedValue<number>; rowX: SharedValue<number> }): JSX.Element {
  const { doc, blockId, index, held, target, dragX, rowX } = props;
  const block = doc.blocks.find((b) => b.id === blockId);
  const cell = block?.cells[0] ?? null;
  const asset = cell ? assetById(doc, cell.assetId) : null;
  const { frames, frameIntervalMs } = useAssetFrames(asset);
  const uri = asset?.kind === 'image' ? asset.localUri : cell ? (frames[Math.floor(cell.inMs / Math.max(1, frameIntervalMs))] ?? frames[0] ?? null) : null;
  const mine = index === held;
  const style = useAnimatedStyle(() => {
    if (mine) {
      return {
        transform: [{ translateX: dragX.get() - rowX.get() - TILE_W / 2 }, { scale: withSpring(1.12, { damping: 18, stiffness: 320 }) }],
        zIndex: 5,
      };
    }
    return {
      transform: [{ translateX: withSpring(tileSlot(index, held, target.get()) * TILE_PITCH, { damping: 26, stiffness: 340, mass: 0.8 }) }, { scale: 1 }],
      zIndex: 1,
    };
  });
  return (
    <Animated.View style={[styles.tile, mine ? styles.tileHeld : null, style]}>
      {uri ? <Image source={{ uri }} resizeMode="cover" fadeDuration={0} style={StyleSheet.absoluteFill} /> : null}
      <View style={styles.tileBadge}>
        <Text style={styles.tileText}>{index + 1}</Text>
      </View>
    </Animated.View>
  );
}

export function TimelineStrip(props: TimelineStripProps): JSX.Element {
  const { doc, onReorder, onAddClip, addLabel = 'Add clip', sound, onSound, missing } = props;
  const msPerPx = useTimelineScale((s) => s.msPerPx);
  const originPx = useTimelineScale((s) => s.originPx);
  const selection = useStudioStore((s) => s.selection);
  const [width, setWidth] = useState(0);
  const [reorder, setReorder] = useState<ReorderState | null>(null);

  const model = useMemo<TimelineModel>(() => buildModel(doc, msPerPx), [doc, msPerPx]);
  const box = useMemo(() => selectedBox(model, selection), [model, selection]);
  const lanes = useMemo(() => ({ add: !!onAddClip, audio: !!sound && !!onSound }), [onAddClip, sound, onSound]);

  const latest = useRef({ doc, model, width, lanes, onReorder, onAddClip, onSound });
  useLayoutEffect(() => {
    latest.current = { doc, model, width, lanes, onReorder, onAddClip, onSound };
  });
  const busy = useRef<Busy>('idle');
  const lastScrubAt = useRef(0);
  const lastBlock = useRef<string | null>(null);

  // UI thread state.
  const offset = useSharedValue(0);
  const lo = useSharedValue(0);
  const hi = useSharedValue(0);
  const origin = useSharedValue(0);
  const centre = useSharedValue(0);
  const totalPx = useSharedValue(0);
  const count = useSharedValue(0);
  const mode = useSharedValue(IDLE);
  const pending = useSharedValue(SCRUB);
  const decaying = useSharedValue(false);
  const swallowTap = useSharedValue(false);
  const startOffset = useSharedValue(0);
  const holdTimer = useSharedValue(0);
  const sel = useSharedValue(NO_BOX);
  const dragX = useSharedValue(0);
  const rowX = useSharedValue(0);
  const rowMin = useSharedValue(0);
  const rowMax = useSharedValue(0);
  const reordering = useSharedValue(false);
  const target = useDerivedValue(() => reorderSlot(dragX.get(), rowX.get(), count.get()));

  const scaleNow = (): Scale => {
    const s = useTimelineScale.getState();
    return { msPerPx: s.msPerPx, originPx: s.originPx };
  };

  // The origin means nothing across two openings of the editor; the zoom is kept.
  useLayoutEffect(() => {
    const s = useTimelineScale.getState();
    s.setScale({ msPerPx: s.msPerPx, originPx: 0 });
  }, []);

  useEffect(() => {
    lo.set(originPx);
    hi.set(originPx + model.totalPx);
    origin.set(originPx);
    totalPx.set(model.totalPx);
    count.set(model.clips.length);
    centre.set(width / 2);
    sel.set(box);
  }, [originPx, model, width, box, lo, hi, origin, totalPx, count, centre, sel]);

  // The strip follows the playhead whenever no finger owns it.
  useEffect(() => {
    if (width <= 0) return;
    offset.set(offsetForMs(useStudioStore.getState().playheadMs, scaleNow()));
    return useStudioStore.subscribe((state, prev) => {
      if (state.playing && !prev.playing && busy.current === 'scrub') {
        // Play pressed while the strip was still coasting.
        cancelAnimation(offset);
        decaying.set(false);
        busy.current = 'idle';
      }
      if (busy.current !== 'idle') return;
      if (state.playheadMs === prev.playheadMs && state.document === prev.document) return;
      const px = offsetForMs(state.playheadMs, scaleNow());
      offset.set(state.playing && prev.playing ? withTiming(px, { duration: 50, easing: Easing.linear }) : px);
    });
  }, [width, offset, decaying]);

  const settleOnPlayhead = (animated: boolean) => {
    const px = offsetForMs(useStudioStore.getState().playheadMs, scaleNow());
    offset.set(animated ? withTiming(px, { duration: 180, easing: Easing.out(Easing.cubic) }) : px);
  };

  // ---- Scrub ------------------------------------------------------------

  const jsScrubStart = useEvent(() => {
    busy.current = 'scrub';
    lastBlock.current = null;
    useStudioStore.getState().setPlaying(false);
  });
  const jsScrubPx = useEvent((px: number) => {
    if (busy.current !== 'scrub') return;
    const now = Date.now();
    if (now - lastScrubAt.current < SCRUB_THROTTLE_MS) return;
    lastScrubAt.current = now;
    const { model: m } = latest.current;
    const ms = msForOffset(px, scaleNow(), m.totalMs);
    useStudioStore.getState().setPlayhead(ms);
    // A tick each time the playhead crosses a cut.
    const under = m.clips.find((c) => ms >= c.startMs && ms < c.endMs)?.blockId ?? null;
    if (under !== lastBlock.current) {
      if (lastBlock.current !== null && under !== null) tick();
      lastBlock.current = under;
    }
  });
  const jsScrubEnd = useEvent((px: number) => {
    if (busy.current !== 'scrub') return;
    busy.current = 'idle';
    useStudioStore.getState().setPlayhead(msForOffset(px, scaleNow(), latest.current.model.totalMs));
  });

  // ---- Trim -------------------------------------------------------------

  const trim = useRef<{ blockId: string; cellIndex: number; edge: 'in' | 'out'; scale0: Scale; dur0: number; removed: number; atLimit: boolean } | null>(null);

  const jsTrimStart = useEvent((isIn: boolean) => {
    const store = useStudioStore.getState();
    const s = store.selection;
    if (s?.kind !== 'block' || store.document?.format !== 'video') return;
    const range = blockRanges(store.document).find((r) => r.block.id === s.blockId);
    if (!range) return;
    store.setPlaying(false);
    store.gestureBegin();
    busy.current = 'trim';
    trim.current = { blockId: s.blockId, cellIndex: s.cellIndex, edge: isIn ? 'in' : 'out', scale0: scaleNow(), dur0: range.endMs - range.startMs, removed: 0, atLimit: false };
    soft();
  });
  const jsTrimUpdate = useEvent((dx: number) => {
    const t = trim.current;
    const store = useStudioStore.getState();
    const base = store.gestureBase;
    if (!t || base?.format !== 'video') return;
    // Always from the document the drag started on, so finger travel maps to one trim and rounding never piles up.
    const next = trimCell(base, t.blockId, t.cellIndex, t.edge, dx * t.scale0.msPerPx);
    const range = blockRanges(next).find((r) => r.block.id === t.blockId);
    if (!range) return;
    const removed = t.dur0 - (range.endMs - range.startMs);
    const still = removed === t.removed;
    if (!still) t.atLimit = false;
    else if (!t.atLimit && Math.abs(dx * t.scale0.msPerPx - (t.edge === 'in' ? removed : -removed)) > 120) {
      // The finger kept going and the clip did not: it is at the end of its footage or its shortest.
      t.atLimit = true;
      tick();
    }
    t.removed = removed;
    store.gestureUpdate(() => next);
    // A trim from the left keeps everything after the cut still, so the handle is what moves.
    if (t.edge === 'in') useTimelineScale.getState().setScale(originAfterCut(t.scale0, removed));
    store.setPlayhead(t.edge === 'in' ? range.startMs : Math.max(range.startMs, range.endMs - 1));
  });
  const jsTrimEnd = useEvent(() => {
    if (!trim.current) return;
    trim.current = null;
    useStudioStore.getState().gestureEnd();
    busy.current = 'idle';
    settleOnPlayhead(true);
  });

  // ---- Overlay bar ------------------------------------------------------

  const drag = useRef<{ id: string; kind: OverlayDrag; base: { startMs: number; endMs: number }; targets: number[]; snapped: number | null } | null>(null);

  const jsOverlayStart = useEvent((which: number) => {
    const store = useStudioStore.getState();
    const s = store.selection;
    if (s?.kind !== 'overlay' || store.document?.format !== 'video') return;
    const o = store.document.overlays.find((x) => x.id === s.overlayId);
    if (!o) return;
    store.setPlaying(false);
    store.gestureBegin();
    busy.current = 'overlay';
    drag.current = {
      id: o.id,
      kind: which === OV_START ? 'start' : which === OV_END ? 'end' : 'move',
      base: { startMs: o.startMs, endMs: o.endMs },
      targets: overlaySnapTargets(store.document, o.id, store.playheadMs),
      snapped: null,
    };
    soft();
  });
  const jsOverlayUpdate = useEvent((dx: number) => {
    const d = drag.current;
    if (!d) return;
    const { msPerPx: scale } = scaleNow();
    const next = dragOverlayWindow(d.base, d.kind, Math.round(dx * scale), latest.current.model.totalMs, d.targets, SNAP_PX * scale);
    if (next.snapped !== d.snapped) {
      if (next.snapped !== null) tick();
      d.snapped = next.snapped;
    }
    useStudioStore.getState().gestureUpdate(onVideo((doc0) => updateOverlay(doc0, d.id, { startMs: next.startMs, endMs: next.endMs })));
  });
  const jsOverlayEnd = useEvent(() => {
    if (!drag.current) return;
    drag.current = null;
    useStudioStore.getState().gestureEnd();
    busy.current = 'idle';
  });

  // The strip went away under a finger: the open trim or bar drag is closed, not left to swallow undo and autosave.
  useEffect(
    () => () => {
      if (trim.current || drag.current) useStudioStore.getState().gestureEnd();
    },
    [],
  );

  // ---- Reorder ----------------------------------------------------------

  const frame = useFrameCallback((info) => {
    if (!reordering.get()) return;
    const dt = info.timeSincePreviousFrame ?? 16;
    const x = dragX.get();
    const w = centre.get() * 2;
    if (x < EDGE_PX) rowX.set(Math.min(rowMax.get(), rowX.get() + EDGE_SPEED * dt));
    else if (x > w - EDGE_PX) rowX.set(Math.max(rowMin.get(), rowX.get() - EDGE_SPEED * dt));
  }, false);

  const held = useRef<ReorderState | null>(null);
  const jsReorderStart = useEvent((cx: number, fingerX: number) => {
    const { model: m, width: w } = latest.current;
    const clip = m.clips.find((c) => cx >= c.x && cx < c.x + c.width);
    const store = useStudioStore.getState();
    if (!clip) return;
    store.setPlaying(false);
    if (m.clips.length < 2) {
      // Nothing to reorder against: a hold just picks the clip.
      store.select({ kind: 'block', blockId: clip.blockId, cellIndex: 0 });
      soft();
      return;
    }
    busy.current = 'reorder';
    const start = tileRowStart(m.clips.length, clip.index, fingerX, w);
    const rowW = m.clips.length * TILE_PITCH - TILE_GAP;
    rowX.set(start);
    rowMax.set(Math.max(start, 16));
    rowMin.set(Math.min(start, w - 16 - rowW));
    dragX.set(start + clip.index * TILE_PITCH + TILE_W / 2);
    dragX.set(withSpring(fingerX, { damping: 22, stiffness: 300 }));
    reordering.set(true);
    frame.setActive(true);
    store.select(null);
    held.current = { blockId: clip.blockId, held: clip.index };
    setReorder(held.current);
    thud();
  });
  const jsReorderEnd = useEvent((to: number) => {
    reordering.set(false);
    frame.setActive(false);
    const r = held.current;
    held.current = null;
    if (busy.current !== 'reorder' || !r) return;
    busy.current = 'idle';
    setReorder(null);
    if (to === r.held) return;
    const store = useStudioStore.getState();
    const land = latest.current.onReorder;
    if (land) land(r.blockId, to);
    else store.commit(onVideo((d) => moveBlock(d, r.blockId, to)));
    const now = useStudioStore.getState().document;
    const range = now?.format === 'video' ? blockRanges(now).find((x) => x.block.id === r.blockId) : undefined;
    if (range) useStudioStore.getState().setPlayhead(range.startMs);
    thud();
  });
  const jsSlotTick = useEvent(() => tick());
  useAnimatedReaction(
    () => (reordering.get() ? target.get() : -1),
    (now, before) => {
      if (now >= 0 && before !== null && before >= 0 && now !== before) runOnJS(jsSlotTick)();
    },
  );

  // ---- Pinch ------------------------------------------------------------

  const pinch0 = useRef<{ msPerPx: number; offset: number } | null>(null);
  const jsPinchStart = useEvent((offsetPx: number) => {
    if (busy.current !== 'idle' && busy.current !== 'scrub') return;
    busy.current = 'pinch';
    useStudioStore.getState().setPlaying(false);
    pinch0.current = { msPerPx: scaleNow().msPerPx, offset: offsetPx };
  });
  const jsPinchUpdate = useEvent((scale: number) => {
    const p = pinch0.current;
    if (!p || !(scale > 0)) return;
    useTimelineScale.getState().setScale(zoomAround(scaleNow(), p.offset, p.msPerPx / scale));
  });
  const jsPinchEnd = useEvent(() => {
    const p = pinch0.current;
    if (!p) return;
    pinch0.current = null;
    busy.current = 'idle';
    useStudioStore.getState().setPlayhead(msForOffset(p.offset, scaleNow(), latest.current.model.totalMs));
    settleOnPlayhead(false);
  });

  // ---- Tap --------------------------------------------------------------

  const jsTap = useEvent((cx: number, y: number) => {
    const { model: m, lanes: l, onAddClip: add, onSound: openSound } = latest.current;
    const store = useStudioStore.getState();
    const hit = hitTest(m, cx, y, l);
    if (hit.kind === 'clip') {
      const s = store.selection;
      const same = s?.kind === 'block' && s.blockId === hit.blockId && s.cellIndex === hit.cellIndex;
      store.select(same ? null : { kind: 'block', blockId: hit.blockId, cellIndex: hit.cellIndex });
      soft();
    } else if (hit.kind === 'overlay') {
      const o = store.document?.format === 'video' ? store.document.overlays.find((x) => x.id === hit.overlayId) : undefined;
      if (!o) return;
      store.setPlaying(false);
      store.select({ kind: 'overlay', overlayId: o.id });
      // Bring it on stage when the playhead is not already inside it.
      if (store.playheadMs < o.startMs || store.playheadMs >= o.endMs) store.setPlayhead(o.startMs);
      soft();
    } else if (hit.kind === 'add') {
      soft();
      add?.();
    } else if (hit.kind === 'audio') {
      soft();
      openSound?.();
    } else if (store.selection) {
      store.select(null);
    }
  });

  // ---- The gesture ------------------------------------------------------

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .maxPointers(1)
      .activeOffsetX([-10, 10])
      .shouldCancelWhenOutside(false)
      .onBegin((e) => {
        const coasting = decaying.get();
        cancelAnimation(offset);
        swallowTap.set(coasting);
        if (coasting) {
          decaying.set(false);
          runOnJS(jsScrubEnd)(offset.get());
        }
        const cx = e.x - centre.get() + offset.get() - origin.get();
        const s = sel.get();
        let next = SCRUB;
        if (s.kind === 'clip' && e.y >= s.y0 - LANE_SLOP && e.y <= s.y1 + LANE_SLOP) {
          const grab = grabAt(cx, s.x0, s.x1, HANDLE_REACH_OUT, HANDLE_REACH_IN);
          if (grab === 'start') next = TRIM_IN;
          else if (grab === 'end') next = TRIM_OUT;
        } else if (s.kind === 'overlay' && e.y >= s.y0 - LANE_SLOP && e.y <= s.y1 + LANE_SLOP) {
          // A short bar is all body inside, so it can still be moved; its ends are grabbed from outside.
        const grab = grabAt(cx, s.x0, s.x1, BAR_REACH_OUT, s.x1 - s.x0 < 36 ? 0 : BAR_REACH_IN);
          if (grab === 'start') next = OV_START;
          else if (grab === 'end') next = OV_END;
          else if (grab === 'body') next = OV_MOVE;
        }
        pending.set(next);
        mode.set(PENDING);
        dragX.set(e.x);
        cancelAnimation(holdTimer);
        holdTimer.set(0);
        const onClip = e.y >= CLIP_TOP && e.y <= CLIP_TOP + CLIP_H && cx >= 0 && cx <= totalPx.get();
        if (next === SCRUB && onClip && !coasting) {
          const fingerX = e.x;
          holdTimer.set(
            withDelay(
              HOLD_MS,
              withTiming(1, { duration: 1 }, (finished) => {
                if (finished && mode.get() === PENDING) {
                  mode.set(REORDER);
                  runOnJS(jsReorderStart)(cx, fingerX);
                }
              }),
            ),
          );
        }
      })
      .onStart(() => {
        cancelAnimation(holdTimer);
        if (mode.get() !== PENDING) return;
        const next = pending.get();
        mode.set(next);
        startOffset.set(offset.get());
        if (next === SCRUB) runOnJS(jsScrubStart)();
        else if (next === TRIM_IN || next === TRIM_OUT) runOnJS(jsTrimStart)(next === TRIM_IN);
        else runOnJS(jsOverlayStart)(next);
      })
      .onUpdate((e) => {
        const m = mode.get();
        if (m === SCRUB) offset.set(Math.max(lo.get(), Math.min(hi.get(), startOffset.get() - e.translationX)));
        else if (m === TRIM_IN || m === TRIM_OUT) runOnJS(jsTrimUpdate)(e.translationX);
        else if (m === OV_MOVE || m === OV_START || m === OV_END) runOnJS(jsOverlayUpdate)(e.translationX);
        else if (m === REORDER) dragX.set(e.x);
      })
      .onEnd((e, success) => {
        if (mode.get() !== SCRUB) return;
        mode.set(IDLE);
        if (success && Math.abs(e.velocityX) > 120 && hi.get() > lo.get()) {
          decaying.set(true);
          offset.set(
            withDecay({ velocity: -e.velocityX, clamp: [lo.get(), hi.get()], deceleration: 0.994 }, (finished) => {
              if (!finished) return;
              decaying.set(false);
              runOnJS(jsScrubEnd)(offset.get());
            }),
          );
        } else {
          runOnJS(jsScrubEnd)(offset.get());
        }
      })
      .onFinalize(() => {
        cancelAnimation(holdTimer);
        const m = mode.get();
        mode.set(IDLE);
        if (m === TRIM_IN || m === TRIM_OUT) runOnJS(jsTrimEnd)();
        else if (m === OV_MOVE || m === OV_START || m === OV_END) runOnJS(jsOverlayEnd)();
        else if (m === REORDER) runOnJS(jsReorderEnd)(target.get());
        else if (m === SCRUB) runOnJS(jsScrubEnd)(offset.get());
      });

    const tap = Gesture.Tap()
      .maxDuration(260)
      .maxDistance(10)
      .onEnd((e, success) => {
        if (!success || swallowTap.get()) return;
        runOnJS(jsTap)(e.x - centre.get() + offset.get() - origin.get(), e.y);
      });

    const pinch = Gesture.Pinch()
      .onStart(() => {
        cancelAnimation(offset);
        decaying.set(false);
        runOnJS(jsPinchStart)(offset.get());
      })
      .onUpdate((e) => {
        runOnJS(jsPinchUpdate)(e.scale);
      })
      .onFinalize(() => {
        runOnJS(jsPinchEnd)();
      });

    return Gesture.Race(pinch, pan, tap);
  }, [
    offset, lo, hi, origin, centre, totalPx, mode, pending, decaying, swallowTap, startOffset, holdTimer, sel, dragX, target,
    jsScrubStart, jsScrubEnd, jsTrimStart, jsTrimUpdate, jsTrimEnd, jsOverlayStart, jsOverlayUpdate, jsOverlayEnd,
    jsReorderStart, jsReorderEnd, jsPinchStart, jsPinchUpdate, jsPinchEnd, jsTap,
  ]);

  // While the strip coasts or is dragged, the store follows it.
  useAnimatedReaction(
    () => offset.get(),
    (px, before) => {
      if (before === null || px === before) return;
      if (mode.get() === SCRUB || decaying.get()) runOnJS(jsScrubPx)(px);
    },
  );

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: centre.get() - offset.get() }] }));
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: rowX.get() }] }));

  // Every lane gets a real size: a parent with no width may not draw children placed outside it.
  const contentW = Math.max(model.totalPx, 120) + ADD_W + 64;
  const selectedClip = selection?.kind === 'block' ? (model.clips.find((c) => c.blockId === selection.blockId) ?? null) : null;
  const selectedOverlayId = selection?.kind === 'overlay' ? selection.overlayId : null;
  const missingSet = useMemo(() => new Set(missing ?? []), [missing]);
  const labels = useMemo(() => new Map(doc.overlays.map((o) => [o.id, o.kind === 'text' ? o.text.trim().replace(/\s+/g, ' ') || 'Text' : 'Image'])), [doc.overlays]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.root}
        onLayout={(e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))}
        accessibilityLabel="Timeline"
      >
        {width > 0 ? (
          <Animated.View style={[styles.slide, { width: contentW }, slide, reorder ? styles.dim : null]}>
            <View style={{ width: contentW, height: TIMELINE_H, transform: [{ translateX: originPx }] }}>
              <Ruler totalMs={model.totalMs} msPerPx={msPerPx} />
              {model.bars.map((bar) => (
                <Bar key={bar.overlayId} bar={bar} label={labels.get(bar.overlayId) ?? ''} selected={bar.overlayId === selectedOverlayId} />
              ))}
              <View style={[styles.clips, { width: contentW }, reorder ? styles.hidden : null]} pointerEvents="none">
                {model.clips.map((c) => {
                  const block = doc.blocks[c.index];
                  const gone = !!block && block.cells.some((cell) => missingSet.has(cell.assetId));
                  return <Clip key={c.blockId} doc={doc} box={c} msPerPx={msPerPx} missing={gone} />;
                })}
                {onAddClip ? (
                  <View style={[styles.add, { left: model.addX }]} accessibilityRole="button" accessibilityLabel={addLabel}>
                    <Icon name="add" size={22} color={editor.white} />
                  </View>
                ) : null}
              </View>
              {selectedClip && !reorder ? <ClipFrame box={selectedClip} cellIndex={selection?.kind === 'block' ? selection.cellIndex : 0} /> : null}
              {sound ? <AudioLane title={sound.title} totalPx={model.totalPx} offset={offset} origin={origin} centre={centre} /> : null}
            </View>
          </Animated.View>
        ) : null}
        {reorder ? (
          <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(100)} style={[styles.tray, { width: model.clips.length * TILE_PITCH }, rowStyle]} pointerEvents="none">
            {model.clips.map((c) => (
              <Tile key={c.blockId} doc={doc} blockId={c.blockId} index={c.index} held={reorder.held} target={target} dragX={dragX} rowX={rowX} />
            ))}
          </Animated.View>
        ) : null}
        {width > 0 && !reorder ? <View pointerEvents="none" style={[styles.playhead, { left: width / 2 - 1 }]} /> : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: { height: TIMELINE_H, width: '100%', overflow: 'hidden' },
  slide: { position: 'absolute', top: 0, left: 0, height: TIMELINE_H },
  dim: { opacity: 0.35 },
  hidden: { opacity: 0 },
  ruler: { position: 'absolute', top: 0, left: 0, height: RULER_H },
  rulerLabel: { position: 'absolute', top: 2, width: 44, textAlign: 'center', fontSize: 10, lineHeight: 12, fontWeight: '500', color: editor.w45, fontVariant: ['tabular-nums'] },
  rulerDot: { position: 'absolute', top: 7, width: 2, height: 2, borderRadius: 1, backgroundColor: editor.w28 },
  clips: { position: 'absolute', top: CLIP_TOP, left: 0, height: CLIP_H },
  clip: { position: 'absolute', top: 0, height: CLIP_H, borderRadius: CLIP_RADIUS, overflow: 'hidden', backgroundColor: editor.clip },
  cell: { position: 'absolute', left: 0, right: 0, overflow: 'hidden', backgroundColor: editor.clip },
  clipMissing: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: editor.k60 },
  add: { position: 'absolute', top: 0, width: ADD_W, height: CLIP_H, borderRadius: CLIP_RADIUS, backgroundColor: editor.w16, alignItems: 'center', justifyContent: 'center' },
  frame: { position: 'absolute', flexDirection: 'row' },
  frameMid: { flex: 1, borderTopWidth: 2.5, borderBottomWidth: 2.5, borderColor: editor.white },
  handle: { width: HANDLE_W, backgroundColor: editor.white, alignItems: 'center', justifyContent: 'center' },
  handleL: { borderTopLeftRadius: CLIP_RADIUS, borderBottomLeftRadius: CLIP_RADIUS },
  handleR: { borderTopRightRadius: CLIP_RADIUS, borderBottomRightRadius: CLIP_RADIUS },
  grip: { width: 3, height: 14, borderRadius: 1.5, backgroundColor: editor.k60 },
  badge: { position: 'absolute', top: 4, left: 5, paddingHorizontal: 5, height: 16, borderRadius: 5, backgroundColor: editor.k60, justifyContent: 'center' },
  badgeText: { fontSize: 10, lineHeight: 12, fontWeight: '600', color: editor.white, fontVariant: ['tabular-nums'] },
  bar: { position: 'absolute', overflow: 'hidden', justifyContent: 'center' },
  barOn: { borderWidth: 1.5, borderColor: editor.white },
  barBody: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7 },
  barText: { flexShrink: 1, fontSize: 11, lineHeight: 14, fontWeight: '600', color: editor.white },
  barHandle: { position: 'absolute', top: 0, bottom: 0, width: BAR_HANDLE_W, backgroundColor: editor.white },
  barHandleL: { left: 0 },
  barHandleR: { right: 0 },
  audio: { position: 'absolute', top: AUDIO_TOP, left: 0, height: AUDIO_H, borderRadius: 7, overflow: 'hidden', justifyContent: 'center' },
  audioLabel: { flexDirection: 'row', alignItems: 'center', gap: 4, width: 110, paddingLeft: 2 },
  audioText: { flexShrink: 1, fontSize: 11, lineHeight: 14, fontWeight: '600' },
  playhead: { position: 'absolute', top: RULER_H - 4, bottom: 0, width: 2, borderRadius: 1, backgroundColor: color.white },
  tray: { position: 'absolute', top: CLIP_TOP + (CLIP_H - TILE_W) / 2, left: 0, height: TILE_W },
  tile: { position: 'absolute', top: 0, left: 0, width: TILE_W, height: TILE_W, borderRadius: 10, overflow: 'hidden', backgroundColor: editor.clip },
  tileHeld: { borderWidth: 2, borderColor: editor.white },
  tileBadge: { position: 'absolute', left: 4, bottom: 4, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, backgroundColor: editor.k60, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontSize: 10, lineHeight: 12, fontWeight: '700', color: editor.white, fontVariant: ['tabular-nums'] },
});
