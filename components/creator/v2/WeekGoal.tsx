// The week card on a creator's Home: this week against the posts a day the
// campaign asks for. A ring for each day, then the picked day (today to start)
// as a row of frames: the posts sent, a frame for each post still to make (which
// post, a plus, and Create on the next one due), and the drafts stacked in one
// frame. Three frames across, four when the drafts sit beside three posts; more
// than that page. A day with nothing to show (a day off) is one line, and the
// room goes to what is under the card.
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { weekProgress, type DayCell } from '../../../lib/post-progress';
import { DAY_LETTERS, DAY_NAMES, fmt, sameDay, today } from '../../../lib/v2-format';
import { useDraftMedia } from '../../../lib/v2-media';
import type { V2Post } from '../../../lib/v2-posts';
import { tourRef } from '../../../lib/tour';
import { color, editor, radius, shadow } from '../../../theme/v2';
import { PostFrame } from '../../admin/v2/posts/PostFrame';
import { Button, Chip, GoalRing, Icon, Press, Sheet, tap } from '../../v2';
import { SocialMark } from '../../shared/SocialMark';
import { toast } from '../../v2/Toast';

/** Frames across the card; one more when the drafts sit beside three posts. */
const COLS = 3;
const GAP = 8;
/** Frame height when the screen gives none. */
const TILE_H = 124;
/** A row of the Drafts sheet. */
const SHEET_H = 150;

export interface WeekGoalProps {
  /** Every post of the creator's in this campaign. */
  posts: V2Post[];
  /** Posts a day the campaign asks for. */
  perDay: number;
  /** The most posts a day the campaign pays for; today shows a frame for each. */
  perDayMax?: number;
  /** Weekdays posts are due on, 0 Sunday to 6 Saturday; every day when absent. */
  postDays?: readonly number[] | null;
  /** First day posts are due. */
  start?: Date | null;
  /** Unfinished posts: they sit in today's row until sent or discarded. */
  drafts?: V2Post[];
  onPost: (p: V2Post) => void;
  /** Throws a draft away (asks first). */
  onDiscard?: (p: V2Post) => void;
  /** Deletes a draft without asking: the Drafts sheet asks inside itself, so no second sheet opens over one that is closing. */
  onDelete?: (p: V2Post) => Promise<void>;
  /** Starts a new post. */
  onCreate?: () => void;
  /** Height of the frames; Home sets it from the room the screen has. */
  tileH?: number;
  /** Told whether the picked day has frames on show, so Home can hand the room on when it has none. */
  onFrames?: (shown: boolean) => void;
  /** Days still to come can be picked, and show the frames they will ask for. */
  peekAhead?: boolean;
}

/** The card around its frames, and the card with no frames at all. */
export const WEEK_CHROME = 210;
export const WEEK_BARE = 130;

const WATCH = [
  { platform: 'tiktok', name: 'TikTok' },
  { platform: 'instagram', name: 'Instagram' },
  { platform: 'facebook', name: 'Facebook' },
  { platform: 'youtube', name: 'YouTube' },
] as const;
type WatchLink = { platform: (typeof WATCH)[number]['platform']; name: string; url: string; /** Null where the platform's numbers are not read. */ stats: V2Post['tiktok'] | null };

/** Where a live post can be watched: each platform it has a link on, the one with more views first. */
function linksOf(p: V2Post): WatchLink[] {
  const guess = p.postUrl && /instagram\.com/i.test(p.postUrl) ? 'instagram' : 'tiktok';
  const url = { ...p.postUrls, tiktok: p.postUrls?.tiktok ?? (guess === 'tiktok' ? p.postUrl : null), instagram: p.postUrls?.instagram ?? (guess === 'instagram' ? p.postUrl : null) };
  return WATCH.filter((w) => !!url[w.platform])
    .map((w) => ({ ...w, url: url[w.platform] as string, stats: p[w.platform] ?? null }))
    .sort((x, y) => (y.stats?.views ?? -1) - (x.stats?.views ?? -1));
}

function stateLabel(p: V2Post): string {
  // Sent is in review until the post is out on a platform; then it is live.
  return p.state === 'Posted' ? 'Live' : p.state === 'Waiting' || p.state === 'Approved' ? 'In review' : p.state === 'Recording' ? 'Draft' : p.state;
}

