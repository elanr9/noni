// Bank (Settings) once a bank is connected: it says so, and Change bank sends
// a fresh secure link after one confirm. One bank covers every campaign.
import { useState } from 'react';
import { Text, View } from 'react-native';

import { color, radius, text } from '../../../../theme/v2';
import { Button, Icon, Press, Sheet, type IconName } from '../../../v2';
import { FlowScreen } from '../flow/kit';

export interface BankConnectedProps {
  /** Starts the change. Resolves once the new link is out; throws with words for the creator when it could not start. */
  onChange: () => Promise<void>;
  onDone: () => void;
  /** Dev preview: the confirm sheet starts open. */
  startConfirm?: boolean;
}

const LINES: { icon: IconName; line: string }[] = [
  { icon: 'lock', line: 'Bank details stay with Mercury' },
  { icon: 'payments', line: 'Paid every Sunday' },
];

export function BankConnected({ onChange, onDone, startConfirm = false }: BankConnectedProps) {
  const [confirm, setConfirm] = useState(startConfirm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onChange();
      setConfirm(false);
    } catch (e) {
      setConfirm(false);
      setError(e instanceof Error && e.message ? e.message : 'Could not change your bank');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <FlowScreen
        step="connected"
        onBack={onDone}
        hero={
          <View style={{ width: 132, height: 132, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="account_balance" size={66} color={color.white} />
          </View>
        }
        title="Bank connected"
        error={error}
        cta={{ label: 'Done', onPress: onDone }}
      >
        <View style={{ alignSelf: 'center', gap: 18, marginTop: 4 }}>
          {LINES.map((p) => (
            <View key={p.line} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Icon name={p.icon} size={26} color={color.blue} />
              <Text style={{ flexShrink: 1, fontSize: 18, fontWeight: '600', letterSpacing: -0.2, color: color.ink }}>{p.line}</Text>
            </View>
          ))}
        </View>
        <Press accessibilityRole="button" accessibilityLabel="Change bank" onPress={() => setConfirm(true)} style={{ alignSelf: 'center', height: 48, marginTop: 32, paddingHorizontal: 22, borderRadius: radius.pill, backgroundColor: color.grey1, justifyContent: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>Change bank</Text>
        </Press>
      </FlowScreen>

      <Sheet
        open={confirm}
        onClose={busy ? () => undefined : () => setConfirm(false)}
        title="Change your bank?"
        footer={
          <>
            <Button variant="quiet" label="Keep it" disabled={busy} onPress={() => setConfirm(false)} />
            <Button label={busy ? 'Sending' : 'Change bank'} disabled={busy} onPress={() => void change()} />
          </>
        }
      >
        <Text style={[text.body, { color: color.grey4 }]}>A new secure link goes to your email. Payouts wait until the new bank is connected.</Text>
      </Sheet>
    </>
  );
}
