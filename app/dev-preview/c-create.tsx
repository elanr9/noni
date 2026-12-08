import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';

import { BriefKinds } from '../../components/creator/v2/BriefKinds';
import { CreateSheet } from '../../components/creator/v2/CreateSheet';
import { color } from '../../theme/v2';

// Dev only: the Create sheet. ?first=1 is a creator's first time; ?v=kinds is the page before their first look at briefs.
export default function Preview() {
  const router = useRouter();
  const { first, v } = useLocalSearchParams<{ first?: string; v?: string }>();
  if (v === 'kinds') return <BriefKinds onDone={() => router.back()} onBack={() => router.back()} />;
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <CreateSheet explain={first === '1'} onClose={() => router.back()} onPick={() => router.back()} />
    </View>
  );
}
