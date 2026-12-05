// Creator Home: this week against the campaign's posts a day (WeekGoal: a ring
// a day, then today's posts and the ones still to make), three figures and any
// drafts for the picked campaign, under the profile button, the
// campaign bar and the bell. Payout figures live under Earnings.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Modal, RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useFocusEffect } from 'expo-router';

import { useCampaignAttention } from '../../../lib/campaign-attention';
import { useCompany } from '../../../lib/company-context';
import { DEFAULT_PER_DAY, weekProgress } from '../../../lib/post-progress';
import { dayKey, fmt, money, today } from '../../../lib/v2-format';
import { usePostFrame } from '../../../lib/v2-media';
import { useV2Data, type V2Post } from '../../../lib/v2-posts';
import { color, num, space, stateTone, text } from '../../../theme/v2';
import { inCreatorFilter } from '../../shared';
import { Button, Card, Chip, Icon, Press, Row, Screen, SectionTitle, Sheet, Skeleton, Thumb, useTabBarInset } from '../../v2';
import { toast } from '../../v2/Toast';
import { CreatorBar } from './HomeHeader';
import { DoneScreen } from './campaign/DoneScreen';
import { LoadError } from './LoadError';
import { WeekGoal } from './WeekGoal';

/** Drafts shown at once; more page. */
const DRAFTS = 2;

export interface HomeScreenProps {
  meId: string;
  firstName: string;
  onPost: (p: V2Post) => void;
  /** Throws away an unfinished post; rejects with a message to show. */
  onDiscard?: (p: V2Post) => Promise<void>;
  /** Wallet credits this month in the active company, cents; null while loading or when it failed. */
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
  /** What one video post pays in the picked campaign, cents. */
  postCents?: number | null;
  startDate?: Date | null;
  /** Starts a new post (the empty frames under Today). */
  onCreate?: () => void;
}

function Num({ value, label, tone }: { value: string | number; label: string; tone?: 'amber' }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[num.lg, tone === 'amber' ? { color: color.amber } : null]}>{value}</Text>
      <Text numberOfLines={1} style={text.meta}>{label}</Text>
    </View>
  );
}

function PostRow({ p, last, onPress, onDiscard }: { p: V2Post; last: boolean; onPress: () => void; onDiscard?: () => void }) {
  const frame = usePostFrame(p);
  return (
    <Row last={last} chevron={!onDiscard} onPress={onPress}>
      <Thumb w={40} radius={8} post={{ frame, title: p.title, format: p.format }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={text.row}>{p.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <Chip small tone={stateTone[p.state]} label={p.state === 'Recording' ? 'Draft' : p.state === 'Waiting' ? 'In review' : p.state} />
        </View>
      </View>
      {onDiscard ? (
        <Press accessibilityRole="button" accessibilityLabel={`Discard ${p.title}`} onPress={onDiscard} hitSlop={6} style={{ width: 40, height: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: color.grey1 }}>
          <Icon name="delete" size={20} color={color.grey4} />
        </Press>
      ) : null}
    </Row>
  );
}

export function HomeScreen({ meId, onPost, onDiscard, earnedCents = null, onEarnings, photo = null, onProfile, todos, perDay = DEFAULT_PER_DAY, perDayMax, postDays = null, postCents = null, startDate = null, onCreate }: HomeScreenProps) {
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
  const [draftPage, setDraftPage] = useState(0);
  const draftPages = Math.max(1, Math.ceil(drafts.length / DRAFTS));
  const draftAt = Math.min(draftPage, draftPages - 1);
  const shownDrafts = drafts.slice(draftAt * DRAFTS, draftAt * DRAFTS + DRAFTS);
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
  const posted = mine.filter((p) => p.state === 'Posted').length;
  const waiting = mine.filter((p) => p.state === 'Waiting').length;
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

  return (
    // The list scrolls under the floating tab bar, so the inset rides on the content.
    <Screen>
      <CreatorBar photo={photo} unread={unreadNotifications} onProfile={onProfile} onBell={openNotifications} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: barInset }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.grey4} />}
      >
        {/* The row keeps its height while the figure loads, so nothing below it moves. */}
        <View style={{ flexDirection: 'row', minHeight: fresh ? 0 : 26, marginBottom: fresh ? 0 : 12 }}>
          {earnedCents !== null && earnedCents > 0 ? (
            <Press accessibilityRole="button" accessibilityLabel={`${money(earnedCents)} earned this month. Open earnings`} onPress={onEarnings} disabled={!onEarnings}>
              <Chip tone="green" icon="payments" label={`${money(earnedCents)} this month`} />
            </Press>
          ) : null}
        </View>
        {todos}
        {!loaded ? (
          <>
            <Skeleton h={92} />
            <Skeleton h={76} />
            <Skeleton h={76} />
          </>
        ) : failed ? (
          <LoadError title="Could not load your posts" onRetry={() => void onRetry()} retrying={retrying} />
        ) : fresh ? (
          // A first week: the days and today's empty frames, no figures yet.
          ready ? <WeekGoal posts={mine} perDay={perDay} perDayMax={perDayMax} postDays={postDays} postCents={postCents} start={startDate} onPost={onPost} onCreate={onCreate} /> : null
        ) : (
          <Animated.View entering={FadeIn.duration(220)}>
            <WeekGoal posts={mine} perDay={perDay} perDayMax={perDayMax} postDays={postDays} postCents={postCents} start={startDate} onPost={onPost} onCreate={onCreate} />
            <Card style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
              <Num value={posted} label="posted" />
              <Num value={fmt(mine.reduce((n, p) => n + p.views, 0))} label="views" />
              <Num value={waiting} label="in review" tone="amber" />
            </Card>
            {drafts.length ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <SectionTitle style={{ flex: 1 }}>Drafts</SectionTitle>
                  {draftPages > 1 ? (
                    <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                      <Press accessibilityRole="button" accessibilityLabel="Drafts before" disabled={draftAt === 0} onPress={() => setDraftPage(draftAt - 1)} hitSlop={8} style={{ width: 28, height: 28, borderRadius: 999, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', opacity: draftAt === 0 ? 0.3 : 1 }}>
                        <Icon name="chevron_left" size={20} color={color.ink} />
                      </Press>
                      <Press accessibilityRole="button" accessibilityLabel="More drafts" disabled={draftAt === draftPages - 1} onPress={() => setDraftPage(draftAt + 1)} hitSlop={8} style={{ width: 28, height: 28, borderRadius: 999, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', opacity: draftAt === draftPages - 1 ? 0.3 : 1 }}>
                        <Icon name="chevron_right" size={20} color={color.ink} />
                      </Press>
                    </View>
                  ) : null}
                </View>
                <Card pad={0} style={{ paddingVertical: 4, paddingHorizontal: 16 }}>
                  {shownDrafts.map((p, i) => (
                    <PostRow key={p.id} p={p} last={i === shownDrafts.length - 1} onPress={() => onPost(p)} onDiscard={onDiscard ? () => setDiscard(p) : undefined} />
                  ))}
                </Card>
              </>
            ) : null}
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
