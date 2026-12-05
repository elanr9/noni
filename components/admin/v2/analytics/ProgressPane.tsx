// Posts > Progress: is every creator sending the posts a day the campaign asks
// for. One card a creator, the ones who need a look first: a ring for each day
// of the week, the week's count, and a button straight into their messages.
// A day opens that day's posts. The cards page; nothing here scrolls.
import { memo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { CreatorProgress, DayCell } from '../../../../lib/post-progress';
import { warmingLabel } from '../../../../lib/setup';
import { DAY_LETTERS, DAY_NAMES, MONTHS_SHORT, sameDay, today } from '../../../../lib/v2-format';
import type { V2Creator } from '../../../../lib/v2-posts';
import { color, radius, shadow } from '../../../../theme/v2';
import { Avatar, Button, Chip, GoalRing, Icon, Press, Sheet, tap } from '../../../v2';
import { PostTile } from '../creator/PostGrid';

const SIDE = 20;
const CARD_H = 132;
const GAP = 10;
const PAGER_H = 40;

export interface ProgressPaneProps {
  /** Every creator's week, in the order to show (teamProgress). */
  rows: CreatorProgress[];
  /** Weeks from this one: 0 this week, -1 last week. */
  week: number;
  onCreator: (id: string) => void;
  onMessage?: (id: string) => void;
  onPost: (id: string) => void;
  bottomInset: number;
}

const Card = memo(function Card({ row, now, onOpen, onMessage, onDay }: { row: CreatorProgress; now: Date; onOpen: (id: string) => void; onMessage?: (id: string) => void; onDay: (row: CreatorProgress, cell: DayCell) => void }) {
  const c = row.creator;
  const first = c.name.trim().split(/\s+/)[0] || 'Creator';
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 }}>
        {/* The creator opens their page; the message button and each day are their own taps. */}
        <Press accessibilityRole="button" accessibilityLabel={c.name} onPress={() => onOpen(c.id)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Avatar name={c.name} photo={c.photo} tone={c.tone} size={40} ring={false} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={styles.name}>{c.name}</Text>
          {c.handle ? <Text numberOfLines={1} style={styles.meta}>{c.handle}</Text> : null}
        </View>
        {row.phase === 'posting' ? (
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.count}>
              {row.done}
              <Text style={{ color: color.grey4, fontWeight: '600' }}>/{row.target}</Text>
            </Text>
            <Text style={[styles.meta, row.behind ? { color: color.pink, fontWeight: '700' } : null]}>{row.behind ? `${row.behind} behind` : 'posts'}</Text>
          </View>
        ) : null}
        </Press>
        {onMessage ? (
          <Press accessibilityRole="button" accessibilityLabel={`Message ${first}`} onPress={() => onMessage(c.id)} hitSlop={6} style={styles.disc}>
            <Icon name="chat_bubble" size={18} color={color.blueDeep} />
          </Press>
        ) : null}
      </View>
      {row.phase === 'posting' ? (
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          {row.days.map((cell, i) => {
            const isToday = sameDay(cell.day, now);
            const closed = cell.status === 'ahead' || cell.status === 'off';
            return (
              <Press key={i} accessibilityRole="button" accessibilityLabel={`${cell.day.toDateString()}, ${cell.count} of ${cell.target}`} disabled={closed} haptic={!closed} onPress={() => onDay(row, cell)} hitSlop={{ top: 6, bottom: 6 }} style={{ flex: 1, alignItems: 'center', gap: 5 }}>
                <GoalRing count={cell.count} target={cell.target || 1} status={cell.status} />
                <Text style={{ fontSize: 12, lineHeight: 14, fontWeight: isToday ? '800' : '600', color: isToday ? color.ink : color.grey3 }}>{DAY_LETTERS[i]}</Text>
              </Press>
            );
          })}
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          {row.phase === 'warming' && c.warmupEndsAt ? (
            <Chip tone="amber" icon="local_fire_department" label={warmingLabel(c.warmupEndsAt)} style={{ alignSelf: 'flex-start' }} />
          ) : (
            <Chip tone="grey" label="Setting up" style={{ alignSelf: 'flex-start' }} />
          )}
        </View>
      )}
    </View>
  );
});