/** A post or draft as a frame: its cover, its state in a pill, and for a draft with no cover yet, its title. */
function PostTile({ post, draft, height, onPress, onDiscard, more = 0 }: { post: V2Post; draft: boolean; height: number; onPress: () => void; onDiscard?: () => void; /** Drafts stacked in this frame; it shows the newest. */ more?: number }) {
  // A draft's frame is its own first clip, so two drafts never look the same.
  const p = useDraftMedia(post);
  return (
    <Press accessibilityRole="button" accessibilityLabel={more > 1 ? `${more} drafts` : `${p.title}, ${stateLabel(p)}`} onPress={onPress} style={{ flex: 1, height }}>
      <PostFrame post={p} width="100%" height={height} radius={16} plain={draft} />
      {/* Sent: this one is done for the day. */}
      {!draft && (p.state === 'Posted' || p.state === 'Waiting' || p.state === 'Approved') ? (
        // In the middle, the size of the plus it took the place of.
        <View pointerEvents="none" style={styles.checkWrap}>
          <View style={styles.check}>
            <Icon name="check" size={26} weight={700} color={color.white} style={{ width: 30, height: 30, lineHeight: 30 }} />
          </View>
        </View>
      ) : null}
      <View style={[styles.pill, draft ? { backgroundColor: color.blue } : null]}>
        <Text numberOfLines={1} style={styles.pillText}>{more > 1 ? 'Drafts' : stateLabel(p)}</Text>
      </View>
      {more > 1 ? (
        <View style={styles.discard}>
          <Text style={styles.pillText}>{more}</Text>
        </View>
      ) : null}
      {onDiscard ? (
        <Press accessibilityRole="button" accessibilityLabel={`Discard ${p.title}`} onPress={onDiscard} hitSlop={8} style={styles.discard}>
          <Icon name="close" size={15} weight={700} color={color.white} />
        </Press>
      ) : null}
    </Press>
  );
}

type Tile = { kind: 'post'; post: V2Post } | { kind: 'drafts' } | { kind: 'open'; extra: boolean; n: number } | { kind: 'missed' };

