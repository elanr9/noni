// Opens a template's clip in a plain per clip editor mounted over the brief
// screen. A guided template is not timed, so a clip only needs its script
// (the teleprompter) and what shows on screen: the text and where it sits,
// and any screenshot or recording placed, moved and sized on the frame.
// Slideshows open the slide editor. Done keeps the edits, Back drops them.
// Delete clip takes the clip out of the post at once, whichever way the editor is left;
// a clip added and left with nothing in it goes too.
import { useState } from 'react';
import { Text } from 'react-native';

import { clipLabel, clipOverlays, clipTexts, type BriefType, type ClipDoc, type GuidedState } from '../../../../lib/brief-library';
import { slideOnScreen } from '../../../../lib/brief-template-slides';
import { editor } from '../../../../theme/v2';
import { StoryEditor } from '../../../creator/v2/story/StoryEditor';
import { Icon, Press } from '../../../v2';
import { dialog } from '../../../v2/Dialog';
import { SlideTemplateEditor } from './SlideTemplateEditor';

export interface TemplateEditorProps {
  g: GuidedState;
  type: BriefType;
  /** Open on this clip. */
  startClipId: string | null;
  /** The brief being edited. */
  ownerId: string;
  /** Brand library for pictures. */
  companyId: string;
  onChange: (fn: (cur: GuidedState) => GuidedState) => void;
  onClose: () => void;
}

export function TemplateEditor(props: TemplateEditorProps) {
  return props.type === 'Slideshow' ? <SlideTemplateEditor {...props} /> : <ClipTemplateEditor {...props} />;
}

type Draft = { id: string; script: string; doc: ClipDoc };

/** A real picture behind the creator, not a gradient placeholder. */
const isPhoto = (src: string | undefined) => !!src && /^(https?:|file:|data:|content:|ph:)/.test(src);

function ClipTemplateEditor({ g, type, startClipId, onChange, onClose }: TemplateEditorProps) {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    g.clips.map((c) => ({ id: c.id, script: c.text, doc: { texts: clipTexts(c).map((t) => ({ ...t, spans: t.spans.slice() })), overlays: clipOverlays(c).slice() } })),
  );
  const [idx, setIdx] = useState(() => Math.max(0, drafts.findIndex((d) => d.id === startClipId)));
  const cur = drafts[idx];
  if (!cur) return null;
  const clip = g.clips.find((c) => c.id === cur.id);
  const patch = (p: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.id === cur.id ? { ...d, ...p } : d)));

  const save = () => {
    onChange((s) => ({
      ...s,
      clips: s.clips.map((c) => {
        const d = drafts.find((x) => x.id === c.id);
        if (!d) return c;
        const texts = d.doc.texts.filter((t) => t.text.trim().length > 0);
        return { ...c, text: d.script, doc: { texts, overlays: d.doc.overlays }, onScreen: slideOnScreen({ texts, overlays: [] }) };
      }),
    }));
    onClose();
  };

  /** Out of the post now, not on Done: a deleted clip never comes back by leaving the editor. */
  const drop = (id: string) => {
    onChange((s) => (s.clips.length > 1 ? { ...s, clips: s.clips.filter((c) => c.id !== id) } : s));
    setDrafts((ds) => ds.filter((d) => d.id !== id));
    setIdx((i) => Math.max(0, Math.min(i, drafts.length - 2)));
  };
  const askDelete = () =>
    dialog.alert(`Delete ${clipLabel(idx, type).toLowerCase()}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => drop(cur.id) },
    ]);
  /** Back: the edits are dropped, and so is the clip Add clip made if nothing was ever put in it. */
  const back = () => {
    const blank = !!clip && cur.id === startClipId && !clip.text.trim() && !clip.onScreen.trim() && !clipTexts(clip).some((t) => t.text.trim()) && !clipOverlays(clip).length;
    if (blank) onChange((s) => (s.clips.length > 1 ? { ...s, clips: s.clips.filter((c) => c.id !== cur.id) } : s));
    onClose();
  };

  const green = type === 'Greenscreen' && (g.fullGreen || !!clip?.green);
  const bg = green ? clip?.gs || (g.fullGreen ? g.gs : null) : null;

  return (
    <StoryEditor
      doc={cur.doc}
      onChange={(doc) => patch({ doc })}
      script={cur.script}
      onScript={(script) => patch({ script })}
      green={green}
      photo={bg?.kind === 'image' && isPhoto(bg.src) ? bg.src : null}
      title={clipLabel(idx, type)}
      plain
      onDone={save}
      onBack={back}
      footer={
        drafts.length > 1 ? (
          <Press accessibilityRole="button" accessibilityLabel="Delete clip" onPress={askDelete} style={{ height: 40, paddingLeft: 12, paddingRight: 16, borderRadius: 999, backgroundColor: editor.w14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="delete" size={18} color={editor.white} />
            <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: editor.white }}>Delete clip</Text>
          </Press>
        ) : undefined
      }
      onPrev={drafts.length > 1 ? (idx > 0 ? () => setIdx(idx - 1) : null) : undefined}
      onNext={drafts.length > 1 ? (idx < drafts.length - 1 ? () => setIdx(idx + 1) : null) : undefined}
    />
  );
}
