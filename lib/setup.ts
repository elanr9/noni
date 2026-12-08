import { loadBankSetup } from './payouts-api';
import { reportSetupStep } from './setup-progress';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Image } from 'react-native';

import { create } from 'zustand';

import { parseAccountTemplate, type AccountTemplate } from './account-template';
import { CREATOR_ROSTER_OR } from './active-mode';
import { getSocialConnectStatus, type SocialConnectStatus } from './admin-api';
import { getCreatorAccount, type CreatorAccount } from './creator-accounts-api';
import {
  CREATOR_INVITED_KEY,
  hasCompanyFlag,
  isManagerSetupCompleteFlag,
  MADE_GUIDED_KEY,
  MADE_OUTLINE_KEY,
  MANAGER_SETUP_COMPLETE_KEY,
  SETUP_COMPLETE_KEY,
  REFERENCES_SAVED_KEY,
  TEMPLATE_SAVED_KEY,
  withCompanyFlag,
} from './profile';
import { REFERENCE_VIDEOS, isFormatLink } from './inspiration';
import { parseSocialAccount } from './social-accounts';
import { supabase } from './supabase';
import type { Json } from './types';
import { getOrCreateWallet, type CreatorWallet } from './wallet-api';

export { isSetupCompleteFlag } from './profile';

/**
 * Creator setup state, derived entirely from live data (creator_accounts,
 * social connect). No new tables. The creator layout gates every
 * non-exempt route on `complete`.
 */

export type SetupStepStatus = 'todo' | 'in_review' | 'done';

/**
 * What the creator owes the campaign itself (migration 184): the profile, the
 * legal details and the signed agreement. Someone who manages the company and
 * also posts for it owes none of it (`full` is false).
 */
export type CampaignSetup = {
  full: boolean;
  profileReady: boolean;
  legalReady: boolean;
  agreement: 'none' | 'to_sign' | 'signed';
  /** Brought in by the company, never applied (migration 209). They see the invite first; the path is the same as anyone's. */
  invited: boolean;
  applicationId: string | null;
  listingId: string | null;
};

export const NO_CAMPAIGN_SETUP: CampaignSetup = { full: false, profileReady: true, legalReady: true, agreement: 'none', invited: false, applicationId: null, listingId: null };

export type SetupState = {
  /** The campaign asks for the profile, legal details and agreement too. */
  full: boolean;
  /** Brought in by the company: the invite shows before the path. */
  invited: boolean;
  /** Age and a TikTok or Instagram on the profile. */
  profile: SetupStepStatus;
  /** Legal name, birthday and address, given once for every campaign. */
  legal: SetupStepStatus;
  /** This campaign's agreement; null when it has none to sign. */
  agreement: SetupStepStatus | null;
  /** The campaign the agreement belongs to, for the signing screen. */
  listingId: string | null;
  /** The call with the Noni team, booked once for every campaign. */
  call: SetupStepStatus;
  /** They made this campaign's new accounts (their word for it, from the guide). */
  made: SetupStepStatus;
  /** Warming up: todo until the guide is done, in_review through the 48 hours, done after (migration 214). */
  warmed: SetupStepStatus;
  /** When the 48 hour warm up ends; null before it starts. */
  warmupEndsAt: string | null;
  /** How many platforms the campaign posts on: one feed to upload, or two. */
  feeds: number;
  /** A creator_accounts row exists: something was sent, or an older draft was saved. */
  accounts: SetupStepStatus;
  /** Both socials linked through Upload-Post. */
  connect: SetupStepStatus;
  /** The screen recordings: pending = in review, approved = done. */
  warmup: SetupStepStatus;
  /** The bank account pay goes to: set up once the wallet says payouts are ready, waiting while the secure link is out. Never holds posting back. */
  bank: SetupStepStatus;
  /** Admin send-back note on the account row, if any. */
  accountReason: string | null;
  instagramConnected: boolean;
  tiktokConnected: boolean;
  complete: boolean;
};

