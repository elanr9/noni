/* eslint-disable react-hooks/refs -- gesture closures read refs when they fire, never during render */
// Record (V2Library.jsx RecordScreen). Guided: one clip per line with the
// teleprompter card lighting words as they are said; Long Text and green
// screen video clips are timed. Outline and free: as many clips as you like,
// the script in a sheet. Retake drops the current clip; guided clips auto
// advance. Clips persist locally and to recording_drafts between launches.
//
// The camera fills the screen, so the 9:16 frame that posts is the screen's
// height by nine sixteenths of it, centred, with its sides off screen. Every
// preview of what will be on the post (the clip's words, the green screen
// picture) is laid out in that frame, so it sits against the face where the
// post will show it. A timer counts in, a pinch zooms, the screen stays awake
// while the camera is open, and any take can be watched back and deleted.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation } from 'expo-router';
import { CameraView, type CameraType } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as VideoThumbnails from 'expo-video-thumbnails';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { wordsSpokenBy } from '../../../Teleprompter';
import type { Brief, GsMedia, StText } from '../../../../lib/brief-library';
import { MAX_BLOCKS, type MediaAsset } from '../../../../lib/edit-document';
import { LONG_TEXT_SECONDS, longTextOverlay } from '../../../../lib/long-text';
import { color, editor, motion } from '../../../../theme/v2';
import { MediaFill } from '../../../admin/v2/newbrief/ClipFrame';
import { MediaPickerSheet } from '../../../admin/v2/newbrief/MediaPickerSheet';
import { PermissionGate } from '../../../creator/studio/capture/PermissionGate';
import { COUNTDOWN_OPTIONS, VIDEO_BITRATE, type CountdownSeconds } from '../../../creator/studio/capture/constants';
import { useCapturePermissions } from '../../../creator/studio/capture/useCapturePermissions';
import { useRecorder } from '../../../creator/studio/capture/useRecorder';
import { Button, Icon, Press, Sheet, tap, type IconName } from '../../../v2';
import { dialog } from '../../../v2/Dialog';
import { toast } from '../../../v2/Toast';
import { StTextBlock, StTextView } from '../../../v2/StTextView';
import { CaptionCard } from '../CaptionCard';
import { SentOverlay } from '../SentOverlay';
import { StageItem } from '../slideshow/StageItem';
import { MAX_SIZE, MIN_SIZE, TextMode } from '../slideshow/TextMode';
import { ClipLoop, ClipReview } from './ClipReview';
import { clipScreenTexts, clock, loadRecordDraft, recordDraftClearedSince, saveRecordDraft, type RecordClip, type RecordDraft, type RecordMode } from './model';

/** The Say this card lights 2.6 words a second. */
const SAY_SPEED = 0.65;
const RED = editor.tiktok;
/** Words a Say this row holds, and how many rows show at once: the card never grows over the face. */
const SAY_ROW = 5;
const SAY_ROWS = 3;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface RecordScreenProps {
  mode: RecordMode;
  brief: Brief | null;
  /** The creator's copy of a Long Text post; it can arrive after the camera opens. */
  initialText?: string;
  /** Local draft key: the brief id, or a free key. */
  draftKey: string;
  /** A video picked from the library arrives as the first clip. */
  initialClip?: MediaAsset | null;
  onClose: () => void;
  /** Hand the kept clips to the editor. */
  onNext: (clips: RecordClip[], draft: RecordDraft) => Promise<void> | void;
  /** Long Text: send from the caption sheet. `placed` is the text where the creator put it, null where Noni laid it out. Resolves once the server has it. */
  onSubmit: (clips: RecordClip[], text: string, placed: StText | null) => Promise<void>;
  /** Long Text: the post its caption is written for, made when the caption sheet opens. */
  ensurePost?: (draftAssignmentId: string | null) => Promise<{ id: string; caption?: string | null }>;
  companyId?: string | null;
  /** After the Sent moment. */
  onSent: () => void;
  /** Each kept clip, for the server side draft: the post it went to and where the upload landed. */
  onClip?: (clip: RecordClip, assignmentId: string | null) => Promise<{ assignmentId: string | null; storagePath: string | null }>;
  /** Label on the Next button (the editor's Add clip says "Add to edit"). */
  nextLabel?: string;
}

