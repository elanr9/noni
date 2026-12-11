/**
 * Thumbnails for v2 post rows: a signed URL for the submission media, with a
 * first-frame poster pulled once per video. Cached for the session.
 */
import { useEffect, useState } from 'react';

import { existingPickUri } from '../components/creator/briefs/drafts';
import { loadRecordDraft, postDraftKey } from '../components/creator/v2/record/model';
import { loadSlidesDraft } from '../components/creator/v2/slides/model';
import { posterForVideo } from '../components/ui/MediaThumb';
import type { MediaAsset } from './edit-document';
import { loadProject } from './projects-api';
import { loadDraftSegments } from './recording-drafts';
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
      // A frame that could not be made is asked for again next time (the upload may not have landed yet): only a real one is kept.
      if (u) ready.set(path, u);
      else frames.delete(path);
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

/** Every place an asset's file may be, the copy on this phone first: it is there before the upload is, and costs no download. */
function mediaOf(asset: MediaAsset | null | undefined): DraftMedia[] {
  if (!asset) return [];
  const mediaFormat = asset.kind === 'video' ? 'video' : 'photo_carousel';
  const paths = [resolveLocalUri(asset.localUri), asset.storagePath].filter((x): x is string => !!x);
  return [...new Set(paths)].map((mediaPath) => ({ mediaPath, mediaFormat }));
}

/** The first photo of the slideshow draft kept for this post: under the post itself, or under its brief when it was only just started. */
async function slideshowCover(assignmentId: string, libraryBriefId?: string | null): Promise<DraftMedia | null> {
  const slides = (await loadSlidesDraft(`post:${assignmentId}`)) ?? (libraryBriefId ? await loadSlidesDraft(libraryBriefId) : null);
  for (const s of slides ?? []) {
    const uri = s.photo?.uri ? existingPickUri(s.photo.uri) : null;
    if (uri) return { mediaPath: uri, mediaFormat: 'photo_carousel' };
  }
  return null;
}

/**
 * A draft always shows a picture of its own video. Everything that could be that picture, best first: the first clip
 * of its edit, the edit's other clips, the takes still in the camera on this phone, then the takes saved to the server.
 * The first one a frame can really be made from is the cover, so a file that has left this phone, or an upload that
 * has not landed, never leaves a draft blank while another copy exists.
 */
async function findDraftMedia(companyId: string, assignmentId: string, libraryBriefId?: string | null): Promise<DraftMedia | null> {
  // A slideshow in the making lives on this phone: its cover is its first slide with a photo, there at once with nothing to download.
  const slide = await slideshowCover(assignmentId, libraryBriefId);
  if (slide) return slide;
  const [project, local, segments] = await Promise.all([
    loadProject(companyId, assignmentId).catch(() => null),
    loadRecordDraft(postDraftKey(assignmentId)),
    loadDraftSegments(companyId, assignmentId).catch(() => []),
  ]);
  const options: DraftMedia[] = [];
  const doc = project?.document;
  if (doc) {
    const first = doc.format === 'video' ? doc.blocks[0]?.cells[0]?.assetId : undefined;
    const lead = doc.assets.find((a) => a.id === first);
    const rest = doc.assets.filter((a) => a !== lead);
    for (const a of [lead, ...rest.filter((x) => x.kind === 'video'), ...rest.filter((x) => x.kind !== 'video')]) options.push(...mediaOf(a));
  }
  for (const c of local?.clips ?? []) if (c) options.push(...mediaOf(c.asset));
  for (const seg of segments) options.push({ mediaPath: seg.storage_path, mediaFormat: seg.kind === 'slide' ? 'photo_carousel' : 'video' });
  for (const option of options) {
    if (await postFrame(option)) return option;
  }
  return null;
}

/**
 * A draft has nothing sent yet, so no media of its own to show: this finds the first clip the creator recorded for it,
 * so each draft's frame is a picture of that draft. The post as it was when it already has media, or is not a draft.
 */
export function useDraftMedia<P extends Pick<V2Post, 'mediaPath' | 'mediaFormat' | 'state' | 'assignmentId' | 'companyId'> & { libraryBriefId?: string | null }>(post: P): P {
  const { assignmentId, companyId, libraryBriefId } = post;
  const wanted = post.state === 'Recording' && !post.mediaPath && !!assignmentId && !!companyId;
  const [found, setFound] = useState<{ id: string; media: DraftMedia | null } | null>(null);
  useEffect(() => {
    if (!wanted || !assignmentId || !companyId) return;
    let live = true;
    let entry = draftMedia.get(assignmentId);
    if (!entry || Date.now() - entry.at > DRAFT_TTL_MS) {
      // The cover found last time stays on show while the new look runs.
      const made: { at: number; job: Promise<DraftMedia | null>; got?: DraftMedia | null } = { at: Date.now(), job: findDraftMedia(companyId, assignmentId, libraryBriefId).catch(() => null), got: entry?.got };
      entry = made;
      draftMedia.set(assignmentId, made);
      // No cover found is not kept: the next look tries again, since a clip may have been recorded or uploaded since.
      void made.job.then((media) => {
        if (!media && draftMedia.get(assignmentId) === made) draftMedia.delete(assignmentId);
        else made.got = media;
      });
    }
    void entry.job.then((media) => {
      if (live) setFound({ id: assignmentId, media });
    });
    return () => {
      live = false;
    };
  }, [wanted, assignmentId, companyId, libraryBriefId]);
  // A cover found before (switching tabs, coming back to Home) is used on the first render, never a blank beat.
  const known = wanted && assignmentId ? (draftMedia.get(assignmentId)?.got ?? null) : null;
  const media = wanted && found?.id === assignmentId ? found.media : known;
  return media ? { ...post, ...media } : post;
}
