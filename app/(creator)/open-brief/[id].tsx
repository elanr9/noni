import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { useLibStore } from '../../../lib/brief-library-api';
import { color, text } from '../../../theme/v2';

/** Push and link target for a brief: loads the library, then opens it the way the Briefs list does. */
export default function OpenBrief() {
  // fresh=1 (Use format): a new post every time, never the one already open for this brief.
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const more = fresh === '1' ? { fresh: '1' } : {};
  const router = useRouter();
  const companyId = useAuth().profile?.active_company_id ?? null;
  const load = useLibStore((s) => s.load);
  const loaded = useLibStore((s) => s.loaded && s.companyId === companyId);
  const brief = useLibStore((s) => s.briefs.find((b) => b.id === id));

  // The brief opens as the manager last saved it: this visit reads the list again first, and stops waiting
  // after a moment on a slow connection (what the phone holds opens then).
  const [read, setRead] = useState(false);
  useEffect(() => {
    if (!companyId) return;
    let on = true;
    const done = () => {
      if (on) setRead(true);
    };
    const timer = setTimeout(done, 2500);
    void load(companyId).then(done);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [companyId, load]);

  useEffect(() => {
    if (!id || !loaded || !read) return;
    if (!brief) {
      toast.show('That brief was removed.');
      router.replace('/(creator)/briefs');
      return;
    }
    if (brief.type === 'Slideshow') router.replace({ pathname: '/(creator)/slides/[id]', params: { id: brief.id, ...more } });
    else if (brief.kind === 'Guided') router.replace({ pathname: '/(creator)/capture', params: { mode: 'guided', id: brief.id, ...more } });
    else router.replace({ pathname: '/(creator)/outline/[id]', params: { id: brief.id, ...more } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loaded, read, brief, router, fresh]);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <ActivityIndicator color={color.grey4} />
      <Text style={text.meta}>Opening the brief</Text>
    </View>
  );
}