export function ProgressPane({ rows, week, onCreator, onMessage, onPost, bottomInset }: ProgressPaneProps) {
  const now = today();
  const { width: screen } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<{ creator: V2Creator; cell: DayCell } | null>(null);

  const room = Math.max(0, height - bottomInset);
  const fitsAll = rows.length * (CARD_H + GAP) - GAP <= room;
  const per = fitsAll ? Math.max(1, rows.length) : Math.max(1, Math.floor((room - PAGER_H + GAP) / (CARD_H + GAP)));
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * per, at * per + per);
  const go = (step: number) => {
    const to = Math.min(pages - 1, Math.max(0, at + step));
    if (to === at) return;
    tap();
    setPage(to);
  };
  // A drag up or down turns the page, like a deck of cards.
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY([-16, 16])
    .failOffsetX([-12, 12])
    .onEnd((e) => {
      if (Math.abs(e.translationY) > 40) go(e.translationY < 0 ? 1 : -1);
    });

  const tile = Math.floor((screen - SIDE * 2 - 8 * 2) / 3);
  const first = open ? open.creator.name.trim().split(/\s+/)[0] || 'Creator' : '';
  const day = open?.cell.day;

  return (
    <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}>
      {height === 0 ? null : rows.length === 0 ? (
        <Text style={styles.empty}>No creators yet</Text>
      ) : (
        <GestureDetector gesture={swipe}>
          <View style={{ flex: 1, paddingHorizontal: SIDE }}>
            <Animated.View key={`${week}:${at}`} entering={FadeIn.duration(180)} style={{ gap: GAP, minHeight: pages > 1 ? per * (CARD_H + GAP) - GAP : undefined }}>
              {shown.map((row) => (
                <Card key={row.creator.id} row={row} now={now} onOpen={onCreator} onMessage={onMessage} onDay={(r, cell) => setOpen({ creator: r.creator, cell })} />
              ))}
            </Animated.View>
            {pages > 1 ? (
              <View style={styles.pager}>
                <Press accessibilityRole="button" accessibilityLabel="Page before" disabled={at === 0} onPress={() => go(-1)} hitSlop={10} style={[styles.arrow, at === 0 ? { opacity: 0.3 } : null]}>
                  <Icon name="chevron_left" size={20} color={color.ink} />
                </Press>
                <Text style={styles.pageText}>
                  {at + 1}
                  <Text style={{ color: color.grey4, fontWeight: '600' }}> of {pages}</Text>
                </Text>
                <Press accessibilityRole="button" accessibilityLabel="Page after" disabled={at === pages - 1} onPress={() => go(1)} hitSlop={10} style={[styles.arrow, at === pages - 1 ? { opacity: 0.3 } : null]}>
                  <Icon name="chevron_right" size={20} color={color.ink} />
                </Press>
              </View>
            ) : null}
          </View>
        </GestureDetector>
      )}
      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={day ? `${first} · ${sameDay(day, now) ? 'Today' : `${DAY_NAMES[day.getDay()]}, ${MONTHS_SHORT[day.getMonth()]} ${day.getDate()}`}` : undefined}
        footer={
          open && onMessage ? (
            <Button
              variant={open.cell.status === 'done' ? 'secondary' : 'primary'}
              label={`Message ${first}`}
              onPress={() => {
                const id = open.creator.id;
                setOpen(null);
                onMessage(id);
              }}
            />
          ) : undefined
        }
      >
        {open ? (
          <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 6 }}>
            {open.cell.posts.slice(0, 3).map((p) => (
              <PostTile
                key={p.id}
                p={p}
                width={tile}
                corner={12}
                onPress={() => {
                  setOpen(null);
                  onPost(p.id);
                }}
              />
            ))}
            {/* What the day still asked for, as empty frames. */}
            {Array.from({ length: Math.max(0, Math.min(3, open.cell.target) - open.cell.posts.length) }, (_, i) => (
              <View key={`empty-${i}`} style={{ width: tile, height: Math.round((tile * 4) / 3), borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.grey2, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.grey3 }}>{sameDay(open.cell.day, now) ? 'Not sent' : 'Missed'}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: CARD_H, paddingTop: 12, paddingHorizontal: 12, paddingBottom: 12, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card },
  name: { fontSize: 16, lineHeight: 20, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  meta: { fontSize: 13, lineHeight: 17, fontWeight: '500', color: color.grey4 },
  count: { fontSize: 17, lineHeight: 20, fontWeight: '800', letterSpacing: -0.2, color: color.ink, fontVariant: ['tabular-nums'] },
  disc: { width: 36, height: 36, marginLeft: 2, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
  pager: { height: PAGER_H, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 14 },
  arrow: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  pageText: { minWidth: 52, textAlign: 'center', fontSize: 14, lineHeight: 28, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  empty: { paddingVertical: 40, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 },
});
