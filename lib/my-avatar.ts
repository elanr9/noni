import { useEffect, useState } from 'react';

import { useAuth } from './auth';
import { signedAvatarUrl } from './creator-settings-api';

// One signed URL per stored path, shared by every screen that shows the photo.
const cache = new Map<string, string>();

/** The signed-in person's profile photo, or null while it loads or when there is none. */
export function useMyAvatar(): string | null {
  const { profile } = useAuth();
  const path = profile?.avatar_path ?? null;
  // Bumped when a URL lands in the cache, so the read below sees it.
  const [, setLoaded] = useState(0);

  useEffect(() => {
    if (!path || cache.has(path)) return;
    let live = true;
    void signedAvatarUrl(path)
      .then((signed) => {
        if (!signed) return;
        cache.set(path, signed);
        if (live) setLoaded((n) => n + 1);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [path]);

  return path ? (cache.get(path) ?? null) : null;
}
