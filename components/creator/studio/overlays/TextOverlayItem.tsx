// One text pop-up on the stage, drawn by the shared OverlayTextBox so it
// matches the slide boxes and the server render exactly.
import { memo, useRef, type JSX } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { updateOverlay, type TextOverlay } from '../../../../lib/edit-document';
import {
  MAX_BOX_SIZE,
  MAX_BOX_WIDTH,
  MIN_BOX_SIZE,
  MIN_BOX_WIDTH,
} from '../../../../lib/overlay-boxes';
import { OverlayTextBox, overlayMinWrapWidth, overlayWrapWidth } from '../../../ui/OverlayTextBox';
import { useWidthDrag, type WidthDrag } from '../../slides/GestureItem';
import { applyGesture, beginGesture, dropOverlay, endGesture, selectOverlay } from './overlay-actions';
import { useOverlayUi } from './overlay-ui-store';
import { useStageGesture } from './useStageGesture';
import { WidthHandles } from './WidthHandles';
import { color } from '../../../../theme/v2';

const HIT_SLOP = 14;

export type TextOverlayItemProps = {
  overlay: TextOverlay;
  stageWidth: number;
  stageHeight: number;
  selected: boolean;
};

export const TextOverlayItem = memo(function TextOverlayItem(props: TextOverlayItemProps): JSX.Element {
  const { overlay, stageWidth, stageHeight, selected } = props;
  const fontSize = stageWidth * overlay.size;
  const contentWidth = useRef(0);

  const { liveWidth, drag } = useWidthDrag({
    start: () => contentWidth.current,
    min: () =>
      Math.max(MIN_BOX_WIDTH * stageWidth, overlayMinWrapWidth(overlay.text, overlay.bg, fontSize)),
    max: () => MAX_BOX_WIDTH * stageWidth,
    onStart: beginGesture,
    onCommit: (px) =>
      applyGesture((doc) => updateOverlay(doc, overlay.id, { width: px / stageWidth })),
  });
  const widthDrag: WidthDrag = {
    ...drag,
    onEnd: () => {
      drag.onEnd();
      endGesture();
    },
    onCancel: () => {
      drag.onCancel();
      endGesture();
    },
  };

  const { gesture, itemStyle } = useStageGesture({
    x: overlay.x,
    y: overlay.y,
    size: overlay.size,
    stageWidth,
    stageHeight,
    minRatio: MIN_BOX_SIZE / overlay.size,
    maxRatio: MAX_BOX_SIZE / overlay.size,
    onMove: (x, y) => applyGesture((doc) => updateOverlay(doc, overlay.id, { x, y })),
    onScale: (ratio, x, y) =>
      applyGesture((doc) => updateOverlay(doc, overlay.id, { size: overlay.size * ratio, x, y })),
    onTap: () => {
      if (selected) useOverlayUi.getState().openEditor(overlay.id);
      else selectOverlay(overlay.id);
    },
    onDrop: () => dropOverlay(overlay.id),
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="box-none">
      <GestureDetector gesture={gesture}>
        <Animated.View
          hitSlop={HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={`Text ${overlay.text}`}
          accessibilityState={{ selected }}
          style={itemStyle}
        >
          <View
            onLayout={(e) => {
              contentWidth.current = e.nativeEvent.layout.width;
            }}
          >
            <OverlayTextBox
              text={overlay.text.length === 0 ? ' ' : overlay.text}
              color={overlay.color}
              bg={overlay.bg}
              fontSize={fontSize}
              maxWidth={liveWidth ?? overlayWrapWidth(overlay.width, stageWidth)}
            />
          </View>
          <WidthHandles visible={selected} drag={widthDrag} />
          {selected ? <View style={styles.selectedOutline} pointerEvents="none" /> : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  layer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedOutline: {
    position: 'absolute',
    top: -7,
    bottom: -7,
    left: -9,
    right: -9,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: color.white,
  },
});
