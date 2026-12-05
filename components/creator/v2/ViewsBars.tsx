// Views as bars, one a day (or a week, or a month): tap a bar to read that
// span and see its posts. A dot under a bar is a post that went live in it, so
// a creator sees at a glance what posting did to the days after.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { fmt } from '../../../lib/v2-format';
import { color } from '../../../theme/v2';
import type { ChartPoint } from '../../admin/v2/analytics/periods';
import { tap } from '../../v2';

export interface ViewsBarsProps {
  points: ChartPoint[];
  /** What is written under each bar. */
  labels: string[];
  /** Posts that went live inside each point. */
  posted: number[];
  /** Selected point, or null for the whole period. */
  sel: number | null;
  onSel: (i: number | null) => void;
}

/** Room above the bars for the figure on the tallest or picked one. */
const TOP = 18;

/** A bar is never wider than this, however few there are. */
const BAR_MAX = 44;
/** Under the bars: the label and the dots. */
const FOOT = 29;

export function ViewsBars({ points, labels, posted, sel, onSel }: ViewsBarsProps) {
  const [h, setH] = useState(0);
  const room = Math.max(0, h - FOOT - TOP);
  const max = Math.max(1, ...points.map((p) => (p.future ? 0 : p.v)));
  const best = points.reduce((at, p, i) => (!p.future && p.v > (points[at]?.v ?? -1) ? i : at), 0);
  const marked = sel ?? (points[best]?.v ? best : -1);
  const narrow = points.length > 8;
  const pick = (i: number) => {
    tap();
    onSel(i === sel ? null : i);
  };
  return (
    <View onLayout={(e) => setH(e.nativeEvent.layout.height)} style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap: narrow ? 3 : 6 }}>
      {points.map((p, i) => {
        const on = sel === i;
        const share = p.future ? 0 : p.v / max;
        return (
          <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.future ? 'upcoming' : `${fmt(p.v)} views`}`} accessibilityState={{ selected: on }} onPress={() => pick(i)} style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
            <View style={{ flex: 1, minHeight: 0, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end' }}>
              {i === marked && !p.future ? (
                <Text numberOfLines={1} style={{ marginBottom: 3, marginHorizontal: -14, textAlign: 'center', fontSize: 11, lineHeight: 14, fontWeight: '800', color: color.blueDeep, fontVariant: ['tabular-nums'] }}>{fmt(p.v)}</Text>
              ) : null}
              <View style={{ alignSelf: 'stretch', maxWidth: BAR_MAX, width: '100%', marginHorizontal: 'auto', height: p.future ? 4 : Math.max(4, Math.round(share * room)), borderRadius: 7, backgroundColor: p.future ? color.grey2 : sel == null || on ? color.blue : color.blueSoft }} />
            </View>
            <Text numberOfLines={1} style={{ marginTop: 6, fontSize: narrow ? 10 : 12, lineHeight: 14, fontWeight: on ? '800' : '600', color: on ? color.blueDeep : color.grey4 }}>{labels[i] ?? ''}</Text>
            <View style={{ height: 6, marginTop: 3, flexDirection: 'row', gap: 2, alignItems: 'center' }}>
              {Array.from({ length: Math.min(3, posted[i] ?? 0) }, (_, k) => (
                <View key={k} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: on || sel == null ? color.blue : color.blueSoft }} />
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
