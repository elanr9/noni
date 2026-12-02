// Home for a creator who is all set up and in no campaign: open campaigns,
// best fit first, one big card at a time. Swipe for the next; Apply opens the
// campaign page, where applying asks why.
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { useAuth } from '../../../../lib/auth';
import { exploreCampaigns, monthRangeLabel, nicheLabel, type CreatorResume, type FeedListing } from '../../../../lib/marketplace';
import { loadFeed, loadMyResume } from '../../../../lib/marketplace-api';
import { color, radius, shadow, space, text } from '../../../../theme/v2';
import { Button, RootTitle, Screen, Skeleton, TextButton, useTabBarInset } from '../../../v2';
import { LogoTile } from '../../../marketplace/creator/LogoTile';
import { CreatorBar } from '../HomeHeader';

const MAX = 5;

/** Open campaigns this creator can still apply to, in Explore's best fit order. */
function picksFrom(rows: FeedListing[], resume: CreatorResume | null): FeedListing[] {
  const { pinned, list } = exploreCampaigns(rows, resume);
  return [...pinned, ...list].filter((l) => !l.is_member && l.application_status === null && l.spots_left !== 0).slice(0, MAX);
}

function Pick({ l, width, onOpen }: { l: FeedListing; width: number; onOpen: () => void }) {
  const niches = l.niches.slice(0, 2).map(nicheLabel).join(' · ');
  return (
    <View style={{ width, paddingHorizontal: space.screen }}>
      <View accessibilityLabel={`${l.company_name}, ${monthRangeLabel(l)} a month`} style={styles.card}>
        <LogoTile name={l.company_name} logoPath={l.logo_path} brandColor={l.brand_color} companyId={l.company_id} size={88} style={shadow.card} />
        <Text numberOfLines={2} style={styles.name}>
          {l.company_name}
        </Text>
        <Text allowFontScaling={false} numberOfLines={1} style={styles.pay}>
          {monthRangeLabel(l)}
          <Text style={styles.per}>{' '}/month</Text>
        </Text>
        {niches ? (
          <Text numberOfLines={1} style={[text.meta, { fontSize: 15, marginTop: 6 }]}>
            {niches}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 28 }}>
          <Button label="Apply" onPress={onOpen} />
        </View>
      </View>
    </View>
  );
}

/** `preview`: listings to show as the feed, with no loading (dev preview). */
export function PicksHome({ preview }: { preview?: FeedListing[] } = {}) {
  const router = useRouter();
  const { profile } = useAuth();
  const meId = profile?.id ?? null;
  const { width } = useWindowDimensions();
  const barInset = useTabBarInset();
  const [picks, setPicks] = useState<FeedListing[] | null>(preview ? picksFrom(preview, null) : null);
  const [page, setPage] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!meId || preview) return;
      let live = true;
      void Promise.all([loadFeed(), loadMyResume(meId).catch(() => null)])
        .then(([feed, resume]) => {
          if (live) setPicks(picksFrom(feed, resume));
        })
        .catch(() => {
          if (live) setPicks((p) => p ?? []);
        });
      return () => {
        live = false;
      };
    }, [meId, preview]),
  );

  const open = (l: FeedListing) => router.push({ pathname: '/(creator)/market/[id]', params: { id: l.id } });
  const seeAll = () => router.navigate('/(creator)/(tabs)/market');
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  const dots = useMemo(() => (picks ?? []).map((l) => l.id), [picks]);

  return (
    <Screen>
      <View style={{ flex: 1, paddingBottom: barInset }}>
      <CreatorBar chips={false} />
      <View style={{ paddingHorizontal: space.screen }}>
        <RootTitle title="Pick a campaign" />
      </View>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {picks === null ? (
          <View style={{ paddingHorizontal: space.screen }}>
            <Skeleton h={340} r={28} />
          </View>
        ) : picks.length === 0 ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={[text.row, { color: color.grey4 }]}>No open campaigns</Text>
          </View>
        ) : (
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll} style={{ flexGrow: 0 }}>
            {picks.map((l) => (
              <Pick key={l.id} l={l} width={width} onOpen={() => open(l)} />
            ))}
          </ScrollView>
        )}
        {dots.length > 1 ? (
          <View style={styles.dots}>
            {dots.map((id, i) => (
              <View key={id} style={[styles.dot, i === page ? { backgroundColor: color.blue, width: 20 } : null]} />
            ))}
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'center', paddingBottom: 12 }}>
        <TextButton label="See all campaigns" onPress={seeAll} />
      </View>
      </View>
    </Screen>
  );
}

const styles = {
  card: { alignItems: 'center' as const, paddingTop: 32, paddingBottom: 24, paddingHorizontal: 24, borderRadius: 28, backgroundColor: color.card, ...shadow.card },
  name: { marginTop: 18, fontSize: 26, lineHeight: 31, fontWeight: '800' as const, letterSpacing: -0.5, color: color.ink, textAlign: 'center' as const },
  pay: { marginTop: 10, fontSize: 34, lineHeight: 40, fontWeight: '800' as const, letterSpacing: -0.8, color: color.green, fontVariant: ['tabular-nums' as const] },
  per: { fontSize: 17, fontWeight: '600' as const, letterSpacing: 0, color: color.grey4 },
  dots: { flexDirection: 'row' as const, justifyContent: 'center' as const, gap: 6, marginTop: 18 },
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: color.grey2 },
};
