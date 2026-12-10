import { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { Tabs, useFocusEffect, useRouter } from 'expo-router';

import { TabBar, type TabBarEntry, type TabFace } from '../../../components/v2';
import { TourLayer } from '../../../components/v2/tour/TourLayer';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { useCampaignAttention } from '../../../lib/campaign-attention';
import { companyLogoUrl } from '../../../lib/companies-api';
import { NONI_CHAT, noniChatPhoto } from '../../../lib/noni-chat-api';
import { isSetupCompleteFlag, personReady, profileConfirmed, useSetupState } from '../../../lib/setup';
import { starterUnlocked, useStarter } from '../../../lib/starter';
import { color, screenTransition } from '../../../theme/v2';

// v2 creator shell: Home and Campaigns, the Create button, Messages and Earnings.
// Two either side of Create. The profile opens from the creator's photo on Home.
const POLL_MS = 20_000;

const ENTRIES: TabBarEntry[] = [
  { kind: 'route', name: 'index', icon: 'home', label: 'Home' },
  { kind: 'route', name: 'market', icon: 'storefront', label: 'Campaigns' },
  { kind: 'create', label: 'Create Post' },
  { kind: 'route', name: 'messages', icon: 'chat_bubble', label: 'Messages' },
  { kind: 'route', name: 'earnings', icon: 'bar_chart', label: 'Analytics' },
];

export default function CreatorTabsLayout() {
  const { profile } = useAuth();
  const router = useRouter();
  const companyId = profile?.active_company_id;
  const meId = profile?.id;
  const { elsewhere, creatorCompanies, creatorFilter, noCampaign } = useCompany();
  // A new creator has no tab bar until the profile and legal details are in: Home is the setup list and nothing else opens.
  const starterLocked = useStarter((s) => noCampaign && !(s.meId === meId && starterUnlocked(s.starter)));
  // The same for someone a company brought in: the invite, the welcome and the setup list have the screen to themselves.
  const setupFlagged = !!profile && isSetupCompleteFlag(profile.onboarding_answers, profile.active_company_id);
  const setup = useSetupState(profile && !setupFlagged && !noCampaign ? profile : null);
  const setupLocked = !!profile && !setupFlagged && !noCampaign && (setup.state === null ? !profileConfirmed(profile.onboarding_answers) : !personReady(setup.state));
  const locked = starterLocked || setupLocked;
  // Red dot on Home when the manager side has something waiting.
  // The Messages count is the picked campaign's; the others show as a dot on their chip.
  const unread = useCampaignAttention((s) => (s.dm[creatorFilter] ?? 0) + s.noni);
  // The face on the Messages tab: Jake first, then whoever wrote last in the picked campaign.
  const noniWaiting = useCampaignAttention((s) => s.noni > 0);
  const from = useCampaignAttention((s) => s.dmFrom[creatorFilter] ?? null);
  const face = useMemo<TabFace | null>(() => {
    if (noniWaiting) return { name: NONI_CHAT.name, photo: noniChatPhoto() };
    if (!from) return null;
    if (from.name) return { name: from.name, photo: null };
    const company = creatorCompanies.find((c) => c.companyId === creatorFilter);
    return company ? { name: company.name, photo: companyLogoUrl(company.logoPath) } : null;
  }, [noniWaiting, from, creatorCompanies, creatorFilter]);
  const managerWaiting = elsewhere.some((s) => s.role !== 'creator');
  const ids = creatorCompanies.map((c) => c.companyId).join(',');

  useFocusEffect(
    useCallback(() => {
      if (meId === undefined) return;
      const attention = useCampaignAttention.getState();
      // The thread with Noni is there before any campaign.
      const noni = () => void attention.loadNoni(meId).catch(() => undefined);
      if (!ids) {
        noni();
        const only = setInterval(noni, POLL_MS);
        return () => clearInterval(only);
      }
      const list = ids.split(',');
      const read = () => {
        noni();
        void attention.loadDms(list, meId).catch(() => undefined);
      };
      read();
      // What each campaign still needs, for the dot on its chip.
      void attention.loadSetup(list, meId, companyId).catch(() => undefined);
      const timer = setInterval(read, POLL_MS);
      return () => clearInterval(timer);
    }, [ids, meId, companyId]),
  );

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      tabBar={(props) => (locked ? null : <TabBar {...props} entries={ENTRIES} onCreate={() => (noCampaign ? router.navigate('/(creator)/(tabs)/market') : router.push('/(creator)/create'))} counts={{ messages: unread || undefined }} faces={{ messages: face }} dots={{ index: managerWaiting }} />)}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        animation: screenTransition.tab,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="market" options={{ title: 'Campaigns' }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages' }} />
      <Tabs.Screen name="earnings" options={{ title: 'Analytics' }} />
    </Tabs>
      {/* Walkthroughs that start on Home are drawn over the tabs and the tab bar alike. */}
      <TourLayer screen="home" />
    </View>
  );
}
