// Resolves a picture asset to something <Image> can show. A local file that
// is still on this phone wins; otherwise uploaded studio assets (asset-*.ext)
// sign from the videos bucket and brand library picks sign from brief-assets.
// Signed URLs are cached per path for less than they live. The aspect is the
// file's own once it has been measured, because that is what the render uses.
import { useEffect, useMemo, useState } from 'react';
import { Image } from 'react-native';

import type { MediaAsset } from '../../../../lib/edit-document';
import { signedMediaUrl } from '../../../../lib/media-library-api';
import { resolveLocalUri } from '../../../../lib/studio-uploads';
import { supabase } from '../../../../lib/supabase';

const STUDIO_ASSET_FILE = /\/asset-[^/]+$/;
const SIGNED_TTL_S = 3600;

/** A cached link is handed out only while it has a good ten minutes left. */
const CACHE_MS = (SIGNED_TTL_S - 600) * 1000;

const urlCache = new Map<string, { pending: Promise<string>; at: number }>();

function signStoragePath(path: string): Promise<string> {
  const cached = urlCache.get(path);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.pending;
  const pending = STUDIO_ASSET_FILE.test(path)
    ? supabase.storage
        .from('videos')
        .createSignedUrl(path, SIGNED_TTL_S)
        .then(({ data, error }) => {
          if (error) throw error;
          return data.signedUrl;
        })
    : signedMediaUrl(path);
  pending.catch(() => urlCache.delete(path));
  urlCache.set(path, { pending, at: Date.now() });
  return pending;
}

export type OverlayImageSource = { uri: string | null; aspect: number };

export function useOverlayImage(asset: MediaAsset | null): OverlayImageSource {
  // A draft reopened after an app update or a cache purge still names a file that is gone.
  const rawLocal = asset?.localUri ?? null;
  const localUri = useMemo(() => resolveLocalUri(rawLocal), [rawLocal]);
  const storagePath = asset?.storagePath ?? null;
  const knownAspect =
    asset && asset.width && asset.height && asset.width > 0 && asset.height > 0
      ? asset.width / asset.height
      : null;
  const [signed, setSigned] = useState<{ path: string; url: string } | null>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  const uri = localUri ?? (storagePath && signed?.path === storagePath ? signed.url : null);

  useEffect(() => {
    if (localUri || !storagePath) return;
    let cancelled = false;
    signStoragePath(storagePath)
      .then((url) => {
        if (!cancelled) setSigned({ path: storagePath, url });
      })
      // The picture shows once it can be signed; the overlay stays in place meanwhile.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [localUri, storagePath]);

  useEffect(() => {
    if (!uri || asset?.kind === 'video') return;
    let cancelled = false;
    Image.getSize(
      uri,
      (w, h) => {
        if (!cancelled && w > 0 && h > 0) setMeasured(w / h);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [uri, asset?.kind]);

  return { uri, aspect: measured ?? knownAspect ?? 1 };
}
