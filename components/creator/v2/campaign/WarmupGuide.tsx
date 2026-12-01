// Warming the new accounts up, shown instead of told: search the company's
// topics, engage with what comes up, then scroll. One page each, each with a
// phone doing it.
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { Button, Icon, Press, Screen } from '../../../v2';
import { Dots, GuideTitle } from './GuideParts';
import { EngageScene, ScrollScene, SearchScene } from './WarmupScenes';

export interface WarmupGuideProps {
  /** What the feed should be about, e.g. "college soccer recruiting"; null when the company has not said. */
  niche: string | null;
  /** What to type into search on TikTok and Instagram. */
  phrases: string[];
  onCopy: (value: string) => void;
  onBack: () => void;
  onDone: () => void;
  busy?: boolean;
  /** Dev preview: the page it opens on. */
  startPage?: number;
}

const PAGES = 3;

export function WarmupGuide({ niche, phrases, onCopy, onBack, onDone, busy = false, startPage = 0 }: WarmupGuideProps) {
  const [i, setI] = useState(Math.min(startPage, PAGES - 1));
  const [copied, setCopied] = useState<string | null>(null);
  const last = i === PAGES - 1;
  return (
    <Screen
      back={() => (i === 0 ? onBack() : setI(i - 1))}
      center={<Dots count={PAGES} at={i} />}
      footer={<Button label={last ? (busy ? 'Saving' : 'I warmed them up') : 'Next'} icon={last ? 'check' : undefined} disabled={busy} onPress={() => (last ? onDone() : setI(i + 1))} />}
    >
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.screen, paddingTop: 12, paddingBottom: 24 }}>
        <Animated.View key={i} entering={FadeIn.duration(220)}>
          <View style={{ alignItems: 'center' }}>{i === 0 ? <SearchScene phrases={phrases} /> : i === 1 ? <EngageScene /> : <ScrollScene />}</View>
          {i === 0 ? (
            <>
              <GuideTitle center meta="On TikTok and on Instagram">Search these</GuideTitle>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                {phrases.map((p) => {
                  const on = copied === p;
                  return (
                    <Press
                      key={p}
                      accessibilityRole="button"
                      accessibilityLabel={`Copy ${p}`}
                      onPress={() => {
                        setCopied(p);
                        onCopy(p);
                      }}
                      style={[styles.phrase, on ? { backgroundColor: color.green } : null]}
                    >
                      <Icon name={on ? 'check' : 'search'} size={16} weight={on ? 700 : 500} color={on ? color.white : color.blue} />
                      <Text style={[styles.phraseLabel, on ? { color: color.white } : null]}>{p}</Text>
                    </Press>
                  );
                })}
              </View>
            </>
          ) : i === 1 ? (
            <GuideTitle center meta={niche ? `On every ${niche} video you see` : 'On every video about your topics'}>Like, comment, save, repost</GuideTitle>
          ) : (
            <GuideTitle center meta="A few times, on both apps">Scroll 5 to 10 minutes</GuideTitle>
          )}
        </Animated.View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  phrase: { minHeight: 40, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingLeft: 12, paddingRight: 14, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card },
  phraseLabel: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.ink },
});
