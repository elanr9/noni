import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import type { CameraView } from 'expo-camera';
import * as Brightness from 'expo-brightness';
import { Directory, File, Paths } from 'expo-file-system';

import type { MediaAsset } from '../../../../lib/edit-document';
import { MAX_CLIP_MS, MIN_TAKE_MS, RECORD_ARM_MS, STOP_WATCHDOG_MS } from './constants';
import { videoAsset } from './media-assets';
import { dialog } from '../../../v2/Dialog';

export type RecorderPhase = 'idle' | 'starting' | 'recording' | 'saving';

export type Recorder = {
  phase: RecorderPhase;
  /** Wall-clock start of the live take, null unless recording. */
  startedAt: number | null;
  start(): void;
  stop(): void;
};

type Params = {
  cameraRef: RefObject<CameraView | null>;
  cameraReadyAt: number | null;
  /** True when the creator wants flash on the front camera: max screen brightness. */
  frontFlash: boolean;
  onAsset(asset: MediaAsset): void;
};

/**
 * Camera takes land in the cache directory, which the OS may purge before
 * the upload. Move each take into the documents directory; if that fails the
 * cache file is used as it is.
 */
async function keepTake(uri: string): Promise<string> {
  try {
    const dir = new Directory(Paths.document, 'noni-takes');
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(uri);
    await file.move(dir);
    return file.uri;
  } catch {
    // The cache copy still works for this session; the upload reads it soon.
    return uri;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function useRecorder({ cameraRef, cameraReadyAt, frontFlash, onAsset }: Params): Recorder {
  const [phase, setPhaseState] = useState<RecorderPhase>('idle');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const phaseRef = useRef<RecorderPhase>('idle');
  const sessionRef = useRef(0);
  const cancelRef = useRef(false);
  const recordStartAtRef = useRef(0);
  const prevBrightnessRef = useRef<number | null>(null);
  const stopDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAssetRef = useRef(onAsset);
  /** False once the screen is gone: state is left alone, but a take still on its way is kept. */
  const mountedRef = useRef(true);
  /** The session the stop watchdog gave up on; its take is still kept if it turns up. */
  const stalledRef = useRef(0);

  useEffect(() => {
    onAssetRef.current = onAsset;
  }, [onAsset]);

  const setPhase = useCallback((next: RecorderPhase) => {
    phaseRef.current = next;
    if (mountedRef.current) setPhaseState(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (stopDelayRef.current) clearTimeout(stopDelayRef.current);
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    stopDelayRef.current = null;
    watchdogRef.current = null;
  }, []);

  const restoreBrightness = useCallback(async () => {
    const prev = prevBrightnessRef.current;
    prevBrightnessRef.current = null;
    if (prev === null) return;
    try {
      await Brightness.setBrightnessAsync(prev);
    } catch {
      // Nothing to do; the system resets brightness when the app backgrounds.
    }
  }, []);

  // Leaving mid take: stop the camera while it is still mounted so the file
  // is finished, and let the result through. A take is never dropped because
  // the screen closed.
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Read at cleanup on purpose: it is the camera that is mounted right now, about to go.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (phaseRef.current === 'recording') cameraRef.current?.stopRecording();
    };
  }, [cameraRef]);
  useEffect(
    () => () => {
      clearTimers();
      void restoreBrightness();
    },
    [clearTimers, restoreBrightness],
  );

  const start = useCallback(() => {
    const cam = cameraRef.current;
    if (!cam || phaseRef.current !== 'idle' || cameraReadyAt === null) return;
    const session = ++sessionRef.current;
    cancelRef.current = false;
    setPhase('starting');

    void (async () => {
      if (frontFlash) {
        try {
          prevBrightnessRef.current = await Brightness.getBrightnessAsync();
          await Brightness.setBrightnessAsync(1);
        } catch {
          prevBrightnessRef.current = null;
        }
      }
      const armWait = Math.max(0, cameraReadyAt + RECORD_ARM_MS - Date.now());
      if (armWait > 0) await sleep(armWait);
      if (sessionRef.current !== session) return;
      if (cancelRef.current) {
        await restoreBrightness();
        setPhase('idle');
        return;
      }
      if (!mountedRef.current) return;
      const begunAt = Date.now();
      recordStartAtRef.current = begunAt;
      setStartedAt(begunAt);
      setPhase('recording');
      try {
        const result = await cam.recordAsync({ codec: 'avc1', maxDuration: MAX_CLIP_MS / 1000 });
        // A result for a session that was replaced is only kept when the watchdog gave up on it too early.
        const current = sessionRef.current === session;
        const late = stalledRef.current === session;
        if (!current && !late) return;
        if (current) {
          clearTimers();
          if (mountedRef.current) setStartedAt(null);
        }
        if (result?.uri) {
          if (current) setPhase('saving');
          const asset = await videoAsset(await keepTake(result.uri), Math.max(MIN_TAKE_MS, Date.now() - begunAt));
          onAssetRef.current(asset);
        } else if (current && mountedRef.current) {
          dialog.alert('Clip not saved', 'Record it again.');
        }
      } catch (e) {
        if (sessionRef.current !== session || !mountedRef.current) return;
        dialog.alert('Recording failed', e instanceof Error ? e.message : 'Try again.');
      } finally {
        if (sessionRef.current === session) {
          clearTimers();
          if (mountedRef.current) setStartedAt(null);
          setPhase('idle');
          void restoreBrightness();
        }
      }
    })();
  }, [cameraRef, cameraReadyAt, frontFlash, clearTimers, restoreBrightness, setPhase]);

  const stop = useCallback(() => {
    const current = phaseRef.current;
    if (current === 'starting') {
      cancelRef.current = true;
      return;
    }
    if (current !== 'recording' || stopDelayRef.current) return;
    // A stop right after start hands AVFoundation nothing to write.
    const stopIn = Math.max(0, MIN_TAKE_MS - (Date.now() - recordStartAtRef.current));
    stopDelayRef.current = setTimeout(() => {
      stopDelayRef.current = null;
      cameraRef.current?.stopRecording();
    }, stopIn);
    watchdogRef.current = setTimeout(() => {
      if (phaseRef.current !== 'recording') return;
      stalledRef.current = sessionRef.current;
      sessionRef.current += 1;
      clearTimers();
      setStartedAt(null);
      setPhase('idle');
      void restoreBrightness();
      dialog.alert('Camera stalled', 'Record it again.');
    }, STOP_WATCHDOG_MS + stopIn);
  }, [cameraRef, clearTimers, restoreBrightness, setPhase]);

  return { phase, startedAt, start, stop };
}
