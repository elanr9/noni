// The setup list with its data: the once-only steps for a creator in a campaign,
// and the list for a creator no campaign has taken on yet. What each campaign
// asks for (signing, the call, accounts, warm up) is its own Home: see campaign/CampaignHome.
import { useCallback, useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { color, radius, shadow } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Button, Screen } from '../../../v2';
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
  const insets = useSafeAreaInsets();
  // The invite, then the welcome, then the list. Null until the phone has said whether the invite was already accepted.
  const [stage, setStage] = useState<'invite' | 'welcome' | 'list' | null>(null);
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

  // Invites are claimed at sign-in, so the invite is the first thing here, once, and nothing else shows with it.
  // Someone who applied and signed was not invited: they get no invite.
  const creatorId = profile?.id;
  const wasInvited = state === null ? null : state.agreement !== 'done';
  useEffect(() => {
    if (!creatorId || wasInvited === null) return;
    if (!wasInvited) {
      setStage((at) => at ?? 'list');
      return;
    }
    let cancelled = false;
    void AsyncStorage.getItem(inviteSeenKey(creatorId))
      .then((seen) => {
        if (!cancelled) setStage((at) => at ?? (seen === null ? 'invite' : 'list'));
      })
      .catch(() => {
        if (!cancelled) setStage((at) => at ?? 'list');
      });
    return () => {
      cancelled = true;
    };
  }, [creatorId, wasInvited]);

  const acceptInvite = () => {
    setStage('welcome');
    if (creatorId) void AsyncStorage.setItem(inviteSeenKey(creatorId), 'true').catch(() => undefined);
  };

  const onStep = (key: SetupStepKey): void => {
    if (key === 'profile') router.push('/(creator)/market/profile');
    else if (key === 'legal') router.push('/(creator)/legal');
    else if (key === 'bank') router.push('/(creator)/bank' as Href);
  };

  const steps = state !== null ? personSteps(state) : null;
  const company = activeCompany?.name ?? 'your campaign';
  const logo = (size: number) => (companyId ? <CompanyMark companyId={companyId} name={company} logoPath={activeCompany?.logoPath} size={size} radius={size / 3.5} /> : undefined);

  // The list could not be read and nothing says whether there is an invite: the list shows, with its retry.
  if (stage === null && !failed) return <View style={{ flex: 1, backgroundColor: color.card }} />;

  if (stage === 'invite') {
    return (
      <Animated.View entering={FadeIn.duration(260)} style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 20) + 8 }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
          <View style={[{ borderRadius: 32 }, shadow.card]}>{logo(112)}</View>
          <Text style={{ marginTop: 32, fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.7, textAlign: 'center', color: color.ink }}>{`You've been invited to join ${company}!`}</Text>
        </View>
        <View style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
          <Button label="Accept invite" onPress={acceptInvite} style={{ borderRadius: radius.pill }} />
        </View>
      </Animated.View>
    );
  }

  if (stage === 'welcome') {
    return (
      <View style={{ flex: 1 }}>
        <Celebration big mark={logo(72)} title={`Welcome to ${company}!`} sub="" action={{ label: 'Get set up', onPress: () => setStage('list') }} />
      </View>
    );
  }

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
