// What to make next, on a creator's Home: the campaign's top posts this week
// (watch one, then make the same post) and the briefs to make. Posts are three
// frames a row, briefs a short list of rows; both take the height the screen
// has left, so nothing scrolls.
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
/** A brief's row: two lines of title at the least, and no taller than this on a long phone. */
const ROW_MIN = 52;
const ROW_MAX = 84;
const ROW = 60;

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
  /** Height under the title row; Home sets it from the room the screen has. Without it frames take the post shape. */
  bodyH?: number;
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

/** A brief as a row: its kind as a colored icon, its title, and how it is made. */
function BriefRow({ pick, height, onPress }: { pick: BriefPick; height: number; onPress: () => void }) {
  const b = pick.brief;
  const m = TYPE_META[b.type] ?? TYPE_META['Talking Head'];
  const t = tones[m.tone];
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${b.title}, ${briefHow(b)}. Start`} onPress={onPress} style={[styles.brief, { height, backgroundColor: t.tint }]}>
      <View style={[styles.briefIcon, { backgroundColor: t.fg }]}>
        <Icon name={m.icon} size={19} weight={700} color={color.white} />
      </View>
      <Text numberOfLines={2} style={styles.briefTitle}>{b.title}</Text>
      <Text numberOfLines={1} style={[styles.briefHow, { color: t.text }]}>{briefHow(b)}</Text>
      <Icon name="chevron_right" size={18} color={t.text} />
    </Press>
  );
}

export function Inspiration({ top, briefs, onPost, onBrief, onAllBriefs, initialTab, bodyH }: InspirationProps) {
  const [picked, setPicked] = useState<InspirationTab>(initialTab ?? 'posts');
  const [rowW, setRowW] = useState(0);
  // One kind only: no switch, just its name.
  const tab: InspirationTab = top.length === 0 ? 'briefs' : briefs.length === 0 ? 'posts' : picked;
  const both = top.length > 0 && briefs.length > 0;
  if (top.length === 0 && briefs.length === 0) return null;

  // A frame is the post shape at its width, or shorter when the screen has less room.
  const colW = rowW ? (rowW - GAP * (COLS - 1)) / COLS : 0;
  const shape = Math.round((colW * 16) / 9);
  const tileH = bodyH ? Math.max(64, Math.min(bodyH - CAPTION, shape || bodyH)) : shape;
  // Rows share the height: as many as fit at two lines of title, never taller than a row reads well.
  const rows = bodyH ? Math.max(1, Math.min(briefs.length, Math.floor((bodyH + GAP) / (ROW_MIN + GAP)))) : briefs.length;
  const rowH = bodyH ? Math.min(ROW_MAX, Math.floor((bodyH - GAP * (rows - 1)) / rows)) : ROW;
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
      <View onLayout={(e) => setRowW(e.nativeEvent.layout.width)}>
        {tab === 'briefs' ? (
          <TabPane k={tab} duration={200} style={{ flexGrow: 0, gap: GAP }}>
            {briefs.slice(0, rows).map((p) => (
              <BriefRow key={p.brief.id} pick={p} height={rowH} onPress={() => onBrief(p.brief)} />
            ))}
          </TabPane>
        ) : rowW ? (
          <TabPane k={tab} duration={200} style={{ flexGrow: 0, flexDirection: 'row', gap: GAP }}>
            {top.map((t, i) => (
              <PostTile key={t.post.id} t={t} rank={i + 1} height={tileH} onPress={() => onPost(t.post)} />
            ))}
            {/* Fewer than three keeps the frames their size. */}
            {Array.from({ length: Math.max(0, COLS - top.length) }, (_, i) => (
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
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 26, paddingHorizontal: 2, marginBottom: 10 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  all: { flexDirection: 'row', alignItems: 'center', height: 26, paddingLeft: 10, paddingRight: 5, borderRadius: radius.pill, backgroundColor: color.blueTint },
  rank: { position: 'absolute', top: 6, left: 6, width: 22, height: 22, borderRadius: radius.pill, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  views: { position: 'absolute', left: 6, top: 0, flexDirection: 'row', alignItems: 'center', gap: 1, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 },
  viewsText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] },
  caption: { height: CAPTION - 6, marginTop: 6, paddingHorizontal: 2, fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.ink },
  brief: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingLeft: 10, paddingRight: 8 },
  briefIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  briefTitle: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 18, fontWeight: '700', letterSpacing: -0.1, color: color.ink },
  briefHow: { fontSize: 12, lineHeight: 16, fontWeight: '700', marginRight: -6 },
});
