/* eslint-disable react-hooks/refs -- gesture closures read refs when they fire, never during render */
// Record (V2Library.jsx RecordScreen). Guided: one clip per line with the
// teleprompter card lighting words as they are said; Long Text and green
// screen video clips are timed. Outline and free: as many clips as you like,
// the script in a sheet. Retake drops the current clip; guided clips auto
// advance. Clips persist locally and to recording_drafts between launches.
//
// The camera is the 9:16 frame that posts, as wide as the screen, under the
// status bar, with nothing shaded over it: what is in the frame is the post.
// Every preview of what the post carries (the clip's words, the green screen
// picture) is laid out in it. Below the frame, in the bottom left corner, the
// camera roll: videos go to the editor, photos open as a slideshow.
//
// Tap record, tap again to stop, and again for the next clip: the screen
// answers each tap at once and the file is finished behind it. The delete key
// discards the last clip. The blue check plays every clip back to back; Back
// returns here with every clip, Next opens the editor. A timer counts in, a
// pinch zooms, and the screen stays awake while the camera is open.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Linking, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation } from 'expo-router';
import { CameraView, type CameraType } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as VideoThumbnails from 'expo-video-thumbnails';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { wordsSpokenBy } from '../../../Teleprompter';
import type { Brief, GsMedia, StText } from '../../../../lib/brief-library';
import { MAX_BLOCKS, type MediaAsset } from '../../../../lib/edit-document';
import { LONG_TEXT_SECONDS, longTextOverlay } from '../../../../lib/long-text';
import type { PickedPhoto } from '../../../../lib/submissions';
import { color, editor, motion } from '../../../../theme/v2';
import { MediaFill } from '../../../admin/v2/newbrief/ClipFrame';
import { MediaPickerSheet } from '../../../admin/v2/newbrief/MediaPickerSheet';
import { pickedPhotoFromAsset } from '../../../creator/briefs/slides/photo-picker';
import { persistPick } from '../../../creator/briefs/drafts';
import { videoAsset } from '../../../creator/studio/capture/media-assets';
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
import { ClipLoop, ClipsPreview } from './ClipReview';
import { latestLibraryThumb, pickFromCameraRoll } from './library';
import { clipScreenTexts, clock, loadRecordDraft, recordDraftClearedSince, saveRecordDraft, type RecordClip, type RecordDraft, type RecordMode } from './model';

/** The Say this card lights 2.6 words a second. */
const SAY_SPEED = 0.65;
const RED = editor.tiktok;
/** Words a Say this row holds, and how many rows show at once: the card never grows over the face. */
const SAY_ROW = 5;
const SAY_ROWS = 3;
const SHADOW = { textShadowColor: editor.k50, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 } as const;

/** Milliseconds into the live take. Only the small piece that shows the time re-renders, never the camera screen. */
function useElapsed(startedAt: number | null): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (startedAt === null) return;
    const t = setInterval(() => setMs(Date.now() - startedAt), 100);
    return () => {
      clearInterval(t);
      setMs(0);
    };
  }, [startedAt]);
  return startedAt === null ? 0 : ms;
}

/** The time at the top: the post so far, counting up through the live take. */
function RecTime({ startedAt, rec, baseS, limitS, top }: { startedAt: number | null; rec: boolean; baseS: number; limitS: number; top: number }) {
  const t = useElapsed(startedAt) / 1000;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', top, height: 26, paddingLeft: rec ? 8 : 10, paddingRight: 10, borderRadius: 999, backgroundColor: editor.k45, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {rec ? <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: RED }} /> : null}
      <Text style={{ fontSize: 13, lineHeight: 26, fontWeight: '700', color: editor.white, fontVariant: ['tabular-nums'] }}>
        {limitS > 0 ? clock(t) : clock(baseS + t)}
        {limitS > 0 ? <Text style={{ color: editor.w60 }}>{` / ${clock(limitS)}`}</Text> : null}
      </Text>
    </View>
  );
}

