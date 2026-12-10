/* eslint-disable react-hooks/refs -- gesture and input closures read refs when they fire, never during render */
// Story editor (V2Story.jsx): a 9:16 canvas you type on. Tap to add text,
// tap text to select (outline, pencil, close), tap it again to edit, drag to
// move with centre snapping, drop on the bin to delete, pinch to resize.
// A pinch sizes the text whole, the way TikTok does: the lines break where
// they did and the text may run past the frame; only the width slider or a
// return changes the lines. A backspace at the start of a line that wrapped
// on its own joins it to the line above, as it does after a typed return.
// The outline hugs the words.
// Dragging and pinching run on the UI thread and commit once on release;
// gestures are built once per item and read the latest props through a ref,
// so a re-render never swaps a handler out mid-gesture. The canvas never resizes for the
// keyboard: the text being edited lifts above it instead.
// Highlight words while editing to colour just those words. The Script pill
// opens the teleprompter text when the caller passes one.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { stText, uid, type ClipDoc, type GsMedia, type StOverlay, type StText, type StTextStyle } from '../../../../lib/brief-library';
import type { OverlayCrop } from '../../../../lib/edit-document';
import { useKeyboardHeight } from '../../../../lib/keyboard';
import { joinSoftLine, softLineStarts } from '../../../../lib/soft-wrap';
import { useMediaAspect } from '../../../../lib/media-aspect';
import { ST_FONT_FACES, ST_FONTS, stRender } from '../../../../lib/st-text';
import { color, editor, motion } from '../../../../theme/v2';
import { GradientFill, OverlayFill, PlayBadge, overlayAspect, overlaySrc, useOverlayShape } from '../../../admin/v2/newbrief/ClipFrame';
import { MediaPickerSheet } from '../../../admin/v2/newbrief/MediaPickerSheet';
import { OverlayCropper } from '../../studio/overlays/OverlayCropper';
import { Icon, Press, tap, type IconName } from '../../../v2';
import { StTextBlock } from '../../../v2/StTextView';
import { TikTokChrome } from './TikTokChrome';

const ST_SWATCH: readonly string[] = editor.swatch;
const ST_STYLES: StTextStyle[] = ['none', 'inv-bg', 'bg', 'outline'];
const STYLE_ICON: Record<string, IconName> = { none: 'title', 'inv-bg': 'format_color_fill', bg: 'invert_colors', outline: 'border_color', 'inv-outline': 'border_color' };
/** Where text may sit, percent of the frame: clear of the side rail and the caption. */
const SAFE_FEED = { l: 15, r: 78, t: 4, b: 92 };
/** A template frame has no feed buttons on the right: the safe area is centred, so centred text sits at 50. */
const SAFE_PLAIN = { l: 10, r: 90, t: 4, b: 92 };
type Safe = typeof SAFE_FEED;
/** Header row above the canvas (44 + 6). */
const HEADER = 50;
const PANEL = 104;
const EDIT_PANEL = 136;
/** An item whose centre is dragged below this percent drops in the bin. */
const BIN_Y = 91;
const ST_BG: [string, string] = [editor.panelTop, editor.panel];
/** Text size, px at a 300 wide frame. */
const MIN_SIZE = 10;
const MAX_SIZE = 96;
/** The widest a text's wrap width gets, percent of the frame: a pinch may carry it well past the edges. */
const MAX_W = 400;
/** The outline stands this far off the words. */
const OUT = 8;
/** How far a text's centre may be dragged, percent of the frame width. */
const TEXT_X = { lo: 2, hi: 98 };
type Limits = { lo: number; hi: number };
type Zoom = { k: SharedValue<number>; id: SharedValue<string> };

type Tab = 'font' | 'color' | 'style' | 'align';
type Range = { start: number; end: number };

export interface StoryEditorProps {
  doc: ClipDoc;
  onChange: (doc: ClipDoc) => void;
  /** Photo behind the canvas; the dark gradient otherwise. */
  photo?: string | null;
  green?: boolean;
  title: string;
  /** Teleprompter text; present means the Script pill and sheet show. */
  script?: string;
  onScript?: (s: string) => void;
  chips?: ReactNode;
  footer?: ReactNode;
  onDone: () => void;
  onBack: () => void;
  /** Slide arrows; null disables, undefined hides. */
  onPrev?: (() => void) | null;
  onNext?: (() => void) | null;
  handle?: string;
  /** Template editing: no TikTok mock over the frame, text at full strength, Media for the picture rail. */
  plain?: boolean;
}

function addSpan(x: StText, r: Range, patch: { color?: string; style?: StTextStyle }): StText {
  const keep = (x.spans || []).flatMap((s) => {
    if (s.end <= r.start || s.start >= r.end) return [s];
    const parts: StText['spans'] = [];
    if (s.start < r.start) parts.push({ ...s, end: r.start });
    if (s.end > r.end) parts.push({ ...s, start: r.end });
    return parts;
  });
  return { ...x, spans: keep.concat([{ start: r.start, end: r.end, color: patch.color ?? x.color, style: patch.style ?? 'none' }]) };
}

