// The Create tab's sheet: one card floats above the tab bar with a row of
// three icons. The scrim fades and the card slides up on the sheet curve.
// Start from scratch opens the camera, where photos make a slideshow, so a
// slideshow is not a choice of its own. Before a creator's first post the
// same three are a list, each with a line saying what it is; a tap on one
// goes straight there.
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, motion, radius, shadow, tone as tones, type Tone } from '../../../theme/v2';
import { Icon, Press, tabBarHeight, type IconName } from '../../v2';

export type CreateChoice = 'library' | 'record' | 'briefs';

export interface CreateSheetProps {
  onPick: (choice: CreateChoice) => void;
  onClose: () => void;
  /** Above the rows: which company the post is for. */
  top?: ReactNode;
  /** The first time: each choice with what it means. */
  explain?: boolean;
}

const ROWS: { key: CreateChoice; icon: IconName; tone: Tone; label: string; what: string }[] = [
  { key: 'library', icon: 'photo_library', tone: 'purple', label: 'Upload video', what: 'A video already on your phone' },
  { key: 'record', icon: 'add', tone: 'blue', label: 'Start from scratch', what: 'Record it now, your own idea' },
  { key: 'briefs', icon: 'bookmark', tone: 'green', label: 'View briefs', what: 'Posts planned for you to film' },
];

export function CreateSheet({ onPick, onClose, top, explain = false }: CreateSheetProps) {
  const insets = useSafeAreaInsets();
  const t = useSharedValue(0);
  const [h, setH] = useState(260);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    t.set(withTiming(1, { duration: 280, easing: motion.sheetEase }));
  }, [t]);

  const leave = (after: () => void) => {
    if (leaving) return;
    setLeaving(true);
    t.set(
      withTiming(0, { duration: 220, easing: motion.sheetEase }, (done) => {
        if (done) runOnJS(after)();
      }),
    );
  };

  const scrim = useAnimatedStyle(() => ({ opacity: t.get() }));
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - t.get()) * (h + 120) }] }));

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color.scrimDeep }, scrim]}>
        <Pressable accessibilityLabel="Close" style={{ flex: 1 }} onPress={() => leave(onClose)} />
      </Animated.View>
      <Animated.View onLayout={(e) => setH(e.nativeEvent.layout.height)} style={[{ position: 'absolute', left: 12, right: 12, bottom: tabBarHeight(insets.bottom) + 12, gap: 10 }, sheet]}>
        {top}
        {explain ? (
          <View style={styles.list}>
            <Text accessibilityRole="header" style={styles.listTitle}>3 ways to post</Text>
            {ROWS.map((r) => {
              const tn = tones[r.tone];
              return (
                <Press key={r.key} accessibilityRole="button" accessibilityLabel={`${r.label}. ${r.what}`} onPress={() => leave(() => onPick(r.key))} style={styles.row}>
                  <View style={[styles.icon, { backgroundColor: tn.tint }]}>
                    <Icon name={r.icon} size={24} color={tn.fg} weight={r.icon === 'add' ? 700 : undefined} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={styles.rowLabel}>{r.label}</Text>
                    <Text numberOfLines={1} style={styles.rowWhat}>{r.what}</Text>
                  </View>
                  <Icon name="chevron_right" size={22} color={color.grey3} />
                </Press>
              );
            })}
          </View>
        ) : (
        <View style={styles.card}>
          {ROWS.map((r) => {
            const tn = tones[r.tone];
            return (
              <Press key={r.key} accessibilityRole="button" accessibilityLabel={r.label} onPress={() => leave(() => onPick(r.key))} style={styles.choice}>
                <View style={[styles.icon, { backgroundColor: tn.tint }]}>
                  <Icon name={r.icon} size={24} color={tn.fg} weight={r.icon === 'add' ? 700 : undefined} />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.label}>
                  {r.label}
                </Text>
              </Press>
            );
          })}
        </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 16, paddingBottom: 8, paddingHorizontal: 14, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  listTitle: { marginLeft: 4, marginBottom: 6, fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.4, color: color.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  rowLabel: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  rowWhat: { marginTop: 1, fontSize: 14, lineHeight: 19, fontWeight: '500', color: color.grey4 },
  card: { flexDirection: 'row', paddingVertical: 16, paddingHorizontal: 6, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  choice: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8 },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { maxWidth: '100%', fontSize: 13, lineHeight: 17, fontWeight: '600', color: color.ink, textAlign: 'center' },
});
