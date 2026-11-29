// Creator invites waiting for the signed-in person (migration 175). A company
// invites by email; someone who already has Noni says yes in the app.
import type { SupabaseClient } from '@supabase/supabase-js';

import { supabase } from './supabase';

// The generated types do not know these functions yet.
const db = supabase as unknown as SupabaseClient;

export type PendingInvite = { id: string; companyId: string; companyName: string; logoPath: string | null };

export async function loadPendingInvites(): Promise<PendingInvite[]> {
  const { data, error } = await db.rpc('my_pending_invites');
  if (error) throw error;
  return ((data ?? []) as { id: string; company_id: string; company_name: string; logo_path: string | null }[]).map((r) => ({
    id: r.id,
    companyId: r.company_id,
    companyName: r.company_name,
    logoPath: r.logo_path,
  }));
}

/** Accept joins the company; decline ends the invite. */
export async function answerInvite(inviteId: string, accept: boolean): Promise<void> {
  const { error } = await db.rpc('answer_my_invite', { p_invite_id: inviteId, p_accept: accept });
  if (error) throw error;
}
