// Dashboard, top card: what is waiting on the manager, lane by lane (posts,
// music, accounts, applications). The card opens Review; a lane opens Review
// on that lane. It reads the one Review store the tab bar keeps fresh.
import { StyleSheet, Text, View } from 'react-native';

import { pendingAccounts, useReviewQueue } from '../../../../lib/admin-review-queue';
import { color, radius, shadow, tone, type Tone } from '../../../../theme/v2';
import { Chip, Icon, Press } from '../../../v2';

export type ReviewLane = 'posts' | 'music' | 'accounts' | 'creators';

const LANES: readonly { key: ReviewLane; label: string; tone: Tone }[] = [
  { key: 'posts', label: 'Posts', tone: 'blue' },
  { key: 'music', label: 'Music', tone: 'purple' },
  { key: 'accounts', label: 'Accounts', tone: 'amber' },
  { key: 'creators', label: 'Applicants', tone: 'green' },
];

export function ReviewCard({ companyId, onOpen }: { companyId: string | null | undefined; onOpen: (lane?: ReviewLane) => void }) {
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
      <Press accessibilityRole="button" accessibilityLabel={total > 0 ? `Review, ${total} waiting` : 'Review'} onPress={() => onOpen()} style={styles.head}>
        <Text style={styles.title}>Review</Text>
        {!ready ? null : total > 0 ? <Chip icon="schedule" label={`${total} waiting`} style={styles.chip} /> : <Chip icon="check" tone="green" label="All clear" style={styles.chip} />}
        <View style={{ flex: 1 }} />
        <Icon name="chevron_right" size={22} color={color.grey3} />
      </Press>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {LANES.map((l) => {
          const n = counts[l.key];
          const t = tone[l.tone];
          return (
            <Press key={l.key} accessibilityRole="button" accessibilityLabel={`${l.label}, ${n} waiting`} onPress={() => onOpen(l.key)} style={[styles.lane, n > 0 ? { backgroundColor: t.tint } : null]}>
              <Text style={[styles.count, { color: n > 0 ? t.text : color.grey3 }]}>{n > 99 ? '99+' : n}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.label, n > 0 ? { color: color.ink } : null]}>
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
  card: { backgroundColor: color.card, borderRadius: radius.card, marginBottom: 10, paddingHorizontal: 8, paddingBottom: 8, ...shadow.card },
  head: { height: 42, paddingLeft: 6, paddingRight: 2, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2, color: color.ink },
  chip: { alignSelf: 'center' },
  lane: { flex: 1, minWidth: 0, height: 58, borderRadius: 12, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: color.grey1 },
  count: { fontSize: 22, lineHeight: 26, fontWeight: '800', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.grey4 },
});
