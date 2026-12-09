import { useId } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { usePostFrame } from '../../../../lib/v2-media';
import type { V2Post } from '../../../../lib/v2-posts';
import { color, editor, typeGradient } from '../../../../theme/v2';

/** Gradient seed when a post has no frame yet. */
const SEEDS = Object.keys(typeGradient);

function seedFor(title: string): readonly [string, string] {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return typeGradient[SEEDS[h % SEEDS.length]];
}

/**
 * A post's media frame at any size; falls back to a gradient seeded by the title. `plain`: no gradient, a quiet grey
 * until the picture lands (a creator's drafts are only ever their own thumbnails, owner 2026-12-08).
 */
export function PostFrame({ post, width, height, radius = 10, style, plain = false }: { post: Pick<V2Post, 'mediaPath' | 'mediaFormat' | 'title'>; width: number | `${number}%`; height: number; radius?: number; style?: StyleProp<ViewStyle>; plain?: boolean }) {
  const uri = usePostFrame(post);
  const id = useId();
  const [a, b] = seedFor(post.title);
  return (
    <View style={[{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: plain ? color.grey2 : editor.panel }, style]}>
      {uri ? (
        <Image source={{ uri }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
      ) : plain ? null : (
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1 1" style={{ position: 'absolute', top: 0, left: 0 }}>
          <Defs>
            <LinearGradient id={id} x1={0} y1={0} x2={1} y2={1}>
              <Stop offset="0" stopColor={a} />
              <Stop offset="1" stopColor={b} />
            </LinearGradient>
          </Defs>
          <Rect width={1} height={1} fill={`url(#${id})`} />
        </Svg>
      )}
    </View>
  );
}
