// The top of a creator's Home: this week against the posts a day the campaign
// asks for. A ring for each day, then the picked day (today to start) as its
// posts: the ones sent as frames, the ones still to make as empty frames with
// a plus and what the post pays, which open Create.
import { useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { weekProgress, type DayCell } from '../../../lib/post-progress';
import { DAY_LETTERS, DAY_NAMES, money, sameDay, today } from '../../../lib/v2-format';
import type { V2Post } from '../../../lib/v2-posts';
import { color, radius, shadow, space } from '../../../theme/v2';
import { PostFrame } from '../../admin/v2/posts/PostFrame';
import { Chip, GoalRing, Icon, Press } from '../../v2';

/** Frames across the card. */
const COLS = 3;
const GAP = 8;

export interface WeekGoalProps {
  /** Every post of the creator's in this campaign. */
  posts: V2Post[];
  /** Posts a day the campaign asks for. */
  perDay: number;
  /** The most posts a day the campaign pays for; past the day's posts, one more frame stays open up to it. */
  perDayMax?: number;
  /** Weekdays posts are due on, 0 Sunday to 6 Saturday; every day when absent. */
  postDays?: readonly number[] | null;
  /** What one video post pays, in cents (the signed terms). Shown on the empty frames. */
  postCents?: number | null;
  /** First day posts are due. */
  start?: Date | null;
  onPost: (p: V2Post) => void;
  /** Starts a new post. */
  onCreate?: () => void;
}

function stateLabel(p: V2Post): string {
  return p.state === 'Posted' ? 'Live' : p.state === 'Waiting' ? 'In review' : p.state;
}

export function WeekGoal({ posts, perDay, perDayMax, postDays, postCents = null, start, onPost, onCreate }: WeekGoalProps) {
  const now = today();
  const { width: screen } = useWindowDimensions();
  const TILE_W = Math.floor((screen - space.screen * 2 - 14 * 2 - GAP * (COLS - 1)) / COLS);
  // The shape of the post itself.
  const TILE_H = Math.round((TILE_W * 16) / 9);
  const week = weekProgress(posts, { perDay, days: postDays, start, now });
  const [picked, setPicked] = useState<Date | null>(null);
  const cell: DayCell = week.days.find((d) => sameDay(d.day, picked ?? now)) ?? week.days[0];
  const isToday = sameDay(cell.day, now);
  const goal = Math.max(1, Math.round(perDay));
  // A day off asks for nothing: no count to chase and no Done to earn, only room for a bonus post.
  const dayOff = cell.target === 0;
  const met = !dayOff && cell.count >= goal;
  // Today leaves room for one more while the campaign still pays for it; a past day shows only what it asked for.
  const most = Math.max(goal, Math.round(perDayMax ?? goal));
  const open = isToday ? Math.max(cell.target - cell.count, cell.count < most ? 1 : 0) : Math.max(0, cell.target - cell.count);
  const pay = postCents && postCents > 0 ? money(postCents) : null;
  const shown = cell.posts.slice(0, COLS);
  const empty = Math.max(0, Math.min(open, COLS - shown.length));

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title}>This week</Text>
        {week.done > 0 ? (
          <Text style={styles.count}>
            {week.done}
            <Text style={{ color: color.grey4, fontWeight: '600' }}>/{week.target}</Text>
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 10 }}>
        {week.days.map((d, i) => {
          const on = sameDay(d.day, cell.day);
          const closed = d.status === 'ahead' || d.status === 'off';
          return (
            <Press key={i} accessibilityRole="button" accessibilityLabel={`${d.day.toDateString()}, ${d.count} of ${d.target}`} accessibilityState={{ selected: on }} disabled={closed} haptic={!closed && !on} onPress={() => setPicked(d.day)} style={{ flex: 1, alignItems: 'center', gap: 5, paddingVertical: 6, borderRadius: 12, backgroundColor: on ? color.grey1 : 'transparent' }}>
              <GoalRing count={d.count} target={d.target || goal} status={d.status} size={36} />
              <Text style={{ fontSize: 12, lineHeight: 14, fontWeight: sameDay(d.day, now) ? '800' : '600', color: sameDay(d.day, now) ? color.ink : color.grey3 }}>{DAY_LETTERS[i]}</Text>
            </Press>
          );
        })}
      </View>
      <View style={styles.rule} />
      <View style={styles.head}>
        <Text style={styles.title}>{isToday ? 'Today' : DAY_NAMES[cell.day.getDay()]}</Text>
        {met ? (
          <Chip small tone="green" icon="check" label="Done" />
        ) : dayOff ? (
          <Text style={[styles.count, { color: color.grey4, fontWeight: '600' }]}>Day off</Text>
        ) : cell.count > 0 || !isToday ? (
          <Text style={styles.count}>
            {cell.count}
            <Text style={{ color: color.grey4, fontWeight: '600' }}>/{goal}</Text>
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: GAP, marginTop: 10 }}>
        {shown.map((p) => (
          <Press key={p.id} accessibilityRole="button" accessibilityLabel={`${p.title}, ${stateLabel(p)}`} onPress={() => onPost(p)} style={{ width: TILE_W }}>
            <PostFrame post={p} width={TILE_W} height={TILE_H} radius={12} />
            <View style={[styles.pill, { maxWidth: TILE_W - 10 }]}>
              <Text numberOfLines={1} style={styles.pillText}>{stateLabel(p)}</Text>
            </View>
          </Press>
        ))}
        {Array.from({ length: empty }, (_, i) => {
          // The first empty frame past the day's posts is a bonus one: quieter.
          const extra = isToday && cell.count + i >= cell.target;
          return isToday && onCreate ? (
            <Press key={`e${i}`} accessibilityRole="button" accessibilityLabel="Create a post" onPress={onCreate} style={[styles.slot, { width: TILE_W, height: TILE_H, borderColor: extra ? color.grey2 : color.blue, backgroundColor: extra ? 'transparent' : color.blueTint }]}>
              <Icon name="add" size={28} weight={700} color={extra ? color.grey3 : color.blue} />
              {pay ? <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '800', color: extra ? color.grey3 : color.blueDeep, fontVariant: ['tabular-nums'] }}>{pay}</Text> : null}
            </Press>
          ) : (
            <View key={`e${i}`} style={[styles.slot, { width: TILE_W, height: TILE_H, borderColor: color.grey2 }]}>
              <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.grey3 }}>Missed</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22, paddingHorizontal: 2 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  count: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.grey2, marginTop: 8, marginBottom: 12 },
  slot: { borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 4 },
  pill: { position: 'absolute', left: 6, bottom: 6, height: 20, paddingHorizontal: 7, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center' },
  pillText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: color.white },
});
