// Where a slide's photo comes from: the camera roll (the phone's own picker,
// so no access is asked for), or a photo this creator has used on a slideshow
// before, one tap each.
import { Image, Text, View, useWindowDimensions } from 'react-native';

import type { PickedPhoto } from '../../../../lib/submissions';
import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, Press, Sheet } from '../../../v2';

const GAP = 6;
const COLS = 3;

export function PhotoSheet({ open, used, onClose, onRoll, onPick }: { open: boolean; used: PickedPhoto[]; onClose: () => void; onRoll: () => void; onPick: (p: PickedPhoto) => void }) {
  const { width, height } = useWindowDimensions();
  const tile = Math.floor((Math.min(width, 560) - 40 - GAP * (COLS - 1)) / COLS);
  const tall = Math.round((tile * 4) / 3);
  return (
    <Sheet open={open} onClose={onClose} title="Add image">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, minHeight: Math.min(height * 0.5, tall * 2 + GAP) }}>
        <Press accessibilityRole="button" accessibilityLabel="Camera roll" onPress={onRoll} style={{ width: tile, height: tall, borderRadius: radius.thumb, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <Icon name="photo_library" size={28} color={color.blueDeep} />
          <Text allowFontScaling={false} style={{ fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: color.blueDeep }}>Camera roll</Text>
        </Press>
        {used.map((p) => (
          <Press key={p.uri} accessibilityRole="button" accessibilityLabel="Photo used before" onPress={() => onPick(p)} style={{ width: tile, height: tall, borderRadius: radius.thumb, overflow: 'hidden', backgroundColor: color.grey2, ...shadow.card }}>
            <Image source={{ uri: p.uri }} resizeMode="cover" style={{ width: tile, height: tall }} />
          </Press>
        ))}
      </View>
    </Sheet>
  );
}
