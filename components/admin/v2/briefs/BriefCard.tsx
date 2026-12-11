import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { TYPE_META, type Brief } from '../../../../lib/brief-library';
import { fmt } from '../../../../lib/v2-format';
import { payLabel } from '../../../../lib/post-pay';
import { color, radius, tone as tones } from '../../../../theme/v2';
import { Card, Icon } from '../../../v2';
import { TypeTile } from './TypeTile';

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

/** Library row: 64 wide type column (tile 36 and the type in its tone), two-line title, how many posts were made from it and the views they got, chevron. */
/** What a post pays, as a small green pill: "$10". */
export function PayPill({ cents, on = false, small = false }: { cents: number; /** On a filled blue button. */ on?: boolean; small?: boolean }) {
  return (
    <View style={{ height: small ? 18 : 26, paddingHorizontal: small ? 7 : 10, borderRadius: radius.pill, backgroundColor: on ? 'rgba(255,255,255,0.24)' : color.greenTint, alignItems: 'center', justifyContent: 'center' }}>
      <Text allowFontScaling={false} style={{ fontSize: small ? 11.5 : 14, lineHeight: small ? 14 : 18, fontWeight: '800', color: on ? color.white : color.green, fontVariant: ['tabular-nums'] }}>{payLabel(cents)}</Text>
    </View>
  );
}

export function BriefCard({ b, onPress, words = [], used = 0, views = 0, pay = null }: { b: Brief; onPress: () => void; words?: string[]; used?: number; views?: number; /** Cents one post of this type pays. */ pay?: number | null }) {
  const m = TYPE_META[b.type] ?? TYPE_META['Talking Head'];
  return (
    <Card onPress={onPress} pad={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingBottom: 12, paddingLeft: 14, paddingRight: 12 }}>
      <View style={{ width: 64, alignItems: 'center', gap: 5 }}>
        <TypeTile type={b.type} size={36} />
        <Text allowFontScaling={false} style={{ fontSize: 10, lineHeight: 12, fontWeight: '700', color: tones[m.tone].fg, textAlign: 'center', width: 72, marginHorizontal: -4 }}>
          {b.type}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 20, fontWeight: '600', color: color.ink }}>
          {markWords(b.title, words)}
        </Text>
        {used > 0 ? (
          <Text numberOfLines={1} style={{ marginTop: 3, fontSize: 13, lineHeight: 18, fontWeight: '500', color: color.grey4, fontVariant: ['tabular-nums'] }}>
            {`Used ${used.toLocaleString('en-US')}x${views > 0 ? ` · ${fmt(views)} views` : ''}`}
          </Text>
        ) : null}
      </View>
      {pay ? <PayPill cents={pay} /> : null}
      <Icon name="chevron_right" size={22} color={color.grey3} />
    </Card>
  );
}
