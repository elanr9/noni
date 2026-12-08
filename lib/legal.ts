/**
 * A creator's legal details, given once (migration 181): legal name, date of
 * birth and home address, a confirmation that they are an independent
 * contractor, and an ID check run by Stripe. Only connecting a bank needs it
 * (migration 240): it runs at the first cash out, never before. The SSN, the tax form and the bank account are
 * taken by Mercury; the ID and selfie by Stripe. Noni keeps none of those.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';

import { US_REGIONS } from './countries';
import { supabase } from './supabase';

/** The Terms of Service in force: the effective date in noni-web content/terms.md. */
export const TERMS_VERSION = '2026-11-29';
export const TERMS_URL = 'https://www.usenoni.app/terms';

export type IdentityStatus = 'none' | 'pending' | 'verified' | 'failed';

export type LegalDetails = {
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD. */
  dateOfBirth: string;
  /** ISO code. */
  country: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
};

export type LegalStatus = {
  completed: boolean;
  /** The contractor confirmation is given, so the ID check can run (migration 202). */
  attested: boolean;
  identityStatus: IdentityStatus;
  identityRequired: boolean;
  /** May apply and sign. Always true since migration 240: nothing legal is asked before the first cash out. */
  ready: boolean;
  /** The ID check is passed (or not asked for), so a bank can be connected. */
  identityReady: boolean;
};

export const EMPTY_LEGAL: LegalDetails = { firstName: '', lastName: '', dateOfBirth: '', country: 'US', line1: '', line2: '', city: '', region: '', postalCode: '' };

/** "01152000" or "1/15/2000" as typed -> "01/15/2000". */
export function formatBirthInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** "MM/DD/YYYY" -> "YYYY-MM-DD", or null when it is not a real date. */
export function parseBirthInput(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [month, day, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (year < 1900) return null;
  return `${m[3]}-${m[1]}-${m[2]}`;
}

/** "YYYY-MM-DD" -> "MM/DD/YYYY". */
export function birthInputFromIso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}

/** Whole years between a YYYY-MM-DD birth date and today. */
export function ageOn(iso: string, today: Date = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number);
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age -= 1;
  return age;
}

export type LegalStep = 'name' | 'birth' | 'country' | 'address';

/** What is wrong with one step, or null when it can move on. */
export function legalStepError(step: LegalStep, d: LegalDetails, today: Date = new Date()): string | null {
  if (step === 'name') return d.firstName.trim() && d.lastName.trim() ? null : 'Enter your legal first and last name';
  if (step === 'birth') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dateOfBirth)) return 'Enter your date of birth';
    return ageOn(d.dateOfBirth, today) >= 18 ? null : 'You must be 18 or older';
  }
  if (step === 'country') return /^[A-Z]{2}$/.test(d.country) ? null : 'Pick your country';
  if (d.line1.trim().length < 3 || !d.city.trim()) return 'Enter your home address';
  if (d.country === 'US') {
    if (!US_REGIONS.has(d.region.trim().toUpperCase())) return 'Pick your state';
    if (!/^\d{5}(-\d{4})?$/.test(d.postalCode.trim())) return 'Check your ZIP code';
  }
  return null;
}

