// Posts > Progress: is every creator sending the posts a day the campaign asks
// for. One card a creator, the ones who need a look first: a ring for each day
// of the week, the week's count, and a button straight into their messages.
// A day opens that day's posts. The message button offers a few lines that
// send on one tap (a nudge when they are behind, a well done when they are
// not) or the thread itself. The cards page; nothing here scrolls.
import { memo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { CreatorProgress, DayCell } from '../../../../lib/post-progress';
import { warmingLabel } from '../../../../lib/setup';
import { DAY_LETTERS, DAY_NAMES, MONTHS_SHORT, sameDay } from '../../../../lib/v2-format';
import type { V2Creator } from '../../../../lib/v2-posts';
import { color, radius, shadow } from '../../../../theme/v2';
import { Avatar, Button, Chip, GoalRing, Icon, Press, Sheet, tap } from '../../../v2';
import { toast } from '../../../v2/Toast';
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
  /** Sends one line to a creator as a message from the manager. Without it the button opens the thread. */
  onNudge?: (id: string, body: string) => Promise<void>;
  onPost: (id: string) => void;
  bottomInset: number;
}

/** Lines a manager can send on one tap, picked for where the creator stands. */
export function nudgeLines(row: CreatorProgress): string[] {
  const first = row.creator.name.trim().split(/\s+/)[0] || 'there';
  if (row.phase !== 'posting') return [`Hey ${first}, how's setup going?`, `Need any help getting set up, ${first}?`];
  const short = row.today ? row.today.count < row.today.target : false;
  if (row.behind === 0 && !short) return [`Great work this week, ${first}!`, `Love the consistency ${first}, keep it up!`];
  return [
    `Hey ${first}, how are today's posts coming?`,
    ...(row.behind > 0 ? [`Hey ${first}, everything good? Haven't seen your posts in a bit`] : []),
    `Need anything from me for your posts, ${first}?`,
  ];
}

const Card = memo(function Card({ row, onOpen, onMessage, onDay }: { row: CreatorProgress; onOpen: (id: string) => void; onMessage?: (row: CreatorProgress) => void; onDay: (row: CreatorProgress, cell: DayCell) => void }) {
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
          <Press accessibilityRole="button" accessibilityLabel={`Message ${first}`} onPress={() => onMessage(row)} hitSlop={6} style={styles.disc}>
            <Icon name="chat_bubble" size={18} color={color.blueDeep} />
          </Press>
        ) : null}
      </View>
      {row.phase === 'posting' ? (
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          {row.days.map((cell, i) => {
            const isToday = row.today !== null && sameDay(cell.day, row.today.day);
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

export function ProgressPane({ rows, week, onCreator, onMessage, onNudge, onPost, bottomInset }: ProgressPaneProps) {
  const { width: screen } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<{ row: CreatorProgress; creator: V2Creator; cell: DayCell } | null>(null);
  const [nudge, setNudge] = useState<CreatorProgress | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  // With lines to send, the button offers them; without, it opens the thread.
  const message = onMessage ? (row: CreatorProgress) => (onNudge ? setNudge(row) : onMessage(row.creator.id)) : undefined;
  const send = async (line: string) => {
    if (!nudge || !onNudge || sending) return;
    setSending(line);
    try {
      await onNudge(nudge.creator.id, line);
      setNudge(null);
      toast.success('Sent');
    } catch {
      toast.error('Could not send. Try again.');
    } finally {
      setSending(null);
    }
  };
  const nudgeFirst = nudge ? nudge.creator.name.trim().split(/\s+/)[0] || 'Creator' : '';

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
                <Card key={row.creator.id} row={row} onOpen={onCreator} onMessage={message} onDay={(r, cell) => setOpen({ row: r, creator: r.creator, cell })} />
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
        title={day ? `${first} · ${open?.row.today && sameDay(day, open.row.today.day) ? 'Today' : `${DAY_NAMES[day.getDay()]}, ${MONTHS_SHORT[day.getMonth()]} ${day.getDate()}`}` : undefined}
        footer={
          open && message ? (
            <Button
              variant={open.cell.status === 'done' ? 'secondary' : 'primary'}
              label={`Message ${first}`}
              onPress={() => {
                const row = open.row;
                setOpen(null);
                message(row);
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
                <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.grey3 }}>{open.cell.status === 'open' ? 'Not sent' : 'Missed'}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </Sheet>
      <Sheet open={nudge !== null} onClose={() => (sending ? undefined : setNudge(null))} title={nudge ? `Message ${nudgeFirst}` : undefined}>
        {nudge ? (
          <View style={{ gap: 8, paddingBottom: 6 }}>
            {nudgeLines(nudge).map((line) => (
              <Press key={line} accessibilityRole="button" accessibilityLabel={`Send: ${line}`} disabled={sending !== null} onPress={() => void send(line)} style={[styles.line, sending && sending !== line ? { opacity: 0.4 } : null]}>
                <Text style={styles.lineText}>{line}</Text>
                <View style={styles.send}>
                  <Icon name="arrow_upward" size={18} weight={700} color={color.white} />
                </View>
              </Press>
            ))}
            {onMessage ? (
              <Press
                accessibilityRole="button"
                disabled={sending !== null}
                onPress={() => {
                  const id = nudge.creator.id;
                  setNudge(null);
                  onMessage(id);
                }}
                style={[styles.line, { backgroundColor: 'transparent' }]}
              >
                <Text style={[styles.lineText, { color: color.blueDeep, fontWeight: '700' }]}>Write your own</Text>
                <Icon name="chevron_right" size={22} color={color.blueDeep} />
              </Press>
            ) : null}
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
  line: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 16, paddingRight: 10, borderRadius: radius.card, backgroundColor: color.grey1 },
  lineText: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: color.ink },
  send: { width: 34, height: 34, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  pager: { height: PAGER_H, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 14 },
  arrow: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  pageText: { minWidth: 52, textAlign: 'center', fontSize: 14, lineHeight: 28, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  empty: { paddingVertical: 40, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 },
});
