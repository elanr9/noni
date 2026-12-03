// Record flow model (V2Library.jsx RecordScreen): kept clips per slot, the
// green screen picks, and the local draft that survives an app restart.
// Server drafts (recording_drafts) carry the same clips once uploaded.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { clipTexts, type Brief, type BriefClip, type GsMedia, type StText } from '../../../../lib/brief-library';
import { emptyVideoDocument, type Block, type MediaAsset, type Overlay, type VideoDocument } from '../../../../lib/edit-document';
import { toTextOverlay } from '../../../../lib/brief-template-doc';
import { longTextOverlay, longTextPreview } from '../../../../lib/long-text';
import { slidesDraftKey } from '../slides/model';

export type RecordMode = 'free' | 'outline' | 'guided';

export type RecordClip = {
  /** Guided: the template clip index. Free and outline: the order recorded. */
  slot: number;
  asset: MediaAsset;
  /** Green screen picture or video behind this clip, when one was picked. */
  gs: GsMedia | null;
};

export type RecordDraft = {
  clips: (RecordClip | null)[];
  gsMap: Record<number, GsMedia>;
  myText: string;
  /** True once the creator has typed in the text field, so an emptied text stays empty. */
  myTextSet?: boolean;
  /** A Long Text as the creator placed and styled it on the camera; absent while it still sits where Noni put it. */
  lt?: StText | null;
  ci: number;
  assignmentId: string | null;
};

const KEY = (k: string) => `noni.record.${k}`;

export async function loadRecordDraft(key: string): Promise<RecordDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY(key));
    if (!raw) return null;
    const d = JSON.parse(raw) as RecordDraft;
    return Array.isArray(d.clips) ? d : null;
  } catch {
    return null;
  }
}

export function saveRecordDraft(key: string, d: RecordDraft): void {
  AsyncStorage.setItem(KEY(key), JSON.stringify(d)).catch(() => undefined);
}

/** When each draft was last cleared, so a camera that was open before then stops writing to it. */
const clearedAt = new Map<string, number>();

export function clearRecordDraft(key: string): void {
  clearedAt.set(key, Date.now());
  AsyncStorage.removeItem(KEY(key)).catch(() => undefined);
}

/**
 * True when the draft was cleared after `since`. A clip upload that finishes after Next or Submit would otherwise
 * write the draft back, and the next recording would open on the old clips and send them again as a new post.
 */
export function recordDraftClearedSince(key: string, since: number): boolean {
  return (clearedAt.get(key) ?? 0) >= since;
}

/** A from scratch recording is one draft per person per company, never shared across companies on one phone. */
export function freeDraftKey(companyId: string, creatorId: string): string {
  return `free:${companyId}:${creatorId}`;
}

/** "0:06" from seconds. */
export function clock(s: number): string {
  return `0:${String(Math.max(0, Math.floor(s))).padStart(2, '0')}`;
}

/** The words shown over the camera for a clip: the clip's own text document, else its on-screen line in TikTok classic. */
export function clipScreenTexts(c: BriefClip | null, override?: { text: string; seven: boolean }): StText[] {
  if (override && override.seven) return override.text.trim() ? [longTextPreview(override.text)] : [];
  if (!c) return [];
  // The clip's own text document is the whole answer, empty included: a manager who removed every text gets none.
  // Without one, only the on-screen line shows. The script is for saying, never for putting on screen.
  if (c.doc) return c.doc.texts.length ? clipTexts(c) : [];
  return c.onScreen ? clipTexts(c) : [];
}

/** Something <Image> or the native player can open. */
function fileUri(src: string | null | undefined): string | null {
  if (!src) return null;
  return /^(file:|ph:|assets-library:|content:|https?:|data:)/.test(src) ? src : null;
}

/**
 * The kept clips as a studio timeline for the editor: one block per clip in
 * slot order, the template's on-screen text spanning its clip, a picked green
 * screen picture in the overlay slot. Scripts per block id ride beside it.
 */
