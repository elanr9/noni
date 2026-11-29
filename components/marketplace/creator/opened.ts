// Which campaigns this creator has opened, kept on the device so the "new"
// dot leaves a row for good once it was looked at.
import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const MEMORY = ':memory:';
const KEEP = 500;
const key = (user: string) => `noni.market.opened.${user}`;

type State = { user: string | null; seen: ReadonlySet<string> | null };
const useStore = create<State>(() => ({ user: null, seen: null }));

let loading: { user: string; done: Promise<void> } | null = null;

function load(user: string): Promise<void> {
  const s = useStore.getState();
  if (s.user === user && s.seen) return Promise.resolve();
  if (loading?.user === user) return loading.done;
  useStore.setState({ user, seen: null });
  const done = (async () => {
    let ids: string[] = [];
    if (user !== MEMORY) {
      try {
        const raw = await AsyncStorage.getItem(key(user));
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === 'string');
      } catch {
        ids = [];
      }
    }
    if (useStore.getState().user === user) useStore.setState({ seen: new Set(ids) });
  })();
  loading = { user, done };
  return done;
}

/** Remember that a campaign was opened. Without a user it lasts until the app closes. */
export async function markOpened(user: string | null | undefined, id: string): Promise<void> {
  const who = user ?? MEMORY;
  await load(who);
  const s = useStore.getState();
  if (s.user !== who || !s.seen || s.seen.has(id)) return;
  const next = new Set(s.seen);
  next.add(id);
  useStore.setState({ seen: next });
  if (who !== MEMORY) AsyncStorage.setItem(key(who), JSON.stringify([...next].slice(-KEEP))).catch(() => undefined);
}

/** The opened ids, or null until they are read (no dots are drawn before that). */
export function useOpenedCampaigns(user: string | null | undefined): ReadonlySet<string> | null {
  const who = user ?? MEMORY;
  useEffect(() => {
    void load(who);
  }, [who]);
  return useStore((s) => (s.user === who ? s.seen : null));
}
