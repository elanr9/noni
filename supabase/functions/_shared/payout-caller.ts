// Who is setting up payouts, and for which companies.
//
// A bank account belongs to the person, not to the company they happen to
// have open. The caller is read from the JWT alone, and the companies are
// every one they create for: a creator membership, or a manager or company
// admin who also creates (can_create). The active company never decides it.

import { type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type PayoutCaller = {
  userId: string;
  /** Companies this person creates for; the active one first. */
  companyIds: string[];
};

export async function payoutCaller(
  req: Request,
  admin: SupabaseClient,
): Promise<PayoutCaller | null> {
  const authHeader = req.headers.get('Authorization') ?? '';
  const { data } = await admin.auth.getUser(authHeader.replace('Bearer ', ''));
  if (!data?.user) return null;
  const userId = data.user.id;

  const [{ data: profile }, { data: members, error }] = await Promise.all([
    admin.from('profiles').select('active_company_id').eq('id', userId).maybeSingle(),
    admin
      .from('company_members')
      .select('company_id, role, can_create')
      .eq('profile_id', userId)
      .is('removed_at', null),
  ]);
  if (error) throw error;

  const active = (profile?.active_company_id as string | null) ?? null;
  const companyIds = (members ?? [])
    .filter((m) => m.role === 'creator' || m.can_create === true)
    .map((m) => m.company_id as string)
    .sort((a, b) => Number(b === active) - Number(a === active));
  return { userId, companyIds };
}
