import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { color, motion, radius } from '../../theme/v2';
import { WAIT_RED } from '../shared/WaitBadge';
import { Icon, type IconName } from './Icon';
import { Press } from './Press';
import { tap } from './haptics';

/** Bar body above the home indicator. */
const BODY = 54;
/** Room the raised Create button needs above the bar. */
const APRON = 40;
const CREATE = 64;
/** The Create column, as a share of the bar: two routes either side makes five equal columns. */
const CREATE_SHARE = 0.2;
/** The active pill sits behind the icon only, so no label can ever run past it. */
const PILL = 56;
const SPRING = Easing.bezier(0.22, 1.2, 0.36, 1);

/** Full bar height for a bottom inset: 88 on a phone with a home indicator. */
export function tabBarHeight(bottomInset: number): number {
  return BODY + Math.max(bottomInset, 14);
}

/** Bottom inset a tab root screen keeps clear: the bar plus 36, so the raised button covers nothing. */
export function useTabBarInset(): number {
  const insets = useSafeAreaInsets();
  return tabBarHeight(insets.bottom) + 36;
}

export type TabBarEntry =
  | { kind: 'route'; name: string; icon: IconName; label: string }
  | { kind: 'create'; label: string };

type RouteEntry = Extract<TabBarEntry, { kind: 'route' }>;

export interface TabBarProps extends BottomTabBarProps {
  /** Entries in display order; the Create entry is the raised action in the middle. */
  entries: TabBarEntry[];
  onCreate: () => void;
  /** Count badges by route name, on top of any tabBarBadge option. */
  counts?: Record<string, number | undefined>;
  /** Red dot by route name: something waits elsewhere (another company or side). Shown when there is no count. */
  dots?: Record<string, boolean | undefined>;
}

/** Notch: 72 wide, 32 deep, 12px eased shoulders, top corners r24, one continuous path. */
function notchPath(W: number, H: number): string {
  const cx = W / 2, nw = 72, nd = 32, sh = 12, cr = 24;
  const l = cx - nw / 2, r = cx + nw / 2;
  return [
    `M0 ${cr}`, `A${cr} ${cr} 0 0 1 ${cr} 0`, `H${l - sh}`,
    `C${l - sh / 3} 0 ${l - sh / 3} 4 ${l} 6`,
    `C${l + 4} ${nd * 0.7} ${l + nw * 0.25} ${nd} ${cx} ${nd}`,
    `C${r - nw * 0.25} ${nd} ${r - 4} ${nd * 0.7} ${r} 6`,
    `C${r + sh / 3} 4 ${r + sh / 3} 0 ${r + sh} 0`,
    `H${W - cr}`, `A${cr} ${cr} 0 0 1 ${W} ${cr}`, `V${H + 60}H0Z`,
  ].join(' ');
}

