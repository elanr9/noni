// Warm up the new accounts: the guide with this company's searches. The proof
// (a screen recording of each feed) is the next step: see setup/submit.
import { useRouter } from 'expo-router';

import { WarmupGuide } from '../../../components/creator/v2/campaign/WarmupGuide';
import { tap } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { useCompanyNiche } from '../../../lib/company-copy-api';
import { finishStepLocally, markAccountsWarmed, markWarmupTutorialSeen, refreshSetupState } from '../../../lib/setup';

export default function WarmupScreen() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const company = useCompanyNiche();

  // Closes at once; the save and the path's refresh run behind it, and only a failure says anything.
  const save = async (meId: string, companyId: string): Promise<void> => {
    // The path shows Warm them up ticked the moment this screen closes.
    const local = finishStepLocally(companyId, meId, { warmed: 'done' });
    try {
      await markAccountsWarmed(meId, companyId);
      local.settle();
      void markWarmupTutorialSeen(meId).catch(() => undefined);
      await Promise.all([refreshProfile(), refreshSetupState(companyId, meId)]);
    } catch {
      local.settle();
      void refreshSetupState(companyId, meId).catch(() => undefined);
      toast.error('Could not save that. Try again.', { label: 'Retry', onPress: () => void save(meId, companyId) });
    }
  };

  const done = () => {
    const companyId = profile?.active_company_id;
    if (!profile || !companyId) return;
    tap();
    void save(profile.id, companyId);
    router.back();
  };

  return (
    <WarmupGuide
      niche={company.niche}
      onBack={() => router.back()}
      onDone={done}
    />
  );
}
