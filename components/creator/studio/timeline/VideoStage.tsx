// The 9:16 preview frame: player underneath (native composition on iOS,
// expo-video elsewhere), image cells over it, then the caller's overlay
// layer. A tap on the frame lets go of a selected overlay, else toggles
// playback. Drives playheadMs and playing in the store.
import { forwardRef, useImperativeHandle, useMemo, useState, type JSX, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import { documentDurationMs, type VideoDocument } from '../../../../lib/edit-document';
import { useStudioStore } from '../../../../lib/studio-store';
import { isVideoEditorAvailable } from '../../../../modules/video-editor';
import { FrameFit } from '../../slides/FrameFit';
import { useEvent } from '../../editor/useEvent';
import { FallbackStagePlayer } from './FallbackStagePlayer';
import { ImageCells } from './ImageCells';
import { NativeStagePlayer } from './NativeStagePlayer';
import { clamp } from './geometry';
import { editor } from '../../../../theme/v2';

export type VideoStageHandle = { seekTo(ms: number): void };

export type VideoStageProps = { doc: VideoDocument; children?: ReactNode };

const useNative = Platform.OS === 'ios' && isVideoEditorAvailable();

/** This close to the end counts as the end: Play starts over instead of playing nothing. */
export const END_SLACK_MS = 60;

/** Play from where the playhead is, or from the start when it sits at the end; pause when playing. */
export function togglePlayback(): void {
  const store = useStudioStore.getState();
  const total = store.document?.format === 'video' ? documentDurationMs(store.document) : 0;
  if (total === 0) return;
  if (store.playing) {
    store.setPlaying(false);
    return;
  }
  if (store.playheadMs >= total - END_SLACK_MS) store.setPlayhead(0);
  store.setPlaying(true);
}

export const VideoStage = forwardRef<VideoStageHandle, VideoStageProps>(function VideoStage(
  props,
  ref,
): JSX.Element {
  const { doc, children } = props;
  const playing = useStudioStore((s) => s.playing);
  const setPlayhead = useStudioStore((s) => s.setPlayhead);
  const totalMs = documentDurationMs(doc);
  const [card, setCard] = useState<{ w: number; h: number } | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      seekTo(ms: number) {
        setPlayhead(clamp(ms, 0, totalMs));
      },
    }),
    [setPlayhead, totalMs],
  );

  const onTap = useEvent(() => {
    const store = useStudioStore.getState();
    if (store.selection?.kind === 'overlay') store.select(null);
    else togglePlayback();
  });
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(300)
        .onEnd((_e, success) => {
          if (success) runOnJS(onTap)();
        }),
    [onTap],
  );

  return (
    <FrameFit style={styles.area} frameStyle={styles.card}>
      <GestureDetector gesture={tap}>
        <View
          accessibilityLabel={playing ? 'Pause preview' : 'Play preview'}
          onLayout={(e) => setCard({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          style={StyleSheet.absoluteFill}
        >
          {useNative ? <NativeStagePlayer doc={doc} /> : <FallbackStagePlayer doc={doc} />}
          {card ? <ImageCells doc={doc} stageWidth={card.w} stageHeight={card.h} /> : null}
          {children ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
              {children}
            </View>
          ) : null}
        </View>
      </GestureDetector>
    </FrameFit>
  );
});

const styles = StyleSheet.create({
  area: { flex: 1, minHeight: 0, marginHorizontal: 24, marginTop: 4, marginBottom: 2 },
  card: { borderRadius: 14, overflow: 'hidden', backgroundColor: editor.stage },
});
