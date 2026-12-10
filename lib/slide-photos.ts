// The photos a creator has put on slideshows before, newest first, kept on
// this phone so the same picture is one tap the next time instead of a hunt
// through the camera roll. Noni never reads the camera roll itself: only
// photos that were chosen are here, as the copies the picker already keeps
// (components/creator/briefs/drafts.ts), and a photo whose file is gone drops
// off the list.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { Image } from 'react-native';

import { existingPickUri, listPickCopies } from '../components/creator/briefs/drafts';
import { INSTAGRAM_ASPECT, TIKTOK_ASPECT } from '../components/creator/briefs/slides/photo-picker';
import { centeredCrop } from '../components/creator/slides/photo-crop';
import type { PickedPhoto } from './submissions';

const MAX = 90;
const key = (userId: string) => `noni.slides.photos.${userId}`;

function valid(x: unknown): x is PickedPhoto {
  return !!x && typeof x === 'object' && typeof (x as { uri?: unknown }).uri === 'string';
}

const nameOf = (uri: string) => uri.split('/').pop() ?? uri;

export async function loadUsedPhotos(userId: string): Promise<PickedPhoto[]> {
  let kept: PickedPhoto[] = [];
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      kept = list.filter(valid).flatMap((p) => {
        const uri = existingPickUri(p.uri);
        return uri ? [{ ...p, uri }] : [];
      });
    }
  } catch {
    kept = [];
  }
  // Photos chosen before this list was kept are still on the phone as their copies: they belong here too.
  const names = new Set(kept.map((p) => nameOf(p.uri)));
  const older = listPickCopies()
    .filter((uri) => !names.has(nameOf(uri)))
    .map((uri): PickedPhoto => ({ uri, mimeType: null }));
  return [...kept, ...older].slice(0, MAX);
}

/** A photo from the list ready for a slide: one found on the phone has no size yet, and the crop needs it. */
export async function sizedPhoto(p: PickedPhoto): Promise<PickedPhoto> {
  if (p.source) return p;
  try {
    const source = await new Promise<{ width: number; height: number }>((resolve, reject) => Image.getSize(p.uri, (width, height) => resolve({ width, height }), reject));
    if (!(source.width > 0 && source.height > 0)) return p;
    return { ...p, source, crop: centeredCrop(source, TIKTOK_ASPECT), cropInstagram: centeredCrop(source, INSTAGRAM_ASPECT) };
  } catch {
    return p;
  }
}

/** Puts these first (in the order given) and returns the new list. */
export async function addUsedPhotos(userId: string, added: PickedPhoto[]): Promise<PickedPhoto[]> {
  const before = await loadUsedPhotos(userId);
  const names = new Set(added.map((a) => nameOf(a.uri)));
  const next = [...added, ...before.filter((b) => !names.has(nameOf(b.uri)))].slice(0, MAX);
  await AsyncStorage.setItem(key(userId), JSON.stringify(next)).catch(() => undefined);
  return next;
}
