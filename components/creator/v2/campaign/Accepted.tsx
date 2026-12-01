// A company said yes. A white screen: the Noni rocket flies up from the bottom
// and comes to rest beside the company's logo, confetti goes off as it lands,
// then the owner's words and one button.
import { useEffect } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { briefs, color, radius, shadow } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { BubbleMark } from '../../../ui/Wordmark';
import { Button } from '../../../v2';
import type { PathCompany } from './CampaignPath';

const MARK = 96;
const LAND = 760;
const OUT = Easing.out(Easing.cubic);
// The celebration's colours, with blue in place of the white that a white screen would hide.
const CONFETTI = briefs.confetti.map((c) => (c === '#FFFFFF' ? color.blue : c));

function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  const dx = (((i * 53) % 200) - 100) * 1.7;
  const dy = (-140 - ((i * 29) % 180)) * 1.5;
  const rot = (i * 97) % 720;
  useEffect(() => {
    // Two waves, the first as the rocket lands.
    t.set(withDelay(LAND - 80 + (i % 2 ? 520 : 0) + (i % 6) * 40, withTiming(1, { duration: 1800, easing: Easing.bezier(0.2, 0.8, 0.3, 1) })));
  }, [t, i]);
  const a = useAnimatedStyle(() => ({ opacity: t.get() === 0 ? 0 : 1 - t.get(), transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() }, { rotate: `${rot * t.get()}deg` }] }));
  const size = i % 3 ? 8 : 12;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${6 + ((i * 37) % 88)}%`, top: '42%', width: size, height: size, borderRadius: i % 2 ? 999 : 2, backgroundColor: CONFETTI[i % 5] }, a]} />;
}

export function Accepted({ company, onStart }: { company: PathCompany; onStart: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const fly = useSharedValue(0);
  const show = useSharedValue(0);
  useEffect(() => {
    fly.set(withDelay(120, withTiming(1, { duration: LAND, easing: OUT })));
    show.set(withDelay(LAND - 200, withTiming(1, { duration: 420, easing: OUT })));
  }, [fly, show]);
  // Up from under the screen along a slight curve, straightening as it slows. It stops where it lands: no bounce.
  const rocket = useAnimatedStyle(() => {
    const left = 1 - fly.get();
    return { transform: [{ translateY: height * 0.62 * left }, { translateX: -70 * left * left }, { rotate: `${-18 * left}deg` }] };
  });
  const rise = useAnimatedStyle(() => ({ opacity: show.get(), transform: [{ translateY: 14 * (1 - show.get()) }] }));

  return (
    <View style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 20) + 8, overflow: 'hidden' }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Animated.View style={rise}>
            <CompanyMark companyId={company.id} name={company.name} logoPath={company.logoPath} size={MARK} radius={28} style={shadow.card} />
          </Animated.View>
          <Animated.View style={[{ width: MARK, height: MARK, borderRadius: 28, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card }, rocket]}>
            <BubbleMark size={72} />
          </Animated.View>
        </View>
        <Animated.View style={[{ alignItems: 'center' }, rise]}>
          <Text style={{ marginTop: 32, fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.7, textAlign: 'center', color: color.ink }}>{`Congrats, you've been accepted into ${company.name}!`}</Text>
          <Text style={{ marginTop: 12, fontSize: 18, lineHeight: 25, fontWeight: '500', textAlign: 'center', color: color.grey4 }}>Complete these steps to start posting!</Text>
        </Animated.View>
      </View>
      {Array.from({ length: 48 }, (_, i) => (
        <Piece key={i} i={i} />
      ))}
      <Animated.View style={[{ flexDirection: 'row', paddingHorizontal: 20 }, rise]}>
        <Button label="Continue" onPress={onStart} style={{ borderRadius: radius.pill }} />
      </Animated.View>
    </View>
  );
}
