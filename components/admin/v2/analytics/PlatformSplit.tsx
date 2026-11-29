// Where the views came from: TikTok against Instagram, on one line. Each mark
// with its views is a button at an end, one bar split by share between them. Tapping a
// side narrows the screen to that platform; tapping it again shows both.
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { fmt } from '../../../../lib/v2-format';
import { color, radius } from '../../../../theme/v2';
import { InstagramMark, Press, TikTokMark } from '../../../v2';

export type Platform = 'all' | 'tt' | 'ig';

/** TikTok wears its black, Instagram its pink. */
export const PLATFORM = {
  tt: { label: 'TikTok', color: color.ink, tint: color.grey2 },
  ig: { label: 'Instagram', color: color.pink, tint: color.pinkTint },
} as const;

function Side({ k, views, picked, onPick }: { k: 'tt' | 'ig'; views: number; picked: Platform; onPick: (p: Platform) => void }) {
  const p = PLATFORM[k];
  const on = picked === k;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ selected: on }}
      onPress={() => onPick(on ? 'all' : k)}
      hitSlop={6}
      style={{
        height: 30,
        paddingHorizontal: 10,
        borderRadius: radius.pill,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: on ? p.tint : color.grey1,
        borderWidth: 1.5,
        borderColor: on ? p.color : 'transparent',
        opacity: picked === 'all' || on ? 1 : 0.45,
      }}
    >
      {k === 'tt' ? <TikTokMark size={16} brand /> : <InstagramMark size={14} color={p.color} />}
      <Text
        style={{
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '700',
          color: color.ink,
          fontVariant: ['tabular-nums'],
        }}
      >
        {fmt(views)}
      </Text>
    </Press>
  );
}

export function PlatformSplit({ tiktok, instagram, picked, onPick }: { tiktok: number; instagram: number; picked: Platform; onPick: (p: Platform) => void }) {
  const total = tiktok + instagram;
  const share = total > 0 ? tiktok / total : 0.5;
  const w = useSharedValue(share);
  useEffect(() => {
    w.set(withSpring(share, { damping: 18, stiffness: 180 }));
  }, [share, w]);
  const left = useAnimatedStyle(() => ({ flex: Math.max(0.02, w.get()) }));
  const right = useAnimatedStyle(() => ({ flex: Math.max(0.02, 1 - w.get()) }));
  const none = total <= 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 30 }}>
      <Side k="tt" views={tiktok} picked={picked} onPick={onPick} />
      <View style={{ flex: 1, flexDirection: 'row', gap: 2, height: 5 }}>
        <Animated.View
          style={[
            {
              borderRadius: radius.pill,
              backgroundColor: none ? color.grey2 : PLATFORM.tt.color,
              opacity: picked === 'ig' ? 0.25 : 1,
            },
            left,
          ]}
        />
        <Animated.View
          style={[
            {
              borderRadius: radius.pill,
              backgroundColor: none ? color.grey2 : PLATFORM.ig.color,
              opacity: picked === 'tt' ? 0.25 : 1,
            },
            right,
          ]}
        />
      </View>
      <Side k="ig" views={instagram} picked={picked} onPick={onPick} />
    </View>
  );
}
