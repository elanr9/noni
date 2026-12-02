import { assert, assertEquals } from 'jsr:@std/assert@1';
import { boxesForFrame, instagramCropFor, isCentredCover, refitCropToAspect } from './slideInstagram.ts';
import { textBand } from './renderTimeline.ts';

const IG = { width: 1080, height: 1350 };
const box = (y: number, text = 'Stop doing this', size = 0.06) => ({ text, x: 0.5, y, size, color: '#FFFFFF', bg: false });
const span = (b: ReturnType<typeof box>) => {
  const band = textBand(b);
  const half = ((band.bottom - band.top) * 1920) / 2;
  return { top: b.y * IG.height - half, bottom: b.y * IG.height + half };
};

Deno.test('an untouched 9:16 window refits to the middle 4:5 of the photo', () => {
  const source = { width: 1500, height: 2000 };
  const crop = { x: 188, y: 0, width: 1125, height: 2000 };
  const ig = refitCropToAspect(crop, source, 0.8);
  assertEquals(ig, { x: 0, y: 63, width: 1500, height: 1875 });
  assert(isCentredCover(ig, source, 0.8));
});

Deno.test('a zoomed and panned window keeps its centre and zoom on Instagram', () => {
  const source = { width: 1500, height: 2000 };
  // Zoomed 2x onto the top left of the photo.
  const crop = { x: 0, y: 0, width: 562, height: 1000 };
  const ig = refitCropToAspect(crop, source, 0.8);
  assertEquals(ig.height, 1000);
  assertEquals(ig.width, 800);
  assertEquals(ig.y, 0);
  // Centre x would be 281; the window is clamped to the photo's left edge.
  assertEquals(ig.x, 0);
  assert(Math.abs(ig.width / ig.height - 0.8) < 0.002);
});

Deno.test('the whole-photo crop old builds sent is replaced by the creator framing', () => {
  const source = { width: 1500, height: 2000 };
  const crop = { x: 900, y: 1000, width: 562, height: 1000 };
  const sent = { x: 0, y: 63, width: 1500, height: 1875 };
  const ig = instagramCropFor({ crop, instagramCrop: sent, source, aspect: 0.8 });
  assertEquals(ig, { x: 700, y: 1000, width: 800, height: 1000 });
});

Deno.test('a crop the creator set for Instagram is kept', () => {
  const source = { width: 1500, height: 2000 };
  const own = { x: 100, y: 300, width: 800, height: 1000 };
  assertEquals(instagramCropFor({ crop: { x: 0, y: 0, width: 1125, height: 2000 }, instagramCrop: own, source, aspect: 0.8 }), own);
  // No pixel size on the asset: nothing to compare against, the sent crop stands.
  assertEquals(instagramCropFor({ crop: null, instagramCrop: own, source: null, aspect: 0.8 }), own);
  assertEquals(instagramCropFor({ crop: null, instagramCrop: null, source: null, aspect: 0.8 }), null);
});

Deno.test('a lone box keeps its place as a fraction of the frame', () => {
  const out = boxesForFrame([box(0.3)], IG);
  assertEquals(out[0].y, 0.3);
});

Deno.test('boxes stacked close on 9:16 do not run into each other on 4:5', () => {
  const a = box(0.42, 'Three things I wish I knew before my first year of college');
  const b = box(0.5, 'Number two changed everything for me and my whole family');
  const [oa, ob] = boxesForFrame([a, b], IG);
  // Never further apart than the creator had them, and clear of each other
  // or exactly as close as they were on 9:16.
  const gapPx = (ob.y - oa.y) * IG.height;
  const wasPx = (b.y - a.y) * 1920;
  assert(gapPx <= wasPx + 0.5);
  const clear = span(oa).bottom <= span(ob).top;
  assert(clear || Math.abs(gapPx - wasPx) < 0.5);
  assert(gapPx > (b.y - a.y) * IG.height);
  // The pair stays centred where it was.
  assert(Math.abs((oa.y + ob.y) / 2 - 0.46) < 1e-9);
});

Deno.test('order in the list is kept whatever the order on screen', () => {
  const low = box(0.8, 'low');
  const high = box(0.2, 'high');
  const out = boxesForFrame([low, high], IG);
  assertEquals(out[0].text, 'low');
  assertEquals(out[1].text, 'high');
  assert(out[1].y < out[0].y);
});

Deno.test('text near an edge stays inside the frame', () => {
  const [top] = boxesForFrame([box(0.01)], IG);
  assert(span(top).top >= 23.5);
  const [bottom] = boxesForFrame([box(0.995)], IG);
  assert(span(bottom).bottom <= IG.height - 23.5);
});
