import { useMemo, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useScrollToTop } from 'expo-router';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, motion, radius, shadow, space, text } from '../../../theme/v2';
import { Avatar, Button, Icon, IconButton, Press, RootTitle, Skeleton, useTabBarInset } from '../../v2';
import { inboxAt, type InboxChannel, type InboxData, type InboxDm } from './model';

export interface InboxScreenProps {
  /** Null while the first load runs: skeletons. */
  data: InboxData | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  onOpenReview?: () => void;
  onOpenDm: (dm: InboxDm) => void;
  onOpenChannel: (c: InboxChannel) => void;
  /** The pencil in the header; hidden when absent. */
  onNew?: () => void;
  /** Above the title: the company switcher row. */
  top?: ReactNode;
  /** The creator tabs open on the campaign bar, with no title under it. */
  untitled?: boolean;
  /** The first load failed: Retry in place of skeletons. */
  error?: boolean;
  onRetry?: () => void;
  /** Shown instead of "No messages yet" when there are no threads at all. */
  firstRun?: ReactNode;
}

type Thread = { key: string; unread: number; lastAt: string | null } & ({ dm: InboxDm; channel?: undefined } | { channel: InboxChannel; dm?: undefined });

/** Search only earns its row once the list is longer than a glance. */
const SEARCH_FROM = 7;
const AVATAR = 52;

/** Messages tab root: one list of every thread, unread first, then newest. Only the list scrolls. */
export function InboxScreen({ data, refreshing = false, onRefresh, onOpenReview, onOpenDm, onOpenChannel, onNew, top, untitled = false, error, onRetry, firstRun }: InboxScreenProps) {
  const insets = useSafeAreaInsets();
  const barInset = useTabBarInset();
  const [q, setQ] = useState('');
  const loaded = data !== null;
  const needle = q.trim().toLowerCase();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);

  const all = useMemo<Thread[]>(() => {
    if (!data) return [];
    const list: Thread[] = [
      ...data.dms.map((dm): Thread => ({ key: `d:${dm.id}`, unread: dm.unread, lastAt: dm.lastAt, dm })),
      ...data.channels.map((channel): Thread => ({ key: `c:${channel.id}`, unread: channel.unread, lastAt: channel.lastAt, channel })),
    ];
    return list.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
  }, [data]);
  const threads = useMemo(() => (needle ? all.filter((t) => (t.dm ?? t.channel).name.toLowerCase().includes(needle)) : all), [all, needle]);

  const review = data?.review ?? null;
  const showSearch = all.length >= SEARCH_FROM || q.length > 0;
  const showReview = loaded && review !== null && review.count > 0 && !needle;
  const showFirstRun = !!firstRun && loaded && data.dms.length === 0 && !needle;
  const nothing = loaded && !threads.length && !showReview && !showFirstRun;

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.screen }}>
        {top}
        {untitled ? null : <RootTitle title="Messages" right={onNew ? <IconButton name="edit" label="New message" onPress={onNew} /> : undefined} />}
        {showSearch ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 14, paddingRight: 6, marginBottom: 12, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card }}>
            <Icon name="search" size={20} color={color.grey3} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search"
              placeholderTextColor={color.grey3}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={{ flex: 1, height: 44, padding: 0, fontSize: 16, color: color.ink }}
            />
            {q ? (
              <Press accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQ('')} style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={18} color={color.grey4} />
              </Press>
            ) : null}
          </View>
        ) : null}
      </View>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: barInset, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} /> : undefined}
      >
        {!loaded && error ? (
          <Animated.View entering={FadeIn.duration(motion.tabIn)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
            <Icon name="cloud_off" size={32} color={color.grey3} />
            <Text style={text.row}>Could not load messages</Text>
            {onRetry ? <Button pill variant="secondary" icon="refresh" label="Try again" onPress={onRetry} /> : null}
          </Animated.View>
        ) : null}
        {!loaded && !error ? <Skeleton h={72 * 4} /> : null}
        {showReview && review ? (
          <Press
            accessibilityRole="button"
            accessibilityLabel={`${review.count} posts to review`}
            onPress={onOpenReview}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, paddingLeft: 16, paddingRight: 10, marginBottom: space.cardGap, borderRadius: radius.card, backgroundColor: color.blue }}
          >
            <Icon name="inbox" size={22} color={color.white} />
            <Text numberOfLines={1} style={[text.row, { flex: 1, color: color.white }]}>{`${review.count} ${review.count === 1 ? 'post' : 'posts'} to review`}</Text>
            <Icon name="chevron_right" size={22} color={color.white} />
          </Press>
        ) : null}
        {showFirstRun ? firstRun : null}
        {threads.length ? (
          <View style={{ backgroundColor: color.card, borderRadius: radius.card, marginBottom: space.cardGap, ...shadow.card }}>
            {threads.map((t, i) => (
              <Animated.View key={t.key} entering={FadeInDown.delay(Math.min(i, 8) * 30).duration(motion.tabInShort)}>
                <ThreadRow thread={t} last={i === threads.length - 1} onPress={() => (t.dm ? onOpenDm(t.dm) : onOpenChannel(t.channel))} />
              </Animated.View>
            ))}
          </View>
        ) : null}
        {nothing ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[text.row, { color: color.grey3 }]}>{needle ? 'No results' : 'No messages yet'}</Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** One thread: avatar, name over the last message, time over the unread count. The divider starts at the text. */
function ThreadRow({ thread, last, onPress }: { thread: Thread; last: boolean; onPress: () => void }) {
  const { dm, channel } = thread;
  const row = dm ?? channel;
  const unread = thread.unread > 0;
  return (
    <Press accessibilityRole="button" accessibilityLabel={unread ? `${row.name}, ${thread.unread} unread` : row.name} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 14 }}>
      {dm ? <Avatar name={dm.name} photo={dm.photo} tone={dm.tone} size={AVATAR} ring={false} online={dm.online} /> : <HashDisc size={AVATAR} />}
      <View style={{ flex: 1, minWidth: 0, minHeight: 76, marginLeft: 12, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.grey1 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={[text.row, unread ? { fontWeight: '700' } : null]}>{row.name}</Text>
          {row.last ? <Text numberOfLines={1} style={[text.body, { color: unread ? color.ink : color.grey4, fontWeight: unread ? '500' : '400' }]}>{row.last}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Text style={[text.meta, unread ? { color: color.blue, fontWeight: '600' } : null]}>{inboxAt(thread.lastAt)}</Text>
          {unread ? (
            <View style={{ minWidth: 22, height: 22, paddingHorizontal: 7, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
              <Text allowFontScaling={false} style={{ fontSize: 13, lineHeight: 22, fontWeight: '700', color: color.white, textAlign: 'center' }}>{thread.unread > 99 ? '99+' : thread.unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Press>
  );
}

/** Grey disc with a bold "#": a channel's avatar. */
export function HashDisc({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Text allowFontScaling={false} style={{ fontSize: Math.round(size * 0.42), fontWeight: '700', color: color.ink }}>#</Text>
    </View>
  );
}
