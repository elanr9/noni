// Add link posts on the Briefs tab: one row for each post still being made,
// ready to look at, or that could not be made. The making runs on the server,
// so this only looks in while the tab is in view.
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { linkLabel, linkPosts, type LinkPost } from '../../../../lib/reference-brief';
import { color, radius, shadow, text } from '../../../../theme/v2';
import { Icon, InstagramFill, InstagramMark, Press, TikTokMark } from '../../../v2';

const LOOK_MS = 4000;

const SAYS: Record<LinkPost['status'], string> = {
  reading: 'Writing your post',
  writing: 'Writing your post',
  ready: 'Your post is ready',
  failed: "Couldn't make this post",
};

export function LinkPosts({ onOpen, load = linkPosts }: { onOpen: (post: LinkPost) => void; load?: () => Promise<LinkPost[]> }) {
  const [posts, setPosts] = useState<LinkPost[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      const look = async () => {
        const found = await load();
        if (!live) return;
        setPosts(found);
        // Nothing being made: nothing left to wait on.
        if (found.some((p) => p.status === 'reading' || p.status === 'writing')) timer.current = setTimeout(() => void look(), LOOK_MS);
      };
      void look();
      return () => {
        live = false;
        if (timer.current) clearTimeout(timer.current);
      };
    }, [load]),
  );

  if (!posts.length) return null;
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 8 }}>
      {posts.map((p) => {
        const making = p.status === 'reading' || p.status === 'writing';
        return (
          <Animated.View key={p.id} entering={FadeIn.duration(200)} exiting={FadeOut.duration(140)}>
            <Press
              accessibilityRole="button"
              accessibilityLabel={SAYS[p.status]}
              onPress={() => onOpen(p)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10, paddingLeft: 12, paddingRight: 10, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}
            >
              {/instagram\./.test(p.url) ? (
                <InstagramFill radius={10} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                  {/* In a View so the mark sits over the fill on the web too. */}
                  <View>
                    <InstagramMark size={20} />
                  </View>
                </InstagramFill>
              ) : (
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
                  <TikTokMark size={20} brand />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 20, fontWeight: '600', color: color.ink }}>
                  {SAYS[p.status]}
                </Text>
                <Text numberOfLines={1} style={[text.meta, { marginTop: 2 }]}>
                  {p.status === 'ready' && p.title ? p.title : linkLabel(p.url)}
                </Text>
              </View>
              {making ? null : <Icon name={p.status === 'ready' ? 'check_circle' : 'error'} size={24} color={p.status === 'ready' ? color.green : color.pink} />}
              <Icon name="chevron_right" size={22} color={color.grey3} />
            </Press>
          </Animated.View>
        );
      })}
    </View>
  );
}
