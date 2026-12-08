// A recorded take played back on a loop, under the words of a Long Text once it is filmed.
import { type JSX } from 'react';
import { StyleSheet } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

export function ClipLoop({ uri, muted = false }: { uri: string; muted?: boolean }): JSX.Element {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.play();
  });
  return <VideoView player={player} nativeControls={false} contentFit="cover" style={StyleSheet.absoluteFill} pointerEvents="none" />;
}
