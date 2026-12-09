// A company's group link (usenoni.app/j/<code>, migration 252). The link page
// makes a creator invite from the name and email typed there, and its last
// step opens noni://join/<invite token>. The token is kept until someone is
// signed in, then claim_link_invite binds that invite to their account, so it
// lands whatever email they signed in with (an Apple relay address, another
// Google account). After that the invite is an ordinary creator invite: a new
// person does the chat and joins the company, someone already on Noni gets
// the accept sheet.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SupabaseClient } from '@supabase/supabase-js';

import { supabase } from './supabase';

const KEY = 'noni.join-link-token';
const TOKEN_RE = /^[a-f0-9]{16,64}$/i;

// The generated types do not know this function yet.
const db = supabase as unknown as SupabaseClient;

const listeners = new Set<() => void>();

/** Called after a claim moved an invite onto this account. */
export function onJoinLinkClaimed(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The token in a noni://join/<token> path, or null. */
export function joinTokenFromPath(path: string): string | null {
  const m = /(?:^|\/)join\/([a-f0-9]+)\/?(?:[?#]|$)/i.exec(path);
  return m && TOKEN_RE.test(m[1]) ? m[1].toLowerCase() : null;
}

/** Keeps the token, and claims it at once when someone is signed in. */
export async function saveJoinToken(token: string): Promise<void> {
  if (!TOKEN_RE.test(token)) return;
  await AsyncStorage.setItem(KEY, token.toLowerCase()).catch(() => undefined);
  await claimSavedJoinLink();
}

let claiming: Promise<void> | null = null;

/** Binds a kept group link invite to the signed in account. Never throws. */
export function claimSavedJoinLink(): Promise<void> {
  claiming ??= (async () => {
    try {
      const token = await AsyncStorage.getItem(KEY);
      if (!token) return;
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) return;
      const { data, error } = await db.rpc('claim_link_invite', { p_token: token });
      if (error) {
        console.error('group link claim failed', error.message);
        return;
      }
      // Claimed, or no longer open (used, expired, replaced): either way done.
      await AsyncStorage.removeItem(KEY);
      if (data) listeners.forEach((fn) => fn());
    } catch (e) {
      console.error('group link claim failed', e);
    } finally {
      claiming = null;
    }
  })();
  return claiming;
}
