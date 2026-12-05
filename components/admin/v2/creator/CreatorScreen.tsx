// Creator profile: a pinned header (avatar beside the three figures, name and
// handle under it) and three tabs. Posts is a profile grid of everything they
// made, views on each tile. Analytics is the company Analytics pane narrowed
// to this creator. Activity is week by week, a ring a day against the posts a
// day the campaign asks for.
import { useMemo, useState, type ReactElement } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View, type RefreshControlProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AnalyticsDay } from '../../../../lib/analytics-api';
import { DEFAULT_TERMS, type MarketCreator } from '../../../../lib/marketplace';
import { isSent } from '../../../../lib/post-progress';
import { dayKey, fmt, today } from '../../../../lib/v2-format';
import { creatorById, platformStats, useV2Data, type V2Post } from '../../../../lib/v2-posts';
import { color } from '../../../../theme/v2';
import { Avatar, FilterButton, Icon, Press, Screen, Seg, Sheet, Skeleton, SwipeTabs, UnderlineTabs } from '../../../v2';
import { AnalyticsPane } from '../analytics/AnalyticsPane';
import { LoadError, StateCard } from '../posts/LoadError';
import { useV2Failed } from '../posts/useV2Refresh';
import { useSalesView } from '../useSalesView';
import { CreatorAbout } from './CreatorAbout';
import { CreatorActivity } from './CreatorActivity';
import { PostGrid } from './PostGrid';

type Page = 'posts' | 'analytics' | 'activity' | 'about';
const PAGES: { key: Page; label: string }[] = [
  { key: 'posts', label: 'Posts' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'activity', label: 'Activity' },
];
const ABOUT: { key: Page; label: string } = { key: 'about', label: 'About' };

type Sort = 'new' | 'old' | 'views';
const SORTS: readonly { key: Sort; label: string }[] = [
  { key: 'new', label: 'Newest' },
  { key: 'old', label: 'Oldest' },
  { key: 'views', label: 'Most views' },
];

export interface CreatorScreenProps {
  id: string;
  /** Admin: the Message word in the header. */
  onMessage?: () => void;
  /** Creator app: the settings disc in the header. */
  onSettings?: () => void;
  /** Tab root: no back chevron, bottom clear of the tab bar. */
  tabRoot?: boolean;
  onPost: (p: V2Post) => void;
  /** Posts a day the campaign asks for; the campaign default when not given. */
  postsPerDay?: number;
  /** Their resume as the company sees it: adds the About tab. undefined while it loads, null when there is none. */
  resume?: MarketCreator | null;
  /** The About tab is on (the company side). */
  about?: boolean;
  /** Pull to refresh. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Try again after a failed load. */
  onRetry?: () => void;
}

