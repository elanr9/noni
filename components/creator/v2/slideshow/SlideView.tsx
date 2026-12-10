// One slide as the post shows it: the photo through its crop (or the dark
// empty frame), pictures, then the words. Thumbnails pass `base`, the width
// the editor stage draws at: the slide is laid out at that size and scaled
// down, so every line breaks on the same word it does on the stage.
import type { ReactNode } from 'react';
import { Image, View } from 'react-native';

import type { ClipDoc, StOverlay } from '../../../../lib/brief-library';
import { editor } from '../../../../theme/v2';
import { GradientFill, OverlayFill, PlayBadge, useOverlayShape } from '../../../admin/v2/newbrief/ClipFrame';
import { StTextView } from '../../../v2/StTextView';
import type { SlideCrop } from '../slides/model';

/** A slide in the editor: its words and pictures, and for a creator the photo behind them. */
export type EdSlide = {
  id: string;
  doc: ClipDoc;
  photo?: string | null;
  crop?: SlideCrop | null;
  /** The photo's width over its height, so the crop knows how much of it lies outside the frame. */
  aspect?: number | null;
  /** What picture belongs here, from the brief. */
  hint?: string;
};

const FRAME: readonly [string, string] = [editor.panelTop, editor.panel];

/** The most a photo is zoomed, and the size the crop's own copy of it is laid out at so it stays sharp all the way in. */
export const CROP_MAX = 3;

/**
 * The transform of the crop's copy of the photo, which is laid out CROP_MAX times its covering size (cropBox): the
 * zoom it shows is a scale down from that, so the phone never stretches a small drawing of the photo. The move is
 * counted in the zoomed photo's own measure, as the cut for the post counts it.
 */
export function cropTransform(c: SlideCrop, width: number, height: number) {
  'worklet';
  return [{ scale: c.z / CROP_MAX }, { translateX: (c.x / 100) * width * CROP_MAX }, { translateY: (c.y / 100) * height * CROP_MAX }];
}

/**
 * Where the whole photo lies when it covers a frame at a zoom: as large as the frame one way and larger the other,
 * centred, so the parts outside the frame are there to be moved into view. With no shape known it is the frame itself.
 */
export function photoBox(aspect: number | null | undefined, width: number, height: number, zoom = 1) {
  const a = aspect && aspect > 0 ? aspect : width / height;
  const w = Math.max(width, height * a) * zoom;
  const h = Math.max(height, width / a) * zoom;
  return { position: 'absolute' as const, left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
}

/** The crop's copy of the photo: see cropTransform. */
export const cropBox = (aspect: number | null | undefined, width: number, height: number) => photoBox(aspect, width, height, CROP_MAX);

/**
 * The photo through its crop. It is laid out at the size it shows (never drawn small and stretched by a transform),
 * so a zoomed photo is drawn from its own pixels and stays as sharp as the file is.
 */
export function SlidePhoto({ uri, crop, aspect, width, height }: { uri: string; crop?: SlideCrop | null; aspect?: number | null; width: number; height: number }) {
  const c = crop ?? { z: 1, x: 0, y: 0 };
  const box = photoBox(aspect, width, height, c.z);
  return <Image source={{ uri }} resizeMode="cover" style={{ ...box, left: box.left + (c.x / 100) * width * c.z, top: box.top + (c.y / 100) * height * c.z }} />;
}

/** A placed picture or recording on a slide, at the file's own shape or its crop, as the editor shows it. */
function SlidePic({ o, w, h }: { o: StOverlay; w: number; h: number }) {
  const shape = useOverlayShape(o);
  const ow = (o.w / 100) * w;
  const oh = ow / shape;
  return (
    <View style={{ position: 'absolute', left: (o.x / 100) * w - ow / 2, top: (o.y / 100) * h - oh / 2, width: ow, height: oh, overflow: 'hidden' }}>
      <OverlayFill o={o} />
      {o.kind === 'video' ? <PlayBadge size={Math.max(12, Math.min(28, ow * 0.22))} /> : null}
    </View>
  );
}

export function SlideView({ slide, width, height, base, radius = 0, texts = true, children }: { slide: EdSlide; width: number; height: number; base?: number; radius?: number; texts?: boolean; children?: ReactNode }) {
  const w = base && base > width ? base : width;
  const h = (w * height) / width;
  const body = (
    <>
      {slide.photo ? <SlidePhoto uri={slide.photo} crop={slide.crop} aspect={slide.aspect} width={w} height={h} /> : <GradientFill colors={FRAME} />}
      {texts
        ? slide.doc.overlays.map((o) => <SlidePic key={o.id} o={o} w={w} h={h} />)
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
