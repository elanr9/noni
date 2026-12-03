// Captions on the phone preview, from the words Edit my video heard. The
// render burns its own from the same audio; this draws them the way it does
// (ffmpegText.ts and the SUBTITLE_* constants in renderAdapter.ts): TikTok
// Sans 600 at 3.6% of the width, white with the classic black outline, at
// most two balanced lines inside 62% of the width, the block centred on
// subtitles.y.
import { memo, useMemo, type JSX } from 'react';
import { StyleSheet, View } from 'react-native';

import { captionAt, captionLines, outputWords } from '../../../../lib/auto-edit';
import type { VideoDocument } from '../../../../lib/edit-document';
import { wrapCaptionLines } from '../../../../lib/overlay-text-metrics';
import { useStudioStore } from '../../../../lib/studio-store';
import { OutlinedText } from '../../../ui/OutlinedText';
import { overlayTextStyle } from '../../../ui/OverlayTextBox';

/** Mirrors SUBTITLE_FONT_SIZE_VMIN, SUBTITLE_WIDTH and SUBTITLE_LINES on the server. */
const SIZE = 0.036;
const WIDTH = 0.62;
const LINES = 2;

export const CaptionPreview = memo(function CaptionPreview({ doc, width, height }: { doc: VideoDocument; width: number; height: number }): JSX.Element | null {
  const lines = useMemo(() => (doc.subtitles.enabled ? captionLines(outputWords(doc)) : []), [doc]);
  const playheadMs = useStudioStore((s) => s.playheadMs);
  const line = captionAt(lines, playheadMs);
  if (!line || width <= 0) return null;
  const fontSize = width * SIZE;
  const wrapped = wrapCaptionLines(line.text, WIDTH / SIZE, 'condensed').slice(0, LINES);
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: height * doc.subtitles.y }]}>
      <OutlinedText text={wrapped.join('\n')} fontSize={fontSize} color="#FFFFFF" style={overlayTextStyle(fontSize, false)} />
    </View>
  );
});

const styles = StyleSheet.create({
  // Zero tall at subtitles.y with its content centred on it, so one line and two both sit where the render puts them.
  wrap: { position: 'absolute', left: 0, right: 0, height: 0, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
});
