import { supabase } from './supabase';

/**
 * The company the manager side is working in. Reads now match every company
 * a person belongs to (migration 180), so a manager side list with no other
 * company filter pins itself to this one.
 */
export async function activeCompanyId(): Promise<string | null> {
  const { data: auth } = await supabase.auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return null;
  const { data } = await supabase.from('profiles').select('active_company_id').eq('id', uid).maybeSingle();
  return data?.active_company_id ?? null;
}
