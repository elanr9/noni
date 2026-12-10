/**
 * A company's reference videos are each made into a guided post without anyone
 * asking (owner 2026-12-09), so creators get Use format on them.
 *
 * For every reference link with no post in the library yet: a quiet run is
 * started on the server (reference-post, `auto`: no push), and when it is
 * ready the post is saved the same way a reviewed one is. A link is only ever
 * started once from a phone, so a post the manager deleted, or a video that
 * could not be read, is not paid for again.
 */
import { useCallback, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';

import { writeBriefCaption } from './brief-caption';
import { importSaveInput } from './brief-import';
import { uid } from './brief-library';
import { useLibStore } from './brief-library-api';
import { REFERENCE_VIDEOS, isFormatLink, sameVideo, videoKey } from './inspiration';
import { loadMyListings, pickListing } from './marketplace-api';
import { dismissPost, followPost, linkPosts, startPost } from './reference-brief';

const STARTED = (companyId: string) => `noni.reference-auto.${companyId}`;
const LOOK_MS = 8000;
let busy = false;

async function startedFor(companyId: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(STARTED(companyId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** One pass. True while a post is still being made, so the caller looks again. */
export async function syncReferencePosts(companyId: string, userId: string | null): Promise<boolean> {
  if (busy) return true;
  busy = true;
  try {
    const links = (pickListing(await loadMyListings(companyId))?.post_formats ?? []).filter(isFormatLink).slice(0, REFERENCE_VIDEOS);
    if (!links.length) return false;
    const lib = useLibStore.getState();
    if (!(lib.loaded && lib.companyId === companyId)) await lib.load(companyId);
    const have = useLibStore.getState().briefs;
    const need = links.filter((l) => !have.some((b) => sameVideo(b.link, l)));
    if (!need.length) return false;

    const runs = await linkPosts();
    const started = await startedFor(companyId);
    let pending = false;
    for (const link of need) {
      const run = runs.find((r) => sameVideo(r.url, link));
      if (run?.status === 'ready') {
        try {
          const post = await followPost(run.id);
          const input = importSaveInput({ ...post, link }, uid());
          const out = useLibStore.getState().saveBrief(input, { userId, name: 'You' });
          const error = await out.synced;
          if (!error && !/\S/.test(input.caption ?? '')) void writeBriefCaption(input.id);
          await dismissPost(run.id);
        } catch {
          // Left as it is; the next pass tries again.
        }
      } else if (run && run.status !== 'failed') {
        pending = true;
      } else if (!run && !started.has(videoKey(link))) {
        try {
          await startPost(link, '', true);
          started.add(videoKey(link));
          await AsyncStorage.setItem(STARTED(companyId), JSON.stringify([...started])).catch(() => undefined);
          pending = true;
        } catch {
          // Not a manager here, or the post could not be opened: nothing to wait on.
        }
      }
    }
    return pending;
  } catch {
    return false;
  } finally {
    busy = false;
  }
}

/** Keeps the reference posts made while this screen is in view. `tick` changes when a link was just added. */
export function useReferencePosts(companyId: string | null | undefined, userId: string | null, tick = 0): void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!companyId) return;
      let live = true;
      const look = async () => {
        const pending = await syncReferencePosts(companyId, userId);
        if (live && pending) timer.current = setTimeout(() => void look(), LOOK_MS);
      };
      void look();
      return () => {
        live = false;
        if (timer.current) clearTimeout(timer.current);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companyId, userId, tick]),
  );
}
