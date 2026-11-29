import { describe, expect, it, vi } from 'vitest';

import { emptyVideoDocument, type Block, type TextOverlay, type VideoDocument } from '../../../../lib/edit-document';
import type { ReelPlanItem } from './plan';
import { reorderBlocks } from './sync';

vi.mock('../../../../theme/v2', () => ({ color: { white: '#FFFFFF' } }));
vi.mock('../../../../modules/video-editor', () => ({ isVideoEditorAvailable: () => false, speechBounds: vi.fn() }));

const block = (id: string): Block => ({ id, layout: 'single', cells: [{ id: `c${id}`, assetId: 'a', inMs: 0, outMs: 2000, speed: 1, muted: false, crop: null }] });
const text = (id: string, startMs: number, endMs: number): TextOverlay => ({ kind: 'text', id, text: id, color: '#FFFFFF', bg: false, size: 0.05, x: 0.5, y: 0.3, startMs, endMs });
const item = (id: string, role: ReelPlanItem['role'], blockIds: string[]): ReelPlanItem => ({ id, role, blockIds }) as ReelPlanItem;

/** Hook, point, plug, point: two seconds each, one text on each clip. */
function doc(): VideoDocument {
  return {
    ...emptyVideoDocument(),
    assets: [{ id: 'a', kind: 'video', localUri: 'file:///a.mp4', storagePath: null, durationMs: 60000, width: null, height: null }],
    blocks: [block('hook'), block('p1'), block('plug'), block('p2')],
    overlays: [text('on-hook', 0, 2000), text('on-p1', 2000, 4000), text('on-plug', 4000, 6000), text('on-p2', 6000, 8000)],
  };
}
const items = [item('i0', 'cover', ['hook']), item('i1', 'point', ['p1']), item('i2', 'cta', ['plug']), item('i3', 'point', ['p2'])];
const ids = (d: VideoDocument) => d.blocks.map((b) => b.id);
const starts = (d: VideoDocument) => Object.fromEntries(d.overlays.map((o) => [o.id, o.startMs]));

describe('reorderBlocks', () => {
  it('moves a clip freely when the creator places the plug', () => {
    const out = reorderBlocks(doc(), items, 'any', 'plug', 0);
    expect(out.snapped).toBe(false);
    expect(ids(out.doc)).toEqual(['plug', 'hook', 'p1', 'p2']);
    expect(starts(out.doc)).toEqual({ 'on-plug': 0, 'on-hook': 2000, 'on-p1': 4000, 'on-p2': 6000 });
  });

  it('a plug locked to the end snaps back there and nothing moves', () => {
    const d = { ...doc(), blocks: [block('hook'), block('p1'), block('p2'), block('plug')] };
    const out = reorderBlocks(d, items, 'end', 'plug', 0);
    expect(out.snapped).toBe(true);
    expect(out.doc).toBe(d);
  });

  it('moving another clip past a plug locked to the end keeps the plug last, text still on its clips', () => {
    const d: VideoDocument = { ...doc(), blocks: [block('hook'), block('p1'), block('p2'), block('plug')], overlays: [text('on-hook', 0, 2000), text('on-p1', 2000, 4000), text('on-p2', 4000, 6000), text('on-plug', 6000, 8000)] };
    const out = reorderBlocks(d, items, 'end', 'p1', 3);
    expect(out.snapped).toBe(true);
    expect(ids(out.doc)).toEqual(['hook', 'p2', 'p1', 'plug']);
    expect(starts(out.doc)).toEqual({ 'on-hook': 0, 'on-p2': 2000, 'on-p1': 4000, 'on-plug': 6000 });
  });

  it('a plug locked after the hook goes back right after it', () => {
    const d: VideoDocument = { ...doc(), blocks: [block('hook'), block('plug'), block('p1'), block('p2')], overlays: [text('on-plug', 2000, 4000)] };
    const out = reorderBlocks(d, items, 'after_hook', 'p2', 1);
    expect(out.snapped).toBe(true);
    expect(ids(out.doc)).toEqual(['hook', 'plug', 'p2', 'p1']);
    expect(starts(out.doc)).toEqual({ 'on-plug': 2000 });
  });

  it('a drop on its own place changes nothing', () => {
    const d = doc();
    expect(reorderBlocks(d, items, 'any', 'p1', 1)).toEqual({ doc: d, snapped: false });
    expect(reorderBlocks(d, items, 'any', 'gone', 2).doc).toBe(d);
  });

  it('an index past either end lands on the first or last place', () => {
    expect(ids(reorderBlocks(doc(), items, 'any', 'hook', 99).doc)).toEqual(['p1', 'plug', 'p2', 'hook']);
    expect(ids(reorderBlocks(doc(), items, 'any', 'p2', -4).doc)).toEqual(['p2', 'hook', 'p1', 'plug']);
  });
});
