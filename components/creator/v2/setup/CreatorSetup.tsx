// The setup list with its data: one for a campaign the creator is in, one for
// a creator no campaign has taken on yet.
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import { retryAccountSubmission, useAccountSubmission } from '../../../../lib/account-submission';
import { useAuth } from '../../../../lib/auth';
import { useCompany } from '../../../../lib/company-context';
import { useMyAvatar } from '../../../../lib/my-avatar';
import { markAgreementShown } from '../../../../lib/pending-agreement';
import { profileConfirmed, startCampaignAgreement, useSetupState } from '../../../../lib/setup';
import { useStarter } from '../../../../lib/starter';
import { space, text } from '../../../../theme/v2';
import { CompanyMark } from '../../../shared/CompanyMark';
import { CompanyPicker } from '../../../shared/CompanyChips';
import { Button, Screen, Sheet } from '../../../v2';
import { toast } from '../../../v2/Toast';
import { HomeHeader } from '../HomeHeader';
import { SetupChecklist, campaignSteps, starterSteps, type SetupStep, type SetupStepKey } from './SetupChecklist';

function inviteSeenKey(creatorId: string): string {
  return `noni.inviteSeen.${creatorId}`;
}

function useHeader(chips: boolean) {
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
      onProfile={() => router.push('/(creator)/profile' as Href)}
      onBell={openNotifications}
    />
  );
}

/** Home until setup is done in the campaign the app is on. */
export function CreatorSetupChecklist() {
  const router = useRouter();
  const { profile, activeCompany } = useAuth();
  const { creatorCompanies } = useCompany();
  const { state, refresh } = useSetupState(profile);
  const submission = useAccountSubmission();
  const header = useHeader(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [opening, setOpening] = useState(false);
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

  const openAgreement = async () => {
    if (!companyId || opening) return;
    setOpening(true);
    try {
      const { listingId, applicationId, signed } = await startCampaignAgreement(companyId);
      if (signed) {
        await reload();
        return;
      }
      if (applicationId) markAgreementShown(applicationId);
      router.push({ pathname: '/(creator)/market/[id]', params: { id: listingId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the agreement. Try again.');
    } finally {
      setOpening(false);
    }
  };

  const onStep = (key: SetupStepKey): void => {
    if (state === null) return;
    if (key === 'profile') router.push('/(creator)/market/profile');
    else if (key === 'legal') router.push('/(creator)/legal');
    else if (key === 'agreement') void openAgreement();
    else if (key === 'accounts') router.push((state.accounts !== 'done' ? '/(creator)/account-setup' : '/(creator)/setup/connect') as Href);
    else if (key === 'warmup') router.push('/(creator)/setup/warmup' as Href);
    else if (key === 'bank') router.push('/(creator)/payouts' as Href);
  };

  const steps = state !== null ? campaignSteps(state, submission.status === 'sending') : null;
  const company = activeCompany?.name ?? 'Your campaign';

  return (
    <>
      <Screen>
        <SetupChecklist
          header={header}
          context={creatorCompanies.length > 1 ? <CompanyPicker /> : null}
          steps={steps}
          failed={failed}
          retrying={retrying}
          onRetry={() => {
            setRetrying(true);
            void reload().finally(() => setRetrying(false));
          }}
          onStep={onStep}
          notice={submission.status === 'failed' ? { title: 'Your accounts did not send', body: submission.error ?? 'Tap to try again.', onPress: retryAccountSubmission } : null}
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

/** Home before any campaign: the profile, legal details, then a first campaign. Until the first two are done the rest of the app is closed. */
export function StarterChecklist() {
  const router = useRouter();
  const { profile } = useAuth();
  const header = useHeader(false);
  const meId = profile?.id;
  const confirmed = profileConfirmed(profile?.onboarding_answers ?? null);
  const starter = useStarter((s) => (s.meId === meId ? s.starter : null));
  const failed = useStarter((s) => s.failed);
  const loadStarter = useStarter((s) => s.load);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    if (meId) await loadStarter(meId, confirmed);
  }, [meId, confirmed, loadStarter]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const steps: SetupStep[] | null = starter ? starterSteps(starter) : null;

  const onStep = (key: SetupStepKey): void => {
    if (key === 'profile') router.push('/(creator)/market/profile');
    else if (key === 'legal') router.push('/(creator)/legal');
    else if (key === 'agreement' && starter?.listingId) router.push({ pathname: '/(creator)/market/[id]', params: { id: starter.listingId } });
    else router.navigate({ pathname: '/(creator)/(tabs)/market', params: starter?.campaign === 'applied' ? { tab: 'mine' } : {} });
  };

  return (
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
    </Screen>
  );
}
