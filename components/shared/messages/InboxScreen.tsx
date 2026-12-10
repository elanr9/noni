import { useMemo, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { RefreshControl, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useScrollToTop } from 'expo-router';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, motion, radius, shadow, space, text, tone } from '../../../theme/v2';
import { Avatar, Button, Icon, IconButton, Label, Press, RootTitle, Skeleton, useTabBarInset, type IconName } from '../../v2';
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
  /** A New channel row closes the Channels section; absent for people who cannot make one. */
  onNewChannel?: () => void;
  /** What the private chats that are not with a creator are called. */
  teamLabel?: string;
  /** What the private chats with creators are called. */
  creatorLabel?: string;
  /** The team's section comes before the creators' (the creator side: campaign managers, then direct messages). */
  teamFirst?: boolean;
  /** A last row in the team's section and in the creators' section: one thing to do there. */
  teamAction?: SectionAction;
  creatorAction?: SectionAction;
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

/** The sections the person closed, kept while the app is open so the list comes back as they left it. */
const useClosed = create<{ shut: ReadonlySet<string>; flip: (key: string) => void }>((set) => ({
  shut: new Set(),
  flip: (key) =>
    set((c) => {
      const shut = new Set(c.shut);
      if (!shut.delete(key)) shut.add(key);
      return { shut };
    }),
}));

export type SectionAction = { label: string; icon: IconName; onPress: () => void };

type Thread = { key: string; unread: number; lastAt: string | null } & ({ dm: InboxDm; channel?: undefined } | { channel: InboxChannel; dm?: undefined });

/** Search only earns its row once the list is longer than a glance. */
const SEARCH_FROM = 7;
const AVATAR = 52;

/**
 * Messages tab root. Channels on top, the main campaign chat first; then the private chats, creators
 * before the team. Inside a section: unread first, then newest. Only the list scrolls.
 */
export function InboxScreen({ data, refreshing = false, onRefresh, onOpenReview, onOpenDm, onOpenChannel, onNew, onNewChannel, teamLabel = 'Internal team chats', creatorLabel = 'Creators', teamFirst = false, teamAction, creatorAction, top, untitled = false, error, onRetry, firstRun }: InboxScreenProps) {
  const insets = useSafeAreaInsets();
  const barInset = useTabBarInset();
  const [q, setQ] = useState('');
  const shut = useClosed((c) => c.shut);
  const flip = useClosed((c) => c.flip);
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
  const sections = useMemo(() => {
    const channels = threads.filter((t) => t.channel).sort((a, b) => Number(b.channel?.main ?? false) - Number(a.channel?.main ?? false) || Number(b.channel?.announcements ?? false) - Number(a.channel?.announcements ?? false));
    const newChannel: SectionAction | undefined = !needle && onNewChannel ? { label: 'New channel', icon: 'add', onPress: onNewChannel } : undefined;
    const creators = { key: 'creators', label: creatorLabel, rows: threads.filter((t) => t.dm?.kind === 'creator'), add: needle ? undefined : creatorAction };
    const team = { key: 'team', label: teamLabel, rows: threads.filter((t) => t.dm?.kind === 'team'), add: needle ? undefined : teamAction };
    return [{ key: 'channels', label: 'Campaign channels', rows: channels, add: newChannel }, ...(teamFirst ? [team, creators] : [creators, team])].filter((s) => s.rows.length || s.add);
  }, [threads, needle, onNewChannel, teamLabel, creatorLabel, teamFirst, teamAction, creatorAction]);

  const review = data?.review ?? null;
  const showSearch = all.length >= SEARCH_FROM || q.length > 0;
  const showReview = loaded && review !== null && review.count > 0 && !needle;
  const showFirstRun = !!firstRun && loaded && data.dms.every((d) => d.pinned) && !needle;
  const nothing = loaded && !threads.length && !showReview && !showFirstRun && (!!needle || !onNewChannel);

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
        {loaded && (threads.length || !needle)
          ? sections.map((s, n) => {
              // A closed section keeps only the campaign's main channel, which is always in sight. A search opens everything.
              const closed = !needle && shut.has(s.key);
              const rows = closed ? s.rows.filter((t) => t.channel?.main) : s.rows;
              const add = closed ? undefined : s.add;
              const hidden = closed ? s.rows.filter((t) => !t.channel?.main).reduce((sum, t) => sum + t.unread, 0) : 0;
              return (
              <Animated.View key={s.key} entering={FadeInDown.delay(n * 60).duration(motion.tabInShort)}>
                <Press accessibilityRole="button" accessibilityLabel={s.label} accessibilityState={{ expanded: !closed }} onPress={() => flip(s.key)} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8, marginLeft: 4, marginRight: 4 }}>
                  <Label>{s.label}</Label>
                  {hidden > 0 ? (
                    <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
                      <Text allowFontScaling={false} style={{ fontSize: 11, lineHeight: 18, fontWeight: '700', color: color.white }}>{hidden > 99 ? '99+' : hidden}</Text>
                    </View>
                  ) : null}
                  <View style={{ flex: 1 }} />
                  <Icon name={closed ? 'chevron_right' : 'expand_more'} size={22} color={color.grey3} />
                </Press>
                {rows.length || add ? (
                <View style={{ backgroundColor: color.card, borderRadius: radius.card, marginBottom: space.cardGap, ...shadow.card }}>
                  {rows.map((t, i) => (
                    <ThreadRow key={t.key} thread={t} last={i === rows.length - 1 && !add} onPress={() => (t.dm ? onOpenDm(t.dm) : onOpenChannel(t.channel))} />
                  ))}
                  {add ? (
                    <Press accessibilityRole="button" accessibilityLabel={add.label} onPress={add.onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 14, minHeight: 64 }}>
                      <View style={{ width: AVATAR, height: AVATAR, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name={add.icon} size={24} color={color.blueDeep} />
                      </View>
                      <Text style={[text.row, { marginLeft: 12, color: color.blueDeep }]}>{add.label}</Text>
                    </Press>
                  ) : null}
                </View>
                ) : (
                  <View style={{ height: space.cardGap - 2 }} />
                )}
              </Animated.View>
              );
            })
          : null}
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
      {dm ? <Avatar name={dm.name} photo={dm.photo} tone={dm.tone} size={AVATAR} ring={false} online={dm.online} /> : <Avatar name={channel.name} photo={channel.photo ?? null} tone="blue" size={AVATAR} ring={false} />}
      <View style={{ flex: 1, minWidth: 0, minHeight: 76, marginLeft: 12, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.grey1 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text numberOfLines={1} style={[text.row, { flexShrink: 1 }, unread ? { fontWeight: '700' } : null]}>{row.name}</Text>
            {dm?.tag ? (
              <View style={{ height: 20, paddingHorizontal: 8, borderRadius: radius.pill, backgroundColor: tone[dm.tag.tone].tint, justifyContent: 'center' }}>
                <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, fontWeight: '700', color: tone[dm.tag.tone].text }}>{dm.tag.label}</Text>
              </View>
            ) : null}
          </View>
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

/** Grey disc with a bold "#". Channels wear the company's logo now; kept for the dev previews. */
export function HashDisc({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Text allowFontScaling={false} style={{ fontSize: Math.round(size * 0.42), fontWeight: '700', color: color.ink }}>#</Text>
    </View>
  );
}
