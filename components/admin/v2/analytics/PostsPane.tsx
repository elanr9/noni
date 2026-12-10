// Creators pane (creators and their posts in one). It opens on Progress: who is sending their posts a day this week
// (ProgressPane). The toggle also has every post as a grid and by calendar day.
// For those two: one header row, with what is showing on the left (the post count
// over its views; in calendar mode the month over both) and the grid / calendar
// toggle and filter button together on the right; in calendar mode the week
// card; then every matching post as a three across grid.
// The grid is a virtual list, so a company with thousands of posts scrolls the
// same as one with ten. Filter sheet: sort, format, and a creator list that
// searches once it is long. A tap in the sheet answers at once: the grid
// behind it redraws after, off the tap's own frame.
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { FlatList, Text, TextInput, View, useWindowDimensions, type RefreshControlProps } from 'react-native';
import { useScrollToTop } from 'expo-router';

import { DEFAULT_PER_DAY, teamDay, teamProgress, teamWeek } from '../../../../lib/post-progress';
import { fmt, MONTHS, sameDay, today } from '../../../../lib/v2-format';
import { BRIEF_TYPES, type BriefType } from '../../../../lib/brief-library';
import { creatorFor, type V2Creator, type V2Post } from '../../../../lib/v2-posts';
import { color, radius, text } from '../../../../theme/v2';
import { Avatar, Button, FilterButton, Icon, IconToggle, Label, Press, Seg, Sheet } from '../../../v2';
import { GridTile } from '../creator/PostGrid';
import { HOT_VIEWS, WeekCard, weekDays } from '../posts/WeekCard';
import { ScoutEntry } from '../scout/ScoutEntry';
import { ProgressPane } from './ProgressPane';

const weekArrow = { width: 26, height: 26, borderRadius: 999, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' } as const;

type Mode = 'progress' | 'list' | 'cal';
/** How far back Progress pages, in weeks. */
type Sort = 'views' | 'new' | 'old';
type Format = 'All' | BriefType;

const SORTS: readonly { key: Sort; label: string }[] = [
  { key: 'views', label: 'Most views' },
  { key: 'new', label: 'Newest' },
  { key: 'old', label: 'Oldest' },
];
const FORMATS: readonly Format[] = ['All', ...BRIEF_TYPES];

const COLS = 3;
const GAP = 6;
const SIDE = 20;
/** The creator list gets a search field past this many creators. */
const SEARCH_FROM = 8;

export interface PostsPaneProps {
  posts: V2Post[];
  /** Every post, sent or not: Progress counts the ones still in review too. Defaults to `posts`. */
  all?: V2Post[];
  creators: V2Creator[];
  /** Posts a day the campaign asks for, and the weekdays it asks on. */
  perDay?: number;
  postDays?: readonly number[];
  onPost: (id: string) => void;
  onCreator?: (id: string) => void;
  onMessage?: (id: string) => void;
  onNudge?: (id: string, body: string) => Promise<void>;
  /** What it opens on: Progress unless a See all asked for every post. */
  initialMode?: 'progress' | 'list';
  bottomInset: number;
  refreshControl?: ReactElement<RefreshControlProps>;
  /** With a company, the header carries the way into Scout: finding creators outside Noni. */
  companyId?: string | null;
}

/** A creator in the filter sheet: one tap picks them; the picked one carries a blue check. */
const Choice = memo(function Choice({ c, n, on, onPick }: { c: V2Creator; n: number; on: boolean; onPick: (id: string) => void }) {
  return (
    <Press accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onPick(c.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
      <Avatar name={c.name} photo={c.photo} tone={c.tone} size={36} ring={false} />
      <Text numberOfLines={1} style={[text.row, { flex: 1, color: on ? color.blueDeep : color.ink }]}>{c.name}</Text>
      <Text style={text.meta}>{n}</Text>
      <View style={{ width: 22 }}>{on ? <Icon name="check" size={22} weight={700} color={color.blue} /> : null}</View>
    </Press>
  );
});

/** One format in the filter sheet. */
const FormatPill = memo(function FormatPill({ format, on, onPick }: { format: Format; on: boolean; onPick: (f: Format) => void }) {
  return (
    <Press accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onPick(format)} style={{ height: 40, paddingHorizontal: 16, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: on ? color.blue : color.grey1 }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: on ? '700' : '600', color: on ? color.white : color.ink }}>{format}</Text>
    </Press>
  );
});

