// Android (and any build without the native module): expo-video plays cell 0
// of the block under the playhead at its speed; splits show one cell and
// image blocks run on the JS clock. A clip whose local file is gone plays
// from its upload. Preview only; the server render is exact.
//
// The file is loaded only when it changes. A trim, a split or the next block
// of the same take only moves the player, and only when it is not already on
// the right frame, so a cut inside one take plays straight through.
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  assetById,
  blockAt,
  blockRanges,
  documentDurationMs,
  type VideoDocument,
} from '../../../../lib/edit-document';
import { useStudioStore } from '../../../../lib/studio-store';
import { resolveLocalUri } from '../../../../lib/studio-uploads';
import { supabase } from '../../../../lib/supabase';
import { useJsClock } from './useJsClock';

/** A player this close to the wanted frame is left alone. */
const SEEK_SLACK_S = 0.12;

const signedVideos = new Map<string, Promise<string>>();

function signVideo(path: string): Promise<string> {
  const hit = signedVideos.get(path);
  if (hit) return hit;
  const pending = supabase.storage
    .from('videos')
    .createSignedUrl(path, 3600)
    .then(({ data, error }) => {
      if (error || !data) throw error ?? new Error('could not sign');
      return data.signedUrl;
    });
  pending.catch(() => signedVideos.delete(path));
  signedVideos.set(path, pending);
  return pending;
}

/** Local file when it is still there, else a signed URL for the upload. */
function usePlayableUri(localUri: string | null, storagePath: string | null): string | null {
  const local = useMemo(() => resolveLocalUri(localUri), [localUri]);
  const remotePath = local ? null : storagePath;
  const [signed, setSigned] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!remotePath) return;
    let alive = true;
    signVideo(remotePath)
      .then((url) => {
        if (alive) setSigned({ path: remotePath, url });
      })
      // No signed URL means no preview frame; the clip itself is untouched.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [remotePath]);
  return local ?? (remotePath && signed?.path === remotePath ? signed.url : null);
}

type Segment = { startMs: number; endMs: number; inMs: number; speed: number; muted: boolean; totalMs: number };

/** Source time, in seconds, for an output time inside a segment. */
export function sourceSeconds(seg: Pick<Segment, 'startMs' | 'endMs' | 'inMs' | 'speed'>, playheadMs: number): number {
  const offset = Math.max(0, Math.min(seg.endMs - seg.startMs, playheadMs - seg.startMs));
  return (seg.inMs + offset * seg.speed) / 1000;
}

function tune(player: VideoPlayer, muted: boolean, rate: number): void {
  player.muted = muted;
  player.playbackRate = rate;
}

/** Move the player unless it already sits on that frame. */
function seek(player: VideoPlayer, seconds: number, slack = 0): void {
  if (Math.abs(player.currentTime - seconds) > slack) player.currentTime = seconds;
}

export function FallbackStagePlayer(props: { doc: VideoDocument }): JSX.Element | null {
  const { doc } = props;
  const totalMs = documentDurationMs(doc);
  const ranges = useMemo(() => blockRanges(doc), [doc]);
  const blockId = useStudioStore((s) => blockAt(doc, s.playheadMs)?.block.id ?? null);
  const playing = useStudioStore((s) => s.playing);

  const range = ranges.find((r) => r.block.id === blockId) ?? null;
  const cell = range?.block.cells[0] ?? null;
  const asset = cell ? assetById(doc, cell.assetId) : null;
  const source = usePlayableUri(asset?.kind === 'video' ? asset.localUri : null, asset?.kind === 'video' ? asset.storagePath : null);
  /** A file the player could not open. Its clip runs on the clock like a picture, so playback never hangs on it. */
  const [broken, setBroken] = useState<string | null>(null);
  const uri = source !== null && source !== broken ? source : null;
  const startMs = range?.startMs ?? 0;
  const endMs = range?.endMs ?? 0;
  const inMs = cell?.inMs ?? 0;
  const speed = cell?.speed ?? 1;
  const muted = cell?.muted ?? true;

  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.033;
    p.loop = false;
  });
  useJsClock(uri === null, totalMs);

  const lastEmitted = useRef(-1);
  /** The file the player holds once it is ready; null while one loads. */
  const loaded = useRef<string | null>(null);
  const seg = useRef<Segment>({ startMs, endMs, inMs, speed, muted, totalMs });
  useLayoutEffect(() => {
    seg.current = { startMs, endMs, inMs, speed, muted, totalMs };
  });

  useEffect(() => {
    loaded.current = null;
    if (!uri) {
      player.pause();
      return;
    }
    let alive = true;
    void player
      .replaceAsync({ uri })
      .then(() => {
        if (!alive) return;
        loaded.current = uri;
        const s = seg.current;
        const store = useStudioStore.getState();
        tune(player, s.muted, s.speed);
        seek(player, sourceSeconds(s, store.playheadMs));
        if (store.playing) player.play();
      })
      .catch(() => {
        if (alive) setBroken(uri);
      });
    const status = player.addListener('statusChange', (e) => {
      if (alive && e.status === 'error') setBroken(uri);
    });
    return () => {
      alive = false;
      status.remove();
    };
  }, [player, uri]);

  useEffect(() => {
    if (!uri || loaded.current !== uri) return;
    tune(player, muted, speed);
  }, [player, uri, muted, speed]);

  // Another block of the same file came under the playhead, or this one was trimmed.
  useEffect(() => {
    if (!uri || loaded.current !== uri) return;
    seek(player, sourceSeconds({ startMs, endMs, inMs, speed }, useStudioStore.getState().playheadMs), SEEK_SLACK_S);
  }, [player, uri, blockId, startMs, endMs, inMs, speed]);

  useEffect(() => {
    if (!uri) return;
    if (playing) player.play();
    else player.pause();
  }, [player, playing, uri]);

  useEffect(() => {
    if (!uri) return;
    const advance = (ms: number) => {
      const { setPlayhead, setPlaying } = useStudioStore.getState();
      const s = seg.current;
      if (ms >= s.totalMs) {
        lastEmitted.current = s.totalMs;
        setPlayhead(s.totalMs);
        setPlaying(false);
        return;
      }
      lastEmitted.current = Math.round(ms);
      setPlayhead(ms);
    };
    const time = player.addListener('timeUpdate', (e) => {
      // Ticks from a paused player are the echo of a seek, not playback.
      if (loaded.current !== uri || !useStudioStore.getState().playing) return;
      const s = seg.current;
      const ms = s.startMs + (e.currentTime * 1000 - s.inMs) / s.speed;
      advance(ms >= s.endMs ? s.endMs : Math.max(s.startMs, ms));
    });
    const end = player.addListener('playToEnd', () => {
      if (loaded.current === uri && useStudioStore.getState().playing) advance(seg.current.endMs);
    });
    return () => {
      time.remove();
      end.remove();
    };
  }, [player, uri]);

  // A playhead change that did not come from the player is a seek.
  useEffect(() => {
    if (!uri) return;
    return useStudioStore.subscribe((state, prev) => {
      const ms = state.playheadMs;
      if (ms === prev.playheadMs || ms === lastEmitted.current || loaded.current !== uri) return;
      const s = seg.current;
      if (ms < s.startMs || ms > s.endMs) return;
      seek(player, sourceSeconds(s, ms));
    });
  }, [player, uri]);

  if (!uri) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <VideoView player={player} nativeControls={false} contentFit="cover" style={styles.fill} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
});
