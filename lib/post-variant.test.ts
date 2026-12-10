import { describe, expect, it } from 'vitest';

import { stText, type Brief, type BriefClip, type ClipPool } from './brief-library';
import { clipsFingerprint, currentPool, livePool, sayFingerprint, nudgeClips, offlineSlot, parseClipPool, personalClips, withName, scrambleSlot, unrankPermutation, variantClips, variantLongText, longTextVersions } from './post-variant';
import { typedVersions } from './long-text';

const clip = (id: string, onScreen: string, o: Partial<BriefClip> = {}): BriefClip => ({ id, text: '', onScreen, cta: false, green: false, gs: null, doc: null, ...o });

/** A clip whose on-screen text lives in a text document, as the template editors save it. */
const docClip = (id: string, words: string, o: Partial<BriefClip> = {}): BriefClip =>
  clip(id, words, { doc: { texts: [stText(words, { id: `${id}t` })], overlays: [] }, ...o });

type B = Pick<Brief, 'id' | 'type' | 'clips' | 'clipVariants'>;
// A Greenscreen: its points trade places. A Talking Head never does; see the end of this file.
const brief = (clips: BriefClip[], pool?: Partial<ClipPool> | null, id = 'brief-1'): B => ({
  id,
  type: 'Greenscreen',
  clips,
  clipVariants: pool ? { for: clipsFingerprint(clips), movable: [], texts: {}, ...pool } : null,
});

const POINTS = ['Put your best clips first', 'Keep it under a minute', 'Add your stats', 'Use good music', 'Show your jersey number'];

/** "5 tips": a hook, five numbered points with three rewordings each, and a call to action. */
function tips(style: (n: number) => string = (n) => `${n}. `): { clips: BriefClip[]; pool: Partial<ClipPool> } {
  const clips = [docClip('h', '5 tips for the perfect highlight video'), ...POINTS.map((p, i) => docClip(`p${i + 1}`, `${style(i + 1)}${p}`, { text: `${i + 1}. Say ${p}` }))];
  const texts: Record<string, string[]> = {};
  POINTS.forEach((p, i) => {
    texts[`p${i + 1}/p${i + 1}t`] = [`${p} always`, `${p} every time`, `${p} for real`];
  });
  return { clips, pool: { movable: clips.slice(1).map((c) => c.id), texts } };
}

const onScreens = (clips: BriefClip[]) => clips.map((c) => c.onScreen);

describe('clipsFingerprint', () => {
  // The clip-variants function must print the same value for the same clips.
  const FIXTURE: BriefClip[] = [
    clip('c0', '5 tips for the perfect highlight video'),
    clip('c1', '1. Don’t skip the intro', { doc: { texts: [stText('1. Don’t skip the intro', { id: 't1' }), stText('café · 2x', { id: 't2' })], overlays: [] } }),
    clip('c2', 'Follow for more', { cta: true }),
  ];
  it('matches the value the server is checked against', () => {
    expect(JSON.stringify(FIXTURE.map((c) => [c.id, c.cta === true, c.doc?.texts?.length ? c.doc.texts.map((t) => [t.id, t.text]) : [['_', c.onScreen ?? '']]]))).toBe(
      '[["c0",false,[["_","5 tips for the perfect highlight video"]]],["c1",false,[["t1","1. Don’t skip the intro"],["t2","café · 2x"]]],["c2",true,[["_","Follow for more"]]]]',
    );
    expect(clipsFingerprint(FIXTURE)).toBe('7ea9ca8f');
  });
  it('changes with the words, the order and the call to action', () => {
    const a = clipsFingerprint(FIXTURE);
    expect(clipsFingerprint([FIXTURE[0], FIXTURE[2], FIXTURE[1]])).not.toBe(a);
    expect(clipsFingerprint([FIXTURE[0], FIXTURE[1], { ...FIXTURE[2], cta: false }])).not.toBe(a);
    expect(clipsFingerprint([FIXTURE[0], FIXTURE[1], { ...FIXTURE[2], onScreen: 'Follow for more!' }])).not.toBe(a);
  });
});

