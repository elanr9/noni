import { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, Platform, RefreshControl, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, useScrollToTop } from 'expo-router';
import Animated, { FadeIn, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountCard, ApplicantCard, CreatorQueueCard, MusicCard } from '../../../components/admin/v2/review/ReviewCards';
import { ManagerSetup } from '../../../components/admin/v2/setup/ManagerSetup';
import { InviteCreatorsSheet } from '../../../components/admin/v2/review/InviteCreatorsSheet';
import { LaneEmpty } from '../../../components/admin/v2/review/ReviewStates';
import { ElsewhereStrip } from '../../../components/shared';
import { Icon as LineIcon } from '../../../components/ui/Icon';
import { Chip, Icon, Press, Seg, Sheet, Skeleton, TabPane, useTabBarInset } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { groupByCreator, pendingAccounts, reviewTotal, useReviewQueue } from '../../../lib/admin-review-queue';
import { useCompany } from '../../../lib/company-context';
import { useShowManagerSetup } from '../../../lib/setup';
import { color, motion, radius, shadow, text } from '../../../theme/v2';

type Lane = 'posts' | 'music' | 'accounts' | 'creators';
/** The order everywhere the lanes are listed: posts, applicants, accounts, music last (owner 2026-12-08). */
const LANES: readonly Lane[] = ['posts', 'creators', 'accounts', 'music'];

/** Where a creator gets the app and finds the campaign to apply to. */
const INVITE_LINK = 'https://www.usenoni.app/get';

/** Spec: a short skeleton before content so the list never flashes in half loaded. */
const SKELETON_MS = 500;

