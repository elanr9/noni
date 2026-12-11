// A campaign manager edits a creator's slideshow post in place: the same
// editor the creator made it in, opened on the post as it was sent. Words,
// their size, color, place and background, and the pictures laid on a slide
// can change; the photos and their framing stay the creator's. Save writes the
// post's own document and the slides are baked again, so nothing has to be
// sent back to the creator for a small fix.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, View } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { signedVideoUrl } from '../../../lib/admin-api';
import { stText, type ClipDoc, type StOverlay, type StText } from '../../../lib/brief-library';
import { toTextOverlay } from '../../../lib/brief-template-doc';
import { parseOverlayCrop, type Slide, type SlideImage, type SlideshowDocument } from '../../../lib/edit-document';
import type { OverlayBox } from '../../../lib/overlay-boxes';
import { uploadFileToStorage } from '../../../lib/storage-upload';
import { supabase } from '../../../lib/supabase';
import type { Json } from '../../../lib/types';
import { editor } from '../../../theme/v2';
import { SlideshowEditor } from '../../creator/v2/slideshow/SlideshowEditor';
import type { EdSlide } from '../../creator/v2/slideshow/SlideView';
import { centeredCrop } from '../../creator/slides/photo-crop';
import type { SlideCrop } from '../../creator/v2/slides/model';
import { ToastHost, toast } from '../../v2/Toast';

/** StText.size is px on a frame this wide; a box's size is a fraction of the frame width. */
const ST_FRAME_W = 300;
const FRAME_ASPECT = 9 / 16;

const isLocal = (p: string) => /^(file:|ph:|assets-library:|content:)/.test(p);

/** A document box as the editor's text: same words, place, size, color and background. */
function boxToText(b: OverlayBox): StText {
  return stText(b.text, {
    id: b.id,
    x: b.x * 100,
    y: b.y * 100,
    w: (b.width ?? 0.6) * 100,
    size: b.size * ST_FRAME_W,
    color: b.color,
    style: b.bg ? 'bg' : 'outline',
    spans: (b.spans ?? []).map((s) => ({ start: s.start, end: s.end, ...(s.color ? { color: s.color } : {}) })),
  });
}

function textsToBoxes(texts: StText[]): OverlayBox[] {
  return texts
    .filter((t) => t.text.trim().length > 0)
    .map((t) => {
      const { kind: _kind, startMs: _s, endMs: _e, ...box } = toTextOverlay(t, 0, 0);
      return box;
    });
}

/** The creator's framing (a window of the photo in its own pixels) as the editor's zoom and move. */
function cropOf(slide: Slide, size: { width: number; height: number } | null): SlideCrop | null {
  if (!slide.crop || !size || size.width <= 0 || size.height <= 0) return null;
  const cover = centeredCrop(size, FRAME_ASPECT);
  const w = slide.crop.width / size.width;
  const h = slide.crop.height / size.height;
  if (w <= 0 || h <= 0) return null;
  const z = Math.max(1, Math.min(3, cover.width / w));
  const x = 100 * (0.5 - (slide.crop.x / size.width + w / 2 - cover.x) / cover.width);
  const y = 100 * (0.5 - (slide.crop.y / size.height + h / 2 - cover.y) / cover.height);
  return { z, x, y };
}

/** Something an <Image> can open for a stored picture. */
async function picUrl(path: string): Promise<string> {
  if (/^https?:/.test(path) || isLocal(path)) return path;
  try {
    return await signedVideoUrl(path);
  } catch {
    const { data } = await supabase.storage.from('brief-assets').createSignedUrl(path, 3600);
    return data?.signedUrl ?? path;
  }
}

