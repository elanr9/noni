import { describe, it } from 'jsr:@std/testing@1/bdd';
import { expect } from 'jsr:@std/expect@1';

import type { ReferenceAnalysis } from './contracts.ts';
import { assertStrictSchema } from './llm.ts';
import { applyPlug, copyUnits, PLUG_SCHEMA, plugInput } from './referenceCopy.ts';

const SAID = 'I stopped killing my plants last month. Here is what changed. I water on a schedule now. I use an app called Sprout for that. Follow for more.';
const words = SAID.split(' ').map((w, i) => ({ w, s: i * 400, e: i * 400 + 350 }));
const at = (i: number) => words[i].s;

const BASE = {
  version: 4, url: 'https://www.tiktok.com/@a/video/1', platform: 'tiktok', media: 'video', duration_ms: 12000, author: 'a', caption: '', hashtags: [],
  metrics: { views: 1, likes: null, comments: null, shares: null, saves: null }, posted_at: null, sound: { title: null, original: true },
  transcript: SAID, words, observed: { transcript: true, word_timings: true, frames: true }, format: 'talking head', brief_type: 'Talking Head', audio: 'speech',
  hook: { spoken: '', on_screen: null, visual: '', archetype: '', ends_ms: 3000 },
  beats: [
    { index: 0, start_ms: at(0), end_ms: at(7), role: 'hook', spoken: 'I stopped killing my plants last month.', visual: 'Face to camera', shot: 'talking_head', function: '' },
    // The model left "Here is what changed." out of every beat.
    { index: 1, start_ms: at(11), end_ms: at(17), role: 'point', spoken: 'I water on a schedule now.', visual: 'Watering can', shot: 'b_roll', function: '' },
    { index: 2, start_ms: at(17), end_ms: at(25), role: 'demo', spoken: 'I use an app called Sprout for that.', visual: 'Phone screen', shot: 'screen_recording', function: '' },
    { index: 3, start_ms: at(25), end_ms: 12000, role: 'cta', spoken: 'Follow for more.', visual: 'Face to camera', shot: 'talking_head', function: '' },
  ],
  on_screen_text: [
    { text: 'i stopped killing my plants', start_ms: 0, end_ms: at(7), position: 'top', role: 'hook' },
    { text: 'I water on a schedule now', start_ms: at(11), end_ms: at(17), position: 'lower', role: 'caption' },
    { text: 'the app', start_ms: at(18), end_ms: at(24), position: 'center', role: 'label' },
  ],
  slides: [], editing: { cut_count: 3, avg_shot_ms: 3000, captions: 'phrase', notes: '' },
  product_moment: { present: true, start_ms: at(17), how: 'Names the app Sprout' }, cta: { kind: 'follow', wording: 'Follow for more.' }, why_it_works: [], transfer: { keep: [], replace: [] },
} as unknown as ReferenceAnalysis;

const same = (s: string) => s;

describe('copy of a reference post', () => {
  it('has a strict schema', () => assertStrictSchema(PLUG_SCHEMA));

  it('keeps every word, in order, one clip per beat', () => {
    const { type, units } = copyUnits(BASE);
    expect(type).toBe('Talking Head');
    expect(units.length).toBe(4);
    expect(units.map((u) => u.say).join(' ')).toBe(SAID);
    expect(units[0].say).toBe('I stopped killing my plants last month. Here is what changed.');
  });

  it('puts the text on the clip it was on and leaves speech captions out', () => {
    const { units } = copyUnits(BASE);
    expect(units.map((u) => u.onScreen)).toEqual(['i stopped killing my plants', '', 'the app', '']);
  });

  it('changes only the clips the plug names', () => {
    const { type, units } = copyUnits(BASE);
    const clips = applyPlug(units, { title: 'Plant schedule', phrase: 'stop killing plants', outline_note: 'Video on plants', edits: [{ clip: 3, say: 'I use Fern for that.', onScreen: 'the app', cta: true }], add: null }, type, same);
    expect(clips.length).toBe(4);
    expect(clips[2].say).toBe('I use Fern for that.');
    expect([0, 1, 3].map((i) => clips[i].say)).toEqual([0, 1, 3].map((i) => units[i].say));
    expect(clips.map((c) => c.cta)).toEqual([false, false, true, false]);
  });

  it('adds a clip where the plug says and marks it the ask', () => {
    const { type, units } = copyUnits(BASE);
    const clips = applyPlug(units, { title: 't', phrase: 'p', outline_note: '', edits: [], add: { after: 4, say: 'Fern is the app I use.', onScreen: '', shot: 'Face to camera' } }, type, same);
    expect(clips.length).toBe(5);
    expect(clips[4].cta).toBe(true);
    expect(clips.slice(0, 4).map((c) => c.say)).toEqual(units.map((u) => u.say));
  });

  it('refuses a plug that changes nothing', () => {
    const { type, units } = copyUnits(BASE);
    expect(() => applyPlug(units, { title: 't', phrase: 'p', outline_note: '', edits: [{ clip: 9, say: 'x', onScreen: '', cta: true }], add: null }, type, same)).toThrow();
  });

  it('copies a slideshow slide by slide', () => {
    const a = { ...BASE, media: 'slideshow', brief_type: 'Slideshow', audio: 'music', words: [], transcript: '', slides: ['3 plants you cannot kill', 'Snake plant', 'Get Sprout'], beats: [], on_screen_text: [] } as unknown as ReferenceAnalysis;
    const { type, units } = copyUnits(a);
    expect(type).toBe('Slideshow');
    const clips = applyPlug(units, { title: 't', phrase: 'p', outline_note: '', edits: [{ clip: 3, say: '', onScreen: 'I track mine in Fern', cta: true }], add: null }, type, same);
    expect(clips.map((c) => c.onScreen)).toEqual(['3 plants you cannot kill', 'Snake plant', 'I track mine in Fern']);
    expect(clips.every((c) => c.say === '')).toBe(true);
  });

  it('keeps a text post as one clip', () => {
    const a = { ...BASE, brief_type: 'Long Text', audio: 'music', words: [], transcript: '', beats: [], on_screen_text: [{ text: 'things i learned at 25\n1. water less', start_ms: 0, end_ms: 9000, position: 'center', role: 'other' }] } as unknown as ReferenceAnalysis;
    const { type, units } = copyUnits(a);
    expect(units.length).toBe(2);
    const clips = applyPlug(units, { title: 't', phrase: 'p', outline_note: '', edits: [], add: { after: 2, say: '', onScreen: '2. let Fern remind you', shot: '' } }, type, same);
    expect(clips.length).toBe(1);
    expect(clips[0].onScreen).toBe('things i learned at 25\n1. water less\n2. let Fern remind you');
  });

  it('shows the model the post and its own ask', () => {
    const { type, units } = copyUnits(BASE);
    const input = plugInput(BASE, type, units, 'plug the reminders');
    expect(input).toContain('Clip 3 (demo)');
    expect(input).toContain('Names the app Sprout');
    expect(input).toContain('plug the reminders');
  });
});
