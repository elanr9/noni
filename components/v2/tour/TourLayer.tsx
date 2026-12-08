// The layer a walkthrough is drawn on: the whole screen dimmed but for the
// thing the step points at, and a card with the step's words beside it. It
// takes every touch while it is up, so only its own buttons do anything. The
// spotlight slides from one target to the next; the card sits on whichever
// side of the target has the room, never over it.
//
// A screen hosts one with <TourLayer screen="name" />, laid over its whole
// window. It draws nothing unless a tour is on a step for that screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import { useAuth } from '../../../lib/auth';
import { markTourSeen, measureTarget, useTour, type TourRect } from '../../../lib/tour';
import { color, motion, radius, shadow } from '../../../theme/v2';
import { Icon } from '../Icon';
import { Press } from '../Press';

/** Dark enough to set the target apart, light enough that the screen behind is still plainly there. */
const DIM_OPACITY = 0.38;
const AnimatedPath = Animated.createAnimatedComponent(Path);
/** The spotlight is the target's own box, edge for edge: nothing beside it is ever lit (owner, 2026-12-08). */
const PAD = 0;
/** Air between the spotlight and the card. */
const GAP = 14;
const SIDE = 16;
const MOVE = { duration: 280, easing: motion.ease };
/** How often the target's place is read, and for how long, before it is taken as it is. */
const READ_EVERY = 90;
const READ_FOR = 1600;

