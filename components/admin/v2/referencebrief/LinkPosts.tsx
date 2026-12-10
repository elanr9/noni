// Posts being made on the server, on the Briefs tab: one row for each Add link
// post and each uploaded brief that is still being made, ready to look at, or
// that could not be made. This only looks in while the tab is in view.
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { importRuns } from '../../../../lib/brief-import';
import { linkLabel, linkPosts } from '../../../../lib/reference-brief';
import { color, radius, shadow, text } from '../../../../theme/v2';
import { Icon, InstagramFill, InstagramMark, Press, TikTokMark } from '../../../v2';

const LOOK_MS = 4000;

/** A run as a row: `kind` says which screen opens it. */
/** 'review': a brief that is read and waits for the manager to look at what was understood. */
export type MakingRow = { kind: 'link' | 'brief'; id: string; status: 'making' | 'review' | 'ready' | 'failed'; says: string; under: string; url?: string };

const plural = (n: number) => (n === 1 ? '1 post' : `${n} posts`);

/** Every run the manager has going, newest kind first: links, then uploaded briefs. */
export async function makingRows(): Promise<MakingRow[]> {
  const [links, briefs] = await Promise.all([linkPosts(), importRuns()]);
  return [
    // Runs Noni started for a reference video save themselves; they are not the manager's to open.
    ...links.filter((p) => !p.auto).map((p): MakingRow => {
      const status = p.status === 'ready' || p.status === 'failed' ? p.status : 'making';
      return { kind: 'link', id: p.id, status, url: p.url, says: status === 'ready' ? 'Your post is ready' : status === 'failed' ? "Couldn't make this post" : 'Writing your post', under: status === 'ready' && p.title ? p.title : linkLabel(p.url) };
    }),
    ...briefs.map(
      (b): MakingRow => ({
        kind: 'brief',
        id: b.id,
        status: b.status,
        says: b.status === 'ready' ? (b.count === 1 ? 'Your post is ready' : 'Your posts are ready') : b.status === 'review' ? 'Your brief is read' : b.status === 'failed' ? "Couldn't read this brief" : 'Writing your posts',
        under: [b.status === 'ready' ? plural(b.count) : null, b.name || null].filter(Boolean).join(', '),
      }),
    ),
  ];
}

export function LinkPosts({ onOpen, load = makingRows, tick = 0 }: { onOpen: (row: MakingRow) => void; load?: () => Promise<MakingRow[]>; /** Changes when a run was just started: the list looks again. */ tick?: number }) {
  const [posts, setPosts] = useState<MakingRow[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      const look = async () => {
        const found = await load();
        if (!live) return;
        setPosts(found);
        // Nothing being made: nothing left to wait on.
        if (found.some((p) => p.status === 'making')) timer.current = setTimeout(() => void look(), LOOK_MS);
      };
      void look();
      return () => {
        live = false;
        if (timer.current) clearTimeout(timer.current);
      };
    }, [load, tick]),
  );

  if (!posts.length) return null;
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 8 }}>
      {posts.map((p) => {
        const making = p.status === 'making';
        return (
          <Animated.View key={`${p.kind}-${p.id}`} entering={FadeIn.duration(200)} exiting={FadeOut.duration(140)}>
            <Press
              accessibilityRole="button"
              accessibilityLabel={p.says}
              onPress={() => onOpen(p)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10, paddingLeft: 12, paddingRight: 10, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}
            >
              {p.kind === 'brief' ? (
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="description" size={20} color={color.blueDeep} />
                </View>
              ) : /instagram\./.test(p.url ?? '') ? (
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
                  {p.says}
                </Text>
                {p.under ? (
                  <Text numberOfLines={1} style={[text.meta, { marginTop: 2 }]}>
                    {p.under}
                  </Text>
                ) : null}
              </View>
              {making || p.status === 'review' ? null : <Icon name={p.status === 'ready' ? 'check_circle' : 'error'} size={24} color={p.status === 'ready' ? color.green : color.pink} />}
              <Icon name="chevron_right" size={22} color={color.grey3} />
            </Press>
          </Animated.View>
        );
      })}
    </View>
  );
}
