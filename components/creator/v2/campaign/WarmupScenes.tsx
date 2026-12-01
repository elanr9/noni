// The three moving pictures of the warm up guide, each a phone doing the thing:
// typing the searches, tapping like, comment, save and repost, and scrolling a
// feed. They loop on their own and nothing in them is tappable.
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { color, radius, shadow, tone as tones, type Tone } from '../../../../theme/v2';
import { Icon, type IconName } from '../../../v2';

const W = 208;
const H = 300;
const TINTS: Tone[] = ['blue', 'pink', 'purple', 'amber', 'green'];

function Phone({ children }: { children: ReactNode }) {
  return (
    <View style={styles.phone}>
      <View style={styles.screen}>{children}</View>
    </View>
  );
}

/** A video as a flat tile with a play mark. */
function Tile({ t, style }: { t: Tone; style?: object }) {
  return (
    <View style={[{ borderRadius: 14, backgroundColor: tones[t].tint, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Icon name="play_arrow" size={26} color={tones[t].fg} />
    </View>
  );
}

/** Types each search out, holds it, then moves to the next one. */
export function SearchScene({ phrases }: { phrases: string[] }) {
  const list = phrases.length > 0 ? phrases : ['your niche'];
  const [at, setAt] = useState(0);
  const [n, setN] = useState(0);
  const phrase = list[at % list.length];
  useEffect(() => {
    // Typing, then a hold on the finished search before the next one starts.
    const typed = n >= phrase.length;
    const id = setTimeout(
      () => {
        if (typed) {
          setN(0);
          setAt((v) => v + 1);
        } else setN((v) => v + 1);
      },
      typed ? 1400 : 55,
    );
    return () => clearTimeout(id);
  }, [n, phrase]);
  const typed = n >= phrase.length;
  return (
    <Phone>
      <View style={styles.search}>
        <Icon name="search" size={18} color={color.grey4} />
        <Text numberOfLines={1} style={styles.searchText}>
          {phrase.slice(0, n)}
          <Text style={{ color: color.blue }}>|</Text>
        </Text>
      </View>
      {/* The results land once the search is typed. */}
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, opacity: typed ? 1 : 0.25 }}>
        {[0, 1, 2, 3].map((i) => (
          <Tile key={i} t={TINTS[(at + i) % TINTS.length]} style={{ width: (W - 24 - 8) / 2, height: (H - 24 - 40 - 10 - 8) / 2 }} />
        ))}
      </View>
    </Phone>
  );
}

const ACTIONS: { icon: IconName; on: string }[] = [
  { icon: 'favorite', on: '#FE2C55' },
  { icon: 'mode_comment', on: color.blue },
  { icon: 'bookmark', on: '#F5B400' },
  { icon: 'repeat', on: color.green },
];

/** One video; like, comment, save and repost light up one after the other, then it starts over on the next video. */
export function EngageScene() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((v) => v + 1), 650);
    return () => clearInterval(id);
  }, []);
  // Four beats to light the actions, two to hold them all on.
  const beat = tick % 6;
  const video = Math.floor(tick / 6);
  return (
    <Phone>
      <Tile t={TINTS[video % TINTS.length]} style={{ flex: 1 }} />
      <View style={styles.rail}>
        {ACTIONS.map((a, i) => {
          const on = beat > i;
          return (
            <View key={a.icon} style={[styles.action, on ? { backgroundColor: a.on } : null]}>
              <Icon name={a.icon} size={20} color={on ? color.white : color.grey3} />
            </View>
          );
        })}
      </View>
    </Phone>
  );
}

const CARD = 150;
const GAP = 8;

/** A feed that never stops moving up. */
export function ScrollScene() {
  const y = useSharedValue(0);
  useEffect(() => {
    // One full set of cards a loop, so the jump back to the start cannot be seen.
    y.set(withRepeat(withTiming(-(CARD + GAP) * TINTS.length, { duration: 9000, easing: Easing.linear }), -1, false));
  }, [y]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <Phone>
      <Animated.View style={[{ gap: GAP }, a]}>
        {[...TINTS, ...TINTS].map((t, i) => (
          <Tile key={i} t={t} style={{ height: CARD }} />
        ))}
      </Animated.View>
    </Phone>
  );
}

const styles = StyleSheet.create({
  phone: { width: W, height: H, padding: 6, borderRadius: 34, backgroundColor: color.card, ...shadow.float },
  screen: { flex: 1, padding: 6, borderRadius: 28, backgroundColor: color.grey1, overflow: 'hidden' },
  search: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.card },
  searchText: { flex: 1, fontSize: 14, fontWeight: '600', color: color.ink },
  rail: { position: 'absolute', right: 14, bottom: 14, gap: 8 },
  action: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' },
});
