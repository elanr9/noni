// Warming the new accounts up, one page at a time: why it matters, then two
// short videos of a real phone doing it (search the company's niche; scroll,
// like, comment, save, follow), each to be watched to the end before Next
// opens, then when the accounts are ready and what comes after.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { Button, Icon, Press, Screen } from '../../../v2';
import { Dots } from './GuideParts';

const SEARCH_VIDEO = require('../../../../assets/warmup/search.mp4') as number;
const ENGAGE_VIDEO = require('../../../../assets/warmup/engage.mp4') as number;
const FOLLOW_VIDEO = require('../../../../assets/warmup/follow.mp4') as number;
/** Width over height of each recording, so neither is cropped. */
const SEARCH_ASPECT = 640 / 1306;
const ENGAGE_ASPECT = 640 / 1174;
const FOLLOW_ASPECT = 640 / 1306;
/** The phone case around the recording. */
const BEZEL = 7;
const CASE_RADIUS = 40;

export interface WarmupGuideProps {
  /** What the feed should be about, e.g. "college soccer recruiting"; null when the company has not said. */
  niche: string | null;
  onBack: () => void;
  onDone: () => void;
  busy?: boolean;
  /** Dev preview: the page it opens on. */
  startPage?: number;
}

const PAGES = 5;

/** Loaded when the guide opens and held until it closes, so a video page never waits on a load. */
function useGuidePlayer(source: number): VideoPlayer {
  return useVideoPlayer(source, (p) => {
    p.loop = false;
    p.muted = true;
    p.timeUpdateEventInterval = 0.1;
  });
}

/** A phone-shaped video that plays once from the start when its page opens; `onEnd` when it reaches the end. A tap replays it. */
function PhoneVideo({ player, aspect, height, onEnd }: { player: VideoPlayer; aspect: number; height: number; onEnd: () => void }) {
  const [progress, setProgress] = useState(0);
  const [ended, setEnded] = useState(false);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => {
    player.currentTime = 0;
    player.play();
    return () => player.pause();
  }, [player]);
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
  // `height` is the whole case; the screen sits inside the bezel at the recording's own shape.
  const screenH = height - BEZEL * 2;
  const screenW = Math.round(screenH * aspect);
  return (
    <View style={[styles.case, { width: screenW + BEZEL * 2, height }]}>
      <View style={styles.sideButton} />
      <Press onPress={ended ? replay : undefined} disabled={!ended} accessibilityRole="button" accessibilityLabel={ended ? 'Watch again' : 'Video'} style={[styles.screen, { width: screenW, height: screenH }]}>
        <VideoView player={player} nativeControls={false} contentFit="contain" allowsPictureInPicture={false} style={{ width: screenW, height: screenH, backgroundColor: color.white }} />
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
        {ended ? (
          <Animated.View entering={FadeIn.duration(200)} style={styles.replay}>
            <Icon name="replay" size={26} color={color.white} />
          </Animated.View>
        ) : null}
      </Press>
    </View>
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

export function WarmupGuide({ niche, onBack, onDone, busy = false, startPage = 0 }: WarmupGuideProps) {
  const { height } = useWindowDimensions();
  const [i, setI] = useState(Math.min(startPage, PAGES - 1));
  const searchPlayer = useGuidePlayer(SEARCH_VIDEO);
  const engagePlayer = useGuidePlayer(ENGAGE_VIDEO);
  const followPlayer = useGuidePlayer(FOLLOW_VIDEO);
  // Which videos were watched to the end; going back to one never locks it again.
  const [watched, setWatched] = useState<Record<number, boolean>>({});
  const last = i === PAGES - 1;
  const video = i >= 1 && i <= 3;
  const locked = video && !watched[i];
  const topic = niche?.trim() || 'your niche';
  // The video takes what the title, header and button leave.
  const videoH = Math.round(Math.min(height * 0.58, 540));

  const label = i === 0 ? 'Start' : last ? 'Start warming up' : 'Next';
  return (
    <Screen
      back={() => (i === 0 ? onBack() : setI(i - 1))}
      center={<Dots count={PAGES} at={i} />}
      footer={<Button label={label} disabled={busy || locked} onPress={() => (last ? onDone() : setI(i + 1))} />}
    >
      <Animated.View key={i} entering={video ? undefined : FadeIn.duration(220)} style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.screen, paddingBottom: 12 }}>
        {i === 0 ? (
          <>
            <View style={[styles.badge, { backgroundColor: color.amberTint }]}>
              <Icon name="local_fire_department" size={60} color={color.amber} />
            </View>
            <Title oneLine meta={'Follow 20 accounts in your niche before you post.\nWarm accounts get far more views'}>
              Time to warm up your accounts!
            </Title>
          </>
        ) : i === 1 ? (
          <>
            <PhoneVideo player={searchPlayer} aspect={SEARCH_ASPECT} height={videoH} onEnd={() => setWatched((w) => ({ ...w, 1: true }))} />
            <Title>{`Search ${topic.replace(/\s+(topics?|content)$/i, '')} topics`}</Title>
          </>
        ) : i === 2 ? (
          <>
            <PhoneVideo player={engagePlayer} aspect={ENGAGE_ASPECT} height={videoH} onEnd={() => setWatched((w) => ({ ...w, 2: true }))} />
            <Title meta={'Watch each video to the end.\nNever spam the buttons'}>Scroll, like, comment, save</Title>
          </>
        ) : i === 3 ? (
          <>
            <PhoneVideo player={followPlayer} aspect={FOLLOW_ASPECT} height={videoH} onEnd={() => setWatched((w) => ({ ...w, 3: true }))} />
            <Title meta={'20 accounts before you start posting.\nA few at a time, never all at once'}>Follow accounts in your niche</Title>
          </>
        ) : (
          <>
            <View style={[styles.badge, { backgroundColor: color.amberTint }]}>
              <Text style={styles.hours}>48h</Text>
            </View>
            <Title meta={'Follow 20 accounts in your niche.\nPosting stays locked until you do'}>Warm up for 2 days</Title>
          </>
        )}
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  case: { padding: BEZEL, borderRadius: CASE_RADIUS, backgroundColor: '#111114', ...shadow.card },
  sideButton: { position: 'absolute', right: -2, top: '22%', width: 3, height: 44, borderRadius: 2, backgroundColor: '#111114' },
  screen: { borderRadius: CASE_RADIUS - BEZEL, overflow: 'hidden', backgroundColor: color.white },
  track: { position: 'absolute', left: 14, right: 14, bottom: 12, height: 4, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: radius.pill, backgroundColor: color.white },
  replay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  hours: { fontSize: 40, lineHeight: 46, fontWeight: '800', letterSpacing: -1, color: color.amber, fontVariant: ['tabular-nums'] },
  badge: { width: 128, height: 128, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' },
  meta: { marginTop: 8, fontSize: 16, lineHeight: 22, fontWeight: '500', color: color.grey4, textAlign: 'center' },
});
