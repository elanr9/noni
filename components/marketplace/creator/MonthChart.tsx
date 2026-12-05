// A month of posting drawn as two lines from day 1 to day 30: the least the
// campaign pays for the fewest posts a day, and the most for the top of its
// range. The band between them is what a creator can expect. The key in the
// empty corner above the lines says what each end takes. Every figure comes from monthlyRange with the
// campaign's own numbers. The chart takes whatever height the card has left.
import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { MONTH_DAYS, monthRangeEnds, monthlyRange, type CampaignTerms } from '../../../lib/marketplace';
import { sales } from '../../../lib/v2-format';
import { color, text } from '../../../theme/v2';

const MIN_H = 96;
/** Room above the top line for its dot. */
const TOP = 8;
/** Room under the baseline for the day labels. */
const AXIS = 22;
const DOT = 5;
const LABEL_H = 18;

export function MonthChart({ terms, accent, minHeight = MIN_H }: { terms: CampaignTerms; accent: string; minHeight?: number }) {
  const [box, setBox] = useState({ w: 0, h: minHeight });
  const { low, high } = monthlyRange(terms);
  const ends = monthRangeEnds(terms);
  // A campaign that pays on views alone has no floor to draw: one line, the top end.
  const flat = high <= low || low <= 0;

  const { w, h } = box;
  const base = h - AXIS;
  const x1 = Math.max(1, w - DOT - 1);
  const yHigh = TOP;
  const yLow = high <= low ? TOP : TOP + (1 - low / high) * (base - TOP);
  const weeks = [7, 14, 21].map((d) => (d / MONTH_DAYS) * x1);

  return (
    <View
      onLayout={(e) => {
        const next = { w: e.nativeEvent.layout.width, h: Math.max(minHeight, Math.round(e.nativeEvent.layout.height)) };
        setBox((b) => (b.w === next.w && b.h === next.h ? b : next));
      }}
      accessible
      accessibilityLabel={low <= 0 ? `Up to ${sales(high)} a month at ${ends.high}` : flat ? `${sales(low)} a month, ${ends.low}` : `${sales(low)} a month at ${ends.low}, up to ${sales(high)} at ${ends.high}`}
      style={{ flex: 1, minHeight, marginTop: 10 }}
    >
      {w > 0 ? (
        <>
          <Svg width={w} height={h} style={{ position: 'absolute', top: 0, left: 0 }}>
            {weeks.map((x) => (
              <Line key={x} x1={x} y1={TOP} x2={x} y2={base} stroke={color.grey1} strokeWidth={1} />
            ))}
            <Line x1={0} y1={base} x2={w} y2={base} stroke={color.grey2} strokeWidth={1} />
            <Path d={`M0 ${base} L${x1} ${yLow} L${x1} ${base} Z`} fill={accent} fillOpacity={0.07} />
            {flat ? null : <Path d={`M0 ${base} L${x1} ${yHigh} L${x1} ${yLow} Z`} fill={accent} fillOpacity={0.2} />}
            {flat ? null : <Path d={`M0 ${base} L${x1} ${yLow}`} fill="none" stroke={accent} strokeOpacity={0.45} strokeWidth={2.5} strokeLinecap="round" />}
            <Path d={`M0 ${base} L${x1} ${yHigh}`} fill="none" stroke={accent} strokeWidth={3} strokeLinecap="round" />
            {flat ? null : <Circle cx={x1} cy={yLow} r={DOT - 1} fill={color.card} stroke={accent} strokeWidth={2.5} />}
            <Circle cx={x1} cy={yHigh} r={DOT} fill={accent} />
          </Svg>

          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, gap: 4 }}>
            <End solid accent={accent} amount={sales(high)} what={ends.high} />
            {flat ? null : <End accent={accent} amount={sales(low)} what={ends.low} />}
          </View>

          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[text.meta, { fontSize: 12, lineHeight: 16 }]}>Day 1</Text>
            <Text style={[text.meta, { fontSize: 12, lineHeight: 16 }]}>Day {MONTH_DAYS}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** One end of the range in the key: its dot as drawn on the chart, the amount, then what it takes. */
function End({ solid, accent, amount, what }: { solid?: boolean; accent: string; amount: string; what: string }) {
  return (
    <View style={{ height: LABEL_H, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: solid ? accent : color.card, borderWidth: solid ? 0 : 2.5, borderColor: accent }} />
      <Text allowFontScaling={false} style={{ fontSize: 14, lineHeight: LABEL_H, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] }}>{amount}</Text>
      <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: 13, lineHeight: LABEL_H, fontWeight: '500', color: color.grey4, fontVariant: ['tabular-nums'] }}>{what}</Text>
    </View>
  );
}
