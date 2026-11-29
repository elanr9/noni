import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library/legacy';
import Animated, { FadeIn, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { GsMedia } from '../../../../lib/brief-library';
import { color, radius, shadow, text } from '../../../../theme/v2';
import { Button, Icon, Press, Seg } from '../../../v2';
import { useCompany } from '../../../../lib/company-context';
import { usePresence } from './usePresence';
import { listMediaLibrary, longLivedMediaUrl, uploadBriefMedia, type MediaLibraryItem } from '../../../../lib/media-library-api';

const PAGE = 48;

type Tile = { id: string; uri: string; dur: number; label: string; ratio: number };

export interface MediaPickerSheetProps {
  open: boolean;
  onClose: () => void;
  onPick: (m: GsMedia) => void;
}

/** Light sheet, 62% tall: the company's Library media first, then Camera roll (uploaded for creators). Tiles keep each file's shape. */
export function MediaPickerSheet({ open, onClose, onPick }: MediaPickerSheetProps) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<'roll' | 'brand'>('brand');
  const [libKind, setLibKind] = useState<'screenshot' | 'recording'>('screenshot');
  const [tiles, setTiles] = useState<Tile[] | null>(null);
  const [denied, setDenied] = useState(false);
  const companyId = useCompany().active?.companyId ?? null;
  const [lib, setLib] = useState<MediaLibraryItem[] | null>(null);
  const [libError, setLibError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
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

  /** Upload a local file so every creator can open it, then hand it to the brief. */
  const finish = async (key: string, localUri: string, m: Omit<GsMedia, 'src'>) => {
    if (busy) return;
    if (!companyId) {
      setUploadError('Pick a company first.');
      return;
    }
    setBusy(key);
    setUploadError(null);
    try {
      const src = await uploadBriefMedia(companyId, localUri, m.kind === 'video');
      onPick({ ...m, src });
      onClose();
    } catch {
      setUploadError("Couldn't upload that file. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!open || tiles) return;
    let live = true;
    (async () => {
      try {
        const perm = await MediaLibrary.requestPermissionsAsync();
        if (!perm.granted) {
          if (live) setDenied(true);
          return;
        }
        const page = await MediaLibrary.getAssetsAsync({ mediaType: ['photo', 'video'], first: PAGE, sortBy: [MediaLibrary.SortBy.creationTime] });
        if (!live) return;
        setTiles(page.assets.map((a) => ({ id: a.id, uri: a.uri, dur: Math.round(a.duration), label: a.filename, ratio: a.width && a.height ? a.height / a.width : 1 })));
      } catch {
        if (live) setDenied(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [open, tiles]);

  const pickSystem = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    const dur = a.type === 'video' ? Math.round((a.duration ?? 0) / 1000) : 0;
    await finish('system', a.uri, { label: a.fileName ?? 'Camera roll', kind: dur > 0 ? 'video' : 'image', dur });
  };

  const pickTile = async (t: Tile) => {
    let uri = t.uri;
    try {
      const info = await MediaLibrary.getAssetInfoAsync(t.id);
      uri = info.localUri ?? t.uri;
    } catch {
      uri = t.uri;
    }
    await finish(t.id, uri, { label: t.label, kind: t.dur > 0 ? 'video' : 'image', dur: t.dur });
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
            <Text style={{ ...text.row }}>Adding it for your creators</Text>
          </Animated.View>
        ) : null}
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 30 + insets.bottom }}>
          {tab === 'roll' ? (
            denied ? (
              <View style={{ padding: 20, gap: 12, alignItems: 'center' }}>
                <Text style={{ ...text.body, color: color.grey4, textAlign: 'center' }}>Photos access is off. Pick one file instead.</Text>
                <Button label="Choose a photo or video" onPress={() => void pickSystem()} style={{ flex: 0, alignSelf: 'stretch' }} />
              </View>
            ) : (
              <Masonry
                cols={cols}
                gap={GAP}
                width={tileW}
                lead={
                  /* The system picker works on every phone and with limited Photos access, so it always leads. */
                  <Press accessibilityRole="button" accessibilityLabel="All photos" onPress={() => void pickSystem()} style={{ width: tileW, height: tileW, borderRadius: radius.thumb, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', gap: 6, ...shadow.card }}>
                    <Icon name="photo_library" size={26} color={color.blue} />
                    <Text style={{ fontSize: 13, fontWeight: '600', color: color.ink }}>All photos</Text>
                  </Press>
                }
                leadH={tileW}
                items={(tiles ?? []).map((t) => ({ key: t.id, ratio: t.ratio }))}
                render={(i, w, h) => {
                  const t = tiles![i];
                  return (
                    <Press key={t.id} onPress={() => void pickTile(t)} style={{ width: w, height: h, borderRadius: radius.thumb, overflow: 'hidden', backgroundColor: color.grey2 }}>
                      <Image source={{ uri: t.uri }} resizeMode="contain" style={{ width: w, height: h }} />
                      {t.dur > 0 ? (
                        <View style={{ position: 'absolute', right: 5, bottom: 5, paddingHorizontal: 6, height: 20, borderRadius: radius.pill, backgroundColor: color.card, justifyContent: 'center' }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] }}>
                            {Math.floor(t.dur / 60)}:{String(t.dur % 60).padStart(2, '0')}
                          </Text>
                        </View>
                      ) : null}
                    </Press>
                  );
                }}
                loading={!tiles}
              />
            )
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