// Crop a picture pop-up: the whole file on a dark screen with a frame on it.
// A corner drags that corner, anywhere else inside moves the frame. The frame
// lives in shared values on the UI thread, so it follows the finger exactly;
// the crop is written to the document once, on Done.
// Shared values are written in gesture worklets and handlers built during render, which the React Compiler rules
// read as ref writes; that is the documented Reanimated pattern (see useStageGesture).
/* eslint-disable react-hooks/immutability */
import { useEffect, useMemo, useState, type JSX } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ImageOverlay, MediaAsset, OverlayCrop } from '../../../../lib/edit-document';
import { color, editor } from '../../../../theme/v2';
import { Press } from '../../../v2/Press';
import { tick } from '../haptics';
import { CLIP_ASPECT, OverlayClip } from './ImageOverlayItem';
import { useOverlayImage } from './useOverlayImage';

/** How near a corner a touch has to land to take it. */
const CORNER_REACH = 36;
/** The frame is never smaller than this fraction of the picture, either way. */
const MIN_SIDE = 0.12;
const PAD = 24;

export type OverlayCropperProps = {
  /** Only its crop is read: where the frame starts. */
  overlay: Pick<ImageOverlay, 'crop'>;
  asset: MediaAsset | null;
  /** A picture that is not a studio asset (a brief's overlay): its link and width over height, used as they are. */
  source?: { uri: string; aspect: number };
  /** The new crop, or null for the whole picture. */
  onDone: (crop: OverlayCrop | null) => void;
  onClose: () => void;
};

