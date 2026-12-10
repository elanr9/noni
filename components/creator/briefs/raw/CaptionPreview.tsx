// Captions on the phone preview, from the words Edit my video heard. The
// render burns its own from the same audio; this draws them the way it does
// (ffmpegText.ts and the SUBTITLE_* constants in renderAdapter.ts): TikTok
// Sans 600 at 3.6% of the width, white with the classic black outline, at
// most two balanced lines inside 62% of the width, the block centred on
// subtitles.y.
//
// Captions that are on always show something. While the video is paused
// between two lines (or before the first word) the next line shows, dimmed,
// so it is plain that captions are there. Before the words are in, a small
// line says they are on their way, could not be heard, or that nobody speaks.
import { memo, useMemo, type JSX } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { captionAt, captionLines, outputWords } from '../../../../lib/auto-edit';
import { useCaptionStatus, type CaptionStatus } from '../../../../lib/caption-status';
import type { VideoDocument } from '../../../../lib/edit-document';
import { wrapCaptionLines } from '../../../../lib/overlay-text-metrics';
import { useStudioStore } from '../../../../lib/studio-store';
import { OutlinedText } from '../../../ui/OutlinedText';
import { overlayTextStyle } from '../../../ui/OverlayTextBox';

/** Mirrors SUBTITLE_FONT_SIZE_VMIN, SUBTITLE_WIDTH and SUBTITLE_LINES on the server. */
const SIZE = 0.036;
const WIDTH = 0.62;
const LINES = 2;

const SAYS: Partial<Record<CaptionStatus, string>> = {
  getting: 'Getting captions',
  failed: 'Captions could not be heard. Turn them off and on',
  none: 'No speech heard',
};

export const CaptionPreview = memo(function CaptionPreview({ doc, width, height }: { doc: VideoDocument; width: number; height: number }): JSX.Element | null {
  const lines = useMemo(() => (doc.subtitles.enabled ? captionLines(outputWords(doc)) : []), [doc]);
  const playheadMs = useStudioStore((s) => s.playheadMs);
  const playing = useStudioStore((s) => s.playing);
  const status = useCaptionStatus((s) => s.status);
  if (!doc.subtitles.enabled || width <= 0) return null;
  const now = captionAt(lines, playheadMs);
  // Paused where nobody speaks: the line that comes next (or the last one), dimmed.
  const near = now ?? (playing ? null : lines.find((l) => l.startMs >= playheadMs) ?? lines[lines.length - 1] ?? null);
  if (!near) {
    const says = lines.length === 0 ? SAYS[status] : undefined;
    if (!says) return null;
    return (
      <View pointerEvents="none" style={[styles.wrap, { top: height * doc.subtitles.y }]}>
        <View style={styles.note}>
          <Text allowFontScaling={false} numberOfLines={1} style={[styles.noteText, { fontSize: Math.max(11, width * 0.032) }]}>
            {says}
          </Text>
        </View>
      </View>
    );
  }
  const fontSize = width * SIZE;
  const wrapped = wrapCaptionLines(near.text, WIDTH / SIZE, 'condensed').slice(0, LINES);
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: height * doc.subtitles.y, opacity: now ? 1 : 0.5 }]}>
      <OutlinedText text={wrapped.join('\n')} fontSize={fontSize} color="#FFFFFF" style={overlayTextStyle(fontSize, false)} />
    </View>
  );
});

const styles = StyleSheet.create({
  // Zero tall at subtitles.y with its content centred on it, so one line and two both sit where the render puts them.
  wrap: { position: 'absolute', left: 0, right: 0, height: 0, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  note: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.55)' },
  noteText: { fontWeight: '600', color: '#FFFFFF' },
});
