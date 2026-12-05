// The top of a creator's Home: this week against the posts a day the campaign
// asks for. A ring for each day, then the picked day (today to start) as a row
// of frames: the posts sent, the drafts still open, and an empty frame for each
// post still to make, with a plus and what the post pays. Three frames fill the
// row; more than three page.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { weekProgress, type DayCell } from '../../../lib/post-progress';
import { DAY_LETTERS, DAY_NAMES, money, sameDay, today } from '../../../lib/v2-format';
import { usePostFrame } from '../../../lib/v2-media';
import type { V2Post } from '../../../lib/v2-posts';
import { color, editor, radius, shadow } from '../../../theme/v2';
import { PostFrame } from '../../admin/v2/posts/PostFrame';
import { Chip, GoalRing, Icon, Press, tap } from '../../v2';

/** Frames across the card. */
const COLS = 3;
const GAP = 8;
/** Frame height when the screen gives none. */
const TILE_H = 124;

export interface WeekGoalProps {
  /** Every post of the creator's in this campaign. */
  posts: V2Post[];
  /** Posts a day the campaign asks for. */
  perDay: number;
  /** The most posts a day the campaign pays for; today shows a frame for each. */
  perDayMax?: number;
  /** Weekdays posts are due on, 0 Sunday to 6 Saturday; every day when absent. */
  postDays?: readonly number[] | null;
  /** What one video post pays, in cents (the signed terms). Shown on the empty frames. */
  postCents?: number | null;
  /** First day posts are due. */
  start?: Date | null;
  /** Unfinished posts: they sit in today's row until sent or discarded. */
  drafts?: V2Post[];
  onPost: (p: V2Post) => void;
  /** Throws a draft away (asks first). */
  onDiscard?: (p: V2Post) => void;
  /** Starts a new post. */
  onCreate?: () => void;
  /** Beside the title, on the right. */
  right?: ReactNode;
  /** Height of the frames; Home sets it from the room the screen has. */
  tileH?: number;
}

function stateLabel(p: V2Post): string {
  return p.state === 'Posted' ? 'Live' : p.state === 'Waiting' ? 'In review' : p.state === 'Recording' ? 'Draft' : p.state;
}

