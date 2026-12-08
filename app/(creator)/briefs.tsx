import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';

import { BriefList } from '../../components/admin/v2/briefs/BriefList';
import { BriefKinds } from '../../components/creator/v2/BriefKinds';
import { Screen } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { useLibStore } from '../../lib/brief-library-api';

/** The team's guided posts and outlines; picking one starts the matching flow. */
export default function CreatorBriefs() {
  const router = useRouter();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id;
  const load = useLibStore((s) => s.load);
  const loaded = useLibStore((s) => s.loaded && s.companyId === companyId);
  const offline = useLibStore((s) => s.offline);
  const count = useLibStore((s) => s.briefs.length);

  // The first look at briefs starts with what the two kinds are, once on this phone.
  const seenKey = profile ? `noni.briefs.explained.2.${profile.id}` : null;
  const [explain, setExplain] = useState<boolean | null>(null);
  useEffect(() => {
    if (!seenKey) return;
    let live = true;
    void AsyncStorage.getItem(seenKey)
      .then((v) => live && setExplain(v === null))
      .catch(() => live && setExplain(false));
    return () => {
      live = false;
    };
  }, [seenKey]);

  const fetchBriefs = useCallback(() => {
    if (companyId) void load(companyId);
  }, [companyId, load]);

  useEffect(() => {
    fetchBriefs();
  }, [fetchBriefs]);

  // Offline with nothing cached: say so, with a way to try again.
  useEffect(() => {
    if (loaded && offline && count === 0) toast.error('Could not load briefs', { label: 'Retry', onPress: fetchBriefs });
  }, [loaded, offline, count, fetchBriefs]);

  if (explain === null) return <Screen back />;
  if (explain) {
    return (
      <BriefKinds
        onBack={() => router.back()}
        onDone={() => {
          setExplain(false);
          if (seenKey) void AsyncStorage.setItem(seenKey, '1').catch(() => undefined);
        }}
      />
    );
  }

  return (
    <Screen>
      <BriefList
        back
        title="Briefs"
        loading={!loaded}
        empty={offline ? 'Briefs could not load. Check your connection and try again.' : 'Your team has not shared any briefs yet.'}
        emptyAction={{ label: 'Record your own', onPress: () => router.replace({ pathname: '/(creator)/capture', params: { mode: 'free' } }) }}
        // A brief picked here is a new post every time. The one already in progress waits under Drafts on Home.
        onOpen={(b) => {
          if (b.type === 'Slideshow') router.push({ pathname: '/(creator)/slides/[id]', params: { id: b.id, fresh: '1' } });
          else if (b.kind === 'Guided') router.push({ pathname: '/(creator)/capture', params: { mode: 'guided', id: b.id, fresh: '1' } });
          else router.push({ pathname: '/(creator)/outline/[id]', params: { id: b.id, fresh: '1' } });
        }}
      />
    </Screen>
  );
}
