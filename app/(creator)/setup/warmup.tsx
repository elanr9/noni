// Warm up the new accounts: the guide, then a 48 hour warm up (start_warmup,
// migration 214) with reminders through the day. Send your accounts (setup/submit)
// opens when it ends.
import { useRouter } from 'expo-router';

import { WarmupGuide } from '../../../components/creator/v2/campaign/WarmupGuide';
import { tap } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { useCompanyNiche } from '../../../lib/company-copy-api';
import { finishStepLocally, markWarmupTutorialSeen, refreshSetupState, startWarmup } from '../../../lib/setup';

export default function WarmupScreen() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const company = useCompanyNiche();

  // Closes at once; the save and the path's refresh run behind it, and only a failure says anything.
  const save = async (meId: string, companyId: string): Promise<void> => {
    // The path shows the 48 hours running the moment this screen closes; the server's clock replaces this one.
    const local = finishStepLocally(companyId, meId, { warmed: 'in_review', warmupEndsAt: new Date(Date.now() + 48 * 3600_000).toISOString() });
    try {
      await startWarmup(companyId);
      local.settle();
      void markWarmupTutorialSeen(meId).catch(() => undefined);
      await Promise.all([refreshProfile(), refreshSetupState(companyId, meId)]);
    } catch {
      local.settle();
      void refreshSetupState(companyId, meId).catch(() => undefined);
      toast.error('Could not start the warm up. Try again.', { label: 'Retry', onPress: () => void save(meId, companyId) });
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
