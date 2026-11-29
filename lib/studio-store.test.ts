import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteBlock, emptyVideoDocument, emptySlideshowDocument, trimCell, type Block, type VideoDocument } from './edit-document';
import { flushProjectSave, onVideo, saveProjectNow, settleOn, useStudioStore } from './studio-store';

type PendingSave = { doc: unknown; resolve: (id: string) => void; reject: (e: Error) => void };
const { saves } = vi.hoisted(() => ({ saves: [] as PendingSave[] }));
vi.mock('./projects-api', () => ({
  saveProject: (p: { document: unknown }) =>
    new Promise<string>((resolve, reject) => {
      saves.push({ doc: p.document, resolve, reject });
    }),
}));
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => undefined }) } }));

const block = (id: string, ms: number): Block => ({ id, layout: 'single', cells: [{ id: `c${id}`, assetId: 'a', inMs: 0, outMs: ms, speed: 1, muted: false, crop: null }] });

function doc(): VideoDocument {
  return {
    ...emptyVideoDocument(),
    assets: [{ id: 'a', kind: 'video', localUri: 'file:///a.mp4', storagePath: null, durationMs: 60000, width: null, height: null }],
    blocks: [block('A', 4000), block('B', 4000), block('C', 4000)],
    overlays: [{ kind: 'text', id: 't', text: 't', color: '#FFFFFF', bg: false, size: 0.05, x: 0.5, y: 0.3, startMs: 8500, endMs: 11000 }],
  };
}

const scope = { companyId: 'co', creatorId: 'cr', assignmentId: 'post' };
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  saves.length = 0;
  useStudioStore.getState().load(doc(), 'post');
});

describe('settleOn', () => {
  it('pulls the playhead inside the video and lets go of what is gone', () => {
    const d = doc();
    expect(settleOn(d, { kind: 'block', blockId: 'B', cellIndex: 0 }, 99999)).toEqual({ selection: { kind: 'block', blockId: 'B', cellIndex: 0 }, playheadMs: 12000 });
    expect(settleOn(d, { kind: 'block', blockId: 'gone', cellIndex: 0 }, 500).selection).toBeNull();
    expect(settleOn(d, { kind: 'block', blockId: 'B', cellIndex: 1 }, 500).selection).toEqual({ kind: 'block', blockId: 'B', cellIndex: 0 });
    expect(settleOn(d, { kind: 'overlay', overlayId: 'gone' }, 500).selection).toBeNull();
    expect(settleOn(d, { kind: 'overlay', overlayId: 't' }, -20)).toEqual({ selection: { kind: 'overlay', overlayId: 't' }, playheadMs: 0 });
  });

  it('leaves a slideshow selection alone', () => {
    const sel = { kind: 'slide', slideId: 's', boxId: null } as const;
    expect(settleOn(emptySlideshowDocument(), sel, 700)).toEqual({ selection: sel, playheadMs: 700 });
  });
});

describe('edits keep the playhead and the selection in range', () => {
  it('a delete clears a selection that pointed at the clip and clamps the playhead', () => {
    const s = useStudioStore.getState();
    s.select({ kind: 'block', blockId: 'C', cellIndex: 0 });
    s.setPlayhead(11500);
    s.commit(onVideo((d) => deleteBlock(d, 'C')));
    expect(useStudioStore.getState().selection).toBeNull();
    expect(useStudioStore.getState().playheadMs).toBe(8000);
  });

  it('undo and redo keep a selection that is still there and never leave the playhead past the end', () => {
    const s = useStudioStore.getState();
    s.commit(onVideo((d) => deleteBlock(d, 'C')));
    s.undo();
    s.select({ kind: 'block', blockId: 'C', cellIndex: 0 });
    s.setPlayhead(12000);
    s.redo();
    expect(useStudioStore.getState().selection).toBeNull();
    expect(useStudioStore.getState().playheadMs).toBe(8000);
    s.select({ kind: 'block', blockId: 'A', cellIndex: 0 });
    useStudioStore.getState().undo();
    expect(useStudioStore.getState().selection).toEqual({ kind: 'block', blockId: 'A', cellIndex: 0 });
    expect(useStudioStore.getState().document).toEqual(doc());
  });

  it('an overlay dropped by a trim is no longer selected', () => {
    const s = useStudioStore.getState();
    s.select({ kind: 'overlay', overlayId: 't' });
    s.commit(onVideo((d) => deleteBlock(d, 'C')));
    expect(useStudioStore.getState().selection).toBeNull();
  });

  it('setPlayhead clamps to the video and ignores nonsense', () => {
    const s = useStudioStore.getState();
    s.setPlayhead(50000);
    expect(useStudioStore.getState().playheadMs).toBe(12000);
    s.setPlayhead(-3);
    expect(useStudioStore.getState().playheadMs).toBe(0);
    s.setPlayhead(Number.NaN);
    expect(useStudioStore.getState().playheadMs).toBe(0);
  });
});

