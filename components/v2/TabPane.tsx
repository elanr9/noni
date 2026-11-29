import { useEffect, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { motion } from '../../theme/v2';
import { useInTabSwitch } from './SwipeTabs';

export interface TabPaneProps {
  /** Key of the content shown. A change remounts the pane and replays the entrance. */
  k: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 260 by default; 220 for small content. */
  duration?: number;
}

/** Fades and lifts new content in: opacity 0 to 1, translateY 6 to 0 on the tab-in curve. Flex column. */
export function TabPane({ k, children, style, duration = motion.tabIn }: TabPaneProps) {
  return (
    <TabPaneInner key={k} style={style} duration={duration}>
      {children}
    </TabPaneInner>
  );
}

function TabPaneInner({ children, style, duration }: { children: ReactNode; style?: StyleProp<ViewStyle>; duration: number }) {
  // Inside SwipeTabs a tab switch already carries the pane in; a second entrance on top would fight it.
  const carried = useInTabSwitch();
  const t = useSharedValue(carried ? 1 : 0);
  useEffect(() => {
    t.set(withTiming(1, { duration, easing: motion.tabEase }));
  }, [t, duration]);
  const animated = useAnimatedStyle(() => ({ opacity: t.get(), transform: [{ translateY: 6 * (1 - t.get()) }] }));
  // On the phone `flex: 1` pins the basis to 0 and a later `flexBasis: 'auto'` does not undo it, so a pane
  // that asks to hug its content (flexGrow 0) would collapse to nothing. Those panes get no flex at all.
  const flat = StyleSheet.flatten(style) ?? {};
  const hug = flat.flexGrow === 0 || flat.flex === 0;
  return <Animated.View style={[hug ? null : { flex: 1, minHeight: 0 }, style, hug ? { flexGrow: 0, flexShrink: 0, flexBasis: undefined } : null, animated]}>{children}</Animated.View>;
}
