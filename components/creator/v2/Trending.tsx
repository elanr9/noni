// Winning formats, on a creator's Home: the campaign's top performing videos
// and, for the places left, its briefs, all as posters. A video's poster is its
// own thumbnail with its views in the corner, and a tap opens that exact video
// on TikTok or Instagram; "Use format" on a poster starts the same post. One row that slides sideways,
// a poster at a time; All opens every one of them as a list.
import { memo, useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import type { Brief } from '../../../lib/brief-library';
import { briefHook, briefHow, type TopPost, type TrendItem } from '../../../lib/inspiration';
import { fmt } from '../../../lib/v2-format';
import type { V2Post } from '../../../lib/v2-posts';
import { color, editor, radius, space, text } from '../../../theme/v2';
import { PostFrame } from '../../admin/v2/posts/PostFrame';
import { Icon, Press, Screen } from '../../v2';
import { InstagramMark, TikTokMark } from '../../v2/PlatformMark';
import { VideoTile } from './profile/VideoTile';

const GAP = 8;
const COLS = 3;
/** The section's title row and the gap under it. */
export const TRENDING_HEAD = 40;
/** How much of the next poster shows at the edge, so the row reads as one that slides. */
const PEEK = 0.3;
/** A poster with no cover: one flat color each, in turn. */
const POSTER = [color.blue, color.purple, color.pink, color.green];

/** A post as a ranked frame: its cover, its place and its views (Earnings). */
export function PostTile({ t, rank, height, onPress, caption = true }: { t: TopPost; rank: number; height: number; onPress: () => void; caption?: boolean }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${t.post.title}, ${fmt(t.views)} views. Watch`} onPress={onPress} style={{ flex: 1, minWidth: 0 }}>
      <PostFrame post={t.post} width="100%" height={height} radius={14} />
      <View style={[styles.rank, rank === 1 ? { backgroundColor: color.blue } : null]}>
        <Text style={[styles.rankText, rank === 1 ? { color: color.white } : null]}>{rank}</Text>
      </View>
      <View style={[styles.views, { top: height - 28 }]}>
        <Icon name="play_arrow" size={14} color={color.white} />
        <Text numberOfLines={1} style={styles.viewsText}>{fmt(t.views)}</Text>
      </View>
      {caption ? <Text numberOfLines={2} style={styles.caption}>{t.post.title}</Text> : null}
    </Press>
  );
}

function Views({ n, onColor = false, platform }: { n: number; onColor?: boolean; platform?: 'tiktok' | 'instagram' }) {
  return (
    <View style={[styles.pill, onColor ? { backgroundColor: editor.k20 } : null, platform ? { paddingLeft: 7, gap: 4 } : null]}>
      {platform === 'instagram' ? <InstagramMark size={12} color={color.white} /> : platform === 'tiktok' ? <TikTokMark size={12} color={color.white} /> : <Icon name="play_arrow" size={14} color={color.white} />}
      <Text allowFontScaling={false} numberOfLines={1} style={styles.pillText}>{fmt(n)}</Text>
    </View>
  );
}

/** Starts the same post. Its own button, so the rest of a post's poster still opens it to watch. */
function Use({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`Use this format, ${title}`} onPress={onPress} style={styles.use}>
      <Icon name="bolt" size={13} weight={700} color={color.ink} />
      <Text allowFontScaling={false} numberOfLines={1} style={styles.useText}>Use format</Text>
    </Press>
  );
}

const Poster = memo(function Poster({ item, tint, width, height, onPost, onLink, onUse }: { item: TrendItem; tint: string; width: number; height: number; onPost: (p: V2Post) => void; onLink?: (url: string) => void; onUse: (b: Brief) => void }) {
  const brief = item.brief;
  // The button sits beside the poster's own tap, not inside it: the poster of a post opens it to watch.
  const use = brief ? <Use title={brief.title} onPress={() => onUse(brief)} /> : null;
  if (item.kind === 'post') {
    // With its own link the poster goes straight to the video; without one it opens here to watch.
    const url = onLink ? item.url : undefined;
    return (
      <View style={{ width, height }}>
        <Press accessibilityRole={url ? 'link' : 'button'} accessibilityLabel={`${item.post.title}, ${fmt(item.views)} views. ${url ? `Open on ${item.platform === 'instagram' ? 'Instagram' : 'TikTok'}` : 'Watch'}`} onPress={() => (url ? onLink?.(url) : onPost(item.post))}>
          <PostFrame post={item.post} width="100%" height={height} radius={16} />
          <View pointerEvents="none" style={styles.top}>
            <Views n={item.views} platform={item.url ? item.platform : undefined} />
          </View>
        </Press>
        {use}
      </View>
    );
  }
  if (item.kind === 'link') {
    // A reference video the manager pinned: its own cover, and a tap opens it where it lives.
    return (
      <View style={{ width, height }}>
        <View style={{ width, height, flexDirection: 'row' }}>
          <VideoTile url={item.url} ratio={width / height} onPress={() => onLink?.(item.url)} />
        </View>
        {item.views > 0 ? (
          <View pointerEvents="none" style={styles.top}>
            <Views n={item.views} platform={item.platform} />
          </View>
        ) : null}
        {use}
      </View>
    );
  }
  // Words fill what the poster has between its top row and its button.
  const lines = Math.max(2, Math.floor((height - 86) / 18));
  return (
    <View style={{ width, height }}>
      <Press accessibilityRole="button" accessibilityLabel={`${item.brief.title}, ${briefHow(item.brief)}. Use this format`} onPress={() => onUse(item.brief)} style={[styles.poster, { height, backgroundColor: tint }]}>
        <View pointerEvents="none" style={styles.top}>
          {item.views > 0 ? <Views n={item.views} onColor /> : <Text allowFontScaling={false} numberOfLines={1} style={styles.how}>{briefHow(item.brief)}</Text>}
        </View>
        <Text numberOfLines={lines} style={styles.hook}>{briefHook(item.brief)}</Text>
      </Press>
      {use}
    </View>
  );
});

export interface TrendingProps {
  items: TrendItem[];
  /** Watch a post that has no link of its own. */
  onPost: (p: V2Post) => void;
  /** Open a video itself, on the platform it did best on. */
  onLink?: (url: string) => void;
  /** Start the same post from its brief. */
  onUse: (b: Brief) => void;
  /** Every brief. */
  onAll?: () => void;
  /** Height under the title row; Home sets it from the room the screen has. Without it posters take the post shape. */
  bodyH?: number;
}

/** The poster shape at a third of this width. */
export function posterShape(rowW: number): number {
  return Math.round((((rowW - GAP * (COLS - 1)) / COLS) * 16) / 9);
}

export function Trending({ items, onPost, onLink, onUse, onAll, bodyH }: TrendingProps) {
  const [rowW, setRowW] = useState(0);
  const shape = rowW ? posterShape(rowW) : 0;
  const h = bodyH ? Math.max(64, Math.min(shape || bodyH, bodyH)) : shape;
  // Three posters and the edge of a fourth when there are more to slide to; three across when there are not.
  const slides = items.length > COLS;
  const w = rowW ? (slides ? (rowW - GAP * COLS) / (COLS + PEEK) : (rowW - GAP * (COLS - 1)) / COLS) : 0;
  const step = w + GAP;
  const render = useCallback(
    ({ item, index }: { item: TrendItem; index: number }) => <Poster item={item} tint={POSTER[index % POSTER.length]} width={w} height={h} onPost={onPost} onLink={onLink} onUse={onUse} />,
    [w, h, onPost, onLink, onUse],
  );
  if (items.length === 0) return null;

  return (
    <View>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={styles.title}>Winning formats</Text>
        {onAll ? (
          <Press accessibilityRole="button" accessibilityLabel="All winning formats" hitSlop={10} onPress={onAll} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>All</Text>
            <Icon name="chevron_right" size={18} color={color.blueDeep} />
          </Press>
        ) : null}
      </View>
      <View onLayout={(e) => setRowW(e.nativeEvent.layout.width)} style={{ height: h || undefined }}>
        {rowW ? (
          // The row runs to the screen's edges, so a poster slides out of sight under nothing.
          <FlatList
            horizontal
            data={items}
            keyExtractor={(t) => t.key}
            renderItem={render}
            scrollEnabled={slides}
            showsHorizontalScrollIndicator={false}
            // It settles on a poster's edge, quickly, and never drags the page with it.
            snapToInterval={step}
            snapToAlignment="start"
            decelerationRate="fast"
            disableIntervalMomentum={false}
            directionalLockEnabled
            nestedScrollEnabled
            getItemLayout={(_, i) => ({ length: step, offset: step * i, index: i })}
            ItemSeparatorComponent={Separator}
            initialNumToRender={COLS + 1}
            maxToRenderPerBatch={COLS + 1}
            windowSize={5}
            removeClippedSubviews={false}
            style={{ marginHorizontal: -space.screen }}
            contentContainerStyle={{ paddingHorizontal: space.screen }}
          />
        ) : null}
      </View>
    </View>
  );
}

function Separator() {
  return <View style={{ width: GAP }} />;
}

const ROW_H = 112;

/** Every winning format as a list: its picture, whose it is and its views, and Use format. A row opens the video itself. */
export function WinningList({ items, onPost, onLink, onUse, onClose }: { items: TrendItem[]; onPost: (p: V2Post) => void; onLink?: (url: string) => void; onUse: (b: Brief) => void; onClose: () => void }) {
  return (
    <Screen back={onClose} title="Winning formats">
      <FlatList
        data={items}
        keyExtractor={(t) => t.key}
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: ROW_H + 10, offset: (ROW_H + 10) * i, index: i })}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: 4, paddingBottom: 32, gap: 10 }}
        renderItem={({ item, index }) => {
          const brief = item.brief;
          const url = item.kind === 'link' ? item.url : item.kind === 'post' && onLink ? item.url : undefined;
          const title = item.kind === 'post' ? item.post.title : item.kind === 'link' ? (item.brief ? briefHook(item.brief) : `${item.platform === 'instagram' ? 'Instagram' : 'TikTok'} video`) : briefHook(item.brief);
          const open = () => (item.kind === 'link' ? onLink?.(item.url) : item.kind === 'post' ? (url ? onLink?.(url) : onPost(item.post)) : onUse(item.brief));
          return (
            <View style={styles.row}>
              <Press accessibilityRole={url ? 'link' : 'button'} accessibilityLabel={`${title}${item.views > 0 ? `, ${fmt(item.views)} views` : ''}${url ? '. Open the video' : ''}`} onPress={open} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 }}>
                {item.kind === 'post' ? (
                  <PostFrame post={item.post} width={54} height={ROW_H - 16} radius={12} />
                ) : item.kind === 'link' ? (
                  <View style={{ width: 54, height: ROW_H - 16, flexDirection: 'row' }}>
                    <VideoTile url={item.url} ratio={54 / (ROW_H - 16)} />
                  </View>
                ) : (
                  <View style={{ width: 54, height: ROW_H - 16, borderRadius: 12, backgroundColor: POSTER[index % POSTER.length], alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="bolt" size={22} color={color.white} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text numberOfLines={2} style={[text.row, { fontWeight: '700' }]}>{title}</Text>
                  {item.kind === 'link' && !item.brief ? null : <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontWeight: '600', color: color.grey4 }}>{item.kind === 'post' ? item.post.creatorName : briefHow(item.brief as Brief)}</Text>}
                  {item.views > 0 ? (
                    <View style={{ flexDirection: 'row' }}>
                      <Views n={item.views} platform={item.kind === 'link' || (item.kind === 'post' && item.url) ? item.platform : undefined} />
                    </View>
                  ) : null}
                </View>
              </Press>
              {brief ? (
                <Press accessibilityRole="button" accessibilityLabel={`Use this format, ${brief.title}`} onPress={() => onUse(brief)} style={styles.rowUse}>
                  <Icon name="bolt" size={15} weight={700} color={color.white} />
                  <Text allowFontScaling={false} numberOfLines={1} style={[styles.useText, { color: color.white }]}>Use format</Text>
                </Press>
              ) : null}
            </View>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 28, marginBottom: TRENDING_HEAD - 28, paddingHorizontal: 2 },
  title: { fontSize: 19, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, color: color.ink },
  poster: { borderRadius: 16, overflow: 'hidden', paddingHorizontal: 10, paddingTop: 34 },
  top: { position: 'absolute', top: 8, left: 8, right: 8, flexDirection: 'row' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 1, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  how: { fontSize: 12, lineHeight: 22, fontWeight: '700', color: editor.w85, paddingLeft: 2 },
  hook: { fontSize: 15, lineHeight: 18, fontWeight: '800', letterSpacing: -0.2, color: color.white },
  use: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 30, borderRadius: radius.pill, backgroundColor: color.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1, paddingRight: 2 },
  useText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.ink },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, paddingRight: 10, borderRadius: 18, backgroundColor: color.card },
  rowUse: { height: 36, paddingLeft: 9, paddingRight: 13, borderRadius: radius.pill, backgroundColor: color.blue, flexDirection: 'row', alignItems: 'center', gap: 2 },
  rank: { position: 'absolute', top: 6, left: 6, width: 22, height: 22, borderRadius: radius.pill, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  views: { position: 'absolute', left: 6, top: 0, flexDirection: 'row', alignItems: 'center', gap: 1, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 },
  viewsText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  caption: { height: 32, marginTop: 6, paddingHorizontal: 2, fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.ink },
});
