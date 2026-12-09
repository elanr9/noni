import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';

import { EarningsScreen } from '../../../components/creator/v2/EarningsScreen';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { cashOut, loadPayoutSummaryAll, loadPersonBank, type PayoutSummary } from '../../../lib/payouts-api';
import { inCreatorFilter } from '../../../components/shared';
import { toast } from '../../../components/v2/Toast';
import { NoCompanyYet } from '../../../components/marketplace/NoCompanyYet';
import { useV2Data } from '../../../lib/v2-posts';

/** Earnings tab: the creator's wallet (cash out, connect bank) and their own views. */
export default function CreatorEarnings() {
  const router = useRouter();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id;
  const meId = profile?.id;
  const posts = useV2Data((s) => s.posts);
  const loaded = useV2Data((s) => s.loaded);
  const load = useV2Data((s) => s.load);
  const error = useV2Data((s) => s.error);
  const { creatorCompanies, creatorFilter, enterCompany, noCampaign } = useCompany();
  const ids = creatorCompanies.map((c) => c.companyId).filter((id) => inCreatorFilter(creatorFilter, id)).join(',');
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (companyId) void load(companyId);
  }, [companyId, load]);

  const refresh = useCallback(async (manual = false) => {
    if (!ids || !meId) return;
    try {
      const [s, person] = await Promise.all([loadPayoutSummaryAll(ids.split(','), meId), loadPersonBank(meId).catch(() => null)]);
      // The bank is the person's: once theirs is done, a company joined since reads as connected.
      setSummary(s && !s.wallet.payout_ready && person?.payout_ready ? { ...s, wallet: { ...s.wallet, payout_ready: true } } : s);
    } catch {
      // Keep what is on screen; a pull to refresh says it failed.
      if (manual) toast.error('Could not refresh your payouts', { label: 'Retry', onPress: () => void refresh(true) });
    } finally {
      setRefreshing(false);
    }
  }, [ids, meId]);

  // Every visit after the first refetches posts too, so new views and payouts show up.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      if (companyId) void load(companyId, true);
    }, [refresh, companyId, load]),
  );

  const mine = useMemo(() => posts.filter((p) => p.creatorId === meId && inCreatorFilter(creatorFilter, p.companyId)), [posts, meId, creatorFilter]);
  if (profile && noCampaign) return <NoCompanyYet />;
  return (
    <EarningsScreen
      posts={mine}
      loaded={loaded}
      summary={summary}
      refreshing={refreshing}
      failed={loaded && !!error && posts.length === 0}
      onRefresh={() => {
        setRefreshing(true);
        if (companyId) void load(companyId, true);
        void refresh(true);
      }}
      onPost={async (p) => {
        if (!p.assignmentId) return;
        if (p.companyId) await enterCompany(p.companyId);
        router.push(`/(creator)/posts/${p.assignmentId}`);
      }}
      onPayouts={() => router.push('/(creator)/payouts')}
      onBank={() => router.push('/(creator)/bank')}
      onCreate={() => router.push('/(creator)/create')}
      onCashOut={() => cashOut(ids.split(',').filter(Boolean))}
    />
  );
}