export function StoryEditor({ doc, onChange, photo, green, title, script, onScript, chips, footer, onDone, onBack, onPrev, onNext, handle, plain }: StoryEditorProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const SAFE = plain ? SAFE_PLAIN : SAFE_FEED;
  const [size, setSize] = useState({ w: 300, h: 533 });
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<Tab>('color');
  const win = useWindowDimensions();
  const [drag, setDrag] = useState(false);
  const [overBin, setOverBin] = useState(false);
  const [editH, setEditH] = useState(0);
  const [guides, setGuides] = useState({ v: false, h: false });
  const [range, setRange] = useState<Range | null>(null);
  /** How wide each text's words are drawn, in multiples of its size: the outline hugs that. */
  const [ems, setEms] = useState<Record<string, number>>({});
  const [pick, setPick] = useState(false);
  // The overlay on the crop screen, by id.
  const [cropId, setCropId] = useState<string | null>(null);
  const [scr, setScr] = useState(false);
  const [scrDraft, setScrDraft] = useState(script ?? '');
  // Handlers read the latest doc and the measured text heights when they fire, not during render.
  const docRef = useRef(doc);
  const heights = useRef(new Map<string, number>());
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  // The keyboard never outlives the field it was typed in: text finished or thrown away, the script saved or closed.
  useEffect(() => {
    if (!editing && !scr) Keyboard.dismiss();
  }, [editing, scr]);

  const selT = doc.texts.find((x) => x.id === sel);
  const selO = doc.overlays.find((o) => o.id === sel);
  const set = (patch: Partial<ClipDoc>) => {
    // Kept current here too, so two changes in one frame build on each other.
    const next = { ...docRef.current, ...patch };
    docRef.current = next;
    onChange(next);
  };
  const upd = (id: string, patch: Partial<StText> & Partial<StOverlay>) =>
    set({ texts: docRef.current.texts.map((x) => (x.id === id ? { ...x, ...patch } : x)), overlays: docRef.current.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  const hasRange = !!(range && range.end > range.start);
  const style = (patch: { color?: string; style?: StTextStyle }) => {
    if (!selT) return;
    if (hasRange && range) set({ texts: docRef.current.texts.map((x) => (x.id === sel ? addSpan(x, range, patch) : x)) });
    else upd(selT.id, patch);
  };
  const addText = () => {
    // A template frame has no feed buttons, so new text wraps at the whole safe width.
    const t = stText('', plain ? { w: SAFE.r - SAFE.l } : {});
    set({ texts: docRef.current.texts.concat([t]) });
    setSel(t.id);
    setEditing(true);
    setTab('color');
    setRange(null);
  };
  /**
   * Typing. A backspace at the start of a line that wrapped on its own joins it to the line above:
   * the text goes as wide as the safe area and the other wraps are pinned as returns, so only that
   * line moves. Left or right aligned text keeps its edge where it was.
   */
  const typeText = (id: string, next: string, soft: number[] | null) => {
    const t = docRef.current.texts.find((x) => x.id === id);
    if (!t) return;
    const from = t.w || 60;
    const w = Math.max(from, SAFE.r - SAFE.l);
    const joined = soft && w > from ? joinSoftLine(t.text, next, soft) : null;
    if (joined === null) return upd(id, { text: next });
    const shift = (w - from) / 2;
    upd(id, { text: joined, w, x: t.align === 'left' ? t.x + shift : t.align === 'right' ? t.x - shift : t.x });
  };
  const finishEdit = () => {
    const cur = docRef.current.texts.find((x) => x.id === sel);
    if (cur && !cur.text.trim()) set({ texts: docRef.current.texts.filter((x) => x.id !== sel) });
    setEditing(false);
    setRange(null);
  };
  const remove = (id: string) => {
    set({ texts: docRef.current.texts.filter((x) => x.id !== id), overlays: docRef.current.overlays.filter((o) => o.id !== id) });
    setSel(null);
    setEditing(false);
    setOverBin(false);
    tap();
  };
  const startEdit = () => {
    setEditH(0);
    setEditing(true);
    setTab('color');
  };
  const tapCanvas = () => {
    if (editing) return finishEdit();
    if (sel) return setSel(null);
    addText();
  };
  // A pinch on the item, or anywhere on the canvas once it is selected, sizes it. The live scale
  // is a transform on the UI thread; the document is written once when the fingers lift.
  const zoomK = useSharedValue(1);
  const zoomId = useSharedValue('');
  const zoom = useMemo<Zoom>(() => ({ k: zoomK, id: zoomId }), [zoomK, zoomId]);
  const textLimits = (t: StText): Limits => ({ lo: MIN_SIZE / (t.size || 24), hi: Math.min(MAX_SIZE / (t.size || 24), MAX_W / (t.w || 60)) });
  const overlayLimits = (o: StOverlay): Limits => ({ lo: 20 / o.w, hi: 100 / o.w });
  /** The selected item and how far a pinch may take it, for the canvas pinch. */
  const selLim = useSharedValue({ id: '', lo: 1, hi: 1 });
  const scaleItem = (id: string, k: number) => {
    const d = docRef.current;
    const t = d.texts.find((x) => x.id === id);
    const o = d.overlays.find((x) => x.id === id);
    let changed = false;
    if (t) {
      const from = t.size || 24;
      const size = Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, from * k)) * 10) / 10;
      if (size !== t.size) {
        // The wrap width grows with the size, so every line breaks where it did.
        upd(id, { size, w: Math.min(MAX_W, Math.round((t.w || 60) * (size / from) * 100) / 100) });
        changed = true;
      }
    } else if (o) {
      // To a tenth of a percent, so the picture stays the size the fingers left it at.
      const w = Math.round(Math.max(20, Math.min(100, o.w * k)) * 10) / 10;
      if (w !== o.w) {
        upd(id, { w });
        changed = true;
      }
    }
    // Nothing to write: the live scale goes back now. Otherwise it settles with the new size, below.
    if (!changed) {
      zoomK.set(1);
      zoomId.set('');
    }
  };
  // The new size and the settled scale land together, so a pinch let go never flashes at double size.
  useLayoutEffect(() => {
    zoomK.set(1);
    zoomId.set('');
  }, [doc, zoomK, zoomId]);
  const onGuides = (g: { v: boolean; h: boolean }) => {
    if ((g.v && !guides.v) || (g.h && !guides.h)) tap();
    setGuides(g);
  };
  const onOver = (on: boolean) => {
    if (on) tap();
    setOverBin(on);
  };
  const onEm = (id: string, em: number) => setEms((m) => (Math.abs((m[id] ?? 0) - em) < 0.01 ? m : { ...m, [id]: em }));
  const addOverlay = (m: GsMedia) => {
    const o: StOverlay = { id: uid(), src: m.src, label: m.label ?? '', x: plain ? 50 : 46, y: 50, w: 40, ...(m.kind === 'video' ? { kind: 'video' as const, poster: m.poster ?? null, dur: m.dur } : {}) };
    set({ overlays: docRef.current.overlays.concat([o]) });
    setPick(false);
    setSel(o.id);
  };

  const scale = size.w / 300;
  const cropTarget = cropId ? (doc.overlays.find((x) => x.id === cropId) ?? null) : null;
  const editT = editing && selT ? selT : null;
  /** Words drawn `em` sizes wide, as percent of the frame width. */
  const hugPct = (t: StText) => (ems[t.id] ? (ems[t.id] * (t.size || 24)) / 3 : null);
  // The width the lines actually break at: a wrap width wider than the words changes nothing, so the slider starts from the words.
  const selHug = selT ? hugPct(selT) : null;
  const selW = selT ? Math.min(selT.w || 60, selHug === null ? MAX_W : selHug + 1) : 0;
  /** The slider's top: the safe width, or wherever a pinch has taken the text past it. Held still while the slider is. */
  const sliderHi = useRef(SAFE.r - SAFE.l);
  const textHi = Math.max(SAFE.r - SAFE.l, selW);
  const sliderVal = selT ? Math.max(0, Math.min(1, (selW - 24) / (textHi - 24))) : 0;

  /** True while the width slider is held: the editing box follows the finger with no layout animation. */
  const [sliding, setSliding] = useState(false);
  /** Slider position 0 to 1 becomes a width in half percent steps, fine enough that the box glides. */
  const sliderTo = (p: number) => {
    const w = Math.round((24 + p * (sliderHi.current - 24)) * 2) / 2;
    if (selT && w !== selT.w) upd(selT.id, { w });
  };
  const sliderHeld = (on: boolean) => {
    if (on) sliderHi.current = textHi;
    setSliding(on);
  };
  // Gestures are built once and call the latest handlers through this ref.
  const api = useRef({ tapCanvas, scaleItem });
  useLayoutEffect(() => {
    api.current = { tapCanvas, scaleItem };
    const lim = editing ? null : selT ? textLimits(selT) : selO ? overlayLimits(selO) : null;
    selLim.set(lim && sel ? { id: sel, ...lim } : { id: '', lo: 1, hi: 1 });
  });
  const canvasGesture = useMemo(() => {
    const commit = (id: string, k: number) => api.current.scaleItem(id, k);
    return Gesture.Race(
      Gesture.Pinch()
        .onUpdate((e) => {
          'worklet';
          const l = selLim.get();
          if (!l.id) return;
          zoomId.set(l.id);
          zoomK.set(Math.max(l.lo, Math.min(l.hi, e.scale)));
        })
        .onEnd(() => {
          'worklet';
          const id = zoomId.get();
          if (id) scheduleOnRN(commit, id, zoomK.get());
        }),
      Gesture.Tap()
        .runOnJS(true)
        .onEnd((_e, ok) => {
          if (ok) api.current.tapCanvas();
        }),
    );
  }, [selLim, zoomId, zoomK]);
  const scrY = useSharedValue(1);
  useEffect(() => {
    scrY.set(withTiming(scr ? 0 : 1, { duration: motion.sheet, easing: motion.sheetEase }));
  }, [scr, scrY]);
  const scrStyle = useAnimatedStyle(() => ({ transform: [{ translateY: scrY.get() * 420 }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 1 - scrY.get() }));

  const optBtn = (on: boolean, fn: () => void, child: ReactNode, w = 44) => (
    <Press onPress={fn} style={{ minWidth: w, height: 38, paddingHorizontal: 10, borderRadius: 10, backgroundColor: on ? editor.white : editor.w14, alignItems: 'center', justifyContent: 'center' }}>
      {child}
    </Press>
  );
  const tabBtn = (name: IconName, k: Tab) => (
    <Press key={k} onPress={() => setTab(k)} style={{ width: 48, height: 44, borderRadius: 12, backgroundColor: tab === k ? editor.w22 : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={24} color={editor.white} />
    </Press>
  );
  const rail = (name: IconName, fn: () => void, label: string) => (
    <Press key={label} accessibilityLabel={label} onPress={fn} style={{ alignItems: 'center', gap: 4, width: 52 }}>
      <View style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: editor.k45, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={name} size={22} color={editor.white} />
      </View>
      <Text style={{ fontSize: 11, lineHeight: 13, fontWeight: '600', color: editor.white, textShadowColor: editor.k60, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}>{label}</Text>
    </Press>
  );

  return (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={onBack}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: editor.black }}>
        <View style={{ flex: 1, paddingTop: insets.top }}>
          {/* Header */}
          <View style={{ height: onScript ? 56 : 44, marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, zIndex: 2 }}>
            {editing ? <View style={{ width: 44 }} /> : (
              <Press accessibilityLabel="Back" onPress={onBack} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="chevron_left" size={30} color={editor.white} />
              </Press>
            )}
            {editing ? <View style={{ flex: 1 }} /> : onScript ? (
              // The script lives in the header, above the canvas, so no text on the canvas can sit under it.
              <Press accessibilityLabel="Edit script" onPress={() => { setScrDraft(script ?? ''); setScr(true); }} style={{ flex: 1, minWidth: 0, marginHorizontal: 4, borderRadius: 12, paddingVertical: 5, paddingHorizontal: 10, backgroundColor: editor.w08, borderWidth: 1, borderColor: editor.w12, alignItems: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 }}>
                  <Icon name="subtitles" size={11} color={editor.w60} />
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 9, lineHeight: 12, fontWeight: '600', color: editor.w60, textTransform: 'uppercase', letterSpacing: 0.6 }}>{title}</Text>
                  <Icon name="edit" size={10} color={editor.w60} />
                </View>
                <Text numberOfLines={2} style={{ textAlign: 'center', fontSize: 11, lineHeight: 14, fontWeight: script ? '500' : '400', color: script ? editor.w90 : editor.w55 }}>{script || 'Tap to write what the creator says'}</Text>
              </Press>
            ) : (
              <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: editor.white }}>{title}</Text>
            )}
            <Press onPress={editing ? finishEdit : onDone} style={{ height: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
              <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: editor.white }}>Done</Text>
            </Press>
          </View>

          {/* Canvas */}
          <View style={{ flex: 1, marginBottom: 0 }} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            <View style={{ flex: 1, borderRadius: 24, overflow: 'hidden', backgroundColor: editor.panel }}>
              {photo ? <Image source={{ uri: photo }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : green ? <GradientFill colors={[color.blue, editor.greenScreenDeep]} deg={160} /> : <GradientFill colors={ST_BG} deg={180} />}
              {!photo && !plain ? <View style={{ position: 'absolute', left: '50%', bottom: 0, width: 220 * scale, height: 300 * scale, marginLeft: -110 * scale, borderTopLeftRadius: 999, borderTopRightRadius: 999, backgroundColor: green ? editor.w12 : editor.w05 }} /> : null}
              {plain ? null : <TikTokChrome handle={handle} width={size.w} />}
              {/* Taps and pinches on empty canvas; items sit above it and take their own touches. */}
              <GestureDetector gesture={canvasGesture}>
                <View style={StyleSheet.absoluteFill} />
              </GestureDetector>
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: editor.k45, opacity: editing ? 1 : 0 }]} />
              <View pointerEvents="none" style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: editor.w70, opacity: guides.v ? 1 : 0 }} />
              <View pointerEvents="none" style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, backgroundColor: editor.w70, opacity: guides.h ? 1 : 0 }} />

              {doc.overlays.map((o) => (
                <CanvasItem
                  key={o.id}
                  id={o.id}
                  x={o.x}
                  y={o.y}
                  size={size}
                  isText={false}
                  free={!!plain}
                  safe={SAFE}
                  w={o.w}
                  selected={sel === o.id}
                  editing={editing}
                  onSelect={() => setSel(o.id)}
                  onEdit={() => undefined}
                  onMove={(p) => upd(o.id, p)}
                  onDrag={setDrag}
                  onGuides={onGuides}
                  onOver={onOver}
                  onDrop={() => remove(o.id)}
                  zoom={zoom}
                  limits={overlayLimits(o)}
                  onScale={(k) => scaleItem(o.id, k)}
                  extras={
                    sel === o.id && !drag ? (
                      <>
                        <CornerButton side="left" icon="crop" label="Crop" onPress={() => setCropId(o.id)} />
                        <CornerButton side="right" icon="close" label="Delete" onPress={() => remove(o.id)} />
                      </>
                    ) : null
                  }
                >
                  <OverlayBox o={o} width={(o.w / 100) * size.w} selected={sel === o.id} />
                </CanvasItem>
              ))}

              {doc.texts.filter((x) => !(editing && x.id === sel)).map((x) => {
                const on = sel === x.id;
                // The block is as wide as the text wraps, placed the way every preview places it; the outline and the touch area hug the words in it.
                const bw = ((x.w || 60) / 100) * size.w;
                const hp = hugPct(x);
                const hw = hp === null ? bw : Math.min(bw, (hp / 100) * size.w);
                return (
                  <CanvasItem
                    key={x.id}
                    id={x.id}
                    x={x.x}
                    y={x.y}
                    size={size}
                    isText
                    safe={SAFE}
                    w={x.w || 60}
                    hug={{ left: x.align === 'left' ? 0 : x.align === 'right' ? bw - hw : (bw - hw) / 2, width: hw }}
                    selected={on}
                    editing={editing}
                    onSelect={() => setSel(x.id)}
                    onEdit={startEdit}
                    onMove={(p) => upd(x.id, p)}
                    onDrag={setDrag}
                    onGuides={onGuides}
                    onOver={onOver}
                    onDrop={() => remove(x.id)}
                    zoom={zoom}
                    limits={textLimits(x)}
                    onScale={(k) => scaleItem(x.id, k)}
                    opacity={editing ? 0.35 : !plain && script !== undefined && onScript && !on && !drag ? 0.45 : 1}
                    extras={on && !drag ? (
                      <>
                        <CornerButton side="right" icon="edit" label="Edit text" onPress={startEdit} />
                        <CornerButton side="left" icon="close" label="Delete" onPress={() => remove(x.id)} />
                      </>
                    ) : null}
                  >
                    <View onLayout={(e) => heights.current.set(x.id, e.nativeEvent.layout.height)}>
                      <StTextBlock x={x} scale={scale} width={bw} onWidth={(px) => onEm(x.id, px / Math.max(1, (x.size || 24) * scale))} />
                    </View>
                  </CanvasItem>
                );
              })}

              {editT ? (() => {
                // Same block as the item on the canvas, so the text does not move when editing starts.
                // Text sized or dragged past the frame comes back inside it to be typed on, and it is
                // lifted only as far as needed to clear the keyboard and the style bar.
                const mw = ((editT.w || 60) / 100) * size.w;
                const h = editH || heights.current.get(editT.id) || 60;
                const bottom = keyboard > 0 ? Math.min(size.h, win.height - keyboard - EDIT_PANEL - insets.top - HEADER) : size.h;
                const fit = Math.min(1, (size.w - 24) / mw, Math.max(0.2, (bottom - 24) / h));
                const halfW = (mw * fit) / 2;
                const halfH = (h * fit) / 2;
                const cx = Math.max(halfW + 12, Math.min((editT.x / 100) * size.w, size.w - halfW - 12));
                const cy = Math.max(halfH + 12, Math.min((editT.y / 100) * size.h, bottom - halfH - 12));
                return (
                  <Animated.View layout={sliding ? undefined : LinearTransition.duration(motion.sheet)} pointerEvents="box-none" style={{ position: 'absolute', left: cx - mw / 2, top: cy, transform: [{ translateY: '-50%' }, { scale: fit }], width: mw, alignItems: editT.align === 'left' ? 'flex-start' : editT.align === 'right' ? 'flex-end' : 'center' }}>
                    <View onLayout={(e) => setEditH(e.nativeEvent.layout.height)} style={{ maxWidth: mw }}>
                      <EditingInput x={editT} scale={scale} maxWidth={mw} onText={(t, soft) => typeText(editT.id, t, soft)} onRange={setRange} />
                    </View>
                  </Animated.View>
                );
              })() : null}

              {!doc.texts.length && !doc.overlays.length && !editing ? (
                <Text pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: '44%', textAlign: 'center', fontSize: 16, lineHeight: 22, fontWeight: '600', color: editor.w60 }}>Tap to add text</Text>
              ) : null}

              {/* The bin while something is held: only the bin, over the frame. Nothing is drawn behind it and the frame keeps its size. */}
              {drag ? (
                <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(140)} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 18, alignItems: 'center' }}>
                  <View style={{ width: 48, height: 48, borderRadius: 999, borderWidth: 1.5, borderColor: editor.white, backgroundColor: overBin ? editor.white : editor.k45, alignItems: 'center', justifyContent: 'center', transform: [{ scale: overBin ? 1.18 : 1 }] }}>
                    <Icon name="delete" size={22} color={overBin ? editor.black : editor.white} />
                  </View>
                </Animated.View>
              ) : null}

              {/* Text only: its wrap width is the one thing a pinch cannot set. A picture is sized by pinching, so nothing sits over it. */}
              {selT && !drag ? (() => {
                // With the keyboard up the slider lives in what is left above the style bar, so its whole range stays reachable.
                const room = editing && keyboard > 0 ? Math.min(size.h, win.height - keyboard - EDIT_PANEL - insets.top - HEADER) : size.h;
                const sh = Math.max(120, Math.min(232, room - 24));
                return (
                <View style={{ position: 'absolute', left: 10, top: Math.max(8, (room - sh) / 2), width: 40, height: sh, alignItems: 'center' }}>
                  <Icon name="format_line_spacing" size={18} color={editor.white} style={{ marginBottom: 8, transform: [{ rotate: '90deg' }] }} />
                  <WidthSlider value={sliderVal} onChange={sliderTo} onHeld={sliderHeld} />
                </View>
                );
              })() : null}
            </View>

            {!editing ? (
              <View style={{ position: 'absolute', right: 10, top: 100, gap: 12, zIndex: 2 }}>
                {rail('text_fields', addText, 'Text')}
                {rail('add_photo_alternate', () => setPick(true), plain ? 'Media' : 'Overlay')}
              </View>
            ) : null}
          </View>

          {/* Bottom panel: a fixed height, so the canvas never resizes. */}
          <View style={{ height: PANEL, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: Math.max(insets.bottom, 24), opacity: editing ? 0 : 1 }} pointerEvents={editing ? 'none' : 'auto'}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', justifyContent: 'center' }}>
              {onPrev !== undefined ? <Arrow dir="left" on={!!onPrev} onPress={onPrev ?? undefined} style={{ marginRight: 'auto' }} /> : null}
              {chips}
              {footer}
              {onNext !== undefined ? <Arrow dir="right" on={!!onNext} onPress={onNext ?? undefined} style={{ marginLeft: 'auto' }} /> : null}
            </View>
          </View>

          {/* Style bar while editing, riding on the keyboard. */}
          {editT ? (
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: keyboard, height: EDIT_PANEL, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: keyboard > 0 ? 8 : Math.max(insets.bottom, 24) }}>
              <Animated.View key={tab} entering={FadeIn.duration(160)} style={{ alignItems: 'center', gap: 12, width: '100%' }}>
                {hasRange ? <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '600', color: editor.w70, marginBottom: -6 }}>Styling selected words</Text> : null}
                {tab === 'font' ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
                    {ST_FONT_FACES.map((f, i) => (
                      <View key={f.name}>{optBtn(editT.font === i, () => upd(editT.id, { font: i }), <Text style={{ fontSize: 14, fontWeight: f.weight, fontFamily: f.family, color: editT.font === i ? editor.black : editor.white }}>{f.name}</Text>, 84)}</View>
                    ))}
                  </ScrollView>
                ) : tab === 'align' ? (
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    {(['left', 'center', 'right'] as const).map((v) => (
                      <View key={v}>{optBtn(editT.align === v, () => upd(editT.id, { align: v }), <Icon name={`format_align_${v}` as IconName} size={20} color={editT.align === v ? editor.black : editor.white} />)}</View>
                    ))}
                    <View style={{ width: 1, height: 24, backgroundColor: editor.w25, marginHorizontal: 4 }} />
                    {([['align_horizontal_left', { x: 24 }], ['align_horizontal_center', { x: 50 }], ['align_horizontal_right', { x: 76 }], ['align_vertical_center', { y: 50 }]] as const).map(([n, p]) => (
                      <View key={n}>{optBtn(false, () => upd(editT.id, p), <Icon name={n} size={20} color={editor.white} />)}</View>
                    ))}
                  </View>
                ) : tab === 'style' ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {ST_STYLES.map((k) => {
                      const on = hasRange ? false : editT.style === k;
                      const r = stRender({ ...editT, style: k, size: 13, color: k === 'none' && editT.color === editor.white && !on ? editor.white : editT.color }, 1);
                      return <View key={k}>{optBtn(on, () => style({ style: k }), <View style={[r.box, { paddingHorizontal: 6, paddingVertical: 2 }]}><Text style={[r.text, { fontSize: 13, lineHeight: 16 }]}>Aa</Text></View>, 52)}</View>;
                    })}
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {ST_SWATCH.map((c) => (
                      <Press key={c} onPress={() => style({ color: c })} style={{ width: 30, height: 30, borderRadius: 999, backgroundColor: c, borderWidth: 2.5, borderColor: editor.white, boxShadow: !hasRange && editT.color === c ? `0 0 0 2px ${editor.black}, 0 0 0 4px ${editor.white}` : `0 1px 3px ${editor.k40}` }} />
                    ))}
                  </View>
                )}
                <View style={{ flexDirection: 'row', gap: 2, padding: 4, borderRadius: 16, backgroundColor: editor.w12 }}>
                  {tabBtn('text_fields', 'font')}
                  {tabBtn('palette', 'color')}
                  {tabBtn(STYLE_ICON[editT.style] ?? 'title', 'style')}
                  {tabBtn(editT.align === 'left' ? 'format_align_left' : editT.align === 'right' ? 'format_align_right' : 'format_align_center', 'align')}
                </View>
              </Animated.View>
            </View>
          ) : null}

          {onScript ? (
            <>
              <Animated.View pointerEvents={scr ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, { backgroundColor: editor.k50, zIndex: 8 }, scrimStyle]}>
                <Pressable style={{ flex: 1 }} onPress={() => setScr(false)} />
              </Animated.View>
              <Animated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: editor.sheet, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingHorizontal: 16, paddingBottom: Math.max(insets.bottom, 24) + (keyboard > 0 ? keyboard - insets.bottom : 0), gap: 12, zIndex: 9 }, scrStyle]}>
                <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: editor.w25, alignSelf: 'center' }} />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: editor.white }}>Script</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon name="subtitles" size={14} color={editor.w55} />
                    <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '600', color: editor.w55 }}>Teleprompter</Text>
                  </View>
                </View>
                <TextInput value={scrDraft} onChangeText={setScrDraft} multiline placeholder="What the creator reads, word for word" placeholderTextColor={editor.w40} style={{ minHeight: 150, backgroundColor: editor.field, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, fontSize: 19, lineHeight: 27, fontWeight: '600', color: editor.white, textAlignVertical: 'top' }} />
                <Press onPress={() => { onScript(scrDraft.trim()); setScr(false); }} style={{ height: 52, borderRadius: 999, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: editor.white }}>Save script</Text>
                </Press>
              </Animated.View>
            </>
          ) : null}
          <MediaPickerSheet open={pick} onClose={() => setPick(false)} onPick={addOverlay} />
        </View>
        {cropTarget ? (
          <CropOverlay
            o={cropTarget}
            onClose={() => setCropId(null)}
            onDone={(crop) => {
              upd(cropTarget.id, { crop });
              setCropId(null);
            }}
          />
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

function Arrow({ dir, on, onPress, style }: { dir: 'left' | 'right'; on: boolean; onPress?: () => void; style?: object }) {
  return (
    <Press disabled={!on} onPress={onPress} style={[{ width: 40, height: 40, borderRadius: 999, backgroundColor: editor.w14, alignItems: 'center', justifyContent: 'center', opacity: on ? 1 : 0.3 }, style]}>
      <Icon name={dir === 'left' ? 'chevron_left' : 'chevron_right'} size={22} color={editor.white} />
    </Press>
  );
}

/** A placed screenshot or recording at the shape the post shows it: the file's own, or its crop. */
function OverlayBox({ o, width, selected }: { o: StOverlay; width: number; selected: boolean }) {
  const shape = useOverlayShape(o);
  return (
    <View style={{ width, aspectRatio: shape, overflow: 'hidden', boxShadow: `0 6px 18px ${editor.k35}`, borderWidth: 1.5, borderColor: selected ? editor.white : 'transparent' }}>
      <OverlayFill o={o} />
      {o.kind === 'video' ? <PlayBadge size={22} /> : null}
    </View>
  );
}

/** The crop screen for one placed overlay: the whole file with a frame to drag. A recording is cropped on its still. */
function CropOverlay({ o, onDone, onClose }: { o: StOverlay; onDone: (crop: OverlayCrop | null) => void; onClose: () => void }) {
  const aspect = useMediaAspect(overlaySrc(o), 1 / overlayAspect(o));
  return <OverlayCropper overlay={{ crop: o.crop ?? undefined }} asset={null} source={{ uri: overlaySrc(o), aspect }} onDone={onDone} onClose={onClose} />;
}

function CornerButton({ side, icon, label, onPress }: { side: 'left' | 'right'; icon: IconName; label: string; onPress: () => void }) {
  return (
    <Press accessibilityLabel={label} onPress={onPress} style={{ position: 'absolute', [side]: -14, top: -14, width: 28, height: 28, borderRadius: 999, backgroundColor: editor.white, alignItems: 'center', justifyContent: 'center', boxShadow: `0 2px 6px ${editor.k30}` }}>
      <Icon name={icon} size={icon === 'edit' ? 15 : 16} weight={700} color={editor.black} />
    </Press>
  );
}

/**
 * The vertical slider on the left. The thumb and fill move on the UI thread, so they stay
 * under the finger however long the text takes to reflow; a touch on the thumb drags it from
 * where it is, a touch elsewhere on the track brings it there. The thumb swells while held.
 */
function WidthSlider({ value, onChange, onHeld }: { value: number; onChange: (p: number) => void; onHeld: (held: boolean) => void }) {
  const pos = useSharedValue(value);
  const h = useSharedValue(1);
  const held = useSharedValue(false);
  const from = useSharedValue(0);
  const grow = useSharedValue(1);
  const cb = useRef({ onChange, onHeld });
  useLayoutEffect(() => {
    cb.current = { onChange, onHeld };
  });
  // Follows the item when it changes some other way (another item picked, an undo); never fights a drag.
  useEffect(() => {
    if (!held.get()) pos.set(withTiming(value, { duration: 160 }));
  }, [value, held, pos]);
  const gesture = useMemo(() => {
    const change = (p: number) => cb.current.onChange(p);
    const hold = (on: boolean) => cb.current.onHeld(on);
    return Gesture.Pan()
      .minDistance(0)
      .onBegin((e) => {
        'worklet';
        held.set(true);
        grow.set(withSpring(1.3, { damping: 16, stiffness: 320 }));
        const touched = 1 - Math.max(0, Math.min(1, e.y / h.get()));
        // Within the thumb: keep its place and drag from there. Elsewhere: go to the touch.
        if (Math.abs(touched - pos.get()) * h.get() > 22) {
          pos.set(withTiming(touched, { duration: 90 }));
          from.set(touched);
          scheduleOnRN(change, touched);
        } else from.set(pos.get());
        scheduleOnRN(hold, true);
      })
      .onUpdate((e) => {
        'worklet';
        const p = Math.max(0, Math.min(1, from.get() - e.translationY / h.get()));
        if (p === pos.get()) return;
        pos.set(p);
        scheduleOnRN(change, p);
      })
      .onFinalize(() => {
        'worklet';
        held.set(false);
        grow.set(withSpring(1, { damping: 16, stiffness: 320 }));
        scheduleOnRN(hold, false);
      });
  }, [pos, h, held, from, grow]);
  const fill = useAnimatedStyle(() => ({ height: pos.get() * h.get() }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - pos.get()) * h.get() - 13 }, { scale: grow.get() }] }));
  return (
    <GestureDetector gesture={gesture}>
      <View onLayout={(e) => h.set(Math.max(1, e.nativeEvent.layout.height))} hitSlop={{ left: 10, right: 16 }} style={{ flex: 1, width: 40, alignItems: 'center' }}>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 6, borderRadius: 3, backgroundColor: editor.w28 }} />
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', bottom: 0, width: 6, borderRadius: 3, backgroundColor: editor.white }, fill]} />
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, width: 26, height: 26, borderRadius: 999, backgroundColor: editor.white, boxShadow: `0 2px 8px ${editor.k45}` }, thumb]} />
      </View>
    </GestureDetector>
  );
}

