// Recorded takes played back. ClipLoop is one take on a loop, under the words
// of a Long Text once it is filmed. ClipsPreview is the whole post before the
// editor: every take back to back in the frame that posts, with no gap between
// them (the next take is already loaded in a second player), Back to the
// camera with every clip still there, Next to the editor.
import { useEffect, useRef, useState, type JSX } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

import { color, editor } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';

export function ClipLoop({ uri, muted = false }: { uri: string; muted?: boolean }): JSX.Element {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.play();
  });
  return <VideoView player={player} nativeControls={false} contentFit="cover" style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

export type PreviewFrame = { left: number; top: number; width: number; height: number; radius: number };

export function ClipsPreview({ uris, frame, nextLabel = 'Next', busy = false, onBack, onNext }: { uris: string[]; frame: PreviewFrame; nextLabel?: string; busy?: boolean; onBack: () => void; onNext: () => void }): JSX.Element {
  // The takes as they were when the preview opened.
  const [list] = useState(uris);
  const n = list.length;
  const a = useVideoPlayer(list[0] ?? null, (p) => {
    p.loop = n === 1;
    p.timeUpdateEventInterval = 0.1;
    p.play();
  });
  const b = useVideoPlayer(list[1] ?? null, (p) => {
    p.timeUpdateEventInterval = 0.1;
  });
  /** Which player is showing, and which take it plays. */
  const [front, setFront] = useState<0 | 1>(0);
  const [at, setAt] = useState(0);
  const [frac, setFrac] = useState(0);
  const [paused, setPaused] = useState(false);
  const state = useRef({ front: 0 as 0 | 1, at: 0 });

  useEffect(() => {
    if (n < 2) return;
    const players = [a, b] as const;
    const subs = players.map((p, i) =>
      p.addListener('playToEnd', () => {
        if (state.current.front !== i) return;
        // The other player already holds the next take: show it, then load the one after into this one.
        const other = (i === 0 ? 1 : 0) as 0 | 1;
        const next = (state.current.at + 1) % n;
        state.current = { front: other, at: next };
        players[other].play();
        setFront(other);
        setAt(next);
        setFrac(0);
        void p
          .replaceAsync(list[(next + 1) % n])
          .then(() => {
            p.pause();
            p.currentTime = 0;
          })
          .catch(() => undefined);
      }),
    );
    return () => subs.forEach((s) => s.remove());
  }, [a, b, n, list]);

  useEffect(() => {
    const players = [a, b] as const;
    const subs = players.map((p, i) =>
      p.addListener('timeUpdate', ({ currentTime }) => {
        if (state.current.front !== i) return;
        const d = p.duration;
        if (d > 0) setFrac(Math.max(0, Math.min(1, currentTime / d)));
      }),
    );
    return () => subs.forEach((s) => s.remove());
  }, [a, b]);

  const toggle = () => {
    const p = front === 0 ? a : b;
    if (paused) p.play();
    else p.pause();
    setPaused(!paused);
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: editor.black }]}>
      <View style={{ position: 'absolute', left: frame.left, top: frame.top, width: frame.width, height: frame.height, borderRadius: frame.radius, overflow: 'hidden', backgroundColor: editor.black }}>
        <VideoView player={b} nativeControls={false} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: front === 1 ? 1 : 0 }]} pointerEvents="none" />
        <VideoView player={a} nativeControls={false} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: front === 0 ? 1 : 0 }]} pointerEvents="none" />
        <Pressable accessibilityRole="button" accessibilityLabel={paused ? 'Play' : 'Pause'} onPress={toggle} style={StyleSheet.absoluteFill} />
        {paused ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <Icon name="play_arrow" size={72} color={editor.w85} />
          </View>
        ) : null}
        {/* One bar per take, filling as it plays. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 10, right: 10, top: 8, height: 3, flexDirection: 'row', gap: 3 }}>
          {list.map((_, i) => (
            <View key={i} style={{ flex: 1, borderRadius: 2, backgroundColor: editor.w40, overflow: 'hidden' }}>
              <View style={{ height: '100%', width: `${(i < at ? 1 : i === at ? frac : 0) * 100}%`, backgroundColor: editor.white }} />
            </View>
          ))}
        </View>
        <Press accessibilityRole="button" accessibilityLabel="Back" disabled={busy} onPress={onBack} style={{ position: 'absolute', left: 6, top: 18, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="chevron_left" size={34} color={editor.white} style={SHADOW} />
        </Press>
        <Press accessibilityRole="button" accessibilityLabel={nextLabel} disabled={busy} onPress={onNext} style={{ position: 'absolute', right: 16, bottom: 20, height: 48, paddingLeft: 22, paddingRight: 18, borderRadius: 999, backgroundColor: color.blue, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {busy ? <ActivityIndicator size="small" color={editor.white} style={{ marginRight: 4 }} /> : null}
          <Text style={{ fontSize: 16, fontWeight: '700', color: editor.white }}>{nextLabel}</Text>
          {!busy ? <Icon name="arrow_forward" size={20} weight={700} color={editor.white} /> : null}
        </Press>
      </View>
    </View>
  );
}

const SHADOW = { textShadowColor: editor.k50, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 } as const;
