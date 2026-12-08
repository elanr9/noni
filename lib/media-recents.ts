// What this phone has added from its camera roll before, newest first, so the
// same screenshot or recording is one tap the next time and is not uploaded
// again. Noni never reads the camera roll itself: the phone's own picker hands
// over only what is chosen, and this list is all that is kept, per company.
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { GsMedia } from './brief-library';

/** Height over width, for the tile's shape. */
export type RecentMedia = GsMedia & { id: string; ratio: number };

const MAX = 60;
const key = (companyId: string) => `noni.media.recents.${companyId}`;

function valid(x: unknown): x is RecentMedia {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === 'string' && typeof r.src === 'string' && (r.kind === 'image' || r.kind === 'video') && typeof r.dur === 'number' && typeof r.ratio === 'number';
}

export async function loadRecentMedia(companyId: string): Promise<RecentMedia[]> {
  try {
    const raw = await AsyncStorage.getItem(key(companyId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch {
    return [];
  }
}

/** Puts these first (in the order given) and returns the new list. */
export async function addRecentMedia(companyId: string, added: RecentMedia[]): Promise<RecentMedia[]> {
  const before = await loadRecentMedia(companyId);
  const next = [...added, ...before.filter((b) => !added.some((a) => a.src === b.src))].slice(0, MAX);
  await AsyncStorage.setItem(key(companyId), JSON.stringify(next)).catch(() => undefined);
  return next;
}
