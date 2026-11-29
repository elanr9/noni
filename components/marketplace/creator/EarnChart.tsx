// "What you could earn": the campaign's own pay rule drawn as a line, views
// along the bottom and pay up the side. Drag the marker (or tap anywhere) to
// read what a post pays at that many views. Nothing here is a sample: every
// point comes from payAtViews with the listing's numbers.
import { useEffect, useMemo, useState } from 'react';
import { Text, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { earnCurve, earnScale, payAtViews, topPayCents, type CampaignTerms } from '../../../lib/marketplace';
import { fmt, money } from '../../../lib/v2-format';
import { color, num, radius, shadow, text } from '../../../theme/v2';
import { tap } from '../../v2';

const CHART_H = 132;
const TOP = 16;
const BOTTOM = 4;
/** Room either side so the marker never hangs off the card. */
const INSET = 13;
const DISC = 26;

type Terms = Pick<CampaignTerms, 'video_post_cents' | 'static_post_cents' | 'cents_per_1k_views' | 'view_pay_cap_cents' | 'min_views'>;

export function EarnChart({ terms, accent }: { terms: Terms; accent: string }) {
  const scale = useMemo(() => earnScale(terms), [terms]);
  const [width, setWidth] = useState(0);
  const [views, setViews] = useState(scale?.startViews ?? 0);
  // The chosen view count again, readable from gesture callbacks between renders.
  const cur = useSharedValue(views);
  const mx = useSharedValue(0);
  const pop = useSharedValue(1);
  const held = useSharedValue(0);

  const maxViews = scale?.maxViews ?? 1;
  const step = scale?.step ?? 1;
  const top = topPayCents(terms);
  const plotW = Math.max(1, width - INSET * 2);
  const xOf = (v: number) => INSET + (v / maxViews) * plotW;
  const yOf = (cents: number) => TOP + (1 - cents / Math.max(1, top)) * (CHART_H - TOP - BOTTOM);

  // The climb to the minimum is drawn only when it is wide enough to see; otherwise the line starts at the base pay.
  const curve = useMemo(() => {
    const pts = earnCurve(terms, maxViews);
    // With no minimum the curve already starts at the base pay: there is no climb to drop.
    const trimmed = terms.min_views > 0 && terms.min_views / maxViews < 0.02 && pts.length > 2 ? [[0, pts[2][1]] as [number, number], ...pts.slice(3)] : pts;
    // The marker reads its height between two points, so a flat rule still gets a line.
    return trimmed.length >= 2 ? trimmed : [[0, trimmed[0]?.[1] ?? 0] as [number, number], [maxViews, trimmed[0]?.[1] ?? 0] as [number, number]];
  }, [terms, maxViews]);
  // Marker height along the line: x must only ever grow, so the jump at the minimum gets a hair of width.
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [v, cents] of curve) {
    const x = xOf(v);
    xs.push(xs.length > 0 && x <= xs[xs.length - 1] ? xs[xs.length - 1] + 0.01 : x);
    ys.push(yOf(cents));
  }
  const line = curve.map(([v, cents], i) => `${i ? 'L' : 'M'}${xOf(v).toFixed(1)} ${yOf(cents).toFixed(1)}`).join(' ');
  const area = `${line} L${xOf(maxViews).toFixed(1)} ${CHART_H} L${xOf(0).toFixed(1)} ${CHART_H} Z`;

  // First layout, or a new width: put the marker where the readout says.
  useEffect(() => {
    if (width > 0) mx.set(INSET + (cur.get() / maxViews) * Math.max(1, width - INSET * 2));
  }, [width, maxViews, mx, cur]);

  const choose = (v: number) => {
    if (v === cur.get()) return;
    cur.set(v);
    setViews(v);
    tap();
    pop.set(withSequence(withTiming(1.07, { duration: 70 }), withSpring(1, { stiffness: 420, damping: 13 })));
  };
  const place = (px: number) => {
    const x = Math.min(INSET + plotW, Math.max(INSET, px));
    mx.set(x);
    choose(Math.round((((x - INSET) / plotW) * maxViews) / step) * step);
  };
  const settle = () => {
    held.set(withTiming(0, { duration: 160 }));
    mx.set(withSpring(xOf(cur.get()), { stiffness: 320, damping: 17 }));
  };
  const grab = () => held.set(withSpring(1, { stiffness: 380, damping: 16 }));

  const gesture = Gesture.Exclusive(
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-4, 4])
      .failOffsetY([-14, 14])
      .onStart((e) => {
        grab();
        place(e.x);
      })
      .onUpdate((e) => place(e.x))
      .onFinalize(() => settle()),
    Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => {
        place(e.x);
        settle();
      }),
  );

  const discStyle = useAnimatedStyle(() => {
    const y = interpolate(mx.get(), xs, ys, Extrapolation.CLAMP);
    return { transform: [{ translateX: mx.get() - DISC / 2 }, { translateY: y - DISC / 2 }, { scale: 1 + held.get() * 0.18 }] };
  });
  const stemStyle = useAnimatedStyle(() => {
    const y = interpolate(mx.get(), xs, ys, Extrapolation.CLAMP);
    return { transform: [{ translateX: mx.get() - 1 }], top: y, height: Math.max(0, CHART_H - y) };
  });
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));

  if (!scale) return null;

  const onAction = (e: AccessibilityActionEvent) => {
    const dir = e.nativeEvent.actionName === 'increment' ? 1 : e.nativeEvent.actionName === 'decrement' ? -1 : 0;
    if (!dir) return;
    choose(Math.min(maxViews, Math.max(0, cur.get() + dir * step)));
    settle();
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flexShrink: 1 }}>
          <Animated.View style={[{ alignSelf: 'flex-start', transformOrigin: 'left bottom' }, popStyle]}>
            <Text allowFontScaling={false} style={{ fontSize: 40, lineHeight: 44, fontWeight: '800', letterSpacing: -1, color: color.green, fontVariant: ['tabular-nums'] }}>
              {money(payAtViews(terms, views))}
            </Text>
          </Animated.View>
          <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'] }}>{fmt(views)} views</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={num.sm}>{money(top)}</Text>
          <Text style={[text.meta, { fontVariant: ['tabular-nums'] }]}>at {fmt(scale.capViews)} views</Text>
        </View>
      </View>

      <GestureDetector gesture={gesture}>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Views"
          accessibilityValue={{ text: `${fmt(views)} views, ${money(payAtViews(terms, views))}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={onAction}
          style={{ height: CHART_H, marginTop: 8, marginHorizontal: -INSET + 1 }}
        >
          {width > 0 ? (
            <>
              <Svg width={width} height={CHART_H} style={{ position: 'absolute', top: 0, left: 0 }}>
                <Path d={area} fill={accent} fillOpacity={0.1} />
                <Path d={line} fill="none" stroke={accent} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
              </Svg>
              <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, width: 2, borderRadius: 1, backgroundColor: accent, opacity: 0.3 }, stemStyle]} />
              <Animated.View
                pointerEvents="none"
                style={[{ position: 'absolute', top: 0, left: 0, width: DISC, height: DISC, borderRadius: radius.pill, backgroundColor: accent, borderWidth: 4, borderColor: color.card, ...shadow.create }, discStyle]}
              />
            </>
          ) : null}
        </View>
      </GestureDetector>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 }}>
        {[0, maxViews / 2, maxViews].map((v) => (
          <Text key={v} style={{ fontSize: 11, lineHeight: 14, fontWeight: '600', color: color.grey3, fontVariant: ['tabular-nums'] }}>{fmt(v)}</Text>
        ))}
      </View>
    </View>
  );
}
