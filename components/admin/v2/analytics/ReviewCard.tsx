// Dashboard, top card: the manager's to do list. What is waiting on them, lane
// by lane (posts, applicants, accounts, music: that order everywhere), each a
// big tile: its count in the lane's color while something waits, a green check
// once it is clear. The card opens Review; a tile opens Review on that lane.
// It reads the one Review store the tab bar keeps fresh.
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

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
  // A short phone keeps the counts and drops the icons, so the rest of the Dashboard still fits.
  const short = useWindowDimensions().height < 700;
  const mine = useReviewQueue((s) => s.companyId === companyId);
  const ready = useReviewQueue((s) => s.companyId === companyId && s.status !== 'idle');
  const posts = useReviewQueue((s) => s.posts.length);
  const music = useReviewQueue((s) => s.music.length);
  const accounts = useReviewQueue((s) => pendingAccounts(s.accounts).length);
  const applicants = useReviewQueue((s) => s.applicants.length);
  const counts: Record<ReviewLane, number> = mine ? { posts, music, accounts, creators: applicants } : { posts: 0, music: 0, accounts: 0, creators: 0 };
  const total = counts.posts + counts.music + counts.accounts + counts.creators;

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
            <Press key={l.key} accessibilityRole="button" accessibilityLabel={`${l.label}, ${n} waiting`} onPress={() => onOpen(l.key)} style={[styles.lane, short ? styles.laneShort : null, waiting ? { backgroundColor: t.tint } : null]}>
              {short ? null : (
                <View style={[styles.disc, { backgroundColor: waiting ? t.fg : color.card }]}>
                  <Icon name={waiting || !ready ? l.icon : 'check'} size={18} weight={waiting ? 500 : 700} color={waiting ? color.white : !ready ? color.grey3 : color.green} />
                </View>
              )}
              <Text style={[styles.count, { color: waiting ? t.text : color.grey3 }]}>{n > 99 ? '99+' : n}</Text>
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
  head: { height: 48, paddingLeft: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 20, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3, color: color.ink },
  chip: { alignSelf: 'center' },
  lane: { flex: 1, minWidth: 0, height: 112, borderRadius: 14, paddingHorizontal: 7, paddingTop: 10, backgroundColor: color.grey1 },
  laneShort: { height: 58, paddingTop: 0, justifyContent: 'center' },
  disc: { width: 32, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  count: { fontSize: 28, lineHeight: 32, fontWeight: '800', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: -0.3, color: color.grey4 },
});
