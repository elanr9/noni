// A brand new company has nothing to count yet. Instead of a page of zeros,
// the pane is drawn as it will look once posts are live (sample numbers, out
// of reach and blurred past reading) with one line over it saying when it
// starts. Not a sheet and not a card: the tab itself, softened.
import { type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';

import { color, shadow } from '../../../../theme/v2';
import { Icon, type IconName } from '../../../v2';

export function FirstPostVeil({ icon, title, bottomInset, children }: { icon: IconName; title: string; bottomInset: number; children: ReactNode }) {
  return (
    <View style={{ flex: 1 }}>
      {/* Nothing behind the blur can be tapped, dragged or read out. */}
      <View style={{ flex: 1 }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
      {/* After the content, so the blur has it to draw from (expo-blur, iOS). */}
      <BlurView intensity={34} tint="light" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, styles.center, { paddingBottom: bottomInset }]} accessible accessibilityLabel={title}>
        <View style={styles.disc}>
          <Icon name={icon} size={26} color={color.blue} />
        </View>
        <Text style={styles.title}>{title}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 32 },
  disc: { width: 56, height: 56, borderRadius: 999, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  title: { fontSize: 22, lineHeight: 27, fontWeight: '700', letterSpacing: -0.4, color: color.ink, textAlign: 'center' },
});