export function deriveSetupState(
  account: CreatorAccount | null,
  social: SocialConnectStatus | null,
  campaign: CampaignSetup = NO_CAMPAIGN_SETUP,
  wallet: Pick<CreatorWallet, 'payout_ready' | 'mercury_invite_sent_at'> | null = null,
  said: SetupSaid = NOTHING_SAID,
  warmupEndsAt: string | null = null,
  now: number = Date.now(),
): SetupState {
  const socialAccounts = social?.social_accounts ?? {};
  const instagramConnected = parseSocialAccount(socialAccounts.instagram).connected;
  const tiktokConnected = parseSocialAccount(socialAccounts.tiktok).connected;
  const bothConnected = instagramConnected && tiktokConnected;

  const warmup: SetupStepStatus =
    account === null
      ? 'todo'
      : account.status === 'approved'
        ? 'done'
        : account.status === 'pending'
          ? 'in_review'
          : 'todo';

  // Accounts already sent for review are past the call and both guides.
  const sent = account?.status === 'pending' || account?.status === 'approved';

  // What the sign-up chat filled in is not a finished profile: the creator goes through it once themselves.
  const profile: SetupStepStatus = !campaign.full || (campaign.profileReady && (said.profile !== false || sent)) ? 'done' : 'todo';
  const legal: SetupStepStatus = !campaign.full || campaign.legalReady ? 'done' : 'todo';
  // A manager who signed (migration 208) sees it signed; one who has not owes none.
  const agreement: SetupStepStatus | null =
    campaign.agreement === 'signed' ? 'done' : !campaign.full || campaign.agreement === 'none' ? null : 'todo';
  const paperwork = profile === 'done' && legal === 'done' && agreement !== 'todo';

  return {
    full: campaign.full,
    invited: campaign.full && campaign.invited,
    profile,
    legal,
    agreement,
    listingId: campaign.listingId,
    call: !campaign.full || said.call || sent ? 'done' : 'todo',
    made: said.made || account !== null ? 'done' : 'todo',
    // Older creators who said they warmed up keep it; everyone else waits out the 48 hours.
    warmed: said.warmed || sent || (warmupEndsAt !== null && Date.parse(warmupEndsAt) <= now) ? 'done' : warmupEndsAt !== null ? 'in_review' : 'todo',
    warmupEndsAt,
    feeds: 2,
    accounts: account !== null ? 'done' : 'todo',
    connect: bothConnected ? 'done' : 'todo',
    warmup,
    bank: wallet?.payout_ready ? 'done' : wallet?.mercury_invite_sent_at ? 'in_review' : 'todo',
    accountReason: account?.reason ?? null,
    instagramConnected,
    tiktokConnected,
    complete: account?.status === 'approved' && bothConnected && paperwork,
  };
}

/** What the creator has told the app themselves: nothing on the server can check these. */
export type SetupSaid = { call: boolean; made: boolean; warmed: boolean; /** They went through their own profile. Left out, it is taken as done. */ profile?: boolean };
const NOTHING_SAID: SetupSaid = { call: false, made: false, warmed: false };

const CALL_BOOKED_KEY = 'creator_call_booked';
const ACCOUNTS_MADE_KEY = 'creator_accounts_made';
const ACCOUNTS_WARMED_KEY = 'creator_accounts_warmed';

export function setupSaid(answers: Json | null, companyId: string): SetupSaid {
  return {
    call: answersRecord(answers)[CALL_BOOKED_KEY] === true,
    profile: profileConfirmed(answers),
    made: hasCompanyFlag(answers, ACCOUNTS_MADE_KEY, companyId),
    warmed: hasCompanyFlag(answers, ACCOUNTS_WARMED_KEY, companyId),
  };
}

type CampaignSetupRow = { full?: boolean; invited?: boolean; profile_ready?: boolean; legal_ready?: boolean; agreement?: string; application_id?: string | null; listing_id?: string | null };

type SetupRpc = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};
const setupDb = supabase as unknown as SetupRpc;

/**
 * Where the profile, legal details and agreement stand for this campaign.
 * Null when the server could not say (offline, or it predates migration 184):
 * the caller keeps what it last knew.
 */
export async function loadCampaignSetup(companyId: string): Promise<CampaignSetup | null> {
  const { data, error } = await setupDb.rpc('my_campaign_setup', { p_company_id: companyId });
  if (error || !data) return null;
  const r = data as CampaignSetupRow;
  return {
    full: r.full === true,
    profileReady: r.profile_ready === true,
    legalReady: r.legal_ready === true,
    agreement: r.agreement === 'signed' ? 'signed' : r.agreement === 'to_sign' ? 'to_sign' : 'none',
    invited: r.invited === true,
    applicationId: r.application_id ?? null,
    listingId: r.listing_id ?? null,
  };
}

