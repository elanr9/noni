// Bottom sheet for one text pop-up: the words, a color swatch row, the
// background toggle and delete. Every change shows live on the stage through
// one open gesture so Done records a single undo step and Cancel reverts.
import { useEffect, useRef, useState, type JSX } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { removeOverlay, updateOverlay, type TextOverlay } from '../../../../lib/edit-document';
import {
  CREATOR_TEXT_PALETTE,
  overlayBoxFill,
  overlayTextContrast,
} from '../../../../lib/overlay-boxes';
import { useKeyboardHeight } from '../../../../lib/keyboard';
import { useStudioStore } from '../../../../lib/studio-store';
import { beginGesture, endGesture, selectOverlay, updateGesture } from './overlay-actions';
import { useOverlayUi } from './overlay-ui-store';
import { color, editor, editorType, radius } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';

const MAX_CHARS = 160;
const SWATCH = 30;

function Swatch(props: { pick: { color: string; bg: boolean }; selected: boolean; onPress: () => void }): JSX.Element {
  const { pick, selected, onPress } = props;
  const fill = pick.bg ? overlayBoxFill(pick.color) : pick.color;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${pick.color} ${pick.bg ? 'bubble' : 'text'}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={4}
      style={[styles.swatchRing, selected && styles.swatchRingOn]}
    >
      <View style={[styles.swatch, { backgroundColor: fill }]}>
        {pick.bg ? <Text style={[styles.swatchGlyph, { color: overlayTextContrast(pick.color) }]}>A</Text> : null}
      </View>
    </Press>
  );
}

export function TextEditSheet(props: { overlay: TextOverlay }): JSX.Element {
  const { overlay } = props;
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const [text, setText] = useState(overlay.text);
  const [pick, setPick] = useState({ color: overlay.color, bg: overlay.bg });
  const startedEmpty = useRef(overlay.text.trim().length === 0);
  const closed = useRef(false);

  useEffect(() => {
    useStudioStore.getState().setPlaying(false);
    beginGesture();
  }, []);

  function close() {
    closed.current = true;
    useOverlayUi.getState().closeEditor();
  }

  function changeText(next: string) {
    setText(next);
    updateGesture((doc) => updateOverlay(doc, overlay.id, { text: next }));
  }

  function changePick(next: { color: string; bg: boolean }) {
    setPick(next);
    updateGesture((doc) => updateOverlay(doc, overlay.id, next));
  }

  /** Done, a tap outside and the back button all keep what was typed. */
  function save() {
    if (closed.current) return;
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      remove();
      return;
    }
    updateGesture((doc) => updateOverlay(doc, overlay.id, { text: trimmed }));
    endGesture();
    close();
  }

  /** The close button: back to how it was when the sheet opened. */
  function cancel() {
    if (closed.current) return;
    // The store's own copy of the starting document: it carries uploads that landed while the sheet was open.
    const original = useStudioStore.getState().gestureBase;
    if (original) {
      useStudioStore.getState().gestureUpdate(() =>
        startedEmpty.current && original.format === 'video' ? removeOverlay(original, overlay.id) : original,
      );
    }
    endGesture();
    if (startedEmpty.current) selectOverlay(null);
    close();
  }

  function remove() {
    if (closed.current) return;
    updateGesture((doc) => removeOverlay(doc, overlay.id));
    endGesture();
    selectOverlay(null);
    close();
  }

  const canSave = text.trim().length > 0;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={save}>
      <View style={[styles.root, { paddingBottom: keyboard }]}>
        <Pressable accessibilityLabel="Done" style={styles.scrim} onPress={save} />
        <View style={[styles.panel, { paddingBottom: keyboard > 0 ? 10 : Math.max(insets.bottom, 12) }]}>
          <View style={styles.header}>
            <Press accessibilityRole="button" accessibilityLabel="Cancel" onPress={cancel} hitSlop={10} style={styles.headerBtn}>
              <Icon name="close" size={20} color={color.white} />
            </Press>
            <Press accessibilityRole="button" accessibilityLabel="Delete text" onPress={remove} hitSlop={8} style={styles.headerBtn}>
              <Icon name="delete" size={19} color={color.white} />
            </Press>
            <View style={styles.footerSpacer} />
            <Press
              accessibilityRole="button"
              accessibilityLabel="Done"
              accessibilityState={{ disabled: !canSave }}
              onPress={save}
              disabled={!canSave}
              hitSlop={10}
              style={[styles.done, !canSave && styles.headerBtnOff]}
            >
              <Text style={styles.doneText}>Done</Text>
            </Press>
          </View>
          <TextInput
            value={text}
            onChangeText={changeText}
            multiline
            autoFocus
            maxLength={MAX_CHARS}
            placeholder="Text"
            placeholderTextColor={editor.w45}
            selectionColor={color.white}
            keyboardAppearance="dark"
            accessibilityLabel="Text words"
            style={styles.input}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.swatchRow}
            keyboardShouldPersistTaps="always"
          >
            <Press
              accessibilityRole="switch"
              accessibilityLabel="Background"
              accessibilityState={{ checked: pick.bg }}
              onPress={() => changePick({ color: pick.color, bg: !pick.bg })}
              style={[styles.pill, pick.bg && styles.pillOn]}
            >
              <Icon name="format_color_fill" size={18} color={pick.bg ? color.ink : color.white} />
            </Press>
            {CREATOR_TEXT_PALETTE.map((p) => (
              <Swatch
                key={`${p.color}-${p.bg ? 'bubble' : 'classic'}`}
                pick={p}
                selected={p.bg === pick.bg && p.color.toUpperCase() === pick.color.toUpperCase()}
                onPress={() => changePick({ color: p.color, bg: p.bg })}
              />
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: editor.k30,
  },
  panel: {
    backgroundColor: editor.sheet,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
  },
  done: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    color: color.ink,
    fontSize: editorType.size.meta,
    fontWeight: '700',
  },
  headerBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: editor.control,
  },
  headerBtnOff: {
    opacity: 0.4,
  },
  input: {
    minHeight: 64,
    maxHeight: 132,
    color: color.white,
    fontSize: editorType.size.body,
    lineHeight: 22,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: editor.control,
    textAlignVertical: 'top',
  },
  swatchRow: {
    gap: 8,
    alignItems: 'center',
    paddingVertical: 2,
  },
  swatchRing: {
    padding: 2,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchRingOn: {
    borderColor: color.white,
  },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: SWATCH / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: editor.w28,
  },
  swatchGlyph: {
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
  },
  footerSpacer: {
    flex: 1,
  },
  pill: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: editor.w16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillOn: {
    backgroundColor: color.white,
  },
});
