// One slide as the post shows it: the photo through its crop (or the dark
// empty frame), pictures, then the words. Thumbnails pass `base`, the width
// the editor stage draws at: the slide is laid out at that size and scaled
// down, so every line breaks on the same word it does on the stage.
import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import type { ClipDoc } from '../../../../lib/brief-library';
import { editor } from '../../../../theme/v2';
import { GradientFill, MediaFill, PlayBadge, overlayAspect, overlaySrc } from '../../../admin/v2/newbrief/ClipFrame';
import { StTextView } from '../../../v2/StTextView';
import type { SlideCrop } from '../slides/model';

/** A slide in the editor: its words and pictures, and for a creator the photo behind them. */
export type EdSlide = {
  id: string;
  doc: ClipDoc;
  photo?: string | null;
  crop?: SlideCrop | null;
  /** What picture belongs here, from the brief. */
  hint?: string;
};

const FRAME: readonly [string, string] = [editor.panelTop, editor.panel];

export function SlidePhoto({ uri, crop, width, height }: { uri: string; crop?: SlideCrop | null; width: number; height: number }) {
  const c = crop ?? { z: 1, x: 0, y: 0 };
  return <Image source={{ uri }} resizeMode="cover" style={[StyleSheet.absoluteFill, { transform: [{ translateX: (c.x / 100) * width }, { translateY: (c.y / 100) * height }, { scale: c.z }] }]} />;
}

export function SlideView({ slide, width, height, base, radius = 0, texts = true, children }: { slide: EdSlide; width: number; height: number; base?: number; radius?: number; texts?: boolean; children?: ReactNode }) {
  const w = base && base > width ? base : width;
  const h = (w * height) / width;
  const body = (
    <>
      {slide.photo ? <SlidePhoto uri={slide.photo} crop={slide.crop} width={w} height={h} /> : <GradientFill colors={FRAME} />}
      {texts
        ? slide.doc.overlays.map((o) => {
            const ow = (o.w / 100) * w;
            const oh = ow * overlayAspect(o);
            return (
              <View key={o.id} style={{ position: 'absolute', left: (o.x / 100) * w - ow / 2, top: (o.y / 100) * h - oh / 2, width: ow, height: oh, overflow: 'hidden' }}>
                <MediaFill src={overlaySrc(o)} />
                {o.kind === 'video' ? <PlayBadge size={Math.max(12, Math.min(28, ow * 0.22))} /> : null}
              </View>
            );
          })
        : null}
      {texts ? slide.doc.texts.map((x) => <StTextView key={x.id} x={x} width={w} height={h} />) : null}
    </>
  );
  return (
    <View style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: editor.panel }}>
      {w === width ? body : <View style={{ width: w, height: h, transformOrigin: 'top left', transform: [{ scale: width / w }] }}>{body}</View>}
      {children}
    </View>
  );
}
