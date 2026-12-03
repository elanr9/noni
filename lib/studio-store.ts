// Studio state: the edit document with undo history, plus the transient UI
// state every panel shares (playhead, selection, playing). Every document
// change goes through commit() or a gesture; nothing writes the document
// directly, so undo and autosave always see a consistent history.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { documentDurationMs, type EditDocument, type SlideshowDocument, type VideoDocument } from './edit-document';
import { saveProject } from './projects-api';

export type StudioSelection =
  | { kind: 'block'; blockId: string; cellIndex: number }
  | { kind: 'overlay'; overlayId: string }
  | { kind: 'slide'; slideId: string; boxId: string | null };

type StudioState = {
  document: EditDocument | null;
  /** Who loaded the document (an assignment id), so a screen can tell
   * whether the store holds its own document or another screen's. */
  ownerId: string | null;
  past: EditDocument[];
  future: EditDocument[];
  /** Document as it was when the current gesture started; null when idle. */
  gestureBase: EditDocument | null;
  /** True when the document differs from what was last saved. */
  dirty: boolean;
  selection: StudioSelection | null;
  playheadMs: number;
  playing: boolean;

  load(document: EditDocument, ownerId?: string | null): void;
  /** Apply an edit and record it for undo. No-op when nothing changed. */
  commit(update: (doc: EditDocument) => EditDocument): void;
  /** Fold a derived change (synced text windows, bookkeeping) into the
   * current document without a new undo step. No-op when nothing changed
   * or while a gesture is live. */
  amend(update: (doc: EditDocument) => EditDocument): void;
  /** Live edits during a drag: update without history until gestureEnd. */
  gestureBegin(): void;
  gestureUpdate(update: (doc: EditDocument) => EditDocument): void;
  gestureEnd(): void;
  undo(): void;
  redo(): void;
  markSaved(saved: EditDocument): void;
  select(selection: StudioSelection | null): void;
  setPlayhead(positionMs: number): void;
  setPlaying(playing: boolean): void;
};

const HISTORY_LIMIT = 100;

/**
 * The playhead and the selection that still make sense on a document: a
 * video's playhead never sits past its end, and a selected clip or overlay
 * that is no longer there is let go. Slideshow selections are left alone.
 */
export function settleOn(
  document: EditDocument,
  selection: StudioSelection | null,
  playheadMs: number,
): { selection: StudioSelection | null; playheadMs: number } {
  if (document.format !== 'video') return { selection, playheadMs };
  const head = Math.max(0, Math.min(playheadMs, documentDurationMs(document)));
  let kept = selection;
  if (selection?.kind === 'block') {
    const block = document.blocks.find((b) => b.id === selection.blockId);
    if (!block) kept = null;
    else if (selection.cellIndex >= block.cells.length) kept = { ...selection, cellIndex: 0 };
  } else if (selection?.kind === 'overlay') {
    if (!document.overlays.some((o) => o.id === selection.overlayId)) kept = null;
  } else if (selection?.kind === 'slide') {
    kept = null;
  }
  return { selection: kept, playheadMs: head };
}

export const useStudioStore = create<StudioState>((set, get) => ({
  document: null,
  ownerId: null,
  past: [],
  future: [],
  gestureBase: null,
  dirty: false,
  selection: null,
  playheadMs: 0,
  playing: false,

  load(document, ownerId = null) {
    set({ document, ownerId, past: [], future: [], gestureBase: null, dirty: false, selection: null, playheadMs: 0, playing: false });
  },

  commit(update) {
    // An edit that lands while a drag is open (an Auto edit reply) closes the drag first, so the drag's next tick cannot write over it.
    if (get().gestureBase) get().gestureEnd();
    const { document, past, selection, playheadMs } = get();
    if (!document) return;
    const next = update(document);
    if (next === document) return;
    set({ document: next, past: [...past, document].slice(-HISTORY_LIMIT), future: [], dirty: true, ...settleOn(next, selection, playheadMs) });
  },

  amend(update) {
    const { document, gestureBase, selection, playheadMs } = get();
    if (!document || gestureBase) return;
    const next = update(document);
    if (next === document) return;
    set({ document: next, dirty: true, ...settleOn(next, selection, playheadMs) });
  },

  gestureBegin() {
    const { document, gestureBase } = get();
    if (!document || gestureBase) return;
    set({ gestureBase: document });
  },

  gestureUpdate(update) {
    const { document, gestureBase, selection, playheadMs } = get();
    if (!document || !gestureBase) return;
    const next = update(document);
    if (next !== document) set({ document: next, ...settleOn(next, selection, playheadMs) });
  },

  gestureEnd() {
    const { document, gestureBase, past } = get();
    if (!document || !gestureBase) return;
    if (document === gestureBase) {
      set({ gestureBase: null });
      return;
    }
    set({ gestureBase: null, past: [...past, gestureBase].slice(-HISTORY_LIMIT), future: [], dirty: true });
  },

  undo() {
    const { document, past, future, gestureBase, selection, playheadMs } = get();
    // A drag in progress owns the document; stepping history under it would record the wrong base.
    if (!document || gestureBase || past.length === 0) return;
    const previous = past[past.length - 1];
    const kept = previous.format === 'video' ? settleOn(previous, selection, playheadMs) : { selection: null, playheadMs };
    set({ document: previous, past: past.slice(0, -1), future: [document, ...future].slice(0, HISTORY_LIMIT), dirty: true, ...kept });
  },

  redo() {
    const { document, past, future, gestureBase, selection, playheadMs } = get();
    if (!document || gestureBase || future.length === 0) return;
    const [next, ...rest] = future;
    const kept = next.format === 'video' ? settleOn(next, selection, playheadMs) : { selection: null, playheadMs };
    set({ document: next, past: [...past, document].slice(-HISTORY_LIMIT), future: rest, dirty: true, ...kept });
  },

  markSaved(saved) {
    if (get().document === saved) set({ dirty: false });
  },

  select(selection) {
    set({ selection });
  },

  setPlayhead(positionMs) {
    const { document, playheadMs } = get();
    const floor = Math.max(0, Math.round(Number.isFinite(positionMs) ? positionMs : 0));
    const next = document?.format === 'video' ? Math.min(floor, documentDurationMs(document)) : floor;
    if (next !== playheadMs) set({ playheadMs: next });
  },

  setPlaying(playing) {
    if (playing !== get().playing) set({ playing });
  },
}));

