// Dev only: the Connect accounts screen. ?v=linked shows the cards linked (with ?cheer=1 the TikTok one celebrating).
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import ConnectAccountsScreen, { PlatformCard } from '../(creator)/setup/connect';
import { color, space } from '../../theme/v2';

const AVATAR = 'https://picsum.photos/seed/noni-avatar/200/200';

export default function Preview() {
  const { v, cheer } = useLocalSearchParams<{ v?: string; cheer?: string }>();
  if (v !== 'linked') return <ConnectAccountsScreen />;
  return (
    <View style={{ flex: 1, backgroundColor: color.bg, padding: space.screen, paddingTop: 80 }}>
      <PlatformCard platform="tiktok" label="TikTok" loading={false} busy={false} cheer={cheer === '1'} onConnect={() => undefined} info={{ connected: true, handle: 'Elan College Recruiting', followers: null, displayName: 'Elan College Recruiting', atName: 'elan.collegerecruiting', avatar: AVATAR }} />
      <PlatformCard platform="instagram" label="Instagram" loading={false} busy={false} cheer={false} onConnect={() => undefined} info={{ connected: true, handle: 'elan.d1recruit', followers: null, displayName: null, atName: 'elan.d1recruit', avatar: null }} />
    </View>
  );
}