function BellButton({ count, onPress }: { count: number; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card }}
    >
      <LineIcon name="bell" size={19} color={color.ink} />
      {count > 0 ? (
        <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 0 2px ${color.bg}` }}>
          <Text style={{ fontSize: 11, lineHeight: 14, fontWeight: '700', color: color.white }}>{count > 99 ? '99+' : count}</Text>
        </View>
      ) : null}
    </Press>
  );
}

/** Wraps a list card: rises in, fades out when approved, neighbours slide up. */
function Item({ children, index }: { children: React.ReactNode; index: number }) {
  return (
    <Animated.View entering={FadeInDown.duration(260).delay(Math.min(index, 6) * 40)} exiting={FadeOut.duration(180)} layout={LinearTransition.duration(240)}>
      {children}
    </Animated.View>
  );
}

/** The first tab: the setup list until setup is done, then Review. */
export default function FirstTab() {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const setup = useShowManagerSetup(profile);
  if (!setup) return <ReviewScreen />;
  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top }}>
      <ManagerSetup />
    </View>
  );
}

function ReviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottom = useTabBarInset();
  const { profile, activeCompany } = useAuth();
  const { openNotifications, unreadNotifications } = useCompany();
  const companyId = profile?.active_company_id;

  const status = useReviewQueue((s) => s.status);
  const posts = useReviewQueue((s) => s.posts);
  const music = useReviewQueue((s) => s.music);
  const accounts = useReviewQueue((s) => s.accounts);
  const applicants = useReviewQueue((s) => s.applicants);
  const avatars = useReviewQueue((s) => s.avatars);
  const queueCompany = useReviewQueue((s) => s.companyId);
  const load = useReviewQueue((s) => s.load);

  // The Dashboard's Review card names the lane it was tapped on.
  const { lane: asked } = useLocalSearchParams<{ lane?: string }>();
  const [lane, setLane] = useState<Lane>(() => LANES.find((l) => l === asked) ?? 'posts');
  const [seen, setSeen] = useState(asked);
  if (asked !== seen) {
    setSeen(asked);
    const to = LANES.find((l) => l === asked);
    if (to) setLane(to);
  }
  const [refreshing, setRefreshing] = useState(false);
  const [held, setHeld] = useState(true);
  // Invite creators, from the Applicants lane: a text from the manager's own phone, or the invite email.
  const [invite, setInvite] = useState<'pick' | 'email' | null>(null);
  const inviteByText = async () => {
    setInvite(null);
    const body = `Hey! Come create for ${activeCompany?.name ?? 'our campaign'} on Noni. Get the app and apply here: ${INVITE_LINK}`;
    try {
      // iOS takes the body after "&", Android after "?".
      await Linking.openURL(`sms:${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`);
    } catch {
      toast.error('Could not open Messages');
    }
  };
  const inviteByEmail = () => {
    // iOS shows one sheet at a time: the email sheet opens once this one has closed.
    setInvite(null);
    setTimeout(() => setInvite('email'), motion.sheet + 80);
  };

  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);

  useFocusEffect(
    useCallback(() => {
      if (!companyId) return;
      const ready = useReviewQueue.getState().companyId === companyId && useReviewQueue.getState().status === 'ready';
      void load(companyId, { quiet: ready });
      if (ready) {
        setHeld(false);
        return;
      }
      setHeld(true);
      const t = setTimeout(() => setHeld(false), SKELETON_MS);
      return () => clearTimeout(t);
    }, [companyId, load]),
  );

  const onRefresh = useCallback(async () => {
    if (!companyId) return;
    setRefreshing(true);
    await load(companyId, { quiet: true });
    setRefreshing(false);
  }, [companyId, load]);

  const groups = useMemo(() => groupByCreator(posts, avatars), [posts, avatars]);
  const pending = pendingAccounts(accounts);
  const total = reviewTotal({ posts, music, accounts, applicants });
  const loading = queueCompany !== companyId || status === 'idle' || (status === 'loading' && !refreshing) || held;
  const failed = status === 'error';
  // Nothing in any lane: the page says so in the middle, under the four tabs.
  const caughtUp = !loading && !failed && posts.length === 0 && music.length === 0 && accounts.length === 0 && applicants.length === 0;

  const openPost = (id: string, creatorId?: string) =>
    router.push({ pathname: '/(admin)/review/[id]', params: creatorId ? { id, creator: creatorId } : { id } });
  const openCreator = (creatorId: string) => router.push({ pathname: '/(admin)/review/creator/[creatorId]', params: { creatorId } });

  const body = () => {
    if (loading && !failed) {
      return [0, 1, 2, 3].map((i) => <Skeleton key={i} h={76} />);
    }
    if (failed && total === 0) {
      return <LaneEmpty icon="cloud_off" title="Could not load" action="Retry" actionIcon="refresh" onAction={() => companyId && void load(companyId)} />;
    }
    if (lane === 'posts') {
      if (groups.length === 0) {
        return <LaneEmpty icon="check_circle" title="Nothing to review" action="Open Briefs" onAction={() => router.push('/(admin)/(tabs)/briefs')} />;
      }
      return groups.map((g, i) => (
        <Item key={g.creatorId} index={i}>
          <CreatorQueueCard group={g} onPress={() => openCreator(g.creatorId)} onPost={(id) => openPost(id, g.creatorId)} />
        </Item>
      ));
    }
    if (lane === 'music') {
      if (music.length === 0) {
        return <LaneEmpty icon="music_note" title="No songs waiting" action="Open Briefs" onAction={() => router.push('/(admin)/(tabs)/briefs')} />;
      }
      return music.map((m, i) => (
        <Item key={m.assignment.id} index={i}>
          <MusicCard item={m} photo={avatars[m.assignment.creator_id] ?? null} onPress={() => router.push({ pathname: '/(admin)/music/[id]', params: { id: m.assignment.id } })} />
        </Item>
      ));
    }
    if (lane === 'creators') {
      if (applicants.length === 0) {
        return <LaneEmpty icon="group" title="No applicants waiting" action="Invite creators" actionIcon="add" onAction={() => setInvite('pick')} />;
      }
      return applicants.map((c, i) => (
        <Item key={c.application_id ?? c.creator_id} index={i}>
          <ApplicantCard creator={c} photo={avatars[c.creator_id] ?? null} onPress={() => router.push({ pathname: '/(admin)/review/applicant/[creatorId]', params: { creatorId: c.creator_id } })} />
        </Item>
      ));
    }
    if (accounts.length === 0) {
      return <LaneEmpty icon="person" title="No accounts waiting" action="Open Creators" onAction={() => router.push('/(admin)/creators')} />;
    }
    return accounts.map((a, i) => (
      <Item key={a.id} index={i}>
        <AccountCard account={a} photo={avatars[a.creator_id] ?? null} onPress={() => router.push({ pathname: '/(admin)/account-approval/[accountId]', params: { accountId: a.id } })} />
      </Item>
    ));
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top }}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: bottom }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.grey3} />}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 14, paddingBottom: 8 }}>
          <Text style={text.title}>Review</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {loading || total === 0 ? null : <Chip icon="schedule" label={`${total} waiting`} />}
            <BellButton count={unreadNotifications} onPress={openNotifications} />
          </View>
        </View>
        <ElsewhereStrip style={{ marginTop: 4, marginBottom: 4 }} />
        <Seg<Lane>
          style={{ marginTop: 8, marginBottom: 16 }}
          value={lane}
          onChange={setLane}
          options={[
            // A lane with nothing waiting shows no badge.
            { key: 'posts', label: 'Posts', count: loading ? undefined : posts.length || undefined, tone: 'blue' },
            { key: 'creators', label: 'Applicants', count: loading ? undefined : applicants.length || undefined, tone: 'green' },
            { key: 'accounts', label: 'Accounts', count: loading ? undefined : pending.length || undefined, tone: 'amber' },
            { key: 'music', label: 'Music', count: loading ? undefined : music.length || undefined, tone: 'purple' },
          ]}
        />
        {failed && total > 0 ? (
          <Press accessibilityRole="button" onPress={() => companyId && void load(companyId)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginBottom: 12, borderRadius: radius.option, backgroundColor: color.pinkTint }}>
            <Text style={[text.meta, { flex: 1, color: color.pink }]}>Could not refresh. Showing the last list. Tap to retry.</Text>
          </Press>
        ) : null}
        {lane === 'creators' && !loading && applicants.length > 0 ? (
          <Press accessibilityRole="button" accessibilityLabel="Invite creators" onPress={() => setInvite('pick')} hitSlop={8} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, marginTop: -6, marginBottom: 8, paddingHorizontal: 2 }}>
            <Icon name="add" size={18} weight={700} color={color.blueDeep} />
            <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>Invite creators</Text>
          </Press>
        ) : null}
        {caughtUp ? (
          <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 }}>
            <View style={{ width: 96, height: 96, borderRadius: radius.pill, backgroundColor: color.greenTint, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 64, height: 64, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="check" size={38} weight={700} color={color.white} style={{ width: 42, height: 42, lineHeight: 42 }} />
              </View>
            </View>
            <Text style={{ marginTop: 20, textAlign: 'center', fontSize: 28, lineHeight: 33, fontWeight: '800', letterSpacing: -0.7, color: color.ink }}>{"You're all caught up!"}</Text>
            {/* Inviting belongs to Applicants: the button shows on that tab only, and its room is kept on the others so nothing shifts. */}
            <View style={{ height: 48, marginTop: 24 }}>
              {lane === 'creators' ? (
                <Press accessibilityRole="button" accessibilityLabel="Invite creators" onPress={() => setInvite('pick')} style={{ height: 48, paddingLeft: 16, paddingRight: 22, borderRadius: radius.pill, backgroundColor: color.blue, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Icon name="add" size={22} weight={700} color={color.white} />
                  <Text style={{ fontSize: 16, lineHeight: 21, fontWeight: '800', color: color.white }}>Invite creators</Text>
                </Press>
              ) : null}
            </View>
          </Animated.View>
        ) : (
          <TabPane k={loading ? 'loading' : lane}>{body()}</TabPane>
        )}
      </ScrollView>
      <Sheet open={invite === 'pick'} onClose={() => setInvite(null)} title="Invite creators">
        <View style={{ flexDirection: 'row', gap: 12, paddingBottom: 6 }}>
          {(
            [
              { label: 'Text', icon: 'chat_bubble', onPress: () => void inviteByText() },
              { label: 'Email', icon: 'mail', onPress: inviteByEmail },
            ] as const
          ).map((o) => (
            <Press key={o.label} accessibilityRole="button" accessibilityLabel={`Invite by ${o.label.toLowerCase()}`} onPress={o.onPress} style={{ flex: 1, height: 116, borderRadius: 22, paddingTop: 16, paddingHorizontal: 18, gap: 12, backgroundColor: color.grey1 }}>
              <View style={{ width: 48, height: 48, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={o.icon} size={26} color={color.blueDeep} />
              </View>
              <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>{o.label}</Text>
            </Press>
          ))}
        </View>
      </Sheet>
      <InviteCreatorsSheet open={invite === 'email'} companyId={companyId ?? undefined} onClose={() => setInvite(null)} onSent={() => companyId && void load(companyId, { quiet: true })} />
    </View>
  );
}
