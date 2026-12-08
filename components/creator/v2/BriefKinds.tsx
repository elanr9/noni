// What the two kinds of brief are, shown once before a creator's first look at
// the list: Guided is filmed clip by clip with the words written, Outline is a
// title and notes to film their own way. One button, and the list is next.
import { Text, View } from 'react-native';

import { color, shadow, tone as tones, type Tone } from '../../../theme/v2';
import { Button, Icon, Screen, type IconName } from '../../v2';

const KINDS: { key: string; icon: IconName; tone: Tone; name: string; what: string }[] = [
  { key: 'guided', icon: 'format_list_numbered', tone: 'blue', name: 'Guided', what: 'Filmed clip by clip. The words are written for you' },
  { key: 'outline', icon: 'segment', tone: 'purple', name: 'Outline', what: 'A title and notes. Film it your way' },
];

export function BriefKinds({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  return (
    <Screen back={onBack} footer={<Button label="View briefs" onPress={onDone} />}>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 24 }}>
        <Text style={{ marginBottom: 20, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' }}>Two kinds of briefs</Text>
        {KINDS.map((k) => {
          const t = tones[k.tone];
          return (
            <View key={k.key} accessible accessibilityLabel={`${k.name}. ${k.what}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, marginBottom: 12, borderRadius: 24, backgroundColor: color.card, ...shadow.card }}>
              <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={k.icon} size={32} color={t.fg} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.4, color: color.ink }}>{k.name}</Text>
                <Text style={{ marginTop: 3, fontSize: 15, lineHeight: 20, fontWeight: '500', color: color.grey4 }}>{k.what}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </Screen>
  );
}
