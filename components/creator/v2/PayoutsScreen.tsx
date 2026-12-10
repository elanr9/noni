// Payouts (behind the Earnings row), built like a wallet: the money that is
// theirs, big, with when it lands; one button to connect a bank while there is
// none; then every payout and credit. Steps that are done are never shown, and
// connecting a bank is its own short flow (BankSetupScreen). One bank covers
// every company the creator works with.
import { useEffect, useRef, type ReactNode } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn } from 'react-native-reanimated';

import { bankOffered, payoutStatus, payoutStatusLabel, type PayoutSummary } from '../../../lib/payouts-api';
import { money, shortDate } from '../../../lib/v2-format';
import { ledgerKindLabel, type WalletLedgerRow } from '../../../lib/wallet-api';
import { color, radius } from '../../../theme/v2';
import { Icon, Press, Screen, Skeleton, type IconName } from '../../v2';
import { LoadError } from './LoadError';

export interface PayoutsScreenProps {
  summary: PayoutSummary | null;
  ledger: WalletLedgerRow[];
  /** The first load failed: Retry in place of the skeleton. */
  failed?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Legal details are on file (migration 181). Payout setup waits for them. */
  legalReady?: boolean;
  onLegal?: () => void;
  /** Not in a campaign yet. Kept for callers; the screen reads the same either way. */
  noCampaign?: boolean;
  /** Opens the bank setup flow. */
  onBank?: () => void;
  onBack: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Payouts run Sunday evenings: today on a Sunday, else the Sunday coming. */
export function nextPayoutLabel(now = new Date()): string {
  if (now.getDay() === 0) return 'Today';
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - now.getDay()));
  return `${WEEKDAYS[d.getDay()]}, ${shortDate(d)}`;
}

/** One figure beside another under the balance. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, borderRadius: 20, backgroundColor: color.grey1, paddingVertical: 16, paddingHorizontal: 18, gap: 4 }}>
      <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: color.grey4 }}>{label}</Text>
      <Text numberOfLines={1} style={{ fontSize: 24, lineHeight: 29, fontWeight: '800', letterSpacing: -0.6, color: color.ink, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}

/** One payout or credit: what it was and when on the left, the amount on the right, its state under the amount when it is not simply paid. */
function HistoryRow({ icon, title, date, amount, state, good, last }: { icon: IconName; title: string; date: string; amount: string; state?: ReactNode; good?: boolean; last: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.grey1 }}>
      <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={color.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>{title}</Text>
        {date ? <Text style={{ fontSize: 14, fontWeight: '500', color: color.grey4 }}>{date}</Text> : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', letterSpacing: -0.2, color: good ? color.green : color.ink, fontVariant: ['tabular-nums'] }}>{amount}</Text>
        {state}
      </View>
    </View>
  );
}

export function PayoutsScreen({ summary, ledger, failed = false, refreshing = false, onRefresh, legalReady = true, onLegal, onBank, onBack }: PayoutsScreenProps) {
  const wallet = summary?.wallet;
  const ready = !!wallet?.payout_ready;
  const linkSent = !!wallet && !ready && !!wallet.mercury_invite_sent_at;

  // The bank connecting while this screen is open is felt in the hand; nothing jumps.
  const wasReady = useRef<boolean | null>(null);
  useEffect(() => {
    if (!summary) return;
    if (ready && wasReady.current === false) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    wasReady.current = ready;
  }, [summary, ready]);

  const credits = ledger.filter((r) => r.amount_cents > 0 && !r.kind.startsWith('payout')).slice(0, 10);
  const payouts = summary?.payouts ?? [];
  const rows = payouts.length + credits.length;
  // One thing to do while there is no bank: legal details first when they are missing, else straight into the bank flow.
  const connect = legalReady ? onBank : onLegal;

  return (
    <Screen back={onBack} title="Payouts" white>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 4, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={!!onRefresh}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} /> : undefined}
      >
        {!summary && failed ? (
          <LoadError title="Could not load your payouts" onRetry={() => onRefresh?.()} retrying={refreshing} />
        ) : !summary ? (
          <>
            <Skeleton h={168} />
            <Skeleton h={76} />
            <Skeleton h={76} />
          </>
        ) : (
          <Animated.View entering={FadeIn.duration(220)}>
            <View style={{ alignItems: 'center', paddingTop: 20, paddingBottom: 28 }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: color.grey4 }}>Ready to pay out</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 4, fontSize: 72, lineHeight: 80, fontWeight: '800', letterSpacing: -3, color: color.ink, fontVariant: ['tabular-nums'] }}>{money(summary.wallet.available_cents)}</Text>
              <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: ready ? color.greenTint : color.grey1 }}>
                <Icon name={ready ? 'check_circle' : 'schedule'} size={18} color={ready ? color.green : color.grey4} />
                <Text style={{ fontSize: 15, fontWeight: '700', letterSpacing: -0.2, color: ready ? color.green : color.grey4 }}>{`Next payout ${nextPayoutLabel()}`}</Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Stat label="On the way" value={money(summary.wallet.pending_cents)} />
              <Stat label="Paid out" value={money(summary.paidCents)} />
            </View>

            {ready ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, height: 72, marginTop: 10, paddingHorizontal: 18, borderRadius: 20, backgroundColor: color.grey1 }}>
                <Icon name="account_balance" size={26} color={color.ink} />
                <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>Bank connected</Text>
                <Icon name="check_circle" size={24} color={color.green} />
              </View>
            ) : !bankOffered(linkSent, summary.wallet.available_cents) ? null : (
              <Press accessibilityRole="button" accessibilityLabel={linkSent ? 'Finish bank setup' : 'Connect your bank'} onPress={connect} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 60, marginTop: 14, borderRadius: 20, backgroundColor: color.blue }}>
                <Icon name="account_balance" size={22} color={color.white} />
                <Text style={{ fontSize: 18, fontWeight: '700', letterSpacing: -0.3, color: color.white }}>{linkSent ? 'Finish bank setup' : 'Connect your bank'}</Text>
              </Press>
            )}

            {rows > 0 ? (
              <>
                <Text style={{ marginTop: 32, marginBottom: 4, fontSize: 22, fontWeight: '800', letterSpacing: -0.5, color: color.ink }}>History</Text>
                {payouts.map((p, i) => {
                  const s = payoutStatus(p);
                  const at = p.completed_at ?? p.created_at;
                  return (
                    <HistoryRow
                      key={p.id}
                      icon="account_balance"
                      title="Payout"
                      date={at ? shortDate(new Date(at)) : ''}
                      amount={money(p.amount_cents)}
                      state={s === 'paid' ? undefined : <Text style={{ fontSize: 13, fontWeight: '700', color: s === 'failed' ? color.amber : color.blueDeep }}>{payoutStatusLabel(s)}</Text>}
                      last={i === rows - 1}
                    />
                  );
                })}
                {credits.map((r, i) => (
                  <HistoryRow key={r.id} icon="paid" title={r.note?.trim() || ledgerKindLabel(r.kind)} date={r.created_at ? shortDate(new Date(r.created_at)) : ''} amount={`+${money(r.amount_cents)}`} good last={payouts.length + i === rows - 1} />
                ))}
              </>
            ) : null}
          </Animated.View>
        )}
      </ScrollView>
    </Screen>
  );
}
