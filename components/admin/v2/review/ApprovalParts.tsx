// Shared pieces of Music and Account approval (design_handoff_v2_review §3.4,
// §3.5): the TikTok and Instagram cards, the notes sheet, the amber saved note
// card, the creator's screen recording cards and the popup player.
import { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { posterForVideo } from '../../../ui/MediaThumb';
import { color, editor, radius, shadow, text } from '../../../../theme/v2';
import { Button, Icon, InstagramFill, InstagramMark, Press, Sheet, TikTokMark, tap } from '../../../v2';
import { toast } from '../../../v2/Toast';

export type Platform = 'tiktok' | 'instagram';

const LABEL: Record<Platform, string> = { tiktok: 'TikTok', instagram: 'Instagram' };

/** Opens a platform URL: an installed app takes universal links, otherwise the browser does. */
export async function openPlatformUrl(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    toast.error('Could not open that link.');
  }
}

export function profileUrl(platform: Platform, handle: string): string {
  const clean = handle.replace(/^@/, '');
  return platform === 'instagram' ? `https://www.instagram.com/${clean}` : `https://www.tiktok.com/@${clean}`;
}

function PlatformDisc({ platform }: { platform: Platform }) {
  if (platform === 'instagram') {
    return (
      <InstagramFill style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
        <InstagramMark size={20} />
      </InstagramFill>
    );
  }
  return (
    <View style={{ width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.ink, alignItems: 'center', justifyContent: 'center' }}>
      <TikTokMark size={20} />
    </View>
  );
}

/** 118 high card: platform disc and open_in_new on top, label and sub below. Disabled without a URL. */
export function PlatformCard({ platform, sub, url }: { platform: Platform; sub: string; url: string | null }) {
  const off = url === null;
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={`${LABEL[platform]}, ${sub}`}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={() => url && void openPlatformUrl(url)}
      style={[styles.platform, off && { opacity: 0.55 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <PlatformDisc platform={platform} />
        <Icon name="open_in_new" size={18} color={color.grey3} />
      </View>
      <View>
        <Text style={{ fontSize: 15, lineHeight: 19, fontWeight: '600', color: color.ink }}>{LABEL[platform]}</Text>
        <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, fontWeight: '500', color: color.grey4 }}>
          {sub}
        </Text>
      </View>
    </Press>
  );
}

/** TikTok always left, Instagram always right. */
export function PlatformGrid({ tiktok, instagram }: { tiktok: { sub: string; url: string | null }; instagram: { sub: string; url: string | null } }) {
  return (
    <View style={styles.grid}>
      <PlatformCard platform="tiktok" {...tiktok} />
      <PlatformCard platform="instagram" {...instagram} />
    </View>
  );
}

/** Request changes: a 120px note and Save changes, disabled while empty. */
export function NoteSheet({ open, creator, initial, onClose, onSave }: { open: boolean; creator: string; initial: string; onClose: () => void; onSave: (note: string) => void }) {
  const [note, setNote] = useState(initial);
  useEffect(() => {
    if (open) setNote(initial);
  }, [open, initial]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      footer={<Button label="Save changes" disabled={note.trim().length === 0} onPress={() => onSave(note.trim())} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <Press accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeDisc}>
          <Icon name="close" size={18} color={color.ink} />
        </Press>
        <Text numberOfLines={1} style={[text.row, { flex: 1 }]}>
          Notes for {creator}
        </Text>
      </View>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note"
        placeholderTextColor={color.grey3}
        multiline
        autoFocus
        style={styles.textarea}
      />
    </Sheet>
  );
}

/** Saved note under the grid: amber tint, edit_note, the text, chevron to edit. */
export function NoteCard({ note, onPress }: { note: string; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel="Edit note" onPress={onPress} style={styles.noteCard}>
      <Icon name="edit_note" size={22} color={color.amber} />
      <Text style={[text.body, { flex: 1, color: color.ink }]}>{note}</Text>
      <Icon name="chevron_right" size={20} color={color.amber} />
    </Press>
  );
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function Shade() {
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 1 1">
      <Defs>
        <LinearGradient id="clipShade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.4" stopColor={color.ink} stopOpacity={0} />
          <Stop offset="1" stopColor={color.ink} stopOpacity={0.65} />
        </LinearGradient>
      </Defs>
      <Rect width={1} height={1} fill="url(#clipShade)" />
    </Svg>
  );
}