export function RecordScreen({ mode, brief, initialText = '', draftKey, initialClip = null, onClose, onNext, onSubmit, ensurePost, companyId, onSent, onClip, nextLabel }: RecordScreenProps) {
  const insets = useSafeAreaInsets();
  const { width: W, height: SH } = useWindowDimensions();
  useKeepAwake();
  const permissions = useCapturePermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const guided = mode === 'guided' && !!brief?.clips?.length;
  const lines = useMemo(() => (guided ? (brief?.clips ?? []) : []), [guided, brief]);
  const n = lines.length;
  const seven = guided && brief?.type === 'Long Text';

  const [draft, setDraft] = useState<RecordDraft | null>(null);
  const [facing, setFacing] = useState<CameraType>('front');
  const [cameraReadyAt, setCameraReadyAt] = useState<number | null>(null);
  const [liveMs, setLiveMs] = useState(0);
  const [script, setScript] = useState(false);
  const [gsPick, setGsPick] = useState(false);
  const [editText, setEditText] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [post, setPost] = useState<{ id: string; caption?: string | null } | null>(null);
  const [ltGuides, setLtGuides] = useState({ v: false, h: false });
  const ltPinch = useRef(0);
  const [busy, setBusy] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState(0);
  const [flash, setFlash] = useState(false);
  const [countdown, setCountdown] = useState<CountdownSeconds>(0);
  const [counting, setCounting] = useState<number | null>(null);
  const [review, setReview] = useState<RecordClip | null>(null);
  const draftRef = useRef<RecordDraft | null>(null);

  // Restore the local draft, seed the Long Text words and a library pick.
  useEffect(() => {
    let live = true;
    void loadRecordDraft(draftKey).then((d) => {
      if (!live) return;
      const base: RecordDraft = d ?? { clips: [], gsMap: {}, myText: '', ci: 0, assignmentId: null };
      if (initialClip && !base.clips.some((c) => c?.asset.localUri === initialClip.localUri)) base.clips = [...base.clips, { slot: base.clips.length, asset: initialClip, gs: null }];
      draftRef.current = base;
      saveRecordDraft(draftKey, base);
      setDraft(base);
      // Takes from another day, opened from scratch: carry on with them or start clean.
      if (d && mode === 'free' && !initialClip && d.clips.some(Boolean)) {
        dialog.alert('Continue your draft?', undefined, [
          {
            text: 'Start over',
            style: 'destructive',
            onPress: () => {
              const fresh: RecordDraft = { clips: [], gsMap: {}, myText: '', ci: 0, assignmentId: null };
              draftRef.current = fresh;
              saveRecordDraft(draftKey, fresh);
              setDraft(fresh);
            },
          },
          { text: 'Continue', style: 'cancel' },
        ]);
      }
    });
    return () => {
      live = false;
    };
  }, [draftKey, initialClip, mode]);

  /**
   * Every change to the draft: the ref is the truth, so a take that lands
   * between two renders (or after the screen is gone) is built on the latest
   * draft and written to the phone straight away, never on a stale copy.
   */
  const [openedAt] = useState(() => Date.now());
  const update = useCallback(
    (fn: (d: RecordDraft) => RecordDraft) => {
      const d = draftRef.current;
      if (!d) return;
      const next = fn(d);
      if (next === d) return;
      draftRef.current = next;
      // Next or Submit cleared this draft: a clip upload landing afterwards must not write it back.
      if (!recordDraftClearedSince(draftKey, openedAt)) saveRecordDraft(draftKey, next);
      setDraft(next);
    },
    [draftKey, openedAt],
  );

  const ci = draft?.ci ?? 0;
  const done = useMemo(() => draft?.clips ?? [], [draft]);
  const gsMap = useMemo(() => draft?.gsMap ?? {}, [draft]);
  // The creator's own edit wins; until they make one it is their copy of the master.
  const myText = draft?.myTextSet ? draft.myText : draft?.myText || initialText;
  // The Long Text on the camera: where the creator put it, or laid out to fit until they move, size or style it.
  const ltText: StText | null = seven && (editText || /\S/.test(myText)) ? (draft?.lt ? { ...draft.lt, text: myText } : { ...longTextOverlay(myText), text: myText }) : null;
  const gIdx = guided ? ci : done.length;
  const curLine = guided ? (lines[ci] ?? null) : null;
  // A green clip the manager gave no background still lets the creator pick one.
  const ownGs = !guided || (brief?.type === 'Greenscreen' && !curLine?.gs);
  const gsCur: GsMedia | null = curLine?.green ? (curLine.gs ?? null) : (gsMap[gIdx] ?? null);
  const greenOn = !!curLine?.green || !!gsMap[gIdx];
  const timed = seven || gsCur?.kind === 'video';
  const limitS = seven ? LONG_TEXT_SECONDS : gsCur?.kind === 'video' ? gsCur.dur : 0;

  /** A change to the Long Text. Typing alone keeps Noni's layout, so the size still follows the length; anything else pins it. */
  const setLt = (next: StText) => {
    const cur = ltText;
    const styled = !!cur && (next.size !== cur.size || next.x !== cur.x || next.y !== cur.y || next.style !== cur.style || next.font !== cur.font || next.color !== cur.color || next.align !== cur.align || next.spans.length > 0);
    update((d) => ({ ...d, myText: next.text, myTextSet: true, lt: d.lt || styled ? next : null }));
  };

  const handleAsset = (asset: MediaAsset) => {
    const d = draftRef.current;
    if (!d) return;
    const slot = guided ? d.ci : d.clips.length;
    const clip: RecordClip = { slot, asset, gs: guided && lines[slot]?.green ? (lines[slot].gs ?? null) : (d.gsMap[slot] ?? null) };
    update((x) => {
      const clips = x.clips.slice();
      clips[slot] = clip;
      // A green screen picked for one clip stays on for the next, until it is taken off.
      const carried = !guided && x.gsMap[slot] && !x.gsMap[slot + 1] ? { ...x.gsMap, [slot + 1]: x.gsMap[slot] } : x.gsMap;
      return { ...x, clips, gsMap: carried };
    });
    if (onClip) {
      void onClip(clip, d.assignmentId).then(({ assignmentId, storagePath }) => {
        update((x) => {
          // Only the take that was uploaded gets the path: a retake since then is a different file.
          const at = x.clips.findIndex((c) => c?.asset.id === asset.id);
          const clips = storagePath && at >= 0 ? x.clips.map((c, i) => (i === at && c ? { ...c, asset: { ...c.asset, storagePath } } : c)) : x.clips;
          const post = assignmentId && assignmentId !== x.assignmentId ? assignmentId : x.assignmentId;
          return clips === x.clips && post === x.assignmentId ? x : { ...x, clips, assignmentId: post };
        });
      });
    }
    if (guided && slot < n - 1) setTimeout(() => update((x) => (x.ci === slot ? { ...x, ci: slot + 1 } : x)), 350);
  };

  const recorder = useRecorder({ cameraRef, cameraReadyAt, frontFlash: flash && facing === 'front', onAsset: handleAsset });
  const rec = recorder.phase === 'recording' || recorder.phase === 'starting';
  const saving = recorder.phase === 'saving';

  useEffect(() => {
    if (recorder.startedAt === null) return;
    const startedAt = recorder.startedAt;
    const t = setInterval(() => setLiveMs(Date.now() - startedAt), 100);
    return () => {
      clearInterval(t);
      setLiveMs(0);
    };
  }, [recorder.startedAt]);

  // Timed clips stop themselves at the limit.
  const stop = recorder.stop;
  useEffect(() => {
    if (recorder.startedAt === null || !timed || limitS <= 0) return;
    const t = setTimeout(stop, Math.max(0, limitS * 1000 - (Date.now() - recorder.startedAt)));
    return () => clearTimeout(t);
  }, [recorder.startedAt, timed, limitS, stop]);

  // First frames for the strip, each asked for once.
  const thumbAsked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    for (const c of done) {
      const uri = c?.asset.localUri;
      if (!c || !uri || thumbAsked.current.has(c.asset.id)) continue;
      thumbAsked.current.add(c.asset.id);
      VideoThumbnails.getThumbnailAsync(uri, { time: 0, quality: 0.4 }).then(
        (t) => mounted.current && setThumbs((m) => ({ ...m, [c.asset.id]: t.uri })),
        () => undefined,
      );
    }
  }, [done]);

  // A take in flight is never thrown away by leaving: back waits for it.
  const navigation = useNavigation();
  const locked = rec || saving;
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !locked });
    if (!locked) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [navigation, locked]);

  const t = liveMs / 1000;
  const total = done.reduce((a, c) => a + (c?.asset.durationMs ?? 0), 0) / 1000;
  const kept = done.filter((c): c is RecordClip => !!c);
  const allDone = guided ? lines.every((_, i) => !!done[i]) : kept.length > 0;
  const words = curLine?.text ? curLine.text.split(/\s+/).filter(Boolean) : [];
  const lit = rec ? wordsSpokenBy(liveMs, SAY_SPEED) : -1;
  // A Long Text is drawn by its own layer below, where it can be moved and typed on.
  const screenTexts = seven ? [] : clipScreenTexts(curLine);

  const full = !guided && kept.length >= MAX_BLOCKS;
  const start = () => {
    if (cameraReadyAt === null || recorder.phase !== 'idle') return;
    tap();
    if (counting !== null) return setCounting(null);
    if (full) return toast.show(`A post holds ${MAX_BLOCKS} clips`);
    if (countdown > 0) return setCounting(countdown);
    recorder.start();
  };
  // The count in: one tick a second, then the take starts on its own. A tap on the button calls it off.
  const startNow = recorder.start;
  useEffect(() => {
    if (counting === null) return;
    if (counting <= 0) {
      const t0 = setTimeout(() => {
        setCounting(null);
        startNow();
      }, 0);
      return () => clearTimeout(t0);
    }
    const t1 = setTimeout(() => {
      tap();
      setCounting((c) => (c === null ? null : c - 1));
    }, 1000);
    return () => clearTimeout(t1);
  }, [counting, startNow]);

  // Pinch to zoom, from the zoom the pinch began at.
  const zoomRef = useRef({ base: 0, now: 0 });
  useEffect(() => {
    zoomRef.current.now = zoom;
  }, [zoom]);
  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => {
          zoomRef.current.base = zoomRef.current.now;
        })
        .onUpdate((e) => {
          const next = Math.max(0, Math.min(1, zoomRef.current.base + (e.scale - 1) * 0.35));
          if (Math.abs(next - zoomRef.current.now) > 0.004) setZoom(next);
        }),
    [],
  );

  /** Take a clip out, with an Undo that brings the file straight back. */
  const dropClip = (at: number) => {
    const d = draftRef.current;
    const dropped = d?.clips[at] ?? null;
    if (!d || !dropped) return;
    tap();
    update((x) => {
      const clips = x.clips.slice();
      if (guided) clips[at] = null;
      else clips.splice(at, 1);
      return { ...x, clips: clips.map((c, i) => (c && !guided ? { ...c, slot: i } : c)), ci: guided ? at : x.ci };
    });
    toast.show('Clip removed', {
      action: {
        label: 'Undo',
        onPress: () =>
          update((x) => {
            const clips = x.clips.slice();
            if (guided) {
              if (clips[at]) return x;
              clips[at] = dropped;
            } else {
              clips.splice(Math.min(at, clips.length), 0, dropped);
            }
            return { ...x, clips: clips.map((c, i) => (c && !guided ? { ...c, slot: i } : c)) };
          }),
      },
    });
  };
  // Retake is the clip in hand, or the one just filmed when auto advance has already moved on to an empty slot.
  const lastFilmed = (() => {
    for (let i = Math.min(ci, done.length) - 1; i >= 0; i--) if (done[i]) return i;
    return -1;
  })();
  const retakeAt = guided ? (done[ci] ? ci : lastFilmed) : kept.length - 1;
  const retake = () => {
    if (retakeAt >= 0) dropClip(retakeAt);
  };
  const finish = async () => {
    if (!draft || busy) return;
    setBusy(true);
    try {
      if (seven) {
        // The text is the post: one with none yet asks for it first.
        if (!/\S/.test(myText)) {
          setEditText(true);
          return;
        }
        // Watched back under its words; the caption is the last look before it goes.
        setSendOpen(true);
        if (!post && ensurePost) void ensurePost(draft.assignmentId).then(setPost).catch(() => undefined);
      } else {
        await onNext(kept, draft);
      }
    } catch (e) {
      toast.error(e instanceof Error ? `Could not continue. ${e.message}` : 'Could not continue', { label: 'Retry', onPress: () => void finishRef.current() });
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (sending) return;
    tap();
    setSending(true);
    try {
      await onSubmit(kept, myText, draftRef.current?.lt ?? null);
      setSendOpen(false);
      setSent(true);
      setTimeout(onSent, 1500);
    } catch (e) {
      toast.error(e instanceof Error ? `Could not send. ${e.message}` : 'Could not send. Try again.');
    } finally {
      setSending(false);
    }
  };
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  const flip = () => {
    // Flipping stops a recording, and a take being saved still needs the camera it came from.
    if (rec || saving) return;
    tap();
    setFacing((f) => (f === 'front' ? 'back' : 'front'));
    setCameraReadyAt(null);
  };

  // Record button: inner disc shrinks to a square while recording; a red ring fills on timed clips.
  const inner = useSharedValue(64);
  useEffect(() => {
    inner.set(withTiming(rec ? 30 : 64, { duration: 200, easing: motion.sheetEase }));
  }, [rec, inner]);
  const innerStyle = useAnimatedStyle(() => ({ width: inner.get(), height: inner.get(), borderRadius: rec ? 8 : 999 }));
  const blink = useSharedValue(1);
  useEffect(() => {
    blink.set(rec ? withRepeat(withTiming(0.2, { duration: 500, easing: Easing.steps(2) }), -1, true) : 1);
  }, [rec, blink]);
  const blinkStyle = useAnimatedStyle(() => ({ opacity: blink.get() }));
  const ringLen = 2 * Math.PI * 39.5;
  const progress = timed && rec && limitS > 0 ? Math.min(1, t / limitS) : 0;

  const scriptY = useSharedValue(1);
  useEffect(() => {
    scriptY.set(withTiming(script ? 0 : 1, { duration: 320, easing: motion.sheetEase }));
  }, [script, scriptY]);
  const scriptStyle = useAnimatedStyle(() => ({ transform: [{ translateY: scriptY.get() * 520 }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 1 - scriptY.get() }));

  const title = guided
    ? seven
      ? `${LONG_TEXT_SECONDS} second clip`
      : `Clip ${ci + 1} of ${n}${greenOn ? (gsCur?.kind === 'video' ? ` · ${gsCur.dur}s green screen` : ' · green screen') : ''}`
    : (brief?.title ?? 'New post');
  // The frame that posts: as tall as the screen, nine sixteenths as wide, centred, its sides off screen.
  const FH = SH;
  const FW = (SH * 9) / 16;
  const frameLeft = (W - FW) / 2;

  const canRetake = !rec && counting === null && retakeAt >= 0;
  const railBtn = (label: string, icon: IconName, on: boolean, onPress: () => void) => (
    <Press key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={{ alignItems: 'center', gap: 4, width: 56 }}>
      <View style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: on ? editor.white : editor.k45, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={on ? editor.black : editor.white} />
      </View>
      <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 13, fontWeight: '600', color: editor.white, textShadowColor: editor.k60, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}>{label}</Text>
    </Press>
  );
  // Say this shows three rows around the word being said, so it never grows over the face.
  const sayRows: string[][] = [];
  for (let i = 0; i < words.length; i += SAY_ROW) sayRows.push(words.slice(i, i + SAY_ROW));
  const sayFirst = Math.max(0, Math.min(Math.floor(Math.max(0, lit) / SAY_ROW) - 1, sayRows.length - SAY_ROWS));
  const sevenClip = seven && allDone && !rec ? (kept[0] ?? null) : null;
  // Thumbnails share the width, so a long post still shows whole with nothing to scroll.
  const tiles = guided ? n : Math.min(kept.length, 8);
  const tileW = Math.max(22, Math.min(44, Math.floor((W - 32 - Math.max(0, tiles - 1) * 6 - (guided ? 0 : 96)) / Math.max(1, tiles))));
  const tileH = Math.round(tileW * 1.32);

  return (
    <View style={{ flex: 1, backgroundColor: editor.black }}>
      {permissions.state === 'granted' ? (
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} mode="video" mute={false} mirror={facing === 'front'} zoom={zoom} enableTorch={flash && facing === 'back'} videoQuality="1080p" videoBitrate={VIDEO_BITRATE} onCameraReady={() => setCameraReadyAt(Date.now())} onMountError={(e) => toast.error(`The camera did not start. ${e.message}`)} />
      ) : permissions.state === 'loading' ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator color={editor.white} />
        </View>
      ) : (
        <PermissionGate permissions={permissions} />
      )}

      {/* The one Long Text take, playing back under its words once it is filmed. */}
      {sevenClip?.asset.localUri ? <ClipLoop key={sevenClip.asset.id} uri={sevenClip.asset.localUri} /> : null}

      {/* Pinch anywhere on the picture to zoom. */}
      {permissions.state === 'granted' ? (
        <GestureDetector gesture={pinch}>
          <View style={StyleSheet.absoluteFill} />
        </GestureDetector>
      ) : null}

      {/* What the post will carry, laid out in the frame that posts: the green screen picture where the edit puts it, and the clip's words. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: frameLeft, top: 0, width: FW, height: FH }}>
        {greenOn && gsCur ? (
          <View style={{ position: 'absolute', left: FW * 0.3, top: FH * 0.5 - FW * 0.25, width: FW * 0.4, height: FW * 0.5, borderRadius: FW * 0.025, overflow: 'hidden', boxShadow: `0 0 ${FW * 0.04}px ${editor.k40}` }}>
            <MediaFill src={gsCur.kind === 'video' ? (gsCur.poster ?? null) : gsCur.src} />
          </View>
        ) : null}
        {screenTexts.map((x) => (
          <StTextView key={x.id} x={x} width={FW} height={FH} />
        ))}
      </View>
      {greenOn && gsCur?.kind === 'video' ? (
        <View style={{ position: 'absolute', left: 16, right: 16, top: insets.top + 50, height: 3, borderRadius: 2, backgroundColor: editor.w25, overflow: 'hidden' }}>
          <View style={{ height: '100%', width: `${progress * 100}%`, backgroundColor: editor.white }} />
        </View>
      ) : null}

      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 140, backgroundColor: editor.k20 }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 260, backgroundColor: editor.k30 }} />

      {/* The Long Text, in the frame that posts: tap to type on it, drag to move it, pinch to size it. */}
      {ltText && !editText ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: frameLeft, top: 0, width: FW, height: FH }}>
          <View pointerEvents="none" style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1.5, marginLeft: -0.75, backgroundColor: editor.guide, opacity: ltGuides.v ? 1 : 0 }} />
          <View pointerEvents="none" style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1.5, marginTop: -0.75, backgroundColor: editor.guide, opacity: ltGuides.h ? 1 : 0 }} />
          <StageItem
            x={ltText.x}
            y={ltText.y}
            size={{ w: FW, h: FH }}
            bin={false}
            disabled={rec || saving || counting !== null}
            onTap={() => setEditText(true)}
            onMove={(at) => setLt({ ...ltText, ...at })}
            onDrag={() => undefined}
            onGuides={setLtGuides}
            onOver={() => undefined}
            onDrop={() => undefined}
            onPinchStart={() => {
              ltPinch.current = ltText.size;
            }}
            onPinch={(k) => {
              const size = Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, ltPinch.current * k)));
              if (ltPinch.current && size !== ltText.size) setLt({ ...ltText, size });
            }}
          >
            <View style={{ paddingVertical: 6 }}>
              <StTextBlock x={ltText} scale={FW / 300} width={(ltText.w / 100) * FW} />
            </View>
          </StageItem>
        </View>
      ) : null}

      {/* Header */}
      <View style={{ position: 'absolute', left: 8, right: 8, top: insets.top + 6, height: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Press
          accessibilityLabel="Close"
          disabled={locked}
          onPress={() => {
            // The takes stay in the draft on this phone; say so on the way out.
            if (kept.length > 0) toast.show(kept.length === 1 ? 'Clip kept' : 'Clips kept');
            onClose();
          }}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0 : 1 }}>
          <Icon name="close" size={26} color={editor.white} />
        </Press>
        <Text numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '700', color: editor.white, textShadowColor: editor.k50, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 }}>{title}</Text>
        <Press accessibilityLabel="Flip camera" disabled={locked} onPress={flip} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0 : 1 }}>
          <Icon name="cameraswitch" size={26} color={editor.white} />
        </Press>
      </View>

      {rec ? (
        <View style={{ position: 'absolute', alignSelf: 'center', top: insets.top + 60, height: 26, paddingLeft: 8, paddingRight: 10, borderRadius: 999, backgroundColor: editor.k50, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Animated.View style={[{ width: 8, height: 8, borderRadius: 999, backgroundColor: RED }, blinkStyle]} />
          <Text style={{ fontSize: 13, lineHeight: 26, fontWeight: '700', color: editor.white }}>{clock(t)}{timed ? <Text style={{ color: editor.w60 }}>{` / ${clock(limitS)}`}</Text> : null}</Text>
        </View>
      ) : null}

      {/* Tools down the right edge: count in, light, green screen. Gone while a take runs. */}
      {!rec && counting === null && permissions.state === 'granted' && !sevenClip ? (
        <View style={{ position: 'absolute', right: 8, top: insets.top + 60, alignItems: 'center', gap: 14 }}>
          {railBtn(countdown ? `${countdown}s` : 'Timer', 'timer', countdown > 0, () => setCountdown(COUNTDOWN_OPTIONS[(COUNTDOWN_OPTIONS.indexOf(countdown) + 1) % COUNTDOWN_OPTIONS.length]))}
          {railBtn('Light', flash ? 'flash_on' : 'flash_off', flash, () => setFlash((f) => !f))}
          {ownGs ? railBtn(gsMap[gIdx] ? 'Replace' : 'Green screen', 'wallpaper', !!gsMap[gIdx], () => setGsPick(true)) : null}
          {ownGs && gsMap[gIdx] ? (
            <Press accessibilityLabel="Remove green screen" onPress={() => update((d) => { const m = { ...d.gsMap }; delete m[gIdx]; return { ...d, gsMap: m }; })} style={{ width: 32, height: 32, borderRadius: 999, backgroundColor: editor.k45, alignItems: 'center', justifyContent: 'center', marginTop: -6 }}>
              <Icon name="close" size={16} color={editor.white} />
            </Press>
          ) : null}
        </View>
      ) : null}

      {/* The count in. */}
      {counting !== null && counting > 0 ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={{ fontSize: 120, lineHeight: 132, fontWeight: '800', color: editor.white, textShadowColor: editor.k50, textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 12, fontVariant: ['tabular-nums'] }}>{counting}</Text>
        </View>
      ) : null}

      {/* Say this: three rows around the word being said, then the shot direction. */}
      {guided && !seven && curLine && words.length > 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 64, top: insets.top + 56, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: editor.k55 }}>
          {sayRows.slice(sayFirst, sayFirst + SAY_ROWS).map((row, r) => (
            <Text key={sayFirst + r} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontSize: 21, lineHeight: 29, fontWeight: '700', color: editor.white }}>
              {row.map((w, i) => {
                const at = (sayFirst + r) * SAY_ROW + i;
                return (
                  <Text key={at} style={{ opacity: lit < 0 || at <= lit ? 1 : 0.45 }}>
                    {w}{' '}
                  </Text>
                );
              })}
            </Text>
          ))}
          {curLine.shot && !rec ? (
            <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, fontWeight: '500', color: editor.w70, marginTop: 6 }}>
              {curLine.shot}
            </Text>
          ) : null}
        </View>
      ) : null}
      {seven && brief && !allDone && !rec && counting === null ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 64, top: insets.top + 56, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, backgroundColor: editor.k55 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: editor.white }}>{brief.title}</Text>
          {brief.notes ? <Text numberOfLines={3} style={{ fontSize: 13, lineHeight: 18, color: editor.w75, marginTop: 4 }}>{brief.notes}</Text> : null}
        </View>
      ) : null}
      {/* With no words yet there is nothing on the picture to tap. */}
      {seven && !ltText && !rec && counting === null ? (
        <Press onPress={() => setEditText(true)} style={{ position: 'absolute', alignSelf: 'center', bottom: Math.max(insets.bottom, 24) + 16 + 84 + 18 + 76, height: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: editor.w92, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="edit" size={16} color={color.ink} />
          <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>Add text</Text>
        </Press>
      ) : null}
      {!guided && brief && counting === null ? (
        <Press onPress={() => setScript(true)} style={{ position: 'absolute', left: 16, top: insets.top + (rec ? 96 : 60), height: 30, paddingLeft: 12, paddingRight: 8, borderRadius: 999, backgroundColor: editor.w92, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: color.blueDeep }}>Brief</Text>
          <Icon name="keyboard_arrow_down" size={18} color={color.blueDeep} />
        </Press>
      ) : null}

      {/* Bottom: strip and controls */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: Math.max(insets.bottom, 24) + 16 }}>
        <View style={{ minHeight: 76, flexDirection: 'row', gap: 6, paddingBottom: 18, alignItems: 'center', justifyContent: 'center' }}>
          {guided
            ? lines.map((_, i) => {
                const got = done[i];
                const on = i === ci;
                return (
                  <Press
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={`Clip ${i + 1}`}
                    accessibilityState={{ selected: on }}
                    disabled={rec || saving || counting !== null}
                    // The clip in hand opens to watch back; another one becomes the clip in hand.
                    onPress={() => (on && got ? setReview(got) : update((d) => ({ ...d, ci: i })))}
                    style={{ width: tileW, height: tileH, borderRadius: 9, overflow: 'hidden', backgroundColor: got ? editor.black : editor.w08, borderWidth: got ? 0 : 1.5, borderColor: editor.w45, borderStyle: 'dashed', boxShadow: on ? `0 0 0 2.5px ${editor.white}` : 'none', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 3 }}>
                    {got && thumbs[got.asset.id] ? <Image source={{ uri: thumbs[got.asset.id] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
                    <Text style={{ fontSize: tileW < 32 ? 9 : 11, lineHeight: 14, fontWeight: '700', color: editor.white, textShadowColor: editor.k70, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}>{got ? clock((got.asset.durationMs ?? 0) / 1000) : i + 1}</Text>
                  </Press>
                );
              })
            : kept.slice(-tiles).map((c) => (
                <Press key={c.asset.id} accessibilityRole="button" accessibilityLabel="Watch clip" disabled={rec || saving || counting !== null} onPress={() => setReview(c)} style={{ width: tileW, height: tileH, borderRadius: 9, overflow: 'hidden', backgroundColor: editor.tile, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 3 }}>
                  {thumbs[c.asset.id] ? <Image source={{ uri: thumbs[c.asset.id] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
                  <Text style={{ fontSize: tileW < 32 ? 9 : 11, lineHeight: 14, fontWeight: '700', color: editor.white, textShadowColor: editor.k70, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}>{clock((c.asset.durationMs ?? 0) / 1000)}</Text>
                </Press>
              ))}
          {!guided && kept.length ? <Text numberOfLines={1} style={{ width: 90, fontSize: 13, lineHeight: 16, fontWeight: '600', color: editor.w75 }}>{`${kept.length} ${kept.length === 1 ? 'clip' : 'clips'} · ${clock(total)}`}</Text> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Press disabled={!canRetake} onPress={retake} accessibilityLabel="Retake" style={{ width: 52, height: 52, borderRadius: 999, backgroundColor: editor.w18, alignItems: 'center', justifyContent: 'center', opacity: canRetake ? 1 : 0 }}>
              <Icon name="replay" size={26} color={editor.white} />
            </Press>
          </View>
          <Press accessibilityLabel={rec ? 'Stop' : 'Record'} disabled={saving || permissions.state !== 'granted' || !!sevenClip} onPress={rec ? (seven ? undefined : recorder.stop) : start} haptic={false} scaleTo={0.94} style={{ width: 84, height: 84, borderRadius: 999, borderWidth: 5, borderColor: editor.white, alignItems: 'center', justifyContent: 'center' }}>
            {timed && rec ? (
              <Svg width={84} height={84} viewBox="0 0 84 84" style={{ position: 'absolute', left: -5, top: -5 }}>
                <AnimatedCircle cx={42} cy={42} r={39.5} stroke={RED} strokeWidth={5} fill="none" strokeDasharray={ringLen} strokeDashoffset={ringLen * (1 - progress)} strokeLinecap="round" rotation={-90} origin="42, 42" />
              </Svg>
            ) : null}
            <Animated.View style={[{ backgroundColor: RED }, innerStyle]} />
          </Press>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Press disabled={rec || !allDone || busy} onPress={() => void finish()} style={{ height: 52, paddingLeft: 20, paddingRight: 18, borderRadius: 999, backgroundColor: seven ? color.blue : editor.white, flexDirection: 'row', alignItems: 'center', gap: 4, opacity: rec || !allDone ? 0 : busy ? 0.6 : 1 }}>
              {busy ? <ActivityIndicator size="small" color={seven ? editor.white : color.ink} style={{ marginRight: 4 }} /> : null}
              <Text style={{ fontSize: 15, fontWeight: '700', color: seven ? editor.white : color.ink }}>{busy ? 'Opening' : seven ? 'Next' : (nextLabel ?? 'Next')}</Text>
              {!busy ? <Icon name="arrow_forward" size={20} weight={700} color={seven ? editor.white : color.ink} /> : null}
            </Press>
          </View>
        </View>
      </View>

      {/* Script sheet */}
      {!guided && brief ? (
        <>
          <Animated.View pointerEvents={script ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, { backgroundColor: editor.k35 }, scrimStyle]}>
            <Press scaleTo={1} haptic={false} onPress={() => setScript(false)} style={{ flex: 1 }} />
          </Animated.View>
          <Animated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '60%', backgroundColor: editor.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 24) + 10 }, scriptStyle]}>
            <View style={{ width: 40, height: 5, borderRadius: 999, backgroundColor: color.grey2, alignSelf: 'center', marginBottom: 10 }} />
            <Text style={{ fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2, color: color.ink, marginBottom: 10 }}>{brief.title}</Text>
            <Text numberOfLines={12} style={{ fontSize: 15, lineHeight: 20, color: color.ink }}>{brief.notes}</Text>
          </Animated.View>
        </>
      ) : null}

      {seven && editText && ltText ? <TextMode t={ltText} frameW={FW} onChange={setLt} onDone={() => setEditText(false)} /> : null}
      <Sheet
        open={sendOpen}
        onClose={() => (sending ? undefined : setSendOpen(false))}
        title={sending ? 'Sending' : 'Send for review'}
        footer={<Button icon="send" label={sending ? 'Sending' : 'Send'} disabled={sending} onPress={() => void send()} />}
      >
        {post && companyId ? (
          <CaptionCard assignmentId={post.id} companyId={companyId} caption={post.caption} onChange={(v) => setPost((cur) => (cur ? { ...cur, caption: v || null } : cur))} editable={!sending} auto hints={() => ({ onScreen: [myText] })} />
        ) : ensurePost ? (
          <View style={{ height: 96, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={color.grey4} />
          </View>
        ) : null}
      </Sheet>

      <MediaPickerSheet open={gsPick} onClose={() => setGsPick(false)} onPick={(m) => { update((d) => ({ ...d, gsMap: { ...d.gsMap, [gIdx]: m } })); setGsPick(false); tap(); }} />
      {review?.asset.localUri ? (
        <ClipReview
          key={review.asset.id}
          uri={review.asset.localUri}
          onClose={() => setReview(null)}
          onDelete={() => {
            const at = guided ? review.slot : kept.findIndex((c) => c.asset.id === review.asset.id);
            setReview(null);
            if (at >= 0) dropClip(at);
          }}
        />
      ) : null}
      {sent ? <SentOverlay /> : null}
    </View>
  );
}
