import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { EarningsScreen } from '../../components/creator/v2/EarningsScreen';
import type { PayoutSummary } from '../../lib/payouts-api';
import { useV2Data } from '../../lib/v2-posts';

const SUMMARY: PayoutSummary = {
  wallet: { available_cents: 124000, pending_cents: 8000, payout_ready: true } as PayoutSummary['wallet'],
  payouts: [
    { id: 'p1', amount_cents: 40000, status: 'sent', completed_at: new Date(Date.now() - 3 * 864e5).toISOString(), created_at: null },
    { id: 'p2', amount_cents: 32000, status: 'sent', completed_at: new Date(Date.now() - 10 * 864e5).toISOString(), created_at: null },
  ],
  paidCents: 72000,
};

export default function Preview() {
  const router = useRouter();
  // ?new=1: a creator with no posts and no bank. ?bank=0: posts, no bank.
  const { new: fresh, bank } = useLocalSearchParams<{ new?: string; bank?: string }>();
  const all = useV2Data((s) => s.posts);
  const posts = useMemo(() => (fresh === '1' ? [] : all.filter((p) => p.creatorId === 'fab')), [all, fresh]);
  const loaded = useV2Data((s) => s.loaded);
  const summary: PayoutSummary = fresh === '1' ? { wallet: { available_cents: 0, pending_cents: 0, payout_ready: false } as PayoutSummary['wallet'], payouts: [], paidCents: 0 } : bank === '0' ? { ...SUMMARY, wallet: { ...SUMMARY.wallet, payout_ready: false } } : SUMMARY;
  return <EarningsScreen posts={posts} loaded={loaded} summary={summary} onPost={() => undefined} onPayouts={() => router.back()} onBank={() => undefined} onCreate={() => undefined} onCashOut={() => new Promise((r) => setTimeout(() => r(summary.wallet.available_cents), 900))} />;
}
