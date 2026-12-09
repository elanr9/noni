// Android, Expo Go and any build without the native module: expo-video plays
// cell 0 of the block under the playhead at its speed; splits show one cell
// and image blocks run on the JS clock. A clip whose local file is gone plays
// from its upload. Preview only; the server render is exact.
//
// Two players take turns. The one under the playhead plays its clip while
// the other already holds the clip the next cut goes to, loaded and resting
// on its first frame. The waiting one is started, silent and out of sight, as
// long before the cut as a player takes to get going, so it is already moving
// when the cut comes. At the cut its picture and sound are switched in
// directly, without waiting for the screen to draw, so playback runs through
// every cut: between two files and between two parts of one file alike. Clips that
// carry straight on in the same file (a split that was not trimmed) stay on
// one player and are not a cut at all.
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';

import {
  assetById,
  blockAt,
  blockRanges,
  documentDurationMs,
  type VideoDocument,
} from '../../../../lib/edit-document';
import { END_SLACK_S, STALL_CHECK_MS, STALL_TRIES } from './stall';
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

type Segment = { startMs: number; endMs: number; inMs: number; speed: number; muted: boolean };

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

/** The last playhead a player wrote, so both can tell a player's own echo from a seek. One editor is open at a time. */
const emitted = { ms: -1 };
/** Each player's "start now", for the other to call ahead of a cut. Silent until the cut when started early. */
const starters: (((silent: boolean) => void) | null)[] = [null, null];
/** Each player's "your sound is on", for the other to call at the cut. */
const voicers: ((() => void) | null)[] = [null, null];
/** How long a resting player takes to show a moving picture after it is told to play. Measured at every cut. */
const lag = { ms: 90, askedAt: 0, slot: -1 };
const LAG_MIN_MS = 20;
const LAG_MAX_MS = 450;
/** The picture changes over this long before the cut: the time the change takes to reach the screen. */
const SWAP_MS = 30;
/** A waiting player opens its next file this long after a cut, so the load does not land on the cut itself. */
const PRELOAD_DELAY_MS = 150;
/** Two clips of one file this close in source time carry straight on: no cut. */
const CONTIGUOUS_MS = 45;

type Take = { id: string; localUri: string | null; storagePath: string | null };
type Job = { take: Take; seg: Segment };

/**
 * One of the two players. Under the playhead it plays its clip and moves the playhead; waiting, it rests silent on
 * the first frame of the clip it will play next.
 */
