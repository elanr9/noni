// The campaign's numbers as a grid of small pills, three across.
import { useState } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { CampaignFact } from '../../../lib/marketplace';
import { color } from '../../../theme/v2';
import { InstagramMark, TikTokMark } from '../../v2';

const GAP = 8;
const COLS = 3;

export function FactPills({ facts, platforms, style }: { facts: CampaignFact[]; platforms: string[]; style?: StyleProp<ViewStyle> }) {
  const [width, setWidth] = useState(0);
  const w = Math.floor((width - GAP * (COLS - 1)) / COLS);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, minHeight: 54 }, style]}>
      {width > 0
        ? facts.map((f) => (
            <View key={f.key} accessible accessibilityLabel={`${f.label}: ${f.value}`} style={{ width: w, height: 54, borderRadius: 12, backgroundColor: color.grey1, paddingHorizontal: 10, justifyContent: 'center', gap: 2 }}>
              <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 15, fontWeight: '500', color: color.grey4 }}>{f.label}</Text>
              {f.key === 'platforms' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 20 }}>
                  {platforms.includes('tiktok') ? <TikTokMark size={17} color={color.ink} /> : null}
                  {platforms.includes('instagram') ? <InstagramMark size={16} color={color.ink} /> : null}
                </View>
              ) : (
                <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] }}>{f.value}</Text>
              )}
            </View>
          ))
        : null}
    </View>
  );
}
