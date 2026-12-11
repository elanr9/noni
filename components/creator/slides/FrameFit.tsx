// Fills its parent and centres a child box that is exactly 9:16, the largest
// that fits. The child gets the true 1080x1920 frame scaled down.
import { useState, type JSX, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { fitFrame } from './frame';

export function FrameFit(props: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  frameStyle?: StyleProp<ViewStyle>;
  /** Width over height; defaults to the 9:16 frame. */
  aspect?: number;
  /**
   * Fill the parent edge to edge and let the overflow clip, the way a feed
   * shows a full screen post, instead of fitting the whole frame inside.
   */
  cover?: boolean;
}): JSX.Element {
  const { children, style, frameStyle, aspect, cover } = props;
  const [box, setBox] = useState({ w: 0, h: 0 });
  const fitted = fitFrame(box.w, box.h, aspect);
  const ratio = fitted.height > 0 ? fitted.width / fitted.height : 0;
  const frame =
    cover && ratio > 0
      ? { width: Math.max(box.w, box.h * ratio), height: Math.max(box.h, box.w / ratio) }
      : fitted;

  return (
    <View
      style={[styles.root, cover ? styles.clip : null, style]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBox({ w: width, h: height });
      }}
    >
      {frame.width > 0 ? (
        <View style={[{ width: frame.width, height: frame.height }, frameStyle]}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clip: { overflow: 'hidden' },
});
