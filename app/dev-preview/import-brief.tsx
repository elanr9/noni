import { useLocalSearchParams } from 'expo-router';

import { ImportBriefScreen, type ImportApi } from '../../components/admin/v2/importbrief/ImportBriefScreen';
import { newClip, uid, type BriefType } from '../../lib/brief-library';
import type { PlannedPost, Understanding, WrittenPost } from '../../lib/brief-import';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SAMPLE: [string, BriefType, 'document' | 'new', string][] = [
  ['I killed six ferns before this', 'Talking Head', 'document', 'I killed six ferns before I figured out what I was doing wrong.'],
  ['The watering mistake everyone makes', 'Greenscreen', 'document', 'If your leaves look like this, stop watering.'],
  ['Five plants you cannot kill', 'Slideshow', 'document', 'Five plants that survive anything'],
  ['What I wish I knew in my first apartment', 'Long Text', 'new', 'Nobody tells you the window matters more than the pot.'],
  ['My plant shelf, one month in', 'Talking Head', 'new', 'One month ago every plant on this shelf was dying.'],
  ['Stop guessing when to repot', 'Greenscreen', 'new', 'This is what roots look like when they are begging you.'],
];

let failedOnce = false;
/** Where the canned run stands: read and waiting, its first batch, a second batch, or nothing new left. */
let step: 'read' | 'first' | 'second' | 'dry' = 'read';

const UNDERSTOOD: Understanding = {
  productName: 'Plantly',
  product: 'An app that tells you when each plant needs water, from the soil and the light, not a schedule.',
  audience: 'People in their first apartment who keep losing plants.',
  tone: 'Like telling a friend what finally worked. A bit embarrassed, a bit funny.',
  asked: 0,
  open: true,
  rules: [
    { id: 'r1', kind: 'say', text: 'Say "Plantly" out loud at least once.', applies: '', need: 'all', where: 'spoken', exact: ['Plantly'] },
    { id: 'r2', kind: 'show', text: 'Show a real plant of yours in the first clip. No stock footage.', applies: '', need: 'judge', where: 'anywhere', exact: [] },
    { id: 'r3', kind: 'never_say', text: 'Never say green thumb, plant parent or guaranteed.', applies: '', need: 'none', where: 'anywhere', exact: ['green thumb', 'plant parent', 'guaranteed'] },
    { id: 'r4', kind: 'disclosure', text: 'Every caption carries #plantlypartner.', applies: '', need: 'all', where: 'caption', exact: ['#plantlypartner'] },
    { id: 'r5', kind: 'cta', text: 'Close on "Search Plantly". Never say link in bio.', applies: '', need: 'all', where: 'anywhere', exact: ['Search Plantly'] },
    { id: 'r6', kind: 'format', text: '5 to 7 slides.', applies: 'slideshows', need: 'judge', where: 'anywhere', exact: [] },
  ],
  facts: [{ id: 'doc:1', wording: 'Plantly reminds you when each plant is dry.', qualifier: null }],
  examples: [
    { name: 'Script 1: six ferns', kind: 'script', type: 'Talking Head', text: '', link: '' },
    { name: 'Script 2: the watering mistake', kind: 'script', type: 'Greenscreen', text: '', link: '' },
    { name: 'Script 3: five plants', kind: 'script', type: 'Slideshow', text: '', link: '' },
  ],
  formats: [],
  angles: ['Overwatering', 'First apartment', 'Going away for a week'],
  hooks: [],
  limits: { tagsMin: 0, tagsMax: 5, secondsMin: 0, secondsMax: 35, slidesMin: 5, slidesMax: 7 },
  gaps: [{ question: 'Can creators say the price?', why: 'The brief gives it but does not say.' }],
  leftOut: ['posting schedule'],
  read: { parts: 1, chars: 4200, cut: false },
};

/** Dev only: the Upload brief flow with canned answers, no session and no model. */
const api: ImportApi = {
  pick: async () => ({ sources: [{ id: uid(), kind: 'file', name: 'Plantly UGC brief Q4.pdf', uri: 'preview://brief.pdf', mime: 'application/pdf', size: 1_840_000 }], tooLarge: [] }),
  begin: async () => {
    step = 'read';
    return 'preview';
  },
  retry: async () => undefined,
  confirm: async () => {
    step = 'first';
  },
  more: async () => {
    step = step === 'first' ? 'second' : 'dry';
  },
  follow: async (_id, handlers = {}) => {
    await wait(900);
    handlers.onSources?.([]);
    await wait(1400);
    if (step === 'read') return { at: 'understood', understanding: UNDERSTOOD };
    if (step === 'dry') return { at: 'done' };
    const first: PlannedPost[] = SAMPLE.map(([title, type, origin, hook], index) => ({ index, title, type, origin, angle: '', hook }));
    // A second batch adds two posts after the first six.
    const found: PlannedPost[] = step === 'second' ? [{ index: 6, title: 'The plant sitter text', type: 'Talking Head', origin: 'new', angle: '', hook: 'I left for four days and came back to this.' }, { index: 7, title: 'Things my windowsill has survived', type: 'Slideshow', origin: 'new', angle: '', hook: 'Things my windowsill has survived' }] : first;
    const writes: Promise<void>[] = [];
    for (const post of found) {
      handlers.onPost?.(post);
      handlers.onWriting?.(post.index);
      writes.push(
        wait(1800 + Math.random() * 3200).then(() => {
          if (post.index === 4 && !failedOnce) {
            failedOnce = true;
            handlers.onFailed?.(post.index);
          } else handlers.onWritten?.(writtenOf(post));
        }),
      );
      await wait(450);
    }
    handlers.onListed?.();
    await Promise.all(writes);
    return { at: 'done' };
  },
  finish: () => undefined,
};

function writtenOf(post: PlannedPost): WrittenPost {
    const spoken = post.type === 'Talking Head' || post.type === 'Greenscreen';
    const clips = [
      newClip(spoken ? post.hook : '', { onScreen: spoken ? 'I killed six ferns' : post.hook }),
      newClip(spoken ? 'Turns out I was watering on a schedule instead of checking the soil.' : '', { onScreen: 'Check the soil, not the calendar', shot: 'Finger in the soil, close up.' }),
      newClip(spoken ? 'Now the app tells me when each one is actually dry.' : '', { onScreen: 'It tells me when', shot: 'Phone in hand, the reminder on screen.' }),
      newClip(spoken ? 'Search Plantly if you are tired of buying the same plant twice.' : '', { onScreen: 'Search Plantly', cta: true }),
    ];
    return {
      index: post.index,
      type: post.type,
      // One post comes back with something the rule check could not put right.
      flags: post.index === 2 ? [{ kind: 'rule', rule: 'Show a real plant of yours in the first clip.', message: 'The first slide is text only.' }] : [],
      plan: { title: post.title, phrase: 'how to keep ferns alive', clips, caption: 'How to keep ferns alive when you have killed every one so far.', tags: ['#planttok', '#ferns', '#plantcare'], angle: '', outlineNote: 'Video on keeping ferns alive', ai: { hooks: [], warnings: [], referenceNote: null, questions: [], draft: null }, declined: null },
    };
}

export default function ImportBriefPreview() {
  const { job } = useLocalSearchParams<{ job?: string }>();
  return <ImportBriefScreen companyId="preview" userId={null} briefsHref="/dev-preview/(tabs)/briefs" jobId={typeof job === 'string' && job ? job : null} api={api} />;
}