export function recordToDoc(clips: RecordClip[], brief: Brief | null, override?: { text: string; seven: boolean; /** The text as the creator placed it. */ st?: StText | null }): { doc: VideoDocument; scripts: Record<string, string> } {
  const base = emptyVideoDocument();
  const assets: MediaAsset[] = [];
  const blocks: Block[] = [];
  const overlays: Overlay[] = [];
  const scripts: Record<string, string> = {};
  let at = 0;
  const ordered = [...clips].sort((a, b) => a.slot - b.slot);
  for (const clip of ordered) {
    const ms = Math.max(300, clip.asset.durationMs ?? 1000);
    const blockId = `b-${clip.slot}-${clip.asset.id}`;
    assets.push(clip.asset);
    blocks.push({ id: blockId, layout: 'single', cells: [{ id: `cell-${blockId}`, assetId: clip.asset.id, inMs: 0, outMs: ms, speed: 1, muted: false, crop: null }] });
    const tc = brief?.clips?.[clip.slot] ?? null;
    if (tc?.text) scripts[blockId] = tc.text;
    // A Long Text goes to the render unwrapped and centred on its y; every other text as the camera drew it.
    const texts = override?.seven ? (override.text.trim() ? [override.st ? { ...override.st, text: override.text.trim() } : longTextOverlay(override.text)] : []) : clipScreenTexts(tc);
    for (const t of texts) overlays.push(toTextOverlay({ ...t, id: `${t.id}-${clip.slot}` }, at, at + ms));
    // Screenshots the template placed on this clip, where the manager put them.
    for (const o of tc?.doc?.overlays ?? []) {
      const src = o.kind === 'video' ? null : fileUri(o.src);
      if (!src) continue;
      const pic: MediaAsset = { id: `tpl-${o.id}-${clip.slot}`, kind: 'image', localUri: src, storagePath: null, durationMs: null, width: null, height: null };
      assets.push(pic);
      overlays.push({ kind: 'image', id: `o-${pic.id}`, assetId: pic.id, x: o.x / 100, y: o.y / 100, width: o.w / 100, startMs: at, endMs: at + ms });
    }
    const gs = clip.gs;
    const uri = gs && gs.kind === 'image' ? fileUri(gs.src) : null;
    if (gs && uri) {
      const pic: MediaAsset = { id: `gs-${blockId}`, kind: 'image', localUri: uri, storagePath: null, durationMs: null, width: null, height: null };
      assets.push(pic);
      overlays.push({ kind: 'image', id: `o-${pic.id}`, assetId: pic.id, x: 0.5, y: 0.5, width: 0.4, startMs: at, endMs: at + ms });
    }
    at += ms;
  }
  // A sound the brief requires opens already applied at 0:00; talking head posts start it at 25.
  const required = brief?.audio?.mode === 'pick' && brief.audio.track ? brief.audio.track : null;
  const audio = required ? { track: required, start: 0, vol: brief?.type === 'Talking Head' ? 25 : 100, voice: 100 } : null;
  return { doc: { ...base, assets, blocks, overlays, subtitles: { ...base.subtitles, enabled: false }, ...(audio ? { audio } : {}) }, scripts };
}

/** Editor hand-off facts the camera leaves for the editor route. */
export type EditHandoff = { title: string; scripts: Record<string, string>; draftKey: string | null; soundMode?: 'none' | 'pick' | 'creator' | null; talkingHead?: boolean };

export async function loadEditHandoff(assignmentId: string): Promise<EditHandoff | null> {
  try {
    const raw = await AsyncStorage.getItem(`noni.edit.${assignmentId}`);
    return raw ? (JSON.parse(raw) as EditHandoff) : null;
  } catch {
    return null;
  }
}

export function saveEditHandoff(assignmentId: string, h: EditHandoff): Promise<void> {
  return AsyncStorage.setItem(`noni.edit.${assignmentId}`, JSON.stringify(h)).catch(() => undefined);
}

/** Local draft key for a post being resumed by id. */
export function postDraftKey(assignmentId: string): string {
  return `post:${assignmentId}`;
}

/**
 * Drop every local trace of a post: the camera draft that points at it (free,
 * brief or per post key), the editor hand-off and the slideshow draft.
 */
export async function forgetPostDrafts(assignmentId: string, libraryBriefId: string | null): Promise<void> {
  const all = await AsyncStorage.getAllKeys().catch(() => [] as readonly string[]);
  const free = all.filter((k) => k.startsWith(KEY('free:'))).map((k) => k.slice(KEY('').length));
  const keys = ['free', ...free, postDraftKey(assignmentId), ...(libraryBriefId ? [`brief:${libraryBriefId}`] : [])];
  await Promise.all(
    keys.map(async (k) => {
      const d = await loadRecordDraft(k);
      if (d && (k === postDraftKey(assignmentId) || d.assignmentId === assignmentId)) clearRecordDraft(k);
    }),
  );
  await AsyncStorage.removeItem(`noni.edit.${assignmentId}`).catch(() => undefined);
  if (libraryBriefId) await AsyncStorage.removeItem(slidesDraftKey(libraryBriefId)).catch(() => undefined);
}
