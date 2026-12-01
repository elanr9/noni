// A creator no campaign has taken on yet: what they still owe before they can
// look at campaigns. One store, read by Home (the setup list), the tab bar
// (hidden until the required steps are done) and the creator layout (every
// other screen sends them back to Home until then).
import { create } from 'zustand';

import { loadLegalStatus } from './legal';
import { missingToApply } from './marketplace';
import { loadMyCampaigns, loadMyResume } from './marketplace-api';
import { loadBankSetup, type BankSetup } from './payouts-api';

export type Starter = {
  /** The creator went through their profile and it has an age and a social. */
  profileReady: boolean;
  legalReady: boolean;
  /** One bank for every campaign to come. An invite in their email counts as on its way. */
  bank: BankSetup;
  campaign: 'none' | 'applied' | 'offered';
  /** The campaign that said yes, for the agreement to sign. */
  listingId: string | null;
};

/** Everything a new creator gives once is in: the profile, legal details and a bank (connected, or its email sent). */
export function starterReady(s: Starter | null): boolean {
  return starterUnlocked(s) && s !== null && s.bank !== 'todo';
}

/** Profile and legal details are what unlock the rest of the app. */
export function starterUnlocked(s: Starter | null): boolean {
  return s !== null && s.profileReady && s.legalReady;
}

type StarterStore = {
  meId: string | null;
  /** Null until the first load lands. */
  starter: Starter | null;
  failed: boolean;
  load: (meId: string, confirmed: boolean) => Promise<void>;
};

export const useStarter = create<StarterStore>((set, get) => ({
  meId: null,
  starter: null,
  failed: false,
  load: async (meId, confirmed) => {
    // Another account's answers never show while this one loads.
    if (get().meId !== meId) set({ meId, starter: null, failed: false });
    try {
      const [resume, legal, campaigns, bank] = await Promise.all([loadMyResume(meId), loadLegalStatus(), loadMyCampaigns(), loadBankSetup(meId).catch((): BankSetup => get().starter?.bank ?? 'todo')]);
      if (get().meId !== meId) return;
      const offered = campaigns.find((c) => c.kind === 'offered' || c.kind === 'invited');
      const applied = campaigns.some((c) => c.kind === 'applied');
      set({
        starter: {
          profileReady: confirmed && missingToApply(resume).length === 0,
          legalReady: legal.ready,
          bank,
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