/** Writes this creator's agreement for the campaign (when none is waiting) and says where to sign it. */
export async function startCampaignAgreement(companyId: string): Promise<{ listingId: string; applicationId: string | null; signed: boolean }> {
  const { data, error } = await setupDb.rpc('start_campaign_agreement', { p_company_id: companyId });
  if (error) throw new Error(error.message || 'Could not open the agreement. Try again.');
  const r = (data ?? {}) as { listing_id?: string; application_id?: string; signed?: boolean };
  if (!r.listing_id) throw new Error('Could not open the agreement. Try again.');
  return { listingId: r.listing_id, applicationId: r.application_id ?? null, signed: r.signed === true };
}

// ---------------------------------------------------------------------------
// Shared snapshot so the layout gate and the checklist screen see one state.

// Setup is per company: the same creator has separate accounts, review and
// warm-up in each one, so the snapshot is keyed by both ids.
type SetupSnapshot = {
  creatorId: string | null;
  companyId: string | null;
  state: SetupState | null;
  loading: boolean;
};

const campaignCache = new Map<string, CampaignSetup>();

const submitCache = new Map<string, { account: CreatorAccount | null; social: SocialConnectStatus }>();

/** The accounts and their connection as the path last read them, so the upload step draws at once. */
export function lastSubmitData(companyId: string, creatorId: string): { account: CreatorAccount | null; social: SocialConnectStatus } | null {
  return submitCache.get(`${companyId}:${creatorId}`) ?? null;
}

let snapshot: SetupSnapshot = {
  creatorId: null,
  companyId: null,
  state: null,
  loading: false,
};
const listeners = new Set<() => void>();

function setSnapshot(next: SetupSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): SetupSnapshot {
  return snapshot;
}

/**
 * One campaign's setup, read fresh and kept out of the shared snapshot: Home
 * reads every campaign the creator is in at once.
 */
export async function loadSetupState(companyId: string, creatorId: string): Promise<SetupState> {
  const [account, social, campaign, wallet, bank, answers, warmupEndsAt, feeds] = await Promise.all([
    getCreatorAccount(companyId, creatorId).catch(() => null),
    getSocialConnectStatus().catch(() => null),
    loadCampaignSetup(companyId).catch(() => null),
    getOrCreateWallet(companyId, creatorId).catch(() => null),
    // The bank belongs to the person: one connected before this campaign counts here too.
    loadBankSetup(creatorId).catch(() => null),
    supabase.from('profiles').select('onboarding_answers').eq('id', creatorId).maybeSingle().then((r) => r.data?.onboarding_answers ?? null, () => null),
    loadWarmupEnd(companyId, creatorId),
    loadFeedCount(companyId),
  ]);
  // The upload step opens on what was just read here, with the profile photos already fetched.
  if (social) {
    submitCache.set(`${companyId}:${creatorId}`, { account, social });
    for (const key of ['tiktok', 'instagram'] as const) {
      const avatar = parseSocialAccount(social.social_accounts?.[key]).avatar;
      if (avatar) void Image.prefetch(avatar).catch(() => false);
    }
  }
  // A read that failed keeps what this campaign last said, so a step never flips back on a bad connection.
  const known = campaign ?? (campaignCache.get(`${companyId}:${creatorId}`) ?? NO_CAMPAIGN_SETUP);
  if (campaign) campaignCache.set(`${companyId}:${creatorId}`, campaign);
  const state = { ...deriveSetupState(account, social, known, wallet, setupSaid(answers, companyId), warmupEndsAt), feeds };
  return bank && bank !== 'todo' && state.bank !== 'done' ? { ...state, bank } : state;
}

/** The once-only part of setup: the profile and legal details. Everything after it belongs to a campaign. */
export function personReady(state: SetupState): boolean {
  return state.profile === 'done' && state.legal === 'done';
}

/**
 * Steps the creator just finished whose save is still in flight. They show done
 * at once and stay done through any refresh that lands before the save does.
 */
