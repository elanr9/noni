import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { TYPE_META, type Brief } from '../../../../lib/brief-library';
import { fmt } from '../../../../lib/v2-format';
import { payLabel } from '../../../../lib/post-pay';
import { color, tone as tones } from '../../../../theme/v2';
import { Card, Icon } from '../../../v2';

/** Title with the searched words marked in blue tint. */
export function markWords(text: string, words: string[]): ReactNode {
  if (!words.length) return text;
  // One capture group: split puts every match at an odd index. (A global
  // regex's .test() keeps lastIndex between calls, so it can't be reused.)
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'i');
  return text.split(re).map((part, i) =>
    part && i % 2 === 1 ? (
      <Text key={i} style={{ backgroundColor: color.blueTint, color: color.blueDeep }}>
        {part}
      </Text>
    ) : (
      <Text key={i}>{part}</Text>
    ),
  );
}

/** Library row: the type's icon tile, a two-line title over one grey line (type, posts made from it, their views), and what a post pays as plain green figures. */
export function BriefCard({ b, onPress, words = [], used = 0, views = 0, pay = null }: { b: Brief; onPress: () => void; words?: string[]; used?: number; views?: number; /** Cents one post of this type pays. */ pay?: number | null }) {
  const m = TYPE_META[b.type] ?? TYPE_META['Talking Head'];
  const t = tones[m.tone];
  const meta = [b.type === 'Greenscreen' ? 'Green Screen' : b.type, used > 0 ? `Used ${used.toLocaleString('en-US')}x` : null, used > 0 && views > 0 ? `${fmt(views)} views` : null].filter(Boolean).join(' · ');
  return (
    <Card onPress={onPress} pad={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, paddingRight: 18, borderRadius: 20 }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={m.icon} size={22} color={t.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -0.2, color: color.ink }}>
          {markWords(b.title, words)}
        </Text>
        <Text numberOfLines={1} style={{ marginTop: 2, fontSize: 13, lineHeight: 18, fontWeight: '500', color: color.grey4, fontVariant: ['tabular-nums'] }}>
          {meta}
        </Text>
      </View>
      {pay ? (
        <Text allowFontScaling={false} style={{ fontSize: 16, lineHeight: 21, fontWeight: '700', letterSpacing: -0.2, color: color.green, fontVariant: ['tabular-nums'] }}>
          {payLabel(pay)}
        </Text>
      ) : null}
    </Card>
  );
}