export function OverlayCropper({ overlay, asset, source, onDone, onClose }: OverlayCropperProps): JSX.Element {
  const insets = useSafeAreaInsets();
  const found = useOverlayImage(source ? null : asset);
  const uri = source ? source.uri : found.uri;
  const clip = !source && asset?.kind === 'video';
  const aspect = source ? source.aspect : clip && !(asset?.width && asset?.height) ? CLIP_ASPECT : found.aspect;
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  // The whole picture, as big as the screen allows.
  const pic = useMemo(() => {
    if (!area) return null;
    const maxW = Math.max(1, area.w - 2 * PAD);
    const maxH = Math.max(1, area.h - 2 * PAD);
    const w = Math.min(maxW, maxH * aspect);
    return { w, h: w / aspect };
  }, [area, aspect]);
  const picW = pic?.w ?? 0;
  const picH = pic?.h ?? 0;

  // The frame's edges in px of the picture.
  const l = useSharedValue(0);
  const t = useSharedValue(0);
  const r = useSharedValue(0);
  const b = useSharedValue(0);
  // What the drag holds: bit 1 left, 2 top, 4 right, 8 bottom; 15 is the whole frame.
  const hold = useSharedValue(0);
  const l0 = useSharedValue(0);
  const t0 = useSharedValue(0);
  const r0 = useSharedValue(0);
  const b0 = useSharedValue(0);

  const start = overlay.crop ?? null;
  useEffect(() => {
    if (picW <= 0 || picH <= 0) return;
    l.value = (start?.x ?? 0) * picW;
    t.value = (start?.y ?? 0) * picH;
    r.value = ((start?.x ?? 0) + (start?.width ?? 1)) * picW;
    b.value = ((start?.y ?? 0) + (start?.height ?? 1)) * picH;
    // Laid out once per picture size; the crop it starts from does not change while this is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picW, picH]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .onBegin((e) => {
          const near = (x: number, y: number) => Math.abs(e.x - x) < CORNER_REACH && Math.abs(e.y - y) < CORNER_REACH;
          if (near(l.value, t.value)) hold.value = 1 | 2;
          else if (near(r.value, t.value)) hold.value = 4 | 2;
          else if (near(l.value, b.value)) hold.value = 1 | 8;
          else if (near(r.value, b.value)) hold.value = 4 | 8;
          else if (e.x > l.value && e.x < r.value && e.y > t.value && e.y < b.value) hold.value = 15;
          else hold.value = 0;
          l0.value = l.value;
          t0.value = t.value;
          r0.value = r.value;
          b0.value = b.value;
          if (hold.value !== 0) runOnJS(tick)();
        })
        .onUpdate((e) => {
          const h = hold.value;
          if (h === 0) return;
          const minW = picW * MIN_SIDE;
          const minH = picH * MIN_SIDE;
          if (h === 15) {
            const dx = Math.max(-l0.value, Math.min(picW - r0.value, e.translationX));
            const dy = Math.max(-t0.value, Math.min(picH - b0.value, e.translationY));
            l.value = l0.value + dx;
            r.value = r0.value + dx;
            t.value = t0.value + dy;
            b.value = b0.value + dy;
            return;
          }
          if (h & 1) l.value = Math.max(0, Math.min(r0.value - minW, l0.value + e.translationX));
          if (h & 4) r.value = Math.min(picW, Math.max(l0.value + minW, r0.value + e.translationX));
          if (h & 2) t.value = Math.max(0, Math.min(b0.value - minH, t0.value + e.translationY));
          if (h & 8) b.value = Math.min(picH, Math.max(t0.value + minH, b0.value + e.translationY));
        })
        .onFinalize(() => {
          hold.value = 0;
        }),
    [picW, picH, l, t, r, b, hold, l0, t0, r0, b0],
  );

  const frame = useAnimatedStyle(() => ({ left: l.value, top: t.value, width: Math.max(0, r.value - l.value), height: Math.max(0, b.value - t.value) }));
  const shadeTop = useAnimatedStyle(() => ({ height: t.value }));
  const shadeBottom = useAnimatedStyle(() => ({ top: b.value }));
  const shadeLeft = useAnimatedStyle(() => ({ top: t.value, height: Math.max(0, b.value - t.value), width: l.value }));
  const shadeRight = useAnimatedStyle(() => ({ top: t.value, height: Math.max(0, b.value - t.value), left: r.value }));

  const reset = () => {
    tick();
    l.value = 0;
    t.value = 0;
    r.value = picW;
    b.value = picH;
  };
  const done = () => {
    if (picW <= 0 || picH <= 0) return onClose();
    const crop = { x: l.value / picW, y: t.value / picH, width: (r.value - l.value) / picW, height: (b.value - t.value) / picH };
    onDone(crop.width > 0.995 && crop.height > 0.995 ? null : crop);
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={styles.bar}>
        <Press accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} style={styles.side}>
          <Text style={styles.quiet}>Cancel</Text>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="Reset crop" onPress={reset} style={styles.side}>
          <Text style={styles.quiet}>Reset</Text>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="Done" onPress={done} style={styles.done}>
          <Text style={styles.doneText}>Done</Text>
        </Press>
      </View>
      <View style={styles.area} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {pic ? (
          <GestureDetector gesture={pan}>
            <View collapsable={false} style={{ width: pic.w, height: pic.h }}>
              {/* The picture never takes a touch (a playing recording's native view would swallow the drag): every finger goes to the frame. */}
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {uri && clip ? <OverlayClip uri={uri} /> : uri ? <Image source={{ uri }} resizeMode="cover" style={styles.fill} /> : <View style={[styles.fill, styles.placeholder]} />}
              </View>
              <Animated.View pointerEvents="none" style={[styles.shade, styles.shadeAcross, { top: 0 }, shadeTop]} />
              <Animated.View pointerEvents="none" style={[styles.shade, styles.shadeAcross, { bottom: 0 }, shadeBottom]} />
              <Animated.View pointerEvents="none" style={[styles.shade, { left: 0 }, shadeLeft]} />
              <Animated.View pointerEvents="none" style={[styles.shade, { right: 0 }, shadeRight]} />
              <Animated.View pointerEvents="none" style={[styles.frame, frame]}>
                <View style={[styles.corner, styles.tl]} />
                <View style={[styles.corner, styles.tr]} />
                <View style={[styles.corner, styles.bl]} />
                <View style={[styles.corner, styles.br]} />
              </Animated.View>
            </View>
          </GestureDetector>
        ) : null}
      </View>
    </View>
  );
}

const CORNER = 22;
const EDGE = 4;

const styles = StyleSheet.create({
  root: { backgroundColor: editor.black, zIndex: 50 },
  bar: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  side: { height: 44, minWidth: 64, justifyContent: 'center' },
  quiet: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: editor.white },
  done: { height: 34, minWidth: 64, paddingHorizontal: 16, borderRadius: 999, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  doneText: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: editor.white },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  fill: { width: '100%', height: '100%' },
  placeholder: { backgroundColor: editor.w16 },
  shade: { position: 'absolute', backgroundColor: editor.k55 },
  shadeAcross: { left: 0, right: 0 },
  frame: { position: 'absolute', borderWidth: 1.5, borderColor: editor.white },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: editor.white },
  tl: { left: -EDGE, top: -EDGE, borderLeftWidth: EDGE, borderTopWidth: EDGE },
  tr: { right: -EDGE, top: -EDGE, borderRightWidth: EDGE, borderTopWidth: EDGE },
  bl: { left: -EDGE, bottom: -EDGE, borderLeftWidth: EDGE, borderBottomWidth: EDGE },
  br: { right: -EDGE, bottom: -EDGE, borderRightWidth: EDGE, borderBottomWidth: EDGE },
});
