// A recorded take playing on a loop, filling the screen the way the camera
// does. Used to watch a clip back from the strip (with Delete), and under the
// words of a Long Text once its one take is filmed, so the creator sends
// something they have seen.
import type { JSX } from 'react';
import { StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { editor } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';

export function ClipLoop({ uri, muted = false }: { uri: string; muted?: boolean }): JSX.Element {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.play();
  });
  return <VideoView player={player} nativeControls={false} contentFit="cover" style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

export function ClipReview({ uri, onClose, onDelete }: { uri: string; onClose: () => void; onDelete: () => void }): JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: editor.black }]}>
      <ClipLoop uri={uri} />
      <Press accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ position: 'absolute', left: 8, top: insets.top + 6, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="close" size={26} color={editor.white} />
      </Press>
      <Press accessibilityRole="button" accessibilityLabel="Delete clip" onPress={onDelete} style={{ position: 'absolute', alignSelf: 'center', bottom: Math.max(insets.bottom, 24) + 24, width: 60, height: 60, borderRadius: 999, backgroundColor: editor.k55, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="delete" size={26} color={editor.white} />
      </Press>
    </View>
  );
}