/** 9:12 recording card: poster frame, play disc, label and sub at bottom left. */
export function ClipCard({ label, sub, uri, onPress }: { label: string; sub: string; uri: string | null; onPress: () => void }) {
  const [poster, setPoster] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (uri) void posterForVideo(uri).then((p) => live && setPoster(p));
    return () => {
      live = false;
    };
  }, [uri]);
  const off = uri === null;
  return (
    <Press accessibilityRole="button" accessibilityLabel={off ? `${label}, not uploaded` : `Play ${label}`} disabled={off} onPress={onPress} style={[styles.clip, off && { opacity: 0.6 }]}>
      {poster ? <Animated.Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      <Shade />
      <View style={styles.clipPlay}>
        <Icon name={off ? 'videocam' : 'play_arrow'} size={28} color={color.ink} />
      </View>
      <View style={{ position: 'absolute', left: 12, right: 12, bottom: 12 }}>
        <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 19, fontWeight: '600', color: color.white }}>
          {label}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 12, lineHeight: 16, fontWeight: '500', color: color.white, opacity: 0.8 }}>
          {off ? 'Not uploaded' : sub}
        </Text>
      </View>
    </Press>
  );
}

/** Hold this long on the right side and the recording runs at double speed until the finger lifts. */
const HOLD_MS = 220;
const FAST = 2;

type Clip = { uri: string; label: string };

/**
 * A feed recording, watched the way a feed is: the whole screen, black, the
 * recording whole and untouched in the middle (nothing is drawn over it, since
 * it is a recording of a phone screen with its own bars). A tap pauses. Holding
 * the right side plays at 2x until the finger lifts. The bar under it scrubs.
 */
function PopupBody({ clip, clips, onPick, onClose }: { clip: Clip; clips: Clip[]; onPick?: (c: Clip) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(clip.uri, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.1;
    p.play();
  });
  const [playing, setPlaying] = useState(true);
  const [fast, setFast] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [stageW, setStageW] = useState(0);
  const [barW, setBarW] = useState(0);
  const fade = useSharedValue(0);

  useEffect(() => {
    fade.set(withTiming(1, { duration: 200 }));
    const a = player.addListener('timeUpdate', (e) => {
      setTime(e.currentTime);
      if (player.duration > 0) setDuration(player.duration);
    });
    const b = player.addListener('playingChange', (e) => setPlaying(e.isPlaying));
    return () => {
      a.remove();
      b.remove();
    };
  }, [player, fade]);

  const shown = useAnimatedStyle(() => ({ opacity: fade.get() }));
  const close = () => {
    fade.set(withTiming(0, { duration: 160 }));
    setTimeout(onClose, 160);
  };
  const speed = (on: boolean) => {
    if (on === fast) return;
    if (on) {
      tap();
      // A paused recording starts again under the finger, as a feed does.
      if (!player.playing) player.play();
    }
    player.playbackRate = on ? FAST : 1;
    setFast(on);
  };
  const seek = (x: number) => {
    if (barW <= 0 || duration <= 0) return;
    const to = Math.min(1, Math.max(0, x / barW)) * duration;
    player.currentTime = to;
    setTime(to);
  };
  const progress = duration > 0 ? Math.min(1, time / duration) : 0;

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: editor.black, paddingTop: insets.top + 6, paddingBottom: insets.bottom + 10 }, shown]}>
      <View style={{ height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
        <Press accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={8} style={styles.viewerClose}>
          <Icon name="close" size={22} color={editor.white} />
        </Press>
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
          {clips.length > 1 && onPick ? (
            clips.map((c) => {
              const on = c.uri === clip.uri;
              return (
                <Press key={c.uri} accessibilityRole="button" accessibilityLabel={c.label} accessibilityState={{ selected: on }} haptic={!on} onPress={() => (on ? undefined : onPick(c))} style={[styles.viewerTab, on ? { backgroundColor: editor.w16 } : null]}>
                  <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: on ? editor.white : editor.w55 }}>{c.label}</Text>
                </Press>
              );
            })
          ) : (
            <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 20, fontWeight: '700', color: editor.white }}>{clip.label}</Text>
          )}
        </View>
        {/* Holds the title in the middle. */}
        <View style={{ width: 40 }} />
      </View>

      <View style={{ flex: 1, marginTop: 8, marginHorizontal: 12, borderRadius: 16, overflow: 'hidden', backgroundColor: editor.stage }} onLayout={(e) => setStageW(e.nativeEvent.layout.width)}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          accessibilityHint="Hold the right side to play at double speed"
          style={StyleSheet.absoluteFill}
          delayLongPress={HOLD_MS}
          onPress={() => (playing ? player.pause() : player.play())}
          onLongPress={(e) => {
            if (stageW > 0 && e.nativeEvent.locationX >= stageW / 2) speed(true);
          }}
          onPressOut={() => speed(false)}
        >
          {!playing && !fast ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
              <Icon name="play_arrow" size={84} color={editor.w70} />
            </View>
          ) : null}
        </Pressable>
        {fast ? (
          <View pointerEvents="none" style={styles.viewerFast}>
            <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '800', color: editor.white }}>2x</Text>
            <Icon name="fast_forward" size={18} color={editor.white} />
          </View>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 6 }}>
        <Text style={styles.viewerTime}>{fmtTime(time)}</Text>
        {/* The track is thin; the strip a finger lands on is not. */}
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="Position"
          style={{ flex: 1, height: 36, justifyContent: 'center' }}
          onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={(e) => seek(e.nativeEvent.locationX)}
          onResponderMove={(e) => seek(e.nativeEvent.locationX)}
        >
          <View pointerEvents="none" style={{ height: 4, borderRadius: radius.pill, backgroundColor: editor.w25 }}>
            <View style={{ height: 4, width: `${progress * 100}%`, borderRadius: radius.pill, backgroundColor: editor.white }} />
          </View>
        </View>
        <Text style={[styles.viewerTime, { textAlign: 'right', color: editor.w55 }]}>{fmtTime(duration)}</Text>
      </View>
    </Animated.View>
  );
}

