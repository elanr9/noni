import {
  defaultMode,
  profileCanCreate,
  profileHasCreatorSide,
  profileIsCampaignManager,
  profileIsPlatformAdmin,
  type AppMode,
} from './active-mode';
import type { Database, Json } from './types';

type ProfileRow = Database['public']['Tables']['profiles']['Row'];

// Sign-in is invite only, and the signup trigger stamps the inviting company
// onto the profile, so every profile has an active company from creation.
export type Profile = ProfileRow & { active_company_id: string };
export type Role = Profile['role'];
export type { AppMode };

export type AppDestination =
  | '/(auth)/login'
  | '/(auth)/invite-required'
  | '/(auth)/get-started'
  | '/(onboarding)'
  | '/(admin)/(tabs)/analytics'
  | '/(admin)/(tabs)/setup'
  | '/(creator)/(tabs)'
  | '/(creator)/(tabs)/market'
  | '/platform-admin'
  | '/company-admin';

// Flags that are true per company live in profiles.onboarding_answers as
// { "<company id>": true } maps: one person can be set up in one company and
// new in another. Migration 139 carried the older person-wide flags
// (setup_complete, manager_setup_complete, creator_invited) into them.
export const SETUP_COMPLETE_KEY = 'setup_complete_companies';
export const MANAGER_SETUP_COMPLETE_KEY = 'manager_setup_complete_companies';
export const CREATOR_INVITED_KEY = 'creator_invited_companies';
// What a manager did themselves, so their own Onboarding list never reads a teammate's work as theirs.
export const MADE_GUIDED_KEY = 'made_guided_companies';
export const MADE_OUTLINE_KEY = 'made_outline_companies';
export const TEMPLATE_SAVED_KEY = 'template_saved_companies';
export const REFERENCES_SAVED_KEY = 'references_saved_companies';

function jsonRecord(value: Json | null | undefined): Record<string, Json> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, Json>)
    : {};
}

export function hasCompanyFlag(
  answers: Json | null,
  key: string,
  companyId: string | null | undefined,
): boolean {
  if (!companyId) return false;
  return jsonRecord(jsonRecord(answers)[key])[companyId] === true;
}

/** The answers with one company added to a per-company flag map. */
export function withCompanyFlag(
  answers: Json | null,
  key: string,
  companyId: string,
): Record<string, Json> {
  const record = jsonRecord(answers);
  return { ...record, [key]: { ...jsonRecord(record[key]), [companyId]: true } };
}

/** Creator setup (accounts, connect, warm-up) is finished in this company. */
export function isSetupCompleteFlag(
  answers: Json | null,
  companyId: string | null | undefined,
): boolean {
  return hasCompanyFlag(answers, SETUP_COMPLETE_KEY, companyId);
}

/**
 * The temporary admin Onboarding tab (replaces Creators) retires once the
 * manager finishes the checklist for this company.
 */
export function isManagerSetupCompleteFlag(
  answers: Json | null,
  companyId: string | null | undefined,
): boolean {
  return hasCompanyFlag(answers, MANAGER_SETUP_COMPLETE_KEY, companyId);
}

export function destinationForProfile(
  profile: Profile | null,
  hasSession: boolean,
  mode?: AppMode | null,
): AppDestination {
  if (!hasSession) return '/(auth)/login';
  // A session with no profile is someone new: no invite was waiting for that
  // email, so Noni asks their name and makes their creator account in the chat.
  if (!profile) return '/(auth)/get-started';
  if (profileIsPlatformAdmin(profile)) {
    const active = mode ?? defaultMode(profile);
    // No company, no manager side.
    if (active === 'admin' && profile.active_company_id) return '/(admin)/(tabs)/analytics';
    if (active === 'creator') return '/(creator)/(tabs)';
    return '/platform-admin';
  }
  // An approved creator no company has taken on yet (migration 154) lands on
  // Home, which is the welcome and their setup list until they are set up. A manager who also creates
  // and has no company left is a creator. Anyone else without a company is blocked: the manager side never opens.
  if (!profile.active_company_id) {
    return profileCanCreate(profile) && profile.onboarded ? '/(creator)/(tabs)' : '/(auth)/invite-required';
  }
  // A creator whose profile is not finished does the Get Started chat, which
  // finishes it (migration 233). Only a manager is ever sent to the manager tour.
  if (!profile.onboarded) return profileIsCampaignManager(profile) ? '/(onboarding)' : '/(auth)/get-started';
  const active = mode ?? defaultMode(profile);
  if (
    profileIsCampaignManager(profile) &&
    profileHasCreatorSide(profile) &&
    active === 'creator'
  ) {
    return '/(creator)/(tabs)';
  }
  if (profileIsCampaignManager(profile)) {
    // Company admins already finished setup on the web. Fresh invited
    // managers land on the temporary Onboarding tab until the checklist is done.
    if (profile.role === 'company_admin') return '/(admin)/(tabs)/analytics';
    return isManagerSetupCompleteFlag(
      profile.onboarding_answers,
      profile.active_company_id,
    )
      ? '/(admin)/(tabs)/analytics'
      : '/(admin)/(tabs)/setup';
  }
  return '/(creator)/(tabs)';
}