describe('livePool', () => {
  const { clips, pool } = tips();
  it('is the pool written for the clips the brief holds now', () => {
    expect(livePool(brief(clips, pool))).not.toBeNull();
    expect(livePool(brief(clips, { ...pool, for: 'older' }))).toBeNull();
    expect(livePool(brief(clips, { ...pool, pending: true }))).toBeNull();
    expect(livePool(brief(clips, null))).toBeNull();
  });
  it('reads the row and drops what is not a pool', () => {
    expect(parseClipPool(null)).toBeNull();
    expect(parseClipPool({ texts: {} })).toBeNull();
    expect(parseClipPool({ for: 'x', pending: true, movable: ['a', 3], texts: { k: ['one', 2], bad: 'no' } })).toEqual({ for: 'x', pending: true, movable: ['a'], texts: { k: ['one'] } });
  });
});

describe('the slot scramble', () => {
  it('is one to one over the whole range', () => {
    for (const total of [1, 2, 6, 120, 720, 1000]) {
      const seen = new Set(Array.from({ length: total }, (_, s) => scrambleSlot(s, BigInt(total), 'b').toString()));
      expect(seen.size).toBe(total);
    }
  });
  it('scrambles two briefs differently and stays in range past 2^53', () => {
    const total = BigInt(5040) * BigInt(4) ** BigInt(30);
    const a = Array.from({ length: 20 }, (_, s) => scrambleSlot(s, total, 'brief-a'));
    const b = Array.from({ length: 20 }, (_, s) => scrambleSlot(s, total, 'brief-b'));
    expect(a.map(String)).not.toEqual(b.map(String));
    for (const n of a) expect(n >= BigInt(0) && n < total).toBe(true);
    expect(new Set(a.map(String)).size).toBe(20);
  });
  it('reaches every order', () => {
    const all = new Set(Array.from({ length: 24 }, (_, r) => unrankPermutation(r, 4).join('')));
    expect(all.size).toBe(24);
    expect(unrankPermutation(0, 4)).toEqual([0, 1, 2, 3]);
    for (const p of all) expect(p.split('').sort().join('')).toBe('0123');
  });
});

