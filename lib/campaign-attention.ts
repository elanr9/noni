// Creator side: what waits on the creator in each campaign they are in. Read by
// the campaign bar (the red dot), the Messages tab badge and Home's To do.
import { create } from 'zustand';

import { loadCreatorInbox } from './creator-inbox-api';
import { ensureNoniWelcome, loadNoniInbox } from './noni-chat-api';
import { loadSetupState, refreshSetupState, type SetupState } from './setup';

/** Who wrote the newest unread message in a campaign. No name means the company's team thread. */
export type DmFrom = { name: string | null };

type Attention = {
  meId: string | null;
  /** Unread messages per campaign. */
  dm: Record<string, number>;
  /** Who the newest unread message per campaign is from, for the face on the Messages tab. */
  dmFrom: Record<string, DmFrom | null>;
  /** Setup state per campaign. */
  setup: Record<string, SetupState>;
  /** Unread in the thread with Noni, which belongs to no campaign. */
  noni: number;
  loadDms(ids: string[], meId: string): Promise<void>;
  /** Writes Jake's welcome the first time, then counts the unread. */
  loadNoni(meId: string): Promise<void>;
  /** activeId: the campaign the app is on, read through the shared setup state. */
  loadSetup(ids: string[], meId: string, activeId: string | null | undefined): Promise<void>;
};

/** The person the welcome was checked for this session. */
let welcomed: string | null = null;

export const useCampaignAttention = create<Attention>((set, get) => ({
  meId: null,
  dm: {},
  dmFrom: {},
  setup: {},
  noni: 0,
  async loadNoni(meId) {
    if (welcomed !== meId) {
      await ensureNoniWelcome();
      welcomed = meId;
    }
    const row = await loadNoniInbox(meId);
    set({ noni: row.unread });
  },
  async loadDms(ids, meId) {
    const rows = await Promise.all(
      ids.map(async (id) => {
        try {
          const box = await loadCreatorInbox(id, meId);
          const waiting = [
            ...(box.team.unread > 0 ? [{ name: null as string | null, at: box.team.lastMessageAt ?? '' }] : []),
            ...box.dms.filter((d) => d.unread > 0).map((d) => ({ name: d.name as string | null, at: d.lastMessageAt ?? '' })),
          ].sort((a, b) => b.at.localeCompare(a.at));
          const count = box.team.unread + box.dms.reduce((total, d) => total + d.unread, 0);
          const before = get().dmFrom[id];
          const first = waiting[0];
          // Keep the same object while the sender is the same, so the tab bar does not redraw every poll.
          const from = first ? (before && before.name === first.name ? before : { name: first.name }) : null;
          return { id, count, from };
        } catch {
          return { id, count: get().dm[id] ?? 0, from: get().dmFrom[id] ?? null };
        }
      }),
    );
    set((s) => ({ meId, dm: Object.fromEntries(rows.map((r) => [r.id, r.count])), dmFrom: Object.fromEntries(rows.map((r) => [r.id, r.from])), setup: s.meId === meId ? s.setup : {} }));
  },
  async loadSetup(ids, meId, activeId) {
    const rows = await Promise.all(ids.map(async (id) => [id, await (id === activeId ? refreshSetupState(id, meId) : loadSetupState(id, meId))] as const));
    set((s) => ({ meId, setup: Object.fromEntries(rows), dm: s.meId === meId ? s.dm : {} }));
  },
}));