/** A post or draft as a frame: its cover, its state in a pill, and for a draft with no cover yet, its title. */
function PostTile({ post: p, draft, height, onPress, onDiscard }: { post: V2Post; draft: boolean; height: number; onPress: () => void; onDiscard?: () => void }) {
  const cover = usePostFrame(p);
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${p.title}, ${stateLabel(p)}`} onPress={onPress} style={{ flex: 1, height }}>
      <PostFrame post={p} width="100%" height={height} radius={14} />
      {draft && !cover ? (
        <Text numberOfLines={3} style={styles.draftTitle}>{p.title}</Text>
      ) : null}
      <View style={[styles.pill, draft ? { backgroundColor: color.blue } : null]}>
        <Text numberOfLines={1} style={styles.pillText}>{stateLabel(p)}</Text>
      </View>
      {onDiscard ? (
        <Press accessibilityRole="button" accessibilityLabel={`Discard ${p.title}`} onPress={onDiscard} hitSlop={8} style={styles.discard}>
          <Icon name="close" size={15} weight={700} color={color.white} />
        </Press>
      ) : null}
    </Press>
  );
}

type Tile = { kind: 'post'; post: V2Post } | { kind: 'draft'; post: V2Post } | { kind: 'open'; extra: boolean } | { kind: 'missed' };

export function WeekGoal({ posts, perDay, perDayMax, postDays, postCents = null, start, drafts = [], onPost, onDiscard, onCreate, right, tileH = TILE_H }: WeekGoalProps) {
  const now = today();
  const week = weekProgress(posts, { perDay, days: postDays, start, now });
  const [picked, setPicked] = useState<Date | null>(null);
  const [page, setPage] = useState(0);
  const cell: DayCell = week.days.find((d) => sameDay(d.day, picked ?? now)) ?? week.days[0];
  const isToday = sameDay(cell.day, now);
  const goal = Math.max(1, Math.round(perDay));
  // A day off asks for nothing: no count to chase and no Done to earn, only room for bonus posts.
  const dayOff = cell.target === 0;
  const met = !dayOff && cell.count >= goal;
  const most = Math.max(goal, Math.round(perDayMax ?? goal));
  const pay = postCents && postCents > 0 ? money(postCents) : null;

  // Today: what was sent, the drafts, then a frame for every post the day still pays for. The ones
  // past what the day asks for are bonus frames. A past day shows what it asked for and did not get.
  const tiles: Tile[] = cell.posts.map((post) => ({ kind: 'post', post }));
  if (isToday) {
    const started = cell.count + drafts.length;
    // Drafts fill the day's frames, but one empty frame always stays while the day pays for another post.
    const open = Math.max(most - started, cell.count < most ? 1 : 0);
    const opens: Tile[] = Array.from({ length: open }, (_, i) => ({ kind: 'open', extra: started + i >= cell.target }));
    const mine: Tile[] = drafts.map((post) => ({ kind: 'draft', post }));
    // The first page keeps one empty frame in sight, however many drafts there are.
    const lead = opens.length ? Math.max(0, COLS - tiles.length - 1) : mine.length;
    tiles.push(...mine.slice(0, lead), ...opens.slice(0, 1), ...mine.slice(lead), ...opens.slice(1));
  } else {
    for (let i = cell.count; i < cell.target; i++) tiles.push({ kind: 'missed' });
  }
  const pages = Math.max(1, Math.ceil(tiles.length / COLS));
  const at = Math.min(page, pages - 1);
  const shown = tiles.slice(at * COLS, at * COLS + COLS);
  const pick = (d: Date) => {
    setPicked(d);
    setPage(0);
  };
  const turn = (d: number) => {
    tap();
    setPage(at + d);
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={styles.title}>This week</Text>
          {week.done > 0 ? (
            <Text style={styles.count}>
              {week.done}
              <Text style={{ color: color.grey4, fontWeight: '600' }}>/{week.target}</Text>
            </Text>
          ) : null}
        </View>
        {right}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        {week.days.map((d, i) => {
          const on = sameDay(d.day, cell.day);
          const closed = d.status === 'ahead' || d.status === 'off';
          const isNow = sameDay(d.day, now);
          return (
            <Press key={i} accessibilityRole="button" accessibilityLabel={`${d.day.toDateString()}, ${d.count} of ${d.target}`} accessibilityState={{ selected: on }} disabled={closed && !isNow} haptic={!on} onPress={() => pick(d.day)} style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6, borderRadius: 12, backgroundColor: on ? color.blueTint : 'transparent' }}>
              <GoalRing count={d.count} target={d.target || goal} status={d.status} size={34} />
              <Text style={{ fontSize: 12, lineHeight: 14, fontWeight: isNow ? '800' : '600', color: isNow ? color.blueDeep : color.grey3 }}>{DAY_LETTERS[i]}</Text>
            </Press>
          );
        })}
      </View>
      <View style={[styles.head, { marginTop: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={styles.title}>{isToday ? 'Today' : DAY_NAMES[cell.day.getDay()]}</Text>
          {dayOff ? (
            <Text style={[styles.count, { color: color.grey4, fontWeight: '600' }]}>Day off</Text>
          ) : !met && (cell.count > 0 || !isToday) ? (
            <Text style={styles.count}>
              {cell.count}
              <Text style={{ color: color.grey4, fontWeight: '600' }}>/{goal}</Text>
            </Text>
          ) : null}
        </View>
        {pages > 1 ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Press accessibilityRole="button" accessibilityLabel="Posts before" disabled={at === 0} haptic={false} onPress={() => turn(-1)} hitSlop={8} style={[styles.turn, { opacity: at === 0 ? 0.35 : 1 }]}>
              <Icon name="chevron_left" size={18} color={color.blueDeep} />
            </Press>
            <Press accessibilityRole="button" accessibilityLabel="More posts" disabled={at === pages - 1} haptic={false} onPress={() => turn(1)} hitSlop={8} style={[styles.turn, { opacity: at === pages - 1 ? 0.35 : 1 }]}>
              <Icon name="chevron_right" size={18} color={color.blueDeep} />
            </Press>
          </View>
        ) : met ? (
          <Chip small tone="green" icon="check" label="Done" />
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: GAP, marginTop: 8, height: tileH }}>
        {shown.map((t, i) => {
          if (t.kind === 'post' || t.kind === 'draft') {
            return <PostTile key={t.post.id} post={t.post} draft={t.kind === 'draft'} height={tileH} onPress={() => onPost(t.post)} onDiscard={t.kind === 'draft' && onDiscard ? () => onDiscard(t.post) : undefined} />;
          }
          if (t.kind === 'open') {
            // A bonus frame is the quieter one, unless it is all the day has.
            const quiet = t.extra && !dayOff;
            const body = (
              <>
                <Icon name="add" size={26} weight={700} color={quiet ? color.blue : color.white} />
                {pay ? <Text style={{ fontSize: 16, lineHeight: 20, fontWeight: '800', color: quiet ? color.blueDeep : color.white, fontVariant: ['tabular-nums'] }}>{pay}</Text> : null}
              </>
            );
            return onCreate ? (
              <Press key={`o${at}-${i}`} accessibilityRole="button" accessibilityLabel={pay ? `Create a post, ${pay}` : 'Create a post'} onPress={onCreate} style={[styles.slot, { height: tileH }, quiet ? styles.slotQuiet : styles.slotOn]}>
                {body}
              </Press>
            ) : (
              <View key={`o${at}-${i}`} style={[styles.slot, { height: tileH }, quiet ? styles.slotQuiet : styles.slotOn]}>{body}</View>
            );
          }
          return (
            <View key={`m${at}-${i}`} style={[styles.slot, { height: tileH, backgroundColor: color.pinkTint }]}>
              <Text style={{ fontSize: 13, lineHeight: 16, fontWeight: '700', color: color.pink }}>Missed</Text>
            </View>
          );
        })}
        {shown.length === 0 ? (
          <View style={[styles.slot, { height: tileH, backgroundColor: color.grey1 }]}>
            <Text style={{ fontSize: 13, lineHeight: 16, fontWeight: '600', color: color.grey4 }}>No posts</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, paddingHorizontal: 2 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  count: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  turn: { width: 26, height: 26, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
  slot: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  slotOn: { backgroundColor: color.blue },
  slotQuiet: { backgroundColor: color.blueTint },
  pill: { position: 'absolute', left: 6, bottom: 6, height: 22, paddingHorizontal: 8, borderRadius: radius.pill, backgroundColor: editor.k55, justifyContent: 'center', maxWidth: '85%' },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white },
  draftTitle: { position: 'absolute', left: 8, right: 34, top: 8, fontSize: 12, lineHeight: 15, fontWeight: '700', color: color.white },
  discard: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: radius.pill, backgroundColor: editor.k55, alignItems: 'center', justifyContent: 'center' },
});