/**
 * The field typed in. A hidden copy of the text, laid out at the same width, says where the
 * lines that wrapped on their own start; `onText` hears them with each change, or null when
 * the copy is not of this text or does not have the field's number of lines.
 */
function EditingInput({ x, scale, maxWidth, onText, onRange }: { x: StText; scale: number; maxWidth: number; onText: (t: string, soft: number[] | null) => void; onRange: (r: Range) => void }) {
  const r = stRender({ ...x, style: x.style === 'bg' || x.style === 'inv-bg' ? x.style : 'none' }, scale);
  const padH = r.box.paddingHorizontal ?? 0;
  const padV = r.box.paddingVertical ?? 0;
  const lineH = r.text.lineHeight ?? 1;
  const laid = useRef<{ text: string; soft: number[]; lines: number } | null>(null);
  const fieldH = useRef(0);
  const input = { padding: 0, margin: 0, textShadowColor: 'transparent' } as const;
  return (
    <View style={[r.box, { minWidth: 40, maxWidth }]}>
      <Text
        pointerEvents="none"
        accessible={false}
        onTextLayout={(e) => {
          const lines = e.nativeEvent.lines.map((l) => l.text);
          const soft = softLineStarts(x.text, lines);
          laid.current = soft ? { text: x.text, soft, lines: lines.length } : null;
        }}
        style={[r.text, input, { position: 'absolute', left: padH, top: padV, width: maxWidth - 2 * padH, opacity: 0 }]}
      >
        {x.text}
      </Text>
      <TextInput
        autoFocus
        multiline
        value={x.text}
        onChangeText={(next) => {
          const l = laid.current;
          const same = l && l.text === x.text && (!fieldH.current || Math.round(fieldH.current / lineH) === l.lines);
          onText(next, l && same ? l.soft : null);
        }}
        onContentSizeChange={(e) => {
          fieldH.current = e.nativeEvent.contentSize.height;
        }}
        onSelectionChange={(e) => onRange(e.nativeEvent.selection)}
        selectionColor={editor.white}
        scrollEnabled={false}
        style={[r.text, input, { minWidth: 40 }]}
      />
    </View>
  );
}

