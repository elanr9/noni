// The selected stage item, as the stage itself can reach it: a pinch anywhere
// on the video sizes it, the way TikTok and Edits do, so two fingers never
// have to land on a small line of text.
import { create } from 'zustand';
import { Gesture } from 'react-native-gesture-handler';
import { runOnJS, type SharedValue } from 'react-native-reanimated';

import { clampValue, snapRatio } from './geometry';

export type StagePinchTarget = {
  id: string;
  scale: SharedValue<number>;
  startScale: SharedValue<number>;
  activeCount: SharedValue<number>;
  liveX: SharedValue<number>;
  liveY: SharedValue<number>;
  minRatio: number;
  maxRatio: number;
  begin: (dragging: boolean) => void;
  finish: (x: number, y: number, ratio: number, dropped: boolean, wasDrag: boolean) => void;
};

export const useStagePinch = create<{ target: StagePinchTarget | null; set(t: StagePinchTarget): void; clear(id: string): void }>((set) => ({
  target: null,
  set(target) {
    set({ target });
  },
  clear(id) {
    set((s) => (s.target?.id === id ? { target: null } : s));
  },
}));

/** A pinch on the whole stage that sizes `t`. With nothing selected it never starts. */
export function stagePinchGesture(t: StagePinchTarget | null) {
  const pinch = Gesture.Pinch().enabled(t !== null);
  if (!t) return pinch;
  const { scale, startScale, activeCount, liveX, liveY, minRatio, maxRatio, begin, finish } = t;
  return pinch
    .onStart(() => {
      activeCount.value += 1;
      startScale.value = scale.value;
      runOnJS(begin)(false);
    })
    .onUpdate((e) => {
      scale.value = clampValue(snapRatio(startScale.value * e.scale), minRatio, maxRatio);
    })
    .onEnd(() => {
      activeCount.value -= 1;
      runOnJS(finish)(liveX.value, liveY.value, scale.value, false, false);
    });
}