describe('variantClips', () => {
  // Owner 2026-12-08: never change the order of a brief's clips, only randomize the teleprompter words.
  const said = (i: number) => `Line ${i} said out loud.`;
  const sayClips = (n = 5) => [docClip('h', 'Hook', { text: 'Hook said.' }), ...POINTS.slice(0, n).map((pt, i) => docClip(`p${i + 1}`, `${i + 1}. ${pt}`, { text: said(i + 1) }))];
  const sayPool = (clips: BriefClip[]) => {
    const texts: Record<string, string[]> = {};
    const sayFrom: Record<string, string> = {};
    clips.slice(1).forEach((c) => {
      texts[`${c.id}/say`] = [`${c.text.slice(0, -1)} for sure.`, `Honestly, ${c.text.toLowerCase()}`];
      sayFrom[`${c.id}/say`] = c.text;
    });
    return { texts, sayFrom, sayFor: sayFingerprint(clips), movable: clips.map((c) => c.id) };
  };

  it('never moves a clip or changes what is on screen, for any type, whatever the pool says', () => {
    const clips = sayClips();
    for (const type of ['Greenscreen', 'Talking Head', 'Slideshow'] as const) {
      for (let slot = 0; slot < 50; slot += 1) {
        const out = variantClips({ ...brief(clips, sayPool(clips)), type }, slot);
        expect(out.map((c) => c.id)).toEqual(clips.map((c) => c.id));
        expect(onScreens(out)).toEqual(onScreens(clips));
        expect(out.map((c) => c.doc)).toEqual(clips.map((c) => c.doc));
      }
    }
  });

  // Owner 2026-12-09: a slideshow's words are a little different for every creator, no matter what.
  it('gives every creator of a slideshow their own slide words, never the manager\'s, with the order and the first slide kept', () => {
    const { clips, pool } = tips();
    const show = { ...brief(clips, { ...pool, screen: true, sayFor: sayFingerprint(clips) }), type: 'Slideshow' as const };
    const seen = new Set<string>();
    for (let slot = 0; slot < 200; slot += 1) {
      const out = variantClips(show, slot);
      expect(out.map((c) => c.id)).toEqual(clips.map((c) => c.id));
      expect(out[0]).toEqual(clips[0]);
      out.slice(1).forEach((c, i) => {
        const words = c.doc?.texts[0].text ?? '';
        expect(words).not.toBe(clips[i + 1].doc?.texts[0].text);
        expect(words.startsWith(`${i + 1}. ${POINTS[i]} `)).toBe(true);
        expect(c.onScreen).toBe(words);
      });
      seen.add(JSON.stringify(out.map((c) => c.doc?.texts[0].text)));
    }
    // Three rewordings of five slides: 243 versions, so 200 creators are 200 different posts.
    expect(seen.size).toBe(200);
    // A pool from before slides were reworded changes nothing and is asked for again.
    expect(variantClips({ ...show, clipVariants: { ...show.clipVariants!, screen: undefined } }, 3)).toEqual(clips);
    expect(currentPool({ ...show, clipVariants: { ...show.clipVariants!, screen: undefined } })).toBeNull();
    expect(currentPool(show)).not.toBeNull();
  });

  it('keeps the order with no pool at all', () => {
    const { clips } = tips();
    for (let slot = 0; slot < 30; slot += 1) expect(variantClips(brief(clips, null), slot)).toEqual(clips);
  });

  it('rewords the teleprompter lines, never the hook, and gives slots different wordings', () => {
    const clips = sayClips();
    const seen = new Set<string>();
    for (let slot = 0; slot < 100; slot += 1) {
      const out = variantClips(brief(clips, sayPool(clips)), slot);
      expect(out[0]).toBe(clips[0]);
      seen.add(out.map((c) => c.text).join('|'));
    }
    expect(seen.size).toBe(100);
  });

  it('after an edit keeps the rewording of every line left alone and says the edited line as written', () => {
    const clips = sayClips(3);
    const pool = sayPool(clips);
    const edited = clips.map((c, i) => (i === 2 ? { ...c, text: 'Sixty seconds, no more.' } : c));
    // The pool still has the old fingerprint: it is being rewritten.
    const b = { ...brief(clips, pool), clips: edited };
    let reworded = 0;
    for (let slot = 0; slot < 30; slot += 1) {
      const out = variantClips(b, slot);
      expect(out[2].text).toBe('Sixty seconds, no more.');
      if (out[1].text !== edited[1].text || out[3].text !== edited[3].text) reworded += 1;
    }
    expect(reworded).toBeGreaterThan(20);
  });

  it('is the same every time for the same slot', () => {
    const clips = sayClips();
    expect(variantClips(brief(clips, sayPool(clips)), 7)).toEqual(variantClips(brief(clips, sayPool(clips)), 7));
  });

  it('leaves a Long Text and a one clip post alone', () => {
    const one = [clip('h', 'Hook')];
    expect(variantClips(brief(one, null), 3)).toEqual(one);
    const lt: B = { ...brief(sayClips(), null), type: 'Long Text' };
    expect(variantClips(lt, 3)).toEqual(lt.clips);
  });
});

describe('variantLongText', () => {
  const master = 'nothing is more humbling than the gym';
  const base = { title: 'Gym', lt: null, clips: [clip('c', master)] };
  it('never gives the master as it stands, even before copies exist', () => {
    for (const variants of [null, { for: 'older text', texts: ['old'] }]) {
      const got = [0, 1, 2, 3, 4].map((s) => variantLongText({ ...base, variants }, s));
      expect(got).not.toContain(master);
      expect(new Set(got).size).toBe(5);
      for (const g of got) expect(g.toLowerCase().replace(/[^a-z]+/g, ' ').trim()).toBe(master);
    }
  });
  it('gives each slot its own copy, then each copy again with a typed difference', () => {
    const texts = ['the gym humbles me every time', 'nothing humbles you like the gym does', 'the gym is the most humbling place'];
    const b = { ...base, variants: { for: master, texts } };
    expect([0, 1, 2].map((s) => variantLongText(b, s))).toEqual(texts);
    const many = Array.from({ length: longTextVersions(b) }, (_, s) => variantLongText(b, s));
    expect(many.length).toBeGreaterThanOrEqual(30);
    expect(new Set(many).size).toBe(many.length);
    expect(many).not.toContain(master);
  });
});

