// Watching someone else's post (from Home's top posts, or one shared in chat):
// the post plays, with whose it is and its views, and one tap makes the same
// post: "Use this format" opens the brief it was made from the way that brief
// is made (guided, outline or slideshow). One screen, nothing scrolls.
import type { ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TYPE_META, type Brief } from '../../../lib/brief-library';
import { briefHow } from '../../../lib/inspiration';
import { fmt } from '../../../lib/v2-format';
import { color, editor, radius, text } from '../../../theme/v2';
import { Button, Chip, Icon, Press, Screen } from '../../v2';
import { InstagramMark, TikTokMark } from '../../v2/PlatformMark';

export interface WatchScreenProps {
  title: string;
  creatorName: string;
  /** Combined views; hidden at zero. */
  views?: number;
  /** The post on TikTok or Instagram. */
  postUrl?: string | null;
  /** The brief it was made from, when the campaign still has it. */
  brief?: Pick<Brief, 'id' | 'type' | 'kind'> | null;
  /** Draws the post at the size given. */
  media: (size: { width: number; height: number }) => ReactNode;
  onUse?: () => void;
  onScratch?: () => void;
  onOpenLink?: () => void;
  onBack?: () => void;
}

/** Header 52, title block 72, the two actions 104, and a little air: what the post itself cannot have. */
const CHROME = 52 + 72 + 104 + 12;

export function WatchScreen({ title, creatorName, views = 0, postUrl, brief, media, onUse, onScratch, onOpenLink, onBack }: WatchScreenProps) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const heroH = Math.round(Math.min(H - insets.top - Math.max(insets.bottom, 16) - CHROME, ((W - 72) * 16) / 9));
  const heroW = Math.round((heroH * 9) / 16);
  const instagram = !!postUrl && /instagram\.com/i.test(postUrl);
  const m = brief ? (TYPE_META[brief.type] ?? TYPE_META['Talking Head']) : null;
  const canUse = !!brief && !!onUse;

  return (
    <Screen back={onBack ?? true} white>
      <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 20 }}>
        <View style={{ width: heroW, height: heroH }}>
          {media({ width: heroW, height: heroH })}
          {views > 0 ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 2, height: 28, paddingLeft: 6, paddingRight: 11, borderRadius: radius.pill, backgroundColor: editor.k55 }}>
              <Icon name="play_arrow" size={18} color={color.white} />
              <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.white, fontVariant: ['tabular-nums'] }}>{fmt(views)}</Text>
            </View>
          ) : null}
          {postUrl && onOpenLink ? (
            <Press accessibilityRole="link" accessibilityLabel={instagram ? 'Open on Instagram' : 'Open on TikTok'} onPress={onOpenLink} hitSlop={8} style={{ position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: color.white }}>
              {instagram ? <InstagramMark size={15} color={color.ink} /> : <TikTokMark size={15} brand />}
              <Text style={{ fontSize: 13, lineHeight: 17, fontWeight: '700', color: color.ink }}>{instagram ? 'Instagram' : 'TikTok'}</Text>
              <Icon name="open_in_new" size={15} color={color.ink} />
            </Press>
          ) : null}
        </View>
        <View style={{ height: 72, justifyContent: 'center', alignItems: 'center', gap: 6, alignSelf: 'stretch' }}>
          <Text numberOfLines={1} style={[text.row, { textAlign: 'center', fontWeight: '700' }]}>{title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 18, fontWeight: '600', color: color.grey4 }}>{creatorName}</Text>
            {brief && m ? <Chip small tone={m.tone} label={brief.type === 'Slideshow' ? 'Slideshow' : `${briefHow(brief)} · ${brief.type}`} /> : null}
          </View>
        </View>
      </View>
      <View style={{ height: 104, paddingHorizontal: 20, marginBottom: Math.max(insets.bottom, 16), gap: 4 }}>
        {canUse ? <Button icon="bolt" label="Use this format" onPress={onUse} /> : null}
        {onScratch ? (
          canUse ? (
            <Press accessibilityRole="button" accessibilityLabel="Start from scratch" onPress={onScratch} style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 16, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>Start from scratch</Text>
            </Press>
          ) : (
            <Button label="Start from scratch" onPress={onScratch} />
          )
        ) : null}
      </View>
    </Screen>
  );
}
