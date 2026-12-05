import { Linking } from 'react-native';

import { resolveVideoLink } from './video-thumb';

/**
 * Opens one video in its own app, on the video. A link saved with share
 * tracking on it, or a share link, lands on the app's home screen, so the
 * post's plain address is worked out first and that is what is opened.
 */
export async function openVideo(url: string): Promise<void> {
  const clean = (await resolveVideoLink(url)) ?? url;
  await Linking.openURL(clean).catch(() => undefined);
}
