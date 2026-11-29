// One of the creator's best videos: its thumbnail when the platform gives one
// (YouTube, TikTok), the platform's colour otherwise, the platform mark in the
// corner. With onRemove it carries a close disc (the editor).
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { videoPlatform, videoThumb } from '../../../../lib/video-thumb';
import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';
import { PlatformBadge } from '../setup/PlatformBadge';

export const YOUTUBE_RED = '#FF0000';

export function VideoTile({ url, ratio = 9 / 16, onPress, onRemove }: { url: string; ratio?: number; onPress?: () => void; onRemove?: () => void }) {
  const [thumb, setThumb] = useState<string | null>(null);
  const platform = videoPlatform(url);
  useEffect(() => {
    let off = false;
    void videoThumb(url).then((t) => {
      if (!off) setThumb(t);
    });
    return () => {
      off = true;
    };
  }, [url]);

  const body = (
    <>
      {/* YouTube frames come letterboxed: a third larger crops the black bars away. */}
      {thumb ? <Image source={{ uri: thumb }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, transform: [{ scale: platform === 'youtube' ? 4 / 3 : 1 }] }} resizeMode="cover" /> : null}
      <View style={{ position: 'absolute', left: 8, bottom: 8 }}>
        {platform === 'tiktok' || platform === 'instagram' ? (
          <PlatformBadge platform={platform} size={26} />
        ) : (
          <View style={{ width: 26, height: 26, borderRadius: radius.pill, backgroundColor: platform === 'youtube' ? YOUTUBE_RED : color.grey4, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={platform === 'youtube' ? 'play_arrow' : 'link'} size={16} color={color.white} />
          </View>
        )}
      </View>
      {onRemove ? (
        <Press onPress={onRemove} accessibilityRole="button" accessibilityLabel="Remove video" hitSlop={8} style={{ position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={16} color={color.white} />
        </Press>
      ) : null}
    </>
  );
  const box = { flex: 1, aspectRatio: ratio, borderRadius: radius.card, overflow: 'hidden' as const, backgroundColor: platform === 'instagram' ? color.pinkTint : color.grey2, ...shadow.card };

  return (
    <Animated.View entering={FadeIn.duration(180)} style={box}>
      {onPress ? (
        <Press onPress={onPress} accessibilityRole="link" accessibilityLabel="Open video" style={{ flex: 1 }}>
          {body}
        </Press>
      ) : (
        body
      )}
    </Animated.View>
  );
}
