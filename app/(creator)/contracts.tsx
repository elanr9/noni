// Contracts (Settings): every agreement the creator signed, for any campaign.
import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';

import { ContractsView } from '../../components/creator/v2/settings/ContractsView';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company-context';
import { listMyContracts, type MyContract } from '../../lib/contracts-api';

export default function CreatorContracts() {
  const router = useRouter();
  const { profile } = useAuth();
  const { companies } = useCompany();
  const meId = profile?.id ?? null;
  const [contracts, setContracts] = useState<MyContract[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!meId) return;
    setFailed(false);
    try {
      setContracts(await listMyContracts(meId));
    } catch {
      setFailed(true);
    }
  }, [meId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return <ContractsView contracts={contracts} logos={Object.fromEntries(companies.map((c) => [c.companyId, c.logoPath]))} failed={failed} onRetry={() => void load()} onBack={() => router.back()} />;
}
