// The first thing a new creator sees: Congrats, you're in, then how Noni
// works, one idea a page. Each page is a picture, a short title and one line.
// Shown once; the last page hands over to the setup list.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, radius, tone as tones, type Tone } from '../../../../theme/v2';
import { Celebration } from '../../../admin/v2/newbrief/Celebration';
import { Button, Icon, Press, TabPane, type IconName } from '../../../v2';

type Page = { icon: IconName; tone: Tone; title: string; body: string };

const PAGES: readonly Page[] = [
  { icon: 'rocket_launch', tone: 'blue', title: "Here's how Noni works", body: 'Brands pay you to make short videos. It takes a few steps to start.' },
  { icon: 'person', tone: 'purple', title: 'Build your profile', body: 'Brands look at it before they pick you, so show them who you are.' },
  { icon: 'badge', tone: 'amber', title: 'Add legal details', body: 'Your legal name, birthday and address. Asked once, so you can be paid.' },
  { icon: 'storefront', tone: 'blue', title: 'Apply to campaigns', body: 'Pick the brands you like. When one says yes, you sign its agreement.' },
  { icon: 'link', tone: 'pink', title: 'Connect your accounts', body: 'Link the TikTok and Instagram you will post from.' },
  { icon: 'movie', tone: 'purple', title: 'Post in the app', body: 'Make each post here. Once the brand approves it, Noni posts it for you.' },
  { icon: 'payments', tone: 'green', title: 'Get paid', body: 'Connect your bank once. You earn for every post that goes live, and more as the views come in.' },
];

export function CreatorIntro({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  // -1 is the Congrats screen; then the pages in order.
  const [at, setAt] = useState(-1);

  if (at < 0) {
    return <Celebration big title="Congrats, you're in!" sub="" action={{ label: 'See how it works', onPress: () => setAt(0) }} />;
  }

  const page = PAGES[at];
  const t = tones[page.tone];
  const last = at === PAGES.length - 1;
  return (
    <View style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 20, gap: 8 }}>
        <Press accessibilityRole="button" accessibilityLabel="Back" onPress={() => setAt(at - 1)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: at === 0 ? 0 : 1 }} disabled={at === 0}>
          <Icon name="chevron_left" size={32} color={color.ink} />
        </Press>
        {/* One bar a page: the ones read are filled. */}
        <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
          {PAGES.map((_, i) => (
            <View key={i} style={{ flex: 1, height: 5, borderRadius: radius.pill, backgroundColor: i <= at ? color.blue : color.grey2 }} />
          ))}
        </View>
        <Press accessibilityRole="button" accessibilityLabel="Skip" onPress={onDone} hitSlop={10} style={{ paddingLeft: 8 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: color.grey4 }}>Skip</Text>
        </Press>
      </View>

      <TabPane k={String(at)} style={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
        <View style={{ width: 132, height: 132, borderRadius: 40, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center', marginBottom: 32 }}>
          <Icon name={page.icon} size={64} color={t.fg} />
        </View>
        <Text style={{ fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' }}>{page.title}</Text>
        <Text style={{ fontSize: 18, lineHeight: 26, fontWeight: '500', color: color.grey4, textAlign: 'center', marginTop: 12 }}>{page.body}</Text>
      </TabPane>

      <View style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
        <Button label={last ? 'Start setup' : 'Continue'} onPress={() => (last ? onDone() : setAt(at + 1))} />
      </View>
    </View>
  );
}
