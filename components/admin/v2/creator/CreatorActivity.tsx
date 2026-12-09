// Is this creator keeping up: one week at a time, a ring for each day filled
// by the posts that went out against the posts a day the campaign asks for.
// Arrows or a swipe move through the weeks. Tapping a day narrows the posts
// under the card to that day.
import { useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View, type RefreshControlProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { addDays, DAY_LETTERS, dayKey, fmtRange, sameDay, sunday, weekOffset } from '../../../../lib/v2-format';
import { progressDay } from '../../../../lib/post-progress';
import type { V2Post } from '../../../../lib/v2-posts';
import { color, radius, shadow } from '../../../../theme/v2';
import { FilterButton, Icon, Press, Seg, Sheet, tap } from '../../../v2';
import { PostGrid, PostTile, RATIO } from './PostGrid';

type Sort = 'new' | 'old' | 'views';
const SORTS: readonly { key: Sort; label: string }[] = [
  { key: 'new', label: 'Newest' },
  { key: 'old', label: 'Oldest' },
  { key: 'views', label: 'Most views' },
];
const HEAD_H = 34;
const GAP = 8;

const RING = 40;
const STROKE = 4.5;

function DayRing({ count, target, letter, today, future, selected, onPress, label }: { count: number; target: number; letter: string; today: boolean; future: boolean; selected: boolean; onPress: () => void; label: string }) {
  const r = (RING - STROKE) / 2;
  const round = 2 * Math.PI * r;
  const part = Math.min(1, count / Math.max(1, target));
  const full = part >= 1;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flex: 1,
        alignItems: 'center',
        gap: 6,
        paddingVertical: 6,
        borderRadius: 12,
        backgroundColor: selected ? color.grey1 : 'transparent',
        opacity: future ? 0.4 : 1,
      }}
    >
      <View style={{ width: RING, height: RING }}>
        <Svg width={RING} height={RING}>
          <Circle cx={RING / 2} cy={RING / 2} r={r} fill={full ? color.blue : 'none'} stroke={full ? color.blue : color.blueTint} strokeWidth={STROKE} />
          {!full && part > 0 ? (
            <Circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke={color.blue} strokeWidth={STROKE} strokeLinecap="round" strokeDasharray={`${round * part} ${round}`} transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />
          ) : null}
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Text
            style={{
              fontSize: 14,
              lineHeight: 18,
              fontWeight: '800',
              color: full ? color.white : count ? color.ink : color.grey3,
              fontVariant: ['tabular-nums'],
            }}
          >
            {count}
          </Text>
        </View>
      </View>
      <Text
        style={{
          fontSize: 12,
          lineHeight: 14,
          fontWeight: today ? '800' : '600',
          color: today ? color.ink : color.grey4,
        }}
      >
        {letter}
      </Text>
    </Press>
  );
}