export function ManagerSlidesEdit({
  doc,
  submissionId,
  companyId,
  assignmentId,
  index,
  handle,
  onSaved,
  onDone,
  onCancel,
}: {
  doc: SlideshowDocument;
  submissionId: string;
  companyId: string;
  assignmentId: string;
  /** The slide to open on. */
  index: number;
  handle?: string;
  /** The document as saved, so the screen behind holds what the post now says. */
  onSaved?: (doc: SlideshowDocument) => void;
  /** Saved (changed) or closed with nothing changed. Throws keep the editor open. */
  onDone: (changed: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const [eds, setEds] = useState<EdSlide[] | null>(null);
  const [at, setAt] = useState(Math.max(0, Math.min(index, doc.slides.length - 1)));
  const [saving, setSaving] = useState(false);
  /** The stored picture behind each overlay that came with the post, by overlay id. */
  const stored = useRef(new Map<string, SlideImage>());
  /** Each slide as it opened, by slide id, to tell which ones changed. */
  const [first, setFirst] = useState<Record<string, string>>({});

  useEffect(() => {
    let live = true;
    void (async () => {
      const made = await Promise.all(
        doc.slides.map(async (s): Promise<EdSlide> => {
          const asset = doc.assets.find((a) => a.id === s.assetId);
          const size = asset?.width && asset.height ? { width: asset.width, height: asset.height } : null;
          const overlays: StOverlay[] = await Promise.all(
            (s.pics ?? []).map(async (p, k): Promise<StOverlay> => {
              const id = `${s.id}-pic${k}`;
              stored.current.set(id, p);
              return { id, src: await picUrl(p.path), label: '', x: p.x * 100, y: p.y * 100, w: p.width * 100, ...(p.crop ? { crop: p.crop } : {}) };
            }),
          );
          // Always the creator's own whole photo, from the post's document. The baked slide is already cut to the
          // frame with the words on it: shown through the crop it was cut again (zoomed in) and every word doubled.
          const photo = asset?.storagePath ? await signedVideoUrl(asset.storagePath).catch(() => null) : null;
          return { id: s.id, doc: { texts: s.boxes.map(boxToText), overlays }, photo, crop: cropOf(s, size), aspect: size ? size.width / size.height : null };
        }),
      );
      if (!live) return;
      setFirst(Object.fromEntries(made.map((e) => [e.id, JSON.stringify(e.doc)])));
      setEds(made);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the post as it was when the editor opened
  }, []);

  const changed = useMemo(() => !!eds && eds.some((e) => JSON.stringify(e.doc) !== first[e.id]), [eds, first]);

  const save = async () => {
    if (!eds || saving) return;
    if (!changed) return onCancel();
    setSaving(true);
    try {
      const stamp = Date.now();
      const slides: Slide[] = [];
      for (let i = 0; i < doc.slides.length; i++) {
        const s = doc.slides[i];
        const ed = eds.find((e) => e.id === s.id);
        // A slide nobody touched stays exactly as the creator sent it.
        if (!ed || JSON.stringify(ed.doc) === first[s.id]) {
          slides.push(s);
          continue;
        }
        const pics: SlideImage[] = [];
        for (let k = 0; k < ed.doc.overlays.length; k++) {
          const o = ed.doc.overlays[k];
          const crop = parseOverlayCrop(o.crop);
          const place = { x: o.x / 100, y: o.y / 100, width: o.w / 100, ...(crop ? { crop } : {}) };
          const was = stored.current.get(o.id);
          if (was) {
            pics.push({ path: was.path, ...(was.ig ? { ig: was.ig } : {}), ...place });
            continue;
          }
          const local = o.kind === 'video' ? (o.poster ?? '') : o.src;
          if (!local || /^grad:/.test(local)) continue;
          if (!isLocal(local)) {
            pics.push({ path: local, ...place });
            continue;
          }
          // A picture the manager added from the phone is stored beside the creator's.
          const path = `${companyId}/${assignmentId}/slides/${stamp}-m${i + 1}-pic${k + 1}.png`;
          const png = await ImageManipulator.manipulateAsync(local, [], { format: ImageManipulator.SaveFormat.PNG });
          await uploadFileToStorage({ bucket: 'videos', path, localUri: png.uri, contentType: 'image/png' });
          pics.push({ path, ...place });
        }
        // The Instagram copy takes the same words: a separate set would still say the old ones.
        const { instagramBoxes: _old, pics: _pics, ...rest } = s;
        slides.push({ ...rest, boxes: textsToBoxes(ed.doc.texts), ...(pics.length ? { pics } : {}) });
      }
      const next: SlideshowDocument = { ...doc, slides };
      const { error } = await supabase.from('submissions').update({ edit_document: next as unknown as Json }).eq('id', submissionId);
      if (error) throw new Error(error.message);
      onSaved?.(next);
      await onDone(true);
    } catch (e) {
      toast.error(e instanceof Error ? `Could not save: ${e.message}` : 'Could not save. Try again.');
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onCancel}>
      <GestureHandlerRootView style={{ flex: 1 }}>
      {eds ? (
        <SlideshowEditor
          slides={eds}
          index={at}
          onIndex={setAt}
          onDoc={(id, d: ClipDoc) => setEds((cur) => (cur ? cur.map((e) => (e.id === id ? { ...e, doc: d } : e)) : cur))}
          onBack={onCancel}
          backIcon="close"
          handle={handle}
          primary={{ label: saving ? 'Saving' : 'Save', onPress: () => void save(), disabled: saving || !changed }}
        />
      ) : (
        <View style={{ flex: 1, backgroundColor: editor.black, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={editor.white} />
        </View>
      )}
      {/* The app's own toasts are drawn under this screen: a failed save has to say so here. */}
      <ToastHost />
      </GestureHandlerRootView>
    </Modal>
  );
}