const finishing = new Map<string, Partial<SetupState>>();

/** Shows a step done now (the save runs behind); `settle` once it is saved or failed. */
export function finishStepLocally(companyId: string, creatorId: string, patch: Partial<SetupState>): { settle: () => void } {
  const key = `${companyId}:${creatorId}`;
  finishing.set(key, { ...finishing.get(key), ...patch });
  if (snapshot.creatorId === creatorId && snapshot.companyId === companyId && snapshot.state) {
    setSnapshot({ ...snapshot, state: { ...snapshot.state, ...patch } });
  }
  return { settle: () => finishing.delete(key) };
}

/**
 * The last state read for each campaign, so moving between campaigns draws the
 * one being opened at once (as it stood when last seen) and reads it again
 * behind. Kept for the session only.
 */
const seen = new Map<string, SetupState>();

export async function refreshSetupState(
  companyId: string,
  creatorId: string,
): Promise<SetupState> {
  const key = `${companyId}:${creatorId}`;
  const sameKey =
    snapshot.creatorId === creatorId && snapshot.companyId === companyId;
  setSnapshot({
    creatorId,
    companyId,
    // Another company's state must never show while this one loads: only this company's own last read.
    state: sameKey ? snapshot.state : (seen.get(key) ?? null),
    loading: true,
  });
  const loaded = await loadSetupState(companyId, creatorId);
  const pending = finishing.get(key);
  const state = pending ? { ...loaded, ...pending } : loaded;
  seen.set(key, state);
  // The creator switched company while this was loading: the newer request
  // owns the snapshot.
  if (snapshot.creatorId !== creatorId || snapshot.companyId !== companyId) {
    return state;
  }
  setSnapshot({ creatorId, companyId, state, loading: false });
  if (state.complete) {
    // Nothing left in this campaign: no setup reminder is owed for it.
    reportSetupStep(companyId, []);
    // Fast path for future launches: the gate trusts this flag and skips the
    // network calls. Setup never un-completes once approved.
    void markCompanyFlag(creatorId, SETUP_COMPLETE_KEY, companyId).catch(
      () => undefined,
    );
  }
  return state;
}

export function useSetupState(
  profile: { id: string; active_company_id: string } | null,
): { state: SetupState | null; loading: boolean; refresh: () => Promise<void> } {
  const snap = useSyncExternalStore(subscribe, getSnapshot);
  const creatorId = profile?.id ?? null;
  const companyId = profile?.active_company_id ?? null;

  const refresh = useCallback(async () => {
    if (creatorId === null || companyId === null) return;
    await refreshSetupState(companyId, creatorId);
  }, [creatorId, companyId]);

  const current = snap.creatorId === creatorId && snap.companyId === companyId;
  const stale = snap.state === null || !current;
  // (A campaign drawn from its last read is still loading, so it is read again by the switch that drew it.)
  useEffect(() => {
    // A load for another company does not hold this one back.
    if (creatorId !== null && stale && !(current && snap.loading)) void refresh();
  }, [creatorId, stale, current, snap.loading, refresh]);

  return {
    state: current ? snap.state : null,
    loading: current && snap.loading,
    refresh,
  };
}

// ---------------------------------------------------------------------------
// profiles.onboarding_answers helpers.

function answersRecord(answers: Json | null): Record<string, Json> {
  return answers && typeof answers === 'object' && !Array.isArray(answers)
    ? (answers as Record<string, Json>)
    : {};
}

async function mergeOnboardingAnswers(
  creatorId: string,
  patch: Record<string, Json>,
): Promise<void> {
  const { data, error } = await supabase
    .from('profiles')
    .select('onboarding_answers')
    .eq('id', creatorId)
    .single();
  if (error) throw error;
  const { error: writeError } = await supabase
    .from('profiles')
    .update({
      onboarding_answers: { ...answersRecord(data.onboarding_answers), ...patch },
    })
    .eq('id', creatorId);
  if (writeError) throw writeError;
}

/** The welcome and how it works pages have been read: they show once. */
export async function markCreatorIntroSeen(creatorId: string): Promise<void> {
  await mergeOnboardingAnswers(creatorId, { creator_intro_seen: true });
}
export function creatorIntroSeen(answers: Json | null): boolean {
  return answersRecord(answers).creator_intro_seen === true;
}

