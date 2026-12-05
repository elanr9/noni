// One of the creator's best videos: the video's own cover, asked for when the
// tile is shown, with the platform mark in the corner. While the cover is on
// its way the tile breathes; a video that gives no cover (private, taken down)
// is a white card with the platform mark in the middle, never a blank colour.
// With onRemove it carries a close disc (the editor).
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { videoPlatform, videoThumb, type VideoPlatform } from '../../../../lib/video-thumb';
import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';
import { PlatformBadge } from '../setup/PlatformBadge';

export const YOUTUBE_RED = '#FF0000';

function Mark({ platform, size }: { platform: VideoPlatform; size: number }) {
  if (platform === 'tiktok' || platform === 'instagram') return <PlatformBadge platform={platform} size={size} />;
  return (
    <View style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: platform === 'youtube' ? YOUTUBE_RED : color.grey4, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={platform === 'youtube' ? 'play_arrow' : 'link'} size={Math.round(size * 0.62)} color={color.white} />
    </View>
  );
}

const FILL = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

export function VideoTile({ url, ratio = 9 / 16, onPress, onRemove }: { url: string; ratio?: number; onPress?: () => void; onRemove?: () => void }) {
  // undefined while the cover's address is looked up, null when there is none.
  const [thumb, setThumb] = useState<string | null | undefined>(undefined);
  const [shown, setShown] = useState(false);
  const platform = videoPlatform(url);
  useEffect(() => {
    let off = false;
    setThumb(undefined);
    setShown(false);
    void videoThumb(url).then((t) => {
      if (!off) setThumb(t);
    });
    return () => {
      off = true;
    };
  }, [url]);

  const waiting = thumb === undefined || (thumb !== null && !shown);
  const pulse = useSharedValue(1);
  const cover = useSharedValue(0);
  useEffect(() => {
    pulse.set(waiting ? withRepeat(withTiming(0.5, { duration: 700, easing: Easing.inOut(Easing.ease) }), -1, true) : withTiming(1, { duration: 120 }));
  }, [waiting, pulse]);
  useEffect(() => {
    cover.set(withTiming(shown ? 1 : 0, { duration: 220 }));
  }, [shown, cover]);
  const pulsing = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  const fading = useAnimatedStyle(() => ({ opacity: cover.get() }));

  const body = (
    <>
      {waiting ? <Animated.View style={[FILL, { backgroundColor: color.grey2 }, pulsing]} /> : null}
      {thumb ? (
        <Animated.View style={[FILL, fading]}>
          {/* YouTube frames come letterboxed: a third larger crops the black bars away. */}
          <Image source={{ uri: thumb }} onLoad={() => setShown(true)} onError={() => setThumb(null)} style={[FILL, { transform: [{ scale: platform === 'youtube' ? 4 / 3 : 1 }] }]} resizeMode="cover" />
        </Animated.View>
      ) : null}
      {thumb === null ? (
        <View style={[FILL, { alignItems: 'center', justifyContent: 'center' }]}>
          <Mark platform={platform} size={44} />
        </View>
      ) : (
        <View style={{ position: 'absolute', left: 8, bottom: 8 }}>
          <Mark platform={platform} size={26} />
        </View>
      )}
      {onRemove ? (
        <Press onPress={onRemove} accessibilityRole="button" accessibilityLabel="Remove video" hitSlop={8} style={{ position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={16} color={color.white} />
        </Press>
      ) : null}
    </>
  );
  const box = { flex: 1, aspectRatio: ratio, borderRadius: radius.card, overflow: 'hidden' as const, backgroundColor: color.card, ...shadow.card };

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
