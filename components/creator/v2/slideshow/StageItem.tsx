/* eslint-disable react-hooks/refs -- gesture closures read refs when they fire, never during render */
// Something on the slide that moves: a text or a picture. Drag it anywhere,
// pinch to resize, tap to act on it, drop it on the bin to delete. The drag
// runs on the UI thread and commits its position once, on release; gestures
// are built once and read the latest props through a ref, so a re-render
// never swaps a handler out mid-gesture.
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** An item whose centre is dragged below this percent of the frame drops in the bin. */
export const BIN_Y = 90;
/** How close to the centre line, in percent, an item snaps to it. */
const SNAP = 2;

export type StageItemProps = {
  /** Centre, percent of the frame. */
  x: number;
  y: number;
  size: { w: number; h: number };
  disabled?: boolean;
  /** False where the item cannot be thrown away: it never drops, wherever it is let go. */
  bin?: boolean;
  opacity?: number;
  onTap?: () => void;
  onMove: (p: { x: number; y: number }) => void;
  onDrag: (on: boolean) => void;
  onGuides: (g: { v: boolean; h: boolean }) => void;
  onOver: (on: boolean) => void;
  onDrop: () => void;
  onPinchStart: () => void;
  onPinch: (k: number) => void;
  /** Percent of the frame the item's top edge never goes above: text stays below the platform's top bar. */
  safeTop?: number;
  children: ReactNode;
};

export function StageItem(props: StageItemProps) {
  const { x, y, size, disabled, bin = true, opacity = 1, safeTop, children } = props;
  /** The item's measured height in points. */
  const itemH = useSharedValue(0);
  const cb = useRef(props);
  useLayoutEffect(() => {
    cb.current = props;
  });
  const px = useSharedValue((x / 100) * size.w);
  const py = useSharedValue((y / 100) * size.h);
  const origin = useSharedValue({ x: 0, y: 0 });
  const live = useSharedValue(false);
  const flags = useSharedValue({ guides: 0, over: false });
  const shrink = useSharedValue(1);
  useLayoutEffect(() => {
    if (live.get()) return;
    px.set((x / 100) * size.w);
    py.set((y / 100) * size.h);
  }, [x, y, size.w, size.h, live, px, py]);

  const pan = useMemo(() => {
    const W = size.w;
    const H = size.h;
    const begin = () => cb.current.onDrag(true);
    const guides = (v: boolean, h: boolean) => cb.current.onGuides({ v, h });
    const over = (on: boolean) => cb.current.onOver(on);
    const end = (nx: number, ny: number, drop: boolean) => {
      if (drop) cb.current.onDrop();
      else cb.current.onMove({ x: nx, y: ny });
    };
    const finish = () => {
      cb.current.onDrag(false);
      cb.current.onGuides({ v: false, h: false });
      cb.current.onOver(false);
    };
    return Gesture.Pan()
      .minDistance(4)
      .averageTouches(true)
      .onStart(() => {
        'worklet';
        live.set(true);
        origin.set({ x: px.get(), y: py.get() });
        flags.set({ guides: 0, over: false });
        scheduleOnRN(begin);
      })
      .onUpdate((e) => {
        'worklet';
        let nx = ((origin.get().x + e.translationX) / W) * 100;
        let ny = ((origin.get().y + e.translationY) / H) * 100;
        const gv = Math.abs(nx - 50) < SNAP;
        const gh = Math.abs(ny - 50) < SNAP;
        if (gv) nx = 50;
        if (gh) ny = 50;
        nx = Math.max(4, Math.min(96, nx));
        ny = Math.max(3, Math.min(99, ny));
        if (safeTop != null) ny = Math.max(ny, Math.min(50, safeTop + ((itemH.get() / 2) / H) * 100));
        px.set((nx / 100) * W);
        py.set((ny / 100) * H);
        const g = (gv ? 1 : 0) | (gh ? 2 : 0);
        const ov = bin && ny > BIN_Y;
        const f = flags.get();
        if (g !== f.guides || ov !== f.over) {
          flags.set({ guides: g, over: ov });
          if (g !== f.guides) scheduleOnRN(guides, gv, gh);
          if (ov !== f.over) {
            shrink.set(withTiming(ov ? 0.5 : 1, { duration: 140 }));
            scheduleOnRN(over, ov);
          }
        }
      })
      .onEnd(() => {
        'worklet';
        scheduleOnRN(end, (px.get() / W) * 100, (py.get() / H) * 100, flags.get().over);
      })
      .onFinalize(() => {
        'worklet';
        if (!live.get()) return;
        live.set(false);
        // A drop removes the item; leave it shrunk so it does not flash back first.
        if (!flags.get().over) shrink.set(1);
        scheduleOnRN(finish);
      });
  }, [size.w, size.h, bin, safeTop, px, py, origin, live, flags, shrink, itemH]);
  const tapped = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd((_e, ok) => {
          if (ok) cb.current.onTap?.();
        }),
    [],
  );
  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => cb.current.onPinchStart())
        .onUpdate((e) => cb.current.onPinch(e.scale)),
    [],
  );
  const gesture = useMemo(() => Gesture.Simultaneous(pinch, Gesture.Race(pan, tapped)), [pinch, pan, tapped]);
  const pos = useAnimatedStyle(() => ({ left: px.get(), top: py.get() }));
  const fx = useAnimatedStyle(() => ({ transform: [{ scale: shrink.get() }], opacity: 0.4 + 0.6 * ((shrink.get() - 0.5) / 0.5) }));
  return (
    <Animated.View pointerEvents={disabled ? 'none' : 'box-none'} style={[{ position: 'absolute', opacity, transform: [{ translateX: '-50%' as never }, { translateY: '-50%' as never }] }, pos]}>
      <Animated.View style={fx}>
        <GestureDetector gesture={gesture}>
          <View onLayout={(e) => itemH.set(e.nativeEvent.layout.height)}>{children}</View>
        </GestureDetector>
      </Animated.View>
    </Animated.View>
  );
}
