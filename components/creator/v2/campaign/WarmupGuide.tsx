// Warming the new accounts up, one page at a time: why it matters, then two
// short videos of a real phone doing it (search the company's niche; scroll,
// like, comment, save, follow), each to be watched to the end before Next
// opens, then when the accounts are ready and what comes after.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useVideoPlayer, VideoView } from 'expo-video';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { Button, Icon, Press, Screen } from '../../../v2';
import { Dots } from './GuideParts';

const SEARCH_VIDEO = require('../../../../assets/warmup/search.mp4') as number;
const ENGAGE_VIDEO = require('../../../../assets/warmup/engage.mp4') as number;
/** Both videos are 640 x 1174. */
const ASPECT = 640 / 1174;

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

const PAGES = 4;

/** A phone-shaped video that plays once; `onEnd` when it reaches the end. A tap replays it. */
function PhoneVideo({ source, height, onEnd }: { source: number; height: number; onEnd: () => void }) {
  const [progress, setProgress] = useState(0);
  const [ended, setEnded] = useState(false);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.muted = true;
    p.timeUpdateEventInterval = 0.1;
    p.play();
  });
  useEffect(() => {
    const time = player.addListener('timeUpdate', (e) => {
      if (player.duration > 0) setProgress(Math.min(1, e.currentTime / player.duration));
    });
    const end = player.addListener('playToEnd', () => {
      setProgress(1);
      setEnded(true);
      endRef.current();
    });
    return () => {
      time.remove();
      end.remove();
    };
  }, [player]);
  const replay = () => {
    player.currentTime = 0;
    setEnded(false);
    player.play();
  };
  const width = Math.round(height * ASPECT);
  return (
    <Press onPress={ended ? replay : undefined} disabled={!ended} accessibilityRole="button" accessibilityLabel={ended ? 'Watch again' : 'Video'} style={[styles.phone, { width, height }]}>
      <VideoView player={player} nativeControls={false} contentFit="cover" allowsPictureInPicture={false} style={{ width, height }} />
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${progress * 100}%` }]} />
      </View>
      {ended ? (
        <Animated.View entering={FadeIn.duration(200)} style={styles.replay}>
          <Icon name="replay" size={26} color={color.white} />
        </Animated.View>
      ) : null}
    </Press>
  );
}

function Title({ children, meta, oneLine = false }: { children: string; meta?: string; oneLine?: boolean }) {
  return (
    <View style={{ marginTop: 20, alignItems: 'center' }}>
      <Text style={styles.title} numberOfLines={oneLine ? 1 : undefined} adjustsFontSizeToFit={oneLine} minimumFontScale={0.7}>
        {children}
      </Text>
      {meta ? <Text style={styles.meta}>{meta}</Text> : null}
    </View>
  );
}

export function WarmupGuide({ niche, phrases, onCopy, onBack, onDone, busy = false, startPage = 0 }: WarmupGuideProps) {
  const { height } = useWindowDimensions();
  const [i, setI] = useState(Math.min(startPage, PAGES - 1));
  // Which videos were watched to the end; going back to one never locks it again.
  const [watched, setWatched] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const last = i === PAGES - 1;
  const video = i === 1 || i === 2;
  const locked = video && !watched[i];
  const topic = niche?.trim() || 'your niche';
  // The video takes what the title, header and button leave.
  const videoH = Math.round(Math.min(height * 0.5, 460));
  const phrase = phrases[0] ?? null;

  const label = i === 0 ? 'Start' : last ? (busy ? 'Saving' : 'Got it') : 'Next';
  return (
    <Screen
      back={() => (i === 0 ? onBack() : setI(i - 1))}
      center={<Dots count={PAGES} at={i} />}
      footer={<Button label={label} disabled={busy || locked} onPress={() => (last ? onDone() : setI(i + 1))} />}
    >
      <Animated.View key={i} entering={FadeIn.duration(220)} style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.screen, paddingBottom: 12 }}>
        {i === 0 ? (
          <>
            <View style={[styles.badge, { backgroundColor: color.amberTint }]}>
              <Icon name="local_fire_department" size={60} color={color.amber} />
            </View>
            <Title oneLine meta={'Warm accounts get far more views.\nMore views = more $'}>
              Time to warm up your accounts!
            </Title>
          </>
        ) : i === 1 ? (
          <>
            <PhoneVideo source={SEARCH_VIDEO} height={videoH} onEnd={() => setWatched((w) => ({ ...w, 1: true }))} />
            <Title>{phrase ? 'Search this on both apps' : `Search ${topic}`}</Title>
            {phrase ? (
              <Press
                accessibilityRole="button"
                accessibilityLabel={`Copy ${phrase}`}
                onPress={() => {
                  setCopied(phrase);
                  onCopy(phrase);
                }}
                style={[styles.phrase, copied === phrase ? { backgroundColor: color.green } : null]}
              >
                <Icon name={copied === phrase ? 'check' : 'content_copy'} size={16} weight={copied === phrase ? 700 : 500} color={copied === phrase ? color.white : color.blue} />
                <Text numberOfLines={1} style={[styles.phraseLabel, copied === phrase ? { color: color.white } : null]}>
                  {phrase}
                </Text>
              </Press>
            ) : null}
          </>
        ) : i === 2 ? (
          <>
            <PhoneVideo source={ENGAGE_VIDEO} height={videoH} onEnd={() => setWatched((w) => ({ ...w, 2: true }))} />
            <Title meta="5 to 10 minutes, a few times a day">Scroll, like, comment, save, follow</Title>
          </>
        ) : (
          <>
            <View style={[styles.badge, { backgroundColor: color.greenTint }]}>
              <Icon name="check" size={60} weight={700} color={color.green} />
            </View>
            <Title meta="Next, record your For You page on both apps and you can start posting!">{`Ready when your For You page is all ${topic}`}</Title>
          </>
        )}
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  phone: { borderRadius: 28, overflow: 'hidden', backgroundColor: color.ink, ...shadow.card },
  track: { position: 'absolute', left: 14, right: 14, bottom: 12, height: 4, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: radius.pill, backgroundColor: color.white },
  replay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  badge: { width: 128, height: 128, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' },
  meta: { marginTop: 8, fontSize: 16, lineHeight: 22, fontWeight: '500', color: color.grey4, textAlign: 'center' },
  phrase: { marginTop: 14, minHeight: 40, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingLeft: 12, paddingRight: 14, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card },
  phraseLabel: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.ink },
});
