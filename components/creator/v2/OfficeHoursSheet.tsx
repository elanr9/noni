// Request office hours: a creator asks a campaign manager for a call. They tap
// who, the days and the times of day that work, say what the call is for, and
// it goes to that manager as a message in their private chat, where the two
// settle the exact time.
import { useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { addDays, DAY_NAMES, MONTHS_SHORT, today } from '../../../lib/v2-format';
import { color, radius } from '../../../theme/v2';
import { Button, Label, Press, Sheet } from '../../v2';

export type OfficeHoursManager = { id: string; name: string; companyId: string; chatId: string };

const TIMES = ['Morning', 'Afternoon', 'Evening'] as const;
/** The next weekdays on offer. */
const DAYS = 5;

function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={{ height: 40, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: on ? color.blue : color.grey1 }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: on ? '700' : '600', color: on ? color.white : color.ink }}>{label}</Text>
    </Press>
  );
}

/** The message a request becomes. */
export function officeHoursMessage(days: string[], times: string[], reason: string): string {
  return `Office hours request\nWhen: ${days.join(', ')} · ${times.join(', ')}\nReason: ${reason.trim()}`;
}

export function OfficeHoursSheet({ open, onClose, managers, onSend }: { open: boolean; onClose: () => void; managers: OfficeHoursManager[]; onSend: (to: OfficeHoursManager, body: string) => Promise<void> }) {
  const [who, setWho] = useState<string | null>(null);
  const [days, setDays] = useState<string[]>([]);
  const [times, setTimes] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  // Each opening starts empty.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setWho(null);
      setDays([]);
      setTimes([]);
      setReason('');
    }
  }

  const options = useMemo(() => {
    const out: string[] = [];
    for (let i = 1; out.length < DAYS; i++) {
      const d = addDays(today(), i);
      if (d.getDay() !== 0 && d.getDay() !== 6) out.push(`${DAY_NAMES[d.getDay()].slice(0, 3)} ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const to = managers.find((m) => m.chatId === who) ?? (managers.length === 1 ? managers[0] : null);
  const flip = (list: string[], set: (next: string[]) => void, all: readonly string[], v: string) => set(all.filter((x) => (x === v ? !list.includes(v) : list.includes(x))));
  const ready = !!to && days.length > 0 && times.length > 0 && /\S/.test(reason);

  const send = async () => {
    if (!to || !ready || sending) return;
    setSending(true);
    try {
      await onSend(to, officeHoursMessage(days, times, reason));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={() => (sending ? undefined : onClose())} title="Request office hours" footer={<Button label={sending ? 'Sending' : 'Send request'} icon={sending ? undefined : 'send'} disabled={!ready || sending} onPress={() => void send()} />}>
      {managers.length > 1 ? (
        <>
          <Label style={{ marginBottom: 8 }}>With</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            {managers.map((m) => (
              <Pill key={m.chatId} label={m.name.split(' ')[0]} on={to?.chatId === m.chatId} onPress={() => setWho(m.chatId)} />
            ))}
          </View>
        </>
      ) : null}
      <Label style={{ marginBottom: 8 }}>Days</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        {options.map((d) => (
          <Pill key={d} label={d} on={days.includes(d)} onPress={() => flip(days, setDays, options, d)} />
        ))}
      </View>
      <Label style={{ marginBottom: 8 }}>Time</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        {TIMES.map((t) => (
          <Pill key={t} label={t} on={times.includes(t)} onPress={() => flip(times, setTimes, TIMES, t)} />
        ))}
      </View>
      <TextInput
        value={reason}
        onChangeText={setReason}
        placeholder="Reason for the call"
        placeholderTextColor={color.grey3}
        multiline
        accessibilityLabel="Reason for the call"
        style={{ minHeight: 76, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, borderRadius: radius.card, backgroundColor: color.grey1, fontSize: 16, lineHeight: 21, color: color.ink, textAlignVertical: 'top' }}
      />
    </Sheet>
  );
}
