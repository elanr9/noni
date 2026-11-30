// Payouts (behind the Earnings row): what may be paid out and when, the steps
// to a connected bank, and the history of payouts and credits. One bank setup
// covers every company the creator works with.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as WebBrowser from 'expo-web-browser';

import { checkPayoutSetup, payoutStatus, payoutStatusLabel, PayoutSetupError, startPayoutSetup, type PayoutSummary } from '../../../lib/payouts-api';
import { money, shortDate } from '../../../lib/v2-format';
import { ledgerKindLabel, type WalletLedgerRow } from '../../../lib/wallet-api';
import { color, editor, radius, shadow, space, text, tone as tones, type Tone } from '../../../theme/v2';
import { Button, Chip, Icon, Label, Press, Screen, Skeleton, type IconName } from '../../v2';
import { toast } from '../../v2/Toast';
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
  /** Not in a campaign yet: the bank step opens once they are. */
  noCampaign?: boolean;
  onCampaigns?: () => void;
  onBack: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Payouts run Sunday evenings: today on a Sunday, else the Sunday coming. */
export function nextPayoutLabel(now = new Date()): string {
  if (now.getDay() === 0) return 'Today';
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - now.getDay()));
  return `${WEEKDAYS[d.getDay()]}, ${shortDate(d)}`;
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, borderRadius: 12, backgroundColor: editor.w16, paddingVertical: 10, paddingHorizontal: 12 }}>
      <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.white, opacity: 0.85 }}>{label}</Text>
      <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}

const TILE = 48;