function Slot(props: {
  n: 0 | 1;
  job: Job | null;
  active: boolean;
  /** The clip after this one starts on the other player. */
  handsOver: boolean;
  totalMs: number;
  /** Which player's picture is in front. Set straight from a cut. */
  front: SharedValue<number>;
  onBroken: (id: string) => void;
}): JSX.Element | null {
  const { n, job, active, handsOver, totalMs, front, onBroken } = props;
  const take = job?.take ?? null;
  const takeId = take?.id ?? null;
  const uri = usePlayableUri(take?.localUri ?? null, take?.storagePath ?? null);
  const playing = useStudioStore((s) => s.playing);
  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.016;
    p.loop = false;
    // Play means play now: no holding back to fill a buffer first.
    p.bufferOptions = { waitsToMinimizeStalling: false };
  });
  /** This player started the other one ahead of the cut its clip ends on. */
  const handed = useRef(false);
  /** This player was started ahead of its cut and is running out of sight. */
  const early = useRef(false);
  /** This player is having its trial run: a short silent start out of sight, right after its file opens. */
  const priming = useRef(false);
  /** The file the player holds once it is ready; null while one loads. */
  const loaded = useRef<string | null>(null);
  const live = useRef({ active, seg: job?.seg ?? null, totalMs, handsOver, uri });
  useLayoutEffect(() => {
    live.current = { active, seg: job?.seg ?? null, totalMs, handsOver, uri };
  });

  /** Put the player where it belongs right now. */
  const settle = useCallback(() => {
    const now = live.current;
    if (!now.seg) return;
    const store = useStudioStore.getState();
    const running = early.current;
    handed.current = false;
    early.current = false;
    priming.current = false;
    if (!now.active) {
      player.pause();
      tune(player, true, 1);
      seek(player, now.seg.inMs / 1000, 0.02);
      return;
    }
    tune(player, now.seg.muted, now.seg.speed);
    // Started ahead of its cut and already moving: it is never pulled back, that would show as a stop.
    if (!(running && store.playing && player.playing)) seek(player, sourceSeconds(now.seg, store.playheadMs), SEEK_SLACK_S);
    if (store.playing) player.play();
    else player.pause();
  }, [player]);

  const advance = useCallback((ms: number) => {
    const { setPlayhead, setPlaying } = useStudioStore.getState();
    const total = live.current.totalMs;
    if (ms >= total) {
      emitted.ms = total;
      setPlayhead(total);
      setPlaying(false);
      return;
    }
    emitted.ms = Math.round(ms);
    setPlayhead(ms);
  }, []);

  // The other player calls these around a cut: this one is waiting on its first frame and goes at once.
  useEffect(() => {
    starters[n] = (silent) => {
      const now = live.current;
      if (!now.seg || !now.uri || loaded.current !== now.uri) return;
      tune(player, silent || now.seg.muted, now.seg.speed);
      // Still on its trial run: it has moved past its first frame, so it goes back there or the clip starts late.
      if (priming.current) {
        priming.current = false;
        seek(player, now.seg.inMs / 1000, 0.02);
      }
      early.current = true;
      lag.askedAt = performance.now();
      lag.slot = n;
      player.play();
    };
    voicers[n] = () => {
      const now = live.current;
      if (now.seg) tune(player, now.seg.muted, now.seg.speed);
    };
    return () => {
      starters[n] = null;
      voicers[n] = null;
    };
  }, [n, player]);

  /** The clip is over: the other player's picture and sound come in, and the playhead moves on. */
  const cut = useCallback(() => {
    const now = live.current;
    if (!now.seg) return;
    if (now.handsOver) {
      const other = n === 0 ? 1 : 0;
      if (handed.current) voicers[other]?.();
      else starters[other]?.(false);
      handed.current = true;
      front.set(other);
      tune(player, true, now.seg.speed);
    }
    advance(now.seg.endMs);
  }, [n, player, front, advance]);

  useEffect(() => {
    if (!uri) return;
    if (loaded.current === uri) return;
    loaded.current = null;
    let alive = true;
    const load = () => {
      void player
        .replaceAsync({ uri })
        .then(() => {
          if (!alive) return;
          loaded.current = uri;
          settle();
          // A waiting player gets a trial run: its first start is the slow one, so the cut itself gets a quick
          // start. The trial is not timed: its slow start would make the next cut start the player too early,
          // and the first part of the clip would be skipped.
          if (live.current.active) return;
          priming.current = true;
          player.play();
        })
        .catch(() => {
          if (alive && takeId) onBroken(takeId);
        });
    };
    // Under the playhead it is wanted now. Waiting, it lets the cut that just happened get going first.
    const timer = live.current.active ? null : setTimeout(load, PRELOAD_DELAY_MS);
    if (!timer) load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [player, n, uri, settle, onBroken, takeId]);

  useEffect(() => {
    const status = player.addListener('statusChange', (e) => {
      if (e.status === 'error' && takeId) onBroken(takeId);
    });
    return () => status.remove();
  }, [player, onBroken, takeId]);

  // It came under the playhead or left it, its clip changed or was trimmed, or Play or Pause was pressed.
  const seg = job?.seg ?? null;
  useEffect(() => {
    if (!uri || loaded.current !== uri) return;
    settle();
  }, [uri, settle, active, playing, seg?.startMs, seg?.endMs, seg?.inMs, seg?.speed, seg?.muted]);

  useEffect(() => {
    const time = player.addListener('timeUpdate', (e) => {
      const now = live.current;
      const moved = !!now.seg && e.currentTime * 1000 > now.seg.inMs + 5;
      // Its first moving frame after being started ahead of a cut: that is how long a start takes on this phone.
      if (moved && now.seg && lag.slot === n) {
        const took = performance.now() - lag.askedAt - (e.currentTime * 1000 - now.seg.inMs) / now.seg.speed;
        lag.slot = -1;
        lag.ms = Math.max(LAG_MIN_MS, Math.min(LAG_MAX_MS, lag.ms * 0.4 + took * 0.6));
      }
      // The trial run moved: back to rest on the first frame.
      if (moved && priming.current) {
        priming.current = false;
        if (!early.current && !now.active) settle();
      }
      // Ticks from a paused or waiting player are the echo of a seek, not playback.
      if (!now.seg || !now.uri || loaded.current !== now.uri || !now.active || !useStudioStore.getState().playing) return;
      const s = now.seg;
      const ms = s.startMs + (e.currentTime * 1000 - s.inMs) / s.speed;
      if (ms >= s.endMs - (now.handsOver ? SWAP_MS : 0)) {
        cut();
        return;
      }
      if (now.handsOver && !handed.current && ms >= s.endMs - lag.ms) {
        handed.current = true;
        starters[n === 0 ? 1 : 0]?.(true);
      }
      advance(Math.max(s.startMs, ms));
    });
    const end = player.addListener('playToEnd', () => {
      const now = live.current;
      if (!now.seg || !now.active || !useStudioStore.getState().playing) return;
      cut();
    });
    return () => {
      time.remove();
      end.remove();
    };
  }, [player, n, advance, cut, settle]);

  // The button never says playing over a picture that stands still: a player that stopped by itself is started
  // again, and one that ran out of file before its clip ended hands on to the next clip.
  useEffect(() => {
    if (!uri || !active || !playing) return;
    let tries = 0;
    const id = setInterval(() => {
      const now = live.current;
      if (loaded.current !== uri || !now.active || !now.seg) return;
      if (player.playing) {
        tries = 0;
        return;
      }
      // It will not start: the button is told the truth.
      if (++tries > STALL_TRIES) {
        useStudioStore.getState().setPlaying(false);
        return;
      }
      const s = now.seg;
      const out = (s.inMs + (s.endMs - s.startMs) * s.speed) / 1000;
      const last = player.duration > 0 ? Math.min(out, player.duration) : out;
      if (player.currentTime >= last - END_SLACK_S) cut();
      else player.play();
    }, STALL_CHECK_MS);
    return () => clearInterval(id);
  }, [player, uri, active, playing, cut]);

  // A playhead change that did not come from a player is a seek.
  useEffect(() => {
    return useStudioStore.subscribe((state, prev) => {
      const ms = state.playheadMs;
      const now = live.current;
      if (ms === prev.playheadMs || ms === emitted.ms || !now.seg || !now.uri || loaded.current !== now.uri) return;
      if (!now.active) {
        // Started ahead of a cut the playhead then left: back to rest on its first frame.
        if (early.current) settle();
        return;
      }
      if (ms < now.seg.startMs || ms > now.seg.endMs) return;
      handed.current = false;
      seek(player, sourceSeconds(now.seg, ms));
    });
  }, [player, settle]);

  // The second player sits on top and shows only while its picture is the one in front.
  const shown = useAnimatedStyle(() => ({ opacity: n === 0 || front.get() === 1 ? 1 : 0 }), [n]);

  if (!uri) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, shown]} pointerEvents="none">
      <VideoView player={player} nativeControls={false} contentFit="cover" style={styles.fill} />
    </Animated.View>
  );
}

