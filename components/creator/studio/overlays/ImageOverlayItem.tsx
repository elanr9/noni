// One picture pop-up on the stage: centred at (x, y), `width` of the frame
// wide, aspect from the asset, rounded corners.
import { memo, type JSX } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useVideoPlayer, VideoView } from 'expo-video';

import { updateOverlay, type ImageOverlay, type MediaAsset } from '../../../../lib/edit-document';
import { IMAGE_CORNER_RADIUS, IMAGE_SHADOW_ALPHA, IMAGE_SHADOW_BLUR, MAX_IMAGE_WIDTH, MIN_IMAGE_WIDTH } from './geometry';
import { applyGesture, dropOverlay, selectOverlay } from './overlay-actions';
import { useOverlayImage } from './useOverlayImage';
import { useStageGesture } from './useStageGesture';
import { color, editor } from '../../../../theme/v2';

const HIT_SLOP = 14;
/** A phone screen recording is about this wide for its height. */
const CLIP_ASPECT = 0.46;

/** A feature screen recording: muted, looping, under the same frame as a picture. */
function OverlayClip({ uri, radius }: { uri: string; radius: number }): JSX.Element {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} nativeControls={false} contentFit="cover" style={[styles.image, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none" />;
}

export type ImageOverlayItemProps = {
  overlay: ImageOverlay;
  asset: MediaAsset | null;
  stageWidth: number;
  stageHeight: number;
  selected: boolean;
};

export const ImageOverlayItem = memo(function ImageOverlayItem(props: ImageOverlayItemProps): JSX.Element {
  const { overlay, asset, stageWidth, stageHeight, selected } = props;
  const { uri, aspect: measured } = useOverlayImage(asset);
  const clip = asset?.kind === 'video';
  const aspect = clip && !(asset?.width && asset?.height) ? CLIP_ASPECT : measured;
  const cardWidth = stageWidth * overlay.width;
  const cardHeight = cardWidth / aspect;
  const radius = stageWidth * IMAGE_CORNER_RADIUS;

  const { gesture, itemStyle } = useStageGesture({
    x: overlay.x,
    y: overlay.y,
    size: overlay.width,
    stageWidth,
    stageHeight,
    minRatio: MIN_IMAGE_WIDTH / overlay.width,
    maxRatio: MAX_IMAGE_WIDTH / overlay.width,
    onMove: (x, y) => applyGesture((doc) => updateOverlay(doc, overlay.id, { x, y })),
    onScale: (ratio, x, y) =>
      applyGesture((doc) => updateOverlay(doc, overlay.id, { width: overlay.width * ratio, x, y })),
    onTap: () => selectOverlay(overlay.id),
    onDrop: () => dropOverlay(overlay.id),
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="box-none">
      <GestureDetector gesture={gesture}>
        <Animated.View
          hitSlop={HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Picture"
          accessibilityState={{ selected }}
          style={[{ width: cardWidth, height: cardHeight, borderRadius: radius, boxShadow: `0 0 ${stageWidth * IMAGE_SHADOW_BLUR}px rgba(0,0,0,${IMAGE_SHADOW_ALPHA})` }, itemStyle]}
        >
          {uri && clip ? (
            <OverlayClip uri={uri} radius={radius} />
          ) : uri ? (
            <Image source={{ uri }} resizeMode="cover" style={[styles.image, { borderRadius: radius }]} />
          ) : (
            <View style={[styles.image, styles.placeholder, { borderRadius: radius }]} />
          )}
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
  image: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    backgroundColor: editor.w16,
  },
  selectedOutline: {
    position: 'absolute',
    top: -5,
    bottom: -5,
    left: -5,
    right: -5,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: color.white,
  },
});
