// Record: the v2 camera for a free post, an outline or a guided brief. Kept
// clips go to recording_drafts as they land; Next builds the studio document
// and opens the editor; a Long Text post opens with the creator's copy of the
// text on screen, takes one 6 second clip and submits straight from here.
//
// One post per draft: the post id rides in the local draft, so closing and
// reopening the camera keeps filming into the same post instead of starting
// a new one. `post` resumes a post by id (Home, push); `add` films more clips
// for the editor that opened the camera and hands them back to it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { videoAsset } from '../../components/creator/studio/capture/media-assets';
import { RecordScreen } from '../../components/creator/v2/record/RecordScreen';
import {
  clearRecordDraft,
  freeDraftKey,
  loadRecordDraft,
  postDraftKey,
  recordToDoc,
  saveEditHandoff,
  saveRecordDraft,
  type RecordClip,
  type RecordDraft,
  type RecordMode,
} from '../../components/creator/v2/record/model';
import { loadSlidesDraft, saveSlidesDraft } from '../../components/creator/v2/slides/model';
import { Icon } from '../../components/v2/Icon';
import { Press } from '../../components/v2/Press';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { useLibStore } from '../../lib/brief-library-api';
import { ensureCreatorPost, findOpenCreatorPost, getOpenCreatorPost, startCreatorPost } from '../../lib/creator-posts-api';
import { documentDurationMs, MAX_BLOCKS, rippleOverlays, type MediaAsset, type VideoDocument } from '../../lib/edit-document';
import { longTextMaster } from '../../lib/long-text';
import { useCreatorBrief } from '../../lib/post-variant-api';
import { loadProject, saveProject } from '../../lib/projects-api';
import { loadDraftSegments, saveDraftSegment } from '../../lib/recording-drafts';
import { onVideo, saveProjectNow, useStudioStore } from '../../lib/studio-store';
import { supabase } from '../../lib/supabase';
import { captionHints, writePostCaption } from '../../lib/post-caption';
import { draftClipPath, submitProject, uploadClip } from '../../lib/submissions';
import { uid, type StText } from '../../lib/brief-library';
import type { Assignment } from '../../lib/tasks';
import { color } from '../../theme/v2';