export function TourLayer({ screen }: { screen: string }) {
  const tour = useTour((s) => s.tour);
  const at = useTour((s) => s.at);
  const step = tour?.steps[at] ?? null;
  const active = !!step && step.screen === screen;
  const target = active ? step.target : null;
  const router = useRouter();
  const { profile } = useAuth();
  const meId = profile?.id ?? null;
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  // The target's place, kept with its name so one step's answer is never drawn for the next.
  const [found, setFound] = useState<{ id: string; rect: TourRect } | null>(null);
  const rect = found && found.id === target ? found.rect : null;
  // A fair guess until the card has been laid out once, so it is never held back waiting on its own height.
  const [tipH, setTipH] = useState(190);

  const finish = useCallback(() => {
    const t = useTour.getState().tour;
    if (t && meId) void markTourSeen(t.id, meId);
    useTour.getState().stop();
  }, [meId]);

  /** The last step's button: the tour ends, and it leaves the person where the tour says to. */
  const done = useCallback(() => {
    const s = useTour.getState();
    const from = s.tour?.steps[s.at]?.screen;
    const end = s.tour?.finish;
    finish();
    if (from && end) end(from, { push: (href) => router.push(href as Href), back: () => router.back() });
  }, [finish, router]);

  const move = useCallback(
    (to: number) => {
      const t = useTour.getState().tour;
      const from = t?.steps[useTour.getState().at];
      const next = t?.steps[to];
      if (!t || !from || !next) return finish();
      useTour.getState().go(to);
      if (next.screen !== from.screen) t.navigate?.(from.screen, next.screen, { push: (href) => router.push(href as Href), back: () => router.back() });
    },
    [finish, router],
  );

  // Find the target, and wait for it to stop moving: a sheet sliding up or a screen being pushed carries its
  // target with it, and a spotlight that chased it would jitter. It is taken once two reads in a row agree, and
  // only then does the spotlight open and the card come in. A step whose target never shows is passed over.
  const [lost, setLost] = useState<string | null>(null);
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
  }, [move]);
  useEffect(() => {
    if (!target) return;
    let live = true;
    let last: TourRect | null = null;
    let settled = false;
    const began = Date.now();
    const same = (a: TourRect, b: TourRect) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
    const take = (r: TourRect) => {
      settled = true;
      setFound((f) => (f && f.id === target && same(f.rect, r) ? f : { id: target, rect: r }));
    };
    const timer = setInterval(() => {
      if (settled) return;
      void measureTarget(target).then((r) => {
        if (!live || settled) return;
        if (r && last && same(r, last)) return take(r);
        last = r;
        if (Date.now() - began < READ_FOR) return;
        // Out of time: where it was last seen will do; with nothing seen, an optional step is skipped and any other shows its card alone.
        if (last) return take(last);
        settled = true;
        const st = useTour.getState();
        if (st.tour?.steps[st.at]?.optional) moveRef.current(st.at + 1);
        else setLost(target);
      });
    }, READ_EVERY);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [target]);

  // The person left the tour's screen themselves (a back swipe): it ends, and the app is theirs again.
  useFocusEffect(
    useCallback(() => {
      const s = useTour.getState();
      const now = s.tour?.steps[s.at];
      if (now && screen === 'home' && now.screen !== 'home' && Date.now() - s.movedAt > 1200) finish();
    }, [screen, finish]),
  );

  // The dim is one shape the size of the screen with a rounded hole cut out of it (even-odd), so nothing bigger
  // than the screen is ever drawn. The hole slides and reshapes between targets.
  const x = useSharedValue(W / 2);
  const y = useSharedValue(H / 2);
  const w = useSharedValue(0);
  const h = useSharedValue(0);
  const r = useSharedValue(0);
  const placed = useRef(false);
  const corner = step?.radius ?? 16;
  useEffect(() => {
    if (!rect) return;
    const to = { x: rect.x - PAD, y: rect.y - PAD, w: rect.w + PAD * 2, h: rect.h + PAD * 2, r: Math.min(corner + PAD, (rect.h + PAD * 2) / 2) };
    if (!placed.current) {
      // The first target on a screen: the spotlight opens out from its middle. After that it slides.
      x.set(to.x + to.w / 2);
      y.set(to.y + to.h / 2);
      w.set(0);
      h.set(0);
      r.set(to.r);
    }
    x.set(withTiming(to.x, MOVE));
    y.set(withTiming(to.y, MOVE));
    w.set(withTiming(to.w, MOVE));
    h.set(withTiming(to.h, MOVE));
    r.set(withTiming(to.r, MOVE));
    placed.current = true;
  }, [rect, corner, x, y, w, h, r]);
  useEffect(() => {
    // A new visit to this screen starts the spotlight where its first target is, not where the last one was.
    if (!active) placed.current = false;
  }, [active]);
  const dim = useAnimatedProps(() => {
    const hx = x.get();
    const hy = y.get();
    const hw = Math.max(0, w.get());
    const hh = Math.max(0, h.get());
    const rr = Math.max(0, Math.min(r.get(), hw / 2, hh / 2));
    const hole = hw > 0 && hh > 0 ? ` M${hx + rr} ${hy} H${hx + hw - rr} A${rr} ${rr} 0 0 1 ${hx + hw} ${hy + rr} V${hy + hh - rr} A${rr} ${rr} 0 0 1 ${hx + hw - rr} ${hy + hh} H${hx + rr} A${rr} ${rr} 0 0 1 ${hx} ${hy + hh - rr} V${hy + rr} A${rr} ${rr} 0 0 1 ${hx + rr} ${hy} Z` : '';
    return { d: `M0 0 H${W} V${H} H0 Z${hole}` };
  });

  if (!active || !step || !tour) return null;

  // The card goes under a target in the top half and over one in the bottom half, inside the safe area.
  const below = rect ? rect.y + rect.h / 2 < H / 2 : false;
  const top = !rect
    ? Math.max(insets.top + 12, (H - tipH) / 2)
    : below
      ? Math.min(rect.y + rect.h + PAD + GAP, H - insets.bottom - 12 - tipH)
      : Math.max(insets.top + 12, rect.y - PAD - GAP - tipH);
  const last = at === tour.steps.length - 1;

  return (
    <Animated.View entering={FadeIn.duration(240)} exiting={FadeOut.duration(240)} style={[StyleSheet.absoluteFill, { zIndex: 1000 }]} accessibilityViewIsModal>
      {/* Takes every touch: nothing under the walkthrough can be pressed. */}
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => undefined} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={W} height={H}>
          <AnimatedPath animatedProps={dim} fill="#000000" fillOpacity={DIM_OPACITY} fillRule="evenodd" />
        </Svg>
      </View>
      {/* The card waits for its target to be still, so it comes in once, in its place. */}
      {rect || lost === target ? (
      <Animated.View key={at} entering={FadeIn.duration(240)} onLayout={(e) => setTipH(Math.round(e.nativeEvent.layout.height))} style={[styles.tip, { top, left: SIDE, right: SIDE }]}>
        {/* A small point on the card's edge, aimed at what it is talking about. */}
        {rect ? <View pointerEvents="none" style={[styles.point, below ? { top: -6 } : { bottom: -6 }, { left: Math.max(22, Math.min(W - SIDE * 2 - 36, rect.x + rect.w / 2 - SIDE - 7)) }]} /> : null}
        <Text accessibilityRole="header" style={styles.title}>{step.title}</Text>
        <Text style={styles.body}>{step.body}</Text>
        <View style={styles.foot}>
          {/* Where they are: a short bar for this step among dots for the rest. */}
          <View accessible accessibilityLabel={`Step ${at + 1} of ${tour.steps.length}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {tour.steps.map((_, i) => (
              <View key={i} style={[styles.dot, i === at ? styles.dotOn : i < at ? { backgroundColor: color.blueSoft } : null]} />
            ))}
          </View>
          <View style={{ flex: 1 }} />
          {at > 0 ? (
            <Press accessibilityRole="button" accessibilityLabel="Back" onPress={() => move(at - 1)} hitSlop={8} style={styles.back}>
              <Icon name="chevron_left" size={22} color={color.ink} />
            </Press>
          ) : null}
          <Press accessibilityRole="button" onPress={() => (last ? done() : move(at + 1))} style={styles.next}>
            <Text style={styles.nextText}>{step.next ?? 'Next'}</Text>
            <Icon name="arrow_forward" size={18} weight={700} color={color.white} />
          </Press>
        </View>
      </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tip: { position: 'absolute', paddingTop: 20, paddingHorizontal: 20, paddingBottom: 16, borderRadius: 24, backgroundColor: color.card, ...shadow.float },
  point: { position: 'absolute', width: 14, height: 14, borderRadius: 3, backgroundColor: color.card, transform: [{ rotate: '45deg' }] },
  title: { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.4, color: color.ink },
  body: { marginTop: 6, fontSize: 15, lineHeight: 21, fontWeight: '500', color: color.grey4 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18 },
  dot: { width: 6, height: 6, borderRadius: radius.pill, backgroundColor: color.grey2 },
  dotOn: { width: 18, backgroundColor: color.blue },
  back: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' },
  next: { height: 44, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', gap: 6, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  nextText: { fontSize: 16, fontWeight: '700', color: color.white },
});
