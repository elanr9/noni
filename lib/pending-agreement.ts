import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';

import { useAgreementUpdates } from './agreement-updates';

// Each agreement opens itself once per app run, so backing out is possible
// and it is still the first thing seen the next time the app opens.
const shown = new Set<string>();

/** The app opened this agreement itself (from the setup list), so it does not open again on its own. */
export function markAgreementShown(applicationId: string): void {
  shown.add(applicationId);
}

/**
 * When a company they post for sent a new agreement (migration 226), opening
 * the app (or coming back to it) goes straight to it. A first agreement never
 * opens itself: the invite or the yes comes first, and Sign is the path's first step.
 */
export function usePendingAgreement(creatorId: string | null): void {
  const router = useRouter();
  useEffect(() => {
    if (!creatorId) return;
    let live = true;
    const check = () => {
      void useAgreementUpdates
        .getState()
        .load(creatorId)
        .then((updates) => {
          const update = updates.find((u) => !shown.has(u.id));
          if (!live || !update) return;
          shown.add(update.id);
          router.push(`/(creator)/agreement/${update.id}` as never);
        })
        .catch(() => undefined);
    };
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [creatorId, router]);
}
