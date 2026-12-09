import { getShareExtensionKey } from 'expo-share-intent';

import { joinTokenFromPath, saveJoinToken } from '../lib/join-link';

/**
 * A link shared to Noni from TikTok or Instagram arrives as a deep link
 * carrying the share extension key. Open the new brief modal, which reads
 * the shared link into its Add link field. noni://join/<token> comes from a
 * company's group link page (lib/join-link.ts).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.includes(`dataUrl=${getShareExtensionKey()}`)) {
    return '/(admin)/new-brief?slot=new';
  }
  // A company's group link: keep the invite for whoever signs in, open the app as usual.
  const joinToken = joinTokenFromPath(path);
  if (joinToken) {
    void saveJoinToken(joinToken);
    return '/';
  }
  return path;
}