/** The closing moment of the new creator setup list, shown once. */
export async function markCreatorReadySeen(creatorId: string): Promise<void> {
  await mergeOnboardingAnswers(creatorId, { creator_ready_seen: true });
}
export function creatorReadySeen(answers: Json | null): boolean {
  return answersRecord(answers).creator_ready_seen === true;
}

/** The creator has been through their profile themselves: what the sign-up chat filled in does not count as done. */
export async function markProfileConfirmed(creatorId: string): Promise<void> {
  await mergeOnboardingAnswers(creatorId, { profile_confirmed: true });
}
export function profileConfirmed(answers: Json | null): boolean {
  return answersRecord(answers).profile_confirmed === true;
}

/** The call with the Noni team is booked: asked once, whatever campaigns come after. */
export function callBooked(answers: Json | null): boolean {
  return answersRecord(answers)[CALL_BOOKED_KEY] === true;
}

export async function markCallBooked(creatorId: string): Promise<void> {
  await mergeOnboardingAnswers(creatorId, { [CALL_BOOKED_KEY]: true });
}

/** They made the new accounts this campaign asks for. */
export async function markAccountsMade(creatorId: string, companyId: string): Promise<void> {
  await markCompanyFlag(creatorId, ACCOUNTS_MADE_KEY, companyId);
}

/** They warmed this campaign's accounts up. */
export async function markAccountsWarmed(creatorId: string, companyId: string): Promise<void> {
  await markCompanyFlag(creatorId, ACCOUNTS_WARMED_KEY, companyId);
}

export async function markWarmupTutorialSeen(creatorId: string): Promise<void> {
  await mergeOnboardingAnswers(creatorId, { warmup_tutorial_seen: true });
}

async function markCompanyFlag(
  profileId: string,
  key: string,
  companyId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('profiles')
    .select('onboarding_answers')
    .eq('id', profileId)
    .single();
  if (error) throw error;
  if (hasCompanyFlag(data.onboarding_answers, key, companyId)) return;
  const { error: writeError } = await supabase
    .from('profiles')
    .update({
      onboarding_answers: withCompanyFlag(data.onboarding_answers, key, companyId),
    })
    .eq('id', profileId);
  if (writeError) throw writeError;
}

// ---------------------------------------------------------------------------
// Campaign manager setup (the temporary admin Onboarding tab).


export type ManagerSetupState = {
  /** This manager made a Guided post. */
  guided: boolean;
  /** This manager made an Outline post of its own, not the twin a Guided post saves. */
  outline: boolean;
  /** This manager has sent a message. */
  message: boolean;
  /** The company's General chat, where the first message goes. */
  generalChatId: string | null;
  /** A creator joined the roster, or this manager already sent an invite. */
  creators: boolean;
  /** The account template has its bio, link, example account, a username idea and the profile name, so creators know what to set up. */
  template: boolean;
  /** The company steps this manager sees: one a teammate already finished is not on their list. */
  showTemplate: boolean;
  showCreators: boolean;
  /** The campaign has its five reference videos (migration 243), so creators always have a format to copy. */
  references: boolean;
  /** A company step like the template: the manager who adds them sees it, a teammate who comes after does not. */
  showReferences: boolean;
};

/** Which steps this person has: one they have no access to is the company admin's. */
export type ManagerSetupNeeds = { creators: boolean; template: boolean };

export function managerSetupDone(state: ManagerSetupState, needs: ManagerSetupNeeds, hasPhoto: boolean): boolean {
  return hasPhoto && state.guided && state.outline && state.message && (!needs.template || state.template) && (!needs.creators || state.creators) && (!state.showReferences || state.references);
}

/** The template has everything a creator needs to set an account up. */
export function accountTemplateDone(template: AccountTemplate | null): boolean {
  return (
    !!template &&
    (template.instagramBio.trim() || template.tiktokBio.trim()).length > 0 &&
    template.instagramLink.trim().length > 0 &&
    template.exampleScreenshotPath !== null &&
    template.usernameIdeas.some((u) => u.trim()) &&
    template.displayName.trim().length > 0
  );
}

