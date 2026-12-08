// Home while a campaign is not ready to post in, with its data. Before any
// campaign: the applications still with a company, or the one that said yes
// (the celebration, once, then the path with signing first). After signing:
// the same path for the campaign the app is on, until its last step is approved.
import { useCallback, useEffect, useState } from 'react';
import { AppState, Modal, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import { reportSetupStep } from '../../../../lib/setup-progress';
import { clearAccountSubmission, useAccountSubmission } from '../../../../lib/account-submission';
import { useAuth } from '../../../../lib/auth';
import { CalendlyPreload } from './CallView';
import type { CreatorCampaign } from '../../../../lib/marketplace';
import { loadMyCampaigns } from '../../../../lib/marketplace-api';
import { markAgreementShown } from '../../../../lib/pending-agreement';
import { callBooked, loadFeedCount, profileConfirmed, startCampaignAgreement, useSetupState } from '../../../../lib/setup';
import { useStarter } from '../../../../lib/starter';
import { Celebration } from '../../../admin/v2/newbrief/Celebration';
import { color, radius, shadow } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Button, Screen } from '../../../v2';
import { toast } from '../../../v2/Toast';
import { CreatorBar } from '../HomeHeader';
import { campaignSteps, offeredSteps, type SetupStepKey } from '../setup/SetupChecklist';
import { Accepted } from './Accepted';
import { CampaignPath, type PathCompany } from './CampaignPath';
import { WaitingHome } from './WaitingHome';

const POLL_MS = 20_000;
const seenKey = (applicationId: string) => `noni.accepted.${applicationId}`;

/** The yes was celebrated on this phone, for this company. */
const acceptedKey = (companyId: string, creatorId: string) => `noni.accepted.${companyId}.${creatorId}`;

/** The invite was accepted on this phone, for this company. */
const inviteKey = (companyId: string, creatorId: string) => `noni.invite.${companyId}.${creatorId}`;

const warmedKey = (companyId: string, creatorId: string) => `noni.warmed.${companyId}.${creatorId}`;

const asCompany = (c: CreatorCampaign): PathCompany => ({ id: c.company_id, name: c.company_name, logoPath: c.logo_path });

