// Picks a profile photo and crops it under a circle, the shape it is shown in
// everywhere. The phone's own crop is always a square on iPhone, so the photo
// comes back whole and is moved and pinched here.
//
//   const avatar = useAvatarPicker();
//   const uri = await avatar.pick();   // null when the person backed out
//   ...
//   {avatar.element}

import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, Modal, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from './Button';

const MAX_ZOOM = 5;
const OUT_PX = 1024;
const SHADE = 'rgba(0,0,0,0.62)';

type Picked = { uri: string; width: number; height: number };

/** `pick` throws when the photo library cannot be opened, like the picker does. */
export function useAvatarPicker(): { pick: () => Promise<string | null>; element: ReactElement | null } {
  const [picked, setPicked] = useState<Picked | null>(null);
  const settle = useRef<((uri: string | null) => void) | null>(null);

  const pick = useCallback(async (): Promise<string | null> => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return null;
    return new Promise<string | null>((resolve) => {
      settle.current = resolve;
      setPicked({ uri: asset.uri, width: asset.width, height: asset.height });
    });
  }, []);

  const finish = useCallback((uri: string | null) => {
    setPicked(null);
    settle.current?.(uri);
    settle.current = null;
  }, []);

  return { pick, element: picked ? <Cropper key={picked.uri} photo={picked} onDone={finish} /> : null };
}

function Cropper({ photo, onDone }: { photo: Picked; onDone: (uri: string | null) => void }) {
  const { width: screenW, height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [saving, setSaving] = useState(false);

  // The circle, and the photo at the size that just covers it.
  const d = Math.min(screenW - 32, screenH - insets.top - insets.bottom - 160);
  const base = d / Math.min(photo.width, photo.height);
  const w = photo.width * base;
  const h = photo.height * base;

  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  const gesture = Gesture.Simultaneous(
    Gesture.Pan()
      .onStart(() => {
        startX.value = tx.value;
        startY.value = ty.value;
      })
      .onUpdate((e) => {
        const mx = (w * scale.value - d) / 2;
        const my = (h * scale.value - d) / 2;
        tx.value = Math.min(mx, Math.max(-mx, startX.value + e.translationX));
        ty.value = Math.min(my, Math.max(-my, startY.value + e.translationY));
      }),
    Gesture.Pinch()
      .onStart(() => {
        startScale.value = scale.value;
      })
      .onUpdate((e) => {
        const s = Math.min(MAX_ZOOM, Math.max(1, startScale.value * e.scale));
        scale.value = s;
        // Zooming out must never uncover the circle.
        const mx = (w * s - d) / 2;
        const my = (h * s - d) / 2;
        tx.value = Math.min(mx, Math.max(-mx, tx.value));
        ty.value = Math.min(my, Math.max(-my, ty.value));
      }),
  );

  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      // What the circle's square covers, in the photo's own pixels.
      const perPx = 1 / (base * scale.value);
      const side = Math.min(photo.width, photo.height, d * perPx);
      const originX = Math.min(photo.width - side, Math.max(0, photo.width / 2 - tx.value * perPx - side / 2));
      const originY = Math.min(photo.height - side, Math.max(0, photo.height / 2 - ty.value * perPx - side / 2));
      const out = await ImageManipulator.manipulateAsync(
        photo.uri,
        [
          { crop: { originX: Math.round(originX), originY: Math.round(originY), width: Math.floor(side), height: Math.floor(side) } },
          ...(side > OUT_PX ? [{ resize: { width: OUT_PX } }] : []),
        ],
        { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG },
      );
      onDone(out.uri);
    } catch {
      // The whole photo still works: it is shown center cropped.
      onDone(photo.uri);
    }
  };

  // A ring wide enough to shade the whole screen around the circle.
  const ring = Math.max(screenW, screenH);

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={() => onDone(null)}>
      <GestureHandlerRootView style={styles.root}>
        <GestureDetector gesture={gesture}>
          <View style={styles.stage}>
            <Animated.Image source={{ uri: photo.uri }} style={[{ width: w, height: h }, moved]} />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                width: d + ring * 2,
                height: d + ring * 2,
                borderRadius: d / 2 + ring,
                borderWidth: ring,
                borderColor: SHADE,
              }}
            />
          </View>
        </GestureDetector>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <Button label="Cancel" variant="quiet" onPress={() => onDone(null)} disabled={saving} />
          {saving ? (
            <View style={styles.busy}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : (
            <Button label="Use photo" onPress={() => void save()} />
          )}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 16 },
  busy: { flex: 1, height: 52, alignItems: 'center', justifyContent: 'center' },
});