/** The red ring that fills on a timed clip. */
function TimedRing({ startedAt, limitS }: { startedAt: number | null; limitS: number }) {
  const t = useElapsed(startedAt) / 1000;
  const len = 2 * Math.PI * 39.5;
  const progress = limitS > 0 ? Math.min(1, t / limitS) : 0;
  return (
    <Svg width={84} height={84} viewBox="0 0 84 84" style={{ position: 'absolute', left: -5, top: -5 }}>
      <Circle cx={42} cy={42} r={39.5} stroke={RED} strokeWidth={5} fill="none" strokeDasharray={len} strokeDashoffset={len * (1 - progress)} strokeLinecap="round" rotation={-90} origin="42, 42" />
    </Svg>
  );
}

/** How far through a green screen video the take is. */
function GsBar({ startedAt, limitS }: { startedAt: number | null; limitS: number }) {
  const t = useElapsed(startedAt) / 1000;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 12, right: 12, top: 4, height: 3, borderRadius: 2, backgroundColor: editor.w25, overflow: 'hidden' }}>
      <View style={{ height: '100%', width: `${(limitS > 0 ? Math.min(1, t / limitS) : 0) * 100}%`, backgroundColor: editor.white }} />
    </View>
  );
}

/** Say this: three rows around the word being said, then the shot direction. It never grows over the face. */
function SayCard({ words, shot, startedAt, rec }: { words: string[]; shot?: string | null; startedAt: number | null; rec: boolean }) {
  const ms = useElapsed(startedAt);
  const lit = rec ? wordsSpokenBy(ms, SAY_SPEED) : -1;
  const rows: string[][] = [];
  for (let i = 0; i < words.length; i += SAY_ROW) rows.push(words.slice(i, i + SAY_ROW));
  const first = Math.max(0, Math.min(Math.floor(Math.max(0, lit) / SAY_ROW) - 1, rows.length - SAY_ROWS));
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 12, right: 60, top: 56, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: editor.k55 }}>
      {rows.slice(first, first + SAY_ROWS).map((row, r) => (
        <Text key={first + r} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontSize: 21, lineHeight: 29, fontWeight: '700', color: editor.white }}>
          {row.map((w, i) => {
            const at = (first + r) * SAY_ROW + i;
            return (
              <Text key={at} style={{ opacity: lit < 0 || at <= lit ? 1 : 0.45 }}>
                {w}{' '}
              </Text>
            );
          })}
        </Text>
      ))}
      {shot && !rec ? (
        <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, fontWeight: '500', color: editor.w70, marginTop: 6 }}>
          {shot}
        </Text>
      ) : null}
    </View>
  );
}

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
  /** From scratch: photos picked from the camera roll, in the order tapped. They open as a slideshow. */
  onPhotos?: (photos: PickedPhoto[]) => void;
}

