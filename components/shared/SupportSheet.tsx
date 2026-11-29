// Contact support: one sheet, two ways to reach Noni. A row opens the mail or
// messages app with the first line written; if the phone has neither, the
// address is copied instead.
import * as Clipboard from 'expo-clipboard';
import { Text, View } from 'react-native';

import { SUPPORT_EMAIL, SUPPORT_PHONE_E164, SUPPORT_PHONE_SHOWN, openSupportEmail, openSupportText, useSupportSheet } from '../../lib/support';
import { color, radius, text } from '../../theme/v2';
import { Icon, Press, Sheet, type IconName } from '../v2';
import { toast } from '../v2/Toast';

function Way({ icon, label, value, onPress }: { icon: IconName; label: string; value: string; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${label} ${value}`} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 68, paddingHorizontal: 14, borderRadius: radius.card, backgroundColor: color.grey1 }}>
      <View style={{ width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={color.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={text.row}>{label}</Text>
        <Text numberOfLines={1} style={text.meta}>
          {value}
        </Text>
      </View>
      <Icon name="chevron_right" size={22} color={color.grey3} />
    </Press>
  );
}

export function SupportSheet() {
  const ask = useSupportSheet((s) => s.ask);
  const close = useSupportSheet((s) => s.close);

  const go = (open: () => Promise<void>, fallback: string) => {
    close();
    void open().catch(async () => {
      await Clipboard.setStringAsync(fallback).catch(() => undefined);
      toast.show(`Copied ${fallback}`);
    });
  };

  return (
    <Sheet open={ask !== null} onClose={close} title="Contact support">
      <View style={{ gap: 8 }}>
        <Way icon="mail" label="Email" value={SUPPORT_EMAIL} onPress={() => go(() => openSupportEmail(ask?.subject), SUPPORT_EMAIL)} />
        <Way icon="chat_bubble" label="Text" value={SUPPORT_PHONE_SHOWN} onPress={() => go(() => openSupportText(`Hi! I'm ${ask?.name ?? 'a Noni user'}, I have a question about Noni`), SUPPORT_PHONE_E164)} />
      </View>
    </Sheet>
  );
}
