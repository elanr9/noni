import { useRouter } from 'expo-router';

import { BriefList } from '../../components/admin/v2/briefs/BriefList';
import { Screen } from '../../components/v2';

export default function Preview() {
  const router = useRouter();
  return (
    <Screen>
      <BriefList back title="Briefs" empty="Nothing here yet." pay={{ video: 1000, static: 500 }} onOpen={() => router.push('/dev-preview/c-outline')} />
    </Screen>
  );
}
