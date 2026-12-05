import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';

import { useAgreementUpdates } from './agreement-updates';
import { loadPendingAgreement } from './marketplace-api';

// Each agreement opens itself once per app run, so backing out is possible
// and it is still the first thing seen the next time the app opens.
const shown = new Set<string>();

/** The app opened this agreement itself (from the setup list), so it does not open again on its own. */
export function markAgreementShown(applicationId: string): void {
  shown.add(applicationId);
}

/**
 * When a company accepted this creator and the agreement is not signed yet,
 * or a company they post for sent a new one (migration 226), opening the app
 * (or coming back to it) goes straight to that agreement.
 */
export function usePendingAgreement(creatorId: string | null): void {
  const router = useRouter();
  useEffect(() => {
    if (!creatorId) return;
    let live = true;
    const check = () => {
      void loadPendingAgreement(creatorId).then(async (pending) => {
        if (!live) return;
        if (pending && !shown.has(pending.id)) {
          shown.add(pending.id);
          router.push(`/(creator)/market/${pending.listing_id}` as never);
          return;
        }
        // A company they already post for changed its terms: the new agreement opens the same way.
        const update = (await useAgreementUpdates.getState().load(creatorId)).find((u) => !shown.has(u.id));
        if (!live || !update) return;
        shown.add(update.id);
        router.push(`/(creator)/agreement/${update.id}` as never);
      });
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
