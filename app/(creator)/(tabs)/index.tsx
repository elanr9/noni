// Creator Home (v2): figures and this week's posts. Until the profile and legal details are in the tab
// shows the setup list; while a first application is out, where it stands; and for a campaign joined
// but not ready to post in, that campaign's path (see CampaignHome).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { SupabaseClient } from '@supabase/supabase-js';

import { AgreementLock, AgreementUpdateCard } from '../../../components/creator/v2/agreement/AgreementUpdateScreen';
import { HomeScreen } from '../../../components/creator/v2/HomeScreen';
import { useAgreementUpdates } from '../../../lib/agreement-updates';
import { useAuth } from '../../../lib/auth';
import { useLibStore } from '../../../lib/brief-library-api';
import { useCompany } from '../../../lib/company-context';
import { earnedThisWeek } from '../../../lib/creator-earnings';
import { loadMyCampaigns } from '../../../lib/marketplace-api';
import { DEFAULT_PER_DAY } from '../../../lib/post-progress';
import { supabase } from '../../../lib/supabase';
import { dayKey, parseDayKey } from '../../../lib/v2-format';
import { discardCreatorPost } from '../../../lib/creator-posts-api';
import { planResume, postTapHref } from '../../../lib/creator-resume';
import { draftReady, warmDraft } from '../../../lib/draft-warm';
import { forgetPostDrafts } from '../../../components/creator/v2/record/model';
import { creatorIntroSeen, isSetupCompleteFlag, markCreatorIntroSeen, personReady, profileConfirmed, useSetupState } from '../../../lib/setup';
import { FIRST_POST_TOUR, tourSeen, useTour } from '../../../lib/tour';
import { useV2Data } from '../../../lib/v2-posts';
import { CampaignSetupHome, FirstCampaignHome } from '../../../components/creator/v2/campaign/CampaignHome';
import { ReadyScreen } from '../../../components/creator/v2/campaign/ReadyScreen';
import { CreatorIntro } from '../../../components/creator/v2/setup/CreatorIntro';
import { CreatorSetupChecklist, StarterChecklist } from '../../../components/creator/v2/setup/CreatorSetup';
import { PushAsk } from '../../../components/shared/PushAsk';
import { useMyAvatar } from '../../../lib/my-avatar';
import { starterUnlocked, useStarter } from '../../../lib/starter';

/**
 * Dev builds only: every day is a posting day at three posts, with one sample post already sent today (saved nowhere; it is live on four platforms), and Monday and the days after can be
 * tapped to see what they ask for. The frames wear a few of TikTok's most viewed videos (lib/dev-viral.ts)
 * in place of the campaign's own top performers. Set to false to see the campaign's real week.
 */
const FAKE_DUE = __DEV__;

/**
 * Starts the first post walkthrough the first time the real Home is up for this person, on this phone. It waits
 * for anything already covering Home, and a beat for Home's own frames to land, so the spotlight has its target.
 */