/** One step to a connected bank, drawn like the setup list: a picture, a title, one line, and what to do. */
function Step({ icon, tone, title, body, state, action, onPress, children }: {
  icon: IconName;
  tone: Tone;
  title: string;
  body: string;
  state: 'done' | 'next' | 'waiting' | 'locked';
  /** The word on the blue pill of the step to do now. */
  action?: string;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const t = tones[tone];
  const done = state === 'done';
  const locked = state === 'locked';
  return (
    <View style={{ marginBottom: space.cardGap, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${done ? 'done' : locked ? 'locked' : state === 'waiting' ? 'waiting' : 'to do'}`}
        disabled={done || locked || !onPress}
        onPress={onPress}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 }}
      >
        <View style={{ width: TILE, height: TILE, borderRadius: 14, backgroundColor: done ? color.greenTint : locked ? color.grey1 : t.tint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={done ? 'check' : icon} size={done ? 26 : 24} weight={done ? 700 : undefined} color={done ? color.green : locked ? color.grey3 : t.fg} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: locked || done ? color.grey4 : color.ink }}>{title}</Text>
          <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '500', color: locked ? color.grey3 : color.grey4 }}>{done ? 'Done' : body}</Text>
        </View>
        {done ? null : locked ? (
          <Icon name="lock" size={18} color={color.grey3} />
        ) : state === 'waiting' ? (
          <Icon name="mail" size={22} color={color.amber} />
        ) : action ? (
          <View style={{ height: 34, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: color.white }}>{action}</Text>
          </View>
        ) : null}
      </Press>
      {children ? <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 14 }}>{children}</View> : null}
    </View>
  );
}

function HistoryRow({ icon, tone, title, date, amount, chip, last }: { icon: IconName; tone: Tone; title: string; date: string; amount: string; chip?: ReactNode; last: boolean }) {
  const t = tones[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.grey1 }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={t.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={text.row}>{title}</Text>
        {date ? <Text style={text.meta}>{date}</Text> : null}
      </View>
      {chip}
      <Text style={[text.row, { fontWeight: '700', fontVariant: ['tabular-nums'], color: tone === 'green' && !chip ? color.green : color.ink }]}>{amount}</Text>
    </View>
  );
}

export function PayoutsScreen({ summary, ledger, failed = false, refreshing = false, onRefresh, legalReady = true, onLegal, noCampaign = false, onCampaigns, onBack }: PayoutsScreenProps) {
  const [busy, setBusy] = useState<'start' | 'check' | null>(null);
  const wallet = summary?.wallet;
  const ready = !!wallet?.payout_ready;
  const linkSent = !!wallet && !ready && (!!wallet.mercury_invite_sent_at || !!wallet.mercury_onboarding_url);

  // The bank connecting while this screen is open is felt in the hand; nothing jumps.
  const wasReady = useRef<boolean | null>(null);
  useEffect(() => {
    if (!summary) return;
    if (ready && wasReady.current === false) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    wasReady.current = ready;
  }, [summary, ready]);

  // Mercury emails the creator a secure link; the app starts it and confirms it.
  const start = async () => {
    setBusy('start');
    try {
      const { alreadySetUp } = await startPayoutSetup();
      toast.success(alreadySetUp ? 'Bank connected' : 'Link sent to your email');
      onRefresh?.();
    } catch (e) {
      const code = e instanceof PayoutSetupError ? e.code : null;
      if (code === 'legal_required' && onLegal) onLegal();
      else if (code === 'no_campaign' && onCampaigns) onCampaigns();
      else toast.error(e instanceof Error && e.message ? e.message : 'Could not start bank setup', { label: 'Retry', onPress: () => void start() });
    } finally {
      setBusy(null);
    }
  };
  const openLink = async () => {
    const url = wallet?.mercury_onboarding_url;
    if (!url) return void start();
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      toast.error('Could not open bank setup', { label: 'Retry', onPress: () => void openLink() });
    }
  };
  const check = async () => {
    setBusy('check');
    try {
      const res = await checkPayoutSetup();
      if (res.ready) toast.success('Bank connected');
      else toast.show(res.message);
      onRefresh?.();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not check your setup', { label: 'Retry', onPress: () => void check() });
    } finally {
      setBusy(null);
    }
  };

  const credits = ledger.filter((r) => r.amount_cents > 0 && !r.kind.startsWith('payout')).slice(0, 10);
  const payouts = summary?.payouts ?? [];
  const rows = payouts.length + credits.length;
  // The steps in order; the first one not done is the one to do now.
  const bankOpen = legalReady && !noCampaign;
  const stepsDone = (legalReady ? 1 : 0) + (noCampaign ? 0 : 1);

  return (
    <Screen back={onBack} title="Payouts">
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 24 }}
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
            <View style={{ borderRadius: radius.card, backgroundColor: color.blue, padding: 16, marginBottom: space.cardGap }}>
              <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.white, opacity: 0.85 }}>Payout allowed</Text>
              <Text style={{ fontSize: 48, lineHeight: 54, fontWeight: '800', letterSpacing: -1.5, color: color.white, fontVariant: ['tabular-nums'] }}>{money(summary.wallet.available_cents)}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                <HeroStat label="Next payout" value={nextPayoutLabel()} />
                <HeroStat label="On the way" value={money(summary.wallet.pending_cents)} />
                <HeroStat label="Paid out" value={money(summary.paidCents)} />
              </View>
            </View>

            {ready ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, marginBottom: space.cardGap, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}>
                <View style={{ width: TILE, height: TILE, borderRadius: 14, backgroundColor: color.greenTint, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="check" size={26} weight={700} color={color.green} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>Bank connected</Text>
                  <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '500', color: color.grey4 }}>Paid every Sunday</Text>
                </View>
                <Chip tone="green" label="Ready" style={{ alignSelf: 'center' }} />
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 8, marginLeft: 4 }}>
                  <Label>Get paid</Label>
                  <Chip small label={`${stepsDone} of 3`} />
                </View>
                <Step
                  icon="badge"
                  tone="amber"
                  title="Add legal details"
                  body="Asked once, so you can be paid"
                  state={legalReady ? 'done' : 'next'}
                  action="Start"
                  onPress={onLegal}
                />
                <Step
                  icon="storefront"
                  tone="blue"
                  title={noCampaign ? 'Apply for your first campaign' : 'Join a campaign'}
                  body="Pick a brand you like"
                  state={!noCampaign ? 'done' : legalReady ? 'next' : 'locked'}
                  action="Browse"
                  onPress={onCampaigns}
                />
                <Step
                  icon="payments"
                  tone="green"
                  title="Connect your bank"
                  body={linkSent ? 'Open the link in your email' : 'Where your pay is sent'}
                  state={!bankOpen ? 'locked' : linkSent ? 'waiting' : 'next'}
                  action={busy === 'start' ? 'Sending' : 'Start'}
                  onPress={busy || (linkSent && !wallet?.mercury_onboarding_url) ? undefined : () => void (linkSent ? openLink() : start())}
                >
                  {bankOpen && linkSent ? (
                    <>
                      <Button variant="quiet" label={busy === 'start' ? 'Sending' : 'Send again'} onPress={() => void start()} disabled={busy !== null} />
                      <Button label={busy === 'check' ? 'Checking' : 'I finished'} onPress={() => void check()} disabled={busy !== null} />
                    </>
                  ) : null}
                </Step>
              </>
            )}

            <Label style={{ marginTop: 8, marginBottom: 8, marginLeft: 4 }}>History</Label>
            {rows === 0 ? (
              <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}>
                <View style={{ width: TILE, height: TILE, borderRadius: 14, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="schedule" size={24} color={color.grey3} />
                </View>
                <Text style={[text.row, { color: color.grey4 }]}>No payouts yet</Text>
              </View>
            ) : (
              <View style={{ paddingVertical: 4, paddingHorizontal: 14, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}>
                {payouts.map((p, i) => {
                  const s = payoutStatus(p);
                  const at = p.completed_at ?? p.created_at;
                  return (
                    <HistoryRow
                      key={p.id}
                      icon="payments"
                      tone={s === 'paid' ? 'green' : s === 'failed' ? 'amber' : 'blue'}
                      title="Payout"
                      date={at ? shortDate(new Date(at)) : ''}
                      amount={money(p.amount_cents)}
                      chip={<Chip tone={s === 'paid' ? 'green' : s === 'failed' ? 'amber' : 'blue'} small label={payoutStatusLabel(s)} style={{ alignSelf: 'center' }} />}
                      last={i === rows - 1}
                    />
                  );
                })}
                {credits.map((r, i) => (
                  <HistoryRow
                    key={r.id}
                    icon="paid"
                    tone="green"
                    title={r.note?.trim() || ledgerKindLabel(r.kind)}
                    date={r.created_at ? shortDate(new Date(r.created_at)) : ''}
                    amount={`+${money(r.amount_cents)}`}
                    last={payouts.length + i === rows - 1}
                  />
                ))}
              </View>
            )}
          </Animated.View>
        )}
      </ScrollView>
    </Screen>
  );
}
