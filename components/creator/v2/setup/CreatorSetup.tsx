// The setup list with its data: the once-only steps for a creator in a campaign,
// and the list for a creator no campaign has taken on yet. What each campaign
// asks for (signing, the call, accounts, warm up) is its own Home: see campaign/CampaignHome.
import { useCallback, useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import { useAuth } from '../../../../lib/auth';
import { CalendlyPreload } from '../campaign/CallView';
import { PicksHome } from '../campaign/PicksHome';
import { useCompany } from '../../../../lib/company-context';
import { useMyAvatar } from '../../../../lib/my-avatar';
import { callBooked, creatorReadySeen, markCreatorReadySeen, profileConfirmed, useSetupState } from '../../../../lib/setup';
import { reportSetupStep } from '../../../../lib/setup-progress';
import { starterReady, useStarter } from '../../../../lib/starter';
import { Celebration } from '../../../admin/v2/newbrief/Celebration';
import { space, text } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Button, Screen, Sheet } from '../../../v2';
import { HomeHeader } from '../HomeHeader';
import { SetupChecklist, personSteps, starterSteps, type SetupStep, type SetupStepKey } from './SetupChecklist';

function inviteSeenKey(creatorId: string): string {
  return `noni.inviteSeen.${creatorId}`;
}

function useHeader(chips: boolean, profileButton?: boolean) {
  const router = useRouter();
  const { profile } = useAuth();
  const { openNotifications, unreadNotifications } = useCompany();
  const photo = useMyAvatar();
  return (
    <HomeHeader
      name={profile?.full_name}
      photo={photo}
      unread={unreadNotifications}
      chips={chips}
      profileButton={profileButton}
      onProfile={() => router.push('/(creator)/profile' as Href)}
      onBell={openNotifications}
    />
  );
}

/** Home until the profile and legal details are in. */
export function CreatorSetupChecklist() {
  const router = useRouter();
  const { profile, activeCompany } = useAuth();
  const { state, refresh } = useSetupState(profile);
  // No profile button while the profile and legal details are still owed.
  const header = useHeader(false, false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const companyId = profile?.active_company_id ?? null;

  const reload = useCallback(async () => {
    try {
      await refresh();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  // Invites are claimed at sign-in, so the welcome shows once on the first landing here.
  // Someone who applied and signed was not invited: they get no welcome.
  const creatorId = profile?.id;
  const wasInvited = state !== null && state.agreement !== 'done';
  useEffect(() => {
    if (!creatorId || !wasInvited) return;
    let cancelled = false;
    void AsyncStorage.getItem(inviteSeenKey(creatorId))
      .then((seen) => {
        if (!cancelled && seen === null) setInviteOpen(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [creatorId, wasInvited]);

  const acceptInvite = () => {
    setInviteOpen(false);
    if (creatorId) void AsyncStorage.setItem(inviteSeenKey(creatorId), 'true').catch(() => undefined);
  };

  const onStep = (key: SetupStepKey): void => {
    if (key === 'profile') router.push('/(creator)/market/profile');
    else if (key === 'legal') router.push('/(creator)/legal');
    else if (key === 'bank') router.push('/(creator)/bank' as Href);
  };

  const steps = state !== null ? personSteps(state) : null;
  const company = activeCompany?.name ?? 'Your campaign';

  return (
    <>
      <Screen>
        <SetupChecklist
          header={header}
          steps={steps}
          failed={failed}
          retrying={retrying}
          onRetry={() => {
            setRetrying(true);
            void reload().finally(() => setRetrying(false));
          }}
          onStep={onStep}
        />
      </Screen>

      <Sheet open={inviteOpen} onClose={acceptInvite} footer={<Button label="Accept invite" onPress={acceptInvite} />}>
        <View style={{ alignItems: 'center', paddingTop: 4 }}>
          {companyId ? <CompanyMark companyId={companyId} name={company} logoPath={activeCompany?.logoPath} size={64} /> : null}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[text.card, { fontSize: 24, lineHeight: 30, textAlign: 'center', alignSelf: 'stretch', marginTop: space[4] }]}>{`You've been invited to ${company}!`}</Text>
        </View>
      </Sheet>
    </>
  );
}

/** Home before any campaign: the profile, legal details, the bank and the call, then a first campaign. Until the first two are done the rest of the app is closed. */
export function StarterChecklist() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const header = useHeader(false);
  const meId = profile?.id;
  const confirmed = profileConfirmed(profile?.onboarding_answers ?? null);
  const booked = callBooked(profile?.onboarding_answers ?? null);
  const starter = useStarter((s) => (s.meId === meId ? s.starter : null));
  const failed = useStarter((s) => s.failed);
  const loadStarter = useStarter((s) => s.load);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    if (meId) await loadStarter(meId, confirmed, booked);
  }, [meId, confirmed, booked, loadStarter]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const steps: SetupStep[] | null = starter ? starterSteps(starter) : null;
  // The server hears which step is in hand, so one left for days gets a reminder. Signing has its own.
  const inHand = steps?.find((x) => !x.done);
  const inHandKey = steps === null ? null : `${inHand?.key ?? 'done'}:${inHand?.waiting === true}`;
  useEffect(() => {
    if (steps !== null) reportSetupStep(null, steps.filter((x) => x.key !== 'agreement'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says everything the report reads
  }, [inHandKey]);

  // Everything they give once is in: the closing moment, once, and it leads to Campaigns.
  const [readyClosed, setReadyClosed] = useState(false);
  const readyOpen = !readyClosed && starterReady(starter) && profile !== null && !creatorReadySeen(profile.onboarding_answers);
  const closeReady = () => {
    setReadyClosed(true);
    if (meId) void markCreatorReadySeen(meId).then(refreshProfile).catch(() => undefined);
    router.navigate('/(creator)/(tabs)/market');
  };

  const onStep = (key: SetupStepKey): void => {
    if (key === 'profile') router.push('/(creator)/market/profile');
    else if (key === 'legal') router.push('/(creator)/legal');
    else if (key === 'bank') router.push('/(creator)/bank' as Href);
    else if (key === 'call') router.push('/(creator)/setup/call' as Href);
    else if (key === 'agreement' && starter?.listingId) router.push({ pathname: '/(creator)/market/[id]', params: { id: starter.listingId } });
    else router.navigate({ pathname: '/(creator)/(tabs)/market', params: starter?.campaign === 'applied' ? { tab: 'mine' } : {} });
  };

  // All set up and in no campaign: Home is open campaigns to pick from, not a finished list.
  const allSet = starterReady(starter) && starter?.campaign === 'none' && !readyOpen;

  return (
    <>
    {allSet ? <PicksHome /> : (
    <Screen>
      <SetupChecklist
        header={header}
        steps={steps}
        failed={failed && starter === null}
        retrying={retrying}
        onRetry={() => {
          setRetrying(true);
          void load().finally(() => setRetrying(false));
        }}
        onStep={onStep}
      />
      {booked ? null : <CalendlyPreload />}
    </Screen>
    )}
      <Modal visible={readyOpen} animationType="fade" statusBarTranslucent onRequestClose={closeReady}>
        <View style={{ flex: 1 }}>{readyOpen ? <Celebration big title="Congrats, all done!" sub="" action={{ label: 'Apply for your first campaign', onPress: closeReady }} /> : null}</View>
      </Modal>
    </>
  );
}