type CanvasItemProps = {
  id: string;
  safe: Safe;
  x: number;
  y: number;
  size: { w: number; h: number };
  isText: boolean;
  /** A picture on a frame with no feed buttons: it moves as freely as text does. */
  free?: boolean;
  /** Width in percent, for a picture's clamp. */
  w: number;
  /** Text: where its words sit in the block (px). The outline and the touch area are that, not the whole block. */
  hug?: { left: number; width: number };
  selected: boolean;
  editing: boolean;
  opacity?: number;
  onSelect: () => void;
  onEdit: () => void;
  onMove: (p: { x: number; y: number }) => void;
  onDrag: (on: boolean) => void;
  onGuides: (g: { v: boolean; h: boolean }) => void;
  onOver: (on: boolean) => void;
  onDrop: () => void;
  /** The live pinch scale, shared by the whole canvas, and how far this item may go. */
  zoom: Zoom;
  limits: Limits;
  /** A pinch let go at `k` times the size. */
  onScale: (k: number) => void;
  children: ReactNode;
  /** Corner buttons: outside the gesture area, so pressing one never also selects or edits. */
  extras?: ReactNode;
};

/**
 * A draggable, pinchable, tappable item on the canvas. Positions are percent of the frame.
 * The drag and the pinch move shared values on the UI thread and commit once on release.
 */
