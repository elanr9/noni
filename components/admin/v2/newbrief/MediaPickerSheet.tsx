import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Animated, { FadeIn, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { GsMedia } from '../../../../lib/brief-library';
import { color, radius, shadow, text } from '../../../../theme/v2';
import { Button, Icon, Press, Seg } from '../../../v2';
import { useCompany } from '../../../../lib/company-context';
import { usePresence } from './usePresence';
import { listMediaLibrary, longLivedMediaUrl, uploadPickedMedia, type MediaLibraryItem } from '../../../../lib/media-library-api';
import { addRecentMedia, loadRecentMedia, type RecentMedia } from '../../../../lib/media-recents';

/** Most files one trip to the phone's picker brings in. */
const MAX_PICK = 10;

export interface MediaPickerSheetProps {
  open: boolean;
  onClose: () => void;
  onPick: (m: GsMedia) => void;
}

/**
 * Light sheet, 62% tall: the company's Library media first, then Camera roll. Noni never asks to see the
 * camera roll: Add opens the phone's own picker, which hands over only the screenshots and recordings chosen,
 * and what was added before stays in the grid for one tap the next time. Tiles keep each file's shape.
 */
export function MediaPickerSheet({ open, onClose, onPick }: MediaPickerSheetProps) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<'roll' | 'brand'>('brand');
  const [libKind, setLibKind] = useState<'screenshot' | 'recording'>('screenshot');
  const [recents, setRecents] = useState<RecentMedia[] | null>(null);
  const companyId = useCompany().active?.companyId ?? null;
  const [lib, setLib] = useState<MediaLibraryItem[] | null>(null);
  const [libError, setLibError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // "2 of 3" while several files go up.
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const sheetH = height * 0.62;
  const { mounted, progress } = usePresence(open);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - progress.get()) * sheetH }] }));

  useEffect(() => {
    if (!open || tab !== 'brand' || lib || !companyId) return;
    let live = true;
    listMediaLibrary(companyId)
      .then((items) => live && setLib(items))
      .catch(() => live && setLibError(true));
    return () => {
      live = false;
    };
  }, [open, tab, lib, companyId]);

  // What this phone added before, read when the sheet opens.
  useEffect(() => {
    if (!open || !companyId) return;
    let live = true;
    void loadRecentMedia(companyId).then((list) => live && setRecents(list));
    return () => {
      live = false;
    };
  }, [open, companyId]);

  /** The phone's picker: no access to the camera roll is asked for, only the files chosen come back. */
  const pickSystem = async () => {
    if (busy) return;
    if (!companyId) {
      setUploadError('Pick a company first.');
      return;
    }
    setUploadError(null);
    let res: ImagePicker.ImagePickerResult;
    try {
      res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        // Untouched here: a screenshot gets its one JPEG pass on the way up.
        quality: 1,
        exif: false,
        // A recording comes back as 720p H.264: sharp at the size it is shown, small enough to upload, and it plays everywhere.
        videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
        allowsMultipleSelection: true,
        selectionLimit: MAX_PICK,
        orderedSelection: true,
      });
    } catch {
      setUploadError("Couldn't open your photos. Try again.");
      return;
    }
    if (res.canceled || res.assets.length === 0) return;
    setBusy('system');
    const added: RecentMedia[] = [];
    let failed: string | null = null;
    for (const [i, a] of res.assets.entries()) {
      if (res.assets.length > 1) setProgressLabel(`${i + 1} of ${res.assets.length}`);
      const video = a.type === 'video';
      try {
        const up = await uploadPickedMedia(companyId, a.uri, video);
        added.push({
          // The link is the file's own name in storage, so it is unique.
          id: up.src,
          src: up.src,
          poster: up.poster,
          label: video ? 'Screen recording' : 'Screenshot',
          kind: video ? 'video' : 'image',
          dur: video ? Math.max(1, Math.round((a.duration ?? 0) / 1000)) : 0,
          ratio: a.width > 0 && a.height > 0 ? a.height / a.width : 16 / 9,
        });
      } catch (e) {
        failed = e instanceof Error && /^That video is/.test(e.message) ? e.message : "Couldn't upload that file. Check your connection and try again.";
      }
    }
    if (added.length > 0) setRecents(await addRecentMedia(companyId, added));
    setBusy(null);
    setProgressLabel(null);
    if (failed) setUploadError(failed);
    // One file chosen is the one wanted: it goes straight on. Several wait in the grid to be tapped.
    if (added.length === 1 && res.assets.length === 1) pickRecent(added[0]);
  };

  const pickRecent = (r: RecentMedia) => {
    if (busy) return;
    onPick({ src: r.src, poster: r.poster ?? null, label: r.label, kind: r.kind, dur: r.dur });
    onClose();
  };

  const pickLib = async (item: MediaLibraryItem) => {
    if (busy) return;
    setBusy(item.id);
    setUploadError(null);
    try {
      const video = item.kind === 'recording';
      const [src, poster] = await Promise.all([longLivedMediaUrl(item.path), video && item.thumbPath ? longLivedMediaUrl(item.thumbPath) : Promise.resolve(null)]);
      onPick({ src, poster, label: item.title ?? (video ? 'Screen recording' : 'Screenshot'), kind: video ? 'video' : 'image', dur: video ? Math.round((item.durationMs ?? 0) / 1000) : 0 });
      onClose();
    } catch {
      setUploadError("Couldn't open that file. Try again.");
    } finally {
      setBusy(null);
    }
  };

  if (!mounted) return null;
  const GAP = 6;
  const cols = 3;
  const tileW = (width - 32 - GAP * (cols - 1)) / cols;
  const libItems = (lib ?? []).filter((i) => i.kind === libKind);
  const chip = (on: boolean) => ({ height: 30, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: on ? color.blueTint : color.card, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderColor: on ? color.blue : color.grey2 });
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[{ flex: 1, backgroundColor: color.scrimDeep }, scrimStyle]}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1 }} />
      </Animated.View>
      <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: sheetH, backgroundColor: color.bg, borderTopLeftRadius: radius.sheetLg, borderTopRightRadius: radius.sheetLg, overflow: 'hidden' }, panelStyle]}>
        <View style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 6 }}>
          <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: color.grey3 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: 4, paddingHorizontal: 16, paddingBottom: 12, gap: 10 }}>
          <Seg
            style={{ flex: 1 }}
            value={tab}
            onChange={setTab}
            options={[
              { key: 'brand', label: 'Library' },
              { key: 'roll', label: 'Camera roll' },
            ]}
          />
          <Press accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card }}>
            <Icon name="close" size={20} color={color.ink} />
          </Press>
        </View>
        {uploadError ? <Text style={{ marginHorizontal: 16, marginBottom: 10, fontSize: 13, lineHeight: 18, color: color.amber }}>{uploadError}</Text> : null}
        {tab === 'brand' && lib && !libError ? (
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12 }}>
            {(
              [
                ['screenshot', 'Screenshots'],
                ['recording', 'Screen recordings'],
              ] as const
            ).map(([k, l]) => (
              <Press key={k} onPress={() => setLibKind(k)} accessibilityRole="tab" accessibilityState={{ selected: libKind === k }} style={chip(libKind === k)}>
                <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: libKind === k ? color.blueDeep : color.ink }}>{l}</Text>
              </Press>
            ))}
          </View>
        ) : null}
        {busy ? (
          <Animated.View entering={FadeIn.duration(150)} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 5, backgroundColor: 'rgba(242,243,245,0.88)', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <ActivityIndicator color={color.blue} />
            <Text style={{ ...text.row }}>{progressLabel ? `Adding ${progressLabel}` : 'Adding'}</Text>
          </Animated.View>
        ) : null}
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 30 + insets.bottom }}>
          {tab === 'roll' ? (
            <Masonry
              cols={cols}
              gap={GAP}
              width={tileW}
              lead={
                <Press key="add" accessibilityRole="button" accessibilityLabel="Add from camera roll" onPress={() => void pickSystem()} style={{ width: tileW, height: tileW, borderRadius: radius.thumb, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', gap: 6, ...shadow.card }}>
                  <Icon name="add_photo_alternate" size={28} color={color.blue} />
                  <Text style={{ fontSize: 14, fontWeight: '700', color: color.ink }}>Add</Text>
                </Press>
              }
              leadH={tileW}
              items={(recents ?? []).map((r) => ({ key: r.id, ratio: r.ratio }))}
              render={(i, w, h) => {
                const r = recents![i];
                return (
                  <Press key={r.id} accessibilityRole="button" accessibilityLabel={r.kind === 'video' ? `Screen recording, ${r.dur} seconds` : 'Screenshot'} onPress={() => pickRecent(r)} style={{ width: w, height: h, borderRadius: radius.thumb, overflow: 'hidden', backgroundColor: color.grey2 }}>
                    <Image source={{ uri: r.kind === 'video' ? (r.poster ?? undefined) : r.src }} resizeMode="cover" style={{ width: w, height: h }} />
                    {r.kind === 'video' ? (
                      <View style={{ position: 'absolute', left: 5, bottom: 5, flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 3, paddingRight: 7, height: 20, borderRadius: radius.pill, backgroundColor: color.card }}>
                        <Icon name="play_arrow" size={14} color={color.ink} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] }}>
                          {Math.floor(r.dur / 60)}:{String(r.dur % 60).padStart(2, '0')}
                        </Text>
                      </View>
                    ) : null}
                  </Press>
                );
              }}
            />
          ) : libError ? (
            <View style={{ padding: 20, gap: 12, alignItems: 'center' }}>
              <Text style={{ ...text.body, color: color.grey4, textAlign: 'center' }}>{"Couldn't load your Library."}</Text>
              <Button
                label="Try again"
                onPress={() => {
                  setLibError(false);
                  setLib(null);
                }}
                style={{ flex: 0, alignSelf: 'stretch' }}
              />
            </View>
          ) : !lib ? (
            <View style={{ padding: 32, alignItems: 'center' }}>
              <ActivityIndicator color={color.blue} />
            </View>
          ) : libItems.length === 0 ? (
            <View style={{ padding: 20, alignItems: 'center' }}>
              <Text style={{ ...text.body, color: color.grey4, textAlign: 'center' }}>{libKind === 'screenshot' ? 'No screenshots yet' : 'No screen recordings yet'}</Text>
            </View>
          ) : (
            <Masonry
              cols={cols}
              gap={GAP}
              width={tileW}
              items={libItems.map((item) => ({ key: item.id, ratio: item.width && item.height ? item.height / item.width : 16 / 9, extra: 26 }))}
              render={(i, w, h) => {
                const item = libItems[i];
                const imgH = h - 26;
                return (
                  <Press key={item.id} onPress={() => void pickLib(item)} style={{ width: w, height: h, borderRadius: radius.thumb, overflow: 'hidden', backgroundColor: color.card, ...shadow.card }}>
                    <View style={{ width: w, height: imgH, backgroundColor: color.grey1 }}>
                      <Image source={{ uri: item.previewUrl }} resizeMode="contain" style={{ width: w, height: imgH }} />
                      {item.kind === 'recording' ? (
                        <View pointerEvents="none" style={{ position: 'absolute', top: imgH / 2 - 14, left: w / 2 - 14, width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.float }}>
                          <Icon name="play_arrow" size={18} color={color.blue} />
                        </View>
                      ) : null}
                    </View>
                    <Text numberOfLines={1} style={{ height: 26, paddingHorizontal: 7, paddingTop: 6, fontSize: 12, fontWeight: '600', color: color.ink }}>
                      {item.title ?? (item.kind === 'recording' ? 'Screen recording' : 'Screenshot')}
                    </Text>
                  </Press>
                );
              }}
            />
          )}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

