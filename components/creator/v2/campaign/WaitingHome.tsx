// Home while a first application is with the company: each campaign applied to
// as a card with its logo and where it stands. Applied, In review, Accepted.
import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Button, Icon, useTabBarInset } from '../../../v2';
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
    <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 20 }}>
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

export function WaitingHome({ applied, onBrowse }: { applied: PathCompany[]; onBrowse: () => void }) {
  const barInset = useTabBarInset();
  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingTop: 8, paddingBottom: barInset }}>
      {applied.map((c) => (
        <View key={c.id} accessibilityLabel={`${c.name}, in review`} style={styles.card}>
          <CompanyMark companyId={c.id} name={c.name} logoPath={c.logoPath} size={72} radius={20} style={shadow.card} />
          <Text numberOfLines={2} style={styles.name}>
            {c.name}
          </Text>
          <Tracker />
        </View>
      ))}
      <View style={{ flexDirection: 'row', marginTop: 4 }}>
        <Button variant="secondary" label="See more campaigns" onPress={onBrowse} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', paddingTop: 28, paddingBottom: 22, paddingHorizontal: 12, marginBottom: space.cardGap, borderRadius: 24, backgroundColor: color.card, ...shadow.card },
  name: { marginTop: 14, fontSize: 24, lineHeight: 29, fontWeight: '800', letterSpacing: -0.5, color: color.ink, textAlign: 'center' },
  node: { width: 28, height: 28, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, height: 2 },
  stage: { marginTop: 8, fontSize: 13, lineHeight: 17, fontWeight: '700' },
});
