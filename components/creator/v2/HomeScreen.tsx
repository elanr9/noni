// Creator Home, one screen that never scrolls: what this week has earned and
// the views it got, then the week against the campaign's posts a day (WeekGoal:
// a ring a day, then today's posts, drafts and the frames still to fill), then
// what to make next (Inspiration: the campaign's top posts and its briefs),
// under the profile button, the campaign bar and the bell.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useFocusEffect } from 'expo-router';

import type { Brief } from '../../../lib/brief-library';
import { useLibStore } from '../../../lib/brief-library-api';
import { useCampaignAttention } from '../../../lib/campaign-attention';
import { useCompany } from '../../../lib/company-context';
import { briefPicks, topPosts } from '../../../lib/inspiration';
import { DEFAULT_PER_DAY, weekProgress } from '../../../lib/post-progress';
import { addDays, dayKey, fmt, money, sunday, today } from '../../../lib/v2-format';
import { useV2Data, type V2Post } from '../../../lib/v2-posts';
import { color, radius, shadow, space, text } from '../../../theme/v2';
import { scopedPosts, viewsBetween, viewsByDay } from '../../admin/v2/analytics/periods';
import { inCreatorFilter } from '../../shared';
import { Button, Icon, Press, Screen, Sheet, Skeleton, useTabBarInset, type IconName } from '../../v2';
import { toast } from '../../v2/Toast';
import { CreatorBar } from './HomeHeader';
import { DoneScreen } from './campaign/DoneScreen';
import { daysFromPosts } from './EarningsScreen';
import { Inspiration, type InspirationTab } from './Inspiration';
import { LoadError } from './LoadError';
import { WeekGoal } from './WeekGoal';

/** The week card without its frames, and the inspiration card without what is under its title row. */
const WEEK_CHROME = 168;
const INSPO_CHROME = 64;
/** The two figures above the week. */
const STATS_H = 56;

