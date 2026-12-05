// The moment a creator is fully set up in a campaign (accounts approved, warm
// up done) and can post: the one big finish of the whole path. The same blue
// page as every other done screen, turned up: the rocket crosses the screen,
// confetti goes up as it passes the middle and again after, then the words
// and the one button rise.
import { useEffect } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { briefs, color } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';

const CONFETTI = briefs.confetti;
const BURST = Easing.bezier(0.2, 0.8, 0.3, 1);
const FLY = Easing.bezier(0.4, 0, 0.2, 1);
const OUT = Easing.out(Easing.ease);
/** When the rocket is over the middle of the screen. */
const PASS = 760;
const PIECES = 84;

/** One piece of confetti: thrown up and out from the middle band, turning, fading as it goes. Three waves. */
function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  const dx = ((i * 53) % 260) - 130;
  const dy = -160 - ((i * 29) % 260);
  const rot = (i * 97) % 720;
  useEffect(() => {
    t.set(withDelay(PASS + (i % 3) * 620 + (i % 7) * 35, withTiming(1, { duration: 1900, easing: BURST })));
  }, [t, i]);
  const a = useAnimatedStyle(() => {
    const v = t.get();
    // Up and out, then gravity takes the last third.
    return { opacity: v === 0 ? 0 : 1 - v * v, transform: [{ translateX: dx * v }, { translateY: dy * v + 220 * v * v * v }, { rotate: `${rot * v}deg` }] };
  });
  const size = i % 3 ? 9 : 13;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${4 + ((i * 37) % 92)}%`, top: `${44 + ((i * 11) % 12)}%`, width: size, height: i % 4 === 0 ? size * 0.5 : size, borderRadius: i % 2 ? 999 : 2, backgroundColor: CONFETTI[i % CONFETTI.length] }, a]} />;
}

export function ReadyScreen({ onStart }: { onStart: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const fly = useSharedValue(0);
  const disc = useSharedValue(0);
  const words = useSharedValue(0);
  const line = useSharedValue(0);
  const button = useSharedValue(0);

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    fly.set(withDelay(180, withTiming(1, { duration: 1250, easing: FLY })));
    disc.set(withDelay(PASS + 120, withTiming(1, { duration: 380, easing: OUT })));
    words.set(withDelay(PASS + 260, withTiming(1, { duration: 460, easing: OUT })));
    line.set(withDelay(PASS + 420, withTiming(1, { duration: 460, easing: OUT })));
    button.set(withDelay(PASS + 900, withTiming(1, { duration: 460, easing: OUT })));
  }, [fly, disc, words, line, button]);

  // Bottom left to top right, off screen at both ends, growing a little as it comes past.
  const rocket = useAnimatedStyle(() => {
    const f = fly.get();
    return {
      opacity: f === 0 || f === 1 ? 0 : 1,
      transform: [{ translateX: (-width / 2 - 80) + (width + 160) * f }, { translateY: (height / 2 + 80) - (height + 160) * f }, { scale: 0.8 + 0.5 * Math.sin(Math.PI * f) }],
    };
  });
  const rise = (v: typeof words) => () => {
    'worklet';
    return { opacity: v.get(), transform: [{ translateY: 14 * (1 - v.get()) }] };
  };
  const discStyle = useAnimatedStyle(() => ({ opacity: disc.get() }));
  const wordsStyle = useAnimatedStyle(rise(words));
  const lineStyle = useAnimatedStyle(rise(line));
  const buttonStyle = useAnimatedStyle(rise(button));

  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.root} accessibilityViewIsModal>
      {Array.from({ length: PIECES }, (_, i) => (
        <Piece key={i} i={i} />
      ))}
      <Animated.View pointerEvents="none" style={[styles.rocket, rocket]}>
        <Icon name="rocket_launch" size={104} color={color.white} />
      </Animated.View>
      <View style={styles.copy}>
        {/* Where the rocket lands: the same white disc the other done pages carry their check in. */}
        <Animated.View style={[styles.disc, discStyle]}>
          <Icon name="rocket_launch" size={56} color={color.blue} />
        </Animated.View>
        <Animated.Text accessibilityRole="header" style={[styles.title, wordsStyle]}>
          Congratulations!
        </Animated.Text>
        <Animated.View style={lineStyle}>
          <Text style={styles.line}>You’re ready to start posting and earning!</Text>
        </Animated.View>
      </View>
      <Animated.View style={[{ position: 'absolute', left: 20, right: 20, bottom: Math.max(insets.bottom, 20) + 8 }, buttonStyle]}>
        <Press accessibilityRole="button" onPress={onStart} style={styles.cta}>
          <Text style={styles.ctaText}>Let’s get started</Text>
        </Press>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 50, backgroundColor: color.blue, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  rocket: { position: 'absolute', width: 112, height: 112, alignItems: 'center', justifyContent: 'center' },
  copy: { paddingHorizontal: 32, alignItems: 'center' },
  disc: { width: 112, height: 112, marginBottom: 28, borderRadius: 999, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 30px rgba(8,60,100,0.25)' },
  title: { fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -0.8, color: color.white, textAlign: 'center' },
  line: { marginTop: 12, fontSize: 19, lineHeight: 25, fontWeight: '600', color: color.white, textAlign: 'center' },
  cta: { height: 56, borderRadius: 999, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 18, fontWeight: '700', color: color.blueDeep },
});
