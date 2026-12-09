// One text pop-up on the stage, drawn by the shared OverlayTextBox so it
// matches the slide boxes and the server render exactly. One finger moves it,
// two fingers size it (on it or anywhere on the video once it is selected),
// a second tap types on it. Selected, a grip on each side sets how wide it
// wraps, out to the width of the frame: the outline follows the finger on the
// UI thread and the lines re-break inside it as it goes.
import { memo, useCallback, useMemo, useState, type JSX } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { updateOverlay, type TextOverlay } from '../../../../lib/edit-document';
import {
  MAX_BOX_SIZE,
  MAX_BOX_WIDTH,
  MIN_BOX_SIZE,
  MIN_BOX_WIDTH,
  OVERLAY_TEXT_SPEC,
} from '../../../../lib/overlay-boxes';
import { measureOverlayLine } from '../../../../lib/overlay-text-metrics';
import { OverlayTextBox, overlayMinWrapWidth, overlayWrapWidth } from '../../../ui/OverlayTextBox';
import { tick } from '../haptics';
import { applyGesture, beginGesture, dropOverlay, endGesture, selectOverlay } from './overlay-actions';
import { useOverlayUi } from './overlay-ui-store';
import { useStageGesture } from './useStageGesture';
import { TEXT_SAFE_TOP } from '../../slides/frame';
import { color, editor } from '../../../../theme/v2';

const HIT_SLOP = 22;
/** The outline stands this far off the text. */
const OUT_X = 9;
const OUT_Y = 7;
/** A grip's touch area, centred on the outline's edge. */
const GRIP_HIT = 44;
/** Within this many px of the widest it can go, the width lands on it. */
const WIDTH_SNAP = 6;

export type TextOverlayItemProps = {
  overlay: TextOverlay;
  stageWidth: number;
  stageHeight: number;
  selected: boolean;
};

/** The width (px) at which every paragraph of the text sits on one line: past it, wider changes nothing. */
function oneLineWidth(text: string, bg: boolean, fontSize: number): number {
  const font = bg ? 'bubble' : 'condensed';
  const widest = text.split('\n').reduce((max, line) => Math.max(max, measureOverlayLine(line.trim(), font)), 0);
  return Math.ceil(widest * fontSize + (bg ? 2 * fontSize * OVERLAY_TEXT_SPEC.bubble.padX : 0)) + 1;
}

