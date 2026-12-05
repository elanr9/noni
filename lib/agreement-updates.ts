/**
 * Pay changes (migration 226). When a company's terms change, every creator
 * who signed the old ones is sent a new agreement with the day it starts.
 * They keep posting on the old terms until then; the new ones apply only once
 * signed. This file is both sides: the creator's waiting agreements, and the
 * manager's preview, status, reminder and request to Noni.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';

import { supabase } from './supabase';

// lib/types.ts is generated and does not know migration 226; these calls are typed here.
const db = supabase as unknown as SupabaseClient;

/** One term that moved: what it was, what it becomes, and whether the creator is worse off by it. */
export type TermLine = { key: string; label: string; from: string | null; to: string | null; worse: boolean };

/** A new agreement waiting on the creator. Overdue: the time to sign ran out and posting is locked until it is signed. */
export type AgreementUpdate = {
  id: string;
  company_id: string;
  company_name: string;
  logo_path: string | null;
  brand_color: string | null;
  listing_id: string;
  status: 'pending' | 'overdue';
  contract_title: string;
  contract_body: string;
  lines: TermLine[];
  worse: boolean;
  /** YYYY-MM-DD: the day the new terms start paying. */
  starts_on: string;
  /** YYYY-MM-DD: the old agreement ends at the start of this day for anyone who has not signed. */
  sign_by: string;
  legal_name: string | null;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 13" from a YYYY-MM-DD day, read as that calendar day wherever the phone is. */
export function dayLabel(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? '');
  if (!m) return '';
  return `${MONTHS[Number(m[2]) - 1] ?? ''} ${Number(m[3])}`;
}

/** YYYY-MM-DD moved by whole days. */
export function addDays(day: string, by: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return day;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + by));
  return d.toISOString().slice(0, 10);
}

const PAY_KEYS = new Set(['video', 'slideshow', 'views', 'cap', 'min_views']);

/** "New pay" when a pay number moved, "New terms" when only the work did. */
export function updateTitle(lines: TermLine[]): string {
  return lines.some((l) => PAY_KEYS.has(l.key)) ? 'New pay' : 'New terms';
}

export async function loadMyAgreementUpdates(): Promise<AgreementUpdate[]> {
  const { data, error } = await db.rpc('my_agreement_updates');
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []) as AgreementUpdate[];
}

/** Signs the new agreement. Returns the day its pay starts. */
export async function signAgreementUpdate(id: string, signedName: string, signature: string): Promise<{ pay_from: string | null }> {
  const { data, error } = await db.rpc('sign_agreement_update', { p_id: id, p_signed_name: signedName, p_signature: signature || null });
  if (error) throw new Error(error.message);
  return { pay_from: (data as { pay_from?: string | null } | null)?.pay_from ?? null };
}

type UpdatesStore = {
  meId: string | null;
  rows: AgreementUpdate[];
  loaded: boolean;
  load: (meId: string) => Promise<AgreementUpdate[]>;
  /** Takes a signed agreement off the list at once. */
  drop: (id: string) => void;
};

/** The creator's waiting agreements, shared by Home, the opener and the signing screen. */
export const useAgreementUpdates = create<UpdatesStore>((set, get) => ({
  meId: null,
  rows: [],
  loaded: false,
  load: async (meId) => {
    if (get().meId !== meId) set({ meId, rows: [], loaded: false });
    try {
      const rows = await loadMyAgreementUpdates();
      if (get().meId === meId) set({ rows, loaded: true });
      return rows;
    } catch {
      // An older server, or no signal: nothing waiting is the safe reading. The server still holds the deadline.
      if (get().meId === meId) set({ loaded: true });
      return get().rows;
    }
  },
  drop: (id) => set({ rows: get().rows.filter((r) => r.id !== id) }),
}));

// ------------------------------------------------------------------ company

export type TermsPreview = {
  lines: TermLine[];
  worse: boolean;
  /** Creators who signed the current terms and will be sent the new agreement. */
  creators: number;
  today: string;
  min_start: string;
  max_start: string;
  starts_on: string;
  sign_by: string;
};

/** What saving this patch would change, before anything is saved. */
export async function previewTerms(listingId: string, patch: Record<string, unknown>): Promise<TermsPreview> {
  const { data, error } = await db.rpc('campaign_terms_preview', { p_listing_id: listingId, p_patch: patch });
  if (error) throw new Error(error.message);
  return data as TermsPreview;
}

export type TermsRequest = { id: string; body: string; status: 'open' | 'done' | 'declined'; reply: string | null; created_at: string };

export type TermsStatus = {
  change: { id: string; lines: TermLine[]; worse: boolean; via: 'company' | 'noni'; starts_on: string; sign_by: string; created_at: string } | null;
  creators: { update_id: string; creator_id: string; name: string; avatar_path: string | null; status: 'pending' | 'overdue' | 'signed'; signed_at: string | null; sign_by: string }[];
  request: TermsRequest | null;
};

/** Where the newest change stands: who signed, who has not. Null on a server without migration 226. */
export async function loadTermsStatus(listingId: string): Promise<TermsStatus | null> {
  const { data, error } = await db.rpc('campaign_terms_status', { p_listing_id: listingId });
  if (error) return null;
  return data as TermsStatus;
}

/** Pushes everyone who has not signed. Once a day each; returns how many were sent. */
export async function remindUpdates(changeId: string): Promise<number> {
  const { data, error } = await db.rpc('remind_agreement_updates', { p_change_id: changeId });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}

/** Asks Noni for pay the editor does not offer. One open ask at a time: asking again rewrites it. */
export async function requestTermsChange(body: string): Promise<TermsRequest> {
  const { data, error } = await db.rpc('request_terms_change', { p_body: body });
  if (error) throw new Error(error.message);
  return data as TermsRequest;
}
