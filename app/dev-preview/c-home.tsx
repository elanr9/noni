import { useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { HomeScreen } from '../../components/creator/v2/HomeScreen';
import { sampleTeam } from '../../lib/v2-preview-data';
import { useV2Data } from '../../lib/v2-posts';

/** Dev only. ?as=adri|jess|rya|noah|lena shows that sample creator's week; without it, the older sample posts. */
export default function Preview() {
  const { as } = useLocalSearchParams<{ as?: string }>();
  useEffect(() => {
    if (as) useV2Data.setState(sampleTeam());
  }, [as]);
  return <HomeScreen meId={as ?? 'fab'} firstName="Fabrizio" photo="https://i.pravatar.cc/120?img=12" earnedCents={18450} onPost={() => undefined} perDayMax={3} postCents={1000} onCreate={() => undefined} />;
}
