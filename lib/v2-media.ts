/**
 * Thumbnails for v2 post rows: a signed URL for the submission media, with a
 * first-frame poster pulled once per video. Cached for the session.
 */
import { useEffect, useState } from 'react';

import { loadRecordDraft, postDraftKey } from '../components/creator/v2/record/model';
import { posterForVideo } from '../components/ui/MediaThumb';
import type { MediaAsset } from './edit-document';
import { loadProject } from './projects-api';
import { resolveLocalUri } from './studio-uploads';
import { supabase } from './supabase';
import type { V2Post } from './v2-posts';

const frames = new Map<string, Promise<string | null>>();
/** Frames already resolved, so a tile that comes back paints at once. */
const ready = new Map<string, string | null>();

/** Pulling a frame out of a video is heavy: two at a time, the rest wait their turn. */
const MAX_POSTERS = 2;
let running = 0;
const waiting: (() => void)[] = [];
async function poster(url: string): Promise<string | null> {
  if (running >= MAX_POSTERS) await new Promise<void>((go) => waiting.push(go));
  running += 1;
  try {
    return await posterForVideo(url);
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

function isVideo(path: string, format: V2Post['mediaFormat']): boolean {
  return format === 'video' || /\.(mp4|mov|m4v|webm)$/i.test(path);
}

export function postFrame(p: Pick<V2Post, 'mediaPath' | 'mediaFormat'>): Promise<string | null> {
  const path = p.mediaPath;
  if (!path) return Promise.resolve(null);
  const hit = frames.get(path);
  if (hit) return hit;
  const job = (async () => {
    // A draft's own take, still on this phone.
    if (/^(file:|\/)/.test(path)) return isVideo(path, p.mediaFormat) ? poster(path) : path;
    if (/^https?:/.test(path)) return isVideo(path, p.mediaFormat) ? poster(path) : path;
    const { data, error } = await supabase.storage.from('videos').createSignedUrl(path, 3600);
    if (error || !data) return null;
    return isVideo(path, p.mediaFormat) ? poster(data.signedUrl) : data.signedUrl;
  })()
    .catch(() => null)
    .then((u) => {
      ready.set(path, u);
      return u;
    });
  frames.set(path, job);
  return job;
}

/** The post's frame once it resolves; null while loading or when there is no media. */
export function usePostFrame(p: Pick<V2Post, 'mediaPath' | 'mediaFormat'>): string | null {
  const path = p.mediaPath;
  const format = p.mediaFormat;
  const [got, setGot] = useState<{ path: string | null; uri: string | null }>({ path: null, uri: null });
  const known = path ? ready.get(path) : null;
  const uri = known ?? (got.path === path ? got.uri : null);
  useEffect(() => {
    if (!path || ready.has(path)) return;
    let live = true;
    void postFrame({ mediaPath: path, mediaFormat: format }).then((u) => {
      if (live) setGot({ path, uri: u });
    });
    return () => {
      live = false;
    };
  }, [path, format]);
  return uri;
}

type DraftMedia = Pick<V2Post, 'mediaPath' | 'mediaFormat'>;

/** How long a draft's cover is trusted: it changes when the first clip does. */
const DRAFT_TTL_MS = 30_000;
const draftMedia = new Map<string, { at: number; job: Promise<DraftMedia | null>; got?: DraftMedia | null }>();

function mediaOf(asset: MediaAsset | null | undefined): DraftMedia | null {
  if (!asset) return null;
  // The file on this phone first: it is there before the upload is, and costs no download.
  const path = resolveLocalUri(asset.localUri) ?? asset.storagePath;
  return path ? { mediaPath: path, mediaFormat: asset.kind === 'video' ? 'video' : 'photo_carousel' } : null;
}

/** What a draft opens on: the first clip of its edit, else the first take still in the camera. */
async function findDraftMedia(companyId: string, assignmentId: string): Promise<DraftMedia | null> {
  const project = await loadProject(companyId, assignmentId).catch(() => null);
  const doc = project?.document;
  if (doc?.format === 'video') {
    const first = doc.blocks[0]?.cells[0]?.assetId;
    const hit = mediaOf(doc.assets.find((a) => a.id === first) ?? doc.assets.find((a) => a.kind === 'video'));
    if (hit) return hit;
  } else if (doc) {
    const hit = mediaOf(doc.assets.find((a) => a.kind === 'image'));
    if (hit) return hit;
  }
  const draft = await loadRecordDraft(postDraftKey(assignmentId));
  return mediaOf(draft?.clips.find((c) => !!c)?.asset);
}

/**
 * A draft has nothing sent yet, so no media of its own to show: this finds the first clip the creator recorded for it,
 * so each draft's frame is a picture of that draft. The post as it was when it already has media, or is not a draft.
 */
export function useDraftMedia<P extends Pick<V2Post, 'mediaPath' | 'mediaFormat' | 'state' | 'assignmentId' | 'companyId'>>(post: P): P {
  const { assignmentId, companyId } = post;
  const wanted = post.state === 'Recording' && !post.mediaPath && !!assignmentId && !!companyId;
  const [found, setFound] = useState<{ id: string; media: DraftMedia | null } | null>(null);
  useEffect(() => {
    if (!wanted || !assignmentId || !companyId) return;
    let live = true;
    let entry = draftMedia.get(assignmentId);
    if (!entry || Date.now() - entry.at > DRAFT_TTL_MS) {
      entry = { at: Date.now(), job: findDraftMedia(companyId, assignmentId).catch(() => null) };
      draftMedia.set(assignmentId, entry);
    }
    void entry.job.then((media) => {
      if (live) setFound({ id: assignmentId, media });
    });
    return () => {
      live = false;
    };
  }, [wanted, assignmentId, companyId]);
  const media = wanted && found?.id === assignmentId ? found.media : null;
  return media ? { ...post, ...media } : post;
}