function FirstPostTour({ meId, hold }: { meId: string; hold: boolean }) {
  useEffect(() => {
    if (hold) return;
    let live = true;
    const timer = setTimeout(() => {
      void tourSeen(FIRST_POST_TOUR.id, meId).then((seen) => {
        if (live && !seen && useTour.getState().tour === null) useTour.getState().start(FIRST_POST_TOUR);
      });
    }, 900);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [meId, hold]);
  return null;
}

export default function CreatorHome() {
  const { profile, refreshProfile } = useAuth();
  const router = useRouter();
  const { creatorCompanies, creatorFilter, enterCompany, noCampaign } = useCompany();
  const setupFlagged =
    profile !== null &&
    isSetupCompleteFlag(profile.onboarding_answers, profile.active_company_id);
  const setup = useSetupState(!setupFlagged && !noCampaign ? profile : null);
  // The setup list stands in for Home only until the profile and legal details are in. What a campaign
  // asks for after that is a To do on Home, so posts in other campaigns stay in reach.
  // Before the server has answered, someone who has been through their profile is shown Home.
  const setupPending =
    !setupFlagged &&
    (setup.state === null ? profile !== null && !profileConfirmed(profile.onboarding_answers) : !personReady(setup.state));
  const companyId = profile?.active_company_id;
  const photo = useMyAvatar();
  // The last step landed while the list was on screen: the closing moment plays before Home takes over.
  const [finale, setFinale] = useState(false);
  const sawPending = useRef<string | null>(null);
  const complete = setup.state?.complete === true;
  useEffect(() => {
    if (!companyId || setupFlagged) return;
    if (setup.state && !setup.state.complete) sawPending.current = companyId;
    // Finished with Home open, or found finished on the first open since (the accounts were approved while
    // the app was shut): the account has not been marked set up yet, so this is the first time it is seen.
    else if (complete && sawPending.current !== `seen:${companyId}`) {
      sawPending.current = `seen:${companyId}`;
      setFinale(true);
    }
  }, [companyId, setupFlagged, setup.state, complete]);
  const closeFinale = () => {
    setFinale(false);
    void refreshProfile();
  };
  const load = useV2Data((s) => s.load);
  const meId = profile?.id;
  // A new creator who has applied somewhere: Home is where that application stands, not the setup list.
  const applying = useStarter((s) => s.meId === meId && starterUnlocked(s.starter) && s.starter?.campaign !== 'none');
  // The welcome pages: open until read, for a creator who has not finished setup. Closing them is remembered on the account.
  const [introClosed, setIntroClosed] = useState(false);
  // In a development build an account whose flag was cleared sees it again whatever its setup, so the pages can be looked over on a phone.
  const introOpen = !introClosed && profile !== null && !creatorIntroSeen(profile.onboarding_answers) && (__DEV__ || noCampaign || (!setupFlagged && !setup.state?.complete));
  // The walkthrough waits until the notifications sheet has closed, or is known not to be coming.
  const [pushBusy, setPushBusy] = useState(true);
  const closeIntro = () => {
    setIntroClosed(true);
    if (meId) void markCreatorIntroSeen(meId).then(refreshProfile).catch(() => undefined);
  };
  // Every draft is read as soon as Home shows it, and again each time Home comes back, so opening one is instant.
  const allPosts = useV2Data((st) => st.posts);
  const draftKeys = useMemo(
    () => allPosts.filter((p) => p.creatorId === meId && p.state === 'Recording' && p.assignmentId).slice(0, 12).map((p) => `${p.companyId ?? companyId ?? ''}:${p.assignmentId}`).join(','),
    [allPosts, meId, companyId],
  );
  const warmDrafts = useCallback(
    (again: boolean) => {
      for (const key of draftKeys ? draftKeys.split(',') : []) {
        const [at, id] = key.split(':');
        if (at && id) warmDraft(at, id, again);
      }
    },
    [draftKeys],
  );
  useEffect(() => warmDrafts(false), [warmDrafts]);
  useFocusEffect(useCallback(() => warmDrafts(true), [warmDrafts]));
  const [earned, setEarned] = useState<Record<string, number> | null>(null);
  // Posts a day and the start date of each campaign the creator is in, for the week on Home.
  const [pace, setPace] = useState<Record<string, { perDay: number; perDayMax: number; postDays: number[] | null; postCents: number | null; start: Date | null }>>({});
  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      let cancelled = false;
      void Promise.all([
        loadMyCampaigns(),
        // What a post pays is what was signed; the campaign's own numbers stand in until an agreement is on file.
        // A new agreement signed ahead of its start date (migration 226) does not pay yet: the one it replaces still does.
        (supabase as unknown as SupabaseClient).from('signed_agreements').select('company_id, pay_terms, signed_at, pay_from, ended_reason').eq('creator_id', meId).or('ended_at.is.null,ended_reason.eq.replaced').order('signed_at', { ascending: true }),
        supabase.from('marketplace_listings').select('company_id, posts_per_day_min, posts_per_day_max, post_days, video_post_cents, status, updated_at').order('updated_at', { ascending: true }),
      ])
        .then(([rows, signed, listings]) => {
          if (cancelled) return;
          const cents = new Map<string, number>();
          const least = new Map<string, number>();
          const most = new Map<string, number>();
          const days = new Map<string, number[]>();
          type Row = { company_id: string; posts_per_day_min: number | null; posts_per_day_max: number | null; post_days?: number[] | null; video_post_cents: number | null; status: string };
          // Later rows win: the open campaign, then the newest agreement (what was signed is what is owed).
          for (const l of ((listings.data ?? []) as unknown as Row[]).slice().sort((a, b) => Number(a.status === 'open') - Number(b.status === 'open'))) {
            if (l.posts_per_day_min) least.set(l.company_id, l.posts_per_day_min);
            if (l.posts_per_day_max) most.set(l.company_id, l.posts_per_day_max);
            if (l.post_days?.length) days.set(l.company_id, l.post_days);
            if (l.video_post_cents) cents.set(l.company_id, l.video_post_cents);
          }
          const todayKey = dayKey(new Date());
          for (const s of (signed.data ?? []) as { company_id: string; pay_terms: unknown; pay_from?: string | null }[]) {
            const from = s.pay_from;
            if (from && from > todayKey) continue;
            const terms = s.pay_terms as { video_post_cents?: unknown; posts_per_day_min?: unknown; posts_per_day_max?: unknown; post_days?: unknown } | null;
            if (!terms) continue;
            if (typeof terms.video_post_cents === 'number') cents.set(s.company_id, terms.video_post_cents);
            if (typeof terms.posts_per_day_min === 'number') least.set(s.company_id, terms.posts_per_day_min);
            if (typeof terms.posts_per_day_max === 'number') most.set(s.company_id, terms.posts_per_day_max);
            // The days signed for, less any day the campaign has since stopped posting on: a campaign that moves to
            // weekdays gives everyone their weekends without a new agreement, and never asks for a day nobody signed.
            if (Array.isArray(terms.post_days) && terms.post_days.length) {
              const now = days.get(s.company_id);
              const kept = now ? (terms.post_days as number[]).filter((d) => now.includes(d)) : (terms.post_days as number[]);
              days.set(s.company_id, kept.length ? kept : (now ?? (terms.post_days as number[])));
            }
          }
          const next: typeof pace = {};
          for (const c of rows) {
            if (c.kind !== 'active') continue;
            const perDay = Math.max(1, least.get(c.company_id) ?? DEFAULT_PER_DAY);
            next[c.company_id] = { perDay, perDayMax: Math.max(perDay, most.get(c.company_id) ?? perDay), postDays: days.get(c.company_id) ?? null, postCents: cents.get(c.company_id) ?? null, start: c.start_date ? parseDayKey(c.start_date.slice(0, 10)) : null };
          }
          setPace(next);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, [meId]),
  );
  // A company changed its terms: its new agreement waits above the posts, and locks Home once the time to sign is up.
  const loadUpdates = useAgreementUpdates((st) => st.load);
  const update = useAgreementUpdates((st) => (st.meId === meId ? st.rows.find((r) => r.company_id === companyId) : undefined));
  useFocusEffect(
    useCallback(() => {
      if (meId) void loadUpdates(meId);
    }, [meId, loadUpdates]),
  );
  // The format each campaign asks for each post of the day (migration 235). Read on its own: before that migration the
  // read fails, and Home is the same as it was.
  const [formatsBy, setFormatsBy] = useState<Record<string, string[]>>({});
  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      let cancelled = false;
      void (supabase as unknown as SupabaseClient)
        .from('marketplace_listings')
        .select('company_id, post_formats, status, updated_at')
        .order('updated_at', { ascending: true })
        .then(({ data }) => {
          if (cancelled || !data) return;
          const next: Record<string, string[]> = {};
          // Later rows win: the open campaign last.
          for (const l of (data as { company_id: string; post_formats: string[] | null; status: string }[]).slice().sort((a, b) => Number(a.status === 'open') - Number(b.status === 'open'))) next[l.company_id] = l.post_formats ?? [];
          setFormatsBy(next);
        });
      return () => {
        cancelled = true;
      };
    }, [meId]),
  );
  const myFormats = formatsBy[creatorFilter] ?? (companyId ? formatsBy[companyId] : undefined);
  const myPace = pace[creatorFilter] ?? (companyId ? pace[companyId] : undefined);

  useEffect(() => {
    if (companyId) void load(companyId);
  }, [companyId, load]);
  // The campaign's briefs, for what to make next.
  const loadBriefs = useLibStore((s) => s.load);
  useEffect(() => {
    if (companyId && !noCampaign) void loadBriefs(companyId);
  }, [companyId, noCampaign, loadBriefs]);

  // The figure above the week: this week's wallet credits, every company or the one picked.
  const ids = creatorCompanies.map((c) => c.companyId).join(',');
  useFocusEffect(
    useCallback(() => {
      if (!ids || !meId) return;
      let cancelled = false;
      void Promise.all(ids.split(',').map(async (id) => [id, await earnedThisWeek(id, meId).catch(() => 0)] as const)).then((rows) => {
        if (!cancelled) setEarned(Object.fromEntries(rows));
      });
      return () => {
        cancelled = true;
      };
    }, [ids, meId]),
  );
  const earnedCents = earned ? Object.entries(earned).reduce((n, [id, cents]) => (creatorFilter === 'all' || creatorFilter === id ? n + cents : n), 0) : null;

  if (!profile) return null;
  // Someone new with setup still ahead reads the welcome and how it works first, once.
  const intro = (
    <Modal visible={introOpen} animationType="fade" statusBarTranslucent onRequestClose={closeIntro}>
      {introOpen ? <CreatorIntro onDone={closeIntro} /> : null}
    </Modal>
  );
  // The account is made and Home is up: ask for push notifications, behind the welcome pages.
  const pushAsk = <PushAsk userId={profile.id} hold={introOpen || finale} onBusy={setPushBusy} />;
  if (noCampaign || !companyId) {
    return (
      <>
        {applying ? <FirstCampaignHome /> : <StarterChecklist />}
        {intro}
        {pushAsk}
      </>
    );
  }
  if (setupPending) {
    return (
      <>
        <CreatorSetupChecklist />
        {intro}
        {pushAsk}
      </>
    );
  }

  // Joined and not ready to post yet: Home is this campaign's path and nothing else.
  if (!setupFlagged && setup.state !== null && !setup.state.complete && !finale) {
    return (
      <>
        <CampaignSetupHome />
        {intro}
        {pushAsk}
      </>
    );
  }

  if (update?.status === 'overdue') {
    return <AgreementLock update={update} onSign={() => router.push(`/(creator)/agreement/${update.id}` as never)} />;
  }

  return (
    <>
      {intro}
      {pushAsk}
      <FirstPostTour meId={profile.id} hold={introOpen || finale || pushBusy} />
      {/* A campaign's last step landed while Home was open. */}
      <Modal visible={finale} animationType="fade" statusBarTranslucent onRequestClose={closeFinale}>
        <View style={{ flex: 1 }}>{finale ? <ReadyScreen onStart={closeFinale} /> : null}</View>
      </Modal>
      <HomeScreen
        meId={profile.id}
        todos={update ? <AgreementUpdateCard update={update} onPress={() => router.push(`/(creator)/agreement/${update.id}` as never)} /> : undefined}
        photo={photo}
        onProfile={() => router.push('/(creator)/profile')}
        firstName={profile.full_name?.trim().split(/\s+/)[0] || 'there'}
        earnedCents={earnedCents}
        onEarnings={() => router.navigate('/(creator)/(tabs)/earnings')}
        perDay={FAKE_DUE ? 3 : myPace?.perDay}
        perDayMax={FAKE_DUE ? 3 : myPace?.perDayMax}
        formats={myFormats}
        peekAhead={FAKE_DUE}
        postDays={FAKE_DUE ? null : myPace?.postDays}
        startDate={FAKE_DUE ? null : myPace?.start}
        onCreate={() => router.push('/(creator)/create')}
        onWatch={async (p) => {
          if (!p.assignmentId) return;
          if (p.companyId) await enterCompany(p.companyId);
          router.push({ pathname: '/(creator)/shared-post/[id]', params: { id: p.assignmentId, inspo: '1' } });
        }}
        onBrief={(b) => router.push({ pathname: '/(creator)/open-brief/[id]', params: { id: b.id, fresh: '1' } })}
        onAllBriefs={() => router.push('/(creator)/briefs')}
        onPost={async (p) => {
          const href = postTapHref(p);
          if (!href) return;
          if (p.companyId) await enterCompany(p.companyId);
          // A draft Home has already read opens straight on its editor, camera or slides: no "Opening" stop on the way.
          const at = p.companyId ?? companyId;
          const lib = useLibStore.getState();
          if (p.state === 'Recording' && p.assignmentId && at && draftReady(at, p.assignmentId) && lib.loaded && lib.companyId === at) {
            const plan = await planResume({ companyId: at, assignmentId: p.assignmentId, libraryBrief: (bid) => useLibStore.getState().briefs.find((b) => b.id === bid) }).catch(() => null);
            if (plan) {
              router.push(plan.href);
              return;
            }
          }
          router.push(href);
        }}
        onDiscard={async (p) => {
          if (!p.assignmentId) return;
          await discardCreatorPost(p.assignmentId);
          await forgetPostDrafts(p.assignmentId, p.libraryBriefId);
          if (companyId) await load(companyId, true);
        }}
      />
    </>
  );
}
