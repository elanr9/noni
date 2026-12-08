import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { StText } from '../../lib/brief-library';
import { OVERLAY_TEXT_SPEC } from '../../lib/overlay-boxes';
import { stRender } from '../../lib/st-text';

/** The text cut at its span edges; plain pieces carry no colour or style. */
export function stSegments(x: Pick<StText, 'text' | 'spans'>): { text: string; color?: string; style?: StText['style'] }[] {
  const spans = (x.spans || []).filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const out: { text: string; color?: string; style?: StText['style'] }[] = [];
  let i = 0;
  for (const s of spans) {
    if (s.start > i) out.push({ text: x.text.slice(i, s.start) });
    out.push({ text: x.text.slice(Math.max(i, s.start), s.end), color: s.color, style: s.style });
    i = Math.max(i, s.end);
  }
  if (i < x.text.length) out.push({ text: x.text.slice(i) });
  return out.length ? out : [{ text: x.text }];
}

function ring(n: number): readonly (readonly [number, number])[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)] as const;
  });
}
/** Stroke copies sit evenly round the letter; small text needs fewer for the same edge. */
const RING_16 = ring(16);
const RING_8 = ring(8);

const alignOf = (a: StText['align']) => (a === 'left' ? 'flex-start' : a === 'right' ? 'flex-end' : 'center');

/**
 * One on-screen text as a block `width` wide, drawn the way the post shows it.
 * Bare and outlined text fill the whole width, so the stroke copies are laid
 * out in exactly the box the letters are and always break on the same words.
 * Text on a background hugs its words. `input` is a field laid over the
 * letters at the same metrics, for typing in place. `onWidth` hears how wide
 * the drawn words are (the longest line, or the background box), in px.
 */
export function StTextBlock({ x, scale, width, input, onWidth }: { x: StText; scale: number; width: number; input?: ReactNode; onWidth?: (px: number) => void }) {
  const r = stRender(x, scale);
  const boxed = x.style === 'bg' || x.style === 'inv-bg';
  const body = stSegments(x).map((seg, i) => {
    if (!seg.color && !seg.style) return seg.text;
    const sr = stRender({ ...x, color: seg.color || x.color, style: seg.style || 'none' }, scale);
    return (
      <Text key={i} style={{ color: sr.text.color, backgroundColor: sr.box.backgroundColor, borderRadius: sr.box.borderRadius }}>
        {seg.text}
      </Text>
    );
  });
  // An empty line still holds its height, so the caret has somewhere to sit.
  const shown = x.text.length ? body : ' ';

  if (boxed) {
    const padH = r.box.paddingHorizontal ?? 0;
    const padV = r.box.paddingVertical ?? 0;
    return (
      <View style={{ width, alignItems: alignOf(x.align) }}>
        <View onLayout={onWidth ? (e) => onWidth(e.nativeEvent.layout.width) : undefined} style={[r.box, input ? { minWidth: padH * 2 + 24 } : null]}>
          <Text allowFontScaling={false} style={r.text}>
            {shown}
          </Text>
          {input ? <View style={{ position: 'absolute', left: padH, right: padH, top: padV, bottom: padV }}>{input}</View> : null}
        </View>
      </View>
    );
  }

  const px = (r.text.fontSize ?? 16) * OVERLAY_TEXT_SPEC.condensed.strokeRatio;
  const offsets = r.strokeColor ? ((r.text.fontSize ?? 16) < 14 ? RING_8 : RING_16) : [];
  return (
    <View style={{ width }}>
      {offsets.map(([dx, dy], i) => (
        <Text key={i} allowFontScaling={false} style={[r.text, StyleSheet.absoluteFill, { color: r.strokeColor ?? undefined, textShadowColor: 'transparent', transform: [{ translateX: dx * px }, { translateY: dy * px }] }]}>
          {x.text}
        </Text>
      ))}
      <Text allowFontScaling={false} onTextLayout={onWidth ? (e) => onWidth(e.nativeEvent.lines.reduce((m, l) => Math.max(m, l.width), 0)) : undefined} style={r.text}>
        {shown}
      </Text>
      {input ? <View style={StyleSheet.absoluteFill}>{input}</View> : null}
    </View>
  );
}

/**
 * One on-screen text placed in a frame of `width` x `height`: percent
 * coordinates, the block centred on x,y the way the editor and the render
 * place it.
 */
export function StTextView({ x, width, height, style }: { x: StText; width: number; height: number; style?: StyleProp<ViewStyle> }) {
  const w = ((x.w || 70) / 100) * width;
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', left: (x.x / 100) * width - w / 2, top: (x.y / 100) * height, width: w, transform: [{ translateY: '-50%' }] }, style]}>
      <StTextBlock x={x} scale={width / 300} width={w} />
    </View>
  );
}