describe('typedVersions', () => {
  it('starts with the text itself and never changes a word', () => {
    const t = 'POV: you finally got recruited';
    const all = typedVersions(t);
    expect(all[0]).toBe(t);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBeGreaterThanOrEqual(6);
    for (const v of all) expect(v.replace(/[\n.]+/g, ' ').replace(/\s+/g, ' ').trim()).toBe(t);
  });
  it('leaves a question, an exclamation and a short text readable', () => {
    expect(typedVersions('why is this so hard?').every((v) => v.endsWith('?'))).toBe(true);
    expect(typedVersions('gym day').length).toBeGreaterThanOrEqual(3);
    expect(typedVersions('I love this')).not.toContain('i love this');
    expect(typedVersions('')).toEqual(['']);
  });
});

describe('offlineSlot', () => {
  it('is steady per creator and brief', () => {
    expect(offlineSlot('u1', 'b1')).toBe(offlineSlot('u1', 'b1'));
    expect(offlineSlot('u1', 'b1')).not.toBe(offlineSlot('u2', 'b1'));
  });
});

describe('nudgeClips', () => {
  const shot = { id: 'o1', src: 'shots/a.png', label: 'App', x: 50, y: 60, w: 40 };
  const clips = [docClip('h', 'The hook'), clip('plain', 'no document'), { ...docClip('p', 'A point'), doc: { texts: [stText('A point', { id: 'pt' })], overlays: [shot] } }];

  it('moves every placed text and picture a hair and changes nothing else', () => {
    const out = nudgeClips(clips, 'brief-1', 3);
    expect(out[1]).toBe(clips[1]);
    expect(out.map((c) => c.id)).toEqual(['h', 'plain', 'p']);
    const t = out[2].doc!.texts[0];
    const o = out[2].doc!.overlays[0];
    expect(t.text).toBe('A point');
    expect(Math.abs(t.x - 50)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(t.y - 17)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(o.x - 50)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(o.w - 40)).toBeLessThanOrEqual(1.3);
    expect(o.src).toBe(shot.src);
    expect(clips[2].doc!.overlays[0]).toEqual(shot);
  });

  it('is steady for one creator and different between creators', () => {
    expect(nudgeClips(clips, 'brief-1', 3)).toEqual(nudgeClips(clips, 'brief-1', 3));
    const places = new Set(Array.from({ length: 30 }, (_, slot) => JSON.stringify(nudgeClips(clips, 'brief-1', slot)[2].doc)));
    expect(places.size).toBeGreaterThan(27);
  });
});

