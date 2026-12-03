// Typing on the video. The editor dims and the words sit in the middle of
// what is left above the keyboard, drawn by the same box the stage and the
// render use, at the size and wrap width the post shows them. A see-through
// field lies over the letters, so what is typed already looks final. The row
// on the keyboard sets the look (bare letters or a bubble) and the colour;
// the slider on the left sets the size. Nothing is written until Done, which
// records a single undo step; the close button leaves the video as it was.
import { useEffect, useRef, useState, type JSX } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';

import { removeOverlay, updateOverlay, type TextOverlay, type VideoDocument } from '../../../../lib/edit-document';
import { useKeyboardHeight } from '../../../../lib/keyboard';
import { MAX_BOX_SIZE, MIN_BOX_SIZE, OVERLAY_TEXT_SPEC, overlayBoxFill, overlayTextContrast } from '../../../../lib/overlay-boxes';
import { drawableOverlayText } from '../../../../lib/overlay-text-metrics';
import { useStudioStore } from '../../../../lib/studio-store';
import { color, editor, editorTextColorNames } from '../../../../theme/v2';
import { OverlayTextBox, overlayTextStyle, overlayWrapWidth } from '../../../ui/OverlayTextBox';
import { Icon, Press } from '../../../v2';
import { tick } from '../haptics';
import { beginGesture, commitVideo, endGesture, selectOverlay, updateGesture } from './overlay-actions';
import { useOverlayUi } from './overlay-ui-store';
import { VSlider } from './VSlider';

const MAX_CHARS = 160;
/** Colours in picker order; every one draws as bare letters or as a bubble. Stored on the post as is. */
const COLORS: readonly string[] = Object.keys(editorTextColorNames);
/** The colour row and its padding. */
const TOOLS = 60;
const TOP = 52;
/** Room kept for the keyboard before it reports its height, so the words do not shift when it lands. */
const KEYBOARD_GUESS = Platform.OS === 'web' ? 0 : 336;

type Draft = { text: string; size: number; color: string; bg: boolean };

