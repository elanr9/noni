// A month of posting as one line: pay climbing from day 1 to the most the
// campaign pays in a month, with a dashed mark at what the posts alone come
// to. Two labels, each on its own mark, and nothing else. Every figure comes
// from monthlyRange with the campaign's own numbers. The chart takes whatever
// height the card has left.
import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { MONTH_DAYS, monthRangeEnds, monthlyRange, type CampaignTerms } from '../../../lib/marketplace';
import { sales } from '../../../lib/v2-format';
import { color, text } from '../../../theme/v2';

const MIN_H = 96;
/** Room above the line's end for its dot and label. */
const TOP = 14;
/** Room under the baseline for the day labels. */
const AXIS = 22;
const DOT = 6;
const LABEL_H = 20;

export function MonthChart({ terms, accent, minHeight = MIN_H }: { terms: CampaignTerms; accent: string; minHeight?: number }) {
  const [box, setBox] = useState({ w: 0, h: minHeight });
  const { low, high } = monthlyRange(terms);
  const ends = monthRangeEnds(terms);
  // A campaign that pays on views alone, or the same at both ends, has no second mark to draw.
  const flat = high <= low || low <= 0;

  const { w, h } = box;
  const base = h - AXIS;
  const x1 = Math.max(1, w - DOT - 2);
  const rise = base - TOP;
  const yLow = flat ? TOP : TOP + (1 - low / high) * rise;
  // Slow at first, then climbing: how a month of posts adds up.
  const line = `M0 ${base} C${x1 * 0.42} ${base} ${x1 * 0.72} ${TOP + rise * 0.5} ${x1} ${TOP}`;

  return (
    <View
      onLayout={(e) => {
        const next = { w: e.nativeEvent.layout.width, h: Math.max(minHeight, Math.round(e.nativeEvent.layout.height)) };
        setBox((b) => (b.w === next.w && b.h === next.h ? b : next));
      }}
      accessible
      accessibilityLabel={low <= 0 ? `Up to ${sales(high)} a month at ${ends.high}` : flat ? `${sales(low)} a month, ${ends.low}` : `${sales(low)} a month at ${ends.low}, up to ${sales(high)} at ${ends.high}`}
      style={{ flex: 1, minHeight, marginTop: 14 }}
    >
      {w > 0 ? (
        <>
          <Svg width={w} height={h} style={{ position: 'absolute', top: 0, left: 0 }}>
            <Path d={`${line} L${x1} ${base} Z`} fill={accent} fillOpacity={0.1} />
            <Line x1={0} y1={base} x2={w} y2={base} stroke={color.grey2} strokeWidth={1} />
            {flat ? null : <Line x1={0} y1={yLow} x2={w} y2={yLow} stroke={color.grey3} strokeWidth={1.5} strokeDasharray="2 6" strokeLinecap="round" />}
            <Path d={line} fill="none" stroke={accent} strokeWidth={4} strokeLinecap="round" />
            <Circle cx={x1} cy={TOP} r={DOT} fill={accent} stroke={color.card} strokeWidth={2.5} />
          </Svg>

          {/* The top of the range, beside the dot it belongs to. */}
          <View pointerEvents="none" style={{ position: 'absolute', top: TOP - LABEL_H / 2, left: 0, right: DOT * 2 + 12, alignItems: 'flex-end' }}>
            <Mark amount={sales(high)} what={ends.high} />
          </View>
          {/* What the posts alone pay, sitting on its dashed line. */}
          {flat ? null : (
            <View pointerEvents="none" style={{ position: 'absolute', top: yLow - LABEL_H - 4, left: 0 }}>
              <Mark amount={sales(low)} what={ends.low} />
            </View>
          )}

          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[text.meta, { fontSize: 12, lineHeight: 16 }]}>Day 1</Text>
            <Text style={[text.meta, { fontSize: 12, lineHeight: 16 }]}>Day {MONTH_DAYS}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** An amount and what it takes, on one line. */
function Mark({ amount, what }: { amount: string; what: string }) {
  return (
    <View style={{ height: LABEL_H, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text allowFontScaling={false} style={{ fontSize: 16, lineHeight: LABEL_H, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] }}>{amount}</Text>
      <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: 13, lineHeight: LABEL_H, fontWeight: '500', color: color.grey4, fontVariant: ['tabular-nums'] }}>{what}</Text>
    </View>
  );
}
