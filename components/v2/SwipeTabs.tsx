import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { motion } from '../../theme/v2';
import { tap } from './haptics';

/** True while SwipeTabs is bringing a new tab's content in. A TabPane that mounts then leaves the entrance to SwipeTabs. */
const Carrying = createContext(false);

/** True for a pane mounting as part of a tab switch that SwipeTabs is already animating. */
export function useInTabSwitch(): boolean {
  return useContext(Carrying);
}

/** The old tab leaves in this long, then the new one comes in from the side it sits on. */
const OUT_MS = 110;
const IN_MS = 280;
const SLIDE = 22;

/** When a touch last landed on something that owns sideways drags (a chart, a strip of cards). */
const Blocked = createContext<SharedValue<number> | null>(null);

/** How far, or how fast, a drag goes before it counts as a swipe. */
const FAR = 56;
const FAST = 600;
/** The left edge belongs to the back swipe. */
const EDGE = 28;
const now = () => Date.now();

export interface SwipeTabsProps<K extends string> {
  /** Tab keys in the order they sit in the bar. */
  keys: readonly K[];
  value: K;
  onChange: (key: K) => void;
  /** False while there is nothing to swipe between. */
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * The content under a tab bar: a swipe left opens the next tab, a swipe right the one before.
 * Charts and sideways strips inside keep their own drags (useSwipeBlock).
 *
 * Every switch, by swipe, tab or a link inside, moves the same way: the tab being left slides a
 * little toward the side it sits on and fades, then the new one eases in from its own side. The new
 * tab only mounts once the old one is gone, so a heavy pane never stalls a moving one.
 */
export function SwipeTabs<K extends string>({ keys, value, onChange, enabled = true, style, children }: SwipeTabsProps<K>) {
  const blocked = useSharedValue(0);
  const began = useSharedValue(0);
  const edge = useSharedValue(false);

  // The tab on screen trails `value` by the time the old one takes to leave.
  const [shown, setShown] = useState(value);
  const kept = useRef(children);
  useLayoutEffect(() => {
    if (shown === value) kept.current = children;
  });
  const [carrying, setCarrying] = useState(false);
  const t = useSharedValue(1);
  const side = useSharedValue(0);
  const dir = useRef(0);
  // Callers build `keys` inline; a new array each render must not restart the leave.
  const order = useRef(keys);
  useLayoutEffect(() => {
    order.current = keys;
  });
  useEffect(() => {
    if (value === shown) return;
    dir.current = order.current.indexOf(value) > order.current.indexOf(shown) ? 1 : -1;
    side.set(-dir.current);
    t.set(withTiming(0, { duration: OUT_MS, easing: Easing.in(Easing.quad) }));
    const id = setTimeout(() => {
      setCarrying(true);
      setShown(value);
    }, OUT_MS);
    return () => clearTimeout(id);
  }, [value, shown, side, t]);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    side.set(dir.current);
    t.set(0);
    t.set(withTiming(1, { duration: IN_MS, easing: motion.tabEase }));
    const id = setTimeout(() => setCarrying(false), IN_MS);
    return () => clearTimeout(id);
  }, [shown, side, t]);
  const moving = useAnimatedStyle(() => ({ opacity: t.get(), transform: [{ translateX: side.get() * SLIDE * (1 - t.get()) }] }));
  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(enabled && keys.length > 1)
    .activeOffsetX([-20, 20])
    .failOffsetY([-14, 14])
    .onBegin((e) => {
      began.set(now());
      edge.set(e.absoluteX < EDGE);
    })
    .onEnd((e) => {
      if (edge.get() || blocked.get() > began.get() - 250) return;
      if (Math.abs(e.translationX) < FAR && Math.abs(e.velocityX) < FAST) return;
      if (Math.abs(e.translationX) < Math.abs(e.translationY)) return;
      const to = keys[keys.indexOf(value) + (e.translationX < 0 ? 1 : -1)];
      if (to === undefined) return;
      tap();
      onChange(to);
    });
  return (
    <Blocked.Provider value={blocked}>
      <Carrying.Provider value={carrying}>
        <GestureDetector gesture={pan}>
          <Animated.View collapsable={false} style={[style, moving]}>
            {/* The tab being left is drawn from its last render until it has faded: the one place a ref is read while rendering. */}
            {/* eslint-disable-next-line react-hooks/refs */}
            {shown === value ? children : kept.current}
          </Animated.View>
        </GestureDetector>
      </Carrying.Provider>
    </Blocked.Provider>
  );
}

/** Props for a view whose sideways drags are its own: a touch that starts on it never switches tabs. */
export function useSwipeBlock() {
  const blocked = useContext(Blocked);
  return useMemo(
    () => ({
      onStartShouldSetResponderCapture: () => {
        blocked?.set(now());
        return false;
      },
    }),
    [blocked],
  );
}

/** A view that keeps sideways drags to itself inside SwipeTabs. */
export function SwipeBlock({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const block = useSwipeBlock();
  return (
    <View style={style} {...block}>
      {children}
    </View>
  );
}