export function RecordScreen({ mode, brief, initialText = '', draftKey, initialClip = null, onClose, onNext, onSubmit, ensurePost, companyId, onSent, onClip, nextLabel, onPhotos }: RecordScreenProps) {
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
  const [preview, setPreview] = useState(false);
  const [previewAsked, setPreviewAsked] = useState(false);
  const [libThumb, setLibThumb] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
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
  // What the screen shows follows the taps; the camera catches up behind it.
  const rec = recorder.live;
  /** A take stopped on screen whose file is still being closed or read. */
  const saving = recorder.pending > 0 || (recorder.phase === 'recording' && !rec);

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

  const total = done.reduce((a, c) => a + (c?.asset.durationMs ?? 0), 0) / 1000;
  const kept = done.filter((c): c is RecordClip => !!c);
  const allDone = guided ? lines.every((_, i) => !!done[i]) : kept.length > 0;
  const words = curLine?.text ? curLine.text.split(/\s+/).filter(Boolean) : [];
  // A Long Text is drawn by its own layer below, where it can be moved and typed on.
  const screenTexts = seven ? [] : clipScreenTexts(curLine);

  const full = !guided && kept.length + recorder.pending >= MAX_BLOCKS;
  const start = () => {
    if (cameraReadyAt === null || recorder.phase === 'starting') return;
    // A guided clip lands in its slot before the next one starts; from scratch the next take can start at once.
    if (guided && saving) return;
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

  const dropClip = (at: number) => {
    const d = draftRef.current;
    if (!d?.clips[at]) return;
    tap();
    update((x) => {
      const clips = x.clips.slice();
      if (guided) clips[at] = null;
      else clips.splice(at, 1);
      return { ...x, clips: clips.map((c, i) => (c && !guided ? { ...c, slot: i } : c)), ci: guided ? at : x.ci };
    });
  };
  // Retake is the clip in hand, or the one just filmed when auto advance has already moved on to an empty slot.
  const lastFilmed = (() => {
    for (let i = Math.min(ci, done.length) - 1; i >= 0; i--) if (done[i]) return i;
    return -1;
  })();
  const retakeAt = guided ? (done[ci] ? ci : lastFilmed) : kept.length - 1;
  const retake = () => {
    if (retakeAt < 0 || saving) return;
    const at = retakeAt;
    dialog.alert(guided ? 'Discard this clip?' : 'Discard last clip?', undefined, [
      { text: 'Discard', style: 'destructive', onPress: () => dropClip(at) },
      { text: 'Keep', style: 'cancel' },
    ]);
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
        // The clips as they are now, not as they were when this screen last drew.
        const now = draftRef.current ?? draft;
        await onNext(now.clips.filter((c): c is RecordClip => !!c), now);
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

  // The check: every clip back to back. A take still landing is waited for, then it opens by itself.
  const openPreview = () => {
    if (seven) return void finish();
    if (saving) return setPreviewAsked(true);
    setPreview(true);
  };
  useEffect(() => {
    if (!previewAsked || saving) return;
    const t0 = setTimeout(() => {
      setPreviewAsked(false);
      setPreview(true);
    }, 0);
    return () => clearTimeout(t0);
  }, [previewAsked, saving]);

  // The camera roll, from the corner tile: videos join the clips and open the editor, photos open as a slideshow.
  const library = !!onPhotos && !guided && !brief;
  useEffect(() => {
    if (!library) return;
    let live = true;
    void latestLibraryThumb().then((uri) => live && setLibThumb(uri));
    return () => {
      live = false;
    };
  }, [library]);
  const pickLibrary = async () => {
    if (picking || rec || saving) return;
    setPicking(true);
    try {
      const picked = await pickFromCameraRoll();
      void latestLibraryThumb().then((uri) => mounted.current && setLibThumb(uri));
      if (!picked) return;
      if ('denied' in picked) {
        toast.error('Allow photo access to add from your camera roll.', picked.settings ? { label: 'Settings', onPress: () => void Linking.openSettings() } : undefined);
        return;
      }
      if (picked.videos.length > 0) {
        if (picked.photos.length > 0) toast.show('Photos left out');
        const assets = await Promise.all(picked.videos.map((v) => videoAsset(v.uri, Math.round(v.duration ?? 0), v.width > 0 && v.height > 0 ? { width: v.width, height: v.height } : null)));
        assets.slice(0, Math.max(0, MAX_BLOCKS - kept.length)).forEach(handleAsset);
        await finishRef.current();
        return;
      }
      const photos = await Promise.all(picked.photos.map((a) => persistPick(pickedPhotoFromAsset(a))));
      if (photos.length > 0) onPhotos?.(photos);
    } catch {
      toast.error('Could not open your camera roll. Try again.');
    } finally {
      if (mounted.current) setPicking(false);
    }
  };

  // Record button: the inner disc shrinks to a square while recording; a red ring fills on timed clips.
  const inner = useSharedValue(64);
  useEffect(() => {
    inner.set(withTiming(rec ? 30 : 64, { duration: 140, easing: motion.sheetEase }));
  }, [rec, inner]);
  const innerStyle = useAnimatedStyle(() => ({ width: inner.get(), height: inner.get(), borderRadius: rec ? 8 : 999 }));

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
    : (brief?.title ?? '');

  // The frame that posts: 9:16, as wide as the screen, under the status bar. A phone too short for that fills the screen instead.
  const FH = Math.min(SH, (W * 16) / 9);
  const FW = (FH * 9) / 16;
  const frameLeft = (W - FW) / 2;
  const frameTop = Math.max(0, Math.min(insets.top, SH - FH));
  const frameRadius = frameTop > 0 ? 18 : 0;
  // What is left under the frame, above the home bar, holds the camera roll tile when there is room for it.
  const barRoom = SH - frameTop - FH - insets.bottom;
  const tileInBar = barRoom >= 48;
  // Inside the frame the status bar only matters when the frame runs under it.
  const pad = Math.max(8, insets.top - frameTop + 4);
  const padBottom = Math.max(20, insets.bottom - (SH - frameTop - FH) + 16);

  const idle = !rec && counting === null;
  const granted = permissions.state === 'granted';
  const canRetake = idle && retakeAt >= 0;
  const canNext = idle && (allDone || (!guided && recorder.pending > 0));
  const sevenClip = seven && allDone && !rec ? (kept[0] ?? null) : null;
  const showLibrary = library && idle && granted && (tileInBar || kept.length === 0);
  // Guided tiles share the width, so a long post still shows whole with nothing to scroll.
  const tileW = Math.max(22, Math.min(44, Math.floor((FW - 32 - Math.max(0, n - 1) * 6) / Math.max(1, n))));
  const tileH = Math.round(tileW * 1.32);

  const railBtn = (label: string, icon: IconName, on: boolean, onPress: () => void, note?: string) => (
    <Press key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={{ width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 38, height: 38, borderRadius: 999, backgroundColor: on ? editor.white : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={28} color={on ? editor.black : editor.white} style={on ? undefined : SHADOW} />
      </View>
      {note ? <Text style={[{ fontSize: 11, lineHeight: 13, fontWeight: '700', color: editor.white, marginTop: 2 }, SHADOW]}>{note}</Text> : null}
    </Press>
  );
  const libraryTile = (
    <Press accessibilityRole="button" accessibilityLabel="Camera roll" disabled={picking} onPress={() => void pickLibrary()} style={{ width: 42, height: 42, borderRadius: 10, borderWidth: 2, borderColor: editor.white, backgroundColor: editor.tile, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {libThumb ? <Image source={{ uri: libThumb }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {picking ? <ActivityIndicator size="small" color={editor.white} /> : !libThumb ? <Icon name="photo_library" size={22} color={editor.white} /> : null}
    </Press>
  );

  return (
    <View style={{ flex: 1, backgroundColor: editor.black }}>
      <View style={{ position: 'absolute', left: frameLeft, top: frameTop, width: FW, height: FH, borderRadius: frameRadius, overflow: 'hidden', backgroundColor: editor.black }}>
        {granted ? (
          // Stabilisation stays off: turning it on as a take starts re-sets the camera, which stalls the picture and zooms the recording in past what the frame shows.
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} mode="video" mute={false} mirror={facing === 'front'} zoom={zoom} enableTorch={flash && facing === 'back'} videoQuality="1080p" videoBitrate={VIDEO_BITRATE} videoStabilizationMode="off" onCameraReady={() => setCameraReadyAt(Date.now())} onMountError={(e) => toast.error(`The camera did not start. ${e.message}`)} />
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
        {granted ? (
          <GestureDetector gesture={pinch}>
            <View style={StyleSheet.absoluteFill} />
          </GestureDetector>
        ) : null}

        {/* What the post will carry: the green screen picture where the edit puts it, and the clip's words. */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {greenOn && gsCur ? (
            <View style={{ position: 'absolute', left: FW * 0.3, top: FH * 0.5 - FW * 0.25, width: FW * 0.4, height: FW * 0.5, borderRadius: FW * 0.025, overflow: 'hidden', boxShadow: `0 0 ${FW * 0.04}px ${editor.k40}` }}>
              <MediaFill src={gsCur.kind === 'video' ? (gsCur.poster ?? null) : gsCur.src} />
            </View>
          ) : null}
          {screenTexts.map((x) => (
            <StTextView key={x.id} x={x} width={FW} height={FH} />
          ))}
        </View>
        {greenOn && gsCur?.kind === 'video' ? <GsBar startedAt={recorder.startedAt} limitS={limitS} /> : null}

        {/* The Long Text: tap to type on it, drag to move it, pinch to size it. */}
        {ltText && !editText ? (
          <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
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

        {/* Close, and what is being filmed. */}
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 6, right: 54, top: pad, height: 44, flexDirection: 'row', alignItems: 'center' }}>
          <Press
            accessibilityLabel="Close"
            disabled={locked}
            onPress={() => {
              // The takes stay in the draft on this phone; say so on the way out.
              if (kept.length > 0) toast.show(kept.length === 1 ? 'Clip kept' : 'Clips kept');
              onClose();
            }}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0 : 1 }}>
            <Icon name="close" size={28} color={editor.white} style={SHADOW} />
          </Press>
          {title ? <Text numberOfLines={1} style={[{ flex: 1, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '700', color: editor.white }, SHADOW]}>{title}</Text> : null}
        </View>

        {/* The time: this take while it runs, the post so far between takes. */}
        {rec || (!guided && kept.length > 0 && counting === null) ? <RecTime startedAt={recorder.startedAt} rec={rec} baseS={total} limitS={timed ? limitS : 0} top={pad + (title ? 46 : 9)} /> : null}

        {/* Tools down the right edge: flip, count in, light, green screen. Gone while a take runs. */}
        {idle && granted && !sevenClip ? (
          <View style={{ position: 'absolute', right: 4, top: pad - 2, alignItems: 'center', gap: 4 }}>
            {railBtn('Flip camera', 'sync', false, flip)}
            {railBtn('Timer', 'timer', countdown > 0, () => setCountdown(COUNTDOWN_OPTIONS[(COUNTDOWN_OPTIONS.indexOf(countdown) + 1) % COUNTDOWN_OPTIONS.length]), countdown ? `${countdown}s` : undefined)}
            {railBtn('Light', flash ? 'flash_on' : 'flash_off', flash, () => setFlash((f) => !f))}
            {ownGs ? railBtn(gsMap[gIdx] ? 'Replace green screen' : 'Green screen', 'wallpaper', !!gsMap[gIdx], () => setGsPick(true)) : null}
            {ownGs && gsMap[gIdx] ? (
              <Press accessibilityLabel="Remove green screen" onPress={() => update((d) => { const m = { ...d.gsMap }; delete m[gIdx]; return { ...d, gsMap: m }; })} style={{ width: 30, height: 30, borderRadius: 999, backgroundColor: editor.k45, alignItems: 'center', justifyContent: 'center' }}>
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

        {guided && !seven && curLine && words.length > 0 ? <SayCard words={words} shot={curLine.shot} startedAt={recorder.startedAt} rec={rec} /> : null}
        {seven && brief && !allDone && idle ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 12, right: 60, top: pad + 48, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, backgroundColor: editor.k55 }}>
            <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: editor.white }}>{brief.title}</Text>
            {brief.notes ? <Text numberOfLines={3} style={{ fontSize: 13, lineHeight: 18, color: editor.w75, marginTop: 4 }}>{brief.notes}</Text> : null}
          </View>
        ) : null}
        {/* With no words yet there is nothing on the picture to tap. */}
        {seven && !ltText && idle ? (
          <Press onPress={() => setEditText(true)} style={{ position: 'absolute', alignSelf: 'center', bottom: padBottom + 84 + 18 + 76, height: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: editor.w92, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="edit" size={16} color={color.ink} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>Add text</Text>
          </Press>
        ) : null}
        {!guided && brief && counting === null ? (
          <Press onPress={() => setScript(true)} style={{ position: 'absolute', left: 12, top: pad + 48, height: 30, paddingLeft: 12, paddingRight: 8, borderRadius: 999, backgroundColor: editor.w92, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: color.blueDeep }}>Brief</Text>
            <Icon name="keyboard_arrow_down" size={18} color={color.blueDeep} />
          </Press>
        ) : null}

        {/* Bottom: the guided clips, then discard, record, check. */}
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: padBottom }}>
          {guided ? (
            <View style={{ flexDirection: 'row', gap: 6, paddingBottom: 18, alignItems: 'center', justifyContent: 'center' }}>
              {lines.map((_, i) => {
                const got = done[i];
                const on = i === ci;
                return (
                  <Press
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={`Clip ${i + 1}`}
                    accessibilityState={{ selected: on }}
                    disabled={rec || saving || counting !== null}
                    onPress={() => update((d) => ({ ...d, ci: i }))}
                    style={{ width: tileW, height: tileH, borderRadius: 9, overflow: 'hidden', backgroundColor: got ? editor.black : editor.w08, borderWidth: got ? 0 : 1.5, borderColor: editor.w45, borderStyle: 'dashed', boxShadow: on ? `0 0 0 2.5px ${editor.white}` : 'none', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 3 }}>
                    {got && thumbs[got.asset.id] ? <Image source={{ uri: thumbs[got.asset.id] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
                    <Text style={{ fontSize: tileW < 32 ? 9 : 11, lineHeight: 14, fontWeight: '700', color: editor.white, textShadowColor: editor.k70, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}>{got ? clock((got.asset.durationMs ?? 0) / 1000) : i + 1}</Text>
                  </Press>
                );
              })}
            </View>
          ) : null}
          <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'flex-start', paddingLeft: 4 }}>{showLibrary && !tileInBar ? libraryTile : null}</View>
            {/* The take starts and stops as the finger lands, not when it lifts. */}
            <Press accessibilityLabel={rec ? 'Stop' : 'Record'} disabled={!granted || !!sevenClip} onPressIn={() => { if (!rec) start(); else if (!seven) { tap(); recorder.stop(); } }} haptic={false} scaleTo={0.94} style={{ width: 84, height: 84, borderRadius: 999, borderWidth: 5, borderColor: editor.white, alignItems: 'center', justifyContent: 'center' }}>
              {timed && rec ? <TimedRing startedAt={recorder.startedAt} limitS={limitS} /> : null}
              <Animated.View style={[{ backgroundColor: RED }, innerStyle]} />
            </Press>
            <View pointerEvents="box-none" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
              <Press disabled={!canRetake} onPress={retake} accessibilityLabel="Discard last clip" style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: canRetake ? 1 : 0 }}>
                <Icon name="backspace" size={32} color={editor.white} style={SHADOW} />
              </Press>
              <Press disabled={!canNext || busy} onPress={openPreview} accessibilityLabel="Next" style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', opacity: canNext ? 1 : 0 }}>
                {busy || previewAsked ? <ActivityIndicator size="small" color={editor.white} /> : <Icon name="check" size={28} weight={700} color={editor.white} />}
              </Press>
            </View>
          </View>
        </View>
      </View>

      {/* Under the frame, bottom left: the camera roll. */}
      {showLibrary && tileInBar ? <View style={{ position: 'absolute', left: 16, top: frameTop + FH + (barRoom - 42) / 2 }}>{libraryTile}</View> : null}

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
      {/* Every clip back to back. Back keeps them all; Next opens the editor. */}
      {preview && kept.some((c) => c.asset.localUri) ? (
        <ClipsPreview
          uris={kept.map((c) => c.asset.localUri).filter((u): u is string => !!u)}
          frame={{ left: frameLeft, top: frameTop, width: FW, height: FH, radius: frameRadius }}
          nextLabel={nextLabel ?? 'Next'}
          busy={busy}
          onBack={() => setPreview(false)}
          onNext={() => void finish()}
        />
      ) : null}
      {sent ? <SentOverlay /> : null}
    </View>
  );
}