/**
 * v2 shell bar: white with a notch under the raised blue Create button, and a blue-tint pill
 * that slides behind the active tab's icon. Create stays dead centre: the routes before it share the
 * left of the bar and the routes after it share the right. Absolute at the bottom; the apron
 * above the bar only catches taps on the Create button.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, entries, onCreate, counts, dots }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const H = tabBarHeight(insets.bottom);
  const [W, setW] = useState(0);
  const activeName = state.routes[state.index]?.name;

  const createAt = entries.findIndex((e) => e.kind === 'create');
  const createEntry = createAt >= 0 ? entries[createAt] : null;
  const routes = (list: TabBarEntry[]) => list.filter((e): e is RouteEntry => e.kind === 'route');
  const left = routes(createAt >= 0 ? entries.slice(0, createAt) : entries);
  const right = routes(createAt >= 0 ? entries.slice(createAt + 1) : []);

  // Where the active tab's column sits, so the pill can slide to it.
  const slotW = createEntry ? W * CREATE_SHARE : 0;
  const sideW = right.length > 0 || createEntry ? (W - slotW) / 2 : W;
  const leftAt = left.findIndex((e) => e.name === activeName);
  const rightAt = right.findIndex((e) => e.name === activeName);
  const colW = leftAt >= 0 ? sideW / left.length : rightAt >= 0 ? sideW / right.length : 0;
  const centre = leftAt >= 0 ? (leftAt + 0.5) * colW : rightAt >= 0 ? W - sideW + (rightAt + 0.5) * colW : -1;
  // Three routes on one side make narrow columns: the pill and labels shrink to fit.
  const narrow = Math.max(left.length, right.length) > 2;
  const pillW = colW > 0 ? Math.min(PILL, colW - 2) : PILL;

  const pillX = useSharedValue(0);
  const placed = useSharedValue(false);
  useEffect(() => {
    if (!W || centre < 0) return;
    const target = centre - pillW / 2;
    // First layout jumps into place; later changes slide.
    pillX.set(placed.get() ? withTiming(target, { duration: 260, easing: SPRING }) : target);
    placed.set(true);
  }, [W, centre, pillW, pillX, placed]);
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
    return <TabItem key={entry.name} icon={entry.icon} label={entry.label} on={on} narrow={narrow} count={count} dot={!!dots?.[entry.name]} onPress={onPress} />;
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { height: H + APRON }]}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[styles.bar, { height: H }]}>
        {W > 0 ? (
          <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={StyleSheet.absoluteFill}>
            <Path d={notchPath(W, H)} fill={color.card} />
          </Svg>
        ) : null}
        {W > 0 && centre >= 0 ? <Animated.View pointerEvents="none" style={[styles.pill, { width: pillW }, pill]} /> : null}
        <View style={styles.row}>
          <View style={styles.side}>{left.map(renderRoute)}</View>
          {createEntry ? (
            <View style={{ width: `${CREATE_SHARE * 100}%` }}>
              <CreateButton label={createEntry.label} onPress={onCreate} />
            </View>
          ) : null}
          <View style={styles.side}>{right.map(renderRoute)}</View>
        </View>
      </View>
    </View>
  );
}

function TabItem({ icon, label, on, narrow, count, dot, onPress }: { icon: IconName; label: string; on: boolean; narrow: boolean; count?: number; dot?: boolean; onPress: () => void }) {
  const fg = on ? color.tabActive : color.tabInactive;
  return (
    <Press
      accessibilityRole="tab"
      accessibilityLabel={count ? `${label}, ${count} waiting` : dot ? `${label}, waiting elsewhere` : label}
      accessibilityState={{ selected: on }}
      scaleTo={0.94}
      onPress={onPress}
      style={styles.item}
    >
      <View>
        <Icon name={icon} size={26} color={fg} />
        {count ? (
          <View style={[styles.badge, { backgroundColor: on ? color.tabActive : color.blue }]}>
            <Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text>
          </View>
        ) : dot ? (
          <View style={styles.dot} />
        ) : null}
      </View>
      <Text numberOfLines={1} style={[narrow ? styles.labelNarrow : styles.label, { color: fg, fontWeight: on ? '700' : '600' }]}>
        {label}
      </Text>
    </Press>
  );
}

function CreateButton({ label, onPress }: { label: string; onPress: () => void }) {
  const pressed = useSharedValue(0);
  const disc = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - 0.12 * pressed.get() }, { rotate: `${45 * pressed.get()}deg` }],
  }));
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      scaleTo={1}
      haptic={false}
      onPressIn={() => pressed.set(withTiming(1, { duration: 220, easing: SPRING }))}
      onPressOut={() => pressed.set(withTiming(0, { duration: 220, easing: SPRING }))}
      onPress={() => {
        tap();
        onPress();
      }}
      style={styles.createItem}
    >
      <Animated.View style={[styles.create, disc]}>
        <Icon name="add" size={30} weight={700} color={color.white} />
      </Animated.View>
      {/* One word a line under the disc: "Create" over "Post". */}
      <Text numberOfLines={2} style={[styles.label, { color: color.blue, fontWeight: '700', marginTop: 7, textAlign: 'center', lineHeight: 13 }]}>
        {label.replace(' ', '\n')}
      </Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 100 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'visible', boxShadow: '0 -2px 12px rgba(0,0,0,0.06)', borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  side: { flex: 1, flexDirection: 'row' },
  item: { flex: 1, alignItems: 'center', paddingTop: 10, gap: 4, height: BODY },
  createItem: { alignItems: 'center', marginTop: -APRON, height: BODY + APRON },
  pill: { position: 'absolute', top: 7, left: 0, height: 32, borderRadius: radius.pill, backgroundColor: color.blueTint },
  label: { fontSize: 12, lineHeight: 14 },
  labelNarrow: { fontSize: 10.5, lineHeight: 14 },
  badge: { position: 'absolute', top: -6, right: -10, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: radius.pill, borderWidth: 2, borderColor: color.white, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  dot: { position: 'absolute', top: -2, right: -4, width: 9, height: 9, borderRadius: radius.pill, backgroundColor: WAIT_RED, borderWidth: 1.5, borderColor: color.white },
  create: {
    width: CREATE,
    height: CREATE,
    borderRadius: radius.pill,
    backgroundColor: color.blue,
    borderWidth: 5,
    borderColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 6px 18px rgba(27,166,238,0.38)',
  },
});

export { motion as tabBarMotion };
