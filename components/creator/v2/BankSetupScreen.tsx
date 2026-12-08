// Connecting a bank, as one short flow on the question kit. Opening it starts
// the setup straight away: Mercury's secure link is sent to the creator's
// email (the link is only ever emailed, never handed to the app), the page
// says to check it, and the moment they come back with the form done the app
// sees it and closes on "Bank connected!". One bank covers every company.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { PayoutSetupError, type BankSetup } from '../../../lib/payouts-api';
import { color, radius } from '../../../theme/v2';
import { Celebration } from '../../admin/v2/newbrief/Celebration';
import { Icon, Press, type IconName } from '../../v2';
import { FlowScreen } from './flow/kit';

export interface BankSetupScreenProps {
  /** Where the setup stands as the screen opens. */
  initial: BankSetup;
  /** The address the link goes to. */
  email?: string | null;
  onStart: () => Promise<{ alreadySetUp: boolean }>;
  onCheck: () => Promise<{ ready: boolean; message: string }>;
  /** The server says the ID check is not passed: it comes first. */
  onLegal: () => void;
  onDone: () => void;
  onBack: () => void;
  /** The ID check came first in this visit: where the bank's pages sit on the same bar. */
  at?: number;
  total?: number;
}

type Phase = 'sending' | 'sent' | 'failed' | 'done';

/** What the waiting page promises. Both are true of how pay works: the form is Mercury's, and payouts run on Sundays. */
const PROMISES: { icon: IconName; line: string }[] = [
  { icon: 'lock', line: 'Bank details stay with Mercury' },
  { icon: 'payments', line: 'Paid every Sunday' },
];

export function BankSetupScreen({ initial, email, onStart, onCheck, onLegal, onDone, onBack, at, total }: BankSetupScreenProps) {
  const [phase, setPhase] = useState<Phase>(initial === 'done' ? 'done' : initial === 'in_review' ? 'sent' : 'sending');
  const [busy, setBusy] = useState<'send' | 'check' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What the last check said when the form is not finished yet.
  const [note, setNote] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const finish = useCallback(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setPhase('done');
  }, []);

  const send = useCallback(
    async (again: boolean) => {
      setError(null);
      setNote(null);
      if (again) setBusy('send');
      else setPhase('sending');
      try {
        const res = await onStart();
        if (!live.current) return;
        if (res.alreadySetUp) finish();
        else {
          setPhase('sent');
          if (again) setNote('Sent again');
        }
      } catch (e) {
        if (!live.current) return;
        if (e instanceof PayoutSetupError && e.code === 'legal_required') return onLegal();
        setError(e instanceof Error && e.message ? e.message : 'Could not start bank setup');
        if (!again) setPhase('failed');
      } finally {
        if (live.current) setBusy(null);
      }
    },
    [onStart, onLegal, finish],
  );

  /** Asks whether the form is done. Quiet when the app asks by itself on the way back in. */
  const check = useCallback(
    async (quiet: boolean) => {
      if (!quiet) {
        setBusy('check');
        setError(null);
        setNote(null);
      }
      try {
        const res = await onCheck();
        if (!live.current) return;
        if (res.ready) finish();
        else if (!quiet) setNote(res.message);
      } catch (e) {
        if (live.current && !quiet) setError(e instanceof Error && e.message ? e.message : 'Could not check your setup');
      } finally {
        if (live.current && !quiet) setBusy(null);
      }
    },
    [onCheck, finish],
  );

  // Opening it is the start: nothing to tap first.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const t = setTimeout(() => {
      if (initial === 'todo') void send(false);
      else if (initial === 'in_review') void check(true);
    }, 0);
    return () => clearTimeout(t);
  }, [initial, send, check]);

  // Back from the email with the form done: the app notices without being asked.
  useEffect(() => {
    if (phase !== 'sent') return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void check(true);
    });
    return () => sub.remove();
  }, [phase, check]);

  if (phase === 'done') return <Celebration big title="Bank connected!" sub="" action={{ label: 'Done', onPress: onDone }} />;

  const openMail = () => void Linking.openURL(Platform.OS === 'ios' ? 'message://' : 'mailto:').catch(() => undefined);
  const hero = (icon: IconName) => (
    <View style={{ width: 132, height: 132, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={66} color={color.white} />
    </View>
  );

  if (phase === 'sending') {
    return (
      <FlowScreen step="sending" at={at} total={total} onBack={onBack} hero={hero('account_balance')} title="Sending your secure link" cta={{ label: 'Open Mail', onPress: openMail, off: true }}>
        <View style={{ alignItems: 'center', paddingTop: 8 }}>
          <ActivityIndicator size="large" color={color.blue} />
        </View>
      </FlowScreen>
    );
  }

  if (phase === 'failed') {
    return <FlowScreen step="failed" at={at} total={total} onBack={onBack} hero={hero('account_balance')} title="Bank setup did not start" error={error} cta={{ label: 'Try again', onPress: () => void send(false) }} />;
  }

  return (
    <FlowScreen step="sent" at={at} total={total} onBack={onBack} hero={hero('mail')} title="Check your email" sub={email ? `Your secure link is at ${email}` : 'Your secure link is in your inbox'} error={error} cta={{ label: 'Open Mail', onPress: openMail }}>
      <View style={{ alignSelf: 'center', gap: 18, marginTop: 4 }}>
        {PROMISES.map((p) => (
          <View key={p.line} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Icon name={p.icon} size={26} color={color.blue} />
            <Text style={{ flexShrink: 1, fontSize: 18, fontWeight: '600', letterSpacing: -0.2, color: color.ink }}>{p.line}</Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 32 }}>
        <Quiet label={busy === 'check' ? 'Checking' : 'I finished'} onPress={() => void check(false)} disabled={busy !== null} />
        <Quiet label={busy === 'send' ? 'Sending' : 'Send again'} onPress={() => void send(true)} disabled={busy !== null} />
      </View>
      {note ? <Text style={{ marginTop: 14, textAlign: 'center', fontSize: 15, fontWeight: '600', color: color.grey4 }}>{note}</Text> : null}
    </FlowScreen>
  );
}

/** A second thing to do on the page: a soft grey word, never competing with the button. */
function Quiet({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={{ height: 48, paddingHorizontal: 22, borderRadius: radius.pill, backgroundColor: color.grey1, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 16, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>{label}</Text>
    </Press>
  );
}
