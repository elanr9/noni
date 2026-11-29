import { useCallback, useState } from 'react';
import { Tabs, useFocusEffect, useRouter } from 'expo-router';

import { TabBar, type TabBarEntry } from '../../../components/v2';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { unreadCreatorDmCount } from '../../../lib/creator-inbox-api';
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
  const [unread, setUnread] = useState(0);
  // A new creator has no tab bar until the profile and legal details are in: Home is the setup list and nothing else opens.
  const locked = useStarter((s) => !companyId && !(s.meId === meId && starterUnlocked(s.starter)));
  // Red dot on Home when the manager side has something waiting.
  const { elsewhere, creatorCompanies } = useCompany();
  const managerWaiting = elsewhere.some((s) => s.role !== 'creator');
  const ids = creatorCompanies.map((c) => c.companyId).join(',');

  useFocusEffect(
    useCallback(() => {
      // A creator no company has taken on yet has no inbox to count.
      if (!ids || meId === undefined) return;
      const read = () => {
        void Promise.all(ids.split(',').map((id) => unreadCreatorDmCount(id, meId).catch(() => 0)))
          .then((counts) => setUnread(counts.reduce((n, c) => n + c, 0)))
          .catch(() => undefined);
      };
      read();
      const timer = setInterval(read, POLL_MS);
      return () => clearInterval(timer);
    }, [ids, meId]),
  );

  return (
    <Tabs
      tabBar={(props) => (locked ? null : <TabBar {...props} entries={ENTRIES} onCreate={() => (companyId ? router.push('/(creator)/create') : router.navigate('/(creator)/(tabs)/market'))} counts={{ messages: unread || undefined }} dots={{ index: managerWaiting }} />)}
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
