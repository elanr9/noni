import { useEffect, type ReactNode } from 'react';
import { Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { briefs, color, motion } from '../../../../theme/v2';
import { Press } from '../../../v2';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const CONFETTI = briefs.confetti;
const BURST = Easing.bezier(0.2, 0.8, 0.3, 1);

export interface CelebrationProps {
  twin?: boolean;
  title?: string;
  /** The line under the title; an empty string leaves it out. */
  sub?: string;
  /** A white button at the bottom: the screen then stays until it is pressed. */
  action?: { label: string; onPress: () => void };
  /** The end of something bigger: more pieces, thrown wider, in two waves. */
  big?: boolean;
  /** Stands in the white disc in place of the check (a company's logo). */
  mark?: ReactNode;
}

/** Blue flood, white disc pops in, the check draws, the pieces burst, then the copy rises. */
export function Celebration({ twin = false, title, sub, action, big = false, mark }: CelebrationProps) {
  const insets = useSafeAreaInsets();
  const line = sub ?? (twin ? 'Saved as Guided and Outline' : 'Saved to Briefs');
  const t3 = useSharedValue(0);
  useEffect(() => {
    t3.set(withDelay(900, withTiming(1, { duration: 420, easing: Easing.out(Easing.ease) })));
  }, [t3]);
  const rise3 = useAnimatedStyle(() => ({ opacity: t3.get(), transform: [{ translateY: 14 * (1 - t3.get()) }] }));
  const pop = useSharedValue(0);
  const draw = useSharedValue(60);
  const t1 = useSharedValue(0);
  const t2 = useSharedValue(0);
  useEffect(() => {
    pop.set(withTiming(1, { duration: 600, easing: motion.spring }));
    draw.set(withDelay(320, withTiming(0, { duration: 420, easing: Easing.out(Easing.ease) })));
    t1.set(withDelay(520, withTiming(1, { duration: 420, easing: Easing.out(Easing.ease) })));
    t2.set(withDelay(680, withTiming(1, { duration: 420, easing: Easing.out(Easing.ease) })));
  }, [pop, draw, t1, t2]);
  const disc = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.get() * 2), transform: [{ scale: 0.3 + 0.7 * pop.get() }] }));
  const check = useAnimatedProps(() => ({ strokeDashoffset: draw.get() }));
  const rise1 = useAnimatedStyle(() => ({ opacity: t1.get(), transform: [{ translateY: 14 * (1 - t1.get()) }] }));
  const rise2 = useAnimatedStyle(() => ({ opacity: t2.get(), transform: [{ translateY: 14 * (1 - t2.get()) }] }));
  return (
    <Animated.View entering={FadeIn.duration(220)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {Array.from({ length: big ? 48 : 18 }, (_, i) => (
        <Piece key={i} i={i} big={big} />
      ))}
      <Animated.View style={[{ width: 112, height: 112, borderRadius: 999, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center', boxShadow: briefs.discShadow }, disc]}>
        {mark ?? (
          <Svg width={64} height={64} viewBox="0 0 64 64" fill="none">
            <AnimatedPath d="M16 33 L27 44 L48 21" stroke={color.blue} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={60} animatedProps={check} />
          </Svg>
        )}
      </Animated.View>
      <Animated.Text style={[{ marginTop: 28, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center', paddingHorizontal: 24, color: color.white }, rise1]}>{title ?? 'Your post has been created!'}</Animated.Text>
      {line ? (
        <Animated.View style={rise2}>
          <Text style={{ marginTop: 8, fontSize: 15, lineHeight: 20, fontWeight: '500', textAlign: 'center', paddingHorizontal: 32, color: color.white }}>{line}</Text>
        </Animated.View>
      ) : null}
      {action ? (
        <Animated.View style={[{ position: 'absolute', left: 20, right: 20, bottom: Math.max(insets.bottom, 20) + 8 }, rise3]}>
          <Press accessibilityRole="button" onPress={action.onPress} style={{ height: 52, borderRadius: 999, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: color.blueDeep }}>{action.label}</Text>
          </Press>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

function Piece({ i, big }: { i: number; big: boolean }) {
  const t = useSharedValue(0);
  const dx = (((i * 53) % 200) - 100) * (big ? 1.5 : 1);
  const dy = (-120 - ((i * 29) % 160)) * (big ? 1.5 : 1);
  const rot = (i * 97) % 720;
  useEffect(() => {
    // Big: the second half of the pieces goes up as the first is fading.
    const wave = big && i % 2 ? 650 : 0;
    t.set(withDelay(120 + wave + (i % 6) * 40, withTiming(1, { duration: big ? 1700 : 1300, easing: BURST })));
  }, [t, i, big]);
  const a = useAnimatedStyle(() => ({ opacity: 1 - t.get(), transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() }, { rotate: `${rot * t.get()}deg` }] }));
  const size = i % 3 ? 8 : 12;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${6 + ((i * 37) % 88)}%`, top: '48%', width: size, height: size, borderRadius: i % 2 ? 999 : 2, backgroundColor: CONFETTI[i % 5] }, a]} />;
}

