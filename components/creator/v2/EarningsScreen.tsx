// Earnings tab, one screen that never scrolls. On top the wallet: the balance
// that is theirs, with Cash out (or Connect bank while there is none). Under
// it the creator's own views as a tool to learn from: range pills, views as
// bars with a dot for each post that went live, what works best for them, and
// the top posts of the span picked. Every number is real: before a first live
// post the views are zeros (owner 2026-12-08: no mock numbers) and Top posts
// says to make the first post.
import { useMemo, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { AnalyticsDay } from '../../../lib/analytics-api';
import { bankOffered, CashOutError, payoutSetupLabel, type PayoutSummary } from '../../../lib/payouts-api';
import { addDays, dayKey, fmt, money, shortDate, sunday, today } from '../../../lib/v2-format';
import type { V2Post } from '../../../lib/v2-posts';
import { color, radius, shadow, space, tone as tones } from '../../../theme/v2';
import { chartPoints, firstDate, gainedBetween, periodFor, postsBetween, scopedPosts, viewsBetween, viewsByDay, type ChartPoint, type Range } from '../../admin/v2/analytics/periods';
import { Button, Chip, Icon, PillTabs, Press, Screen, Sheet, Skeleton, TabPane, tap } from '../../v2';
import { toast } from '../../v2/Toast';
import { DoneScreen } from './campaign/DoneScreen';
import { CreatorBar } from './HomeHeader';
import { PostTile } from './Trending';
import { LoadError } from './LoadError';
import { ViewsBars } from './ViewsBars';

/** All first: what a creator has made in total is what they open this tab for. */
const RANGES: readonly { key: Range; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'week', label: 'Week' },
  { key: 'last', label: 'Last week' },
  { key: 'month', label: 'Month' },
];

/** Under a dollar waits for the Sunday payout. */
const MIN_CASH_OUT = 100;
const POSTS_H = 112;
/** View all: two rows of three a page, so the sheet never scrolls. */
const ALL_H = 150;
const ALL_PAGE = 6;

export interface EarningsScreenProps {
  /** Every post of this creator; the pane scopes to live ones. */
  posts: V2Post[];
  loaded: boolean;
  summary: PayoutSummary | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** The posts failed to load and nothing is on screen: shows Retry in place of the pane. */
  failed?: boolean;
  onRetry?: () => void;
  onPost: (p: V2Post) => void;
  /** Payout history. */
  onPayouts: () => void;
  /** Opens bank setup. */
  onBank?: () => void;
  /** Sends the balance to the bank; resolves with the cents sent, rejects with a CashOutError. */
  onCashOut?: () => Promise<number>;
  /** Starts a post: what Top posts offers before the first one. */
  onCreate?: () => void;
}

/**
 * Views per day from the creator's own posts: the views each post gained that day, where the day by
 * day record exists; a post without one counts whole on the day it went live.
 */
