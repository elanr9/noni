/**
 * The creator's signed agreements, for every campaign they are or were in
 * (Settings, Contracts). signed_agreements rows are permanent and a creator
 * reads their own whatever company the app has open.
 */
import { supabase } from './supabase';

export type MyContract = {
  id: string;
  company_id: string;
  company_name: string | null;
  campaign_title: string | null;
  contract_title: string | null;
  contract_body: string | null;
  signed_name: string | null;
  signed_at: string | null;
  /** Set once the agreement ended; null while it is the one in force. */
  ended_at: string | null;
};

/** Newest first: the agreement in force for each campaign sits above the ones it replaced. */
export async function listMyContracts(creatorId: string): Promise<MyContract[]> {
  const { data, error } = await supabase
    .from('signed_agreements')
    .select('id, company_id, company_name, campaign_title, contract_title, contract_body, signed_name, signed_at, ended_at')
    .eq('creator_id', creatorId)
    .order('signed_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as MyContract[];
}
