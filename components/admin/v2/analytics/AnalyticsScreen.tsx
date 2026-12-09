// Home tab shell (ANALYTICS.md 1): no page title. The company pill and a
// settings disc, the Dashboard | Creators | Analytics underline tabs, then the
// tab's pane. Dashboard is what waits in Review, the last 30 days at a glance
// and the top posts; Creators is every creator's week of posts, with all posts
// and the calendar on its toggle; Analytics is every number. 450ms skeleton on
// first load.
import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sampleAnalytics } from '../../../../lib/v2-preview-data';
import { isSent } from '../../../../lib/post-progress';
import { useV2Data } from '../../../../lib/v2-posts';
import { color, shadow } from '../../../../theme/v2';
import { ContextRow } from '../../../shared/ContextRow';
import { Icon, Press, Skeleton, SwipeTabs, TabPane, UnderlineTabs, useTabBarInset } from '../../../v2';
import { LoadError } from '../posts/LoadError';
import { useV2Failed } from '../posts/useV2Refresh';
import { useSalesView } from '../useSalesView';
import { AnalyticsPane } from './AnalyticsPane';
import { FirstPostVeil } from './FirstPostVeil';
import { scopedPosts } from './periods';
import { PostsPane } from './PostsPane';
import { ReviewCard, type ReviewLane } from './ReviewCard';

type Tab = 'home' | 'posts' | 'analytics';
const TABS: readonly { key: Tab; label: string }[] = [
  { key: 'home', label: 'Dashboard' },
  { key: 'posts', label: 'Creators' },
  { key: 'analytics', label: 'Analytics' },
];
const TAB_KEYS = TABS.map((t) => t.key);
/** A link or push names a tab; Creators and Posts are one tab now. */
const tabFor = (name?: string): Tab | undefined => (name === 'creators' ? 'posts' : TAB_KEYS.find((k) => k === name));
const SKELETON_MS = 450;

export interface AnalyticsScreenProps {
  onSettings?: () => void;
  onCreator: (id: string) => void;
  onPost: (id: string) => void;
  /** Starts a post: what Top posts offers before there is one. */
  onCreate?: () => void;
  /** Opens Review, on a lane when one was tapped. Without it the Dashboard has no Review card. */
  onReview?: (lane?: ReviewLane) => void;
  /** The company whose Review queue the Dashboard shows. */
  companyId?: string | null;
  /** Opens the manager's messages with a creator. */
  onMessage?: (id: string) => void;
  /** Sends one line to a creator from Posts > Progress. */
  onNudge?: (id: string, body: string) => Promise<void>;
  /** A tab to open on, and to move to when it changes (a push that lands on Posts). */
  openTab?: string;
  /** Pull to refresh on every pane. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Try again after a failed load. */
  onRetry?: () => void;
}

