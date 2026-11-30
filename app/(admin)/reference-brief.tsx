import { useLocalSearchParams } from 'expo-router';

import { ReferenceBriefScreen } from '../../components/admin/v2/referencebrief/ReferenceBriefScreen';
import { useAuth } from '../../lib/auth';

/** Add link, from the button at the top of the Briefs tab: a TikTok or Instagram post in, that post for this company out. `job` opens a run started earlier. */
export default function ReferenceBriefRoute() {
  const { session, profile } = useAuth();
  const { job } = useLocalSearchParams<{ job?: string }>();
  return <ReferenceBriefScreen jobId={typeof job === 'string' && job ? job : null} companyId={profile?.active_company_id ?? ''} userId={session?.user.id ?? null} briefsHref="/(admin)/(tabs)/briefs" />;
}