/** Which of the two players each clip plays on (null for a picture or a file that will not open), in block order. */
export function slotPlan(jobs: (Job | null)[]): (0 | 1 | null)[] {
  let slot: 0 | 1 = 0;
  let prev: { at: number; job: Job } | null = null;
  return jobs.map((job, i) => {
    if (!job) return null;
    if (prev) {
      const p = prev.job;
      const out = p.seg.inMs + (p.seg.endMs - p.seg.startMs) * p.seg.speed;
      const carriesOn = prev.at === i - 1 && p.take.id === job.take.id && p.seg.speed === job.seg.speed && Math.abs(job.seg.inMs - out) <= CONTIGUOUS_MS;
      if (!carriesOn) slot = slot === 0 ? 1 : 0;
    }
    prev = { at: i, job };
    return slot;
  });
}

export function FallbackStagePlayer(props: { doc: VideoDocument }): JSX.Element | null {
  const { doc } = props;
  const totalMs = documentDurationMs(doc);
  const ranges = useMemo(() => blockRanges(doc), [doc]);
  const blockId = useStudioStore((s) => blockAt(doc, s.playheadMs)?.block.id ?? null);
  /** Files a player could not open. Their clips run on the clock like a picture, so playback never hangs on one. */
  const [broken, setBroken] = useState<readonly string[]>([]);
  const onBroken = useCallback((id: string) => setBroken((all) => (all.includes(id) ? all : [...all, id])), []);

  const jobs = useMemo(
    () =>
      ranges.map((r): Job | null => {
        const cell = r.block.cells[0];
        const asset = cell ? assetById(doc, cell.assetId) : null;
        if (!cell || asset?.kind !== 'video' || broken.includes(asset.id)) return null;
        return {
          take: { id: asset.id, localUri: asset.localUri, storagePath: asset.storagePath },
          seg: { startMs: r.startMs, endMs: r.endMs, inMs: cell.inMs, speed: cell.speed, muted: cell.muted },
        };
      }),
    [doc, ranges, broken],
  );
  const plan = useMemo(() => slotPlan(jobs), [jobs]);

  const index = ranges.findIndex((r) => r.block.id === blockId);
  const current = index >= 0 ? jobs[index] : null;
  const on = index >= 0 ? plan[index] : null;
  // The next clip that needs the other player: it is opened now, so it is ready when its cut comes.
  let ahead = -1;
  for (let i = index + 1; i < jobs.length && ahead < 0; i++) {
    if (plan[i] !== null && plan[i] !== on) ahead = i;
  }
  const handsOver = on !== null && index + 1 < jobs.length && plan[index + 1] !== null && plan[index + 1] !== on;

  const currentUri = usePlayableUri(current?.take.localUri ?? null, current?.take.storagePath ?? null);
  useJsClock(currentUri === null, totalMs);

  // The picture in front follows the playhead; a cut sets it a moment sooner, straight from the player.
  const front = useSharedValue<number>(on ?? 0);
  useLayoutEffect(() => {
    if (on !== null) front.set(on);
  }, [front, on]);

  const slot = (n: 0 | 1): JSX.Element => {
    const mine = on === n;
    const job = mine ? current : ahead >= 0 && plan[ahead] === n ? jobs[ahead] : null;
    return <Slot key={n} n={n} job={job} active={mine} handsOver={mine && handsOver} totalMs={totalMs} front={front} onBroken={onBroken} />;
  };
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {slot(0)}
      {slot(1)}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
});