/**
 * The steps that teach the app (photo, guided post, outline, message) are each
 * manager's own: a teammate's posts never check them off. The company steps
 * (account template, first creator) are done once for the company, so a
 * manager who joins after they are done does not get them.
 *
 * Invited creators are invisible to managers until they sign in
 * (company_invites is admin-only under RLS), so sending an invite is tracked
 * with a profile flag.
 */
export async function fetchManagerSetupState(
  companyId: string,
  answers: Json | null,
  meId: string,
): Promise<ManagerSetupState> {
  const [guided, outline, sent, general, creators, company, me, listings] = await Promise.all([
    supabase.from('library_briefs').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('kind', 'Guided').eq('created_by', meId),
    // A Guided brief saves an Outline twin under its id plus "-o": that one is not an Outline post someone made.
    supabase.from('library_briefs').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('kind', 'Outline').eq('created_by', meId).not('id', 'like', '%-o'),
    supabase.from('manager_messages').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('author_id', meId),
    supabase.from('manager_chats').select('id').eq('company_id', companyId).eq('is_general', true).limit(1).maybeSingle(),
    supabase
      .from('company_roster')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      // A manager who can also create is not the creator this step asks for.
      .neq('id', meId)
      .or(CREATOR_ROSTER_OR),
    supabase.from('companies').select('settings').eq('id', companyId).maybeSingle(),
    // Read fresh: a flag set on another screen may not be on the signed-in profile yet.
    supabase.from('profiles').select('onboarding_answers').eq('id', meId).maybeSingle(),
    supabase.from('marketplace_listings').select('post_formats').eq('company_id', companyId),
  ]);
  // Links only: a pinned post of the campaign's own is not a reference video.
  const referenceCount = Math.max(0, ...((listings.data ?? []) as { post_formats: string[] | null }[]).map((l) => (l.post_formats ?? []).filter(isFormatLink).length));
  const referencesDone = referenceCount >= REFERENCE_VIDEOS;
  const flags = me.data?.onboarding_answers ?? answers;
  const settings = company.data?.settings ?? null;
  const template = parseAccountTemplate(settings);
  const templateDone = accountTemplateDone(template);
  const invited = hasCompanyFlag(flags, CREATOR_INVITED_KEY, companyId);
  const hasCreators = (creators.count ?? 0) > 0;
  // A post stays theirs for this list once made: a teammate's edit takes over the row's author.
  const madeGuided = (guided.count ?? 0) > 0;
  const madeOutline = (outline.count ?? 0) > 0;
  const guidedFlag = hasCompanyFlag(flags, MADE_GUIDED_KEY, companyId);
  const outlineFlag = hasCompanyFlag(flags, MADE_OUTLINE_KEY, companyId);
  void (async () => {
    // One at a time: each mark rewrites the whole answers record.
    if (madeGuided && !guidedFlag) await markCompanyFlag(meId, MADE_GUIDED_KEY, companyId).catch(() => undefined);
    if (madeOutline && !outlineFlag) await markCompanyFlag(meId, MADE_OUTLINE_KEY, companyId).catch(() => undefined);
  })();
  return {
    guided: madeGuided || guidedFlag,
    outline: madeOutline || outlineFlag,
    message: (sent.count ?? 0) > 0,
    generalChatId: general.data?.id ?? null,
    template: templateDone,
    creators: hasCreators || invited,
    showTemplate: !templateDone || hasCompanyFlag(flags, TEMPLATE_SAVED_KEY, companyId),
    showCreators: !hasCreators || invited,
    references: referencesDone,
    showReferences: !referencesDone || hasCompanyFlag(flags, REFERENCES_SAVED_KEY, companyId),
  };
}

/** This manager added the company's reference videos: the step stays on their list, ticked. */
export async function markReferencesSaved(profileId: string, companyId: string): Promise<void> {
  await markCompanyFlag(profileId, REFERENCES_SAVED_KEY, companyId);
}

/** This manager saved the account template, so the step stays on their own list, checked. */
export async function markTemplateSaved(profileId: string, companyId: string): Promise<void> {
  await markCompanyFlag(profileId, TEMPLATE_SAVED_KEY, companyId);
}

/**
 * Posts are waiting for review, as the tab layout last counted. The first tab
 * is the setup list until setup is done, but never while a creator waits.
 */