/** Columns filled shortest first, so each tile keeps its own shape and shows the whole picture. */
function Masonry({ cols, gap, width, items, render, lead, leadH = 0, loading }: { cols: number; gap: number; width: number; items: { key: string; ratio: number; extra?: number }[]; render: (i: number, w: number, h: number) => React.ReactNode; lead?: React.ReactNode; leadH?: number; loading?: boolean }) {
  const columns: React.ReactNode[][] = Array.from({ length: cols }, () => []);
  const heights = Array.from({ length: cols }, () => 0);
  const put = (node: React.ReactNode, h: number) => {
    const c = heights.indexOf(Math.min(...heights));
    columns[c].push(node);
    heights[c] += h + gap;
  };
  if (lead) put(lead, leadH);
  if (loading)
    put(
      <View key="loading" style={{ width, height: width, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={color.blue} />
      </View>,
      width,
    );
  items.forEach((it, i) => {
    // Clamp very tall or very wide shapes so one tile never fills the sheet.
    const ratio = Math.min(Math.max(it.ratio || 1, 0.6), 1.6);
    const h = Math.round(width * ratio) + (it.extra ?? 0);
    put(render(i, width, h), h);
  });
  return (
    <View style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
      {columns.map((c, i) => (
        <View key={i} style={{ width, gap }}>
          {c}
        </View>
      ))}
    </View>
  );
}