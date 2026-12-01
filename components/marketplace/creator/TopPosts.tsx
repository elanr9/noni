// "Top posts": the company's three most viewed live posts as a podium, the
// first in the middle and larger. On the campaign page they sit small beside
// the pay (compact): three tiles in view order, each with its view count. Thumbnails come from the public post link
// (TikTok answers one; Instagram has none, so the tile shows the platform mark
// on the company's colour). Tapping opens the post.
import { useEffect, useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { podium, type TopPost } from '../../../lib/marketplace';
import { fmt } from '../../../lib/v2-format';
import { videoThumb } from '../../../lib/video-thumb';
import { color, radius } from '../../../theme/v2';
import { Icon, InstagramMark, Press, TikTokMark } from '../../v2';

const linkOf = (p: TopPost) => p.tiktok_url ?? p.instagram_url;

/** The picture for a post, or null for the plain tile. */
export type ThumbSource = (post: TopPost) => Promise<string | null>;
const fromLink: ThumbSource = (p) => (p.tiktok_url ? videoThumb(p.tiktok_url) : Promise.resolve(null));

function Tile({ post, big, tint, thumb, index }: { post: TopPost & { rank: number }; big: boolean; tint: string; thumb: ThumbSource; index: number }) {
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void thumb(post).then((u) => {
      if (live) setFrame(u);
    });
    return () => {
      live = false;
    };
  }, [post, thumb]);
  const link = linkOf(post);
  return (
    <Animated.View entering={FadeIn.delay(index * 60).duration(180)} style={{ width: big ? '37%' : '30%' }}>
      <Press
        accessibilityRole="link"
        accessibilityLabel={`Number ${post.rank}, ${fmt(post.views)} views`}
        onPress={link ? () => void Linking.openURL(link).catch(() => undefined) : undefined}
        style={{ aspectRatio: 9 / 16, borderRadius: 14, overflow: 'hidden', backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}
      >
        {frame ? (
          <Image source={{ uri: frame }} onError={() => setFrame(null)} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} />
        ) : post.tiktok_url ? (
          <TikTokMark size={28} color={color.white} />
        ) : (
          <InstagramMark size={26} color={color.white} />
        )}
        <View style={{ position: 'absolute', top: 6, left: 6, height: 22, paddingHorizontal: 8, borderRadius: radius.pill, backgroundColor: color.white, justifyContent: 'center' }}>
          <Text allowFontScaling={false} style={{ fontSize: 12, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] }}>#{post.rank}</Text>
        </View>
        <View style={{ position: 'absolute', bottom: 6, left: 6, flexDirection: 'row', alignItems: 'center', gap: 2, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: color.white }}>
          <Icon name="play_arrow" size={16} color={color.ink} />
          <Text allowFontScaling={false} style={{ fontSize: 12, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] }}>{fmt(post.views)}</Text>
        </View>
      </Press>
    </Animated.View>
  );
}

const SMALL_W = 50;

function SmallTile({ post, tint, thumb }: { post: TopPost; tint: string; thumb: ThumbSource }) {
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void thumb(post).then((u) => {
      if (live) setFrame(u);
    });
    return () => {
      live = false;
    };
  }, [post, thumb]);
  const link = linkOf(post);
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={`${fmt(post.views)} views`}
      hitSlop={3}
      onPress={link ? () => void Linking.openURL(link).catch(() => undefined) : undefined}
      style={{ width: SMALL_W, aspectRatio: 9 / 16, borderRadius: 10, overflow: 'hidden', backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}
    >
      {frame ? (
        <Image source={{ uri: frame }} onError={() => setFrame(null)} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} />
      ) : post.tiktok_url ? (
        <TikTokMark size={18} color={color.white} />
      ) : (
        <InstagramMark size={17} color={color.white} />
      )}
      <View style={{ position: 'absolute', bottom: 4, left: 4, right: 4, height: 17, borderRadius: radius.pill, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' }}>
        <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: 10, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] }}>{fmt(post.views)}</Text>
      </View>
    </Press>
  );
}

export function TopPosts({ posts, tint, thumb = fromLink, compact }: { posts: TopPost[]; tint: string; thumb?: ThumbSource; compact?: boolean }) {
  if (compact) {
    const top = [...posts].sort((a, b) => b.views - a.views).slice(0, 3);
    if (top.length === 0) return null;
    return (
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {top.map((p) => (
          <SmallTile key={linkOf(p) ?? String(p.views)} post={p} tint={tint} thumb={thumb} />
        ))}
      </View>
    );
  }
  const order = podium(posts);
  if (order.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8 }}>
      {order.map((p, i) => (
        <Tile key={`${p.rank}-${linkOf(p) ?? ''}`} post={p} big={p.rank === 1 && order.length > 1} tint={tint} thumb={thumb} index={i} />
      ))}
    </View>
  );
}
