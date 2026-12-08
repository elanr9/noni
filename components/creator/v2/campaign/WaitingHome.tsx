// Home while a creator is in no campaign and has applications out: each one
// with its logo and where it stands. A few show as cards with the three
// stages (Applied, In review, Accepted); more than fit that way become short
// rows, and more rows than the screen holds are paged sideways. The page
// never scrolls.
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Button, Chip, Icon, useTabBarInset } from '../../../v2';
import type { PathCompany } from './CampaignPath';

const STAGES = ['Applied', 'In review', 'Accepted'] as const;

/** The stage they are waiting on breathes; nothing moves or pops. */
function Breathing() {
  const t = useSharedValue(1);
  useEffect(() => {
    t.set(withRepeat(withTiming(0.35, { duration: 900, easing: Easing.inOut(Easing.ease) }), -1, true));
  }, [t]);
  const a = useAnimatedStyle(() => ({ opacity: t.get() }));
  return <Animated.View style={[{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: color.white }, a]} />;
}

function Tracker() {
  return (
    <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 14 }}>
      {STAGES.map((label, i) => {
        const done = i === 0;
        const now = i === 1;
        return (
          <View key={label} style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' }}>
              <View style={[styles.line, { backgroundColor: i === 0 ? 'transparent' : now ? color.green : color.grey2 }]} />
              <View style={[styles.node, { backgroundColor: done ? color.green : now ? color.amber : color.grey2 }]}>
                {done ? <Icon name="check" size={16} weight={700} color={color.white} /> : now ? <Breathing /> : null}
              </View>
              <View style={[styles.line, { backgroundColor: i === STAGES.length - 1 ? 'transparent' : done ? color.green : color.grey2 }]} />
            </View>
            <Text style={[styles.stage, { color: done || now ? color.ink : color.grey3 }]}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** A card with the three stages, and its gap. */
const CARD_H = 148;
const CARD_GAP = 12;
/** A short row, and its gap. */
const ROW_H = 48;
const ROW_GAP = 6;
/** The dots under the pages. */
const DOTS_H = 22;

export function WaitingHome({ applied, onBrowse }: { applied: PathCompany[]; onBrowse: () => void }) {
  const barInset = useTabBarInset();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [page, setPage] = useState(0);

  // Cards while they all fit; rows after that; pages when the rows do not fit either.
  const cards = applied.length * (CARD_H + CARD_GAP) <= box.h;
  const perPage = cards ? applied.length : Math.max(1, Math.floor((box.h - DOTS_H) / (ROW_H + ROW_GAP)));
  const fitsOne = cards || applied.length * (ROW_H + ROW_GAP) <= box.h;
  const pages: PathCompany[][] = [];
  if (fitsOne) pages.push(applied);
  else for (let i = 0; i < applied.length; i += perPage) pages.push(applied.slice(i, i + perPage));
  const at = Math.min(page, pages.length - 1);

  const list = (rows: PathCompany[]) =>
    rows.map((c) =>
      cards ? (
        <View key={c.id} accessibilityLabel={`${c.name}, in review`} style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch', paddingHorizontal: 4 }}>
            <CompanyMark companyId={c.id} name={c.name} logoPath={c.logoPath} size={44} radius={13} />
            <Text numberOfLines={1} style={styles.name}>
              {c.name}
            </Text>
          </View>
          <Tracker />
        </View>
      ) : (
        <View key={c.id} accessibilityLabel={`${c.name}, in review`} style={styles.row}>
          <CompanyMark companyId={c.id} name={c.name} logoPath={c.logoPath} size={32} radius={10} />
          <Text numberOfLines={1} style={styles.rowName}>
            {c.name}
          </Text>
          <View style={{ alignSelf: 'center' }}>
            <Chip small label="In review" tone="amber" />
          </View>
        </View>
      ),
    );

  return (
    <View style={{ flex: 1, paddingTop: 8, paddingBottom: barInset }}>
      <View
        style={{ flex: 1, overflow: 'hidden' }}
        onLayout={(e) => {
          const next = { w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) };
          setBox((b) => (b.w === next.w && b.h === next.h ? b : next));
        }}
      >
        {box.h === 0 ? null : pages.length === 1 ? (
          <View style={{ paddingHorizontal: space.screen }}>{list(pages[0])}</View>
        ) : (
          <>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={32}
              onScroll={(e) => {
                const next = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, box.w));
                if (next !== page) setPage(next);
              }}
              style={{ flexGrow: 0 }}
            >
              {pages.map((rows, i) => (
                <View key={i} style={{ width: box.w, paddingHorizontal: space.screen }}>
                  {list(rows)}
                </View>
              ))}
            </ScrollView>
            <View accessibilityLabel={`Page ${at + 1} of ${pages.length}`} style={{ height: DOTS_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              {pages.map((_, i) => (
                <View key={i} style={{ width: 6, height: 6, borderRadius: radius.pill, backgroundColor: i === at ? color.ink : color.grey2 }} />
              ))}
            </View>
          </>
        )}
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: space.screen, paddingTop: 8 }}>
        <Button variant="secondary" label="See more campaigns" onPress={onBrowse} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: CARD_H, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginBottom: CARD_GAP, borderRadius: 22, backgroundColor: color.card, ...shadow.card },
  name: { flex: 1, fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.4, color: color.ink },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, marginBottom: ROW_GAP, borderRadius: 16, backgroundColor: color.card, ...shadow.card },
  rowName: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  node: { width: 26, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, height: 2 },
  stage: { marginTop: 6, fontSize: 13, lineHeight: 17, fontWeight: '700' },
});
