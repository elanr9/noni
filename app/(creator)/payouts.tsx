import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';

import { PayoutsScreen } from '../../components/creator/v2/PayoutsScreen';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { fetchMyCompanies } from '../../lib/companies-api';
import { loadLegalStatus } from '../../lib/legal';
import { carryPayoutSetup, loadBankSetup, loadPayoutSummaryAll, loadPersonBank, type PayoutSummary } from '../../lib/payouts-api';
import { listLedger, type CreatorWallet, type WalletLedgerRow } from '../../lib/wallet-api';

/** Nothing earned yet: what Payouts shows before a first campaign, with the bank setup as it stands. */
const noCampaignSummary = (ready: boolean, sentAt: string | null): PayoutSummary => ({
  wallet: { available_cents: 0, pending_cents: 0, payout_ready: ready, mercury_onboarding_url: null, mercury_invite_sent_at: sentAt } as CreatorWallet,
  payouts: [],
  paidCents: 0,
});

/** Payouts: the creator's own money across every company they create for, and one bank setup for all of them. */
export default function CreatorPayouts() {
  const router = useRouter();
  const { profile } = useAuth();
  const meId = profile?.id ?? null;
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [ledger, setLedger] = useState<WalletLedgerRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [legalReady, setLegalReady] = useState(true);
  const seq = useRef(0);
  const shown = useRef(false);
  /** No company they create for yet, read fresh each visit. */
  const [noCampaign, setNoCampaign] = useState(false);

  const load = useCallback(
    async (manual: boolean) => {
      if (!meId) return;
      const mine = ++seq.current;
      try {
        // Asked fresh, so a campaign joined a moment ago counts.
        const companyIds = (await fetchMyCompanies()).filter((c) => c.role === 'creator' || c.canCreate).map((c) => c.companyId);
        if (mine !== seq.current) return;
        if (companyIds.length === 0) {
          // The bank is the person's: it is set up before any campaign.
          const [bank, person] = await Promise.all([loadBankSetup(meId), loadPersonBank(meId)]);
          if (mine !== seq.current) return;
          setSummary(noCampaignSummary(bank === 'done', bank === 'in_review' ? (person?.mercury_invite_sent_at ?? new Date().toISOString()) : null));
          setLedger([]);
          setNoCampaign(true);
          setFailed(false);
          shown.current = true;
          return;
        }
        const read = () => Promise.all([loadPayoutSummaryAll(companyIds, meId), Promise.all(companyIds.map((id) => listLedger(id, meId)))]);
        let [[s, l], person] = await Promise.all([read(), loadPersonBank(meId).catch(() => null)]);
        // A bank set up before joining, or for one company, covers a company joined since.
        if (s && !s.wallet.payout_ready && (companyIds.length > 1 || person?.payout_ready) && (await carryPayoutSetup().catch(() => false))) [s, l] = await read();
        // The bank is the person's: once theirs is done, a company joined since reads as connected.
        if (s && !s.wallet.payout_ready && person?.payout_ready) s = { ...s, wallet: { ...s.wallet, payout_ready: true } };
        // A link sent before joining is still the one link.
        if (s && !s.wallet.payout_ready && !s.wallet.mercury_invite_sent_at && person && !person.payout_ready && person.mercury_invite_sent_at) {
          s = { ...s, wallet: { ...s.wallet, mercury_invite_sent_at: person.mercury_invite_sent_at } };
        }
        if (mine !== seq.current) return;
        setNoCampaign(false);
        setSummary(s);
        setLedger(l.flat().sort((x, y) => (y.created_at ?? '').localeCompare(x.created_at ?? '')));
        setFailed(false);
        shown.current = true;
      } catch {
        if (mine !== seq.current) return;
        // Nothing on screen yet: the error card with Retry. Otherwise keep the figures.
        if (!shown.current) setFailed(true);
        else if (manual) toast.error('Could not refresh your payouts', { label: 'Retry', onPress: () => void load(true) });
      } finally {
        if (mine === seq.current) setRefreshing(false);
      }
    },
    [meId],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
      void loadLegalStatus()
        .then((s) => setLegalReady(s.ready))
        .catch(() => undefined);
      return () => {
        seq.current += 1;
      };
    }, [load]),
  );

  return (
    <PayoutsScreen
      summary={summary}
      ledger={ledger}
      failed={failed}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        if (failed) setFailed(false);
        void load(true);
      }}
      legalReady={legalReady}
      onLegal={() => router.push('/(creator)/legal')}
      onBank={() => router.push('/(creator)/bank')}
      noCampaign={noCampaign}
      onBack={() => router.back()}
    />
  );
}
