// Home tab shell (ANALYTICS.md 1): no page title. The company pill and a
// settings disc, the Analytics | Posts | Creators underline tabs, then the
// tab's pane. 450ms skeleton on first load.
import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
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
import { CreatorsPane } from './CreatorsPane';
import { FirstPostVeil } from './FirstPostVeil';
import { scopedPosts } from './periods';
import { PostsPane } from './PostsPane';

type Tab = 'analytics' | 'creators' | 'posts';
const TABS: readonly { key: Tab; label: string }[] = [
  { key: 'analytics', label: 'Analytics' },
  { key: 'posts', label: 'Posts' },
  { key: 'creators', label: 'Creators' },
];
const TAB_KEYS = TABS.map((t) => t.key);
const SKELETON_MS = 450;
/** The sample shows every number the tab can hold, whatever is connected yet. */
const SAMPLE_VIEW = { sales: true, signups: true, spend: true };

export interface AnalyticsScreenProps {
  onSettings?: () => void;
  onCreator: (id: string) => void;
  onPost: (id: string) => void;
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

export function AnalyticsScreen({ onSettings, onCreator, onPost, onMessage, onNudge, openTab, refreshing = false, onRefresh, onRetry }: AnalyticsScreenProps) {
  const insets = useSafeAreaInsets();
  const bottomInset = useTabBarInset();
  const [tab, setTab] = useState<Tab>(() => TAB_KEYS.find((k) => k === openTab) ?? 'analytics');
  // A push that names a tab moves an already open screen to it.
  const [asked, setAsked] = useState(openTab);
  if (openTab !== asked) {
    setAsked(openTab);
    const to = TAB_KEYS.find((k) => k === openTab);
    if (to) setTab(to);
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
  // Before the first live post: Analytics runs on sample numbers under a Mock data label, and Posts shows what it will look like, blurred. Never a page of zeros.
  const fresh = live.length === 0;
  const sample = useMemo(() => {
    if (!fresh) return null;
    const s = sampleAnalytics();
    return { ...s, live: scopedPosts(s.posts) };
  }, [fresh]);
  const refresh = onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} colors={[color.blue]} /> : undefined;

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
        <UnderlineTabs items={TABS} value={tab} onChange={setTab} size={17} fill style={{ marginBottom: 14 }} />
      </View>
      <SwipeTabs keys={TAB_KEYS} value={tab} onChange={setTab} style={{ flex: 1 }}>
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
      ) : sample && tab === 'analytics' ? (
        <TabPane k="a0">
          {/* Sample numbers in full, so a new company sees what the tab does; the label stays up the whole time. */}
          <View accessibilityRole="text" style={{ alignSelf: 'center', height: 28, paddingHorizontal: 12, borderRadius: 999, backgroundColor: color.amberTint, justifyContent: 'center', marginBottom: 10 }}>
            <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '700', color: color.amber }}>Mock data until your first post</Text>
          </View>
          <View style={{ flex: 1 }}>
            <AnalyticsPane posts={sample.live} creators={sample.creators} days={sample.days} onPost={() => undefined} onSeeAll={() => setTab('posts')} view={SAMPLE_VIEW} bottomInset={bottomInset} />
          </View>
        </TabPane>
      ) : sample && tab === 'posts' && !posting ? (
        <TabPane k="p0">
          <FirstPostVeil icon="play_circle" title="Your posts land here" bottomInset={bottomInset}>
            <PostsPane posts={sample.live} creators={sample.creators} onPost={() => undefined} bottomInset={bottomInset} />
          </FirstPostVeil>
        </TabPane>
      ) : tab === 'analytics' ? (
        <TabPane k="a">
          <AnalyticsPane posts={live} creators={creators} days={days} onPost={onPost} onSeeAll={() => setTab('posts')} view={view} bottomInset={bottomInset} refreshControl={refresh} />
        </TabPane>
      ) : tab === 'creators' ? (
        <TabPane k="c">
          <CreatorsPane creators={creators} onCreator={onCreator} bottomInset={bottomInset} refreshControl={refresh} />
        </TabPane>
      ) : (
        <TabPane k="p">
          <PostsPane posts={live} all={posts} creators={creators} perDay={perDay} postDays={postDays} onPost={onPost} onCreator={onCreator} onMessage={onMessage} onNudge={onNudge} bottomInset={bottomInset} refreshControl={refresh} />
        </TabPane>
      )}
      </SwipeTabs>
    </View>
  );
}
