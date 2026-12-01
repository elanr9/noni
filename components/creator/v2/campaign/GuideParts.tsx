// Pieces the setup guides share: the page dots in the header, a page title and
// a value that copies on a tap.
import { StyleSheet, Text, View } from 'react-native';

import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';

export function Dots({ count, at }: { count: number; at: number }) {
  return (
    <View accessibilityLabel={`Step ${at + 1} of ${count}`} style={{ flexDirection: 'row', gap: 5 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: i === at ? 20 : 7, height: 7, borderRadius: radius.pill, backgroundColor: i < at ? color.green : i === at ? color.blue : color.grey2 }} />
      ))}
    </View>
  );
}

export function GuideTitle({ children, meta, center = false }: { children: string; meta?: string; center?: boolean }) {
  const align = center ? ({ textAlign: 'center' } as const) : null;
  return (
    <View style={{ marginTop: 24, marginBottom: 16 }}>
      <Text style={[styles.title, align]}>{children}</Text>
      {meta ? <Text style={[styles.meta, align]}>{meta}</Text> : null}
    </View>
  );
}

/** A value to paste somewhere else. A tap copies it; the one copied last wears a green tick. */
export function CopyRow({ label, value, copied, onPress }: { label?: string; value: string; copied: boolean; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`Copy ${label ?? value}`} accessibilityState={{ selected: copied }} onPress={onPress} style={styles.row}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {label ? <Text style={styles.rowLabel}>{label}</Text> : null}
        <Text style={styles.rowValue}>{value}</Text>
      </View>
      <View style={[styles.copy, copied ? { backgroundColor: color.green } : null]}>
        <Icon name={copied ? 'check' : 'content_copy'} size={18} weight={copied ? 700 : 500} color={copied ? color.white : color.blueDeep} />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink },
  meta: { marginTop: 4, fontSize: 16, lineHeight: 22, fontWeight: '500', color: color.grey4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12, paddingLeft: 16, paddingRight: 12, marginBottom: 8, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card },
  rowLabel: { marginBottom: 2, fontSize: 13, lineHeight: 17, fontWeight: '600', color: color.grey4 },
  rowValue: { fontSize: 17, lineHeight: 23, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  copy: { width: 38, height: 38, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
});
