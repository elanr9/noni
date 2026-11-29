// Creator Home (v2): greeting, figures and this week's posts. Until setup is
// complete the tab shows the checklist instead.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { HomeScreen } from '../../../components/creator/v2/HomeScreen';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { earnedThisMonth } from '../../../lib/creator-earnings';
import { discardCreatorPost } from '../../../lib/creator-posts-api';
import { postTapHref } from '../../../lib/creator-resume';
import { forgetPostDrafts } from '../../../components/creator/v2/record/model';
import { creatorIntroSeen, isSetupCompleteFlag, markCreatorIntroSeen, useSetupState } from '../../../lib/setup';
import { useV2Data } from '../../../lib/v2-posts';
import { Celebration } from '../../../components/admin/v2/newbrief/Celebration';
import { CreatorIntro } from '../../../components/creator/v2/setup/CreatorIntro';
import { CreatorSetupChecklist, StarterChecklist } from '../../../components/creator/v2/setup/CreatorSetup';
import { useMyAvatar } from '../../../lib/my-avatar';

export default function CreatorHome() {
  const { profile, refreshProfile } = useAuth();
  const router = useRouter();
  const setupFlagged =
    profile !== null &&
    isSetupCompleteFlag(profile.onboarding_answers, profile.active_company_id);
  const setup = useSetupState(!setupFlagged ? profile : null);
  const setupPending = !setupFlagged && (setup.state === null || !setup.state.complete);
  const companyId = profile?.active_company_id;
  const photo = useMyAvatar();
  // The last step landed while the list was on screen: the closing moment plays before Home takes over.
  const [finale, setFinale] = useState(false);
  const sawPending = useRef<string | null>(null);
  const complete = setup.state?.complete === true;
  useEffect(() => {
    if (!companyId || setupFlagged) return;
    if (setup.state && !setup.state.complete) sawPending.current = companyId;
    else if (complete && sawPending.current === companyId) {
      sawPending.current = null;
      setFinale(true);
    }
  }, [companyId, setupFlagged, setup.state, complete]);
  const closeFinale = () => {
    setFinale(false);
    void refreshProfile();
  };
  const load = useV2Data((s) => s.load);
  const meId = profile?.id;
  // The welcome pages: open until read, for a creator who has not finished setup. Closing them is remembered on the account.
  const [introClosed, setIntroClosed] = useState(false);
  const introOpen = !introClosed && profile !== null && !creatorIntroSeen(profile.onboarding_answers) && (!companyId || (!setupFlagged && setup.state !== null && !setup.state.complete));
  const closeIntro = () => {
    setIntroClosed(true);
    if (meId) void markCreatorIntroSeen(meId).then(refreshProfile).catch(() => undefined);
  };
  const { creatorCompanies, creatorFilter, enterCompany } = useCompany();
  const [earned, setEarned] = useState<Record<string, number> | null>(null);

  useEffect(() => {
    if (companyId) void load(companyId);
  }, [companyId, load]);

  // The chip under the greeting: this month's wallet credits, every company or the one picked.
  const ids = creatorCompanies.map((c) => c.companyId).join(',');
  useFocusEffect(
    useCallback(() => {
      if (!ids || !meId) return;
      let cancelled = false;
      void Promise.all(ids.split(',').map(async (id) => [id, await earnedThisMonth(id, meId).catch(() => 0)] as const)).then((rows) => {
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
  if (!companyId) {
    return (
      <>
        <StarterChecklist />
        {intro}
      </>
    );
  }
  if (setupPending || finale) {
    return (
      <>
        <CreatorSetupChecklist />
        {intro}
        <Modal visible={finale} animationType="fade" statusBarTranslucent onRequestClose={closeFinale}>
          <View style={{ flex: 1 }}>{finale ? <Celebration big title="You are set up!" sub="" action={{ label: 'Start posting', onPress: closeFinale }} /> : null}</View>
        </Modal>
      </>
    );
  }

  return (
    <HomeScreen
      meId={profile.id}
      photo={photo}
      onProfile={() => router.push('/(creator)/profile')}
      firstName={profile.full_name?.trim().split(/\s+/)[0] || 'there'}
      earnedCents={earnedCents}
      onEarnings={() => router.navigate('/(creator)/(tabs)/earnings')}
      onPost={async (p) => {
        const href = postTapHref(p);
        if (!href) return;
        if (p.companyId) await enterCompany(p.companyId);
        router.push(href);
      }}
      onDiscard={async (p) => {
        if (!p.assignmentId) return;
        await discardCreatorPost(p.assignmentId);
        await forgetPostDrafts(p.assignmentId, p.libraryBriefId);
        if (companyId) await load(companyId, true);
      }}
    />
  );
}