export function TextStudio({ overlay, stageWidth }: { overlay: TextOverlay; stageWidth: number }): JSX.Element {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  // What is on screen while typing. The document is written once, on Done: a
  // write per keystroke or per slider frame would redraw the whole editor under the scrim.
  const [draft, setDraft] = useState<Draft>({ text: overlay.text, size: overlay.size, color: overlay.color, bg: overlay.bg });
  const [blockH, setBlockH] = useState(0);
  const startedEmpty = useRef(overlay.text.trim().length === 0);
  const closed = useRef(false);

  useEffect(() => {
    useStudioStore.getState().setPlaying(false);
    beginGesture();
    const fresh = startedEmpty.current;
    // Taken away without Done or the close button (another screen opened): nothing is left half open.
    return () => {
      if (closed.current) return;
      const store = useStudioStore.getState();
      const original = store.gestureBase;
      if (original && fresh) store.gestureUpdate(() => original);
      endGesture();
      useOverlayUi.getState().closeEditor();
    };
  }, []);

  const patch = (next: Partial<Draft>) => setDraft((d) => ({ ...d, ...next }));
  const close = () => {
    closed.current = true;
    useOverlayUi.getState().closeEditor();
  };
  /** The close button: back to how it was when typing began. */
  const cancel = () => {
    if (closed.current) return;
    // The store's own copy of the starting document: it carries uploads that landed meanwhile.
    const original = useStudioStore.getState().gestureBase;
    if (original) useStudioStore.getState().gestureUpdate(() => original);
    endGesture();
    if (startedEmpty.current) selectOverlay(null);
    close();
  };
  /** Done, a tap outside and the back button all keep what was typed. */
  const save = () => {
    if (closed.current) return;
    const text = draft.text.trim();
    // A new text left empty was never there; an old one emptied is deleted.
    if (text.length === 0 && startedEmpty.current) return cancel();
    const next = text.length === 0 ? null : { text, size: draft.size, color: draft.color, bg: draft.bg };
    const same = !!next && !startedEmpty.current && text === overlay.text && next.size === overlay.size && next.color === overlay.color && next.bg === overlay.bg;
    if (!same) {
      const write = (doc: VideoDocument) => (next ? updateOverlay(doc, overlay.id, next) : removeOverlay(doc, overlay.id));
      // Another finger may have closed the shared gesture; the words are kept either way.
      if (useStudioStore.getState().gestureBase) updateGesture(write);
      else commitVideo(write);
    }
    endGesture();
    if (!next) selectOverlay(null);
    close();
  };

  const fontSize = stageWidth * draft.size;
  const wrap = overlayWrapWidth(overlay.width, stageWidth);
  const spec = OVERLAY_TEXT_SPEC.bubble;
  const padX = draft.bg ? fontSize * spec.padX : 0;
  const padY = draft.bg ? fontSize * spec.padY : 0;
  const ink = draft.bg ? overlayTextContrast(draft.color) : draft.color;
  const lift = Math.max(keyboard, KEYBOARD_GUESS);
  const below = Math.max(lift, insets.bottom) + TOOLS;
  const top = insets.top + TOP;
  // Many lines at a big size are taller than what is left above the keyboard: the block shrinks to stay whole.
  const room = Math.max(80, win.height - top - below - 16);
  const fit = blockH > room ? room / blockH : 1;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={save}>
      <Animated.View entering={FadeIn.duration(160)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityLabel="Done" onPress={save} style={[StyleSheet.absoluteFill, styles.scrim]} />

        <View pointerEvents="box-none" style={[styles.words, { top, bottom: below }]}>
          <View onLayout={(e) => setBlockH(e.nativeEvent.layout.height)} style={{ width: wrap, alignItems: 'center', transform: [{ scale: fit }] }}>
            <OverlayTextBox text={draft.text.length === 0 ? ' ' : draft.text} color={draft.color} bg={draft.bg} fontSize={fontSize} maxWidth={wrap} />
            <TextInput
              autoFocus
              multiline
              scrollEnabled={false}
              allowFontScaling={false}
              spellCheck={false}
              value={draft.text}
              maxLength={MAX_CHARS}
              onChangeText={(raw) => patch({ text: drawableOverlayText(raw) })}
              placeholder="Type"
              placeholderTextColor={editor.w45}
              selectionColor={ink === '#000000' && !draft.bg ? color.white : ink}
              cursorColor={ink}
              keyboardAppearance="dark"
              accessibilityLabel="Text"
              style={[overlayTextStyle(fontSize, draft.bg), styles.field, { paddingHorizontal: padX, paddingVertical: padY }]}
            />
          </View>
        </View>

        <View style={[styles.slider, { top: top + 8, bottom: below + 8 }]}>
          <View style={styles.sliderTrack}>
            <VSlider
              label="Text size"
              value={(draft.size - MIN_BOX_SIZE) / (MAX_BOX_SIZE - MIN_BOX_SIZE)}
              onChange={(p) => patch({ size: MIN_BOX_SIZE + p * (MAX_BOX_SIZE - MIN_BOX_SIZE) })}
            />
          </View>
        </View>

        <View style={[styles.top, { top: insets.top + 4 }]}>
          <Press accessibilityRole="button" accessibilityLabel="Cancel" onPress={cancel} style={styles.close}>
            <Icon name="close" size={26} color={editor.white} />
          </Press>
          <Press accessibilityRole="button" accessibilityLabel="Done" onPress={save} style={styles.done}>
            <Text style={styles.doneText}>Done</Text>
          </Press>
        </View>

        <View style={[styles.tools, { bottom: lift > 0 ? lift : Math.max(insets.bottom, 12) }]}>
          <Press
            accessibilityRole="switch"
            accessibilityLabel="Background"
            accessibilityState={{ checked: draft.bg }}
            onPress={() => {
              tick();
              patch({ bg: !draft.bg });
            }}
            style={[styles.look, draft.bg ? styles.lookOn : null]}
          >
            <Text allowFontScaling={false} style={[styles.lookGlyph, { color: draft.bg ? color.ink : editor.white }]}>
              A
            </Text>
          </Press>
          <View style={styles.rule} />
          {COLORS.map((c) => {
            const on = draft.color.toUpperCase() === c;
            return (
              <Press
                key={c}
                accessibilityRole="button"
                accessibilityLabel={editorTextColorNames[c]}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tick();
                  patch({ color: c });
                }}
                hitSlop={{ top: 8, bottom: 8 }}
                style={styles.swatchHit}
              >
                <View style={[styles.swatch, on ? styles.swatchOn : null, { backgroundColor: draft.bg ? overlayBoxFill(c) : c }]} />
              </Press>
            );
          })}
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: editor.k85 },
  words: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  // Over the drawn letters at the same metrics: the caret and the selection are all it shows.
  field: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, margin: 0, color: 'transparent', textAlignVertical: 'top', outlineWidth: 0 },
  slider: { position: 'absolute', left: 6, width: 40, alignItems: 'center', justifyContent: 'center' },
  sliderTrack: { width: 40, height: '100%', maxHeight: 220 },
  top: { position: 'absolute', left: 6, right: 12, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  done: { height: 36, paddingHorizontal: 18, borderRadius: 999, backgroundColor: editor.white, alignItems: 'center', justifyContent: 'center' },
  doneText: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.ink },
  tools: { position: 'absolute', left: 0, right: 0, height: TOOLS, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  look: { width: 36, height: 36, borderRadius: 10, borderWidth: 2, borderColor: editor.white, alignItems: 'center', justifyContent: 'center' },
  lookOn: { backgroundColor: editor.white },
  lookGlyph: { fontFamily: OVERLAY_TEXT_SPEC.bubble.fontFamily, fontWeight: OVERLAY_TEXT_SPEC.bubble.fontWeight, fontSize: 19, lineHeight: 23 },
  rule: { width: StyleSheet.hairlineWidth, height: 24, backgroundColor: editor.w28 },
  swatchHit: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 24, height: 24, borderRadius: 999, borderWidth: 1.5, borderColor: editor.w85 },
  swatchOn: { width: 30, height: 30, borderWidth: 2.5, borderColor: editor.white },
});
