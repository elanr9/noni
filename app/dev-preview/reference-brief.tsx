import { useLocalSearchParams } from 'expo-router';

import { ReferenceBriefScreen, type ReferenceApi } from '../../components/admin/v2/referencebrief/ReferenceBriefScreen';
import { newClip, type BriefType } from '../../lib/brief-library';
import type { ReadPhase } from '../../lib/reference-brief';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The kind of post the canned reader finds: by a word in the link, so each kind can be looked at. */
function kindOf(link: string): BriefType {
  if (/slides|photo|\/p\//.test(link)) return 'Slideshow';
  if (/green/.test(link)) return 'Greenscreen';
  if (/talk/.test(link)) return 'Talking Head';
  return 'Long Text';
}

const LONG = 'nothing is more humbling than emailing 60 college coaches\nand hearing back from 2,\nthen finding out the 2 who replied\nwere the only ones who could open my highlight video\nbecause i sent the rest a link that needed a login';

/** Dev only: the Add link flow with canned answers, no session and no model. */
const runs = new Map<string, string>();

const api: ReferenceApi = {
  start: async (link) => {
    const id = `run-${runs.size + 1}`;
    runs.set(id, link);
    return id;
  },
  dismiss: async () => {},
  follow: async (id, handlers = {}) => {
    const link = runs.get(id) ?? 'https://www.instagram.com/reel/DUi9pWUETRm';
    handlers.onLink?.(link, '');
    if (/private/.test(link)) {
      await wait(1200);
      throw new Error('That post could not be opened. It may be private or deleted, or the link may be wrong.');
    }
    const type = kindOf(link);
    const steps: ReadPhase[] = type === 'Slideshow' ? ['reading', 'reading_slides', 'analyzing'] : ['reading', 'transcribing', 'sampling_frames', 'analyzing'];
    for (const step of steps) {
      handlers.onPhase?.(step);
      await wait(1500);
    }
    handlers.onRead?.({ type, platform: /instagram/.test(link) ? 'instagram' : 'tiktok', media: type === 'Slideshow' ? 'slideshow' : 'video', author: 'applyfast', seconds: type === 'Long Text' ? 6 : 24, slides: type === 'Slideshow' ? 6 : 0, views: 1_240_000 });
    return api.write(link, '');
  },
  write: async (link) => {
    await wait(3200);
    const type = kindOf(link);
    const spoken = type === 'Talking Head' || type === 'Greenscreen';
    const clips =
      type === 'Long Text'
        ? [newClip('', { onScreen: LONG, shot: 'Six seconds of you packing your bag for practice.' })]
        : [
            newClip(spoken ? 'I emailed sixty coaches and two wrote back.' : '', { onScreen: spoken ? '60 emails, 2 replies' : 'I emailed 60 coaches. 2 replied.' }),
            newClip(spoken ? 'Turns out most of them never opened my highlight video.' : '', { onScreen: 'Nobody opened the video', shot: 'Your sent folder, scrolling.' }),
            newClip(spoken ? 'So I rebuilt it with the best three plays first.' : '', { onScreen: 'Best 3 plays first', shot: 'The new video playing on your phone.' }),
            newClip(spoken ? 'Search Inkbound if you are sending the same email again this week.' : '', { onScreen: 'Search Inkbound', cta: true }),
          ];
    return {
      index: 0,
      type,
      link,
      plan: { title: 'Sixty emails and two replies', phrase: 'how to email college coaches', clips, caption: 'How to email college coaches so they open the video.', tags: ['#recruiting', '#collegeathlete', '#highlightvideo'], angle: '', outlineNote: 'Video on what changed when coaches started opening your highlight video', ai: { hooks: [], warnings: [], referenceNote: null, questions: [], draft: null }, declined: null },
    };
  },
};

export default function ReferenceBriefPreview() {
  const { job } = useLocalSearchParams<{ job?: string }>();
  return <ReferenceBriefScreen companyId="preview" userId={null} briefsHref="/dev-preview/(tabs)/briefs" jobId={typeof job === 'string' && job ? job : null} api={api} />;
}