export const useSetupGate = create<{ waiting: boolean }>(() => ({ waiting: false }));

/** The first tab shows the setup list in place of Review. */
export function useShowManagerSetup(profile: { onboarding_answers: Json | null; active_company_id: string } | null): boolean {
  const waiting = useSetupGate((s) => s.waiting);
  return !!profile && !!profile.active_company_id && !waiting && !isManagerSetupCompleteFlag(profile.onboarding_answers, profile.active_company_id);
}

export async function markCreatorInvited(
  profileId: string,
  companyId: string,
): Promise<void> {
  await markCompanyFlag(profileId, CREATOR_INVITED_KEY, companyId);
}

export async function markManagerSetupComplete(
  profileId: string,
  companyId: string,
): Promise<void> {
  await markCompanyFlag(profileId, MANAGER_SETUP_COMPLETE_KEY, companyId);
}

type WarmupDb = {
  from(t: 'creator_warmups'): {
    select(cols: 'ends_at'): {
      eq(c: 'company_id', v: string): { eq(c: 'creator_id', v: string): { maybeSingle(): PromiseLike<{ data: { ends_at: string } | null; error: unknown }> } };
    };
  };
};

/** When this creator's 48 hour warm up for the company ends; null before it starts (or on a failed read). */
async function loadWarmupEnd(companyId: string, creatorId: string): Promise<string | null> {
  try {
    const { data } = await (supabase as unknown as WarmupDb).from('creator_warmups').select('ends_at').eq('company_id', companyId).eq('creator_id', creatorId).maybeSingle();
    return data?.ends_at ?? null;
  } catch {
    return null;
  }
}

type ListingDb = {
  from(t: 'marketplace_listings'): {
    select(c: string): { eq(k: string, v: string): PromiseLike<{ data: { status: string | null; platforms: string[] | null }[] | null }> };
  };
};

/** How many platforms the company's campaign posts on (two when it does not say, or on a failed read). */
export async function loadFeedCount(companyId: string): Promise<number> {
  try {
    const { data } = await (supabase as unknown as ListingDb).from('marketplace_listings').select('status, platforms').eq('company_id', companyId);
    const rows = data ?? [];
    const listing = rows.find((r) => r.status === 'open') ?? rows[0];
    return listing?.platforms?.length === 1 ? 1 : 2;
  } catch {
    return 2;
  }
}

/** Starts the 48 hour warm up (a second call keeps the clock already running); returns when it ends. */
export async function startWarmup(companyId: string): Promise<string> {
  const { data, error } = await setupDb.rpc('start_warmup', { p_company_id: companyId });
  if (error || typeof data !== 'string') throw new Error(error?.message ?? 'Could not start the warm up');
  return data;
}

/** "Ready in 31h", or "Ready in 40m" in the last hour. */
export function warmupLeftLabel(endsAt: string, now = Date.now()): string {
  const mins = Math.max(1, Math.ceil((Date.parse(endsAt) - now) / 60000));
  return mins >= 60 ? `Ready in ${Math.ceil(mins / 60)}h` : `Ready in ${mins}m`;
}

type WarmupListDb = {
  from(t: 'creator_warmups'): {
    select(cols: 'creator_id, ends_at'): {
      eq(c: 'company_id', v: string): { gt(c: 'ends_at', v: string): PromiseLike<{ data: { creator_id: string; ends_at: string }[] | null; error: unknown }> };
    };
  };
};

/** A company's creators inside their 48 hour warm up, by id, with when it ends (managers read this, migration 215). */
export async function loadWarmingCreators(companyId: string): Promise<Map<string, string>> {
  try {
    const { data } = await (supabase as unknown as WarmupListDb).from('creator_warmups').select('creator_id, ends_at').eq('company_id', companyId).gt('ends_at', new Date().toISOString());
    return new Map((data ?? []).map((r) => [r.creator_id, r.ends_at] as const));
  } catch {
    return new Map();
  }
}

/** "Warming up, 31h left" for a manager's list. */
export function warmingLabel(endsAt: string, now = Date.now()): string {
  return `Warming up · ${warmupLeftLabel(endsAt, now).replace('Ready in ', '')} left`;
}
