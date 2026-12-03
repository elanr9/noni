// The Create tab's sheet (V2Library.jsx CreateSheetScreen): four rows float
// above the tab bar; the scrim fades and the rows slide up on the sheet curve.
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, motion, radius, shadow, text, tone as tones, type Tone } from '../../../theme/v2';
import { Icon, Press, tabBarHeight, type IconName } from '../../v2';

export type CreateChoice = 'library' | 'record' | 'slides' | 'briefs';

export interface CreateSheetProps {
  onPick: (choice: CreateChoice) => void;
  onClose: () => void;
  /** Above the rows: which company the post is for. */
  top?: ReactNode;
}

const ROWS: { key: CreateChoice; icon: IconName; tone: Tone; label: string }[] = [
  { key: 'library', icon: 'photo_library', tone: 'purple', label: 'Upload a video' },
  { key: 'record', icon: 'videocam', tone: 'blue', label: 'Record' },
  { key: 'slides', icon: 'image', tone: 'pink', label: 'Slideshow' },
  { key: 'briefs', icon: 'bookmark', tone: 'green', label: 'Briefs' },
];

export function CreateSheet({ onPick, onClose, top }: CreateSheetProps) {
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
        {ROWS.map((r) => {
          const tn = tones[r.tone];
          return (
            <Press key={r.key} accessibilityRole="button" accessibilityLabel={r.label} onPress={() => leave(() => onPick(r.key))} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card }}>
              <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: tn.tint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={r.icon} size={26} color={tn.fg} />
              </View>
              <Text style={[text.row, { flex: 1, minWidth: 0 }]}>{r.label}</Text>
              <Icon name="chevron_right" size={22} color={color.grey3} />
            </Press>
          );
        })}
      </Animated.View>
    </View>
  );
}