/** A creator no campaign has taken on yet, with an application out or a yes to sign. */
export function FirstCampaignHome() {
  const router = useRouter();
  const { profile } = useAuth();
  const meId = profile?.id ?? null;
  const confirmed = profileConfirmed(profile?.onboarding_answers ?? null);
  const booked = callBooked(profile?.onboarding_answers ?? null);
  const loadStarter = useStarter((s) => s.load);
  const [campaigns, setCampaigns] = useState<CreatorCampaign[] | null>(null);
  const [celebrate, setCelebrate] = useState(false);

  const load = useCallback(async () => {
    if (!meId) return;
    // The starter decides which Home this is; the campaigns say what to draw on it.
    void loadStarter(meId, confirmed, booked);
    await loadMyCampaigns()
      .then(setCampaigns)
      .catch(() => undefined);
  }, [meId, confirmed, booked, loadStarter]);

  // A yes can land at any moment: read again on coming back and while the screen is up.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(), POLL_MS);
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void load();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [load]),
  );

  const offered = campaigns?.find((c) => c.kind === 'offered' || c.kind === 'invited') ?? null;
  const applied = (campaigns ?? []).filter((c) => c.kind === 'applied');
  const offerId = offered?.application_id ?? offered?.listing_id ?? null;
  const offeredCompanyId = offered?.company_id ?? null;
  const [feeds, setFeeds] = useState(2);
  useEffect(() => {
    if (!offeredCompanyId) return;
    let live = true;
    void loadFeedCount(offeredCompanyId).then((n) => {
      if (live) setFeeds(n);
    });
    return () => {
      live = false;
    };
  }, [offeredCompanyId]);

  // The celebration plays the first time the yes is seen, on this phone.
  useEffect(() => {
    if (!offerId) return;
    let live = true;
    void AsyncStorage.getItem(seenKey(offerId))
      .then((seen) => {
        if (live && seen === null) setCelebrate(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [offerId]);

  const closeCelebrate = () => {
    setCelebrate(false);
    if (offerId) void AsyncStorage.setItem(seenKey(offerId), '1').catch(() => undefined);
    // Seen here, so the campaign's own Home does not play it again after signing.
    if (offeredCompanyId && meId) void AsyncStorage.setItem(acceptedKey(offeredCompanyId, meId), '1').catch(() => undefined);
  };

  const sign = () => {
    if (!offered?.listing_id) return;
    if (offered.application_id) markAgreementShown(offered.application_id);
    router.push({ pathname: '/(creator)/market/[id]', params: { id: offered.listing_id } });
  };

  return (
    <Screen>
      <CreatorBar chips={false} />
      {offered ? (
        <CampaignPath company={asCompany(offered)} steps={offeredSteps(feeds)} onStep={sign} />
      ) : campaigns === null ? null : (
        <WaitingHome applied={applied.map(asCompany)} onBrowse={() => router.navigate('/(creator)/(tabs)/market')} />
      )}
      <Modal visible={celebrate && offered !== null} animationType="fade" statusBarTranslucent onRequestClose={closeCelebrate}>
        <View style={{ flex: 1 }}>{celebrate && offered ? <Accepted company={asCompany(offered)} onStart={closeCelebrate} /> : null}</View>
      </Modal>
    </Screen>
  );
}

/** The campaign the app is on, joined and not yet ready to post in. */
export function CampaignSetupHome() {
  const router = useRouter();
  const { profile, activeCompany } = useAuth();
  const { state, refresh } = useSetupState(profile);
  const sentAnywhere = useAccountSubmission();
  const [busy, setBusy] = useState(false);
  const companyId = profile?.active_company_id ?? null;
  // Only the campaign the accounts were sent for shows them sending, or not sent.
  const submission = sentAnywhere.companyId === companyId ? sentAnywhere : { status: 'idle' as const, error: null };
  const meId = profile?.id ?? null;
  const [warmedUp, setWarmedUp] = useState(false);
  const steps = state ? campaignSteps(state, submission.status === 'sending') : null;
  // The server hears which step is in hand, so one left for days gets a reminder.
  const inHand = steps?.find((x) => !x.done);
  const inHandKey = steps === null ? null : `${inHand?.key ?? 'done'}:${inHand?.waiting === true}`;
  useEffect(() => {
    if (companyId && steps !== null) reportSetupStep(companyId, steps);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says everything the report reads
  }, [companyId, inHandKey]);

  // The notice opens the feeds page: the recordings are picked there (as small copies), Send shows Sending,
  // and the blue page comes up once they have really landed. The same files are never just sent again.
  const retrySend = () => {
    clearAccountSubmission();
    router.push('/(creator)/setup/submit' as Href);
  };

  // Back from a step, the app opened again, or a review that came in: the path is read again.
  useFocusEffect(
    useCallback(() => {
      void refresh().catch(() => undefined);
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') void refresh().catch(() => undefined);
      });
      return () => sub.remove();
    }, [refresh]),
  );

  // The 48 hours can end with this screen up: the path is read again the moment they do.
  const endsAt = state?.warmed === 'in_review' ? state.warmupEndsAt : null;
  useEffect(() => {
    if (!endsAt) return;
    const timer = setTimeout(() => void refresh().catch(() => undefined), Math.min(Math.max(Date.parse(endsAt) - Date.now(), 0) + 1000, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [endsAt, refresh]);

  // The 48 hour warm up just ended and the feeds are still to upload: the celebration, once on this phone.
  const justWarmed = !!state && state.warmed === 'done' && state.warmupEndsAt !== null && state.warmup === 'todo';
  useEffect(() => {
    if (!justWarmed || !companyId || !meId) return;
    let live = true;
    void AsyncStorage.getItem(warmedKey(companyId, meId))
      .then((seen) => {
        if (live && seen === null) setWarmedUp(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [justWarmed, companyId, meId]);

  // Brought in by the company and not signed yet: the invite is the first thing seen, once, then the welcome, then the path.
  const insets = useSafeAreaInsets();
  const inviteOwed = state ? state.invited && state.agreement === 'todo' : null;
  const [invite, setInvite] = useState<{ at: string; stage: 'invite' | 'welcome' | 'done' } | null>(null);
  const inviteAt = companyId && meId ? inviteKey(companyId, meId) : null;
  const inviteStage = inviteOwed === false ? 'done' : invite && invite.at === inviteAt ? invite.stage : null;
  useEffect(() => {
    if (!inviteAt || !inviteOwed) return;
    let live = true;
    void AsyncStorage.getItem(inviteAt)
      .then((seen) => {
        if (live) setInvite((now) => (now?.at === inviteAt ? now : { at: inviteAt, stage: seen === null ? 'invite' : 'done' }));
      })
      .catch(() => {
        if (live) setInvite((now) => (now?.at === inviteAt ? now : { at: inviteAt, stage: 'done' }));
      });
    return () => {
      live = false;
    };
  }, [inviteAt, inviteOwed]);
  const acceptInvite = () => {
    if (!inviteAt) return;
    setInvite({ at: inviteAt, stage: 'welcome' });
    void AsyncStorage.setItem(inviteAt, '1').catch(() => undefined);
  };
  const closeInvite = () => {
    if (inviteAt) setInvite({ at: inviteAt, stage: 'done' });
  };

  // Signed at apply, so the company's yes lands them straight here (migration 242): the celebration plays
  // once, before the path, while nothing on it is started.
  const acceptedOwed = !!state && state.full && !state.invited && state.agreement === 'done' && state.made !== 'done';
  const [acceptedNow, setAcceptedNow] = useState(false);
  useEffect(() => {
    if (!acceptedOwed || !companyId || !meId) return;
    let live = true;
    void AsyncStorage.getItem(acceptedKey(companyId, meId))
      .then((seen) => {
        if (live && seen === null) setAcceptedNow(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [acceptedOwed, companyId, meId]);
  const closeAccepted = () => {
    setAcceptedNow(false);
    if (companyId && meId) void AsyncStorage.setItem(acceptedKey(companyId, meId), '1').catch(() => undefined);
  };

  const closeWarmedUp = () => {
    setWarmedUp(false);
    if (companyId && meId) void AsyncStorage.setItem(warmedKey(companyId, meId), '1').catch(() => undefined);
  };

  const onStep = async (key: SetupStepKey) => {
    if (busy || !companyId) return;
    if (key === 'call') return router.push('/(creator)/setup/call' as Href);
    // Made already: what is left of the step is connecting them.
    if (key === 'made') return router.push((state?.made === 'done' ? '/(creator)/setup/connect' : '/(creator)/setup/accounts') as Href);
    if (key === 'warmed') return router.push('/(creator)/setup/warmup' as Href);
    if (key === 'submit') return router.push('/(creator)/setup/submit' as Href);
    if (key === 'connect') return router.push('/(creator)/setup/connect' as Href);
    if (key !== 'agreement') return;
    setBusy(true);
    try {
      const { listingId, applicationId, signed } = await startCampaignAgreement(companyId);
      if (signed) {
        await refresh();
        return;
      }
      if (applicationId) markAgreementShown(applicationId);
      router.push({ pathname: '/(creator)/market/[id]', params: { id: listingId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open this. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!companyId) return null;
  const companyName = activeCompany?.name ?? 'your campaign';
  const logo = (size: number) => <CompanyMark companyId={companyId} name={companyName} logoPath={activeCompany?.logoPath} size={size} radius={size / 3.5} />;
  // Nothing of the path shows before the phone has said whether the invite is still to be seen.
  if (state !== null && inviteStage === null) return <View style={{ flex: 1, backgroundColor: color.card }} />;
  return (
    <Screen>
      <CreatorBar />
      <Modal visible={inviteStage === 'invite' || inviteStage === 'welcome'} animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
        {inviteStage === 'invite' ? (
          <View style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 20) + 8 }}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
              <View style={[{ borderRadius: 32 }, shadow.card]}>{logo(112)}</View>
              <Text style={{ marginTop: 32, fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.7, textAlign: 'center', color: color.ink }}>{`You've been invited to join ${companyName}!`}</Text>
            </View>
            <View style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
              <Button label="Accept invite" onPress={acceptInvite} style={{ borderRadius: radius.pill }} />
            </View>
          </View>
        ) : inviteStage === 'welcome' ? (
          <View style={{ flex: 1 }}>
            <Celebration big mark={logo(72)} title={`Welcome to ${companyName}!`} sub="" action={{ label: 'Get set up', onPress: closeInvite }} />
          </View>
        ) : null}
      </Modal>
      <CampaignPath
        company={{ id: companyId, name: activeCompany?.name ?? 'Your campaign', logoPath: activeCompany?.logoPath ?? null }}
        steps={steps}
        busy={busy}
        onStep={(key) => void onStep(key)}
        notice={submission.status === 'failed' ? { title: 'Your accounts did not send', body: submission.error ?? 'Tap to try again.', onPress: retrySend } : null}
      />
      <Modal visible={acceptedNow && acceptedOwed} animationType="fade" statusBarTranslucent onRequestClose={closeAccepted}>
        <View style={{ flex: 1 }}>
          {acceptedNow && acceptedOwed ? <Accepted company={{ id: companyId, name: companyName, logoPath: activeCompany?.logoPath ?? null }} onStart={closeAccepted} /> : null}
        </View>
      </Modal>
      <Modal visible={warmedUp && justWarmed} animationType="fade" statusBarTranslucent onRequestClose={closeWarmedUp}>
        <View style={{ flex: 1 }}>
          {warmedUp && justWarmed ? (
            <Celebration big title="All warmed up!" sub={state?.feeds === 1 ? 'Time to upload your fyp!' : "Time to upload your fyp's!"} action={{ label: 'Continue', onPress: closeWarmedUp }} />
          ) : null}
        </View>
      </Modal>
    </Screen>
  );
}