export const TextOverlayItem = memo(function TextOverlayItem(props: TextOverlayItemProps): JSX.Element {
  const { overlay, stageWidth, stageHeight, selected } = props;
  const fontSize = stageWidth * overlay.size;
  /** Where the text wraps, as a fraction of the frame. */
  const wrap = overlayWrapWidth(overlay.width, 1);

  // The wrap width under a grip, in px. `live` is what the text is drawn at while a grip is held.
  const [live, setLive] = useState<number | null>(null);
  const minW = Math.max(MIN_BOX_WIDTH * stageWidth, overlayMinWrapWidth(overlay.text, overlay.bg, fontSize));
  const maxW = Math.max(minW, Math.min(MAX_BOX_WIDTH * stageWidth, oneLineWidth(overlay.text, overlay.bg, fontSize)));
  const contentW = useSharedValue(0);
  /** Half the text's height as a fraction of the stage: keeps its top below the platform's top bar. */
  const halfH = useSharedValue(0);
  const startW = useSharedValue(0);
  const dragW = useSharedValue(0);
  const held = useSharedValue(false);
  /** The outline's width: the finger's while a grip is held, the text's otherwise. */
  const outlineW = useSharedValue(0);

  useAnimatedReaction(
    () => (held.value ? Math.round(dragW.value) : -1),
    (now, before) => {
      if (now >= 0 && now !== before) runOnJS(setLive)(now);
    },
  );
  const widthStart = useCallback(() => {
    beginGesture();
    tick();
  }, []);
  const widthEnd = useCallback(
    (px: number, from: number, ok: boolean) => {
      if (ok && Math.round(px) !== Math.round(from)) applyGesture((doc) => updateOverlay(doc, overlay.id, { width: px / stageWidth }));
      else endGesture();
      setLive(null);
    },
    [overlay.id, stageWidth],
  );
  const grips = useMemo(() => {
    const grip = (side: -1 | 1) =>
      Gesture.Pan()
        .minDistance(0)
        .onStart(() => {
          startW.value = Math.max(minW, Math.min(maxW, contentW.value));
          dragW.value = startW.value;
          held.value = true;
          runOnJS(widthStart)();
        })
        .onUpdate((e) => {
          let next = Math.max(minW, Math.min(maxW, startW.value + 2 * side * e.translationX));
          if (maxW - next < WIDTH_SNAP) next = maxW;
          if (next === dragW.value) return;
          // A tick as it reaches either end.
          if (next === maxW || next === minW) runOnJS(tick)();
          dragW.value = next;
          outlineW.value = next + 2 * OUT_X;
        })
        .onEnd((_e, success) => {
          held.value = false;
          // Back onto the text; a layout that follows (the lines settling) carries it the rest of the way.
          outlineW.value = withTiming(contentW.value + 2 * OUT_X, { duration: 140 });
          runOnJS(widthEnd)(dragW.value, startW.value, success);
        });
    return { left: grip(-1), right: grip(1) };
  }, [minW, maxW, contentW, startW, dragW, held, outlineW, widthStart, widthEnd]);
  const outlineStyle = useAnimatedStyle(() => ({ width: outlineW.value }));

  const { gesture, itemStyle } = useStageGesture({
    x: overlay.x,
    y: overlay.y,
    size: overlay.size,
    stageWidth,
    stageHeight,
    minRatio: MIN_BOX_SIZE / overlay.size,
    maxRatio: MAX_BOX_SIZE / overlay.size,
    onMove: (x, y) => applyGesture((doc) => updateOverlay(doc, overlay.id, { x, y })),
    // The text grows and shrinks whole: its lines break where they did, so letting go changes nothing on screen.
    onScale: (ratio, x, y) =>
      applyGesture((doc) => updateOverlay(doc, overlay.id, { size: overlay.size * ratio, width: Math.max(MIN_BOX_WIDTH, Math.min(MAX_BOX_WIDTH, wrap * ratio)), x, y })),
    selected,
    id: overlay.id,
    halfHeight: halfH,
    safeTop: TEXT_SAFE_TOP,
    onTap: () => {
      if (selected) useOverlayUi.getState().openEditor(overlay.id);
      else selectOverlay(overlay.id);
    },
    onDrop: () => dropOverlay(overlay.id),
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="box-none">
      <GestureDetector gesture={gesture}>
        <Animated.View
          hitSlop={selected ? { top: HIT_SLOP, bottom: HIT_SLOP, left: OUT_X + GRIP_HIT / 2, right: OUT_X + GRIP_HIT / 2 } : HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={`Text ${overlay.text}`}
          accessibilityState={{ selected }}
          style={itemStyle}
        >
          <View
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              contentW.value = w;
              if (stageHeight > 0) halfH.value = e.nativeEvent.layout.height / stageHeight / 2;
              // Let go, the outline eases back onto the text; the first time it is simply there.
              if (!held.value) outlineW.value = outlineW.value === 0 ? w + 2 * OUT_X : withTiming(w + 2 * OUT_X, { duration: 140 });
            }}
          >
            <OverlayTextBox
              text={overlay.text.length === 0 ? ' ' : overlay.text}
              color={overlay.color}
              bg={overlay.bg}
              fontSize={fontSize}
              maxWidth={live ?? wrap * stageWidth}
            />
          </View>
          {selected ? (
            <View style={styles.outlineWrap} pointerEvents="box-none">
              <Animated.View style={[styles.outline, outlineStyle]} pointerEvents="box-none">
                <GestureDetector gesture={grips.left}>
                  <View accessibilityRole="adjustable" accessibilityLabel="Text width, left grip" style={[styles.grip, styles.gripLeft]}>
                    <View style={styles.gripPill} />
                  </View>
                </GestureDetector>
                <GestureDetector gesture={grips.right}>
                  <View accessibilityRole="adjustable" accessibilityLabel="Text width, right grip" style={[styles.grip, styles.gripRight]}>
                    <View style={styles.gripPill} />
                  </View>
                </GestureDetector>
              </Animated.View>
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  layer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  // As wide as the text; the outline is centred on it and may stand wider.
  outlineWrap: {
    position: 'absolute',
    top: -OUT_Y,
    bottom: -OUT_Y,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  outline: {
    height: '100%',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: color.white,
  },
  grip: {
    position: 'absolute',
    top: -8,
    bottom: -8,
    width: GRIP_HIT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gripLeft: { left: -GRIP_HIT / 2 - 0.75 },
  gripRight: { right: -GRIP_HIT / 2 - 0.75 },
  gripPill: {
    width: 6,
    height: 26,
    borderRadius: 3,
    backgroundColor: color.white,
    boxShadow: `0 1px 3px ${editor.k45}`,
  },
});