function Figure({ v, label }: { v: string | number; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={styles.figure}>{v}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/**
 * The day feed the Analytics pane reads, for one creator: each live post puts
 * its views and sales on the day it went out.
 */
function creatorDays(posts: V2Post[]): AnalyticsDay[] {
  const m = new Map<string, AnalyticsDay>();
  for (const p of posts) {
    const k = dayKey(p.date);
    const d = m.get(k) ?? {
      day: k,
      views: 0,
      instagramViews: 0,
      signups: 0,
      salesCents: 0,
      codedSignups: 0,
      codedSalesCents: 0,
      postIds: [],
    };
    d.views += p.views;
    d.instagramViews = (d.instagramViews ?? 0) + p.instagram.views;
    d.signups += p.signups;
    d.salesCents += p.salesCents;
    d.postIds.push(p.id);
    m.set(k, d);
  }
  return [...m.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

const NO_MONEY = { sales: false };

export function CreatorScreen({ id, onMessage, onSettings, tabRoot = false, onPost, postsPerDay = DEFAULT_TERMS.posts_per_day_min, resume, about = false, refreshing = false, onRefresh, onRetry }: CreatorScreenProps) {
  const insets = useSafeAreaInsets();
  const posts = useV2Data((s) => s.posts);
  const creators = useV2Data((s) => s.creators);
  const loaded = useV2Data((s) => s.loaded);
  const loading = useV2Data((s) => s.loading);
  const failed = useV2Failed();
  // One creator's page shows views and their pay only: no sale or sign up is put on a creator's posts.
  const { spend } = useSalesView();
  const money = useMemo(() => ({ sales: false, spend }), [spend]);
  const refresh: ReactElement<RefreshControlProps> | undefined = onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} colors={[color.blue]} /> : undefined;
  const [page, setPage] = useState<Page>('posts');
  const [sort, setSort] = useState<Sort>('new');
  const [sorting, setSorting] = useState(false);

  const now = today();
  const c = creatorById(creators, id);
  // Everything they made, newest first, never a day still to come.
  const mine = useMemo(() => posts.filter((p) => p.creatorId === id && p.state !== 'Open' && p.date <= now).sort((a, b) => b.date.getTime() - a.date.getTime()), [posts, id, now]);
  const grid = useMemo(() => {
    if (sort === 'views') return mine.slice().sort((a, b) => b.views - a.views);
    return sort === 'old' ? mine.slice().reverse() : mine;
  }, [mine, sort]);
  const tabKeys = (about ? [...PAGES, ABOUT] : PAGES).map((t) => t.key);
  const campaignDays = useV2Data((st) => st.postDays);
  const live = useMemo(() => mine.filter((p) => p.state === 'Posted'), [mine]);
  // Progress counts a post from the day it was sent, in review or live (the same count as Posts > Progress).
  const sent = useMemo(() => mine.filter(isSent), [mine]);
  const days = useMemo(() => creatorDays(live), [live]);
  const views = live.reduce((n, p) => n + p.views, 0);
  const likes = live.reduce((n, p) => n + platformStats(p, 'all').likes, 0);
  const bottom = tabRoot ? 12 : insets.bottom + 16;

  const right = onSettings ? (
    <Press
      accessibilityRole="button"
      accessibilityLabel="Settings"
      onPress={onSettings}
      style={{
        width: 36,
        height: 36,
        borderRadius: 999,
        backgroundColor: color.grey2,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 8,
      }}
    >
      <Icon name="settings" size={20} color={color.ink} />
    </Press>
  ) : onMessage ? (
    <Press accessibilityRole="button" accessibilityLabel="Message" onPress={onMessage} style={styles.message}>
      <Icon name="chat_bubble" size={16} color={color.blueDeep} />
      <Text style={styles.messageText}>Message</Text>
    </Press>
  ) : undefined;
  const header = tabRoot ? (
    <View
      style={{
        height: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingRight: 12,
      }}
    >
      {right}
    </View>
  ) : null;

  if (failed || (!tabRoot && loaded && !loading && !c)) {
    return (
      <Screen back={!tabRoot} tabRoot={tabRoot} right={c ? right : undefined}>
        {header}
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 2,
            paddingBottom: insets.bottom + 40,
          }}
          refreshControl={refresh}
        >
          {failed ? <LoadError onRetry={onRetry ?? onRefresh ?? (() => undefined)} what="this creator" /> : <StateCard icon="person" title="Creator not found" />}
        </ScrollView>
      </Screen>
    );
  }

  if (!loaded || (loading && !c && !tabRoot)) {
    return (
      <Screen back={!tabRoot} tabRoot={tabRoot} right={right}>
        {header}
        <View style={{ paddingHorizontal: 20, paddingTop: 2, gap: 18 }}>
          <Skeleton h={60} />
          <Skeleton h={46} />
          <Skeleton h={94} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen back={!tabRoot} tabRoot={tabRoot} right={right}>
      {header}
      {/* One swipe area for the whole page: a sideways swipe anywhere moves to the next or previous tab. */}
      <SwipeTabs keys={tabKeys} value={page} onChange={setPage} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: 20, paddingTop: 2 }}>
          <View style={styles.who}>
            <Avatar name={c?.name} photo={c?.photo} tone={c?.tone ?? 'grey'} size={64} ring={false} />
            <View style={styles.figures}>
              <Figure v={live.length} label="posts" />
              <Figure v={fmt(views)} label="views" />
              <Figure v={fmt(likes)} label="likes" />
            </View>
          </View>
          <View style={styles.names}>
            <Text numberOfLines={1} style={styles.name}>
              {c?.name ?? 'Creator'}
            </Text>
            {c?.handle ? (
              <Text numberOfLines={1} style={styles.handle}>
                {c.handle}
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <UnderlineTabs items={about ? [...PAGES, ABOUT] : PAGES} value={page} onChange={setPage} style={{ flex: 1 }} />
            {page === 'posts' ? <FilterButton size={38} active={sort === 'new' ? 0 : 1} onPress={() => setSorting(true)} /> : null}
          </View>
        </View>
        <View style={{ flex: 1 }}>
          {page === 'analytics' ? (
            <AnalyticsPane
              posts={live}
              days={days}
              view={tabRoot ? NO_MONEY : money}
              onPost={(pid) => {
                const p = mine.find((x) => x.id === pid);
                if (p) onPost(p);
              }}
              onSeeAll={() => setPage('posts')}
              bottomInset={bottom}
              refreshControl={refresh}
            />
          ) : page === 'about' ? (
            <CreatorAbout resume={resume} bottomInset={bottom} refreshControl={refresh} />
          ) : page === 'activity' ? (
            <CreatorActivity posts={sent} perDay={Math.max(1, c?.perDay ?? postsPerDay)} postDays={c?.postDays ?? campaignDays} now={now} onPost={onPost} bottomInset={bottom} refreshControl={refresh} />
          ) : (
            <PostGrid posts={grid} onPost={onPost} empty="No posts yet" bottomInset={bottom} refreshControl={refresh} />
          )}
        </View>
      </SwipeTabs>
      <Sheet open={sorting} onClose={() => setSorting(false)} title="Sort">
        <Seg options={SORTS} value={sort} onChange={setSort} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  message: {
    height: 36,
    paddingHorizontal: 14,
    marginRight: 12,
    borderRadius: 999,
    backgroundColor: color.blueTint,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    color: color.blueDeep,
  },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 2,
  },
  figures: { flex: 1, flexDirection: 'row' },
  names: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: 2,
    paddingTop: 10,
    paddingBottom: 12,
  },
  name: {
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: color.ink,
  },
  handle: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '500',
    color: color.grey4,
  },
  figure: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
  figureLabel: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '500',
    color: color.grey4,
  },
});
