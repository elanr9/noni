import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { stampedDay } from '../../../lib/post-day';
import { dayWords, sendDay } from '../../../lib/post-window';
import { useV2Data } from '../../../lib/v2-posts';
import { color } from '../../../theme/v2';
import { Icon } from '../../v2';

/** Blue flood with the white disc popping in: the shared "Sent for review" moment. */
export function SentOverlay({ label = 'Sent for review', assignmentId }: { label?: string; /** The post just sent: when it cannot go out today, the day it will is said. */ assignmentId?: string | null }) {
  const postDays = useV2Data((st) => st.postDays);
  const post = useV2Data((st) => (assignmentId ? st.posts.find((p) => p.assignmentId === assignmentId) : undefined));
  // Sent after the posting window closed, or made for a day ahead: it goes out on that day.
  const [when] = useState(() => {
    if (!assignmentId) return null;
    const ahead = stampedDay(assignmentId) ?? post?.forDay ?? null;
    const day = sendDay(postDays);
    return dayWords(ahead && ahead > day ? ahead : day);
  });
  const s = useSharedValue(0.2);
  const o = useSharedValue(0);
  useEffect(() => {
    const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
    o.set(withTiming(1, { duration: 300, easing: ease }));
    s.set(withSequence(withTiming(1.12, { duration: 300, easing: ease }), withTiming(1, { duration: 200, easing: ease })));
  }, [s, o]);
  const disc = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ scale: s.get() }] }));
  return (
    <Animated.View entering={FadeIn.duration(220)} style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', gap: 14 }]}>
      <Animated.View style={[{ width: 96, height: 96, borderRadius: 999, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' }, disc]}>
        <Icon name="check" size={56} weight={700} color={color.blue} />
      </Animated.View>
      <Text style={{ fontSize: 28, lineHeight: 34, fontWeight: '800', color: color.white }}>{label}</Text>
      {when ? <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '600', color: color.white, opacity: 0.9 }}>This post will go out {when}</Text> : null}
    </Animated.View>
  );
}
