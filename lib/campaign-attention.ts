// Creator side: what waits on the creator in each campaign they are in. Read by
// the campaign bar (the red dot), the Messages tab badge and Home's To do.
import { create } from 'zustand';

import { unreadCreatorDmCount } from './creator-inbox-api';
import { loadSetupState, refreshSetupState, type SetupState } from './setup';

type Attention = {
  meId: string | null;
  /** Unread messages per campaign. */
  dm: Record<string, number>;
  /** Setup state per campaign. */
  setup: Record<string, SetupState>;
  loadDms(ids: string[], meId: string): Promise<void>;
  /** activeId: the campaign the app is on, read through the shared setup state. */
  loadSetup(ids: string[], meId: string, activeId: string | null | undefined): Promise<void>;
};

export const useCampaignAttention = create<Attention>((set, get) => ({
  meId: null,
  dm: {},
  setup: {},
  async loadDms(ids, meId) {
    const rows = await Promise.all(ids.map(async (id) => [id, await unreadCreatorDmCount(id, meId).catch(() => get().dm[id] ?? 0)] as const));
    set((s) => ({ meId, dm: Object.fromEntries(rows), setup: s.meId === meId ? s.setup : {} }));
  },
  async loadSetup(ids, meId, activeId) {
    const rows = await Promise.all(ids.map(async (id) => [id, await (id === activeId ? refreshSetupState(id, meId) : loadSetupState(id, meId))] as const));
    set((s) => ({ meId, setup: Object.fromEntries(rows), dm: s.meId === meId ? s.dm : {} }));
  },
}));
