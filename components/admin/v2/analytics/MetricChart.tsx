// The big chart: each metric over time as a smooth line on a soft fill of its own colour, round
// numbers on the axis, a few dates under it. With two or three metrics picked each line fills the plot
// on its own scale: the first reads against the left axis, the second against the right, both in the
// line's colour and both on the same rules. Tap, hold or drag to pick a day:
// a cursor lands on it and stays, and the screen around shows that day's numbers and posts. A tap on the
// picked day lets it go. A drag that turns out to be a scroll leaves the pick as it was.
// The line draws in from the left whenever the span or the metric changes.
import { useEffect, useId, useState } from 'react';
import { Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { color, motion, radius, shadow } from '../../../../theme/v2';
import { tap, useSwipeBlock } from '../../../v2';
import { niceTicks, roundStep } from './series';

// Room for the longest axis number, "$37.5k".
const GUTTER = 44;
const RIGHT = 8;
const TOP = 26;
const AXIS = 22;
// How far the date pill may hang past the plot, into the card's own padding, to stay over its line.
const PILL_OVER = 8;

/** A smooth path through the points that never dips past them (monotone cubic). */
export function smoothPath(pts: readonly (readonly [number, number])[]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${pts[0][0]} ${pts[0][1]}`;
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) s.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0] || 1));
  const m: number[] = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (s[i - 1] * s[i] <= 0) continue;
    const h0 = pts[i][0] - pts[i - 1][0];
    const h1 = pts[i + 1][0] - pts[i][0];
    const p = (s[i - 1] * h1 + s[i] * h0) / (h0 + h1);
    m[i] = Math.sign(s[i]) * Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), 0.5 * Math.abs(p)) * 2;
  }
  m[0] = n > 2 ? (3 * s[0] - m[1]) / 2 : s[0];
  m[n - 1] = n > 2 ? (3 * s[n - 2] - m[n - 2]) / 2 : s[n - 2];
  if (m[0] * s[0] < 0) m[0] = 0;
  if (m[n - 1] * s[n - 2] < 0) m[n - 1] = 0;
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = (pts[i + 1][0] - pts[i][0]) / 3;
    d += ` C${(pts[i][0] + dx).toFixed(2)} ${(pts[i][1] + dx * m[i]).toFixed(2)} ${(pts[i + 1][0] - dx).toFixed(2)} ${(pts[i + 1][1] - dx * m[i + 1]).toFixed(2)} ${pts[i + 1][0].toFixed(2)} ${pts[i + 1][1].toFixed(2)}`;
  }
  return d;
}

export type ChartSeries = {
  key: string;
  values: number[];
  color: string;
  format: (n: number) => string;
};

export interface MetricChartProps {
  /** One line each. Two or more share the plot, each on its own scale, so their shapes compare. */
  series: ChartSeries[];
  /** One per point: what the cursor calls it. */
  labels: string[];
  /** The picked point, or null. It stays picked after the finger lifts. */
  sel: number | null;
  onSel: (i: number | null) => void;
  /** False when a point is not a day (all time): the chart only shows, nothing is picked. */
  pickable?: boolean;
  /** The last point runs up to now: the right end of the axis reads Today. */
  endsToday?: boolean;
  /** Changes when the span or the lines do; replays the draw in. */
  k: string;
  height: number;
}

export function MetricChart({ series, labels, sel, onSel, pickable = true, endsToday = false, k, height }: MetricChartProps) {
  const id = useId();
  const [width, setWidth] = useState(0);
  const [pillW, setPillW] = useState(56);
  const n = labels.length;
  const solo = series.length === 1;
  const gutter = GUTTER;
  // A second line has its own numbers down the right side.
  const right = solo ? RIGHT : GUTTER;
  const plotW = Math.max(1, width - gutter - right);
  const plotH = Math.max(1, height - TOP - AXIS);
  const base = TOP + plotH;

  const x = (i: number) => gutter + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  // Every line shares the first line's rules, so each axis number sits on a rule.
  const firstTicks = niceTicks(Math.max(0, ...(series[0]?.values ?? [0])));
  const steps = firstTicks.length > 1 ? firstTicks.length - 1 : 3;
  const drawn = series.map((s, j) => {
    const max = Math.max(0, ...s.values);
    const top = max <= 0 ? 1 : j === 0 ? firstTicks[firstTicks.length - 1] : roundStep(max / steps) * steps;
    const y = (v: number) => base - (Math.max(0, v) / top) * plotH;
    const pts = s.values.map((v, i) => [x(i), y(v)] as const);
    const line = smoothPath(pts);
    const area = n > 1 && max > 0 ? `${line} L${pts[n - 1][0].toFixed(2)} ${base} L${pts[0][0].toFixed(2)} ${base} Z` : '';
    return { ...s, top, pts, line, area, flat: max <= 0 };
  });
  const first = drawn[0];
  const second = drawn[1];
  /** The numbers down one side: every rule for a line with something on it, only the zero for a flat one. */
  const axis = (s: (typeof drawn)[number] | undefined) => {
    let last: string | null = null;
    return Array.from({ length: steps + 1 }, (_, i) => {
      if (!s || (s.flat && i > 0)) return null;
      const label = s.format((s.top * i) / steps);
      if (label === last) return null;
      last = label;
      return label;
    });
  };
  const leftAxis = axis(first);
  const rightAxis = axis(second);
  const rules = Array.from({ length: steps + 1 }, (_, i) => ({ y: base - (i / steps) * plotH, zero: i === 0 }));

  // Draw in from the left.
  const reveal = useSharedValue(0);
  useEffect(() => {
    reveal.set(0);
    reveal.set(withTiming(1, { duration: 620, easing: motion.ease }));
  }, [k, reveal]);
  const revealStyle = useAnimatedStyle(() => ({
    width: gutter + (plotW + RIGHT) * reveal.get(),
  }));

  const at = (px: number) => Math.max(0, Math.min(n - 1, Math.round(((px - gutter) / plotW) * (n - 1))));
  const pick = (px: number) => {
    if (n > 0) onSel(at(px));
  };
  /** The empty plot over the line at this point. */
  const above = (px: number, py: number) => n > 0 && py < Math.min(base, ...drawn.map((s) => s.pts[at(px)]?.[1] ?? base)) - 12;
  // A tick in the hand for every point the cursor lands on.
  useEffect(() => {
    if (sel != null) tap();
  }, [sel]);
  const block = useSwipeBlock();
  // One touch: what was picked before it, and whether it became a drag or a tap.
  const touchId = useSharedValue(0);
  const before = useSharedValue(-1);
  const dragged = useSharedValue(false);
  const tapped = useSharedValue(false);
  // A touch on the empty plot with a day picked: nothing moves until it is a hold or a drag, so a tap there only clears.
  const down = useSharedValue(false);
  const held = useSharedValue(false);
  const pan = Gesture.Pan()
    .enabled(pickable)
    .runOnJS(true)
    .activeOffsetX([-4, 4])
    .failOffsetY([-14, 14])
    .onBegin((e) => {
      touchId.set(touchId.get() + 1);
      before.set(sel ?? -1);
      dragged.set(false);
      tapped.set(false);
      held.set(false);
      down.set(true);
      if (sel == null || !above(e.x, e.y)) {
        pick(e.x);
        return;
      }
      const id = touchId.get();
      const px = e.x;
      setTimeout(() => {
        if (touchId.get() !== id || !down.get() || dragged.get()) return;
        held.set(true);
        pick(px);
      }, 180);
    })
    .onStart(() => {
      dragged.set(true);
    })
    .onUpdate((e) => pick(e.x))
    .onFinalize(() => {
      down.set(false);
      if (dragged.get()) return;
      const id = touchId.get();
      const was = before.get();
      // Neither a drag nor a tap: the page was scrolled from here. Put the pick back.
      setTimeout(() => {
        if (touchId.get() === id && !tapped.get()) onSel(was < 0 ? null : was);
      }, 60);
    });
  const press = Gesture.Tap()
    .enabled(pickable)
    .runOnJS(true)
    .maxDuration(60000)
    .maxDistance(12)
    .onEnd((e, ok) => {
      if (!ok || n === 0) return;
      tapped.set(true);
      // A hold already landed on its day; it stays.
      if (held.get()) return;
      const i = at(e.x);
      // With a day picked, a tap on the empty plot above the line lets it go.
      onSel((before.get() >= 0 && above(e.x, e.y)) || before.get() === i ? null : i);
    });
  const gesture = Gesture.Simultaneous(pan, press);

  // A handful of dates under the line: the ends and even steps between.
  const marks = n <= 4 ? labels.map((_, i) => i) : [0, 1, 2, 3].map((j) => Math.round((j / 3) * (n - 1)));
  const cur = pickable && sel != null && sel < n ? sel : null;
  const cx = cur != null ? x(cur) : 0;

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ height }} {...block} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} accessibilityRole="adjustable" accessibilityLabel="Chart">
        {width > 0 ? (
          <>
            <Svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
              {rules.map((r, j) => (
                <Line key={j} x1={gutter} x2={gutter + plotW + (solo ? RIGHT : 0)} y1={r.y} y2={r.y} stroke={r.zero ? color.grey2 : color.grey1} strokeWidth={1} />
              ))}
            </Svg>
            {[leftAxis, solo ? [] : rightAxis].map((side, k) =>
              side.map((label, j) =>
                label != null ? (
                  <Text
                    key={`${k}:${j}`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={{
                      position: 'absolute',
                      left: k === 0 ? 0 : gutter + plotW + 8,
                      width: GUTTER - 8,
                      top: rules[j].y - 7,
                      textAlign: k === 0 ? 'right' : 'left',
                      fontSize: 10,
                      lineHeight: 14,
                      fontWeight: solo ? '600' : '700',
                      // With two axes each wears its line's colour, so it is plain which numbers are whose.
                      color: solo ? color.grey3 : (k === 0 ? first : second)?.color,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {label}
                  </Text>
                ) : null,
              ),
            )}
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  height,
                  overflow: 'hidden',
                },
                revealStyle,
              ]}
            >
              <Svg width={width} height={height}>
                <Defs>
                  {drawn.map((s, j) => (
                    <LinearGradient key={s.key} id={`${id}${j}`} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={s.color} stopOpacity={solo ? 0.24 : 0.16} />
                      <Stop offset="1" stopColor={s.color} stopOpacity={0} />
                    </LinearGradient>
                  ))}
                </Defs>
                {drawn.map((s, j) => (s.area ? <Path key={s.key} d={s.area} fill={`url(#${id}${j})`} /> : null))}
                {drawn.map((s) => (
                  <Path key={s.key} d={s.line} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                ))}
                {n > 0 && cur == null ? drawn.map((s) => <Circle key={s.key} cx={s.pts[n - 1][0]} cy={s.pts[n - 1][1]} r={4.5} fill={s.color} stroke={color.card} strokeWidth={2} />) : null}
              </Svg>
            </Animated.View>
            {marks.map((i, j) => {
              const edge = j === 0 ? 'left' : j === marks.length - 1 && marks.length > 1 ? 'right' : 'center';
              const w = 64;
              // The right end of the line is now.
              const today = endsToday && n > 1 && i === n - 1;
              const left = edge === 'left' ? x(i) - 2 : edge === 'right' ? x(i) - w + RIGHT : x(i) - w / 2;
              return (
                <Text
                  key={i}
                  numberOfLines={1}
                  style={{
                    position: 'absolute',
                    top: base + 6,
                    left,
                    width: w,
                    textAlign: edge,
                    fontSize: 11,
                    lineHeight: 14,
                    fontWeight: today ? '700' : '600',
                    color: today ? color.ink : color.grey3,
                  }}
                >
                  {today ? 'Today' : labels[i]?.split(' to ')[0]}
                </Text>
              );
            })}
            {cur != null ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                }}
              >
                <View
                  style={{
                    position: 'absolute',
                    left: cx - 0.5,
                    top: TOP - 4,
                    width: 1,
                    height: plotH + 4,
                    backgroundColor: color.grey3,
                  }}
                />
                {drawn.map((s) => (
                  <View
                    key={s.key}
                    style={{
                      position: 'absolute',
                      left: cx - 7,
                      top: s.pts[cur][1] - 7,
                      width: 14,
                      height: 14,
                      borderRadius: radius.pill,
                      backgroundColor: s.color,
                      borderWidth: 2.5,
                      borderColor: color.card,
                      ...shadow.create,
                    }}
                  />
                ))}
                <View
                  onLayout={(e) => setPillW(e.nativeEvent.layout.width)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    // Centred on its line; at either end it stops at the card's edge, still over the line.
                    left: Math.max(-PILL_OVER, Math.min(width + PILL_OVER - pillW, cx - pillW / 2)),
                  }}
                >
                  {/* The day and what each line reads on it, each figure behind a dot of its line's colour. */}
                  <View
                    style={{
                      height: 24,
                      paddingHorizontal: 10,
                      borderRadius: radius.pill,
                      backgroundColor: color.ink,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, fontWeight: '600', color: color.grey2 }}>
                      {labels[cur]}
                    </Text>
                    {drawn.map((s) => (
                      <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <View style={{ width: 7, height: 7, borderRadius: radius.pill, backgroundColor: s.color }} />
                        <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, fontWeight: '800', color: color.white, fontVariant: ['tabular-nums'] }}>
                          {s.format(s.values[cur] ?? 0)}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    </GestureDetector>
  );
}
