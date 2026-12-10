import { Tabs } from 'expo-router';

import { TabBar, type TabBarEntry } from '../../../components/v2';
import { noniChatPhoto } from '../../../lib/noni-chat-api';
import { color } from '../../../theme/v2';

const ENTRIES: TabBarEntry[] = [
  { kind: 'route', name: 'index', icon: 'home', label: 'Home' },
  { kind: 'route', name: 'market', icon: 'storefront', label: 'Campaigns' },
  { kind: 'create', label: 'Create Post' },
  { kind: 'route', name: 'messages', icon: 'chat_bubble', label: 'Messages' },
  { kind: 'route', name: 'earnings', icon: 'bar_chart', label: 'Analytics' },
];

/** Dev only: the creator's tab bar over Home and Earnings with sample data. */
export default function PreviewCreatorTabs() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} entries={ENTRIES} counts={{ messages: 1 }} faces={{ messages: { name: 'Jake', photo: noniChatPhoto() } }} onCreate={() => undefined} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="market" />
      <Tabs.Screen name="messages" />
      <Tabs.Screen name="earnings" />
    </Tabs>
  );
}