function param(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Clips already on the server for a post, as a local draft the camera can show. */
async function serverDraft(companyId: string, assignmentId: string): Promise<RecordDraft | null> {
  const segments = await loadDraftSegments(companyId, assignmentId).catch(() => []);
  if (segments.length === 0) return null;
  const { data } = await supabase.storage.from('videos').createSignedUrls(segments.map((s) => s.storage_path), 60 * 60 * 24);
  const urls = new Map((data ?? []).map((e) => [e.path, e.signedUrl]));
  const clips: (RecordClip | null)[] = [];
  for (const s of segments) {
    const asset: MediaAsset = { id: `srv-${s.slot_index}-${s.storage_path.split('/').pop() ?? ''}`, kind: 'video', localUri: urls.get(s.storage_path) ?? null, storagePath: s.storage_path, durationMs: s.duration_ms, width: null, height: null };
    clips[s.slot_index] = { slot: s.slot_index, asset, gs: null };
  }
  return { clips: Array.from(clips, (c) => c ?? null), gsMap: {}, myText: '', ci: Math.min(segments.length, clips.length), assignmentId };
}

/** New clips appended to the editor's timeline, in the order they were filmed. */
function appendClips(doc: VideoDocument, clips: RecordClip[]): VideoDocument {
  const { doc: extra } = recordToDoc(clips, null);
  // Text over the whole video stays over the whole video, new clips included.
  return rippleOverlays(doc, { ...doc, assets: [...doc.assets, ...extra.assets], blocks: [...doc.blocks, ...extra.blocks] });
}

export default function CaptureRoute() {
  const params = useLocalSearchParams<{ mode?: string; id?: string; text?: string; clip?: string; clipMs?: string; post?: string; add?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const mode = (param(params.mode) as RecordMode | undefined) ?? 'free';
  const briefId = param(params.id);
  const postId = param(params.post);
  const adding = param(params.add) === '1' && !!postId;
  const companyId = profile?.active_company_id ?? null;
  const creatorId = profile?.id ?? null;
  const load = useLibStore((s) => s.load);
  // This creator's own version of the brief: the camera, the script and the edit all read these clips.
  const { brief, ready, longText: myCopy } = useCreatorBrief(briefId);
  const loaded = useLibStore((s) => s.loaded);
  const [initialClip, setInitialClip] = useState<MediaAsset | null | undefined>(param(params.clip) ? undefined : null);
  const assignmentRef = useRef<Assignment | null>(null);
  const [pickedKey, setDraftKey] = useState<string | null>(postId ? null : briefId ? `brief:${briefId}` : 'free');
  // The from scratch draft belongs to this person in this company.
  const freeKey = companyId && creatorId ? freeDraftKey(companyId, creatorId) : null;
  const draftKey = pickedKey === 'free' ? freeKey : pickedKey;

  useEffect(() => {
    if (companyId && briefId) void load(companyId);
  }, [companyId, briefId, load]);

  const clipUri = param(params.clip);
  const clipMs = Number(param(params.clipMs) ?? 0);
  useEffect(() => {
    if (!clipUri) return;
    let live = true;
    void videoAsset(clipUri, clipMs).then((a) => live && setInitialClip(a)).catch(() => live && setInitialClip(null));
    return () => {
      live = false;
    };
  }, [clipUri, clipMs]);

  // Resuming a post: film into the local draft that already points at it,
  // else a per post draft seeded from the clips the server kept.
  useEffect(() => {
    if (!postId || !companyId || !creatorId) return;
    let live = true;
    void (async () => {
      const a = await getOpenCreatorPost(companyId, creatorId, postId).catch(() => null);
      if (!live) return;
      if (!a) {
        toast.error('Post already sent');
        router.back();
        return;
      }
      assignmentRef.current = a;
      if (adding) {
        // Takes filmed for this edit and not added yet are still here: closing the camera never drops them.
        setDraftKey(`add:${postId}`);
        return;
      }
      for (const k of [briefId ? `brief:${briefId}` : freeDraftKey(companyId, creatorId), postDraftKey(postId)]) {
        const d = await loadRecordDraft(k);
        if (d && d.assignmentId === postId && d.clips.some(Boolean)) {
          if (live) setDraftKey(k);
          return;
        }
      }
      const seeded = await serverDraft(companyId, postId);
      if (seeded) saveRecordDraft(postDraftKey(postId), seeded);
      if (live) setDraftKey(postDraftKey(postId));
    })();
    return () => {
      live = false;
    };
  }, [postId, adding, companyId, creatorId, briefId, router]);

  // A brief already being edited opens its editor instead of a blank camera
  // that would overwrite the edit on Next.
  useEffect(() => {
    if (postId || !briefId || !companyId || !creatorId) return;
    let live = true;
    void (async () => {
      const open = await findOpenCreatorPost(companyId, creatorId, briefId).catch(() => null);
      if (!open || !live) return;
      assignmentRef.current = open;
      const project = await loadProject(companyId, open.id).catch(() => null);
      if (live && project?.document.format === 'video' && project.document.blocks.length > 0) {
        toast.show('Opening your draft');
        router.replace({ pathname: '/(creator)/edit/[id]', params: { id: open.id } });
      }
    })();
    return () => {
      live = false;
    };
  }, [postId, briefId, companyId, creatorId, router]);

  const title = brief?.title ?? 'New post';

  /** The post these clips belong to: the one already known, the draft's, an open one for the brief, or a new one. */
  const ensure = useCallback(
    async (draftAssignmentId: string | null) => {
      if (assignmentRef.current) return assignmentRef.current;
      if (!companyId || !creatorId) throw new Error('Not signed in');
      if (draftAssignmentId) {
        const open = await getOpenCreatorPost(companyId, creatorId, draftAssignmentId).catch(() => null);
        if (open) {
          assignmentRef.current = open;
          return open;
        }
      }
      const a = briefId
        ? await ensureCreatorPost({ companyId, creatorId, title, format: 'video', libraryBriefId: briefId })
        : await startCreatorPost({ companyId, title, format: 'video' });
      assignmentRef.current = a;
      return a;
    },
    [companyId, creatorId, title, briefId],
  );

  // Server side draft: upload the clip and record it, so another launch or phone can pick it up.
  const onClip = useCallback(
    async (clip: RecordClip, draftAssignmentId: string | null): Promise<{ assignmentId: string | null; storagePath: string | null }> => {
      if (!companyId || !creatorId || !clip.asset.localUri || adding) return { assignmentId: null, storagePath: null };
      try {
        const a = await ensure(draftAssignmentId);
        const path = draftClipPath(companyId, a.id, clip.slot);
        await uploadClip(clip.asset.localUri, path);
        await saveDraftSegment({ companyId, assignmentId: a.id, creatorId, segment: { slot_index: clip.slot, kind: clip.slot === 0 ? 'hook' : 'point', storage_path: path, duration_ms: clip.asset.durationMs ?? 0 } });
        // The camera writes the path into its draft; the clip object here is never changed in place.
        return { assignmentId: a.id, storagePath: path };
      } catch {
        // The clip stays on the phone; the editor uploads it again before sending.
        return { assignmentId: assignmentRef.current?.id ?? null, storagePath: null };
      }
    },
    [companyId, creatorId, ensure, adding],
  );

  const toEditor = useCallback(
    async (clips: RecordClip[], draft: RecordDraft) => {
      if (!companyId || !creatorId || !draftKey) return;
      if (adding && postId) {
        // Back to the editor that opened the camera, with the new clips at the end.
        const store = useStudioStore.getState();
        const held = store.ownerId === postId && store.document?.format === 'video' ? store.document : null;
        const current = held ?? (await loadProject(companyId, postId))?.document;
        if (!current || current.format !== 'video') throw new Error('Could not find the edit for this post');
        if (current.blocks.length + clips.length > MAX_BLOCKS) throw new Error(`A post holds ${MAX_BLOCKS} clips`);
        const at = documentDurationMs(current);
        if (held) {
          // One undo step in the editor's own history, and the playhead on the first new clip.
          store.commit(onVideo((d) => appendClips(d, clips)));
          useStudioStore.getState().setPlayhead(at);
          await saveProjectNow({ companyId, creatorId, assignmentId: postId });
        } else {
          const next = appendClips(current, clips);
          store.load(next, postId);
          useStudioStore.getState().setPlayhead(at);
          await saveProject({ companyId, creatorId, assignmentId: postId, document: next });
        }
        clearRecordDraft(draftKey);
        router.back();
        return;
      }
      const a = await ensure(draft.assignmentId);
      const { doc, scripts } = recordToDoc(clips, brief ?? null);
      useStudioStore.getState().load(doc, a.id);
      // The editor opens on the clips already on this phone; the project is saved behind it. Marked unsaved so the
      // editor's own autosave keeps trying if this first save does not land.
      useStudioStore.setState({ dirty: true });
      // Free posts get named on the send step; brief posts keep the brief's title. Kept on the phone, so it is there when the editor mounts.
      await saveEditHandoff(a.id, { title: brief ? title : '', scripts, draftKey: null, soundMode: brief?.audio?.mode ?? null, talkingHead: brief?.type === 'Talking Head' });
      const key = draftKey;
      void saveProject({ companyId, creatorId, assignmentId: a.id, document: doc })
        // Once the project holds the clips the camera draft would only start a second copy; until then it is the backup.
        .then(() => clearRecordDraft(key))
        .catch(() => undefined);
      router.replace({ pathname: '/(creator)/edit/[id]', params: { id: a.id } });
    },
    [companyId, creatorId, ensure, brief, title, draftKey, router, adding, postId],
  );

  const submitSeven = useCallback(
    async (clips: RecordClip[], text: string, placed: StText | null) => {
      if (!companyId || !creatorId || !draftKey) throw new Error('Not signed in');
      const draft = await loadRecordDraft(draftKey);
      const a = await ensure(draft?.assignmentId ?? null);
      const { doc } = recordToDoc(clips, brief ?? null, { text, seven: true, st: placed });
      const projectId = await saveProject({ companyId, creatorId, assignmentId: a.id, document: doc });
      // The clips were uploaded as they landed; a clip still local uploads now.
      for (const asset of doc.assets) {
        if (asset.kind === 'video' && !asset.storagePath && asset.localUri) {
          const path = draftClipPath(companyId, a.id, 0);
          await uploadClip(asset.localUri, path);
          asset.storagePath = path;
        }
      }
      await saveProject({ companyId, creatorId, assignmentId: a.id, document: doc });
      await submitProject({ assignment: a, companyId, creatorId, projectId, document: doc });
      // Written now so the team reviews the post with its caption; the post screen shows it to the creator.
      void writePostCaption(a.id, { hints: captionHints(doc) }).catch(() => undefined);
      clearRecordDraft(draftKey);
    },
    [companyId, creatorId, ensure, brief, draftKey],
  );

  // A Long Text opens with this creator's copy of the master already on screen.
  // An outline Long Text opens with no text: the creator writes their own.
  const longText = !!brief && brief.type === 'Long Text' && brief.kind === 'Guided';
  const initialText = useMemo(() => (longText && brief ? (myCopy ?? (longTextMaster(brief) || brief.title)) : (param(params.text) ?? '')), [longText, brief, myCopy, params.text]);
  const waiting = !profile || (briefId && !brief && !loaded) || !ready || initialClip === undefined || draftKey === null;
  // Getting this creator's own version of a brief can take a while: never a blank screen with no way out.
  if (waiting) {
    return (
      <View style={{ flex: 1, backgroundColor: color.ink, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={color.white} />
        <Press accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={{ position: 'absolute', left: 6, top: insets.top + 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={26} color={color.white} />
        </Press>
      </View>
    );
  }
  return (
    <RecordScreen
      key={draftKey}
      mode={brief && !adding ? mode : 'free'}
      brief={adding ? null : (brief ?? null)}
      initialText={initialText}
      draftKey={draftKey}
      initialClip={initialClip}
      nextLabel={adding ? 'Add to edit' : undefined}
      onClose={() => router.back()}
      onNext={toEditor}
      onSubmit={submitSeven}
      ensurePost={ensure}
      companyId={companyId}
      onSent={() => router.dismissTo('/(creator)/(tabs)')}
      onClip={onClip}
      // From scratch only: photos from the camera roll become a slideshow.
      onPhotos={
        !brief && !adding
          ? (photos) => {
              // The slideshow editor opens on these photos, in the order tapped, after any it was already holding.
              void loadSlidesDraft('free').then(async (cur) => {
                await saveSlidesDraft('free', [...(cur ?? []), ...photos.map((photo) => ({ id: uid(), photo, text: '', doc: null, crop: null }))]);
                router.replace({ pathname: '/(creator)/slides/[id]', params: { id: 'new' } });
              });
            }
          : undefined
      }
    />
  );
}
