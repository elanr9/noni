// What to make next, on a creator's Home: the campaign's top posts this week
// (watch one, then make the same post) and the briefs to make. Three frames a
// row; the row takes whatever height the screen has left, so nothing scrolls.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TYPE_META, type Brief } from '../../../lib/brief-library';
import { briefHow, type BriefPick, type TopPost } from '../../../lib/inspiration';
import { fmt } from '../../../lib/v2-format';
import type { V2Post } from '../../../lib/v2-posts';
import { color, editor, radius, shadow, tone as tones } from '../../../theme/v2';
import { PostFrame } from '../../admin/v2/posts/PostFrame';
import { Icon, Press, TabPane, tap } from '../../v2';

const GAP = 8;
const COLS = 3;
/** Two lines of title under a post's frame. */
const CAPTION = 38;

export type InspirationTab = 'posts' | 'briefs';

export interface InspirationProps {
  top: TopPost[];
  briefs: BriefPick[];
  /** Watch a top post. */
  onPost: (p: V2Post) => void;
  /** Start a brief. */
  onBrief: (b: Brief) => void;
  /** Every brief. */
  onAllBriefs?: () => void;
  initialTab?: InspirationTab;
  /** Height of the frames; Home sets it from the room the screen has. Without it they take the post shape. */
  tileH?: number;
}

/** A post as a ranked frame: its cover, its place, its views, and (on Home) its title under it. */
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

function BriefTile({ pick, height, onPress }: { pick: BriefPick; height: number; onPress: () => void }) {
  const b = pick.brief;
  const m = TYPE_META[b.type] ?? TYPE_META['Talking Head'];
  const t = tones[m.tone];
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${b.title}, ${briefHow(b)}. Start`} onPress={onPress} style={[styles.brief, { height, backgroundColor: t.tint }]}>
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: t.fg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={m.icon} size={19} weight={700} color={color.white} />
      </View>
      <View style={{ gap: 4 }}>
        <Text numberOfLines={height > 150 ? 4 : 3} style={styles.briefTitle}>{b.title}</Text>
        <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 15, fontWeight: '700', color: t.text }}>{briefHow(b)}</Text>
      </View>
    </Press>
  );
}

export function Inspiration({ top, briefs, onPost, onBrief, onAllBriefs, initialTab, tileH: fixedH }: InspirationProps) {
  const [picked, setPicked] = useState<InspirationTab>(initialTab ?? 'posts');
  const [rowW, setRowW] = useState(0);
  // One kind only: no switch, just its name.
  const tab: InspirationTab = top.length === 0 ? 'briefs' : briefs.length === 0 ? 'posts' : picked;
  const both = top.length > 0 && briefs.length > 0;
  if (top.length === 0 && briefs.length === 0) return null;

  // A frame is the post shape at its width, or shorter when the screen has less room.
  const colW = rowW ? (rowW - GAP * (COLS - 1)) / COLS : 0;
  const shape = Math.round((colW * 16) / 9);
  const tileH = fixedH ? Math.min(fixedH, shape || fixedH) : shape;
  const pick = (k: InspirationTab) => {
    if (k === tab) return;
    tap();
    setPicked(k);
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        {(['posts', 'briefs'] as const)
          .filter((k) => (k === 'posts' ? top.length > 0 : briefs.length > 0))
          .map((k) => (
            <Press key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} disabled={!both} haptic={false} hitSlop={6} onPress={() => pick(k)}>
              <Text style={[styles.title, tab === k ? null : { color: color.grey3 }]}>{k === 'posts' ? 'Top posts' : 'Briefs'}</Text>
            </Press>
          ))}
        <View style={{ flex: 1 }} />
        {tab === 'briefs' && onAllBriefs ? (
          <Press accessibilityRole="button" accessibilityLabel="All briefs" hitSlop={8} onPress={onAllBriefs} style={styles.all}>
            <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '700', color: color.blueDeep }}>All</Text>
            <Icon name="chevron_right" size={16} color={color.blueDeep} />
          </Press>
        ) : null}
      </View>
      <View style={{ minHeight: tileH + CAPTION }} onLayout={(e) => setRowW(e.nativeEvent.layout.width)}>
        {rowW ? (
          <TabPane k={tab} duration={200} style={{ flexGrow: 0, flexDirection: 'row', gap: GAP }}>
            {tab === 'posts'
              ? top.map((t, i) => <PostTile key={t.post.id} t={t} rank={i + 1} height={tileH} onPress={() => onPost(t.post)} />)
              : briefs.map((p) => <BriefTile key={p.brief.id} pick={p} height={tileH + CAPTION} onPress={() => onBrief(p.brief)} />)}
            {/* Fewer than three keeps the frames their size. */}
            {Array.from({ length: Math.max(0, COLS - (tab === 'posts' ? top.length : briefs.length)) }, (_, i) => (
              <View key={`pad${i}`} style={{ flex: 1 }} />
            ))}
          </TabPane>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 22, paddingHorizontal: 2, marginBottom: 10 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  all: { flexDirection: 'row', alignItems: 'center', height: 26, paddingLeft: 10, paddingRight: 5, borderRadius: radius.pill, backgroundColor: color.blueTint },
  rank: { position: 'absolute', top: 6, left: 6, width: 22, height: 22, borderRadius: radius.pill, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  views: { position: 'absolute', left: 6, top: 0, flexDirection: 'row', alignItems: 'center', gap: 1, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 },
  viewsText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  caption: { height: CAPTION - 6, marginTop: 6, paddingHorizontal: 2, fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.ink },
  brief: { flex: 1, borderRadius: 14, padding: 10, justifyContent: 'space-between' },
  briefTitle: { fontSize: 13, lineHeight: 16, fontWeight: '700', letterSpacing: -0.1, color: color.ink },
});
