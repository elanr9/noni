// Posts tab (manager Home): what the creator program costs, post by post. The range at the top opens a calendar
// (any day, or any span from one day to another, plus the quick spans), then the total paid out for it, then every
// live post in it, most paid first, each with its creator, its day and what it cost. The list pages instead of
// scrolling: it shows as many rows as the screen holds.
import { useMemo, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View, type RefreshControlProps } from 'react-native';

import { addDays, dayKey, fmt, MONTHS, sameDay, shortDate, today } from '../../../../lib/v2-format';
import { creatorFor, type V2Creator, type V2Post } from '../../../../lib/v2-posts';
import { color, radius, shadow } from '../../../../theme/v2';
import { Button, Icon, PillTabs, Press, Sheet } from '../../../v2';
import { PostFrame } from '../posts/PostFrame';
import { money } from './series';

type Range = { from: Date; to: Date } | null;
type Quick = '7d' | '30d' | '90d' | 'all';
const QUICK: readonly { key: Quick; label: string }[] = [
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: '90d', label: '90D' },
  { key: 'all', label: 'All' },
];
const ROW_H = 64;
const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function quickRange(q: Quick): Range {
  if (q === 'all') return null;
  const n = q === '7d' ? 7 : q === '30d' ? 30 : 90;
  return { from: addDays(today(), 1 - n), to: today() };
}

function rangeLabel(r: Range): string {
  if (!r) return 'All time';
  if (sameDay(r.from, r.to)) return sameDay(r.from, today()) ? 'Today' : shortDate(r.from);
  return `${shortDate(r.from)} to ${shortDate(r.to)}`;
}

export interface PaidPaneProps {
  /** Live posts in scope. */
  posts: V2Post[];
  creators: V2Creator[];
  onPost: (id: string) => void;
  bottomInset: number;
  refreshControl?: ReactElement<RefreshControlProps>;
}