describe('gestures and history', () => {
  it('a drag is one undo step', () => {
    const s = useStudioStore.getState();
    s.gestureBegin();
    for (const d of [-500, -1000, -1500]) {
      const base = useStudioStore.getState().gestureBase as VideoDocument;
      s.gestureUpdate(() => trimCell(base, 'A', 0, 'out', d));
    }
    s.gestureEnd();
    expect(useStudioStore.getState().past).toHaveLength(1);
    useStudioStore.getState().undo();
    expect(useStudioStore.getState().document).toEqual(doc());
  });

  it('undo and redo wait while a drag owns the document', () => {
    const s = useStudioStore.getState();
    s.commit(onVideo((d) => deleteBlock(d, 'C')));
    s.gestureBegin();
    s.gestureUpdate(onVideo((d) => trimCell(d, 'A', 0, 'out', -1000)));
    const during = useStudioStore.getState().document;
    s.undo();
    s.redo();
    expect(useStudioStore.getState().document).toBe(during);
    expect(useStudioStore.getState().past).toHaveLength(1);
    s.gestureEnd();
    expect(useStudioStore.getState().past).toHaveLength(2);
  });

  it('a drag that changed nothing leaves no step', () => {
    const s = useStudioStore.getState();
    s.gestureBegin();
    s.gestureEnd();
    expect(useStudioStore.getState().past).toHaveLength(0);
    expect(useStudioStore.getState().dirty).toBe(false);
  });
});

describe('saving', () => {
  it('does nothing when there is nothing new, and never saves another post', async () => {
    expect(await flushProjectSave(scope)).toBe(true);
    useStudioStore.getState().commit(onVideo((d) => deleteBlock(d, 'C')));
    expect(await flushProjectSave({ ...scope, assignmentId: 'other' })).toBe(true);
    expect(saves).toHaveLength(0);
  });

  it('runs one save at a time, each with the newest document, so an old save cannot land last', async () => {
    const s = useStudioStore.getState();
    s.commit(onVideo((d) => deleteBlock(d, 'C')));
    const first = flushProjectSave(scope);
    await tick();
    expect(saves).toHaveLength(1);
    const afterFirstEdit = useStudioStore.getState().document;
    expect(saves[0].doc).toBe(afterFirstEdit);

    useStudioStore.getState().commit(onVideo((d) => deleteBlock(d, 'B')));
    const second = flushProjectSave(scope);
    await tick();
    // The second save waits for the first.
    expect(saves).toHaveLength(1);
    saves[0].resolve('p1');
    expect(await first).toBe(true);
    // The first save was of an older document: still unsaved.
    expect(useStudioStore.getState().dirty).toBe(true);
    await tick();
    expect(saves).toHaveLength(2);
    expect(saves[1].doc).toBe(useStudioStore.getState().document);
    saves[1].resolve('p1');
    expect(await second).toBe(true);
    expect(useStudioStore.getState().dirty).toBe(false);
  });

  it('a failed save reports false and leaves the document unsaved', async () => {
    useStudioStore.getState().commit(onVideo((d) => deleteBlock(d, 'C')));
    const pending = flushProjectSave(scope);
    await tick();
    saves[0].reject(new Error('offline'));
    expect(await pending).toBe(false);
    expect(useStudioStore.getState().dirty).toBe(true);
    const again = flushProjectSave(scope);
    await tick();
    saves[1].resolve('p1');
    expect(await again).toBe(true);
  });

  it('saveProjectNow saves a clean document too and answers with the project id', async () => {
    const pending = saveProjectNow(scope);
    await tick();
    expect(saves).toHaveLength(1);
    saves[0].resolve('p9');
    expect(await pending).toBe('p9');
    const failing = saveProjectNow(scope);
    await tick();
    saves[1].reject(new Error('offline'));
    await expect(failing).rejects.toThrow('offline');
  });
});
