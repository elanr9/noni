// A creator no campaign has taken on yet: what they still owe before they can
// look at campaigns. One store, read by Home (the setup list), the tab bar
// (hidden until the required steps are done) and the creator layout (every
// other screen sends them back to Home until then).
import { create } from 'zustand';

import { missingToApply } from './marketplace';
import { loadMyCampaigns, loadMyResume } from './marketplace-api';

export type Starter = {
  /** The creator went through their profile and it has an age and a social. */
  profileReady: boolean;
  /** The call with the Noni team is booked. */
  call: boolean;
  campaign: 'none' | 'applied' | 'offered';
  /** The campaign that said yes, for the agreement to sign. */
  listingId: string | null;
};

/** Everything a new creator gives once is in: the profile and the call booked. The ID check and the bank wait for the first cash out (owner, 2026-12-08). */
export function starterReady(s: Starter | null): boolean {
  return starterUnlocked(s) && s !== null && s.call;
}

/** The profile is what unlocks the rest of the app. */
export function starterUnlocked(s: Starter | null): boolean {
  return s !== null && s.profileReady;
}

type StarterStore = {
  meId: string | null;
  /** Null until the first load lands. */
  starter: Starter | null;
  failed: boolean;
  load: (meId: string, confirmed: boolean, callBooked: boolean) => Promise<void>;
};

export const useStarter = create<StarterStore>((set, get) => ({
  meId: null,
  starter: null,
  failed: false,
  load: async (meId, confirmed, callBooked) => {
    // Another account's answers never show while this one loads.
    if (get().meId !== meId) set({ meId, starter: null, failed: false });
    try {
      const [resume, campaigns] = await Promise.all([loadMyResume(meId), loadMyCampaigns()]);
      if (get().meId !== meId) return;
      const offered = campaigns.find((c) => c.kind === 'offered' || c.kind === 'invited');
      const applied = campaigns.some((c) => c.kind === 'applied');
      set({
        starter: {
          profileReady: confirmed && missingToApply(resume).length === 0,
          call: callBooked,
          campaign: offered ? 'offered' : applied ? 'applied' : 'none',
          listingId: offered?.listing_id ?? null,
        },
        failed: false,
      });
    } catch {
      if (get().meId === meId) set({ failed: true });
    }
  },
}));
