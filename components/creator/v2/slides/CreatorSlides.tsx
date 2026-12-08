// A creator's slideshow, start to send, on one editor. A guided brief opens on
// one page that says what the post is and what photo each slide wants; one
// trip to the camera roll fills every slide, in order, with the words already
// in place. With no template (an outline or a post from scratch) the photos
// picked become the slides and more can be added. Next opens the caption and
// Send.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { uid, type Brief, type ClipDoc } from '../../../../lib/brief-library';
import { slideOnScreen } from '../../../../lib/brief-template-slides';
import type { CaptionHints } from '../../../../lib/post-caption';
import { color, editor } from '../../../../theme/v2';
import { pickFromLibrary } from '../../briefs/slides/photo-picker';
import { Button, Icon, Press, Sheet, tap } from '../../../v2';
import { toast } from '../../../v2/Toast';
import { CaptionCard } from '../CaptionCard';
import { SentOverlay } from '../SentOverlay';
import { SlideshowEditor } from '../slideshow/SlideshowEditor';
import { SlideView, type EdSlide } from '../slideshow/SlideView';
import { clearSlidesDraft, loadSlidesDraft, saveSlidesDraft, slideDoc, slidesFromBrief, type Slide } from './model';

/** Most photos one post holds, the same as TikTok. */
const MAX_SLIDES = 35;

export interface CreatorSlidesProps {
  /** The brief being made; absent for a post from scratch. */
  brief?: Brief | null;
  handle?: string;
  companyId?: string;
  onClose: () => void;
  /** The post the caption belongs to, made the first time Next is tapped. */
  ensurePost?: () => Promise<{ id: string; caption?: string | null }>;
  /** Uploads the slides (photos, crops, words) as a slideshow submission. Resolves when the server has it. */
  onSubmit: (slides: Slide[], onProgress: (done: number, total: number) => void) => Promise<void>;
  /** After the Sent moment. */
  onSent: () => void;
  /** Where this post's slides are kept on the phone; the brief's own place when absent. */
  draftKey?: string;
}

const toEd = (s: Slide, hint?: string): EdSlide => ({ id: s.id, doc: slideDoc(s), photo: s.photo?.uri ?? null, crop: s.crop, hint });