export function PaidPane({ posts, creators, onPost, bottomInset, refreshControl }: PaidPaneProps) {
  const [range, setRange] = useState<Range>(() => quickRange('30d'));
  const [picking, setPicking] = useState(false);
  const [page, setPage] = useState(0);
  const [listH, setListH] = useState(0);

  const inRange = useMemo(() => {
    const from = range ? dayKey(range.from) : '';
    const to = range ? dayKey(range.to) : '';
    return posts
      .filter((p) => {
        if (!range) return true;
        const k = dayKey(p.date);
        return k >= from && k <= to;
      })
      .sort((a, b) => b.earnedCents - a.earnedCents || b.views - a.views || b.date.getTime() - a.date.getTime());
  }, [posts, range]);
  const total = inRange.reduce((n, p) => n + p.earnedCents, 0);
  const views = inRange.reduce((n, p) => n + p.views, 0);
  const avg = inRange.length ? total / inRange.length : 0;

  const perPage = Math.max(1, Math.floor(listH / ROW_H));
  const pages = Math.max(1, Math.ceil(inRange.length / perPage));
  const at = Math.min(page, pages - 1);
  const rows = inRange.slice(at * perPage, at * perPage + perPage);

  // What each day cost, for the dots on the calendar.
  const byDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of posts) m.set(dayKey(p.date), (m.get(dayKey(p.date)) ?? 0) + p.earnedCents);
    return m;
  }, [posts]);

  return (
    <ScrollView
      refreshControl={refreshControl}
      alwaysBounceVertical={!!refreshControl}
      showsVerticalScrollIndicator={false}
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: bottomInset }}
    >
      <Press accessibilityRole="button" accessibilityLabel={`${rangeLabel(range)}, change dates`} onPress={() => setPicking(true)} style={styles.rangeBtn}>
        <Icon name="calendar_month" size={18} color={color.ink} />
        <Text numberOfLines={1} style={styles.rangeText}>
          {rangeLabel(range)}
        </Text>
        <Icon name="expand_more" size={18} color={color.grey4} />
      </Press>

      <View style={[styles.card, styles.total]}>
        <Text style={styles.small}>Paid out</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.big}>
          {money(total)}
        </Text>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <Stat label="Posts" value={fmt(inRange.length)} />
          <Stat label="Per post" value={money(avg)} line />
          <Stat label="Per 1k views" value={views > 0 ? money((total * 1000) / views) : '$0'} line />
        </View>
      </View>

      <View style={[styles.card, { flex: 1, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 6 }]}>
        <View style={{ flex: 1 }} onLayout={(e) => setListH(Math.floor(e.nativeEvent.layout.height))}>
          {inRange.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: color.grey4 }}>No posts</Text>
            </View>
          ) : listH > 0 ? (
            rows.map((p, i) => {
              const who = creatorFor(creators, p);
              const rank = at * perPage + i + 1;
              return (
                <Press key={p.id} accessibilityRole="button" accessibilityLabel={`${p.title}, ${money(p.earnedCents)}`} onPress={() => onPost(p.id)} style={[styles.row, i > 0 ? styles.rowLine : null]}>
                  <Text style={styles.rank}>{rank}</Text>
                  <PostFrame post={p} width={36} height={48} radius={8} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={styles.title}>
                      {who.name}
                    </Text>
                    <Text numberOfLines={1} style={styles.sub}>
                      {shortDate(p.date)} · {fmt(p.views)} views
                    </Text>
                  </View>
                  <Text style={styles.cost}>{money(p.earnedCents)}</Text>
                </Press>
              );
            })
          ) : null}
        </View>
        {pages > 1 ? (
          <View style={styles.pager}>
            <Press accessibilityRole="button" accessibilityLabel="Previous page" disabled={at === 0} onPress={() => setPage(at - 1)} hitSlop={10} style={[styles.pageBtn, at === 0 ? { opacity: 0.3 } : null]}>
              <Icon name="chevron_left" size={22} color={color.ink} />
            </Press>
            <Text style={styles.pageText}>
              {at + 1} of {pages}
            </Text>
            <Press accessibilityRole="button" accessibilityLabel="Next page" disabled={at >= pages - 1} onPress={() => setPage(at + 1)} hitSlop={10} style={[styles.pageBtn, at >= pages - 1 ? { opacity: 0.3 } : null]}>
              <Icon name="chevron_right" size={22} color={color.ink} />
            </Press>
          </View>
        ) : null}
      </View>

      <RangeSheet
        open={picking}
        value={range}
        byDay={byDay}
        onClose={() => setPicking(false)}
        onDone={(r) => {
          setRange(r);
          setPage(0);
          setPicking(false);
        }}
      />
    </ScrollView>
  );
}

function Stat({ label, value, line = false }: { label: string; value: string; line?: boolean }) {
  return (
    <View style={[{ flex: 1, minWidth: 0 }, line ? styles.statLine : null]}>
      <Text numberOfLines={1} style={styles.small}>
        {label}
      </Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.statValue}>
        {value}
      </Text>
    </View>
  );
}

