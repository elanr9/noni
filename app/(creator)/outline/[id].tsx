import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { OutlineScreen } from '../../../components/creator/v2/OutlineScreen';
import { useAuth } from '../../../lib/auth';
import { useLibStore } from '../../../lib/brief-library-api';
import { useCreatorBrief } from '../../../lib/post-variant-api';

export default function CreatorOutline() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id;
  const load = useLibStore((s) => s.load);
  // A Long Text shows the copy this creator will film under.
  const { brief, ready } = useCreatorBrief(id);
  const loaded = useLibStore((s) => s.loaded && s.companyId === companyId);

  useEffect(() => {
    if (companyId) void load(companyId);
  }, [companyId, load]);

  return (
    <OutlineScreen
      brief={ready ? brief : undefined}
      loaded={loaded && ready}
      onBack={() => router.back()}
      onRecord={(mode, myText) => router.push({ pathname: '/(creator)/capture', params: { mode, id: id ?? '', text: myText, ...(fresh === '1' ? { fresh: '1' } : {}) } })}
    />
  );
}
