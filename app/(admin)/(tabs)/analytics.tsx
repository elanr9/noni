import { useLocalSearchParams, useRouter } from 'expo-router';

import { AnalyticsScreen } from '../../../components/admin/v2/analytics/AnalyticsScreen';
import { useV2Refresh } from '../../../components/admin/v2/posts/useV2Refresh';
import { useAuth } from '../../../lib/auth';
import { sendMessage } from '../../../lib/messages-api';

/** Home tab root: views by period, who is posting this week, creators, every live post. Refetches on focus and on pull. ?tab=posts opens on Posts. */
export default function AnalyticsTab() {
  const { profile } = useAuth();
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { refreshing, onRefresh, retry } = useV2Refresh(profile?.active_company_id);

  return (
    <AnalyticsScreen
      refreshing={refreshing}
      onRefresh={onRefresh}
      onRetry={retry}
      onSettings={() => router.push('/(admin)/settings')}
      onCreator={(id) => router.push({ pathname: '/(admin)/creator/[id]', params: { id } })}
      openTab={tab}
      onMessage={(creatorId) => router.push({ pathname: '/(admin)/chat/[creatorId]', params: { creatorId } })}
      onNudge={async (creatorId, body) => {
        if (!profile?.active_company_id) throw new Error('Not signed in');
        await sendMessage({ companyId: profile.active_company_id, creatorId, authorId: profile.id, body });
      }}
      onPost={(id) => router.push({ pathname: '/(admin)/brief-post/[id]', params: { id } })}
    />
  );
}
