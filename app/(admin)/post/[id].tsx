// Single-page post editor. Every field sits on one scroll, filled posts
// open as a read-only summary. Nothing generates on open — AI assist is on
// demand. Screenshots live on brief_segments keyed by talking_point_index.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CameraRollSheet,
  type MediaPick,
} from '../../../components/admin/editor/CameraRollSheet';
import { MediaThumb } from '../../../components/ui/MediaThumb';
import {
  copySegmentMediaToLibrary,
  listMediaLibrary,
  placeLibraryItemOnSegment,
  placeRemoteImageOnSegment,
  uploadSegmentMedia,
  type MediaLibraryItem,
} from '../../../lib/media-library-api';
import { CaptionStep } from '../../../components/admin/editor/CaptionStep';
import { CtaCard } from '../../../components/admin/editor/CtaCard';
import { SubtitlesCard } from '../../../components/admin/editor/SubtitlesCard';
import {
  OverlayEditor,
  type OverlayEditorMode,
  type OverlaySavePatch,
} from '../../../components/admin/editor/OverlayEditor';
import {
  newOverlayBox,
  parseOverlayBoxes,
  serializeOverlayBoxes,
  styleColors,
  type OverlayTextStyle,
} from '../../../lib/overlay-boxes';
import { TextStyleCard } from '../../../components/admin/editor/TextStyleCard';
import {
  TikTokPreview,
  type PreviewClipSpec,
} from '../../../components/admin/editor/TikTokPreview';
import type { ShotPreview } from '../../../components/creator/SegmentOverlayPreview';
import {
  PointsEditor,
  type DragScrollMetrics,
} from '../../../components/admin/editor/PointsEditor';
import { PortSheet, type PortOption } from '../../../components/admin/editor/PortSheet';
import {
  LibraryPickerSheet,
  type LibraryPick,
} from '../../../components/admin/LibraryPickerSheet';
import { SlideStage, type SlideInset } from '../../../components/SlideStage';
import { KindOfPostSheet } from '../../../components/admin/editor/KindOfPostSheet';
import { SearchPhraseCard } from '../../../components/admin/editor/SearchPhraseCard';
import { TitleCard } from '../../../components/admin/editor/TitleCard';
import { ReviseChatSheet } from '../../../components/admin/editor/ReviseChatSheet';
import {
  PostTypeChip,
  PushHeader,
  SectionLabel,
  SkeletonCard,
  SkeletonLine,
} from '../../../components/admin/shared';
import { Button } from '../../../components/ui/Button';
import { PressableScale } from '../../../components/ui/PressableScale';
import { useAuth } from '../../../lib/auth';
import {
  assistDeriveSegments,
  assistRegenerateField,
  markBriefComplete,
  briefRowState,
  clearBrief,
  DEFAULT_SUBTITLES_Y,
  DEFAULT_TEXT_OVERLAY,
  getBrief,
  listBriefSegments,
  listCampaignBriefs,
  listCampaigns,
  listNoniLibrary,
  listPostTypes,
  parseHookOptions,
  parseTalkingPoints,
  parseTextOverlay,
  resolveTextStyle,
  signedScreenshotUrl,
  updateBrief,
  updateBriefSegment,
  deleteBriefSegments,
  type BriefDraft,
  type BriefSegment,
  type CampaignBriefItem,
  type NoniLibraryGroup,
  type PointMedia,
  type PostType,
  type RegenDraftPayload,
  type RegenField,
  type RegenResult,
  type ReviseResult,
  type TalkingPoint,
  type TextOverlay,
} from '../../../lib/briefs-api';
import { copyBriefInto } from '../../../lib/library-api';
import {
  AiWorkingCard,
  SLIDESHOW_FILL_STEPS,
  VIDEO_FILL_STEPS,
} from '../../../components/admin/AiWorkingCard';
import {
  applyPointMedia,
  ensureSlot,
  fillPostSlot,
  saveTypedIdea,
  seedOverlayBoxes,
  suggestPostType,
  type FillSource,
} from '../../../lib/post-fill';
import { supabase } from '../../../lib/supabase';
import { color, radius, radiusAdmin, space, type } from '../../../theme/tokens';
import { dialog } from '../../../components/v2/Dialog';

/** What save must re-derive segments for: points, hook, or type changed. */
function deriveSnapshot(params: {
  hook: string | null;
  points: TalkingPoint[];
  postTypeId: string | null;
}): string {
  return JSON.stringify({
    hook: params.hook,
    points: params.points.map((p) => ({ id: p.id, text: p.text })),
    postTypeId: params.postTypeId,
  });
}

const FILL_STATUS_LABELS = [
  'Writing the script',
  'Placing screenshots from your library',
  'Setting up overlays and subtitles',
  'Almost there',
] as const;

/** Rotates through the fill status lines while a fill runs. */
function useFillStatusLabel(filling: boolean): string | null {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!filling) return;
    const timer = setInterval(
      () => setStep((s) => Math.min(s + 1, FILL_STATUS_LABELS.length - 1)),
      1800,
    );
    return () => {
      clearInterval(timer);
      setStep(0);
    };
  }, [filling]);
  return filling ? FILL_STATUS_LABELS[step] : null;
}

