import { useLocalSearchParams, useRouter } from 'expo-router';

import { PayoutsScreen } from '../../components/creator/v2/PayoutsScreen';
import { Button } from '../../components/v2';
import { dialog } from '../../components/v2/Dialog';
import type { PayoutSummary } from '../../lib/payouts-api';
import { openReport } from '../../lib/moderation';
import type { WalletLedgerRow } from '../../lib/wallet-api';

// Dev only: Payouts. ?s=new (nothing yet), sent (link out, the default), ready (bank connected, with history),
// none (no campaign, bank to connect; &b=sent link out, &b=ready connected, &b=legal legal details missing). ?d=report or ?d=confirm opens the app's own sheet over it.
const wallet = (w: Partial<PayoutSummary['wallet']>) => ({ available_cents: 6000, pending_cents: 0, payout_ready: false, mercury_invite_sent_at: null, mercury_onboarding_url: null, ...w }) as PayoutSummary['wallet'];
const DAY = 86_400_000;
const ago = (n: number) => new Date(Date.now() - n * DAY).toISOString();

export default function Preview() {
  const router = useRouter();
  const { s = 'sent', d, b } = useLocalSearchParams<{ s?: string; d?: string; b?: string }>();
  const summary: PayoutSummary =
    s === 'ready'
      ? {
          wallet: wallet({ available_cents: 14250, pending_cents: 4000, payout_ready: true }),
          payouts: [
            { id: 'p1', amount_cents: 4000, status: 'processing', created_at: ago(1), completed_at: null },
            { id: 'p2', amount_cents: 12000, status: 'sent', created_at: ago(8), completed_at: ago(7) },
          ],
          paidCents: 12000,
        }
      : { wallet: wallet(s === 'sent' ? { mercury_invite_sent_at: new Date().toISOString() } : s === 'none' ? { available_cents: 0, payout_ready: b === 'ready', mercury_invite_sent_at: b === 'sent' ? new Date().toISOString() : null } : {}), payouts: [], paidCents: 0 };
  const ledger = (s === 'ready' ? [{ id: 'l1', amount_cents: 1000, kind: 'bounty_credit', note: null, created_at: ago(2) }] : []) as unknown as WalletLedgerRow[];
  return (
    <>
      <PayoutsScreen summary={summary} ledger={ledger} legalReady={s !== 'new' && b !== 'legal'} noCampaign={s === 'none'} onBank={() => undefined} onBack={() => router.back()} />
      {d ? (
        <Button
          pill
          label="Open"
          style={{ position: 'absolute', top: 60, right: 16 }}
          onPress={() =>
            d === 'report'
              ? openReport({ kind: 'listing', targetId: 'x', block: { companyId: 'x', label: 'Lumen Notes' } })
              : dialog.alert('Delete this slide?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive' }])
          }
        />
      ) : null}
    </>
  );
}
