/* eslint-disable react-hooks/refs -- gesture closures read refs when they fire, never during render */
// A vertical slider for one value from 0 (bottom) to 1 (top). The thumb and
// fill move on the UI thread, so they stay under the finger however long the
// thing they resize takes to redraw; a touch on the thumb drags it from where
// it is, a touch elsewhere on the track brings it there.
import { useEffect, useLayoutEffect, useMemo, useRef, type JSX } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { editor } from '../../../../theme/v2';

const THUMB = 24;

export function VSlider({ value, onChange, label }: { value: number; onChange: (p: number) => void; label: string }): JSX.Element {
  const pos = useSharedValue(value);
  const h = useSharedValue(1);
  const held = useSharedValue(false);
  const from = useSharedValue(0);
  const cb = useRef(onChange);
  useLayoutEffect(() => {
    cb.current = onChange;
  });
  // Follows the value when it changes some other way; never fights a drag.
  useEffect(() => {
    if (!held.get()) pos.set(withTiming(value, { duration: 120 }));
  }, [value, held, pos]);
  const gesture = useMemo(() => {
    const change = (p: number) => cb.current(p);
    return Gesture.Pan()
      .minDistance(0)
      .onBegin((e) => {
        'worklet';
        held.set(true);
        const touched = 1 - Math.max(0, Math.min(1, e.y / h.get()));
        if (Math.abs(touched - pos.get()) * h.get() > 22) {
          pos.set(withTiming(touched, { duration: 90 }));
          from.set(touched);
          scheduleOnRN(change, touched);
        } else from.set(pos.get());
      })
      .onUpdate((e) => {
        'worklet';
        const p = Math.max(0, Math.min(1, from.get() - e.translationY / h.get()));
        if (p === pos.get()) return;
        pos.set(p);
        scheduleOnRN(change, p);
      })
      .onFinalize(() => {
        'worklet';
        held.set(false);
      });
  }, [pos, h, held, from]);
  const fill = useAnimatedStyle(() => ({ height: pos.get() * h.get() }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - pos.get()) * h.get() - THUMB / 2 }] }));
  return (
    <GestureDetector gesture={gesture}>
      <View accessibilityRole="adjustable" accessibilityLabel={label} onLayout={(e) => h.set(Math.max(1, e.nativeEvent.layout.height))} hitSlop={{ left: 8, right: 16 }} style={{ flex: 1, width: 40, alignItems: 'center' }}>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 4, borderRadius: 2, backgroundColor: editor.w35 }} />
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', bottom: 0, width: 4, borderRadius: 2, backgroundColor: editor.white }, fill]} />
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, width: THUMB, height: THUMB, borderRadius: 999, backgroundColor: editor.white, boxShadow: `0 2px 8px ${editor.k45}` }, thumb]} />
      </View>
    </GestureDetector>
  );
}