export default function PostEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  /** Completed posts open as one read-only page; Edit flips it to inputs. */
  const [summaryMode, setSummaryMode] = useState<'view' | 'edit' | null>(null);
  /** reviewed_at from the row; null means the post never counted as complete. */
  const [reviewedAt, setReviewedAt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [postNumber, setPostNumber] = useState<number | null>(null);
  const [weekNumber, setWeekNumber] = useState<number | null>(null);
  const [postTypes, setPostTypes] = useState<PostType[]>([]);
  const [hashtagBank, setHashtagBank] = useState<string[]>([]);
  const [segments, setSegments] = useState<BriefSegment[]>([]);
  const [screenshotUrls, setScreenshotUrls] = useState<Record<string, string>>({});
  const [noniLibrary, setNoniLibrary] = useState<NoniLibraryGroup[]>([]);
  const [mediaLibrary, setMediaLibrary] = useState<MediaLibraryItem[]>([]);

  /* Shared library and Company Brain shots load once so the picker opens instantly. */
  useEffect(() => {
    if (!profile?.active_company_id) return;
    void listNoniLibrary(profile.active_company_id)
      .then(setNoniLibrary)
      .catch(() => setNoniLibrary([]));
    void listMediaLibrary(profile.active_company_id)
      .then(setMediaLibrary)
      .catch(() => setMediaLibrary([]));
  }, [profile?.active_company_id]);

  const [title, setTitle] = useState('');
  /** The type on the row or picked here; null on a fresh stamped row. */
  const [pickedTypeId, setPostTypeId] = useState<string | null>(null);
  /** The lane the row was stamped into; the type may still be unchosen. */
  const [briefFormat, setBriefFormat] = useState<'video' | 'photo_carousel'>('video');
  const [hookOptions, setHookOptions] = useState<string[]>([]);
  const [chosenHookIndex, setChosenHookIndex] = useState(0);
  const [useCustomHook, setUseCustomHook] = useState(false);
  const [customHook, setCustomHook] = useState('');
  const [points, setPoints] = useState<TalkingPoint[]>([]);
  const [cta, setCta] = useState('');
  const [subtitles, setSubtitles] = useState(false);
  const [subtitlesY, setSubtitlesY] = useState(DEFAULT_SUBTITLES_Y);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [searchPhrase, setSearchPhrase] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [whyItWorks, setWhyItWorks] = useState('');
  const [script, setScript] = useState<string | null>(null);
  const [targetWords, setTargetWords] = useState(380);
  const [generationId, setGenerationId] = useState<string | null>(null);
  const [exampleUrl, setExampleUrl] = useState<string | null>(null);
  const [killReason, setKillReason] = useState<string | null>(null);
  const [exampleTranscript, setExampleTranscript] = useState<string | null>(null);
  const [reviseOpen, setReviseOpen] = useState(false);

  const [pendingOverlayLabels, setPendingOverlayLabels] = useState<
    (string | null)[] | null
  >(null);
  /** Set by a slideshow "Regenerate all": the next save pushes the fresh
   * slide copy into the segments' text boxes, replacing what was there. */
  const slideRegenPending = useRef(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [baseline, setBaseline] = useState('');

  const [completing, setCompleting] = useState(false);

  const [regenBusy, setRegenBusy] = useState<RegenField | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  /** True while a talking point card drags, so the page scroll pauses. */
  const [pointsDragging, setPointsDragging] = useState(false);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const scrollMetrics = useRef<DragScrollMetrics>({ y: 0, viewportHeight: 0, contentHeight: 0 });
  const [shotBusyIndex, setShotBusyIndex] = useState<number | null>(null);
  /** Which point the camera roll sheet is picking for; null means closed. */
  const [shotPickerIndex, setShotPickerIndex] = useState<number | null>(null);
  const [overlayIndex, setOverlayIndex] = useState<number | null>(null);
  const [overlayMode, setOverlayMode] = useState<OverlayEditorMode>('text');
  const [overlaySaving, setOverlaySaving] = useState(false);
  /** The brand account shown on the merged caption preview. */
  const [accountName, setAccountName] = useState('');
  /** A company has no text color of its own: Theme is the stock bubble. */
  const themeColor: string | null = null;
  const [textOverlay, setTextOverlay] = useState<TextOverlay>(DEFAULT_TEXT_OVERLAY);
  const [textStyle, setTextStyle] = useState<OverlayTextStyle>('classic');
  const [textStyleBusy, setTextStyleBusy] = useState(false);

  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [weekPosts, setWeekPosts] = useState<CampaignBriefItem[]>([]);
  /** target: pick the format to port this post into. source: pick the post
   * this empty slot is built from. */
  const [portSheet, setPortSheet] = useState<'target' | 'source' | null>(null);
  const [portBusyId, setPortBusyId] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [filling, setFilling] = useState(false);
  const fillStatusLabel = useFillStatusLabel(filling);
  /** Bumped after a fill so the screen re-reads the row it just wrote. */
  const [reloadNonce, setReloadNonce] = useState(0);
  /** The manager chose to skip AI on this empty post; the form shows instead. */
  const [kindSheetOpen, setKindSheetOpen] = useState(false);
  const [placedNote, setPlacedNote] = useState<string | null>(null);
  /** Screenshots a regenerate picked from the feature library; the next save places them. */
  const pendingPointMedia = useRef<(PointMedia | null)[]>([]);
  /** Segments whose talking_point_index moved locally and still need writing. */
  const segmentIndexDirty = useRef(false);
  /** Segments of removed points, deleted on the next save before deriving. */
  const droppedSegmentIds = useRef<string[]>([]);
  const latestPoints = useRef<TalkingPoint[]>([]);
  useEffect(() => {
    latestPoints.current = points;
  }, [points]);

  const postTypeId = pickedTypeId;
  const currentType = useMemo(
    () => postTypes.find((t) => t.id === postTypeId) ?? null,
    [postTypes, postTypeId],
  );
  const family: 'video' | 'photo_carousel' =
    currentType === null
      ? briefFormat
      : currentType.family === 'photo_carousel'
        ? 'photo_carousel'
        : 'video';
  /** Types of every other post already in this week, this post excluded. */
  const weekTypeIds = useMemo(
    () => weekPosts.filter((w) => w.brief_id !== id).map((w) => w.briefs.post_type_id),
    [weekPosts, id],
  );
  const suggestedType = useMemo(
    () => suggestPostType(postTypes, family, weekTypeIds),
    [postTypes, family, weekTypeIds],
  );
  const refreshScreenshotUrls = useCallback((rows: BriefSegment[]) => {
    for (const row of rows) {
      if (!row.screenshot_url) continue;
      void signedScreenshotUrl(row.screenshot_url)
        .then((url) =>
          setScreenshotUrls((prev) => ({ ...prev, [row.id]: url })),
        )
        .catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      try {
        const [
          brief,
          types,
          segs,
          { data: brand },
          { data: link },
          { data: company },
        ] = await Promise.all([
          getBrief(id),
          listPostTypes(),
          listBriefSegments(id),
          supabase.from('brand_profiles').select('hashtag_bank').eq('company_id', profile?.active_company_id ?? '').maybeSingle(),
          supabase
            .from('campaign_briefs')
            .select('position, campaign_id')
            .eq('brief_id', id)
            .maybeSingle(),
          supabase.from('companies').select('slug, name, settings').eq('id', profile?.active_company_id ?? '').maybeSingle(),
        ]);
        if (!brief) {
          setMissing(true);
          return;
        }
        setPostTypes(types);
        setSegments(segs);
        refreshScreenshotUrls(segs);
        setHashtagBank(brand?.hashtag_bank ?? []);
        // No posting-account handle lives in the data; the slug is the
        // closest stable stand-in for the merged preview.
        setAccountName(company?.slug ?? company?.name ?? '');
        const overlay = parseTextOverlay(brief.text_overlay);
        setTextOverlay(overlay);
        setTextStyle(resolveTextStyle(overlay, null));

        const options = parseHookOptions(brief.hook_options);
        const chosen = brief.hook ? options.indexOf(brief.hook) : 0;
        const briefPoints = parseTalkingPoints(brief.talking_points);
        setTitle(brief.title);
        setPostTypeId(brief.post_type_id);
        setBriefFormat(brief.format === 'photo_carousel' ? 'photo_carousel' : 'video');
        setHookOptions(options);
        if (brief.hook && chosen < 0) {
          setUseCustomHook(true);
          setCustomHook(brief.hook);
          setChosenHookIndex(0);
        } else {
          setUseCustomHook(false);
          setCustomHook('');
          setChosenHookIndex(chosen >= 0 ? chosen : 0);
        }
        setPoints(briefPoints);
        setCta(brief.cta ?? '');
        setSubtitles(
          brief.format !== 'photo_carousel' && brief.reviewed_at === null
            ? true
            : brief.subtitles,
        );
        setSubtitlesY(brief.subtitles_y ?? DEFAULT_SUBTITLES_Y);
        setKindSheetOpen(brief.post_type_id === null);
        setSearchPhrase(brief.search_phrase ?? '');
        setCaption(brief.caption ?? '');
        setHashtags(brief.hashtags);
        setWhyItWorks(brief.why_it_works ?? '');
        setScript(brief.script);
        setTargetWords(brief.target_words);
        setExampleTranscript(brief.example_transcript);
        setGenerationId(brief.generation_id);
        setExampleUrl(brief.example_url);
        setKillReason(brief.kill_reason);
        setReviewedAt(brief.reviewed_at);
        setBaseline(
          deriveSnapshot({
            hook: brief.hook,
            points: briefPoints,
            postTypeId: brief.post_type_id,
          }),
        );

        // Header meta: "Post 04" from the row's position in the week,
        // "Week 14" from the campaign's chronological number.
        if (link) {
          if (typeof link.position === 'number') setPostNumber(link.position + 1);
          setCampaignId(link.campaign_id);
          void listCampaignBriefs(link.campaign_id)
            .then(setWeekPosts)
            .catch(() => undefined);
          void listCampaigns()
            .then((all) => {
              const idx = all.findIndex((c) => c.id === link.campaign_id);
              if (idx >= 0) setWeekNumber(all.length - idx);
            })
            .catch(() => undefined);
        }

        // A finished post opens as one read-only page instead of the form.
        // Slideshows never require a hook or CTA.
        const rowType = types.find((t) => t.id === brief.post_type_id) ?? null;
        const isSlideshow = rowType?.family === 'photo_carousel';
        const complete =
          (isSlideshow || Boolean(brief.hook?.trim())) &&
          briefPoints.length >= (rowType?.min_points ?? 1) &&
          Boolean(brief.caption?.trim());
        if (complete) setSummaryMode('view');

      } catch (e) {
        dialog.alert(
          'Could not load',
          e instanceof Error ? e.message : 'Try again',
        );
      } finally {
        setLoaded(true);
      }
    })();
  }, [id, refreshScreenshotUrls, reloadNonce]);

  function chooseType(next: PostType) {
    setKindSheetOpen(false);
    if (next.id === pickedTypeId) return;
    setPostTypeId(next.id);
    if (id) {
      void updateBrief(id, { post_type_id: next.id }).catch(() => undefined);
    }
  }

  // Auto-draft the caption once the script reaches the type's minimum
  // length and nothing is written yet, once per open.
  const autoCaptionRan = useRef(false);
  useEffect(() => {
    if (summaryMode !== null || !loaded) return;
    if (autoCaptionRan.current || caption.trim() || regenBusy !== null) return;
    if (points.length < (currentType?.min_points ?? 1)) return;
    autoCaptionRan.current = true;
    void regenerate('caption');
    // Fires when the script fills in; regenerate reads the draft fields fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points.length, caption, regenBusy, summaryMode, loaded]);

  function buildRegenPayload(): RegenDraftPayload {
    return {
      title,
      search_phrase: searchPhrase.trim() || null,
      format: currentType?.family === 'photo_carousel' ? 'photo_carousel' : 'video',
      point_count: points.length,
      target_words: targetWords,
      hook: resolvedHook(),
      hook_options: hookOptions,
      talking_points: points,
      cta: cta.trim() || null,
      caption,
      hashtags,
      why_it_works: whyItWorks,
      script,
    };
  }

  /** Mirrors the talking_points regen path: labels and media land on Save. */
  function applyRevisedDraft(draft: BriefDraft, hook: string | null) {
    setTitle(draft.title);
    setSearchPhrase(draft.search_phrase ?? '');
    setHookOptions(draft.hook_options);
    // A locked hook comes back at the front; a typed hook the server did
    // not fold into the options is kept as the custom hook.
    const hookIndex = hook ? draft.hook_options.indexOf(hook) : 0;
    if (hook && hookIndex < 0) {
      setCustomHook(hook);
      setUseCustomHook(true);
    } else {
      setChosenHookIndex(Math.max(0, hookIndex));
      setUseCustomHook(false);
    }
    setPoints(draft.talking_points);
    setCta(draft.cta ?? '');
    setCaption(draft.caption);
    setHashtags(draft.hashtags);
    setWhyItWorks(draft.why_it_works);
    setScript(draft.script);
    setTargetWords(draft.target_words);
    setGenerationId(draft.generation_id);
    setWarnings(draft.warnings);
    setPendingOverlayLabels(draft.overlay_labels);
    pendingPointMedia.current = draft.point_media;
    if (family === 'photo_carousel') slideRegenPending.current = true;
  }

  /** Applies one regenerated part; shared by the Regenerate buttons and chat revise. */
  function applyRegenResult(result: Exclude<RegenResult, { kind: 'kill' }>) {
    setWarnings(result.warnings);
    switch (result.kind) {
      case 'search_phrase':
        if (result.search_phrase) setSearchPhrase(result.search_phrase);
        break;
      case 'title':
        if (result.title) setTitle(result.title);
        break;
      case 'talking_points':
        setPoints(result.talking_points);
        setCta(result.cta ?? '');
        if (result.script !== null) setScript(result.script);
        if (result.target_words !== null) setTargetWords(result.target_words);
        setPendingOverlayLabels(result.overlay_labels);
        pendingPointMedia.current = result.point_media;
        if (family === 'photo_carousel') slideRegenPending.current = true;
        break;
      case 'talking_point': {
        setPoints((prev) =>
          prev.map((p, i) => (i === result.index ? result.talking_point : p)),
        );
        if (result.talking_point.is_product && result.cta) setCta(result.cta);
        if (result.point_media) {
          const sparse: (PointMedia | null)[] = [...pendingPointMedia.current];
          sparse[result.index] = result.point_media;
          pendingPointMedia.current = sparse;
        }
        setPendingOverlayLabels((prev) => {
          const next = prev ? [...prev] : points.map(() => null);
          next[result.index] = result.overlay_label;
          return next;
        });
        break;
      }
      case 'hook':
        setHookOptions(result.hook_options);
        setChosenHookIndex(0);
        setUseCustomHook(false);
        break;
      case 'caption':
        setCaption(result.caption);
        setHashtags(result.hashtags);
        break;
    }
  }

  function applyRevise(result: Extract<ReviseResult, { kind: 'draft' | 'field' }>) {
    if (result.kind === 'field') {
      if (result.result.kind !== 'kill') applyRegenResult(result.result);
      return;
    }
    applyRevisedDraft(result.draft, result.hook);
  }

  /** Undo: the editor goes back to exactly what it held before an AI change. */
  function restoreDraft(snapshot: RegenDraftPayload) {
    setTitle(snapshot.title);
    setSearchPhrase(snapshot.search_phrase ?? '');
    setHookOptions(snapshot.hook_options);
    const hookIndex = snapshot.hook ? snapshot.hook_options.indexOf(snapshot.hook) : 0;
    if (snapshot.hook && hookIndex < 0) {
      setCustomHook(snapshot.hook);
      setUseCustomHook(true);
    } else {
      setChosenHookIndex(Math.max(0, hookIndex));
      setUseCustomHook(false);
    }
    setPoints(snapshot.talking_points);
    setCta(snapshot.cta ?? '');
    setCaption(snapshot.caption);
    setHashtags(snapshot.hashtags);
    setWhyItWorks(snapshot.why_it_works);
    setScript(snapshot.script);
    setTargetWords(snapshot.target_words);
    setWarnings([]);
    setPendingOverlayLabels(null);
    pendingPointMedia.current = [];
    if (family === 'photo_carousel') slideRegenPending.current = true;
  }

  async function regenerate(field: RegenField, index?: number) {
    setRegenBusy(field);
    try {
      const result = await assistRegenerateField({
        field,
        draft: buildRegenPayload(),
        postTypeKey: currentType?.key,
        index,
      });
      if (result.kind === 'kill') {
        dialog.alert('Generation refused', result.kill_reason);
        return;
      }
      applyRegenResult(result);
    } catch (e) {
      dialog.alert(
        'Could not regenerate',
        e instanceof Error ? e.message : 'Try again',
      );
    } finally {
      setRegenBusy(null);
    }
  }


  function resolvedHook(): string | null {
    if (useCustomHook) return customHook.trim() || null;
    return hookOptions[chosenHookIndex]?.trim() || null;
  }

  function mergedCaption(): string {
    const body = caption.replace(/#\w+/g, ' ').replace(/\s+/g, ' ').trim();
    const tags = hashtags
      .map((t) => (t.startsWith('#') ? t : `#${t}`))
      .join(' ');
    return [body, tags].filter(Boolean).join('\n\n');
  }

  /**
   * Points editor edits. Segments hang off a point's index, so a reorder or
   * a delete moves each slide's segment (its text boxes and picture) along
   * with its point instead of leaving them at the old slot.
   */
  function changePoints(next: TalkingPoint[]) {
    const prev = latestPoints.current;
    latestPoints.current = next;
    const newIndexByOld = new Map<number, number>();
    prev.forEach((p, oldIndex) => {
      const newIndex = next.findIndex((n) => n.id === p.id);
      if (newIndex !== oldIndex) newIndexByOld.set(oldIndex, newIndex);
    });
    if (newIndexByOld.size > 0) {
      segmentIndexDirty.current = true;
      setSegments((rows) =>
        rows.flatMap((s) => {
          if ((s.kind !== 'point' && s.kind !== 'slide') || s.talking_point_index === null) {
            return [s];
          }
          const moved = newIndexByOld.get(s.talking_point_index);
          if (moved === undefined) return [s];
          if (moved < 0) {
            droppedSegmentIds.current.push(s.id);
            return [];
          }
          return [{ ...s, talking_point_index: moved }];
        }),
      );
    }
    setPoints(next);
  }

  function segmentForPointIndex(index: number): BriefSegment | undefined {
    return segments.find(
      (s) =>
        (s.kind === 'point' || s.kind === 'slide') &&
        s.talking_point_index === index,
    );
  }

  /** Overlay slots: -1 is the hook clip, 0+ are talking points. */
  function segmentForOverlayIndex(index: number): BriefSegment | undefined {
    if (index === -1) return segments.find((s) => s.kind === 'hook');
    return segmentForPointIndex(index);
  }

  /** The admin's inset picture on a slide, for slide previews. */
  function insetForPointIndex(index: number): SlideInset | undefined {
    const seg = segmentForPointIndex(index);
    if (!seg?.screenshot_url) return undefined;
    const uri = screenshotUrls[seg.id];
    if (uri === undefined) return undefined;
    return {
      uri,
      x: seg.screenshot_x,
      y: seg.screenshot_y,
      width: seg.screenshot_width,
    };
  }

  /** Boxes on a slide's segment, for slide previews. */
  function boxesForPointIndex(index: number) {
    const seg = segmentForPointIndex(index);
    return parseOverlayBoxes(seg?.overlay_style, {
      text: seg?.overlay_text,
      textY: seg?.text_y,
    });
  }

  async function save(): Promise<boolean> {
    if (!id) return false;
    setSaving(true);
    try {
      const chosenHook = resolvedHook();
      const optionsToStore = useCustomHook
        ? [...hookOptions.filter((h) => h.trim()), customHook.trim()].filter(
            Boolean,
          )
        : hookOptions;
      await updateBrief(id, {
        title: title.trim() || searchPhrase.trim() || chosenHook?.trim() || 'Untitled post',
        format:
          currentType?.family === 'photo_carousel' ? 'photo_carousel' : 'video',
        hook: chosenHook,
        hook_options: optionsToStore,
        talking_points: points,
        hashtags,
        search_phrase: searchPhrase.trim() || null,
        point_count: points.length,
        target_words: targetWords,
        script,
        caption: mergedCaption() || null,
        why_it_works: whyItWorks || null,
        cta: cta.trim() || null,
        subtitles: family === 'video' && subtitles,
        post_type_id: postTypeId,
        kill_reason: killReason,
        generation_id: generationId,
        example_url: exampleUrl,
      });
      const snapshot = deriveSnapshot({ hook: chosenHook, points, postTypeId });
      const deriveNeeded =
        postTypeId !== null &&
        (points.length > 0 || chosenHook !== null) &&
        (snapshot !== baseline || segments.length === 0);
      if (deriveNeeded) {
        if (segmentIndexDirty.current) {
          await deleteBriefSegments(droppedSegmentIds.current);
          await Promise.all(
            segments
              .filter(
                (s) =>
                  (s.kind === 'point' || s.kind === 'slide') &&
                  s.talking_point_index !== null,
              )
              .map((s) =>
                updateBriefSegment(s.id, { talking_point_index: s.talking_point_index }),
              ),
          );
          droppedSegmentIds.current = [];
          segmentIndexDirty.current = false;
        }
        let rows = await seedOverlayBoxes(
          await assistDeriveSegments(id, pendingOverlayLabels ?? undefined),
          themeColor,
          textStyle,
        );
        // Regenerated slide copy replaces each surviving slide's text boxes;
        // derivation alone only seeds brand-new segments. The title slide
        // follows the hook whenever the hook changed.
        if (currentType?.family === 'photo_carousel') {
          const regenAll = slideRegenPending.current;
          slideRegenPending.current = false;
          const coverText = resolvedHook() ?? '';
          rows = await Promise.all(
            rows.map(async (row) => {
              if (row.kind !== 'slide') return row;
              const isCover = row.talking_point_index === null;
              if (isCover && !regenAll && (row.overlay_text ?? '') === coverText) return row;
              if (!isCover && !regenAll) return row;
              const text = isCover
                ? coverText
                : points[row.talking_point_index ?? -1]?.text?.trim() ?? '';
              const patch = serializeOverlayBoxes(
                text
                  ? [
                      newOverlayBox({
                        id: `slide-${isCover ? 'cover' : row.talking_point_index}-box-0`,
                        text,
                        style: textStyle,
                        themeColor,
                      }),
                    ]
                  : [],
              );
              await updateBriefSegment(row.id, patch);
              return { ...row, ...patch } as BriefSegment;
            }),
          );
        }
        rows = await placePendingPointMedia(rows);
        setSegments(rows);
        refreshScreenshotUrls(rows);
        setPendingOverlayLabels(null);
      } else if (pendingPointMedia.current.some(Boolean)) {
        const rows = await placePendingPointMedia(segments);
        setSegments(rows);
        refreshScreenshotUrls(rows);
      }
      setBaseline(snapshot);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1600);
      return true;
    } catch (e) {
      dialog.alert('Save failed', e instanceof Error ? e.message : 'Try again');
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Writes regenerate-picked feature screenshots onto the rows, then re-reads them. */
  async function placePendingPointMedia(rows: BriefSegment[]): Promise<BriefSegment[]> {
    const pointMedia = pendingPointMedia.current;
    if (!profile || !id || !pointMedia.some(Boolean)) return rows;
    pendingPointMedia.current = [];
    const placed = await applyPointMedia({
      companyId: profile.active_company_id,
      briefId: id,
      rows,
      pointMedia,
      family,
      plugPointIndex: points.findIndex((p) => p.is_product),
    });
    if (placed === 0) return rows;
    return listBriefSegments(id);
  }

  function flashPlacedNote(count: number) {
    if (count === 0) return;
    setPlacedNote(
      `Placed ${count} ${count === 1 ? 'screenshot' : 'screenshots'} from your feature library`,
    );
    setTimeout(() => setPlacedNote(null), 3000);
  }

  // --- Format port and library fills. A port always writes a different,
  // empty slot: the post you are looking at is never overwritten. ----------

  const otherFamily: 'video' | 'photo_carousel' =
    family === 'photo_carousel' ? 'video' : 'photo_carousel';

  /** Ports this finished post into the other format as a new post. */
  async function portToFormat(targetTypeId: string) {
    const target = postTypes.find((t) => t.id === targetTypeId);
    if (!profile || !id || !target) return;
    const targetFamily =
      target.family === 'photo_carousel' ? 'photo_carousel' : 'video';
    setPortBusyId(targetTypeId);
    try {
      const slotId = await ensureSlot({
        companyId: profile.active_company_id,
        createdBy: profile.id,
        campaignId,
        family: targetFamily,
        postTypeId: target.id,
      });
      const result = await fillPostSlot({
        briefId: slotId,
        postTypeId: target.id,
        postTypeKey: target.key,
        family: targetFamily,
        source: { kind: 'port', sourceBriefId: id },
        companyId: profile.active_company_id,
      });
      if (result.kind === 'kill') {
        dialog.alert('Generation refused', result.kill_reason);
        return;
      }
      setPortSheet(null);
      router.push(`/(admin)/post/${slotId}`);
    } catch (e) {
      dialog.alert(
        'Could not make that version',
        e instanceof Error ? e.message : 'Try again',
      );
    } finally {
      setPortBusyId(null);
    }
  }

  /** Fills this empty slot: from a finished post, a reference, or an idea. */
  async function fillThisSlot(source: FillSource, busyKey: string) {
    if (!id || !currentType || !profile) return;
    setPortBusyId(busyKey);
    setFilling(true);
    try {
      const result = await fillPostSlot({
        briefId: id,
        postTypeId: currentType.id,
        postTypeKey: currentType.key,
        family,
        source,
        companyId: profile.active_company_id,
        keep: {
          title,
          searchPhrase,
          hook: resolvedHook() ?? '',
          caption,
          points,
        },
      });
      if (result.kind === 'kill') {
        dialog.alert('Generation refused', result.kill_reason);
        return;
      }
      if (source.kind === 'idea') {
        void saveTypedIdea({
          companyId: profile.active_company_id,
          userId: profile.id,
          text: source.text,
          briefId: id,
        }).catch(() => undefined);
      }
      setPortSheet(null);
      setLibraryOpen(false);
      flashPlacedNote(result.placedScreenshots);
      setReloadNonce((n) => n + 1);
    } catch (e) {
      dialog.alert(
        'Could not fill this post',
        e instanceof Error ? e.message : 'Try again',
      );
    } finally {
      setPortBusyId(null);
      setFilling(false);
    }
  }

  /** A ready library post clones in whole. No AI, so it lands at once. */
  async function copyReadyPost(sourceBriefId: string, sourceKind: 'idea' | 'example') {
    if (!id) return;
    setPortBusyId(sourceBriefId);
    try {
      await copyBriefInto({ sourceBriefId, targetBriefId: id, sourceKind });
      setLibraryOpen(false);
      setReloadNonce((n) => n + 1);
    } catch (e) {
      dialog.alert('Could not fill this post', e instanceof Error ? e.message : 'Try again');
    } finally {
      setPortBusyId(null);
    }
  }

  function onLibraryPick(pick: LibraryPick) {
    if (pick.kind === 'copy') {
      void copyReadyPost(pick.briefId, pick.sourceKind);
      return;
    }
    // The sheet steps aside so the writing card is what you watch.
    setLibraryOpen(false);
    if (pick.kind === 'port') {
      void fillThisSlot({ kind: 'port', sourceBriefId: pick.briefId }, pick.briefId);
      return;
    }
    if (pick.kind === 'example') {
      void fillThisSlot({ kind: 'example', url: pick.url, notes: pick.notes }, pick.url);
      return;
    }
    if (pick.kind === 'media') {
      void fillThisSlot({ kind: 'media', mediaId: pick.mediaId }, pick.mediaId);
      return;
    }
    void fillThisSlot({ kind: 'idea', text: pick.text }, pick.text);
  }

  const hasTyped =
    Boolean(title.trim()) ||
    Boolean(searchPhrase.trim()) ||
    Boolean(resolvedHook()) ||
    Boolean(caption.trim()) ||
    points.some((p) => p.text?.trim());

  /** Finished posts in this week on the other side, as port sources. */
  const portSourceOptions: PortOption[] = weekPosts
    .filter((item) => {
      const type = item.briefs.post_types;
      const itemFamily = type?.family ?? item.briefs.format;
      const state = briefRowState(item.briefs, type);
      return (
        item.brief_id !== id &&
        itemFamily === otherFamily &&
        (state === 'filled' || state === 'complete')
      );
    })
    .map((item) => ({
      id: item.brief_id,
      label: item.briefs.title || 'Untitled post',
      sub: item.briefs.post_types?.label ?? undefined,
    }));

  const portTargetOptions: PortOption[] = postTypes
    .filter((t) => t.family === otherFamily)
    .map((t) => ({
      id: t.id,
      label: t.label,
      sub: `${t.min_points} to ${t.max_points} ${otherFamily === 'photo_carousel' ? 'slides' : 'points'}`,
    }));

  async function ensureSegmentsDerived(): Promise<BriefSegment[]> {
    const ok = await save();
    if (!ok || !id) return [];
    if (segments.length > 0) return segments;
    if (!postTypeId) return [];
    try {
      const rows = await assistDeriveSegments(id);
      setSegments(rows);
      refreshScreenshotUrls(rows);
      return rows;
    } catch {
      return [];
    }
  }

  async function attachScreenshotToPoint(pointIndex: number) {
    if (!profile || !id) return;
    const rows = await ensureSegmentsDerived();
    if (rows.length === 0) {
      dialog.alert('Save first', 'Could not prepare clips for screenshots.');
      return;
    }
    setShotPickerIndex(pointIndex);
  }

  /** One style for the whole post: saves it and recolors every clip's boxes. */
  async function changeTextStyle(next: OverlayTextStyle) {
    if (!id || next === textStyle || textStyleBusy) return;
    const previous = textStyle;
    setTextStyle(next);
    setTextStyleBusy(true);
    try {
      const overlay = { ...textOverlay, text_style: next };
      await updateBrief(id, { text_overlay: overlay });
      setTextOverlay(overlay);
      const restyled = await Promise.all(
        segments.map(async (seg) => {
          const boxes = parseOverlayBoxes(seg.overlay_style, {
            text: seg.overlay_text,
            textY: seg.text_y,
          });
          if (boxes.length === 0) return seg;
          const patch = serializeOverlayBoxes(
            boxes.map((b) => ({ ...b, ...styleColors(next, themeColor) })),
          );
          await updateBriefSegment(seg.id, patch);
          return { ...seg, ...patch } as BriefSegment;
        }),
      );
      setSegments(restyled);
    } catch (e) {
      setTextStyle(previous);
      dialog.alert('Could not change text style', e instanceof Error ? e.message : 'Try again');
    } finally {
      setTextStyleBusy(false);
    }
  }

  /** The segment for a point, deriving clips first when the point has none yet. */
  async function resolveSegmentForPoint(
    pointIndex: number,
  ): Promise<BriefSegment | undefined> {
    const existing = segmentForPointIndex(pointIndex);
    if (existing || !id) return existing;
    const saved = await save();
    if (!saved) return undefined;
    const rows = await seedOverlayBoxes(
      await assistDeriveSegments(id, pendingOverlayLabels ?? undefined),
      themeColor,
      textStyle,
    );
    setSegments(rows);
    refreshScreenshotUrls(rows);
    setPendingOverlayLabels(null);
    return rows.find(
      (s) =>
        (s.kind === 'point' || s.kind === 'slide') &&
        s.talking_point_index === pointIndex,
    );
  }

  async function uploadShotForPoint(pointIndex: number, pick: MediaPick) {
    if (!profile || !id) return;
    const segment = await resolveSegmentForPoint(pointIndex);
    if (!segment) {
      dialog.alert('Save the post first', 'This talking point has no clip yet.');
      return;
    }
    setShotBusyIndex(pointIndex);
    try {
      const target = { companyId: profile.active_company_id, briefId: id, segmentId: segment.id };
      let path: string;
      if (pick.source === 'library') {
        path = await placeLibraryItemOnSegment({ ...target, item: pick.item });
      } else if (pick.source === 'noni') {
        path = await placeRemoteImageOnSegment({ ...target, url: pick.url });
      } else {
        path = await uploadSegmentMedia({ ...target, media: pick.media });
        if (pick.saveToLibrary) {
          void copySegmentMediaToLibrary({
            companyId: profile.active_company_id,
            createdBy: profile.id,
            segmentPath: path,
            media: pick.media,
            title: pick.library.title,
            description: pick.library.description,
          })
            .then((item) => setMediaLibrary((prev) => [item, ...prev]))
            .catch(() => undefined);
        }
      }
      await updateBriefSegment(segment.id, { screenshot_url: path });
      setSegments((prev) =>
        prev.map((s) => (s.id === segment.id ? { ...s, screenshot_url: path } : s)),
      );
      const url = await signedScreenshotUrl(path);
      setScreenshotUrls((prev) => ({ ...prev, [segment.id]: url }));
      // Straight into placement: the composer opens on the fresh screenshot.
      setOverlayMode('media');
      setOverlayIndex(pointIndex);
    } catch (e) {
      dialog.alert(
        'Could not attach',
        e instanceof Error ? e.message : 'Try again',
      );
    } finally {
      setShotBusyIndex(null);
    }
  }

  async function removeScreenshotFromPoint(pointIndex: number) {
    const segment = segmentForPointIndex(pointIndex);
    if (!segment?.screenshot_url) return;
    setShotBusyIndex(pointIndex);
    try {
      await updateBriefSegment(segment.id, { screenshot_url: null });
      setSegments((prev) =>
        prev.map((s) =>
          s.id === segment.id ? { ...s, screenshot_url: null } : s,
        ),
      );
    } catch (e) {
      dialog.alert(
        'Could not remove',
        e instanceof Error ? e.message : 'Try again',
      );
    } finally {
      setShotBusyIndex(null);
    }
  }

  async function openOverlay(pointIndex: number, mode: OverlayEditorMode) {
    const rows = await ensureSegmentsDerived();
    if (rows.length === 0) {
      dialog.alert('Save first', 'Could not prepare this point.');
      return;
    }
    setOverlayMode(mode);
    setOverlayIndex(pointIndex);
  }

  async function saveOverlay(patch: OverlaySavePatch) {
    const pointIndex = overlayIndex;
    if (pointIndex === null) return;
    const segment = segmentForOverlayIndex(pointIndex);
    if (!segment) {
      dialog.alert('No clip yet', 'Save the post so clips exist, then add text.');
      throw new Error('No clip yet');
    }
    setOverlaySaving(true);
    try {
      await updateBriefSegment(segment.id, patch);
      setSegments((prev) =>
        prev.map((s) => (s.id === segment.id ? { ...s, ...patch } : s)),
      );
      // A slide's text lives in its boxes; mirror it into the carrier point
      // so row states, creator screens and search keep reading real copy.
      if (
        family === 'photo_carousel' &&
        segment.talking_point_index !== null &&
        patch.overlay_style !== undefined
      ) {
        const slideIndex = segment.talking_point_index;
        const joined = parseOverlayBoxes(patch.overlay_style, {
          text: patch.overlay_text,
          textY: patch.text_y,
        })
          .map((b) => b.text.trim())
          .filter(Boolean)
          .join('\n');
        setPoints((prev) =>
          prev.map((p, i) =>
            i === slideIndex
              ? { ...p, text: joined || null, edited_by_admin: true }
              : p,
          ),
        );
      }
    } catch (e) {
      dialog.alert(
        'Could not save overlay',
        e instanceof Error ? e.message : 'Try again',
      );
      throw e;
    } finally {
      setOverlaySaving(false);
    }
  }

  function toggleHashtag(tag: string) {
    setHashtags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= 5) return prev;
      return [...prev, tag];
    });
  }

  function addHashtag(tag: string) {
    setHashtags((prev) => {
      if (prev.includes(tag) || prev.length >= 5) return prev;
      return [...prev, tag];
    });
  }

  /** Footer action: save, derive segments, then mark the post complete. */
  async function finishPost() {
    if (cta.trim() && points.length > 0 && !points.some((p) => p.is_product)) {
      setPoints((prev) =>
        prev.map((p, i) => ({ ...p, is_product: i === 0 })),
      );
    }
    await ensureSegmentsDerived();
    await markComplete();
  }

  function goBack() {
    if (summaryMode === 'edit') {
      setSummaryMode('view');
      return;
    }
    router.back();
  }

  /** The admin approved the post; reviewed_at flips the row to complete. */
  async function markComplete() {
    if (!id) return;
    setCompleting(true);
    try {
      const ok = await save();
      if (!ok) return;
      await markBriefComplete(id);
      router.back();
    } catch (e) {
      dialog.alert(
        'Could not save',
        e instanceof Error ? e.message : 'Try again',
      );
    } finally {
      setCompleting(false);
    }
  }

  /** Summary Edit → Save: persist and drop back to the read-only page. */
  async function saveSummaryEdits() {
    const ok = await save();
    if (ok) setSummaryMode('view');
  }

  /** Header action: save through the normal path and exit, row stays partial. */
  async function saveProgress() {
    const ok = await save();
    if (ok) router.back();
  }

  /** Wipe this post back to an empty slot in its week, then leave. */
  function confirmDeletePost() {
    dialog.alert(
      'Delete this post?',
      'The slot stays in the week but everything in it is cleared. Clips and slides go too.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void deletePost(),
        },
      ],
    );
  }

  async function deletePost() {
    if (!id) return;
    setSaving(true);
    try {
      await clearBrief(id);
      router.back();
    } catch (e) {
      dialog.alert('Delete failed', e instanceof Error ? e.message : 'Try again');
      setSaving(false);
    }
  }

  const previewClips = useMemo<PreviewClipSpec[]>(() => {
    // Unsaved regenerated copy previews on the saved box geometry.
    function withPreviewText(segment: BriefSegment, text: string | null): BriefSegment {
      if (!text?.trim()) return segment;
      const style = segment.overlay_style;
      if (style && typeof style === 'object' && !Array.isArray(style)) {
        const boxes = style.boxes;
        if (Array.isArray(boxes) && boxes.length > 0) {
          const first = boxes[0];
          if (first && typeof first === 'object' && !Array.isArray(first)) {
            return {
              ...segment,
              overlay_style: { ...style, boxes: [{ ...first, text }, ...boxes.slice(1)] },
            };
          }
        }
      }
      return { ...segment, overlay_text: text, overlay_style: {} };
    }
    const unsavedCopy = pendingOverlayLabels !== null;
    function shotFor(segment: BriefSegment): ShotPreview | null {
      const url = screenshotUrls[segment.id];
      if (!url || !segment.screenshot_url) return null;
      const isVideo = /\.(mp4|mov)(\?|$)/i.test(segment.screenshot_url);
      return isVideo
        ? { url, aspect: 9 / 19.5, videoUrl: url }
        : { url, aspect: 9 / 19.5 };
    }
    const clips: PreviewClipSpec[] = [];
    if (family === 'video') {
      const hook = segments.find((s) => s.kind === 'hook');
      if (hook) {
        const hookText = useCustomHook ? customHook : hookOptions[chosenHookIndex] ?? null;
        clips.push({
          key: hook.id,
          label: 'Hook',
          segment: unsavedCopy ? withPreviewText(hook, hookText) : hook,
          shot: shotFor(hook),
          spokenText: hookText,
        });
      }
    } else {
      const cover = segments.find((s) => s.kind === 'slide' && s.talking_point_index === null);
      if (cover) {
        const hookText = useCustomHook ? customHook : hookOptions[chosenHookIndex] ?? null;
        clips.push({
          key: cover.id,
          label: 'Title',
          segment: unsavedCopy ? withPreviewText(cover, hookText) : cover,
          shot: shotFor(cover),
          spokenText: null,
        });
      }
    }
    points.forEach((point, i) => {
      const segment = segments.find(
        (s) =>
          (s.kind === 'point' || s.kind === 'slide') && s.talking_point_index === i,
      );
      if (!segment) return;
      const pendingText =
        segment.kind === 'slide' ? point.text : pendingOverlayLabels?.[i] ?? null;
      clips.push({
        key: segment.id,
        label: `${i + 1}`,
        segment: unsavedCopy ? withPreviewText(segment, pendingText) : segment,
        shot: shotFor(segment),
        spokenText: point.text,
      });
    });
    return clips;
  }, [
    family,
    pendingOverlayLabels,
    segments,
    screenshotUrls,
    points,
    useCustomHook,
    customHook,
    hookOptions,
    chosenHookIndex,
  ]);

  if (!loaded) {
    return (
      <View style={styles.loadingShell}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.loadingHeader}>
          <SkeletonLine height={36} width={36} radius={18} />
          <SkeletonLine height={16} width={150} />
        </View>
        <SkeletonCard style={styles.loadingMedia} radius={radiusAdmin.xl} />
        <SkeletonCard height={52} radius={radiusAdmin.lg} />
        <SkeletonCard height={52} radius={radiusAdmin.lg} />
      </View>
    );
  }
  if (missing) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={styles.centerText}>Post not found.</Text>
      </View>
    );
  }

  // The generation API returns one phrase, no alternates; the "Also
  // searched" section renders only when some exist.
  const alsoSearched: string[] = [];
  const bankTags = [...new Set([...hashtagBank, ...hashtags])];
  const typeLabel = currentType?.label ?? 'Post';

  const overlaySegment =
    overlayIndex !== null
      ? (segmentForOverlayIndex(overlayIndex) ?? null)
      : null;

  const hookSegment = segments.find((s) => s.kind === 'hook') ?? null;
  const hookOverlayBoxes = parseOverlayBoxes(hookSegment?.overlay_style, {
    text: hookSegment?.overlay_text,
    textY: hookSegment?.text_y,
  });

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.shellTop}>
        <PushHeader
          title={
            postNumber !== null
              ? `Post ${String(postNumber).padStart(2, '0')}`
              : 'Post'
          }
          subtitle={[
            typeLabel,
            family === 'photo_carousel' ? 'Slideshow' : 'Reel',
            weekNumber !== null ? `Week ${weekNumber}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          onBack={goBack}
          trailing={
            summaryMode === null ? (
              currentType ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Change the kind of post"
                  onPress={() => setKindSheetOpen(true)}
                >
                  <PostTypeChip typeKey={currentType.key} label={currentType.label} />
                </PressableScale>
              ) : (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Pick the kind of post"
                  onPress={() => setKindSheetOpen(true)}
                >
                  <PostTypeChip typeKey="none" label="Pick a kind" />
                </PressableScale>
              )
            ) : summaryMode === 'view' ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Edit this post"
                onPress={() => setSummaryMode('edit')}
              >
                <Text style={styles.saveProgress}>Edit</Text>
              </PressableScale>
            ) : (
              <View style={styles.headerActions}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Preview on TikTok"
                  onPress={() => {
                    setPreviewIndex(0);
                    setPreviewOpen(true);
                  }}
                >
                  <Text style={styles.saveProgress}>Preview</Text>
                </PressableScale>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Save changes"
                  disabled={saving}
                  onPress={() => void saveSummaryEdits()}
                >
                  <Text style={styles.saveProgress}>
                    {saving ? 'Saving…' : savedFlash ? 'Saved' : 'Save'}
                  </Text>
                </PressableScale>
              </View>
            )
          }
        />
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        scrollEnabled={!pointsDragging}
        ref={scrollRef}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollMetrics.current.y = e.nativeEvent.contentOffset.y;
        }}
        onLayout={(e) => {
          scrollMetrics.current.viewportHeight = e.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_w, h) => {
          scrollMetrics.current.contentHeight = h;
        }}
      >
        {summaryMode === 'view' ? (
          <View style={styles.summaryStack}>
            {family === 'video' ? (
              <View style={styles.summaryChips}>
                <PostTypeChip
                  typeKey="none"
                  label={subtitles ? 'Subtitles on' : 'No subtitles'}
                />
              </View>
            ) : null}
            {title.trim() ? (
              <View style={styles.summaryCard}>
                <SectionLabel>Title</SectionLabel>
                <Text style={styles.summaryTitle}>{title.trim()}</Text>
              </View>
            ) : null}
            {searchPhrase.trim() ? (
              <View style={styles.summaryCard}>
                <SectionLabel>Search phrase</SectionLabel>
                <Text style={styles.summaryText}>{searchPhrase.trim()}</Text>
              </View>
            ) : null}
            {family !== 'photo_carousel' && resolvedHook() ? (
              <View style={styles.summaryCard}>
                <SectionLabel>Hook</SectionLabel>
                <Text style={styles.summaryText}>{resolvedHook()}</Text>
              </View>
            ) : null}
            <View style={styles.summaryCard}>
              <SectionLabel>
                {family === 'photo_carousel' ? 'Slides' : 'Talking points'}
              </SectionLabel>
              {family === 'photo_carousel' ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.previewRow}
                >
                  {points.map((point, i) => (
                    <SlideStage
                      key={point.id}
                      boxes={boxesForPointIndex(i)}
                      inset={insetForPointIndex(i)}
                      placeholder="Creator's photo"
                      style={styles.previewSlide}
                    />
                  ))}
                </ScrollView>
              ) : (
              points.map((point, i) => {
                const seg = segmentForPointIndex(i);
                const thumb = seg?.screenshot_url
                  ? screenshotUrls[seg.id]
                  : undefined;
                return (
                  <View key={point.id} style={styles.summaryPoint}>
                    <Text style={styles.summaryPointNum}>{i + 1}</Text>
                    <View style={styles.summaryPointBody}>
                      <Text style={styles.summaryText}>{point.text ?? ''}</Text>
                      {point.is_product && cta.trim() ? (
                        <Text style={styles.summaryPlug}>{cta.trim()}</Text>
                      ) : null}
                      {thumb !== undefined ? (
                        <MediaThumb uri={thumb} style={styles.summaryThumb} />
                      ) : null}
                    </View>
                  </View>
                );
              })
              )}
            </View>
            {mergedCaption() ? (
              <View style={styles.summaryCard}>
                <SectionLabel>Caption</SectionLabel>
                <Text style={styles.summaryText}>{mergedCaption()}</Text>
              </View>
            ) : null}
            <View style={styles.summaryCard}>
              <SectionLabel>
                {otherFamily === 'photo_carousel'
                  ? 'Slideshow version'
                  : 'Video version'}
              </SectionLabel>
              <Text style={styles.summaryHint}>
                {otherFamily === 'photo_carousel'
                  ? 'Same idea, rewritten as slides in a new post. This one stays as it is.'
                  : 'Same idea, rewritten as a spoken video in a new post. This one stays as it is.'}
              </Text>
              <Button
                size="md"
                variant="outline"
                block
                disabled={portBusyId !== null}
                onPress={() => setPortSheet('target')}
              >
                {otherFamily === 'photo_carousel'
                  ? 'Make a slideshow version'
                  : 'Make a video version'}
              </Button>
            </View>
          </View>
        ) : (
          <View style={styles.summaryStack}>
            <Button
              size="lg"
              variant="outline"
              block
              icon="sparkles"
              disabled={saving || regenBusy !== null}
              onPress={() => setReviseOpen(true)}
            >
              Revise with AI
            </Button>
            {placedNote ? (
              <View style={styles.placedCard}>
                <Text style={styles.placedText}>{placedNote}</Text>
              </View>
            ) : null}
            {killReason ? (
              <View style={styles.killCard}>
                <Text style={styles.killTitle}>Generation killed this slot</Text>
                <Text style={styles.killText}>{killReason}</Text>
              </View>
            ) : null}
            {warnings.length > 0 ? (
              <View style={styles.warnCard}>
                {warnings.map((w) => (
                  <Text key={w} style={styles.warnText}>
                    {w}
                  </Text>
                ))}
              </View>
            ) : null}
            <SectionLabel>Title</SectionLabel>
            <TitleCard value={title} onChange={setTitle} />
            <SectionLabel>Search phrase</SectionLabel>
            <SearchPhraseCard
              value={searchPhrase}
              onChange={setSearchPhrase}
              alternates={alsoSearched}
              onPickAlternate={setSearchPhrase}
            />
            <SectionLabel>On screen text</SectionLabel>
            <TextStyleCard
              value={textStyle}
              themeColor={themeColor}
              disabled={textStyleBusy}
              onChange={(next) => void changeTextStyle(next)}
            />
            <SectionLabel>
              {family === 'photo_carousel' ? 'Slides' : 'Script'}
            </SectionLabel>
            <PointsEditor
              points={points}
              family={family}
              hook={useCustomHook ? customHook : (hookOptions[chosenHookIndex] ?? '')}
              onChangeHook={(text) => {
                setUseCustomHook(true);
                setCustomHook(text);
              }}
              hookOverlayBoxes={hookOverlayBoxes}
              onOpenHookOverlay={() => void openOverlay(-1, 'text')}
              cta={cta}
              onChange={changePoints}
              onDragStateChange={setPointsDragging}
              scrollRef={scrollRef}
              scrollMetrics={scrollMetrics}
              screenshotUrlForIndex={(i) => {
                const seg = segmentForPointIndex(i);
                return seg?.screenshot_url
                  ? screenshotUrls[seg.id]
                  : undefined;
              }}
              greenScreenForIndex={(i) =>
                segmentForPointIndex(i)?.layout === 'green_screen'
              }
              screenshotBusyIndex={shotBusyIndex}
              onAttachScreenshot={(i) => void attachScreenshotToPoint(i)}
              onRemoveScreenshot={(i) => void removeScreenshotFromPoint(i)}
              overlayBoxesForIndex={boxesForPointIndex}
              insetForIndex={insetForPointIndex}
              onOpenOverlay={(i, mode) => void openOverlay(i, mode)}
            />
            {family !== 'photo_carousel' ? (
              <>
                <SectionLabel>CTA</SectionLabel>
                <CtaCard value={cta} onChange={setCta} />
                <SectionLabel>Subtitles</SectionLabel>
                <SubtitlesCard value={subtitles} onChange={setSubtitles} />
              </>
            ) : null}
            <SectionLabel>Caption</SectionLabel>
            <CaptionStep
              caption={caption}
              onChangeCaption={setCaption}
              hashtags={hashtags}
              bankTags={bankTags}
              onToggleTag={toggleHashtag}
              onAddTag={addHashtag}
              merged={mergedCaption()}
              accountName={accountName}
            />
          </View>
        )}
        {points.length > 0 || killReason !== null || reviewedAt !== null ? (
          <View style={styles.deleteWrap}>
            <Button
              size="md"
              variant="danger"
              block
              disabled={saving || completing}
              onPress={confirmDeletePost}
            >
              Delete post
            </Button>
            <Text style={styles.deleteHint}>Leaves an empty slot in this week.</Text>
          </View>
        ) : null}
      </ScrollView>

      {filling ? (
        <View style={styles.fillTakeover}>
          <AiWorkingCard
            title={family === 'photo_carousel' ? 'Writing your slideshow' : 'Writing your reel'}
            subtitle={
              hasTyped
                ? 'Keeping what you typed and writing the rest around it'
                : 'Every field is written, then your pictures are placed'
            }
            steps={family === 'photo_carousel' ? SLIDESHOW_FILL_STEPS : VIDEO_FILL_STEPS}
            family={family}
          />
        </View>
      ) : null}

      {summaryMode === null ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) }]}>
          <View style={styles.footerFill}>
            <Button
              size="lg"
              variant="outline"
              block
              icon="sparkles"
              disabled={filling || saving || completing || !currentType}
              onPress={() => setLibraryOpen(true)}
            >
              {filling
                ? (fillStatusLabel ?? 'Filling')
                : hasTyped
                  ? 'Finish with AI'
                  : 'Fill with AI'}
            </Button>
          </View>
          <View style={styles.flex}>
            <Button
              size="lg"
              variant="primary"
              block
              icon="check"
              disabled={filling || saving || completing}
              onPress={() =>
                void (points.length === 0 ? saveProgress() : finishPost())
              }
            >
              {saving || completing ? 'Saving…' : 'Save post'}
            </Button>
          </View>
        </View>
      ) : null}

      {summaryMode === 'view' && reviewedAt === null ? (
        <View
          style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) }]}
        >
          <View style={styles.flex}>
            <Button
              size="lg"
              variant="primary"
              block
              disabled={saving || completing}
              onPress={() => void markComplete()}
            >
              {completing ? 'Saving…' : 'Mark complete'}
            </Button>
          </View>
        </View>
      ) : null}

      {overlayIndex !== null ? (
        <OverlayEditor
          visible
          mode={overlayMode}
          resetKey={overlaySegment?.id ?? String(overlayIndex)}
          screenshotUrl={
            overlaySegment?.screenshot_url
              ? screenshotUrls[overlaySegment.id]
              : undefined
          }
          layout={
            overlaySegment?.layout === 'green_screen' ? 'green_screen' : 'standard'
          }
          layoutSelectable={family !== 'photo_carousel'}
          boxes={parseOverlayBoxes(overlaySegment?.overlay_style, {
            text: overlaySegment?.overlay_text,
            textY: overlaySegment?.text_y,
          })}
          themeColor={themeColor}
          textStyle={textStyle}
          screenshotX={overlaySegment?.screenshot_x ?? null}
          screenshotY={overlaySegment?.screenshot_y ?? null}
          screenshotWidth={overlaySegment?.screenshot_width ?? null}
          subtitles={family === 'video' && subtitles}
          saving={overlaySaving}
          onClose={() => setOverlayIndex(null)}
          onSave={saveOverlay}
          onRemoveShot={() => {
            const segment = overlaySegment;
            if (!segment?.screenshot_url) return;
            void updateBriefSegment(segment.id, { screenshot_url: null })
              .then(() =>
                setSegments((prev) =>
                  prev.map((s) =>
                    s.id === segment.id ? { ...s, screenshot_url: null } : s,
                  ),
                ),
              )
              .catch(() => undefined);
          }}
        />
      ) : null}

      <ReviseChatSheet
        visible={reviseOpen}
        onClose={() => setReviseOpen(false)}
        getDraft={buildRegenPayload}
        postTypeKey={currentType?.key ?? null}
        exampleTranscript={exampleTranscript}
        onApply={applyRevise}
        onRestore={restoreDraft}
      />
      <PortSheet
        visible={portSheet !== null}
        title={
          portSheet === 'source'
            ? otherFamily === 'photo_carousel'
              ? 'Start from a slideshow'
              : 'Start from a video'
            : otherFamily === 'photo_carousel'
              ? 'Make a slideshow version'
              : 'Make a video version'
        }
        subtitle={
          portSheet === 'source'
            ? 'The post you pick is rewritten into this slot. It stays as it is.'
            : 'Pick the type for the new post. This post stays as it is.'
        }
        options={portSheet === 'source' ? portSourceOptions : portTargetOptions}
        emptyText={
          portSheet === 'source'
            ? 'No finished posts on the other side of this week yet.'
            : 'No post types on the other side yet.'
        }
        busyId={portBusyId}
        onClose={() => {
          if (portBusyId !== null) return;
          setPortSheet(null);
        }}
        onPick={(optionId) => {
          if (portSheet === 'source') {
            void fillThisSlot(
              { kind: 'port', sourceBriefId: optionId },
              optionId,
            );
            return;
          }
          void portToFormat(optionId);
        }}
      />

      <KindOfPostSheet
        visible={kindSheetOpen && summaryMode === null}
        postTypes={postTypes}
        family={family}
        selectedId={postTypeId}
        suggestedId={suggestedType?.id ?? null}
        weekTypeIds={campaignId ? weekTypeIds : []}
        onSelect={chooseType}
        onClose={() => setKindSheetOpen(false)}
      />

      <LibraryPickerSheet
        visible={libraryOpen}
        postTypeId={postTypeId}
        family={family}
        busy={filling}
        onClose={() => {
          if (filling) return;
          setLibraryOpen(false);
        }}
        onPick={onLibraryPick}
      />

      {profile ? (
        <CameraRollSheet
          visible={shotPickerIndex !== null}
          companyId={profile.active_company_id}
          userId={profile.id}
          allowRecordings={family === 'video'}
          screenshotsOnly={family === 'photo_carousel'}
          library={mediaLibrary}
          onLibraryChange={setMediaLibrary}
          noniLibrary={noniLibrary}
          onClose={() => setShotPickerIndex(null)}
          onPick={(pick) => {
            const index = shotPickerIndex;
            setShotPickerIndex(null);
            if (index !== null) void uploadShotForPoint(index, pick);
          }}
        />
      ) : null}

      <TikTokPreview
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        initialIndex={previewIndex}
        clips={previewClips}
        creatorName={accountName || 'Creator'}
        handle={null}
        typeLabel={currentType?.label ?? null}
        caption={caption}
        hashtags={hashtags}
        subtitles={family === 'video' && subtitles}
        subtitlesY={subtitlesY}
        overlay={textOverlay}
        format={family}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.offWhite },
  flex: { flex: 1 },
  content: { padding: 20, paddingBottom: 24 },
  fillTakeover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: 20,
    paddingTop: 140,
    backgroundColor: color.whiteA92,
  },
  loadingShell: {
    flex: 1,
    backgroundColor: color.offWhite,
    paddingHorizontal: space[4],
    paddingTop: space[11] + space[8],
    gap: space[3],
  },
  loadingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  loadingMedia: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.offWhite,
  },
  centerText: {
    fontSize: type.size.bodySm,
    color: color.slate400,
  },
  shellTop: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 4,
  },
  saveProgress: {
    fontSize: 13,
    fontWeight: '700',
    color: color.blue600,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  killCard: {
    gap: 6,
    padding: 14,
    marginBottom: 16,
    borderRadius: radius.md,
    backgroundColor: color.dangerSoft,
  },
  killTitle: {
    fontSize: type.size.bodySm,
    fontWeight: '800',
    color: color.danger,
  },
  killText: {
    fontSize: type.size.bodySm,
    color: color.ink,
  },
  warnCard: {
    gap: 4,
    padding: 12,
    marginBottom: 16,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: color.amber,
    backgroundColor: color.white,
  },
  warnText: {
    fontSize: type.size.meta,
    color: color.amber,
    fontWeight: '600',
  },
  previewRow: {
    gap: 10,
    paddingVertical: 4,
  },
  previewSlide: {
    width: 168,
    aspectRatio: 9 / 16,
    borderRadius: radius.md,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    backgroundColor: color.glass,
  },
  footerFill: { flex: 0.8 },
  summaryStack: {
    gap: 12,
  },
  summaryChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deleteWrap: {
    marginTop: 28,
    gap: 8,
    alignItems: 'center',
  },
  deleteHint: {
    fontSize: 12,
    color: color.slate500,
  },
  summaryCard: {
    gap: 10,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: color.white,
  },
  summaryTitle: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 20 * 1.3,
    letterSpacing: type.tracking.title,
    color: color.ink,
  },
  summaryText: {
    fontSize: 15,
    fontWeight: '400',
    lineHeight: 15 * 1.4,
    color: color.ink,
  },
  summaryHint: {
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 13 * 1.45,
    color: color.slate500,
  },
  placedCard: {
    padding: 12,
    borderRadius: radius.sm,
    backgroundColor: color.greenSoft,
  },
  placedText: {
    fontSize: type.size.meta,
    fontWeight: '600',
    color: color.green,
  },
  summaryPlug: {
    marginTop: 4,
    fontSize: 15,
    fontWeight: '400',
    lineHeight: 15 * 1.4,
    color: color.slate500,
  },
  summaryPoint: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryPointNum: {
    width: 22,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 15 * 1.4,
    color: color.slate400,
  },
  summaryPointBody: {
    flex: 1,
    minWidth: 0,
  },
  summaryThumb: {
    marginTop: 8,
    width: 42,
    height: 56,
    borderRadius: radius.sm,
    backgroundColor: color.offWhite,
  },
});