export function CreatorActivity({
  posts,
  perDay,
  postDays,
  now,
  onPost,
  bottomInset,
  refreshControl,
  embedded = false,
}: {
  /** The creator's posts sent for review or live: each counts on the day it was sent. */
  posts: V2Post[];
  /** Posts a day the campaign asks for. */
  perDay: number;
  /** Weekdays posts are due on, 0 Sunday to 6 Saturday; every day when absent. */
  postDays?: readonly number[] | null;
  now: Date;
  onPost: (p: V2Post) => void;
  bottomInset: number;
  refreshControl?: ReactElement<RefreshControlProps>;
  /** Inside the Profile: the week card, then the posts of the week (or of the day tapped) three across, paged to the room left, with a sort. */
  embedded?: boolean;
}) {
  const [week, setWeek] = useState(0);
  const [sel, setSel] = useState<Date | null>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, V2Post[]>();
    for (const p of posts) {
      const d = progressDay(p);
      if (d > now) continue;
      const k = dayKey(d);
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return m;
  }, [posts, now]);
  // Back to the week of the first post, never past this week.
  const minWeek = useMemo(() => posts.reduce((n, p) => Math.min(n, weekOffset(progressDay(p), now)), 0), [posts, now]);

  const start = addDays(sunday(now), week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const on = (d: Date) => byDay.get(dayKey(d)) ?? [];
  const done = days.reduce((n, d) => n + on(d).length, 0);
  // Days still to come this week do not count against them yet.
  const posting = (d: Date) => !postDays?.length || postDays.includes(d.getDay());
  const due = days.filter((d) => d <= now && posting(d)).length * perDay;
  const [sort, setSort] = useState<Sort>('new');
  const [sorting, setSorting] = useState(false);
  const [page, setPage] = useState(0);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const shown = (sel ? on(sel) : days.flatMap(on)).sort((a, b) => (sort === 'views' ? b.views - a.views : sort === 'old' ? a.date.getTime() - b.date.getTime() : b.date.getTime() - a.date.getTime()));

  const go = (step: number) => {
    const to = Math.min(0, Math.max(minWeek, week + step));
    if (to === week) return;
    tap();
    setWeek(to);
    setSel(null);
    setPage(0);
  };
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-16, 16])
    .failOffsetY([-12, 12])
    .onEnd((e) => {
      if (Math.abs(e.translationX) > 40) go(e.translationX > 0 ? -1 : 1);
    });

  const card = (
      <GestureDetector gesture={swipe}>
        <View style={[styles.card, embedded ? { marginHorizontal: 0, marginBottom: 0, marginTop: 12 } : null]}>
          <View style={styles.head}>
            <Press accessibilityRole="button" accessibilityLabel="Week before" disabled={week <= minWeek} onPress={() => go(-1)} hitSlop={8} style={[styles.arrow, week <= minWeek ? { opacity: 0.3 } : null]}>
              <Icon name="chevron_left" size={20} color={color.ink} />
            </Press>
            <Text style={styles.range}>{week === 0 ? 'This week' : fmtRange(days[0], days[6])}</Text>
            <Press accessibilityRole="button" accessibilityLabel="Week after" disabled={week >= 0} onPress={() => go(1)} hitSlop={8} style={[styles.arrow, week >= 0 ? { opacity: 0.3 } : null]}>
              <Icon name="chevron_right" size={20} color={color.ink} />
            </Press>
            <View style={{ flex: 1 }} />
            <Text style={styles.count}>
              {done}
              <Text style={{ color: color.grey4, fontWeight: '600' }}>/{due} posts</Text>
            </Text>
          </View>
          <Animated.View key={week} entering={FadeIn.duration(200)} style={{ flexDirection: 'row' }}>
            {days.map((d, i) => (
              <DayRing
                key={d.getTime()}
                count={on(d).length}
                target={perDay}
                letter={DAY_LETTERS[i]}
                today={sameDay(d, now)}
                future={d > now || (!posting(d) && on(d).length === 0)}
                selected={!!sel && sameDay(sel, d)}
                label={`${d.toDateString()}, ${on(d).length} posts`}
                onPress={() => {
                  setSel(sel && sameDay(sel, d) ? null : d);
                  setPage(0);
                }}
              />
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
  );
  if (embedded) {
    // Rows of three that fit the room under the card, a page at a time: the page never scrolls.
    const colW = room ? (room.w - GAP * 2) / 3 : 0;
    const tileW = room ? Math.max(40, Math.min(colW, (room.h - HEAD_H) / RATIO)) : 0;
    const rows = room ? Math.max(1, Math.floor((room.h - HEAD_H + GAP) / (tileW * RATIO + GAP))) : 1;
    const per = rows * 3;
    const pages = Math.max(1, Math.ceil(shown.length / per));
    const at = Math.min(page, pages - 1);
    const list = shown.slice(at * per, at * per + per);
    return (
      <View style={{ flex: 1 }}>
        {card}
        <View style={{ flex: 1, marginTop: 12 }} onLayout={(e) => setRoom({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          <View style={styles.postsHead}>
            <Text style={styles.range}>{sel ? sel.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : 'Posts'}</Text>
            <View style={{ flex: 1 }} />
            {pages > 1 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 8 }}>
                <Press accessibilityRole="button" accessibilityLabel="Previous posts" disabled={at === 0} onPress={() => setPage(at - 1)} hitSlop={8} style={at === 0 ? { opacity: 0.3 } : null}>
                  <Icon name="chevron_left" size={22} color={color.ink} />
                </Press>
                <Text style={styles.pageText}>
                  {at + 1} of {pages}
                </Text>
                <Press accessibilityRole="button" accessibilityLabel="More posts" disabled={at >= pages - 1} onPress={() => setPage(at + 1)} hitSlop={8} style={at >= pages - 1 ? { opacity: 0.3 } : null}>
                  <Icon name="chevron_right" size={22} color={color.ink} />
                </Press>
              </View>
            ) : null}
            <FilterButton size={30} active={sort === 'new' ? 0 : 1} onPress={() => setSorting(true)} />
          </View>
          {list.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={styles.pageText}>{sel ? 'No posts this day' : 'No posts this week'}</Text>
            </View>
          ) : room ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
              {list.map((p) => (
                <PostTile key={p.id} p={p} width={tileW} corner={12} onPress={() => onPost(p)} />
              ))}
            </View>
          ) : null}
        </View>
        <Sheet open={sorting} onClose={() => setSorting(false)} title="Sort">
          <Seg
            options={SORTS}
            value={sort}
            onChange={(k) => {
              setSort(k);
              setPage(0);
              setSorting(false);
            }}
          />
        </Sheet>
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      {card}
      <PostGrid posts={shown} onPost={onPost} empty={sel ? 'No posts this day' : 'No posts this week'} bottomInset={bottomInset} refreshControl={refreshControl} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  card: {
    marginHorizontal: 20,
    marginBottom: 14,
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: color.card,
    borderRadius: radius.card,
    ...shadow.card,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingBottom: 8,
  },
  arrow: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: color.grey1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  range: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: color.ink,
  },
  postsHead: { height: HEAD_H, flexDirection: 'row', alignItems: 'center' },
  pageText: { fontSize: 13, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'] },
  count: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
});