export function WeekGoal({ posts, perDay, perDayMax, postDays, start, drafts = [], onPost, onDiscard, onDelete, onCreate, tileH = TILE_H, onFrames, peekAhead = false }: WeekGoalProps) {
  const now = today();
  const week = weekProgress(posts, { perDay, days: postDays, start, now });
  const [picked, setPicked] = useState<Date | null>(null);
  const [page, setPage] = useState(0);
  // Deleting a draft from the Drafts sheet: asked and done inside that sheet.
  const [asking, setAsking] = useState<V2Post | null>(null);
  const [deleting, setDeleting] = useState(false);
  const confirmDelete = async () => {
    if (!asking || !onDelete || deleting) return;
    setDeleting(true);
    try {
      await onDelete(asking);
      setAsking(null);
      toast.success('Draft deleted');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete this draft');
    } finally {
      setDeleting(false);
    }
  };
  const cell: DayCell = week.days.find((d) => sameDay(d.day, picked ?? now)) ?? week.days[0];
  const isToday = sameDay(cell.day, now);
  const goal = Math.max(1, Math.round(perDay));
  // A day off asks for nothing: no count to chase, no Done to earn and no frames to fill.
  const dayOff = cell.target === 0;
  const met = !dayOff && cell.count >= goal;
  const most = Math.max(goal, Math.round(perDayMax ?? goal));

  // Today: what was sent, the drafts, then a frame for every post the day still pays for. The ones
  // past what the day asks for are bonus frames. A day off has no frames to fill: only what the creator
  // already sent or left open that day. A past day shows what it asked for and did not get.
  const tiles: Tile[] = cell.posts.map((post) => ({ kind: 'post', post }));
  let cols = COLS;
  if (isToday) {
    // A draft is not sent yet, so its frame stays open: one for every post the day still pays for.
    const open = dayOff ? 0 : Math.max(0, most - cell.count);
    for (let i = 0; i < open; i++) tiles.push({ kind: 'open', extra: cell.count + i >= cell.target, n: cell.count + i });
    // Every draft sits in one frame, the last in sight on the first page: after three posts when there are that many.
    if (drafts.length) {
      if (tiles.length >= COLS) cols = COLS + 1;
      tiles.splice(Math.min(tiles.length, cols - 1), 0, { kind: 'drafts' });
    }
  } else if (cell.day > now) {
    // A day still to come: the frames it will ask for.
    for (let i = cell.count; i < cell.target; i++) tiles.push({ kind: 'open', extra: true, n: i });
  } else {
    for (let i = cell.count; i < cell.target; i++) tiles.push({ kind: 'missed' });
  }
  const bare = tiles.length === 0;
  useEffect(() => {
    onFrames?.(!bare);
  }, [bare, onFrames]);
  const pages = Math.max(1, Math.ceil(tiles.length / cols));
  const at = Math.min(page, pages - 1);
  const shown = tiles.slice(at * cols, at * cols + cols);
  const pick = (d: Date) => {
    setPicked(d);
    setPage(0);
  };
  // A live post opens where it is live. On more than one platform, the creator picks which.
  const [watch, setWatch] = useState<V2Post | null>(null);
  const watchLinks = watch ? linksOf(watch) : [];
  const watchStats = watchLinks.every((l) => l.stats !== null);
  // Three across are narrower, so everything in them is a size down.
  const trio = watchLinks.length === 3;
  const go = (url: string) => void Linking.openURL(url).catch(() => toast.error('Could not open the post'));
  const open = (p: V2Post) => {
    const links = p.state === 'Posted' ? linksOf(p) : [];
    if (links.length > 1) setWatch(p);
    else if (links.length === 1) go(links[0].url);
    else onPost(p);
  };
  const [stack, setStack] = useState(false);
  // The last draft gone: nothing left for the sheet to show. A sheet that closes forgets what it was asking.
  useEffect(() => {
    if (stack && drafts.length === 0 && !deleting) setStack(false);
    if (!stack && asking) setAsking(null);
  }, [stack, drafts.length, deleting, asking]);
  const turn = (d: number) => {
    tap();
    setPage(at + d);
  };

  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row' }}>
        {week.days.map((d, i) => {
          const on = sameDay(d.day, cell.day);
          const closed = (d.status === 'ahead' && !peekAhead) || d.status === 'off';
          const isNow = sameDay(d.day, now);
          return (
            <Press key={i} accessibilityRole="button" accessibilityLabel={`${d.day.toDateString()}, ${d.count} of ${d.target}`} accessibilityState={{ selected: on }} disabled={closed && !isNow} haptic={!on} onPress={() => pick(d.day)} style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6, borderRadius: 12, backgroundColor: on ? color.blueTint : 'transparent' }}>
              <GoalRing count={d.count} target={d.target || goal} status={d.status} size={34} />
              <Text style={{ fontSize: 12, lineHeight: 14, fontWeight: isNow ? '800' : '600', color: isNow ? color.blueDeep : color.grey3 }}>{DAY_LETTERS[i]}</Text>
            </Press>
          );
        })}
      </View>
      <View style={styles.rule} />
      <View style={styles.head}>
        <Text numberOfLines={1} style={styles.title}>{isToday ? "Today's Posts" : `${DAY_NAMES[cell.day.getDay()]}'s Posts`}</Text>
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
        ) : dayOff ? (
          <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 }}>Day off</Text>
        ) : cell.day >= now ? (
          // What is left to make: the one number to bring down.
          <View style={styles.due}>
            <Icon name="layers" size={16} color={color.blueDeep} />
            <Text allowFontScaling={false} numberOfLines={1} style={styles.dueText}>{goal - cell.count} due{isToday ? ' today' : ''}</Text>
          </View>
        ) : bare ? (
          <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 }}>No posts</Text>
        ) : null}
      </View>
      {dayOff ? null : (
        <View accessible accessibilityLabel={`${cell.count} of ${goal} posts`} style={styles.barRow}>
          <View style={styles.bar}>
            {cell.count > 0 ? <View style={[styles.barOn, { width: `${Math.min(100, (cell.count / goal) * 100)}%` }]} /> : null}
          </View>
          <Text allowFontScaling={false} style={styles.barText}>{Math.min(cell.count, goal)} / {goal}</Text>
        </View>
      )}
      {bare ? null : <View style={{ flexDirection: 'row', gap: GAP, marginTop: 12, height: tileH }}>
        {shown.map((t, i) => {
          if (t.kind === 'post') {
            return <PostTile key={t.post.id} post={t.post} draft={false} height={tileH} onPress={() => open(t.post)} />;
          }
          if (t.kind === 'drafts') {
            // One draft opens straight away; more open the list.
            const one = drafts.length === 1;
            return <PostTile key="drafts" post={drafts[0]} draft more={drafts.length} height={tileH} onPress={() => (one ? onPost(drafts[0]) : setStack(true))} onDiscard={one && onDiscard ? () => onDiscard(drafts[0]) : undefined} />;
          }
          if (t.kind === 'open') {
            const key = `o${at}-${i}`;
            // One post at a time: the next one due has the plus. The ones after it are locked until it is sent.
            // A campaign that asks for one to three a day: the first is owed, the rest are there to take or leave.
            const label = `Post ${t.n + 1}`;
            const optional = t.extra;
            const locked = !isToday || tiles.find((x) => x.kind === 'open') !== t;
            const body = (
              <>
                <View style={[styles.plus, locked ? { backgroundColor: color.grey2 } : null]}>
                  {/* The glyph gets a box taller than itself: at its own height iOS trims the top of the lock. */}
                  <Icon name={locked ? 'lock' : 'add'} size={locked ? 20 : 26} weight={locked ? 500 : 700} color={locked ? color.grey3 : color.white} style={{ width: 30, height: 30, lineHeight: 30 }} />
                </View>
                <View style={{ alignItems: 'center' }}>
                  <Text allowFontScaling={false} numberOfLines={1} style={[styles.slotTitle, locked ? { color: color.grey3 } : null]}>{label}</Text>
                  {optional ? <Text allowFontScaling={false} numberOfLines={1} style={[styles.slotNote, locked ? { color: color.grey3 } : null]}>Optional</Text> : null}
                </View>
              </>
            );
            return onCreate && !locked ? (
              <Press key={key} ref={tourRef('home.post1')} accessibilityRole="button" accessibilityLabel={`Create ${label.toLowerCase()}${optional ? ', optional' : ''}`} onPress={onCreate} style={[styles.slot, { height: tileH }]}>
                {body}
              </Press>
            ) : (
              <View key={key} accessible accessibilityLabel={`${label}${optional ? ', optional' : ''}, locked`} style={[styles.slot, { height: tileH }, locked ? styles.slotLocked : null]}>{body}</View>
            );
          }
          return (
            <View key={`m${at}-${i}`} style={[styles.slot, { height: tileH, backgroundColor: color.pinkTint }]}>
              <Text style={{ fontSize: 13, lineHeight: 16, fontWeight: '700', color: color.pink }}>Missed</Text>
            </View>
          );
        })}
        {/* A short row keeps the frames their size. */}
        {Array.from({ length: Math.max(0, cols - shown.length) }, (_, i) => (
          <View key={`pad${i}`} style={{ flex: 1 }} />
        ))}
      </View>}
      <Sheet open={watch !== null} onClose={() => setWatch(null)} title="Watch on">
        {/* Two or three side by side, four as a square. The post's numbers sit under each, only when every platform has them. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {watchLinks.map((l) => (
            <Press
              key={l.platform}
              accessibilityRole="link"
              accessibilityLabel={watchStats && l.stats ? `${l.name}, ${fmt(l.stats.views)} views, ${fmt(l.stats.likes)} likes, ${fmt(l.stats.comments)} comments` : l.name}
              onPress={() => {
                setWatch(null);
                go(l.url);
              }}
              style={[styles.watch, { height: watchStats ? (trio ? 164 : 176) : trio ? 116 : watchLinks.length > 2 ? 124 : 148 }, watchLinks.length > 3 ? styles.watchSmall : null, trio ? { borderRadius: 20, gap: 8 } : null]}
            >
              <SocialMark k={l.platform} size={trio ? 48 : 56} round />
              <Text numberOfLines={1} style={[styles.watchName, trio ? { fontSize: 15, lineHeight: 20 } : null]}>{l.name}</Text>
              {watchStats && l.stats ? (
                <>
                  <Text numberOfLines={1} style={[styles.watchViews, trio ? { fontSize: 14, lineHeight: 18 } : null]}>{fmt(l.stats.views)} views</Text>
                  <View style={[styles.watchRow, trio ? { gap: 3 } : null]}>
                    <Icon name="favorite" size={trio ? 12 : 14} color={color.grey3} />
                    <Text style={[styles.watchStat, trio ? { fontSize: 12, lineHeight: 16 } : null]}>{fmt(l.stats.likes)}</Text>
                    <Icon name="chat_bubble" size={trio ? 12 : 14} color={color.grey3} style={{ marginLeft: trio ? 4 : 8 }} />
                    <Text style={[styles.watchStat, trio ? { fontSize: 12, lineHeight: 16 } : null]}>{fmt(l.stats.comments)}</Text>
                  </View>
                </>
              ) : null}
            </Press>
          ))}
        </View>
      </Sheet>
      <Sheet
        open={stack}
        onClose={() => (deleting ? undefined : asking ? setAsking(null) : setStack(false))}
        title={asking ? 'Delete this draft?' : 'Drafts'}
        footer={
          asking ? (
            <>
              <Button variant="quiet" label="Keep it" disabled={deleting} onPress={() => setAsking(null)} />
              <Button variant="ink" label={deleting ? 'Deleting' : 'Delete'} disabled={deleting} onPress={() => void confirmDelete()} />
            </>
          ) : undefined
        }
      >
        {asking ? (
          // The draft in question, in the same sheet: a second sheet opened over this one as it closed froze the screen.
          <View style={{ alignItems: 'center' }}>
            <View style={{ width: Math.round((SHEET_H * 9) / 16), height: SHEET_H }}>
              <PostTile post={asking} draft height={SHEET_H} onPress={() => undefined} />
            </View>
          </View>
        ) : (
        <View style={{ gap: GAP }}>
          {Array.from({ length: Math.ceil(drafts.length / COLS) }, (_, r) => (
            <View key={r} style={{ flexDirection: 'row', gap: GAP, height: SHEET_H }}>
              {[0, 1, 2].map((c) => {
                const d = drafts[r * COLS + c];
                if (!d) return <View key={c} style={{ flex: 1 }} />;
                const shut = (then: (p: V2Post) => void) => () => {
                  setStack(false);
                  then(d);
                };
                return <PostTile key={d.id} post={d} draft height={SHEET_H} onPress={shut(onPost)} onDiscard={onDelete ? () => setAsking(d) : onDiscard ? shut(onDiscard) : undefined} />;
              })}
            </View>
          ))}
        </View>
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: 22, backgroundColor: color.card, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 34, paddingHorizontal: 2 },
  title: { flexShrink: 1, fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: color.ink },
  count: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  turn: { width: 26, height: 26, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  slot: { flex: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: color.blueTint, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.blueSoft },
  slotLocked: { backgroundColor: color.grey1, borderColor: color.grey2 },
  slotNote: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.blueDeep },
  slotTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.ink },
  plus: { width: 50, height: 50, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.blue },
  rule: { height: StyleSheet.hairlineWidth, marginTop: 10, marginBottom: 14, backgroundColor: color.grey2 },
  due: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 13, borderRadius: radius.pill, backgroundColor: color.blueTint },
  dueText: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.blueDeep },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 20, marginTop: 12, paddingHorizontal: 2 },
  bar: { flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: color.grey2, overflow: 'hidden' },
  barOn: { height: 10, borderRadius: radius.pill, backgroundColor: color.blue },
  barText: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.grey4, fontVariant: ['tabular-nums'] },
  // Level with the plus and the lock beside it: those sit above their label, so the middle of the frame less half of that.
  checkWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 30, alignItems: 'center', justifyContent: 'center' },
  check: { width: 50, height: 50, borderRadius: radius.pill, backgroundColor: color.greenBright, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  watch: { flex: 1, height: 148, borderRadius: 22, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  // Half the row each, less half the gap between them.
  watchSmall: { flexGrow: 0, flexShrink: 0, flexBasis: '48%' },
  watchRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -4 },
  watchStat: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'] },
  watchName: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2, color: color.ink },
  watchViews: { marginTop: -6, fontSize: 15, lineHeight: 19, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] },
  pill: { position: 'absolute', left: 6, bottom: 6, height: 22, paddingHorizontal: 8, borderRadius: radius.pill, backgroundColor: editor.k55, justifyContent: 'center', maxWidth: '85%' },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white },
  discard: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: radius.pill, backgroundColor: editor.k55, alignItems: 'center', justifyContent: 'center' },
});
