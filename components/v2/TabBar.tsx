import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, motion, radius } from '../../theme/v2';
import { WAIT_RED } from '../shared/WaitBadge';
import { Avatar } from './Avatar';
import { Icon, type IconName } from './Icon';
import { Press } from './Press';
import { tap } from './haptics';

/** The floating bar itself. */
const BODY = 64;
/** Gap between the bar and the screen's side edges. */
const SIDE = 14;
const CREATE = 50;
/** The active pill sits behind the icon only, so no label can ever run past it. */
const PILL = 54;

/** The picture of who is waiting, inside its red ring. */
const FACE = 25;

/** How far the bar floats above the bottom edge: just over the home indicator, or 12 with none. */
function floatGap(bottomInset: number): number {
  return Math.max(bottomInset - 8, 12);
}

/** From the bottom edge to the top of the bar: 90 on a phone with a home indicator. */
export function tabBarHeight(bottomInset: number): number {
  return BODY + floatGap(bottomInset);
}

/** Bottom inset a tab root screen keeps clear: the bar and a gap above it. */
export function useTabBarInset(): number {
  const insets = useSafeAreaInsets();
  return tabBarHeight(insets.bottom) + 12;
}

export type TabBarEntry =
  | { kind: 'route'; name: string; icon: IconName; label: string }
  | { kind: 'create'; label: string };

/** Who is waiting behind a tab: their picture takes the icon's place while the tab has a count. */
export type TabFace = { name: string; photo: string | null };

type RouteEntry = Extract<TabBarEntry, { kind: 'route' }>;

export interface TabBarProps extends BottomTabBarProps {
  /** Entries in display order; the Create entry is the blue button among them. */
  entries: TabBarEntry[];
  onCreate: () => void;
  /** Count badges by route name, on top of any tabBarBadge option. */
  counts?: Record<string, number | undefined>;
  /** Red dot by route name: something waits elsewhere (another company or side). Shown when there is no count. */
  dots?: Record<string, boolean | undefined>;
  /** The person waiting, by route name. Shown with the count, in place of the icon. */
  faces?: Record<string, TabFace | null | undefined>;
}