/**
 * The feed recording viewer, over the whole screen. `clips` is every recording
 * of the account: with more than one, the top of the viewer switches between
 * them (`onPick`) without closing.
 */
export function ClipPopup({ clip, clips, onPick, onClose }: { clip: Clip | null; clips?: Clip[]; onPick?: (c: Clip) => void; onClose: () => void }) {
  if (!clip) return null;
  return (
    <Modal visible animationType="none" statusBarTranslucent onRequestClose={onClose}>
      {/* Keyed by the recording: switching makes a fresh player at normal speed. */}
      <PopupBody key={clip.uri} clip={clip} clips={clips?.length ? clips : [clip]} onPick={onPick} onClose={onClose} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', gap: 10 },
  platform: { flex: 1, height: 118, padding: 14, borderRadius: radius.card, backgroundColor: color.card, justifyContent: 'space-between', ...shadow.card },
  closeDisc: { width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' },
  textarea: { height: 120, padding: 14, borderRadius: radius.option, backgroundColor: color.grey1, fontSize: 15, lineHeight: 20, color: color.ink, textAlignVertical: 'top' },
  noteCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.card, backgroundColor: color.amberTint, marginTop: 12 },
  clip: { flex: 1, aspectRatio: 9 / 12, borderRadius: radius.card, overflow: 'hidden', backgroundColor: color.ink },
  clipPlay: { position: 'absolute', top: '50%', left: '50%', marginTop: -24, marginLeft: -24, width: 48, height: 48, borderRadius: radius.pill, backgroundColor: color.white, opacity: 0.92, alignItems: 'center', justifyContent: 'center' },
  viewerClose: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: editor.w16, alignItems: 'center', justifyContent: 'center' },
  viewerTab: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center' },
  viewerFast: { position: 'absolute', top: 14, alignSelf: 'center', height: 32, paddingLeft: 12, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k60, flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewerTime: { width: 40, fontSize: 13, lineHeight: 18, fontWeight: '700', color: editor.white, fontVariant: ['tabular-nums'] },
});
