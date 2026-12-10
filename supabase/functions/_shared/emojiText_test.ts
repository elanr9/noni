import { assert, assertEquals } from 'jsr:@std/assert@1';
import { emojiFileNames } from './assemble.ts';
import { buildOverlayGraph } from './ffmpegOverlay.ts';
import { layoutEmojiLine } from './ffmpegText.ts';
import { drawableOverlayText, EMOJI_WIDTH_EM, measureOverlayLine, overlayRuns, wrapOverlayLines } from './overlayTextMetrics.ts';

const FLAG = '\u{1F1FA}\u{1F1F8}';

Deno.test('a flag, a skin tone and a joined emoji are each one unit', () => {
  const runs = overlayRuns(`USA ${FLAG} \u{1F44D}\u{1F3FD}\u{1F468}\u200D\u{1F393}!`);
  assertEquals(runs.map((r) => r.emoji), [false, true, false, true, true, false]);
  assertEquals(runs[1].text, FLAG);
});

Deno.test('a sign the font has stays a letter', () => {
  assertEquals(overlayRuns('\u00A9 2026').length, 1);
});

Deno.test('an emoji measures as one emoji wide and never splits across lines', () => {
  assertEquals(measureOverlayLine(FLAG, 'condensed'), EMOJI_WIDTH_EM);
  const lines = wrapOverlayLines(FLAG.repeat(6), 2.5, 'condensed');
  assertEquals(lines, [FLAG.repeat(2), FLAG.repeat(2), FLAG.repeat(2)]);
});

Deno.test('emoji survive the drawable filter, other scripts do not', () => {
  assertEquals(drawableOverlayText(`hi \u65E5\u672C ${FLAG}`), `hi ${FLAG}`);
});

Deno.test('letters are drawn around the emoji, which sits in the gap', () => {
  const laid = layoutEmojiLine({ line: `USA ${FLAG} GO`, font: 'condensed', fontPx: 100, left: 200, baseline: 500, startMs: 0, durationMs: 1000 });
  assertEquals(laid.runs.map((r) => r.text), ['USA', 'GO']);
  assertEquals(laid.runs[0].x, 200);
  const e = laid.emoji[0];
  assert(e.x > 200 + measureOverlayLine('USA', 'condensed') * 100);
  assert(e.x + e.width < laid.runs[1].x);
  assert(e.centreY < 500);
});

Deno.test('emoji files are looked up as typed, bare, and with the presentation mark', () => {
  assertEquals(emojiFileNames(FLAG), ['1f1fa-1f1f8', '1f1fa-fe0f-1f1f8']);
  assertEquals(emojiFileNames('\u2764'), ['2764', '2764-fe0f']);
  assertEquals(emojiFileNames('\u2764\uFE0F')[0], '2764-fe0f');
});

Deno.test('the graph lays emoji over the shapes, last one out', () => {
  const graph = buildOverlayGraph({
    timeline: { width: 1080, height: 1920, text_overlay: { enabled: true, mode: 'outline', text_color: '#FFFFFF', accent_color: '#000000' }, subtitles: false, subtitles_y: 0.8, clips: [], texts: [], images: [] },
    images: [],
    ass: '',
    baseInput: 1,
    emoji: [
      { index: 2, x: 100, centreY: 300, width: 99, startMs: 0, durationMs: 1000 },
      { index: 3, x: 400, centreY: 300, width: 99, startMs: 0, durationMs: 1000 },
    ],
  });
  assert(graph.includes('[2:v]scale=100:-2'));
  assert(graph.includes("y='300-overlay_h/2'"));
  assert(graph.trim().endsWith('[outv]'));
  assertEquals(graph.split('[outv]').length, 2);
});
