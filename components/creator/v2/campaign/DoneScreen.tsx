// A step just finished ("Call booked!", "Accounts connected!"): a white screen,
// a green check and the title rise in, confetti goes off, one Done button.
// Nothing pops or bounces.
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { briefs, color, radius, space } from '../../../../theme/v2';
import { Button, Icon, tap } from '../../../v2';

const OUT = Easing.out(Easing.cubic);
// Blue in place of white, which a white screen would hide.
const CONFETTI = briefs.confetti.map((c) => (c === '#FFFFFF' ? color.blue : c));

function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  const dx = (((i * 53) % 200) - 100) * 1.7;
  const dy = (-140 - ((i * 29) % 180)) * 1.5;
  const rot = (i * 97) % 720;
  useEffect(() => {
    t.set(withDelay(260 + (i % 2 ? 480 : 0) + (i % 6) * 40, withTiming(1, { duration: 1800, easing: Easing.bezier(0.2, 0.8, 0.3, 1) })));
  }, [t, i]);
  const a = useAnimatedStyle(() => ({ opacity: t.get() === 0 ? 0 : 1 - t.get(), transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() }, { rotate: `${rot * t.get()}deg` }] }));
  const size = i % 3 ? 8 : 12;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${6 + ((i * 37) % 88)}%`, top: '42%', width: size, height: size, borderRadius: i % 2 ? 999 : 2, backgroundColor: CONFETTI[i % 5] }, a]} />;
}

/** `children`: what was just done, under the title (the linked handles). */
export function DoneScreen({ title, children, label = 'Done', onDone }: { title: string; children?: ReactNode; label?: string; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const show = useSharedValue(0);
  useEffect(() => {
    tap();
    show.set(withDelay(80, withTiming(1, { duration: 420, easing: OUT })));
  }, [show]);
  const rise = useAnimatedStyle(() => ({ opacity: show.get(), transform: [{ translateY: 14 * (1 - show.get()) }] }));
  return (
    <View style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 20) + 8, overflow: 'hidden' }}>
      <Animated.View style={[styles.center, rise]}>
        <View style={styles.check}>
          <Icon name="check" size={52} weight={700} color={color.white} />
        </View>
        <Text style={styles.title}>{title}</Text>
        {children}
      </Animated.View>
      {Array.from({ length: 48 }, (_, i) => (
        <Piece key={i} i={i} />
      ))}
      <Animated.View style={[{ flexDirection: 'row', paddingHorizontal: 20 }, rise]}>
        <Button label={label} onPress={onDone} style={{ borderRadius: radius.pill }} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.screen, paddingBottom: 24 },
  check: { width: 112, height: 112, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 32, fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' },
});
