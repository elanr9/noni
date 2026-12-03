// A linked account's profile photo with its platform's badge on the corner;
// the platform's own mark until there is a photo.
import { useState } from 'react';
import { Image, View } from 'react-native';

import { color, radius } from '../../../../theme/v2';
import { PlatformBadge } from './PlatformBadge';

export function AccountPhoto({ platform, avatar }: { platform: 'tiktok' | 'instagram'; avatar: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!avatar || broken) return <PlatformBadge platform={platform} size={52} />;
  return (
    <View style={{ width: 52, height: 52 }}>
      <Image source={{ uri: avatar }} onError={() => setBroken(true)} style={{ width: 52, height: 52, borderRadius: radius.pill, backgroundColor: color.grey1 }} />
      <View style={{ position: 'absolute', right: -8, bottom: -6, borderRadius: radius.pill, borderWidth: 2.5, borderColor: color.card }}>
        <PlatformBadge platform={platform} size={26} />
      </View>
    </View>
  );
}