describe('a Talking Head', () => {
  const SAY = ['Put your best clips first, coaches decide fast.', 'Keep the whole thing under a minute.', 'Add your stats at the end.'];
  const clips = [
    docClip('h', '3 tips for your highlight video', { text: 'Here are three tips for your highlight video.' }),
    ...SAY.map((say, i) => docClip(`p${i + 1}`, `${i + 1}. ${POINTS[i]}`, { text: say })),
  ];
  const texts: Record<string, string[]> = {};
  SAY.forEach((say, i) => {
    texts[`p${i + 1}/say`] = [`${say.slice(0, -1)} every time.`, `Honestly, ${say.charAt(0).toLowerCase()}${say.slice(1)}`, `So ${say.charAt(0).toLowerCase()}${say.slice(1)}`];
  });
  const head = (pool: Partial<ClipPool> | null, c = clips): B => ({
    id: 'head-1',
    type: 'Talking Head',
    clips: c,
    clipVariants: pool ? { for: clipsFingerprint(c), movable: [], texts: {}, ...pool } : null,
  });
  const ids = (list: BriefClip[]) => list.map((c) => c.id);
  const live = { movable: ['p1', 'p2', 'p3'], texts, sayFor: sayFingerprint(clips) };

  it('prints the scripts the way the server does', () => {
    expect(JSON.stringify(clips.slice(0, 2).map((c) => [c.id, c.text]))).toBe('[["h","Here are three tips for your highlight video."],["p1","Put your best clips first, coaches decide fast."]]');
    expect(sayFingerprint(clips)).not.toBe(sayFingerprint([clips[0], { ...clips[1], text: 'Lead with your best clip.' }, clips[2], clips[3]]));
  });

  it('keeps every clip where the manager put it, whatever the pool says can move', () => {
    for (let slot = 0; slot < 60; slot += 1) expect(ids(variantClips(head(live), slot))).toEqual(['h', 'p1', 'p2', 'p3']);
  });

  it('keeps a numbered list in order with no pool at all', () => {
    for (let slot = 0; slot < 60; slot += 1) expect(variantClips(head(null), slot)).toEqual(clips);
  });

  it('gives creators the same lines in different words, and never touches the hook', () => {
    const seen = new Set<string>();
    for (let slot = 0; slot < 40; slot += 1) {
      const out = variantClips(head(live), slot);
      expect(out[0]).toBe(clips[0]);
      out.slice(1).forEach((c, i) => expect([SAY[i], ...texts[`p${i + 1}/say`]]).toContain(c.text));
      // What is on screen is as the manager wrote it: this pool rewords the scripts only.
      expect(onScreens(out)).toEqual(onScreens(clips));
      seen.add(out.map((c) => c.text).join('|'));
    }
    expect(seen.size).toBe(40);
  });

  it('leaves a number said out loud in front of the reworded line', () => {
    const counted = clips.map((c, i) => (i === 0 ? c : { ...c, text: `${i}. ${c.text}` }));
    const pool = { texts, sayFor: sayFingerprint(counted) };
    const said = new Set<string>();
    for (let slot = 0; slot < 30; slot += 1) {
      variantClips(head(pool, counted), slot).slice(1).forEach((c, i) => {
        expect(c.text.startsWith(`${i + 1}. `)).toBe(true);
        said.add(c.text);
      });
    }
    expect(said.size).toBeGreaterThan(3);
  });

  it('says the scripts as written when the rewordings are for older scripts', () => {
    const edited = clips.map((c, i) => (i === 2 ? { ...c, text: 'Sixty seconds, no more.' } : c));
    const stale = head({ texts, sayFor: sayFingerprint(clips) }, edited);
    for (let slot = 0; slot < 20; slot += 1) expect(variantClips(stale, slot).map((c) => c.text)).toEqual(edited.map((c) => c.text));
  });

  it('rewords the scripts of every type the same way', () => {
    const green: B = { ...head(live), type: 'Greenscreen' };
    for (let slot = 0; slot < 20; slot += 1) expect(variantClips(green, slot)).toEqual(variantClips(head(live), slot));
  });

  it('asks for a new pool until one holds rewordings of the scripts as they are', () => {
    expect(currentPool(head({ texts }))).toBeNull();
    expect(currentPool(head({ texts, sayFor: 'older' }))).toBeNull();
    expect(currentPool(head(live))).not.toBeNull();
    expect(livePool(head({ texts }))).not.toBeNull();
    expect(currentPool({ ...head({ texts }), type: 'Greenscreen' })).toBeNull();
  });
});

describe('a script that names whoever films it', () => {
  it("puts the creator's own name where the script says [your name] and leaves their other facts for them to say", () => {
    const clips = [{ id: 'a', text: "I'm [your name]. I play at [your school].", cta: false, green: true, gs: null, onScreen: '[Your Name]', doc: null }] as never;
    const out = personalClips(clips, 'Sebastian Delacruz');
    expect(out[0].text).toBe("I'm Sebastian Delacruz. I play at [your school].");
    expect(out[0].onScreen).toBe('Sebastian Delacruz');
    expect(personalClips(clips, null)).toBe(clips);
    expect(withName('no token', 'Seb')).toBe('no token');
  });
});
