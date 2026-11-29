import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { CreatorScreen } from '../../../components/admin/v2/creator/CreatorScreen';
import { useV2Refresh } from '../../../components/admin/v2/posts/useV2Refresh';
import { useAuth } from '../../../lib/auth';
import type { MarketCreator } from '../../../lib/marketplace';
import { loadCreatorForCompany } from '../../../lib/marketplace-api';
import { creatorById, useV2Data } from '../../../lib/v2-posts';

/** Creator profile: figures, the posts grid, analytics, weekly activity, their resume, Message. */
export default function AdminCreatorProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const router = useRouter();
  const { refreshing, onRefresh, retry } = useV2Refresh(profile?.active_company_id);
  const companyId = profile?.active_company_id;
  const name = useV2Data((s) => creatorById(s.creators, id ?? '')?.name ?? null);
  const [resume, setResume] = useState<MarketCreator | null | undefined>(undefined);
  const [postsPerDay, setPostsPerDay] = useState<number | undefined>(undefined);

  // Their resume and the campaign's posts a day, for About and Activity.
  useEffect(() => {
    if (!companyId || !id) return;
    let on = true;
    loadCreatorForCompany(companyId, id, name)
      .then((r) => {
        if (!on) return;
        setResume(r.resume);
        setPostsPerDay(r.postsPerDay ?? undefined);
      })
      .catch(() => {
        if (on) setResume(null);
      });
    return () => {
      on = false;
    };
  }, [companyId, id, name]);

  return (
    <CreatorScreen
      id={id ?? ''}
      about
      resume={resume}
      postsPerDay={postsPerDay}
      refreshing={refreshing}
      onRefresh={onRefresh}
      onRetry={retry}
      onMessage={() =>
        router.push({
          pathname: '/(admin)/chat/[creatorId]',
          params: { creatorId: id ?? '' },
        })
      }
      onPost={(p) => {
        if ((p.state === 'Waiting' || p.state === 'Changes requested') && p.assignmentId) {
          router.push({
            pathname: '/(admin)/review/[id]',
            params: { id: p.assignmentId },
          });
        } else {
          router.push({
            pathname: '/(admin)/brief-post/[id]',
            params: { id: p.id },
          });
        }
      }}
    />
  );
}