export function AnalyticsScreen({ onSettings, onCreator, onPost, onCreate, onReview, companyId, onMessage, onNudge, openTab, refreshing = false, onRefresh, onRetry }: AnalyticsScreenProps) {
  const insets = useSafeAreaInsets();
  const bottomInset = useTabBarInset();
  const [tab, setTab] = useState<Tab>(() => tabFor(openTab) ?? 'home');
  // See all on the top posts opens the Creators tab on every post; the tab itself opens on Progress.
  const [postsMode, setPostsMode] = useState<'progress' | 'list'>('progress');
  const pickTab = (t: Tab) => {
    setPostsMode('progress');
    setTab(t);
  };
  const seeAll = () => {
    setPostsMode('list');
    setTab('posts');
  };
  // A push that names a tab moves an already open screen to it.
  const [asked, setAsked] = useState(openTab);
  if (openTab !== asked) {
    setAsked(openTab);
    const to = tabFor(openTab);
    if (to) pickTab(to);
  }
  const [ready, setReady] = useState(false);
  const posts = useV2Data((s) => s.posts);
  const creators = useV2Data((s) => s.creators);
  const days = useV2Data((s) => s.days);
  const perDay = useV2Data((s) => s.perDay);
  const postDays = useV2Data((s) => s.postDays);
  // Progress has something to say as soon as one creator can post, live posts or not.
  const posting = useMemo(() => creators.some((c) => c.posting || c.warmupEndsAt) || posts.some(isSent), [creators, posts]);
  const view = useSalesView();
  const loaded = useV2Data((s) => s.loaded);
  // A retry after a failure has nothing to show yet: skeleton, never zeros.
  const empty = useV2Data((s) => s.loading && s.posts.length === 0 && s.creators.length === 0);
  const live = useMemo(() => scopedPosts(posts), [posts]);
  const failed = useV2Failed();
  // Before the first live post: the Dashboard and Analytics show the real numbers (owner 2026-12-08: no mock earnings or posts), with Top posts asking for the first post; the Creators tab shows what it will look like, blurred.
  const fresh = live.length === 0;
  const sample = useMemo(() => {
    if (!fresh) return null;
    const s = sampleAnalytics();
    return { ...s, live: scopedPosts(s.posts) };
  }, [fresh]);
  const refresh = onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} colors={[color.blue]} /> : undefined;

  const review = onReview ? <ReviewCard companyId={companyId} onOpen={onReview} /> : undefined;

  useEffect(() => {
    const t = setTimeout(() => setReady(true), SKELETON_MS);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: 20 }}>
        <ContextRow
          style={{ paddingTop: 8, paddingBottom: 8 }}
          right={
            onSettings ? (
              <Press
                accessibilityRole="button"
                accessibilityLabel="Settings"
                onPress={onSettings}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 999,
                  backgroundColor: color.card,
                  alignItems: 'center',
                  justifyContent: 'center',
                  ...shadow.card,
                }}
              >
                <Icon name="settings" size={20} color={color.ink} />
              </Press>
            ) : undefined
          }
        />
        <UnderlineTabs items={TABS} value={tab} onChange={pickTab} size={17} fill style={{ marginBottom: 14 }} />
      </View>
      <SwipeTabs keys={TAB_KEYS} value={tab} onChange={pickTab} style={{ flex: 1 }}>
      {failed ? (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingBottom: bottomInset + 24,
          }}
          refreshControl={refresh}
        >
          <LoadError onRetry={onRetry ?? onRefresh ?? (() => undefined)} what="analytics" />
        </ScrollView>
      ) : !ready || !loaded || empty ? (
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          <Skeleton h={44} />
          <Skeleton h={290} />
          <Skeleton h={190} />
        </View>
      ) : sample && tab === 'posts' && !posting ? (
        <TabPane k="p0">
          <FirstPostVeil icon="play_circle" title="Your posts land here" bottomInset={bottomInset}>
            <PostsPane posts={sample.live} creators={sample.creators} onPost={() => undefined} bottomInset={bottomInset} />
          </FirstPostVeil>
        </TabPane>
      ) : tab === 'home' ? (
        <TabPane k="h">
          <AnalyticsPane posts={live} creators={creators} days={days} onPost={onPost} onSeeAll={seeAll} view={view} bottomInset={bottomInset} refreshControl={refresh} snapshot onOpen={() => pickTab('analytics')} header={review} first={fresh} onCreate={onCreate} />
        </TabPane>
      ) : tab === 'analytics' ? (
        <TabPane k="a">
          <AnalyticsPane posts={live} creators={creators} days={days} onPost={onPost} onSeeAll={seeAll} view={view} bottomInset={bottomInset} refreshControl={refresh} first={fresh} onCreate={onCreate} />
        </TabPane>
      ) : (
        <TabPane k="p">
          <PostsPane posts={live} all={posts} creators={creators} perDay={perDay} postDays={postDays} onPost={onPost} onCreator={onCreator} onMessage={onMessage} onNudge={onNudge} initialMode={postsMode} bottomInset={bottomInset} refreshControl={refresh} />
        </TabPane>
      )}
      </SwipeTabs>
    </View>
  );
}
