// iOS preview: the native composition plays the document 1:1 (image cells
// hold their time with empty ranges), so native time is store time. The
// store playhead is the single source of truth; a change that did not come
// from the player is a seek request (scrub, overlay tap, seekTo).
import { useEffect, useMemo, useRef, type JSX } from 'react';
import { StyleSheet } from 'react-native';

import { documentDurationMs, type VideoDocument } from '../../../../lib/edit-document';
import { useStudioStore } from '../../../../lib/studio-store';
import { resolveLocalUri } from '../../../../lib/studio-uploads';
import {
  VideoEditorPreview,
  hasNativeVideo,
  toNativeBlockTimeline,
  type PreviewErrorEvent,
  type PreviewTimeEvent,
  type VideoEditorPreviewHandle,
} from '../../../../modules/video-editor';
import { useJsClock, useThrottledValue } from './useJsClock';
import { toast } from '../../../v2/Toast';

const REBUILD_THROTTLE_MS = 80;
/** Scrub seeks are imprecise; a frame accurate seek follows once the hand rests. */
const PRECISE_SEEK_DELAY_MS = 140;

export function NativeStagePlayer(props: { doc: VideoDocument }): JSX.Element | null {
  const { doc } = props;
  const viewRef = useRef<VideoEditorPreviewHandle>(null);
  const playing = useStudioStore((s) => s.playing);
  const setPlayhead = useStudioStore((s) => s.setPlayhead);
  const setPlaying = useStudioStore((s) => s.setPlaying);

  // Each take as it is on this phone now: iOS moves the app's folder on an update, and a stored path goes stale.
  const assets = doc.assets;
  const here = useMemo(() => assets.map((a) => (a.kind === 'video' && a.localUri ? { ...a, localUri: resolveLocalUri(a.localUri) } : a)), [assets]);
  const timeline = useMemo(() => toNativeBlockTimeline({ ...doc, assets: here }), [doc, here]);
  const shown = useThrottledValue(timeline, REBUILD_THROTTLE_MS);
  const hasVideo = hasNativeVideo(shown);
  const totalMs = documentDurationMs(doc);
  useJsClock(!hasVideo, totalMs);

  const lastEmitted = useRef(-1);
  const warned = useRef(false);
  const preciseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!hasVideo) return;
    const unsubscribe = useStudioStore.subscribe((state, prev) => {
      const ms = state.playheadMs;
      if (ms === prev.playheadMs || ms === lastEmitted.current) return;
      void viewRef.current?.seekTo(ms, false).catch(() => undefined);
      if (preciseTimer.current) clearTimeout(preciseTimer.current);
      preciseTimer.current = setTimeout(() => {
        preciseTimer.current = null;
        void viewRef.current?.seekTo(ms, true).catch(() => undefined);
      }, PRECISE_SEEK_DELAY_MS);
    });
    return () => {
      unsubscribe();
      if (preciseTimer.current) clearTimeout(preciseTimer.current);
    };
  }, [hasVideo]);

  if (!VideoEditorPreview || !hasVideo) return null;

  const onTime = (e: PreviewTimeEvent) => {
    const ms = Math.max(0, Math.round(e.nativeEvent.positionMs));
    lastEmitted.current = ms;
    setPlayhead(ms);
  };
  const onError = (_e: PreviewErrorEvent) => {
    // One notice per editor visit; the timeline keeps working without the preview.
    if (warned.current) return;
    warned.current = true;
    toast.error('Preview could not play this clip');
  };

  return (
    <VideoEditorPreview
      ref={viewRef}
      timeline={shown}
      playing={playing}
      onTime={onTime}
      onEnd={() => {
        // Park on the last frame's time so the clock reads the full length and Play starts over.
        lastEmitted.current = totalMs;
        setPlayhead(totalMs);
        setPlaying(false);
      }}
      onError={onError}
      style={StyleSheet.absoluteFill}
    />
  );
}