/** Selector for screens that know they hold a video document. */
export function useVideoDocument(): VideoDocument | null {
  return useStudioStore((s) => (s.document?.format === 'video' ? s.document : null));
}

export function useSlideshowDocument(): SlideshowDocument | null {
  return useStudioStore((s) => (s.document?.format === 'slideshow' ? s.document : null));
}

/** Narrowing helper for commit() callers that edit a video document. */
export function onVideo(update: (doc: VideoDocument) => VideoDocument): (doc: EditDocument) => EditDocument {
  return (doc) => (doc.format === 'video' ? update(doc) : doc);
}

export function onSlideshow(
  update: (doc: SlideshowDocument) => SlideshowDocument,
): (doc: EditDocument) => EditDocument {
  return (doc) => (doc.format === 'slideshow' ? update(doc) : doc);
}

const AUTOSAVE_DELAY_MS = 1500;
const AUTOSAVE_RETRY_MAX_MS = 30_000;

export type ProjectScope = { companyId: string; creatorId: string; assignmentId: string };

/** Saves run one at a time and each writes the document as it is when its
 * turn comes, so an older save can never land on top of a newer one. */
let saveQueue: Promise<unknown> = Promise.resolve();

function enqueueSave(scope: ProjectScope, force: boolean): Promise<{ ok: boolean; id: string | null; error: unknown }> {
  const run = async () => {
    const { document, dirty, ownerId } = useStudioStore.getState();
    const mine = ownerId === null || ownerId === scope.assignmentId;
    if (!document || !mine || (!dirty && !force)) return { ok: true, id: null, error: null };
    try {
      const id = await saveProject({ ...scope, document });
      useStudioStore.getState().markSaved(document);
      return { ok: true, id, error: null };
    } catch (e) {
      console.warn('project save failed', e);
      return { ok: false, id: null, error: e };
    }
  };
  const next = saveQueue.then(run, run);
  saveQueue = next;
  return next;
}

/**
 * Save the store's document now when it has unsaved changes. Resolves true
 * once the server holds the document as it was when this save ran, false
 * when the save failed (the document stays dirty). Another assignment's
 * document is never saved here.
 */
export function flushProjectSave(scope: ProjectScope): Promise<boolean> {
  return enqueueSave(scope, false).then((r) => r.ok);
}

/**
 * Save the store's document whether or not it changed, after every save
 * already queued, and answer with the project id. Throws when the save
 * fails or the store holds another assignment's document.
 */
export async function saveProjectNow(scope: ProjectScope): Promise<string> {
  const r = await enqueueSave(scope, true);
  if (!r.ok) throw r.error instanceof Error ? r.error : new Error('Could not save');
  if (!r.id) throw new Error('Nothing to save');
  return r.id;
}

/** Debounced save of the document to creator_projects whenever it changes
 * outside of an active gesture. A failed save is tried again with a growing
 * wait; leaving the screen or the app saves what is pending straight away. */
export function useProjectAutosave(params: ProjectScope | null): void {
  const document = useStudioStore((s) => s.document);
  const dirty = useStudioStore((s) => s.dirty);
  const gestureBase = useStudioStore((s) => s.gestureBase);
  const ownerId = useStudioStore((s) => s.ownerId);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    if (!params || !document || !dirty || gestureBase) return;
    // Another screen's document (a different assignment) is never saved here.
    if (ownerId !== null && ownerId !== params.assignmentId) return;
    const delay = Math.min(AUTOSAVE_RETRY_MAX_MS, AUTOSAVE_DELAY_MS * 2 ** failures);
    let live = true;
    const timer = setTimeout(() => {
      void flushProjectSave(params).then((ok) => {
        if (live) setFailures((n) => (ok ? 0 : n + 1));
      });
    }, delay);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [params, document, dirty, gestureBase, ownerId, failures]);

  // The debounce must not eat the last edit: save on the way out and when the app leaves the foreground.
  useEffect(() => {
    if (!params) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flushProjectSave(params);
    });
    return () => {
      sub.remove();
      void flushProjectSave(params);
    };
  }, [params]);
}
