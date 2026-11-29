import { useCallback, useEffect, useState } from 'react';
import { Tabs, useFocusEffect, useRouter } from 'expo-router';

import { TabBar, type TabBarEntry } from '../../../components/v2';
import { countWaitingForReview } from '../../../lib/admin-api';
import { reviewTotal, useReviewQueue } from '../../../lib/admin-review-queue';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { unreadDmCount } from '../../../lib/inbox-api';
import { useSetupGate, useShowManagerSetup } from '../../../lib/setup';
import { color, screenTransition } from '../../../theme/v2';

// v2 shell: Analytics, Briefs, the Create button, Review, Messages. Always the
// same five, except Review: it is Setup until the manager's setup list is
// done. Market stays in the folder, hidden from the bar.
const POLL_MS = 45_000;

const ADMIN_ENTRIES: TabBarEntry[] = [
  { kind: 'route', name: 'analytics', icon: 'bar_chart', label: 'Analytics' },
  { kind: 'route', name: 'briefs', icon: 'list_alt', label: 'Briefs' },
  { kind: 'create', label: 'Create Post' },
  { kind: 'route', name: 'index', icon: 'inbox', label: 'Review' },
  { kind: 'route', name: 'messages', icon: 'chat_bubble', label: 'Messages' },
];

const SETUP_ENTRIES: TabBarEntry[] = ADMIN_ENTRIES.map((entry) =>
  entry.kind === 'route' && entry.name === 'index' ? { kind: 'route', name: 'index', icon: 'rocket_launch', label: 'Onboarding' } : entry,
);

export default function AdminTabsLayout() {
  const { profile } = useAuth();
  const { elsewhereTotal } = useCompany();
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [polledWaiting, setPolledWaiting] = useState(0);

  const companyId = profile?.active_company_id;
  const meId = profile?.id;

  // The Review store is the truth once it has loaded this company (it drops
  // approved items at once); the poll covers the time before that.
  const storeWaiting = useReviewQueue((s) => (s.companyId === companyId && s.status === 'ready' ? reviewTotal(s) : null));
  const waitingCount = storeWaiting ?? polledWaiting;

  useFocusEffect(
    useCallback(() => {
      if (companyId === undefined || meId === undefined) return;
      const read = () => {
        void unreadDmCount(companyId, meId).then(setUnreadCount).catch(() => undefined);
        void countWaitingForReview(companyId).then(setPolledWaiting).catch(() => undefined);
        const q = useReviewQueue.getState();
        if (q.companyId === companyId && q.status === 'ready') void q.load(companyId, { quiet: true });
      };
      read();
      const timer = setInterval(read, POLL_MS);
      return () => clearInterval(timer);
    }, [companyId, meId]),
  );

  // Setup takes Review's place until it is done. Posts already waiting keep Review in reach.
  useEffect(() => {
    useSetupGate.setState({ waiting: waitingCount > 0 });
  }, [waitingCount]);
  const setup = useShowManagerSetup(profile);

  const onCreate = () => router.push({ pathname: '/(admin)/new-brief', params: { slot: 'new' } });

  return (
    <Tabs
      tabBar={(props) => (
        <TabBar
          {...props}
          entries={setup ? SETUP_ENTRIES : ADMIN_ENTRIES}
          onCreate={onCreate}
          counts={{ index: setup ? undefined : waitingCount || undefined, messages: unreadCount || undefined }}
          // Red dot: a creator is waiting on you in another company (or on the other side).
          dots={{ index: !setup && elsewhereTotal > 0 }}
        />
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        animation: screenTransition.tab,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Review' }} />
      <Tabs.Screen name="briefs" options={{ title: 'Briefs' }} />
      <Tabs.Screen name="market" options={{ title: 'Market', href: null }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages' }} />
      <Tabs.Screen name="analytics" options={{ title: 'Analytics' }} />
      <Tabs.Screen name="setup" options={{ title: 'Onboarding', href: null }} />
    </Tabs>
  );
}
