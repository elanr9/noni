// The first thing a new creator sees: Congrats, you're in, then how Noni
// works, one idea a page. Each page is a slice of the app, a short title and one line.
// Shown once; the last page hands over to the setup list.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, radius, tone as tones, type Tone } from '../../../../theme/v2';
import { Celebration } from '../../../admin/v2/newbrief/Celebration';
import { Button, Icon, Press, TabPane } from '../../../v2';
import { IntroShot, type ShotName } from './IntroShots';

type Page = { shot: ShotName; tone: Tone; title: string; body: string };

const PAGES: readonly Page[] = [
  { shot: 'how', tone: 'blue', title: "Here's how Noni works", body: 'Brands pay you to make short videos. It takes a few steps to start.' },
  { shot: 'profile', tone: 'purple', title: 'Build your profile', body: 'Brands look at it before they pick you, so show them who you are.' },
  { shot: 'verify', tone: 'amber', title: 'Verify your identity', body: 'This is required so we can cash you out!' },
  { shot: 'apply', tone: 'blue', title: 'Apply to campaigns', body: 'Pick the brands you like. When one says yes, you sign its agreement.' },
  { shot: 'connect', tone: 'pink', title: 'Connect your accounts', body: 'Link the TikTok and Instagram you will post from.' },
  { shot: 'record', tone: 'blue', title: 'Record in the app', body: 'Film each post here with the script on screen.' },
  { shot: 'edit', tone: 'purple', title: 'Edit in the app', body: 'Text, sound and cuts in one place. Once the brand approves it, Noni posts it for you.' },
  { shot: 'paid', tone: 'green', title: 'Get paid', body: 'Connect your bank once. You earn for every post that goes live, and more as the views come in.' },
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
      <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 8 }}>
        <Press accessibilityRole="button" accessibilityLabel="Back" onPress={() => setAt(at - 1)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: at === 0 ? 0 : 1 }} disabled={at === 0}>
          <Icon name="chevron_left" size={32} color={color.ink} />
        </Press>
        {/* One bar a page: the ones read are filled. */}
        <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
          {PAGES.map((_, i) => (
            <View key={i} style={{ flex: 1, height: 5, borderRadius: radius.pill, backgroundColor: i <= at ? color.blue : color.grey2 }} />
          ))}
        </View>
        {/* Matches the back button so the bar sits centred. */}
        <View style={{ width: 44 }} />
      </View>

      <TabPane k={String(at)} style={{ paddingHorizontal: 20, paddingTop: 8 }}>
        {/* The product slice on the page's tint, then the title and its line. */}
        <View style={{ flex: 1, borderRadius: 28, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <IntroShot name={page.shot} />
        </View>
        <View style={{ paddingHorizontal: 12, paddingTop: 28, paddingBottom: 20 }}>
          <Text style={{ fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' }}>{page.title}</Text>
          <Text style={{ fontSize: 17, lineHeight: 24, fontWeight: '500', color: color.grey4, textAlign: 'center', marginTop: 10 }}>{page.body}</Text>
        </View>
      </TabPane>

      <View style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
        <Button label={last ? 'Start setup' : 'Continue'} onPress={() => (last ? onDone() : setAt(at + 1))} />
      </View>
    </View>
  );
}
