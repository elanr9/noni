/**
 * Thumbnails for v2 post rows: a signed URL for the submission media, with a
 * first-frame poster pulled once per video. Cached for the session.
 */
import { useEffect, useState } from 'react';

import { posterForVideo } from '../components/ui/MediaThumb';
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