/** One of the week's two figures: small, and a tap away from Earnings. */
function Stat({ icon, tint, fg, value, label, onPress }: { icon: IconName; tint: string; fg: string; value: string; label: string; onPress?: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${value}, ${label}. Open earnings`} onPress={onPress} disabled={!onPress} style={styles.stat}>
      <View style={[styles.statIcon, { backgroundColor: tint }]}>
        <Icon name={icon} size={17} weight={700} color={fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.statValue}>{value}</Text>
        <Text numberOfLines={1} style={styles.statLabel}>{label}</Text>
      </View>
    </Press>
  );
}

export interface HomeScreenProps {
  meId: string;
  firstName: string;
  onPost: (p: V2Post) => void;
  /** Throws away an unfinished post; rejects with a message to show. */
  onDiscard?: (p: V2Post) => Promise<void>;
  /** Wallet credits this week in the active company, cents; null while loading or when it failed. */
  earnedCents?: number | null;
  onEarnings?: () => void;
  /** The creator's photo, top left: it opens their profile. */
  photo?: string | null;
  onProfile?: () => void;
  /** What each campaign still needs from the creator, above the posts. */
  todos?: ReactNode;
  /** Posts a day the picked campaign asks for, and the first day they are due. */
  perDay?: number;
  perDayMax?: number;
  /** Weekdays posts are due on, 0 Sunday to 6 Saturday; every day when absent. */
  postDays?: number[] | null;
  startDate?: Date | null;
  /** Starts a new post (the empty frames under Today). */
  onCreate?: () => void;
  /** Watch one of the campaign's top posts. */
  onWatch?: (p: V2Post) => void;
  /** Start a post from a brief. */
  onBrief?: (b: Brief) => void;
  onAllBriefs?: () => void;
  /** Which of top posts and briefs shows first. */
  inspirationTab?: InspirationTab;
}

export function HomeScreen({ meId, onPost, onDiscard, earnedCents = null, onEarnings, photo = null, onProfile, todos, perDay = DEFAULT_PER_DAY, perDayMax, postDays = null, startDate = null, onCreate, onWatch, onBrief, onAllBriefs, inspirationTab }: HomeScreenProps) {
  const { openNotifications, unreadNotifications, creatorFilter } = useCompany();
  const posts = useV2Data((s) => s.posts);
  const loaded = useV2Data((s) => s.loaded);
  const error = useV2Data((s) => s.error);
  const companyId = useV2Data((s) => s.companyId);
  const load = useV2Data((s) => s.load);
  const barInset = useTabBarInset();
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const mine = useMemo(() => posts.filter((p) => p.creatorId === meId && inCreatorFilter(creatorFilter, p.companyId)), [posts, meId, creatorFilter]);
  // Unfinished posts stay up top until they are sent or discarded, whatever week they started.
  const drafts = useMemo(() => mine.filter((p) => p.state === 'Recording').sort((a, b) => b.date.getTime() - a.date.getTime()), [mine]);
  // Today's posts are all in: the done screen, once a day for each campaign.
  const todayCell = useMemo(() => weekProgress(mine, { perDay, days: postDays, start: startDate }).today, [mine, perDay, postDays, startDate]);
  // A day the campaign does not post on has nothing to finish.
  const goalMet = loaded && !!todayCell && todayCell.target > 0 && todayCell.count >= todayCell.target;
  const [goalHit, setGoalHit] = useState(false);
  useEffect(() => {
    if (!goalMet) return;
    const key = `goal-hit:${meId}:${creatorFilter}:${dayKey(today())}`;
    let live = true;
    void AsyncStorage.getItem(key)
      .then((seen) => {
        if (seen || !live) return;
        setGoalHit(true);
        return AsyncStorage.setItem(key, '1');
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [goalMet, meId, creatorFilter]);
  const [discard, setDiscard] = useState<V2Post | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const confirmDiscard = async () => {
    if (!discard || !onDiscard) return;
    setDiscarding(true);
    try {
      await onDiscard(discard);
      setDiscard(null);
      toast.success('Post discarded');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not discard this post');
    } finally {
      setDiscarding(false);
    }
  };
  // A campaign just joined has no posts: no row of zeros, only what is left to do, then the way to a first post.
  const fresh = mine.length === 0;
  const ready = useCampaignAttention((s) => s.setup[creatorFilter]?.complete === true);
  // What to make next: the campaign's most viewed posts this week, anyone's, and its briefs.
  const campaign = useMemo(() => posts.filter((p) => inCreatorFilter(creatorFilter, p.companyId)), [posts, creatorFilter]);
  const top = useMemo(() => topPosts(campaign), [campaign]);
  const library = useLibStore((s) => s.briefs);
  const picks = useMemo(() => briefPicks(library, campaign, meId), [library, campaign, meId]);
  const failed = loaded && !!error && posts.length === 0;

  const refetch = useCallback(async () => {
    if (!companyId || companyId === 'preview') return;
    await load(companyId, true);
  }, [companyId, load]);

  // Coming back to Home picks up posts sent or reviewed since; the figures stay on screen meanwhile.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void refetch();
    }, [refetch]),
  );

  // A failed refresh keeps the last posts on screen and says so.
  const shownBefore = useRef(false);
  useEffect(() => {
    if (loaded && posts.length > 0) shownBefore.current = true;
  }, [loaded, posts.length]);
  useEffect(() => {
    if (error && shownBefore.current) toast.error('Could not refresh your posts', { label: 'Retry', onPress: () => void refetch() });
  }, [error, refetch]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  };
  const onRetry = async () => {
    setRetrying(true);
    await refetch();
    setRetrying(false);
  };

  // Views the creator's live posts gained since Sunday, counted the way Earnings counts its Week.
  const weekViews = useMemo(() => {
    const from = sunday(today());
    return viewsBetween(viewsByDay(daysFromPosts(scopedPosts(mine))), from, addDays(from, 7));
  }, [mine]);
  // A campaign just joined shows its week once its setup is done.
  const showWeek = !fresh || ready;
  const hasInspo = top.length > 0 || picks.length > 0;
  // The cards share the room the screen has: frames and rows grow on a tall phone and shrink on a short one, so nothing scrolls.
  // The room is the screen's own (the list's height less the tab bar and anything above the cards), never the cards', which would grow with them.
  const [viewH, setViewH] = useState(0);
  const [todosH, setTodosH] = useState(0);
  const room = viewH ? Math.max(0, viewH - barInset - (todos ? todosH : 0)) : 0;
  const spare = room - (showWeek ? STATS_H + space.cardGap + WEEK_CHROME + space.cardGap : 0) - INSPO_CHROME;
  const todayH = !room || !showWeek ? undefined : hasInspo ? Math.round(Math.max(88, Math.min(200, spare * 0.45))) : 200;
  const bodyH = room ? Math.round(Math.max(52, spare - (todayH ?? 0))) : undefined;

  return (
    <Screen>
      <CreatorBar photo={photo} unread={unreadNotifications} onProfile={onProfile} onBell={openNotifications} />
      {/* Everything fits the screen; the scroll view is only there for pull to refresh. */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        onLayout={(e) => setViewH(e.nativeEvent.layout.height)}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingBottom: barInset }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.grey4} />}
      >
        {todos ? <View onLayout={(e) => setTodosH(e.nativeEvent.layout.height)}>{todos}</View> : null}
        {!loaded ? (
          <>
            <Skeleton h={STATS_H} />
            <Skeleton h={300} />
            <Skeleton h={200} />
          </>
        ) : failed ? (
          <LoadError title="Could not load your posts" onRetry={() => void onRetry()} retrying={retrying} />
        ) : (
          <Animated.View entering={FadeIn.duration(220)} style={{ gap: space.cardGap }}>
            {showWeek ? (
              <>
                <View style={{ flexDirection: 'row', gap: space.cardGap, height: STATS_H }}>
                  <Stat icon="payments" tint={color.greenTint} fg={color.green} value={money(earnedCents ?? 0)} label="Earned this week" onPress={onEarnings} />
                  <Stat icon="play_arrow" tint={color.blueTint} fg={color.blue} value={fmt(weekViews)} label="Views this week" onPress={onEarnings} />
                </View>
                <WeekGoal tileH={todayH} posts={mine} drafts={drafts} perDay={perDay} perDayMax={perDayMax} postDays={postDays} start={startDate} onPost={onPost} onDiscard={onDiscard ? setDiscard : undefined} onCreate={onCreate} />
              </>
            ) : null}
            <Inspiration bodyH={bodyH} initialTab={inspirationTab} top={top} briefs={picks} onPost={(p) => (onWatch ?? onPost)(p)} onBrief={(b) => onBrief?.(b)} onAllBriefs={onAllBriefs} />
          </Animated.View>
        )}
      </ScrollView>
      <Modal visible={goalHit} animationType="fade" statusBarTranslucent onRequestClose={() => setGoalHit(false)}>
        {goalHit ? <DoneScreen title="Today's posts done!" onDone={() => setGoalHit(false)} /> : null}
      </Modal>
      <Sheet
        open={discard !== null}
        onClose={() => (discarding ? undefined : setDiscard(null))}
        title="Discard this draft?"
        footer={
          <>
            <Button variant="quiet" label="Keep it" disabled={discarding} onPress={() => setDiscard(null)} />
            <Button variant="ink" label={discarding ? 'Discarding' : 'Discard'} disabled={discarding} onPress={() => void confirmDiscard()} />
          </>
        }
      >
        <Text style={[text.body, { color: color.grey4 }]}>{discard ? `"${discard.title}" and its clips are deleted. This cannot be undone.` : ''}</Text>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stat: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 18, backgroundColor: color.card, ...shadow.card },
  statIcon: { width: 30, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 18, lineHeight: 22, fontWeight: '800', letterSpacing: -0.3, color: color.ink, fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, lineHeight: 15, fontWeight: '600', color: color.grey4 },
});
