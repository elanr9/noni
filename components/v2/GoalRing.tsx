import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { DayStatus } from '../../lib/post-progress';
import { color } from '../../theme/v2';

export interface GoalRingProps {
  count: number;
  /** Posts the day asks for. */
  target: number;
  status: DayStatus;
  size?: number;
  stroke?: number;
}

/**
 * One day against its posts: the ring fills with what was sent and turns solid
 * once the day is met. A past day that fell short keeps a pink track, so a
 * missed day is seen without reading a number. Days to come and days before
 * the creator started are a faint ring with nothing in it.
 */
export function GoalRing({ count, target, status, size = 34, stroke = 4 }: GoalRingProps) {
  const r = (size - stroke) / 2;
  const round = 2 * Math.PI * r;
  const part = Math.min(1, count / Math.max(1, target));
  const full = status === 'done';
  const short = status === 'missed' || status === 'part';
  const quiet = status === 'ahead' || status === 'off';
  // Today, still open, wears a fuller blue track than a day with posts in: it is the one to act on.
  const track = full ? color.blue : short ? color.pinkTint : quiet ? color.grey2 : status === 'open' && count === 0 ? color.blueSoft : color.blueTint;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} fill={full ? color.blue : 'none'} stroke={track} strokeWidth={stroke} />
        {!full && part > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color.blue} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${round * part} ${round}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      {quiet && count === 0 ? null : (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={{ fontSize: Math.round(size * 0.38), lineHeight: Math.round(size * 0.5), fontWeight: '800', color: full ? color.white : status === 'missed' ? color.pink : count ? color.ink : status === 'open' ? color.blueDeep : color.grey3, fontVariant: ['tabular-nums'] }}>{count}</Text>
        </View>
      )}
    </View>
  );
}