export function CreatorSlides({ brief, handle, companyId, onClose, ensurePost, onSubmit, onSent, draftKey: ownKey }: CreatorSlidesProps) {
  const guided = !!brief && brief.kind === 'Guided' && (brief.clips ?? []).length > 0;
  const draftKey = ownKey ?? brief?.id ?? 'free';
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [intro, setIntro] = useState(!!brief);
  const [picking, setPicking] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [post, setPost] = useState<{ id: string; caption?: string | null } | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const slidesRef = useRef<Slide[]>([]);

  useEffect(() => {
    let live = true;
    void loadSlidesDraft(draftKey).then((d) => {
      if (!live) return;
      const fresh = brief && guided ? slidesFromBrief(brief) : [];
      // A draft keeps its photos, crops and edits; a template that changed length starts over.
      const start = d && (!guided || d.length === fresh.length) ? d : fresh;
      slidesRef.current = start;
      setSlides(start);
      if (start.some((s) => s.photo)) setIntro(false);
    });
    return () => {
      live = false;
    };
  }, [brief, guided, draftKey]);

  const commit = useCallback(
    (fn: (ss: Slide[]) => Slide[]) => {
      const next = fn(slidesRef.current);
      slidesRef.current = next;
      setSlides(next);
      saveSlidesDraft(draftKey, next);
    },
    [draftKey],
  );
  const patch = useCallback((id: string, p: Partial<Slide>) => commit((ss) => ss.map((s) => (s.id === id ? { ...s, ...p } : s))), [commit]);

  /**
   * One trip to the camera roll. On a template the photos fill the empty slides in order, starting at the one
   * in view (or replace just that one when it already has a photo); with no template each photo is a new slide.
   */
  const pick = useCallback(
    async (id: string | null, append = false) => {
      if (picking) return;
      setPicking(true);
      try {
        const ss = slidesRef.current;
        if (!guided && (append || !ss.length || !id)) {
          const room = MAX_SLIDES - ss.length;
          if (room <= 0) return;
          const photos = await pickFromLibrary(room);
          if (!photos.length) return;
          commit((cur) => cur.concat(photos.map((photo) => ({ id: uid(), photo, text: '', doc: null, crop: null }))));
          setIdx(ss.length);
          setIntro(false);
          return;
        }
        const at = Math.max(0, ss.findIndex((s) => s.id === id));
        const target = ss[at];
        if (target?.photo) {
          const [photo] = await pickFromLibrary(1);
          if (photo) patch(target.id, { photo, crop: null });
          return;
        }
        const order = ss.slice(at).concat(ss.slice(0, at)).filter((s) => !s.photo);
        const photos = await pickFromLibrary(order.length);
        if (!photos.length) return;
        const byId = new Map(photos.map((photo, k) => [order[k].id, photo]));
        commit((cur) => cur.map((s) => (byId.has(s.id) ? { ...s, photo: byId.get(s.id) ?? null, crop: null } : s)));
        setIntro(false);
      } catch (e) {
        toast.error(e instanceof Error && /permission|denied|access/i.test(e.message) ? 'Allow photo access in Settings to add photos.' : 'Could not open your photos. Try again.');
      } finally {
        setPicking(false);
      }
    },
    [commit, guided, patch, picking],
  );

  // From scratch there is nothing to read first: the camera roll opens straight away.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !slides || brief || slides.length) return;
    opened.current = true;
    void pick(null);
  }, [slides, brief, pick]);

  if (!slides) return <View style={{ flex: 1, backgroundColor: editor.black }} />;

  const hints = guided ? (brief?.clips ?? []).map((c) => (c.shot ?? '').trim()) : [];
  const eds = slides.map((s, k) => toEd(s, hints[k]));
  const n = slides.length;
  const filled = slides.filter((s) => s.photo).length;
  const ready = n > 0 && filled === n;

  const next = () => {
    if (!ready) {
      const empty = slides.find((s) => !s.photo);
      if (empty) {
        setIdx(slides.indexOf(empty));
        void pick(empty.id);
      } else void pick(null);
      return;
    }
    setSendOpen(true);
    if (!post && ensurePost) void ensurePost().then(setPost).catch(() => undefined);
  };
  const captionHints = (): CaptionHints => ({ onScreen: slidesRef.current.map((s) => s.text).filter(Boolean) });
  const send = async () => {
    if (sending) return;
    tap();
    setSending(true);
    setProgress(null);
    try {
      await onSubmit(slidesRef.current, (done, total) => setProgress({ done, total }));
      clearSlidesDraft(draftKey);
      setSendOpen(false);
      setSent(true);
      setTimeout(onSent, 1500);
    } catch (e) {
      toast.error(e instanceof Error ? `Could not send. ${e.message}` : 'Could not send. Try again.');
    } finally {
      setSending(false);
      setProgress(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: editor.black }}>
      <SlideshowEditor
        slides={eds}
        index={idx}
        onIndex={setIdx}
        onDoc={(id, doc: ClipDoc) => patch(id, { doc, text: slideOnScreen(doc) })}
        onBack={onClose}
        backIcon="close"
        handle={handle}
        primary={{ label: ready ? 'Next' : n === 0 ? 'Add photos' : filled === 0 ? 'Add photos' : `Add ${n - filled} more`, onPress: next }}
        onPhoto={(id) => void pick(id || null)}
        onCrop={(id, crop) => patch(id, { crop })}
        onAdd={guided || n === 0 || n >= MAX_SLIDES ? undefined : () => void pick(null, true)}
        onDelete={
          guided
            ? undefined
            : (id) => {
                commit((ss) => ss.filter((s) => s.id !== id));
                setIdx((k) => Math.max(0, Math.min(k, slidesRef.current.length - 1)));
              }
        }
        onBrief={brief ? () => setIntro(true) : undefined}
      >
        {intro && brief ? <BriefPage brief={brief} slides={eds} started={filled > 0} busy={picking} onClose={filled > 0 ? () => setIntro(false) : onClose} onStart={() => (filled > 0 ? setIntro(false) : void pick(slides[0]?.id ?? null))} /> : null}
        <Sheet
          open={sendOpen}
          onClose={() => (sending ? undefined : setSendOpen(false))}
          title={sending ? 'Sending' : 'Send for review'}
          footer={<Button icon="send" label={sending ? (progress && progress.done < progress.total ? `Uploading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Sending') : 'Send'} disabled={sending} onPress={() => void send()} />}
        >
          {post && companyId ? (
            <CaptionCard assignmentId={post.id} companyId={companyId} caption={post.caption} onChange={(v) => setPost((p) => (p ? { ...p, caption: v || null } : p))} editable={!sending} auto hints={captionHints} />
          ) : ensurePost ? (
            <View style={{ height: 96, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={color.grey4} />
            </View>
          ) : null}
        </Sheet>
        {sent ? <SentOverlay /> : null}
      </SlideshowEditor>
    </View>
  );
}

/**
 * The brief on one page: what the post is, the note from the team, and every
 * slide small with its words. Tap a slide to read what photo it wants.
 */
function BriefPage({ brief, slides, started, busy, onClose, onStart }: { brief: Brief; slides: EdSlide[]; started: boolean; busy: boolean; onClose: () => void; onStart: () => void }) {
  const insets = useSafeAreaInsets();
  const { width: W } = useWindowDimensions();
  const [at, setAt] = useState(0);
  const n = slides.length;
  const gap = 8;
  const tw = n ? Math.max(22, Math.min(84, Math.floor((W - 40 - (n - 1) * gap) / n))) : 0;
  const th = Math.round((tw * 16) / 9);
  const hint = slides[at]?.hint;
  const anyHint = slides.some((s) => s.hint);
  const notes = brief.notes.trim();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: editor.black, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={{ height: 52, paddingHorizontal: 6, justifyContent: 'center' }}>
        <Press accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={28} color={editor.white} />
        </Press>
      </View>
      <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 20, gap: 14 }}>
        <Text numberOfLines={3} style={{ fontSize: 28, lineHeight: 33, fontWeight: '800', letterSpacing: -0.4, color: editor.white }}>
          {brief.title}
        </Text>
        {notes ? (
          <Text numberOfLines={n ? 5 : 12} style={{ fontSize: 16, lineHeight: 23, color: editor.w75 }}>
            {notes}
          </Text>
        ) : null}
        {n ? (
          <View style={{ flex: 1, minHeight: 0, justifyContent: 'center', gap: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap }}>
              {slides.map((s, k) => (
                <Press key={s.id} accessibilityRole="button" accessibilityLabel={`Slide ${k + 1}`} accessibilityState={{ selected: k === at }} onPress={() => setAt(k)} style={{ width: tw, height: th, borderRadius: Math.min(10, tw / 4), overflow: 'hidden', opacity: !anyHint || k === at ? 1 : 0.5 }}>
                  <SlideView slide={s} width={tw} height={th} base={300} />
                </Press>
              ))}
            </View>
            {anyHint ? (
              <View style={{ minHeight: 92, alignItems: 'center', gap: 4 }}>
                <Text style={{ fontSize: 13, lineHeight: 17, fontWeight: '700', color: editor.w55 }}>{`Photo ${at + 1} of ${n}`}</Text>
                <Text numberOfLines={3} style={{ textAlign: 'center', fontSize: 17, lineHeight: 24, fontWeight: '600', color: editor.white }}>
                  {hint}
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={{ flex: 1 }} />
        )}
      </View>
      <View style={{ height: 64, paddingHorizontal: 16, justifyContent: 'center' }}>
        <Press accessibilityRole="button" disabled={busy} onPress={onStart} style={{ height: 52, borderRadius: 999, backgroundColor: color.blue, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          {started ? null : <Icon name="add_photo_alternate" size={22} color={editor.white} />}
          <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: editor.white }}>{started ? 'Keep going' : 'Add photos'}</Text>
        </Press>
      </View>
    </View>
  );
}
