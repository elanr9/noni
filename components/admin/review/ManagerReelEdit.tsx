// A campaign manager opens a creator's video in the editor it was made in,
// as the creator left it when they sent it: the same clips, cuts, words and
// pictures. The creator's clips are fetched onto this phone first, so the
// editor plays them as smoothly as it did for the creator. Save writes the
// post's own edit and the video is made again (only the words and pictures
// when no cut changed), so a small fix never needs the post sent back.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';

import { rerenderSubmission, signedVideoUrl } from '../../../lib/admin-api';
import { readAutoEdit } from '../../../lib/auto-edit';
import { serializeEditDocument, type MediaAsset, type VideoDocument } from '../../../lib/edit-document';
import { uploadFileToStorage } from '../../../lib/storage-upload';
import { useStudioStore } from '../../../lib/studio-store';
import { supabase } from '../../../lib/supabase';
import { editor } from '../../../theme/v2';
import { ReelEditor } from '../../creator/briefs/reel/ReelEditor';
import { Button } from '../../v2';
import { toast } from '../../v2/Toast';

const isLocal = (p: string | null) => !!p && /^(file:|ph:|assets-library:|content:)/.test(p);

/** What decides the cut itself: a change here means the whole video is made again, not only what lies over it. */
const cutKey = (d: VideoDocument) => JSON.stringify({ blocks: d.blocks, gain: d.gain, audio: d.audio ?? null, subtitles: d.subtitles });
const editKey = (d: VideoDocument) => JSON.stringify({ cut: cutKey(d), overlays: d.overlays });

export function ManagerReelEdit({
  doc: sent,
  submissionId,
  companyId,
  assignmentId,
  title,
  onSaved,
  onDone,
  onCancel,
}: {
  doc: VideoDocument;
  submissionId: string;
  companyId: string;
  assignmentId: string;
  title: string;
  /** The edit as saved, so the screen behind holds what the post now is. */
  onSaved?: (doc: VideoDocument) => void;
  /** Saved and the new video asked for (true), or nothing changed (false). */
  onDone: (changed: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const owner = `review:${submissionId}`;
  const doc = useStudioStore((s) => (s.ownerId === owner && s.document?.format === 'video' ? s.document : null));
  const [got, setGot] = useState({ done: 0, total: 0 });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const opened = useRef('');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const videos = sent.assets.filter((a) => a.kind === 'video' && a.storagePath);
        setGot({ done: 0, total: videos.length });
        const here = new Map<string, string>();
        let done = 0;
        // Three at a time: quick on wifi, and never a dozen files at once.
        const queue = [...videos];
        const worker = async () => {
          for (let a = queue.shift(); a; a = queue.shift()) {
            const file = new File(Paths.cache, `review-${submissionId}-${a.id}.mp4`);
            if (!file.exists || file.size === 0) {
              if (file.exists) file.delete();
              await File.downloadFileAsync(await signedVideoUrl(a.storagePath as string), file);
            }
            here.set(a.id, file.uri);
            done += 1;
            if (live) setGot({ done, total: videos.length });
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        if (!live) return;
        // A picture is read from where it is stored; a clip from its copy on this phone.
        const local: VideoDocument = { ...sent, assets: sent.assets.map((a) => ({ ...a, localUri: a.kind === 'video' ? (here.get(a.id) ?? null) : null })) };
        opened.current = editKey(local);
        useStudioStore.getState().load(local, owner);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the post as it was when the editor opened
  }, [attempt]);

  // The editor's store is put away with this screen, so nothing of the post is left playing behind it.
  useEffect(
    () => () => {
      const s = useStudioStore.getState();
      if (s.ownerId === owner) s.setPlaying(false);
    },
    [owner],
  );

  const sentAssets = useMemo(() => new Map(sent.assets.map((a) => [a.id, a])), [sent]);

  const save = async () => {
    const cur = useStudioStore.getState().document;
    if (saving || !cur || cur.format !== 'video') return;
    if (editKey(cur) === opened.current) return onCancel();
    setSaving(true);
    try {
      const assets: MediaAsset[] = [];
      for (const a of cur.assets) {
        const was = sentAssets.get(a.id);
        if (was) {
          // The creator's own file names stay as they sent them.
          assets.push({ ...a, localUri: was.localUri, storagePath: was.storagePath });
        } else if (a.storagePath) {
          assets.push({ ...a, localUri: null });
        } else if (a.kind === 'image' && isLocal(a.localUri)) {
          // A picture the manager added from the phone is stored beside the creator's files.
          const path = `${companyId}/${assignmentId}/review/${Date.now().toString(36)}-${a.id}.png`;
          const png = await ImageManipulator.manipulateAsync(a.localUri as string, [], { format: ImageManipulator.SaveFormat.PNG });
          await uploadFileToStorage({ bucket: 'videos', path, localUri: png.uri, contentType: 'image/png' });
          assets.push({ ...a, localUri: null, storagePath: path });
        } else if (cur.blocks.some((b) => b.cells.some((c) => c.assetId === a.id)) || cur.overlays.some((o) => o.kind === 'image' && o.assetId === a.id)) {
          throw new Error('A clip added here cannot be saved');
        }
      }
      const next: VideoDocument = { ...cur, assets };
      const recut = cutKey(next) !== cutKey({ ...sent });
      const first = next.blocks[0]?.cells[0];
      const source = first ? (assets.find((a) => a.id === first.assetId)?.storagePath ?? null) : null;
      // A changed cut starts the video over from the creator's clips; words and pictures alone go over the cut that is there.
      const { error } = await supabase
        .from('submissions')
        .update({ edit_document: serializeEditDocument(next), ...(recut && source ? { render_status: 'queued', render_error: null, video_path: source } : {}) })
        .eq('id', submissionId);
      if (error) throw new Error(error.message);
      if (recut && source) {
        const kick = await supabase.functions.invoke('render-submission', { body: { submission_id: submissionId } });
        if (kick.error) throw new Error(kick.error.message);
      } else {
        await rerenderSubmission(submissionId);
      }
      onSaved?.(next);
      await onDone(true);
    } catch (e) {
      toast.error(e instanceof Error ? `Could not save: ${e.message}` : 'Could not save. Try again.');
      setSaving(false);
    }
  };

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: editor.black }]}>
      {doc ? (
        <ReelEditor
          doc={doc}
          items={[]}
          companyId={companyId}
          cuts={0}
          place="any"
          title={title}
          status={saving ? 'Saving' : undefined}
          onClose={onCancel}
          onBack={onCancel}
          onNext={() => void save()}
          onAddClip={() => toast.show('Clips come from the creator')}
          captions={!!readAutoEdit(doc)}
        />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 32 }}>
          {failed ? (
            <>
              <Text style={{ fontSize: 17, fontWeight: '700', color: editor.white, textAlign: 'center' }}>Could not open the video</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button variant="secondary" label="Close" onPress={onCancel} />
                <Button label="Try again" onPress={() => {
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }} />
              </View>
            </>
          ) : (
            <>
              <ActivityIndicator color={editor.white} />
              {got.total > 0 ? <Text style={{ fontSize: 15, fontWeight: '600', color: editor.w70, fontVariant: ['tabular-nums'] }}>{`Clip ${Math.min(got.done + 1, got.total)} of ${got.total}`}</Text> : null}
              <Button variant="secondary" label="Close" onPress={onCancel} style={{ flex: 0, marginTop: 8 }} />
            </>
          )}
        </View>
      )}
    </View>
  );
}
