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
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import { useAuth } from '../../../lib/auth';
import { markTourSeen, measureTarget, useTour, type TourRect } from '../../../lib/tour';
import { color, motion, radius, shadow } from '../../../theme/v2';
import { Press } from '../Press';

const DIM = 'rgba(0,0,0,0.65)';
/** Thick enough to cover any phone from a hole anywhere on it. */
const EDGE = 2400;
/** Air between the target and the spotlight's edge. */
const PAD = 6;
/** Air between the spotlight and the card. */
const GAP = 14;
const SIDE = 16;
const MOVE = { duration: 280, easing: motion.ease };
/** Reads of where the target is: it may still be sliding into place (a sheet, a pushed screen). */
const READS = [0, 140, 320, 560, 900];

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
  const [tipH, setTipH] = useState(0);

  const finish = useCallback(() => {
    const t = useTour.getState().tour;
    if (t && meId) void markTourSeen(t.id, meId);
    useTour.getState().stop();
  }, [meId]);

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

  // Find the target, and keep looking while its screen settles. A step whose target never shows is passed over.
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
  }, [move]);
  useEffect(() => {
    if (!target) return;
    let live = true;
    let hit = false;
    const timers = READS.map((ms) =>
      setTimeout(() => {
        void measureTarget(target).then((r) => {
          if (!live || !r) return;
          hit = true;
          setFound((f) => (f && f.id === target && f.rect.x === r.x && f.rect.y === r.y && f.rect.w === r.w && f.rect.h === r.h ? f : { id: target, rect: r }));
        });
      }, ms),
    );
    const giveUp = setTimeout(() => {
      const s = useTour.getState();
      if (live && !hit && s.tour?.steps[s.at]?.optional) moveRef.current(s.at + 1);
    }, READS[READS.length - 1] + 250);
    return () => {
      live = false;
      timers.forEach(clearTimeout);
      clearTimeout(giveUp);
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

  // The hole: a clear box inside a border thick enough to be the dim. It slides and reshapes between targets.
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
    const set = (v: typeof x, n: number) => v.set(placed.current ? withTiming(n, MOVE) : n);
    set(x, to.x);
    set(y, to.y);
    set(w, to.w);
    set(h, to.h);
    set(r, to.r);
    placed.current = true;
  }, [rect, corner, x, y, w, h, r]);
  useEffect(() => {
    // A new visit to this screen starts the spotlight where its first target is, not where the last one was.
    if (!active) placed.current = false;
  }, [active]);
  const hole = useAnimatedStyle(() => ({
    left: x.get() - EDGE,
    top: y.get() - EDGE,
    width: w.get() + EDGE * 2,
    height: h.get() + EDGE * 2,
    borderRadius: r.get() + EDGE,
  }));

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
    <View style={[StyleSheet.absoluteFill, { zIndex: 1000 }]} accessibilityViewIsModal>
      {/* Takes every touch: nothing under the walkthrough can be pressed. */}
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => undefined} />
      <Animated.View entering={FadeIn.duration(200)} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Animated.View style={[{ position: 'absolute', borderWidth: EDGE, borderColor: DIM }, hole]} />
      </Animated.View>
      <Animated.View key={at} entering={FadeIn.duration(220)} onLayout={(e) => setTipH(Math.round(e.nativeEvent.layout.height))} style={[styles.tip, { top, left: SIDE, right: SIDE, opacity: tipH ? 1 : 0 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <Text accessibilityRole="header" style={styles.title}>{step.title}</Text>
          <Press accessibilityRole="button" accessibilityLabel="Skip the walkthrough" onPress={finish} hitSlop={12} haptic={false}>
            <Text style={styles.skip}>Skip</Text>
          </Press>
        </View>
        <Text style={styles.body}>{step.body}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }}>
          <Text style={styles.count}>{`${at + 1} of ${tour.steps.length}`}</Text>
          <View style={{ flex: 1 }} />
          {at > 0 ? (
            <Press accessibilityRole="button" onPress={() => move(at - 1)} hitSlop={8} style={styles.back}>
              <Text style={styles.backText}>Back</Text>
            </Press>
          ) : null}
          <Press accessibilityRole="button" onPress={() => (last ? finish() : move(at + 1))} style={styles.next}>
            <Text style={styles.nextText}>{step.next ?? 'Next'}</Text>
          </Press>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  tip: { position: 'absolute', padding: 18, borderRadius: 22, backgroundColor: color.card, ...shadow.float },
  title: { flex: 1, fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.4, color: color.ink },
  skip: { fontSize: 14, lineHeight: 24, fontWeight: '600', color: color.grey4 },
  body: { marginTop: 6, fontSize: 15, lineHeight: 21, fontWeight: '500', color: color.grey4 },
  count: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: color.grey3, fontVariant: ['tabular-nums'] },
  back: { height: 42, paddingHorizontal: 16, justifyContent: 'center' },
  backText: { fontSize: 15, fontWeight: '700', color: color.grey4 },
  next: { height: 42, paddingHorizontal: 22, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  nextText: { fontSize: 15, fontWeight: '700', color: color.white },
});
