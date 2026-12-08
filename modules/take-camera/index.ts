// The recording camera (iOS). One file per take, written by the app itself,
// so the camera can turn mid take and the take keeps recording, sound
// unbroken. A build without the module (web, Android, an older dev client)
// reports it through TakeCamera being null and the screen falls back to
// expo-camera, where a flip ends the take and starts the next.
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import type { ComponentType, Ref } from 'react';

export type TakeCameraHandle = {
  /** Starts a take; resolves once it is stopped and the file is closed. */
  record(): Promise<{ uri: string }>;
  stop(): Promise<void>;
};

export type TakeCameraProps = {
  style?: StyleProp<ViewStyle>;
  facing: 'front' | 'back';
  /** 0 to 1, the same curve as expo-camera. */
  zoom: number;
  torch: boolean;
  /** False lets go of the camera and the mic while the screen is covered. */
  active: boolean;
  bitrate: number;
  /** The camera is running. Sent once; a flip needs no second wait. */
  onReady?: () => void;
  onError?: (event: { nativeEvent: { message: string } }) => void;
  ref?: Ref<TakeCameraHandle>;
};

const nativeModule = Platform.OS === 'ios' ? requireOptionalNativeModule('TakeCamera') : null;

export const TakeCamera: ComponentType<TakeCameraProps> | null = nativeModule !== null ? (requireNativeViewManager('TakeCamera') as ComponentType<TakeCameraProps>) : null;
