import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { CreatorScreen } from '../../../components/admin/v2/creator/CreatorScreen';
import { useV2Refresh } from '../../../components/admin/v2/posts/useV2Refresh';
import { useAuth } from '../../../lib/auth';
import type { MarketCreator } from '../../../lib/marketplace';
import { creatorAvatars } from '../../../lib/admin-review-queue';
import { loadCreatorExtras, loadCreatorForCompany, type CreatorExtras } from '../../../lib/marketplace-api';
import { creatorById, useV2Data } from '../../../lib/v2-posts';

/** One creator: the profile they made first, then their posts grid, analytics and weekly activity, and Message. */
export default function AdminCreatorProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const router = useRouter();
  const { refreshing, onRefresh, retry } = useV2Refresh(profile?.active_company_id);
  const companyId = profile?.active_company_id;
  const name = useV2Data((s) => creatorById(s.creators, id ?? '')?.name ?? null);
  const known = useV2Data((s) => !!creatorById(s.creators, id ?? '')?.photo);
  const [resume, setResume] = useState<MarketCreator | null | undefined>(undefined);
  const [postsPerDay, setPostsPerDay] = useState<number | undefined>(undefined);
  const [extras, setExtras] = useState<CreatorExtras | null | undefined>(undefined);
  const [photo, setPhoto] = useState<string | null>(null);

  // The profile they made and the campaign's posts a day, for Profile and Activity.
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

  // Their other accounts and every campaign they are in or were in.
  useEffect(() => {
    if (!companyId || !id) return;
    let on = true;
    void loadCreatorExtras(id).then((e) => {
      if (on) setExtras(e);
    });
    return () => {
      on = false;
    };
  }, [companyId, id]);

  // Someone still setting up has no posts here, so the posts do not carry their photo.
  useEffect(() => {
    if (!companyId || !id || known) return;
    let on = true;
    void creatorAvatars(companyId, [id])
      .then((a) => {
        if (on) setPhoto(a[id] ?? null);
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [companyId, id, known]);

  return (
    <CreatorScreen
      id={id ?? ''}
      profile
      resume={resume}
      extras={extras}
      photo={photo}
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
