import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { ApplicantProfile } from '../../../../components/admin/v2/review/ApplicantProfile';
import { LaneEmpty } from '../../../../components/admin/v2/review/ReviewStates';
import { Screen, Skeleton } from '../../../../components/v2';
import { toast } from '../../../../components/v2/Toast';
import { firstName, useReviewQueue } from '../../../../lib/admin-review-queue';
import { useAuth } from '../../../../lib/auth';
import { loadCreatorExtras, decideApplication, type CreatorExtras } from '../../../../lib/marketplace-api';
import { openReport } from '../../../../lib/moderation';

/** One creator's application: their whole profile, then Decline or Accept. Opened from Review and from the "applied" push. */
export default function ApplicantScreen() {
  const { creatorId } = useLocalSearchParams<{ creatorId: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id;

  const status = useReviewQueue((s) => s.status);
  const queueCompany = useReviewQueue((s) => s.companyId);
  const creator = useReviewQueue((s) => s.applicants.find((a) => a.creator_id === creatorId) ?? null);
  const photo = useReviewQueue((s) => s.avatars[creatorId ?? ''] ?? null);
  const load = useReviewQueue((s) => s.load);
  const [extras, setExtras] = useState<CreatorExtras | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  // From a push the queue may not be loaded yet.
  useFocusEffect(
    useCallback(() => {
      if (!companyId) return;
      const ready = useReviewQueue.getState().companyId === companyId && useReviewQueue.getState().status === 'ready';
      void load(companyId, { quiet: ready });
    }, [companyId, load]),
  );

  useEffect(() => {
    if (!creatorId) return;
    let off = false;
    void loadCreatorExtras(creatorId).then((e) => {
      if (!off) setExtras(e);
    });
    return () => {
      off = true;
    };
  }, [creatorId]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(admin)/(tabs)'));

  /** Leaves the lane at once; they come back and it says so if the server refuses. */
  const decide = (accept: boolean) => {
    const id = creator?.application_id;
    if (!creator || !id || busy) return;
    setBusy(true);
    const restore = useReviewQueue.getState().removeApplicant(id);
    const first = firstName(creator.full_name?.trim() || 'Creator');
    if (accept) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    leave();
    void decideApplication(id, accept)
      .then((decided) => {
        if (!accept) return toast.show(`Declined ${first}`);
        // Signed at apply: the yes takes them on. An older application still has the agreement to sign.
        toast.success(decided.status === 'accepted' ? `${first} is in` : 'Agreement sent');
        if (companyId) void load(companyId, { quiet: true });
      })
      .catch((e: unknown) => {
        restore();
        toast.error(`Could not save: ${e instanceof Error ? e.message : 'try again'}`);
      });
  };

  if (!creator) {
    const loading = !busy && (queueCompany !== companyId || status === 'idle' || status === 'loading');
    return (
      <Screen back>
        {loading ? (
          <Skeleton h={320} style={{ marginHorizontal: 20, marginTop: 12 }} />
        ) : busy ? null : (
          <LaneEmpty icon="group" title="No longer waiting" action="Open Review" onAction={leave} />
        )}
      </Screen>
    );
  }

  const name = creator.full_name?.trim() || 'Creator';
  return (
    <ApplicantProfile
      creator={creator}
      photo={photo}
      extras={extras}
      busy={busy}
      onDecide={decide}
      onReport={() => openReport({ kind: 'creator', targetId: creator.creator_id, block: { userId: creator.creator_id, label: name }, onBlocked: leave })}
    />
  );
}