export function PostsPane({ posts, all, creators, perDay = DEFAULT_PER_DAY, postDays, onPost, onCreator, onMessage, onNudge, initialMode = 'progress', bottomInset, refreshControl, companyId }: PostsPaneProps) {
  const listRef = useRef<FlatList<V2Post>>(null);
  useScrollToTop(listRef);
  const { width: screen } = useWindowDimensions();
  const tile = Math.floor((screen - SIDE * 2 - GAP * (COLS - 1)) / COLS);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [pWeek, setPWeek] = useState(0);
  const [week, setWeek] = useState(0);
  const [day, setDay] = useState<Date | null>(null);
  const [filt, setFilt] = useState(false);
  const [creatorId, setCreatorId] = useState<string | null>(null);
  const [format, setFormat] = useState<Format>('All');
  const [sort, setSort] = useState<Sort>('views');
  const [q, setQ] = useState('');

  const active = (creatorId ? 1 : 0) + (format !== 'All' ? 1 : 0) + (sort !== 'views' ? 1 : 0);
  const filtered = useMemo(() => posts.filter((p) => (!creatorId || p.creatorId === creatorId) && (format === 'All' || p.type === format)), [posts, creatorId, format]);
  const days = useMemo(() => weekDays(week), [week]);
  const postsOn = (d: Date) => filtered.filter((p) => sameDay(p.date, d));
  const list = useMemo(() => {
    const on = (d: Date) => filtered.filter((p) => sameDay(p.date, d));
    return (mode === 'cal' ? (day ? on(day) : days.flatMap(on)) : filtered)
      .slice()
      .sort((a, b) => (sort === 'views' ? b.views - a.views : sort === 'new' ? b.date.getTime() - a.date.getTime() : a.date.getTime() - b.date.getTime()));
  }, [filtered, mode, day, days, sort]);
  const views = useMemo(() => list.reduce((n, p) => n + p.views, 0), [list]);

  // The grid is the heavy part: it follows the filters a beat behind, so the tap itself never waits on it.
  const grid = useDeferredValue(list);
  const tagged = useDeferredValue(!creatorId);
  const byId = useMemo(() => new Map(creators.map((c) => [c.id, c])), [creators]);
  const open = useRef(onPost);
  useEffect(() => {
    open.current = onPost;
  }, [onPost]);
  const openPost = useCallback((id: string) => open.current(id), []);
  const renderItem = useCallback(
    ({ item }: { item: V2Post }) => <GridTile p={item} width={tile} corner={12} creator={tagged ? ((item.creatorId ? byId.get(item.creatorId) : undefined) ?? creatorFor([], item)) : undefined} onPost={openPost} />,
    [tile, tagged, byId, openPost],
  );
  const pickCreator = useCallback((id: string) => setCreatorId((cur) => (cur === id ? null : id)), []);

  /** Creators with their post counts, most posts first. */
  const roster = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of posts) if (p.creatorId) count.set(p.creatorId, (count.get(p.creatorId) ?? 0) + 1);
    return creators.map((c) => ({ c, n: count.get(c.id) ?? 0 })).sort((a, b) => b.n - a.n || a.c.name.localeCompare(b.c.name));
  }, [posts, creators]);
  const needle = q.trim().toLowerCase();
  const shownRoster = useMemo(() => (needle ? roster.filter((r) => r.c.name.toLowerCase().includes(needle)) : roster), [roster, needle]);

  // A new set of posts starts from the top.
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [grid]);

  // Progress: each creator's week, and the team's count for the header.
  const rows = useMemo(() => teamProgress(creators, all ?? posts, { perDay, days: postDays, week: pWeek }), [creators, all, posts, perDay, postDays, pWeek]);
  const team = useMemo(() => {
    const t = pWeek === 0 ? teamDay(rows, today().getDay()) : null;
    if (t && t.target > 0) return `${t.count} of ${t.target} today`;
    const w = teamWeek(rows);
    return w.target > 0 ? `${w.done} of ${w.target} posts` : '';
  }, [rows, pWeek]);
  // Weeks count from the company's first one: the week its first creator started or first post was made. Nothing comes before Week 1.
  const minWeek = useMemo(() => {
    let first: Date | null = null;
    for (const c of creators) if (c.startDate && (!first || c.startDate < first)) first = c.startDate;
    for (const p of all ?? posts) if (!first || p.date < first) first = p.date;
    if (!first) return 0;
    const weeks = Math.round((weekDays(0)[0].getTime() - weekDays(0, first)[0].getTime()) / (7 * 86_400_000));
    return -Math.max(0, weeks);
  }, [creators, all, posts]);
  const stepWeek = (step: number) => setPWeek((w) => Math.min(0, Math.max(minWeek, w + step)));

  const monthOf = day ?? days[3];
  const count = `${list.length.toLocaleString('en-US')} ${list.length === 1 ? 'post' : 'posts'}`;
  const empty = mode === 'cal' ? (day ? 'No posts this day' : 'No posts this week') : 'No posts';
  const closeFilters = () => {
    setFilt(false);
    setQ('');
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: SIDE }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 2, marginBottom: 12 }}>
          {mode === 'progress' ? (
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: color.ink }}>
                  {`Week ${Math.max(pWeek, minWeek) - minWeek + 1}`}
                </Text>
                <Press accessibilityRole="button" accessibilityLabel="Week before" disabled={pWeek <= minWeek} onPress={() => stepWeek(-1)} hitSlop={8} style={[weekArrow, pWeek <= minWeek ? { opacity: 0.3 } : null]}>
                  <Icon name="chevron_left" size={18} color={color.ink} />
                </Press>
                <Press accessibilityRole="button" accessibilityLabel="Week after" disabled={pWeek >= 0} onPress={() => stepWeek(1)} hitSlop={8} style={[weekArrow, pWeek >= 0 ? { opacity: 0.3 } : null]}>
                  <Icon name="chevron_right" size={18} color={color.ink} />
                </Press>
              </View>
            </View>
          ) : (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: color.ink }}>
              {mode === 'cal' ? `${MONTHS[monthOf.getMonth()]} ${monthOf.getFullYear()}` : count}
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.grey4 }}>
              {mode === 'cal' ? `${count} · ${fmt(views)} views` : `${fmt(views)} views`}
            </Text>
          </View>
          )}
          <IconToggle
            options={[
              { key: 'progress', icon: 'donut_large', label: 'Progress' },
              { key: 'list', icon: 'format_list_bulleted', label: 'All posts' },
              { key: 'cal', icon: 'calendar_month', label: 'Calendar' },
            ]}
            value={mode}
            onChange={setMode}
          />
          {mode === 'progress' ? null : <FilterButton active={active} onPress={() => setFilt(true)} />}
        </View>
        {/* Progress only: the team's count, and the way to find more creators. */}
        {mode === 'progress' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28, paddingLeft: 2, marginTop: -6, marginBottom: 12 }}>
            <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.grey4 }}>{team}</Text>
            {companyId ? <ScoutEntry companyId={companyId} /> : null}
          </View>
        ) : null}
        {mode === 'cal' ? (
          <View style={{ marginBottom: 12 }}>
            <WeekCard
              week={week}
              onWeek={setWeek}
              selected={day}
              onSelect={setDay}
              marks={(d) => {
                const ps = postsOn(d);
                return { count: ps.length, hot: ps.some((p) => p.views > HOT_VIEWS) };
              }}
            />
          </View>
        ) : null}
      </View>
      {mode === 'progress' ? (
        <ProgressPane rows={rows} week={pWeek} onCreator={onCreator ?? (() => undefined)} onMessage={onMessage} onNudge={onNudge} onPost={onPost} bottomInset={bottomInset} />
      ) : (
      <FlatList
        ref={listRef}
        data={grid}
        keyExtractor={(p) => p.id}
        numColumns={COLS}
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        windowSize={7}
        removeClippedSubviews
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ gap: GAP, paddingHorizontal: SIDE, paddingBottom: bottomInset + 24 }}
        renderItem={renderItem}
        ListEmptyComponent={<Text style={{ paddingVertical: 40, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 }}>{empty}</Text>}
      />
      )}
      <Sheet
        open={filt}
        onClose={closeFilters}
        title="Filter"
        footer={
          <>
            {active ? (
              <Button
                variant="secondary"
                label="Reset"
                onPress={() => {
                  setCreatorId(null);
                  setFormat('All');
                  setSort('views');
                  setQ('');
                }}
              />
            ) : null}
            <Button label={`Show ${list.length.toLocaleString('en-US')}`} onPress={closeFilters} />
          </>
        }
      >
        <Label style={{ marginBottom: 8 }}>Sort</Label>
        <Seg options={SORTS} value={sort} onChange={setSort} style={{ marginBottom: 18 }} />
        <Label style={{ marginBottom: 8 }}>Format</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
          {FORMATS.map((f) => (
            <FormatPill key={f} format={f} on={format === f} onPick={setFormat} />
          ))}
        </View>
        <Label style={{ marginBottom: 8 }}>Creator</Label>
        {roster.length >= SEARCH_FROM ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, marginBottom: 6, borderRadius: radius.pill, backgroundColor: color.grey1 }}>
            <Icon name="search" size={20} color={color.grey3} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={color.grey3} autoCapitalize="none" autoCorrect={false} style={{ flex: 1, height: 44, padding: 0, fontSize: 16, color: color.ink }} />
          </View>
        ) : null}
        {shownRoster.map(({ c, n }) => (
          <Choice key={c.id} c={c} n={n} on={creatorId === c.id} onPick={pickCreator} />
        ))}
      </Sheet>
    </View>
  );
}
