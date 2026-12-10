// Dashboard, top card: the manager's to do list. What is waiting on them, lane
// by lane (posts, applicants, accounts, music: that order everywhere), each a
// low tile, so the chart below keeps the screen: its count in the lane's color
// while something waits, with the lane's mark (a green check once it is clear)
// beside the count and the name under it. The card opens Review; a tile opens Review on that lane.
// It reads the one Review store the tab bar keeps fresh.
import { StyleSheet, Text, View } from 'react-native';

import { pendingAccounts, useReviewQueue } from '../../../../lib/admin-review-queue';
import { color, radius, shadow, tone, type Tone } from '../../../../theme/v2';
import { Chip, Icon, Press, type IconName } from '../../../v2';

export type ReviewLane = 'posts' | 'music' | 'accounts' | 'creators';

const LANES: readonly { key: ReviewLane; label: string; icon: IconName; tone: Tone }[] = [
  { key: 'posts', label: 'Posts', icon: 'play_circle', tone: 'blue' },
  { key: 'creators', label: 'Applicants', icon: 'group', tone: 'green' },
  { key: 'accounts', label: 'Accounts', icon: 'person', tone: 'amber' },
  { key: 'music', label: 'Music', icon: 'music_note', tone: 'purple' },
];

export function ReviewCard({ companyId, onOpen }: { companyId: string | null | undefined; onOpen: (lane?: ReviewLane) => void }) {
  const mine = useReviewQueue((s) => s.companyId === companyId);
  const ready = useReviewQueue((s) => s.companyId === companyId && s.status !== 'idle');
  const posts = useReviewQueue((s) => s.posts.length);
  const music = useReviewQueue((s) => s.music.length);
  const accounts = useReviewQueue((s) => pendingAccounts(s.accounts).length);
  const applicants = useReviewQueue((s) => s.applicants.length);
  // Posts whose views look bought count as waiting; they sit above the lanes on Review.
  const flags = useReviewQueue((s) => (s.companyId === companyId ? s.flags.length : 0));
  const counts: Record<ReviewLane, number> = mine ? { posts, music, accounts, creators: applicants } : { posts: 0, music: 0, accounts: 0, creators: 0 };
  const total = counts.posts + counts.music + counts.accounts + counts.creators + flags;

  return (
    <View style={styles.card}>
      <Press accessibilityRole="button" accessibilityLabel={total > 0 ? `Review, ${total} waiting` : 'Review, all caught up'} onPress={() => onOpen()} style={styles.head}>
        <Text style={styles.title}>Review</Text>
        {!ready ? null : total > 0 ? <Chip icon="schedule" label={`${total} waiting`} style={styles.chip} /> : <Chip icon="check" tone="green" label="All caught up" style={styles.chip} />}
        <View style={{ flex: 1 }} />
        <Icon name="chevron_right" size={24} color={color.grey3} />
      </Press>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {LANES.map((l) => {
          const n = counts[l.key];
          const t = tone[l.tone];
          const waiting = n > 0;
          return (
            <Press key={l.key} accessibilityRole="button" accessibilityLabel={`${l.label}, ${n} waiting`} onPress={() => onOpen(l.key)} style={[styles.lane, waiting ? { backgroundColor: t.tint } : null]}>
              <View style={styles.row}>
                <Text style={[styles.count, { color: waiting ? t.text : color.grey3 }]}>{n > 99 ? '99+' : n}</Text>
                <View style={[styles.disc, { backgroundColor: waiting ? t.fg : color.card }]}>
                  <Icon name={waiting || !ready ? l.icon : 'check'} size={13} weight={waiting ? 500 : 700} color={waiting ? color.white : !ready ? color.grey3 : color.green} />
                </View>
              </View>
              <Text numberOfLines={1} allowFontScaling={false} style={[styles.label, waiting ? { color: color.ink } : null]}>
                {l.label}
              </Text>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, marginBottom: 10, paddingHorizontal: 10, paddingBottom: 10, ...shadow.card },
  head: { height: 42, paddingLeft: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 20, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3, color: color.ink },
  chip: { alignSelf: 'center' },
  lane: { flex: 1, minWidth: 0, borderRadius: 12, paddingLeft: 9, paddingRight: 7, paddingVertical: 7, backgroundColor: color.grey1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  disc: { width: 20, height: 20, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 22, lineHeight: 26, fontWeight: '800', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: -0.3, color: color.grey4 },
});
