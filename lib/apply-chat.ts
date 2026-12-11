// The Get Started chat (app/(auth)/get-started): a creator makes their
// profile in a conversation with Noni, the same one the website runs
// (edge function apply-chat). The agenda lives on the server; this file is
// the wire. The chat runs signed out, as a guest: the answers are saved
// under an id made on this device. Signing in with Google is the last step,
// and applyClaim then moves the answers to the account, which approves the
// creator and makes their profile.
import * as Crypto from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export type ChatOption = { value: string; label: string };
export type ChatSlot = {
  key: string;
  /** closed: the chat ended without a profile (a country Noni cannot pay in). Nothing more is asked. */
  kind: 'choice' | 'multi' | 'text' | 'age' | 'done' | 'closed';
  options?: ChatOption[];
  placeholder?: string;
  max?: number;
};
export type ChatLine = { role: 'assistant' | 'user'; text: string; slot: string };
export type ChatProgress = { at: number; total: number };
export type ChatAnswer = { slot: string; value: string | string[]; text: string };
export type ApplyStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export type ApplyState = {
  /** Null when this account has not started the creator chat. */
  status: ApplyStatus | null;
  hasProfile: boolean;
  messages: ChatLine[];
  pending: ChatSlot | null;
  progress: ChatProgress | null;
};

export type TurnResult = { pending: ChatSlot | null; progress: ChatProgress | null; status: ApplyStatus };

/** Noni's opening, written out a line at a time. It always asks the name first. */
export const INTRO_LINES = ["Hi, I'm Noni!", 'I have a few questions so we can get our UGC journey started.', "What's your first and last name?"] as const;
export const ASK_NAME = INTRO_LINES.join(' ');

// The name typed to someone already signed in with no account yet. Kept here so
// the chat picks up where it left off however the screen comes back.
let startedName: string | null = null;
export function setGetStartedName(name: string | null): void {
  startedName = name;
}
export function getStartedName(): string | null {
  return startedName;
}

// The guest this device is chatting as, until they sign in. Kept here so the
// claim still knows it however the sign in returns (the sheet, or the auth callback route).
let guest: string | null = null;
export function guestId(): string | null {
  return guest;
}
export function newGuest(): string {
  guest = Crypto.randomUUID();
  return guest;
}
export function clearGuest(): void {
  guest = null;
}

async function post(body: Record<string, unknown>, stream = false): Promise<Response> {
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!baseUrl || !anonKey) throw new Error('Supabase is not configured');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session && !guest) throw new Error('You are signed out');
  const doFetch = (Platform.OS === 'web' ? fetch.bind(globalThis) : expoFetch) as typeof fetch;
  const response = await doFetch(`${baseUrl}/functions/v1/apply-chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(stream ? { Accept: 'text/event-stream' } : {}),
      apikey: anonKey,
      // Signed out, the chat runs as this device's guest.
      ...(session ? { Authorization: `Bearer ${session.access_token}` } : { Authorization: `Bearer ${anonKey}`, 'x-noni-guest': guest ?? '' }),
    },
    body: JSON.stringify({ kind: 'creator', ...body }),
  });
  if (!response.ok) {
    const raw = await response.text();
    let message = `Request failed (${response.status})`;
    try {
      const json = JSON.parse(raw) as { error?: unknown };
      if (typeof json.error === 'string') message = json.error;
    } catch {
      // Not JSON: keep the status line.
    }
    throw new Error(message);
  }
  return response;
}

export async function applyState(): Promise<ApplyState> {
  const data = (await (await post({ action: 'state' })).json()) as {
    applications?: { kind: string; status: ApplyStatus }[];
    has_profile?: boolean;
    messages?: ChatLine[];
    pending?: ChatSlot | null;
    progress?: ChatProgress;
  };
  const app = (data.applications ?? []).find((a) => a.kind === 'creator');
  return {
    status: app?.status ?? null,
    hasProfile: data.has_profile === true,
    messages: data.messages ?? [],
    pending: data.pending ?? null,
    progress: data.progress ?? null,
  };
}

/** Makes the draft (a no-op when one exists), opening with the name question and its answer. */
export async function applyStart(name: string): Promise<void> {
  await post({
    action: 'start',
    name,
    intro: [
      { role: 'assistant', text: ASK_NAME, slot: 'intro_name' },
      { role: 'user', text: name, slot: 'intro_name' },
    ],
  });
}

/** After sign in: the guest's answers become this account's, and a finished chat makes the creator's profile. */
export async function applyClaim(): Promise<boolean> {
  if (!guest) return false;
  const data = (await (await post({ action: 'claim', guest })).json()) as { claimed?: boolean };
  guest = null;
  return data.claimed === true;
}

/** One turn: saves the answer (none on the opening turn) and streams Noni's next line. */
export async function applyTurn(answer: ChatAnswer | null, onDelta: (text: string) => void): Promise<TurnResult> {
  const response = await post({ action: 'turn', in_app: true, no_ending: true, ...(answer ? { answer } : {}) }, true);
  let result: TurnResult | null = null;
  const read = (block: string) => {
    const data = block
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data) return;
    let event: { type?: string; text?: string; pending?: ChatSlot | null; progress?: ChatProgress; status?: ApplyStatus };
    try {
      event = JSON.parse(data) as typeof event;
    } catch {
      return;
    }
    if (event.type === 'delta' && typeof event.text === 'string') onDelta(event.text);
    if (event.type === 'done') result = { pending: event.pending ?? null, progress: event.progress ?? null, status: event.status ?? 'draft' };
  };

  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let cut = buffer.indexOf('\n\n');
      while (cut >= 0) {
        read(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
        cut = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) read(buffer);
  } else {
    for (const block of (await response.text()).replace(/\r\n/g, '\n').split('\n\n')) read(block);
  }
  if (!result) throw new Error('Noni could not answer. Try again.');
  return result;
}