export function daysFromPosts(posts: V2Post[]): AnalyticsDay[] {
  const m = new Map<string, AnalyticsDay>();
  const at = (day: string) => {
    let d = m.get(day);
    if (!d) {
      d = { day, views: 0, signups: 0, salesCents: 0, codedSignups: 0, codedSalesCents: 0, postIds: [] as string[] };
      m.set(day, d);
    }
    return d;
  };
  for (const p of posts) {
    at(dayKey(p.date)).postIds.push(p.id);
    if (p.daily) for (const day in p.daily) at(day).views += p.daily[day].views;
    else at(dayKey(p.date)).views += p.views;
  }
  return [...m.values()].sort((x, y) => x.day.localeCompare(y.day));
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

/** Past this many weeks, All time is drawn a month a bar. */
const ALL_WEEKS = 12;

/** All time a week a bar while it is short (two bars of months say nothing), a month a bar after. */
function allPoints(since: Date, byDay: Map<string, number>, now = today()): ChartPoint[] | null {
  const first = sunday(since);
  const weeks = Math.floor((sunday(now).getTime() - first.getTime()) / (7 * 864e5)) + 1;
  if (weeks > ALL_WEEKS) return null;
  return Array.from({ length: Math.max(weeks, 4) }, (_, i) => {
    // Fewer than four weeks in: the bars still start four weeks back, so one week is not one fat bar.
    const from = addDays(first, (i - Math.max(0, 4 - weeks)) * 7);
    const to = addDays(from, 7);
    return { top: '', bottom: `${from.getMonth() + 1}/${from.getDate()}`, name: `week of ${shortDate(from)}`, from, to, future: false, v: viewsBetween(byDay, from, to) };
  });
}

/** What has worked best for this creator: the post type and the weekday with the most views a post, once there is something to compare. */
export function worksBest(live: V2Post[]): string[] {
  const avg = (groups: Map<string, number[]>) =>
    [...groups.entries()]
      .filter(([, v]) => v.length >= 2)
      .map(([k, v]) => [k, v.reduce((n, x) => n + x, 0) / v.length] as const)
      .sort((x, y) => y[1] - x[1]);
  const types = new Map<string, number[]>();
  const days = new Map<string, number[]>();
  for (const p of live) {
    if (p.type) types.set(p.type, [...(types.get(p.type) ?? []), p.views]);
    const d = WEEKDAYS[p.date.getDay()];
    days.set(d, [...(days.get(d) ?? []), p.views]);
  }
  const out: string[] = [];
  const t = avg(types);
  if (t.length >= 2 && t[0][1] > 0) out.push(t[0][0]);
  const d = avg(days);
  if (d.length >= 2 && d[0][1] > 0) out.push(d[0][0]);
  return out;
}

function Step({ dir, on, onPress }: { dir: 'left' | 'right'; on: boolean; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={dir === 'left' ? 'Earlier' : 'Later'} disabled={!on} haptic={false} hitSlop={6} onPress={onPress} style={[styles.step, { opacity: on ? 1 : 0.35 }]}>
      <Icon name={dir === 'left' ? 'chevron_left' : 'chevron_right'} size={18} color={color.blueDeep} />
    </Press>
  );
}

export function EarningsScreen({ posts, loaded, summary, refreshing = false, onRefresh, failed = false, onRetry, onPost, onPayouts, onBank, onCashOut, onCreate }: EarningsScreenProps) {
  // A short phone has no room for the tall card: the balance and its button share one row there.
  const short = useWindowDimensions().height < 700;
  const [range, setRange] = useState<Range>('all');
  const [off, setOff] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const [page, setPage] = useState(0);
  // The room the pane has. The pane is given exactly this height: sized by flex inside the scroll view it could only
  // grow (the chart draws its bars from its own height), so a line added to the wallet pushed Top posts off the screen.
  const [room, setRoom] = useState(0);

  const mine = useMemo(() => scopedPosts(posts), [posts]);
  // Nothing live yet: the numbers stay real, and Top posts asks for the first post.
  const first = loaded && !failed && mine.length === 0;
  const live = mine;
  const days = useMemo(() => daysFromPosts(live), [live]);
  const byDay = useMemo(() => viewsByDay(days), [days]);
  const since = useMemo(() => firstDate(days, live), [days, live]);
  const period = periodFor(range, off, since);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const points = useMemo(() => (range === 'all' ? allPoints(since, byDay) : null) ?? chartPoints(range, period, byDay), [range, off, since, byDay]);
  const labels = points.map((pt) => (range === 'all' ? pt.bottom : pt.top));
  const posted = useMemo(() => points.map((pt) => postsBetween(live, pt.from, pt.to).length), [points, live]);
  const best = useMemo(() => worksBest(live), [live]);
  const selPt = sel != null ? (points[sel] ?? null) : null;
  const periodKey = `${range}:${off}`;
  const from = selPt?.from ?? period.from;
  const to = selPt?.to ?? period.to;
  const views = viewsBetween(byDay, from, to);
  // Posts ranked by the views they gained in the span, whenever they went live.
  const ranked = useMemo(
    () =>
      live
        .map((post) => ({ post, views: range === 'all' && !selPt ? post.views : gainedBetween(post, from, to).views }))
        .filter((t) => t.views > 0)
        .sort((x, y) => y.views - x.views),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, range, periodKey, sel],
  );
  const top = ranked.slice(0, 3);
  const pages = Math.max(1, Math.ceil(ranked.length / ALL_PAGE));
  const at = Math.min(page, pages - 1);
  const shown = ranked.slice(at * ALL_PAGE, at * ALL_PAGE + ALL_PAGE);
  // Against the same number of days one period back, so a week in progress is not set against a whole one.
  const now = today();
  const elapsed = Math.max(1, Math.round((Math.min(period.to.getTime(), addDays(now, 1).getTime()) - period.from.getTime()) / 864e5));
  const span = Math.round((period.to.getTime() - period.from.getTime()) / 864e5);
  const before = range === 'all' ? 0 : viewsBetween(byDay, addDays(period.from, -span), addDays(period.from, -span + elapsed));
  const delta = !selPt && before > 0 ? Math.round(((viewsBetween(byDay, period.from, period.to) - before) / before) * 100) : null;

  const pickRange = (r: Range) => {
    setRange(r);
    setOff(0);
    setSel(null);
  };
  const step = (d: number) => {
    tap();
    setOff(off + d);
    setSel(null);
  };

  const wallet = summary?.wallet;
  const ready = !!wallet?.payout_ready;
  const available = wallet?.available_cents ?? 0;
  const canCash = ready && available >= MIN_CASH_OUT && !!onCashOut;
  const dollars = Math.floor(Math.max(0, available) / 100).toLocaleString('en-US');
  const cents = String(Math.max(0, Math.round(available)) % 100).padStart(2, '0');
  // Everything they have made: what is here, what is on its way and what was already paid out.
  const total = available + (wallet?.pending_cents ?? 0) + (summary?.paidCents ?? 0);
  const confirm = async () => {
    if (!onCashOut || sending) return;
    setSending(true);
    try {
      const cents = await onCashOut();
      setAsking(false);
      setSent(cents);
    } catch (e) {
      setAsking(false);
      if (e instanceof CashOutError && e.code === 'no_bank' && onBank) onBank();
      else toast.error(e instanceof Error && e.message ? e.message : 'Cash out is down. Try again soon.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen tabRoot>
      <CreatorBar />
      {/* Everything fits the screen; the scroll view is only there for pull to refresh. */}
      <ScrollView
        style={{ flex: 1 }}
        onLayout={(e) => setRoom(Math.floor(e.nativeEvent.layout.height))}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen }}
        showsVerticalScrollIndicator={false}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} /> : undefined}
      >
        {!loaded ? (
          <>
            <Skeleton h={196} />
            <Skeleton h={44} />
            <Skeleton h={240} />
          </>
        ) : failed ? (
          <LoadError title="Could not load your earnings" onRetry={() => (onRetry ?? onRefresh)?.()} retrying={refreshing} />
        ) : (
          <Animated.View entering={FadeIn.duration(220)} style={[{ gap: space.cardGap, overflow: 'hidden' }, room ? { height: room } : { flex: 1 }]}>
            {/* The wallet: the balance big on a clean white card, what they have earned in total under it, and one wide button to take it. */}
            <View style={[styles.wallet, short ? styles.walletShort : null]}>
              <Press accessibilityRole="button" accessibilityLabel={`Balance ${money(available)}, ${money(total)} earned in total. Open payouts`} onPress={onPayouts} scaleTo={0.99} style={short ? { flex: 1, minWidth: 0 } : null}>
                <View style={{ flexDirection: 'row', alignItems: 'center', display: short ? 'none' : 'flex' }}>
                  <Text style={styles.walletLabel}>Balance</Text>
                  <View style={{ flex: 1 }} />
                  <Text style={styles.walletLink}>Payouts</Text>
                  <Icon name="chevron_right" size={18} color={color.blueDeep} />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 2 }}>
                  <Text style={styles.balanceSign}>$</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.balance, short ? { fontSize: 40, lineHeight: 44, letterSpacing: -1.4 } : null]}>{dollars}</Text>
                  <Text style={styles.balanceCents}>{`.${cents}`}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Total earned</Text>
                  <Text numberOfLines={1} style={styles.totalValue}>{money(total)}</Text>
                </View>
              </Press>
              {!summary ? null : !ready && !bankOffered(payoutSetupLabel(summary.wallet) === 'Setting up', available) ? (
                // Too little to need a bank yet: no button, only when one comes (the owner's line, 2026-12-09).
                <Text style={styles.bankLater}>Once your balance reaches $10 you can connect your bank</Text>
              ) : ready ? (
                <Press accessibilityRole="button" accessibilityLabel="Cash out" accessibilityState={{ disabled: !canCash }} disabled={!canCash} onPress={() => setAsking(true)} style={[styles.walletButton, short ? styles.walletButtonShort : null, { opacity: canCash ? 1 : 0.45 }]}>
                  <Text style={styles.walletButtonText}>Cash out</Text>
                </Press>
              ) : (
                <Press accessibilityRole="button" accessibilityLabel={payoutSetupLabel(summary.wallet) === 'Setting up' ? 'Finish bank setup' : 'Connect bank'} onPress={onBank} style={[styles.walletButton, short ? styles.walletButtonShort : null]}>
                  <Text style={styles.walletButtonText}>{payoutSetupLabel(summary.wallet) === 'Setting up' ? 'Finish setup' : 'Connect bank'}</Text>
                </Press>
              )}
            </View>

            <PillTabs items={RANGES} value={range} onChange={pickRange} />

            <View style={[styles.card, { flex: 1, minHeight: 0 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <TabPane k={`${periodKey}:${sel}`} duration={200} style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={styles.views}>{fmt(views)}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 22 }}>
                    <Text numberOfLines={1} style={styles.viewsLabel}>{selPt ? `views ${selPt.name}` : 'views'}</Text>
                    {delta != null && delta !== 0 ? <Chip small tone={delta > 0 ? 'green' : 'grey'} icon={delta > 0 ? 'trending_up' : undefined} label={`${delta > 0 ? '' : '-'}${Math.abs(delta)}%`} /> : null}
                  </View>
                </TabPane>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32 }}>
                  {range !== 'all' ? <Step dir="left" on={period.canBack} onPress={() => step(-1)} /> : null}
                  <Text numberOfLines={1} style={styles.dates}>{period.dates}</Text>
                  {range !== 'all' ? <Step dir="right" on={period.canFwd} onPress={() => step(1)} /> : null}
                </View>
              </View>
              <TabPane k={periodKey} style={{ marginTop: 4 }}>
                <ViewsBars points={points} labels={labels} posted={posted} sel={sel} onSel={setSel} />
              </TabPane>
              {best.length ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
                  <Text style={styles.bestLabel}>Works best</Text>
                  {best.map((b) => (
                    <Chip key={b} small tone="blue" label={b} />
                  ))}
                </View>
              ) : null}
            </View>

            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 10, paddingHorizontal: 2 }}>
                <Text style={styles.title}>Top posts</Text>
                <Text numberOfLines={1} style={[styles.dates, { flex: 1 }]}>{selPt ? selPt.name : ''}</Text>
                {ranked.length > top.length ? (
                  <Press
                    accessibilityRole="button"
                    accessibilityLabel="View all posts"
                    hitSlop={10}
                    onPress={() => {
                      setPage(0);
                      setAll(true);
                    }}
                  >
                    <Text style={styles.viewAll}>View all</Text>
                  </Press>
                ) : null}
              </View>
              <TabPane k={`${sel}:${periodKey}`} duration={200} style={{ flexGrow: 0, flexDirection: 'row', gap: 8, height: POSTS_H }}>
                {top.length ? (
                  <>
                    {top.map((t, i) => (
                      <PostTile key={t.post.id} t={t} rank={i + 1} height={POSTS_H} caption={false} onPress={() => onPost(t.post)} />
                    ))}
                    {Array.from({ length: 3 - top.length }, (_, i) => (
                      <View key={`pad${i}`} style={{ flex: 1 }} />
                    ))}
                  </>
                ) : first ? (
                  // Nothing posted yet: one plus, and it starts the post.
                  <Press accessibilityRole="button" accessibilityLabel="Make your first post" disabled={!onCreate} onPress={onCreate} style={styles.firstPost}>
                    <View style={styles.firstPlus}>
                      <Icon name="add" size={26} weight={700} color={color.white} style={{ width: 30, height: 30, lineHeight: 30 }} />
                    </View>
                    <Text style={styles.firstTitle}>Make your first post</Text>
                  </Press>
                ) : (
                  <View style={{ flex: 1, borderRadius: 14, backgroundColor: tones.blue.tint, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.blueDeep }}>{selPt ? 'No posts in this span' : period.emptyTop}</Text>
                  </View>
                )}
              </TabPane>
            </View>
          </Animated.View>
        )}
      </ScrollView>

      <Sheet open={asking} onClose={() => (sending ? undefined : setAsking(false))} footer={<Button label={sending ? 'Sending' : `Cash out ${money(available)}`} disabled={sending} onPress={() => void confirm()} />}>
        <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: 4, gap: 14 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 60, lineHeight: 68, fontWeight: '800', letterSpacing: -2.4, color: color.ink, fontVariant: ['tabular-nums'] }}>{money(available)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: color.greenTint }}>
            <Icon name="account_balance" size={18} color={color.green} />
            <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.green }}>To your bank</Text>
          </View>
        </View>
      </Sheet>
      <Sheet open={all} onClose={() => setAll(false)} title="Top posts">
        <View style={{ gap: 8 }}>
          {[0, 1].map((r) => (
            <View key={r} style={{ flexDirection: 'row', gap: 8, height: ALL_H }}>
              {[0, 1, 2].map((c) => {
                const i = r * 3 + c;
                const t = shown[i];
                return t ? (
                  <PostTile
                    key={t.post.id}
                    t={t}
                    rank={at * ALL_PAGE + i + 1}
                    height={ALL_H}
                    caption={false}
                    onPress={() => {
                      setAll(false);
                      onPost(t.post);
                    }}
                  />
                ) : (
                  <View key={`pad${i}`} style={{ flex: 1 }} />
                );
              })}
            </View>
          ))}
          {pages > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, height: 36 }}>
              <Step dir="left" on={at > 0} onPress={() => { tap(); setPage(at - 1); }} />
              <Text style={[styles.dates, { fontVariant: ['tabular-nums'] }]}>{`${at + 1} / ${pages}`}</Text>
              <Step dir="right" on={at < pages - 1} onPress={() => { tap(); setPage(at + 1); }} />
            </View>
          ) : null}
        </View>
      </Sheet>
      <Modal visible={sent !== null} animationType="fade" statusBarTranslucent onRequestClose={() => setSent(null)}>
        {sent !== null ? (
          <DoneScreen
            title={`${money(sent)} cashed out!`}
            onDone={() => {
              setSent(null);
              onRefresh?.();
            }}
          />
        ) : null}
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wallet: { borderRadius: 24, backgroundColor: color.card, paddingTop: 16, paddingHorizontal: 18, paddingBottom: 16, ...shadow.card },
  walletShort: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, paddingBottom: 10, paddingRight: 12 },
  walletButtonShort: { marginTop: 0, height: 44, paddingHorizontal: 16 },
  walletLabel: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.grey4 },
  walletLink: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.blueDeep },
  balanceSign: { marginTop: 7, marginRight: 2, fontSize: 28, lineHeight: 32, fontWeight: '800', color: color.grey3 },
  balance: { flexShrink: 1, fontSize: 60, lineHeight: 64, fontWeight: '800', letterSpacing: -2.4, color: color.ink, fontVariant: ['tabular-nums'] },
  balanceCents: { marginTop: 7, marginLeft: 2, fontSize: 28, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: color.grey3, fontVariant: ['tabular-nums'] },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  totalLabel: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 },
  totalValue: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  walletButton: { marginTop: 14, height: 50, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  bankLater: { marginTop: 12, fontSize: 14, lineHeight: 19, fontWeight: '600', color: color.grey4 },
  walletButtonText: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2, color: color.white },
  firstPost: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 16, backgroundColor: color.blueTint },
  firstPlus: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  firstTitle: { fontSize: 16, lineHeight: 21, fontWeight: '800', letterSpacing: -0.2, color: color.ink },
  card: { padding: 14, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  views: { fontSize: 34, lineHeight: 38, fontWeight: '800', letterSpacing: -1, color: color.ink, fontVariant: ['tabular-nums'], paddingHorizontal: 2 },
  viewsLabel: { fontSize: 14, lineHeight: 18, fontWeight: '600', color: color.grey4, paddingHorizontal: 2 },
  viewAll: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: color.blueDeep },
  dates: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: color.grey4 },
  step: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
  bestLabel: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: color.grey4, paddingHorizontal: 2 },
});