/**
 * v2 shell bar: a white pill floating over the bottom of the screen, every entry an equal column.
 * The open tab is blue, with a blue tint pill that slides behind its icon; Create is a blue disc
 * in line with the rest.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, entries, onCreate, counts, dots, faces }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const [W, setW] = useState(0);
  const activeName = state.routes[state.index]?.name;

  // Where the active tab's column sits, so the pill can slide to it.
  const colW = entries.length ? W / entries.length : 0;
  const at = entries.findIndex((e) => e.kind === 'route' && e.name === activeName);
  const pillW = colW > 0 ? Math.min(PILL, colW - 4) : PILL;
  const narrow = entries.length > 5;

  const pillX = useSharedValue(0);
  const placed = useSharedValue(false);
  useEffect(() => {
    if (!W || at < 0) return;
    const target = (at + 0.5) * colW - pillW / 2;
    // First layout is put in place; later changes slide, never past the target.
    pillX.set(placed.get() ? withTiming(target, { duration: 240, easing: motion.tabEase }) : target);
    placed.set(true);
  }, [W, at, colW, pillW, pillX, placed]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: pillX.get() }] }));

  const renderRoute = (entry: RouteEntry) => {
    const route = state.routes.find((r) => r.name === entry.name);
    if (!route) return <View key={entry.name} style={styles.item} />;
    const on = route.name === activeName;
    const badge = descriptors[route.key]?.options.tabBarBadge;
    const count = counts?.[entry.name] ?? (typeof badge === 'number' ? badge : undefined);
    // Tapping the active tab still emits tabPress: its root scrolls to top (useScrollToTop).
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!on && !event.defaultPrevented) navigateToTab(route.key);
    };
    return <TabItem key={entry.name} icon={entry.icon} label={entry.label} on={on} narrow={narrow} count={count} face={count ? (faces?.[entry.name] ?? undefined) : undefined} dot={!!dots?.[entry.name]} onPress={onPress} />;
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { height: tabBarHeight(insets.bottom) }]}>
      <View style={styles.bar}>
        <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={styles.row}>
          {W > 0 && at >= 0 ? <Animated.View pointerEvents="none" style={[styles.pill, { width: pillW }, pill]} /> : null}
          {entries.map((e) => (e.kind === 'create' ? <CreateButton key="create" label={e.label} onPress={onCreate} /> : renderRoute(e)))}
        </View>
      </View>
    </View>
  );
}

function TabItem({ icon, label, on, narrow, count, face, dot, onPress }: { icon: IconName; label: string; on: boolean; narrow: boolean; count?: number; face?: TabFace; dot?: boolean; onPress: () => void }) {
  // A tab with a count is never grey: dark icon and label, or the face of who is waiting.
  const idle = count ? color.ink : color.tabInactive;
  return (
    <Press
      accessibilityRole="tab"
      accessibilityLabel={count ? `${label}, ${count} waiting` : dot ? `${label}, waiting elsewhere` : label}
      accessibilityState={{ selected: on }}
      scaleTo={0.94}
      onPress={onPress}
      style={styles.item}
    >
      <View style={styles.icon}>
        {face ? (
          <View style={styles.face}>
            <Avatar name={face.name} photo={face.photo} size={FACE} ring={false} />
          </View>
        ) : (
          <Icon name={icon} size={25} color={on ? color.blue : idle} />
        )}
        {count ? (
          <View style={[styles.badge, face ? styles.badgeOnFace : null]}>
            <Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text>
          </View>
        ) : dot ? (
          <View style={styles.dot} />
        ) : null}
      </View>
      <Text numberOfLines={1} allowFontScaling={false} style={[narrow ? styles.labelNarrow : styles.label, { color: on ? color.blueDeep : idle, fontWeight: on || count ? '700' : '600' }]}>
        {label}
      </Text>
    </Press>
  );
}

function CreateButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      scaleTo={0.9}
      haptic={false}
      onPress={() => {
        tap();
        onPress();
      }}
      style={styles.createItem}
    >
      <View style={styles.create}>
        <Icon name="add" size={30} weight={700} color={color.white} />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 100 },
  bar: { position: 'absolute', left: SIDE, right: SIDE, top: 0, height: BODY, paddingHorizontal: 6, borderRadius: BODY / 2, backgroundColor: color.card, boxShadow: '0 1px 2px rgba(16,24,40,0.06), 0 10px 28px rgba(16,24,40,0.14)' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, height: BODY, alignItems: 'center', justifyContent: 'center', gap: 3 },
  icon: { height: 30, alignItems: 'center', justifyContent: 'center' },
  createItem: { flex: 1, height: BODY, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', top: 8, left: 0, height: 30, borderRadius: radius.pill, backgroundColor: color.blueTint },
  label: { fontSize: 11, lineHeight: 13 },
  labelNarrow: { fontSize: 10, lineHeight: 13 },
  face: { width: FACE + 7, height: FACE + 7, borderRadius: radius.pill, borderWidth: 2, borderColor: WAIT_RED, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -6, right: -14, minWidth: 22, height: 22, paddingHorizontal: 5, borderRadius: radius.pill, borderWidth: 2, borderColor: color.white, backgroundColor: WAIT_RED, alignItems: 'center', justifyContent: 'center' },
  badgeOnFace: { top: -8, right: -11 },
  badgeText: { fontSize: 12, lineHeight: 15, fontWeight: '800', color: color.white, fontVariant: ['tabular-nums'] },
  dot: { position: 'absolute', top: 1, right: -5, width: 9, height: 9, borderRadius: radius.pill, backgroundColor: WAIT_RED, borderWidth: 1.5, borderColor: color.white },
  create: { width: CREATE, height: CREATE, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(27,166,238,0.32)' },
});

export { motion as tabBarMotion };