/** A month at a time: tap a day, then another for a span (or the same one again for one day). Quick spans on top. */
function RangeSheet({ open, value, byDay, onClose, onDone }: { open: boolean; value: Range; byDay: Map<string, number>; onClose: () => void; onDone: (r: Range) => void }) {
  const [draft, setDraft] = useState<{ from: Date; to: Date | null } | null>(value ? { from: value.from, to: value.to } : null);
  const [month, setMonth] = useState(() => {
    const d = value?.to ?? today();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  // Opening again starts from what is applied.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft(value ? { from: value.from, to: value.to } : null);
      const d = value?.to ?? today();
      setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }

  const tapDay = (d: Date) => {
    if (!draft || draft.to) setDraft({ from: d, to: null });
    else if (d < draft.from) setDraft({ from: d, to: draft.from });
    else setDraft({ from: draft.from, to: d });
  };
  const quick = (q: Quick) => onDone(quickRange(q));

  const first = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  while (cells.length % 7) cells.push(null);
  const now = today();
  const end = draft?.to ?? draft?.from ?? null;
  const picked = draft ? { from: draft.from, to: end ?? draft.from } : null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Dates"
      footer={<Button label="Done" disabled={!draft} onPress={() => (draft ? onDone({ from: draft.from, to: draft.to ?? draft.from }) : undefined)} />}
    >
      <PillTabs compact items={QUICK} value={'none' as Quick} onChange={quick} style={{ marginBottom: 14 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <Press accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} hitSlop={10} style={styles.pageBtn}>
          <Icon name="chevron_left" size={22} color={color.ink} />
        </Press>
        <Text style={[styles.title, { flex: 1, textAlign: 'center', fontSize: 16 }]}>
          {MONTHS[month.getMonth()]} {month.getFullYear()}
        </Text>
        <Press
          accessibilityRole="button"
          accessibilityLabel="Next month"
          disabled={month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth()}
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          hitSlop={10}
          style={[styles.pageBtn, month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth() ? { opacity: 0.3 } : null]}
        >
          <Icon name="chevron_right" size={22} color={color.ink} />
        </Press>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEK.map((d, i) => (
          <Text key={i} style={styles.weekday}>
            {d}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((d, i) => {
          if (!d) return <View key={i} style={styles.cell} />;
          const future = d > now;
          const k = dayKey(d);
          const inside = !!picked && k >= dayKey(picked.from) && k <= dayKey(picked.to);
          const edge = !!picked && (sameDay(d, picked.from) || sameDay(d, picked.to));
          const spent = byDay.get(k) ?? 0;
          return (
            <Press key={i} accessibilityRole="button" accessibilityLabel={`${shortDate(d)}${spent ? `, ${money(spent)}` : ''}`} disabled={future} onPress={() => tapDay(d)} style={styles.cell}>
              <View style={[styles.dayIn, inside ? { backgroundColor: color.blueTint } : null, edge ? { backgroundColor: color.blue } : null]}>
                <Text style={[styles.dayNum, future ? { color: color.grey3 } : null, edge ? { color: color.white } : null]}>{d.getDate()}</Text>
                {spent > 0 ? <View style={[styles.dot, edge ? { backgroundColor: color.white } : null]} /> : null}
              </View>
            </Press>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, marginBottom: 10, ...shadow.card },
  rangeBtn: {
    alignSelf: 'flex-start',
    height: 34,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: radius.pill,
    backgroundColor: color.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    ...shadow.card,
  },
  rangeText: { fontSize: 14, lineHeight: 18, fontWeight: '600', color: color.ink },
  total: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  small: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: color.grey4 },
  big: { marginTop: 2, fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1, color: color.ink, fontVariant: ['tabular-nums'] },
  statLine: { paddingLeft: 12, marginLeft: 12, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.grey2 },
  statValue: { marginTop: 2, fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3, color: color.ink, fontVariant: ['tabular-nums'] },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.grey2 },
  rank: { width: 18, textAlign: 'center', fontSize: 13, fontWeight: '700', color: color.grey4, fontVariant: ['tabular-nums'] },
  title: { fontSize: 15, lineHeight: 19, fontWeight: '700', color: color.ink },
  sub: { marginTop: 2, fontSize: 13, lineHeight: 17, fontWeight: '500', color: color.grey4, fontVariant: ['tabular-nums'] },
  cost: { fontSize: 16, lineHeight: 20, fontWeight: '800', letterSpacing: -0.3, color: color.ink, fontVariant: ['tabular-nums'] },
  pager: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  pageBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  pageText: { fontSize: 13, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'] },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600', color: color.grey4, marginBottom: 4 },
  cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayIn: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  dayNum: { fontSize: 15, fontWeight: '600', color: color.ink, fontVariant: ['tabular-nums'] },
  dot: { position: 'absolute', bottom: 5, width: 4, height: 4, borderRadius: 2, backgroundColor: color.pink },
});
