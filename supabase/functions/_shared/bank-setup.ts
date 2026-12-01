// The person's own bank setup (creator_bank_setup, migration 193).
//
// A creator connects their bank before joining any campaign, so the setup is
// kept for the person and carried to the wallet of every company they create
// for. Only the payout functions read and write it.

import { type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type BankSetupRow = {
  creator_id: string;
  payout_ready: boolean;
  payout_rail: string | null;
  mercury_recipient_id: string | null;
  mercury_invite_id: string | null;
  mercury_invite_status: string | null;
  mercury_w9_status: string | null;
  mercury_invite_sent_at: string | null;
  mercury_onboarded_at: string | null;
};

const COLUMNS =
  'creator_id, payout_ready, payout_rail, mercury_recipient_id, mercury_invite_id, mercury_invite_status, mercury_w9_status, mercury_invite_sent_at, mercury_onboarded_at';

/** The table is not there until migration 193 is applied. */
export function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205' || /creator_bank_setup.*(does not exist|schema cache)/i.test(error.message ?? '');
}

/** The person's row, or null when they have none (or the table is not there yet). */
export async function readBankSetup(admin: SupabaseClient, creatorId: string): Promise<BankSetupRow | null> {
  const { data, error } = await admin.from('creator_bank_setup').select(COLUMNS).eq('creator_id', creatorId).maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return (data as BankSetupRow | null) ?? null;
}

/** Writes the given columns on the person's row, creating it when needed. */
export async function writeBankSetup(admin: SupabaseClient, creatorId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await admin
    .from('creator_bank_setup')
    .upsert({ creator_id: creatorId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'creator_id' });
  if (error) throw error;
}

/** Keeps the person row in step with a wallet. Skipped while the table is not there yet. */
export async function mirrorBankSetup(admin: SupabaseClient, creatorId: string, patch: Record<string, unknown>): Promise<void> {
  try {
    await writeBankSetup(admin, creatorId, patch);
  } catch (e) {
    if (!isMissingTable(e as { code?: string; message?: string })) throw e;
  }
}

/** A finished setup with a real Mercury recipient. The person row is never a test placeholder. */
export function bankSetupDone(row: BankSetupRow | null): row is BankSetupRow & { mercury_recipient_id: string } {
  return !!row && row.payout_ready === true && row.payout_rail === 'mercury' && !!row.mercury_recipient_id;
}

/** An invite is out on the person row and not finished. */
export function bankSetupOpen(row: BankSetupRow | null): row is BankSetupRow & { mercury_invite_id: string } {
  return !!row && row.payout_ready !== true && row.mercury_invite_status === 'created' && !!row.mercury_invite_id;
}
