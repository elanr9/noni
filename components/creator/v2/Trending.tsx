// What to make next, on a creator's Home: the campaign's most viewed posts and,
// for the places left, its briefs, all as posters. A post opens to watch; "Use
// format" on a poster starts the same post. Three posters a row, one or two
// rows by the room the screen has, so nothing scrolls.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Brief } from '../../../lib/brief-library';
import { briefHook, briefHow, type TopPost, type TrendItem } from '../../../lib/inspiration';
import { fmt } from '../../../lib/v2-format';
import type { V2Post } from '../../../lib/v2-posts';
import { color, editor, radius } from '../../../theme/v2';
import { PostFrame } from '../../admin/v2/posts/PostFrame';
import { Icon, Press } from '../../v2';

const GAP = 8;
const COLS = 3;
/** The section's title row and the gap under it. */
export const TRENDING_HEAD = 40;
/** A second row only when both rows can stand this tall. */
const ROW_MIN = 150;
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

function Views({ n, onColor = false }: { n: number; onColor?: boolean }) {
  return (
    <View style={[styles.pill, onColor ? { backgroundColor: editor.k20 } : null]}>
      <Icon name="play_arrow" size={14} color={color.white} />
      <Text allowFontScaling={false} numberOfLines={1} style={styles.pillText}>{fmt(n)}</Text>
    </View>
  );
}

/** Starts the same post. Its own button, so the rest of a post's poster still opens it to watch. */
function Use({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`Use this format, ${title}`} onPress={onPress} style={styles.use}>
      <Icon name="bolt" size={15} weight={700} color={color.ink} />
      <Text allowFontScaling={false} numberOfLines={1} style={styles.useText}>Use format</Text>
    </Press>
  );
}

function Poster({ item, tint, height, onPost, onUse }: { item: TrendItem; tint: string; height: number; onPost: (p: V2Post) => void; onUse: (b: Brief) => void }) {
  const brief = item.brief;
  // The button sits beside the poster's own tap, not inside it: the poster of a post opens it to watch.
  const use = brief ? <Use title={brief.title} onPress={() => onUse(brief)} /> : null;
  if (item.kind === 'post') {
    return (
      <View style={{ flex: 1, minWidth: 0, height }}>
        <Press accessibilityRole="button" accessibilityLabel={`${item.post.title}, ${fmt(item.views)} views. Watch`} onPress={() => onPost(item.post)}>
          <PostFrame post={item.post} width="100%" height={height} radius={16} />
          <View pointerEvents="none" style={styles.top}>
            <Views n={item.views} />
          </View>
        </Press>
        {use}
      </View>
    );
  }
  // Words fill what the poster has between its top row and its button.
  const lines = Math.max(2, Math.floor((height - 86) / 18));
  return (
    <View style={{ flex: 1, minWidth: 0, height }}>
      <Press accessibilityRole="button" accessibilityLabel={`${item.brief.title}, ${briefHow(item.brief)}. Use this format`} onPress={() => onUse(item.brief)} style={[styles.poster, { height, backgroundColor: tint }]}>
        <View pointerEvents="none" style={styles.top}>
          {item.views > 0 ? <Views n={item.views} onColor /> : <Text allowFontScaling={false} numberOfLines={1} style={styles.how}>{briefHow(item.brief)}</Text>}
        </View>
        <Text numberOfLines={lines} style={styles.hook}>{briefHook(item.brief)}</Text>
      </Press>
      {use}
    </View>
  );
}

export interface TrendingProps {
  items: TrendItem[];
  /** Watch a post. */
  onPost: (p: V2Post) => void;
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

export function Trending({ items, onPost, onUse, onAll, bodyH }: TrendingProps) {
  const [rowW, setRowW] = useState(0);
  if (items.length === 0) return null;
  const shape = rowW ? posterShape(rowW) : 0;
  const two = !!bodyH && items.length > COLS && (bodyH - GAP) / 2 >= ROW_MIN;
  const rows = two ? 2 : 1;
  const h = bodyH ? Math.max(64, Math.min(shape || bodyH, Math.floor((bodyH - GAP * (rows - 1)) / rows))) : shape;
  const shown = items.slice(0, rows * COLS);
  // Which flat color a poster without a cover wears: its place among them.
  const tints = new Map(shown.filter((t) => t.kind === 'brief').map((t, i) => [t.key, POSTER[i % POSTER.length]]));
  // A campaign with nothing live yet has formats to offer, not trends.
  const title = items.some((t) => t.kind === 'post') ? 'Trending' : 'Formats';

  return (
    <View>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {onAll ? (
          <Press accessibilityRole="button" accessibilityLabel="All formats" hitSlop={10} onPress={onAll} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>All</Text>
            <Icon name="chevron_right" size={18} color={color.blueDeep} />
          </Press>
        ) : null}
      </View>
      <View onLayout={(e) => setRowW(e.nativeEvent.layout.width)} style={{ gap: GAP }}>
        {rowW
          ? Array.from({ length: Math.ceil(shown.length / COLS) }, (_, r) => (
              <View key={r} style={{ flexDirection: 'row', gap: GAP }}>
                {shown.slice(r * COLS, r * COLS + COLS).map((t) => (
                  <Poster key={t.key} item={t} tint={tints.get(t.key) ?? color.blue} height={h} onPost={onPost} onUse={onUse} />
                ))}
                {/* A short row keeps the posters their size. */}
                {Array.from({ length: Math.max(0, COLS - shown.slice(r * COLS, r * COLS + COLS).length) }, (_, i) => (
                  <View key={`pad${i}`} style={{ flex: 1 }} />
                ))}
              </View>
            ))
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 28, marginBottom: TRENDING_HEAD - 28, paddingHorizontal: 2 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.5, color: color.ink },
  poster: { borderRadius: 16, overflow: 'hidden', paddingHorizontal: 10, paddingTop: 34 },
  top: { position: 'absolute', top: 8, left: 8, right: 8, flexDirection: 'row' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 1, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  how: { fontSize: 12, lineHeight: 22, fontWeight: '700', color: editor.w85, paddingLeft: 2 },
  hook: { fontSize: 15, lineHeight: 18, fontWeight: '800', letterSpacing: -0.2, color: color.white },
  use: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 30, borderRadius: radius.pill, backgroundColor: color.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, paddingRight: 4 },
  useText: { fontSize: 12.5, lineHeight: 16, fontWeight: '700', color: color.ink },
  rank: { position: 'absolute', top: 6, left: 6, width: 22, height: 22, borderRadius: radius.pill, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  views: { position: 'absolute', left: 6, top: 0, flexDirection: 'row', alignItems: 'center', gap: 1, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 },
  viewsText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  caption: { height: 32, marginTop: 6, paddingHorizontal: 2, fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.ink },
});
