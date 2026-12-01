// Creating a Mercury recipient invite and recording it on the creator's wallet,
// or on the person's own row (creator_bank_setup) when no company holds it.
//
// Shared because two functions need it: mercury-create-invite (creator taps
// "Set up payouts") and mercury-verify-onboarding (the previous link expired,
// so issue a fresh one). Edge functions cannot import each other's entrypoints
// without running their Deno.serve, so the logic lives here.

import { type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { callProxy, getCreatorEmail, type MercuryInvite } from './mercury.ts';
import { writeBankSetup } from './bank-setup.ts';
import { sendMercuryInviteEmail } from './mercury-emails.ts';

export type InviteResult = {
  inviteId: string;
  status: string;
  /** Server-side only. Never return this to the app. */
  onboardingUrl: string;
  email: string;
};

/**
 * Create a Mercury invite for a creator and store it on creator_wallets, or
 * on creator_bank_setup when companyId is null (no company yet, or the open
 * invite already lives on the person row).
 *
 * Order matters. Mercury is called first, then the row is written, then the
 * email goes out: if the email fails we still hold the invite id and the sweep
 * or a retry can recover, whereas emailing a link we never recorded would leave
 * a creator onboarding into a payout identity we cannot match back to them.
 */
export async function createInviteForCreator(
  admin: SupabaseClient,
  creatorId: string,
  companyId: string | null,
): Promise<InviteResult> {
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('full_name')
    .eq('id', creatorId)
    .maybeSingle();
  if (profileError) throw profileError;

  const email = await getCreatorEmail(admin, creatorId);
  // Mercury requires a name when no recipientId is supplied. Fall back to the
  // email local part so a creator who never set a display name is not blocked.
  // The legal name from the creator's one-time legal setup (migration 181)
  // is the one the bank and the tax form should carry.
  const { data: legal } = await admin
    .from('creator_legal')
    .select('legal_first_name, legal_last_name')
    .eq('user_id', creatorId)
    .maybeSingle();
  const legalName = legal ? `${legal.legal_first_name} ${legal.legal_last_name}`.trim() : '';
  const name = legalName || profile?.full_name?.trim() || email.split('@')[0];

  const invite = await callProxy<MercuryInvite>('/invite', 'POST', {
    contactEmail: email,
    name,
    paymentMethods: ['ach'],
    requireTaxDocument: true,
    // Never true. Noni sends its own branded email; see mercury-emails.ts.
    sendEmail: false,
  });

  if (!invite?.id || !invite?.onboardingUrl) {
    throw new Error('Mercury returned an invite with no id or onboardingUrl');
  }

  const issued = {
    mercury_invite_id: invite.id,
    mercury_onboarding_url: invite.onboardingUrl,
    mercury_invite_status: 'created',
    mercury_invite_sent_at: new Date().toISOString(),
    // A re-issued invite starts the reminder clock over.
    mercury_invite_reminder_sent_at: null,
  };
  if (companyId) {
    const { error: walletError } = await admin
      .from('creator_wallets')
      .upsert({ company_id: companyId, creator_id: creatorId, ...issued }, { onConflict: 'company_id,creator_id' });
    if (walletError) throw walletError;
  } else {
    await writeBankSetup(admin, creatorId, issued);
  }

  await sendMercuryInviteEmail(email, profile?.full_name ?? null, invite.onboardingUrl);

  return {
    inviteId: invite.id,
    status: invite.status,
    onboardingUrl: invite.onboardingUrl,
    email,
  };
}