function CanvasItem(props: CanvasItemProps) {
  const { id, safe, x, y, size, isText, free, w, hug, selected, editing, opacity = 1, zoom, limits, children, extras } = props;
  const cb = useRef(props);
  useLayoutEffect(() => {
    cb.current = props;
  });
  const px = useSharedValue((x / 100) * size.w);
  const py = useSharedValue((y / 100) * size.h);
  const origin = useSharedValue({ x: 0, y: 0 });
  const live = useSharedValue(false);
  const flags = useSharedValue({ guides: 0, over: false });
  const shrink = useSharedValue(1);
  const lim = useSharedValue(limits);
  useLayoutEffect(() => {
    lim.set({ lo: limits.lo, hi: limits.hi });
  }, [limits.lo, limits.hi, lim]);
  useLayoutEffect(() => {
    if (live.get()) return;
    px.set((x / 100) * size.w);
    py.set((y / 100) * size.h);
  }, [x, y, size.w, size.h, live, px, py]);

  // Text moves freely, part of it past the frame if wanted, the way TikTok lets it, and so does a picture on a
  // plain frame. Under the feed buttons a picture stays clear of them; one too wide for that keeps to the middle.
  const half = w / 2;
  const lo = isText || free ? TEXT_X.lo : Math.min(half, 42);
  const hi = isText || free ? TEXT_X.hi : Math.max(84 - half, 42);
  // The frame and the limits are read by the drag as it runs, so resizing an item never rebuilds the gesture under a finger.
  const box = useSharedValue({ W: size.w, H: size.h, lo, hi, top: safe.t });
  useLayoutEffect(() => {
    box.set({ W: size.w, H: size.h, lo, hi, top: safe.t });
  }, [size.w, size.h, lo, hi, safe.t, box]);

  const pan = useMemo(() => {
    const begin = () => {
      cb.current.onDrag(true);
      if (!cb.current.selected) cb.current.onSelect();
    };
    const guides = (v: boolean, h: boolean) => cb.current.onGuides({ v, h });
    const over = (on: boolean) => cb.current.onOver(on);
    const end = (nx: number, ny: number, drop: boolean) => {
      if (drop) cb.current.onDrop();
      else cb.current.onMove({ x: nx, y: ny });
    };
    const finish = () => {
      cb.current.onDrag(false);
      cb.current.onGuides({ v: false, h: false });
      cb.current.onOver(false);
    };
    return Gesture.Pan()
      .minDistance(4)
      .averageTouches(true)
      .onStart(() => {
        'worklet';
        live.set(true);
        origin.set({ x: px.get(), y: py.get() });
        flags.set({ guides: 0, over: false });
        scheduleOnRN(begin);
      })
      .onUpdate((e) => {
        'worklet';
        const { W, H, lo, hi, top } = box.get();
        let nx = ((origin.get().x + e.translationX) / W) * 100;
        let ny = ((origin.get().y + e.translationY) / H) * 100;
        const gv = Math.abs(nx - 50) < 2.5;
        const gh = Math.abs(ny - 50) < 2.5;
        if (gv) nx = 50;
        if (gh) ny = 50;
        nx = Math.max(lo, Math.min(hi, nx));
        ny = Math.max(top, Math.min(99, ny));
        px.set((nx / 100) * W);
        py.set((ny / 100) * H);
        const g = (gv ? 1 : 0) | (gh ? 2 : 0);
        const ov = ny > BIN_Y;
        const f = flags.get();
        if (g !== f.guides || ov !== f.over) {
          flags.set({ guides: g, over: ov });
          if (g !== f.guides) scheduleOnRN(guides, gv, gh);
          if (ov !== f.over) {
            shrink.set(withSpring(ov ? 0.55 : 1, { damping: 18, stiffness: 260 }));
            scheduleOnRN(over, ov);
          }
        }
      })
      .onEnd(() => {
        'worklet';
        const { W, H } = box.get();
        scheduleOnRN(end, (px.get() / W) * 100, (py.get() / H) * 100, flags.get().over);
      })
      .onFinalize(() => {
        'worklet';
        if (!live.get()) return;
        live.set(false);
        // A drop removes the item; leave it shrunk so it does not flash back first.
        if (!flags.get().over) shrink.set(1);
        scheduleOnRN(finish);
      });
  }, [box, px, py, origin, live, flags, shrink]);
  const tapped = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd((_e, ok) => {
          const c = cb.current;
          if (!ok || c.editing) return;
          if (c.selected && c.isText) c.onEdit();
          else c.onSelect();
        }),
    [],
  );
  const pinch = useMemo(() => {
    const start = () => {
      if (!cb.current.selected) cb.current.onSelect();
    };
    const end = (k: number) => cb.current.onScale(k);
    return Gesture.Pinch()
      .onStart(() => {
        'worklet';
        scheduleOnRN(start);
      })
      .onUpdate((e) => {
        'worklet';
        zoom.id.set(id);
        zoom.k.set(Math.max(lim.get().lo, Math.min(lim.get().hi, e.scale)));
      })
      .onEnd(() => {
        'worklet';
        if (zoom.id.get() === id) scheduleOnRN(end, zoom.k.get());
      });
  }, [id, zoom, lim]);
  const gesture = useMemo(() => Gesture.Simultaneous(pinch, Gesture.Race(pan, tapped)), [pinch, pan, tapped]);
  const pos = useAnimatedStyle(() => ({ left: px.get(), top: py.get() }));
  const fx = useAnimatedStyle(() => ({ transform: [{ scale: shrink.get() * (zoom.id.get() === id ? zoom.k.get() : 1) }], opacity: Math.max(0.4, Math.min(1, 0.4 + 0.6 * ((shrink.get() - 0.55) / 0.45))) }));
  return (
    <Animated.View pointerEvents={editing ? 'none' : 'box-none'} style={[{ position: 'absolute', opacity, transform: [{ translateX: '-50%' as never }, { translateY: '-50%' as never }] }, pos]}>
      <Animated.View pointerEvents="box-none" style={fx}>
        {hug ? (
          <>
            <View pointerEvents="none">{children}</View>
            <View pointerEvents="box-none" style={{ position: 'absolute', top: -OUT, bottom: -OUT, left: hug.left - OUT, width: hug.width + 2 * OUT }}>
              <GestureDetector gesture={gesture}>
                <View collapsable={false} hitSlop={10} style={[StyleSheet.absoluteFill, { borderRadius: 6, borderWidth: 1.5, borderColor: selected ? editor.w95 : 'transparent' }]} />
              </GestureDetector>
              {extras}
            </View>
          </>
        ) : (
          <>
            <GestureDetector gesture={gesture}>
              <View style={{ alignItems: 'center', justifyContent: 'center' }}>{children}</View>
            </GestureDetector>
            {extras}
          </>
        )}
      </Animated.View>
    </Animated.View>
  );
}

export { ST_FONTS as STORY_FONTS };
