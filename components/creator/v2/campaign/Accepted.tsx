// A company said yes. A white screen: the Noni rocket flies through and out the
// top, like opening the app, then the company's logo and the owner's words rise
// in with a little confetti, and one button.
import { useEffect } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { briefs, color, radius, shadow } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { BubbleMark } from '../../../ui/Wordmark';
import { Button } from '../../../v2';
import type { PathCompany } from './CampaignPath';

const MARK = 112;
// When the rocket has crossed the middle and the logo starts to rise.
const LAND = 620;
const FLIGHT = 1100;
const OUT = Easing.out(Easing.cubic);
// The celebration's colours, with blue in place of the white that a white screen would hide.
const CONFETTI = briefs.confetti.map((c) => (c === '#FFFFFF' ? color.blue : c));

function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  const dx = (((i * 53) % 200) - 100) * 1.7;
  const dy = (-140 - ((i * 29) % 180)) * 1.5;
  const rot = (i * 97) % 720;
  useEffect(() => {
    // One wave, as the logo arrives.
    t.set(withDelay(LAND + 120 + (i % 6) * 40, withTiming(1, { duration: 1800, easing: Easing.bezier(0.2, 0.8, 0.3, 1) })));
  }, [t, i]);
  const a = useAnimatedStyle(() => ({ opacity: t.get() === 0 ? 0 : 1 - t.get(), transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() }, { rotate: `${rot * t.get()}deg` }] }));
  const size = i % 3 ? 8 : 12;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${6 + ((i * 37) % 88)}%`, top: '42%', width: size, height: size, borderRadius: i % 2 ? 999 : 2, backgroundColor: CONFETTI[i % 5] }, a]} />;
}

/** `title` and `sub` say another win on the same screen (the warm up ending). */
export function Accepted({ company, title, sub, onStart }: { company: PathCompany; title?: string; sub?: string; onStart: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const fly = useSharedValue(0);
  const show = useSharedValue(0);
  useEffect(() => {
    fly.set(withDelay(120, withTiming(1, { duration: FLIGHT, easing: Easing.in(Easing.quad) })));
    show.set(withDelay(LAND, withTiming(1, { duration: 520, easing: OUT })));
  }, [fly, show]);
  // The app-open flight: in from under the bottom left, up through the middle and out the top right, fading as it leaves.
  const rocket = useAnimatedStyle(() => {
    const t = fly.get();
    return {
      opacity: t < 0.85 ? 1 : (1 - t) / 0.15,
      transform: [{ translateX: -width * 0.45 + width * 1.25 * t }, { translateY: height * 0.55 - height * 1.5 * t }, { rotate: `${-16 + 22 * t}deg` }],
    };
  });
  const rise = useAnimatedStyle(() => ({ opacity: show.get(), transform: [{ translateY: 14 * (1 - show.get()) }] }));

  return (
    <View style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 20) + 8, overflow: 'hidden' }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
        <Animated.View style={rise}>
          <CompanyMark companyId={company.id} name={company.name} logoPath={company.logoPath} size={MARK} radius={32} style={shadow.card} />
        </Animated.View>
        <Animated.View style={[{ alignItems: 'center' }, rise]}>
          <Text style={{ marginTop: 32, fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.7, textAlign: 'center', color: color.ink }}>{title ?? `Congrats, you've been accepted into ${company.name}!`}</Text>
          <Text style={{ marginTop: 12, fontSize: 18, lineHeight: 25, fontWeight: '500', textAlign: 'center', color: color.grey4 }}>{sub ?? 'Complete these steps to start posting!'}</Text>
        </Animated.View>
      </View>
      {Array.from({ length: 24 }, (_, i) => (
        <Piece key={i} i={i} />
      ))}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }, rocket]}>
        <BubbleMark size={116} />
      </Animated.View>
      <Animated.View style={[{ flexDirection: 'row', paddingHorizontal: 20 }, rise]}>
        <Button label="Continue" onPress={onStart} style={{ borderRadius: radius.pill }} />
      </Animated.View>
    </View>
  );
}
