// Warm up the new accounts: the guide with this company's searches. The proof
// (a screen recording of each feed) is the next step: see setup/submit.
import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';

import { WarmupGuide } from '../../../components/creator/v2/campaign/WarmupGuide';
import { tap } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { useCompanyNiche } from '../../../lib/company-copy-api';
import { markAccountsWarmed, markWarmupTutorialSeen, refreshSetupState } from '../../../lib/setup';

export default function WarmupScreen() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const company = useCompanyNiche();
  const [busy, setBusy] = useState(false);

  const done = async () => {
    const companyId = profile?.active_company_id;
    if (!profile || !companyId || busy) return;
    setBusy(true);
    try {
      await markAccountsWarmed(profile.id, companyId);
      void markWarmupTutorialSeen(profile.id).catch(() => undefined);
      await Promise.all([refreshProfile(), refreshSetupState(companyId, profile.id)]);
      tap();
      router.back();
    } catch {
      toast.error('Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <WarmupGuide
      niche={company.niche}
      phrases={company.searchPhrases}
      onCopy={(value) => {
        tap();
        void Clipboard.setStringAsync(value).then(() => toast.success('Copied'));
      }}
      onBack={() => router.back()}
      onDone={() => void done()}
      busy={busy}
    />
  );
}