/** The address on one line, for the review step. */
export function addressLine(d: LegalDetails): string {
  return [d.line1.trim(), d.line2.trim(), d.city.trim(), [d.region.trim().toUpperCase(), d.postalCode.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

// creator_legal and its functions land with migration 181; the generated types catch up on the next regen.
type Untyped = {
  from: (t: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;
};
const db = supabase as unknown as Untyped;

type LegalRow = {
  legal_first_name: string | null;
  legal_last_name: string | null;
  date_of_birth: string | null;
  country: string;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
};

/** The creator's own details, or null when they have not given them. */
export async function loadLegal(userId: string): Promise<LegalDetails | null> {
  const { data, error } = await db
    .from('creator_legal')
    .select('legal_first_name, legal_last_name, date_of_birth, country, address_line1, address_line2, city, region, postal_code')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error('Could not load your legal details.');
  const r = data as LegalRow | null;
  if (!r) return null;
  return {
    // Empty until the ID check has passed: the name is read off the ID (migration 202).
    firstName: r.legal_first_name ?? '',
    lastName: r.legal_last_name ?? '',
    dateOfBirth: r.date_of_birth ?? '',
    country: r.country,
    line1: r.address_line1 ?? '',
    line2: r.address_line2 ?? '',
    city: r.city ?? '',
    region: r.region ?? '',
    postalCode: r.postal_code ?? '',
  };
}

export async function loadLegalStatus(): Promise<LegalStatus> {
  const { data, error } = await db.rpc('my_legal_status');
  if (error) throw new Error('Could not load your legal details.');
  const s = (data ?? {}) as { completed?: boolean; attested?: boolean; identity_status?: IdentityStatus; identity_required?: boolean; ready?: boolean; identity_ready?: boolean };
  return { completed: s.completed === true, attested: s.attested === true || s.completed === true, identityStatus: s.identity_status ?? 'none', identityRequired: s.identity_required === true, ready: s.ready === true, identityReady: (s.identity_ready ?? s.ready) === true };
}

/** Saves the details with the creator's confirmation. The server checks every field again. */
export async function saveLegal(d: LegalDetails): Promise<void> {
  const { error } = await db.rpc('save_creator_legal', {
    p_first_name: d.firstName,
    p_last_name: d.lastName,
    p_date_of_birth: d.dateOfBirth,
    p_country: d.country,
    p_address_line1: d.line1,
    p_address_line2: d.line2,
    p_city: d.city,
    p_region: d.region,
    p_postal_code: d.postalCode,
    p_attest: true,
  });
  if (error) throw new Error(error.message || 'Could not save your details. Try again.');
  // The confirm step also accepts the Noni Terms; kept on record with the version (migration 187).
  const terms = await db.rpc('accept_terms', { p_audience: 'creator', p_version: TERMS_VERSION });
  if (terms.error) throw new Error('Could not save your details. Try again.');
}

/**
 * The creator confirms they work as an independent contractor and accepts the
 * Noni Terms, both kept on record. This is all the app asks before the ID
 * check: the legal name comes from the ID (migration 202).
 */
export async function attestLegal(): Promise<void> {
  const { error } = await db.rpc('attest_creator_legal');
  if (error) throw new Error('Could not save that. Try again.');
  const terms = await db.rpc('accept_terms', { p_audience: 'creator', p_version: TERMS_VERSION });
  if (terms.error) throw new Error('Could not save that. Try again.');
}

type IdentityAnswer = { url?: string; verified?: boolean; pending?: boolean; available?: boolean; status?: IdentityStatus; message?: string; error?: string };

async function identity(action: 'start' | 'check' | 'probe'): Promise<IdentityAnswer> {
  const { data, error } = await supabase.functions.invoke('creator-identity', { body: { action } });
  if (!error) return (data ?? {}) as IdentityAnswer;
  if (error instanceof FunctionsHttpError) {
    const body = (await (error.context as Response).json().catch(() => null)) as IdentityAnswer | null;
    throw new Error(body?.message ?? 'The ID check is not available right now. Try again.');
  }
  throw new Error('Could not reach Noni. Check your connection and try again.');
}

/** The app address Stripe's page hands back to, through usenoni.app/verified. */
const IDENTITY_RETURN = 'noni://legal';

export type IdentityOutcome = { status: IdentityStatus; message?: string } | { status: 'unavailable' };

/**
 * Runs the ID check on Stripe's page, then asks for the result until Stripe
 * has one (it reads the document for a few seconds after the page closes).
 */
export async function runIdentityCheck(): Promise<IdentityOutcome> {
  const start = await identity('start');
  if (start.available === false) return { status: 'unavailable' };
  if (start.verified) return { status: 'verified' };
  if (start.status === 'failed') return { status: 'failed', message: start.message };
  if (start.pending) return { status: 'pending' };
  if (!start.url) throw new Error('The ID check is not available right now. Try again.');
  await WebBrowser.openAuthSessionAsync(start.url, IDENTITY_RETURN);
  for (let i = 0; i < 10; i += 1) {
    const res = await identity('check');
    if (res.status && res.status !== 'pending') return { status: res.status, message: res.message };
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { status: 'pending' };
}

/** Whether the ID check can run at all (Stripe Identity is switched on for Noni). */
export async function identityAvailable(): Promise<boolean> {
  return (await identity('probe')).available === true;
}

export async function checkIdentity(): Promise<{ status: IdentityStatus; message?: string }> {
  const res = await identity('check');
  return { status: res.status ?? 'none', message: res.message };
}
