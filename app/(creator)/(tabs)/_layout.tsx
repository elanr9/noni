import { useCallback } from 'react';
import { Tabs, useFocusEffect, useRouter } from 'expo-router';

import { TabBar, type TabBarEntry } from '../../../components/v2';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { useCampaignAttention } from '../../../lib/campaign-attention';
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
  { kind: 'route', name: 'earnings', icon: 'payments', label: 'Earnings' },
];

export default function CreatorTabsLayout() {
  const { profile } = useAuth();
  const router = useRouter();
  const companyId = profile?.active_company_id;
  const meId = profile?.id;
  const { elsewhere, creatorCompanies, creatorFilter, noCampaign } = useCompany();
  // A new creator has no tab bar until the profile and legal details are in: Home is the setup list and nothing else opens.
  const locked = useStarter((s) => noCampaign && !(s.meId === meId && starterUnlocked(s.starter)));
  // Red dot on Home when the manager side has something waiting.
  // The Messages count is the picked campaign's; the others show as a dot on their chip.
  const unread = useCampaignAttention((s) => s.dm[creatorFilter] ?? 0);
  const managerWaiting = elsewhere.some((s) => s.role !== 'creator');
  const ids = creatorCompanies.map((c) => c.companyId).join(',');

  useFocusEffect(
    useCallback(() => {
      // A creator no company has taken on yet has no inbox to count.
      if (!ids || meId === undefined) return;
      const list = ids.split(',');
      const attention = useCampaignAttention.getState();
      const read = () => void attention.loadDms(list, meId).catch(() => undefined);
      read();
      // What each campaign still needs, for the dot on its chip.
      void attention.loadSetup(list, meId, companyId).catch(() => undefined);
      const timer = setInterval(read, POLL_MS);
      return () => clearInterval(timer);
    }, [ids, meId, companyId]),
  );

  return (
    <Tabs
      tabBar={(props) => (locked ? null : <TabBar {...props} entries={ENTRIES} onCreate={() => (noCampaign ? router.navigate('/(creator)/(tabs)/market') : router.push('/(creator)/create'))} counts={{ messages: unread || undefined }} dots={{ index: managerWaiting }} />)}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        animation: screenTransition.tab,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="market" options={{ title: 'Campaigns' }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages' }} />
      <Tabs.Screen name="earnings" options={{ title: 'Earnings' }} />
    </Tabs>
  );
}
