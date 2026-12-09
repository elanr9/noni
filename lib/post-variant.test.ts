import { describe, expect, it } from 'vitest';

import { stText, type Brief, type BriefClip, type ClipPool } from './brief-library';
import { NUMBER_MARKER, clipsFingerprint, currentPool, markerNumber, livePool, sayFingerprint, nudgeClips, offlineSlot, parseClipPool, scrambleSlot, unrankPermutation, variantClips, variantLongText, longTextVersions } from './post-variant';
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
const numbers = (clips: BriefClip[]) => clips.slice(1).map((c) => Number(NUMBER_MARKER.exec(c.onScreen)?.[2]));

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
  it('never moves or changes the hook', () => {
    const { clips, pool } = tips();
    // Even a pool that wrongly names the hook leaves it alone.
    const b = brief(clips, { ...pool, movable: ['h', ...(pool.movable ?? [])], texts: { ...pool.texts, 'h/ht': ['Another title'] } });
    for (let s = 0; s < 200; s += 1) expect(variantClips(b, s)[0]).toBe(clips[0]);
  });

  it('keeps every clip, by id, and never changes the input', () => {
    const { clips, pool } = tips();
    const b = brief(clips, pool);
    const before = JSON.stringify(b);
    for (let s = 0; s < 50; s += 1) {
      const out = variantClips(b, s);
      expect(out.map((c) => c.id).sort()).toEqual(clips.map((c) => c.id).sort());
    }
    expect(JSON.stringify(b)).toBe(before);
  });

  it('leaves clips that are not movable at their index', () => {
    const { clips, pool } = tips();
    const b = brief(clips, { ...pool, movable: ['p1', 'p3', 'p5', 'gone'] });
    const orders = new Set<string>();
    for (let s = 0; s < 60; s += 1) {
      const out = variantClips(b, s);
      expect(out[2].id).toBe('p2');
      expect(out[4].id).toBe('p4');
      expect([out[1].id, out[3].id, out[5].id].sort()).toEqual(['p1', 'p3', 'p5']);
      orders.add(out.map((c) => c.id).join());
    }
    expect(orders.size).toBe(6);
  });

  it('keeps the order when fewer than two clips may move', () => {
    const { clips, pool } = tips();
    const b = brief(clips, { ...pool, movable: ['p2'] });
    for (let s = 0; s < 20; s += 1) expect(variantClips(b, s).map((c) => c.id)).toEqual(clips.map((c) => c.id));
  });

  it('lands the call to action at different positions', () => {
    const clips = [clip('h', '4 things scouts look for'), ...['Speed', 'Vision', 'Work rate', 'Attitude'].map((p, i) => clip(`p${i}`, `${i + 1}. ${p}`)), clip('cta', 'Follow for more', { cta: true })];
    const b = brief(clips, { movable: clips.slice(1).map((c) => c.id) });
    const at = new Set<number>();
    for (let s = 0; s < 120; s += 1) {
      const out = variantClips(b, s);
      at.add(out.findIndex((c) => c.id === 'cta'));
      // The list still counts 1 to 4 around it, wherever it landed.
      expect(out.filter((c) => c.id !== 'cta' && c.id !== 'h').map((c) => Number(NUMBER_MARKER.exec(c.onScreen)?.[2]))).toEqual([1, 2, 3, 4]);
      expect(out.find((c) => c.id === 'cta')?.onScreen).toBe('Follow for more');
    }
    expect([...at].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it.each([
    ['1. ', (n: number) => `${n}. `],
    ['#1 ', (n: number) => `#${n} `],
    ['1) ', (n: number) => `${n}) `],
    ['Tip 1: ', (n: number) => `Tip ${n}: `],
  ])('numbers read in order after a shuffle, written as "%s"', (_label, style) => {
    const { clips, pool } = tips(style);
    const b = brief(clips, pool);
    let moved = 0;
    for (let s = 0; s < 80; s += 1) {
      const out = variantClips(b, s);
      expect(numbers(out)).toEqual([1, 2, 3, 4, 5]);
      out.slice(1).forEach((c, i) => {
        expect(c.onScreen.startsWith(style(i + 1))).toBe(true);
        expect(c.doc?.texts[0].text).toBe(c.onScreen);
        // The number said out loud follows the one on screen.
        expect(c.text.startsWith(`${i + 1}. Say `)).toBe(true);
        expect(c.text).toContain(POINTS[Number(c.id.slice(1)) - 1]);
      });
      if (out.some((c, i) => c.id !== clips[i].id)) moved += 1;
    }
    expect(moved).toBeGreaterThan(60);
  });

  it('treats a text that only starts with a number as plain text', () => {
    expect(markerNumber('10 minutes a day')).toBeNull();
    expect(markerNumber('5 tips for the perfect highlight video')).toBeNull();
    expect([markerNumber('1. x'), markerNumber('2) x'), markerNumber('3: x'), markerNumber('#4 x'), markerNumber('Tip 5 x'), markerNumber('no. 6 x'), markerNumber('Number 7: x')]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // In a shuffled list it keeps its own words and takes no number from the list.
    const clips = [clip('h', '3 habits'), clip('a', '1. Stretch', { text: '10 minutes is enough' }), clip('m', '10 minutes a day', { text: '10 minutes a day, no more' }), clip('b', '2. Sleep'), clip('c', '3. Walk')];
    const b = brief(clips, { movable: ['a', 'm', 'b', 'c'], texts: { 'm/_': ['10 minutes daily'] } });
    const at = new Set<number>();
    const words = new Set<string>();
    for (let s = 0; s < 48; s += 1) {
      const out = variantClips(b, s);
      const m = out.find((c) => c.id === 'm');
      at.add(out.findIndex((c) => c.id === 'm'));
      words.add(m?.onScreen ?? '');
      expect(m?.text).toBe('10 minutes a day, no more');
      expect(out.find((c) => c.id === 'a')?.text).toBe('10 minutes is enough');
      expect(out.filter((c) => c.id !== 'm' && c.id !== 'h').map((c) => markerNumber(c.onScreen))).toEqual([1, 2, 3]);
    }
    expect(at.size).toBe(4);
    expect([...words].sort()).toEqual(['10 minutes a day', '10 minutes daily']);
    // With no pool it is not part of the numbered list either, so it stays where it is.
    for (let s = 0; s < 12; s += 1) expect(variantClips(brief(clips), s)[2]).toBe(clips[2]);
    const plain = [clip('h', 'My day'), clip('a', '10 minutes a day'), clip('b', '2 coffees'), clip('c', '3 calls')];
    for (let s = 0; s < 12; s += 1) expect(variantClips(brief(plain), s)).toEqual(plain);
  });

  it('keeps a countdown counting down', () => {
    const clips = [clip('h', 'Top 3 goals this season'), clip('a', '3. The chip'), clip('b', '2. The volley'), clip('c', '1. The free kick')];
    const b = brief(clips, { movable: ['a', 'b', 'c'] });
    for (let s = 0; s < 12; s += 1) expect(numbers(variantClips(b, s))).toEqual([3, 2, 1]);
  });

  it('takes wording from the original and the rewordings, with the number in front', () => {
    const { clips, pool } = tips();
    const b = brief(clips, { ...pool, movable: [] });
    const seen = new Set<string>();
    for (let s = 0; s < 300; s += 1) {
      const out = variantClips(b, s);
      expect(out.map((c) => c.id)).toEqual(clips.map((c) => c.id));
      seen.add(out[1].onScreen);
    }
    expect([...seen].sort()).toEqual(['1. Put your best clips first', '1. Put your best clips first always', '1. Put your best clips first every time', '1. Put your best clips first for real']);
  });

  it('rewords a clip that has no text document through its on-screen line', () => {
    const clips = [clip('h', 'Why I train alone'), clip('a', 'Nobody sees the early work'), clip('b', 'That is the point')];
    const b = brief(clips, { texts: { 'a/_': ['No one sees the early work'] } });
    const seen = new Set(Array.from({ length: 10 }, (_, s) => variantClips(b, s)[1].onScreen));
    expect([...seen].sort()).toEqual(['No one sees the early work', 'Nobody sees the early work']);
  });

  it('clears coloured word ranges only when the wording changes', () => {
    const span = [{ start: 3, end: 8, color: '#FF0000' }];
    const clips = [
      clip('h', '3 rules'),
      ...['Sleep', 'Eat', 'Train'].map((p, i) => clip(`p${i}`, `${i + 1}. ${p} well`, { doc: { texts: [stText(`${i + 1}. ${p} well`, { id: 't', x: 12, y: 34, size: 30, font: 2, color: '#00FF00', spans: span })], overlays: [] } })),
    ];
    const order = brief(clips, { movable: ['p0', 'p1', 'p2'] });
    let renumbered = 0;
    for (let s = 0; s < 12; s += 1) {
      for (const c of variantClips(order, s).slice(1)) {
        const t = c.doc?.texts[0];
        const was = clips.find((x) => x.id === c.id)?.doc?.texts[0];
        expect(t?.spans).toEqual(span);
        expect({ ...t, text: '', spans: [] }).toEqual({ ...was, text: '', spans: [] });
        if (t?.text !== was?.text) renumbered += 1;
      }
    }
    expect(renumbered).toBeGreaterThan(0);

    const words = brief(clips, { texts: { 'p0/t': ['Sleep enough'] } });
    const outs = Array.from({ length: 4 }, (_, s) => variantClips(words, s)[1].doc?.texts[0]);
    const reworded = outs.find((t) => t?.text === '1. Sleep enough');
    const kept = outs.find((t) => t?.text === '1. Sleep well');
    expect(reworded?.spans).toEqual([]);
    expect(reworded).toMatchObject({ id: 't', x: 12, y: 34, size: 30, font: 2, color: '#00FF00' });
    expect(kept?.spans).toEqual(span);
  });

  it('clears the ranges when the number gets wider', () => {
    const span = [{ start: 3, end: 6 }];
    const clips = [clip('h', 'Big list'), ...Array.from({ length: 10 }, (_, i) => clip(`p${i}`, `${i + 1}. Point`, { doc: { texts: [stText(`${i + 1}. Point`, { id: 't', spans: span })], overlays: [] } }))];
    const b = brief(clips, { movable: clips.slice(1).map((c) => c.id) });
    for (let s = 0; s < 40; s += 1) {
      const out = variantClips(b, s);
      expect(numbers(out)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      for (const c of out.slice(1)) {
        const was = clips.find((x) => x.id === c.id)?.doc?.texts[0].text ?? '';
        const now = c.doc?.texts[0].text ?? '';
        expect(c.doc?.texts[0].spans).toEqual(now.length === was.length ? span : []);
      }
      // Only seven clips trade places; the rest stay where the manager put them.
      expect(out.slice(8).map((c) => c.id)).toEqual(['p7', 'p8', 'p9']);
    }
  });

  it('joins a slide with several texts the way the editor does', () => {
    const slide = (id: string, a: string, b: string) => clip(id, `${a} · ${b}`, { doc: { texts: [stText(a, { id: 'a' }), stText(b, { id: 'b' })], overlays: [] } });
    const clips = [slide('h', 'My 3 rules', 'swipe'), slide('s1', '1. Sleep', 'eight hours'), slide('s2', '2. Eat', 'real food'), slide('s3', '3. Train', 'every day')];
    const b: B = { ...brief(clips, { movable: ['s1', 's2', 's3'], texts: { 's1/b': ['8 hours'] } }), type: 'Slideshow' };
    const seen = new Set<string>();
    for (let s = 0; s < 12; s += 1) {
      const out = variantClips(b, s);
      for (const c of out) expect(c.onScreen).toBe(c.doc?.texts.map((t) => t.text).join(' · '));
      expect(numbers(out)).toEqual([1, 2, 3]);
      seen.add(out.find((c) => c.id === 's1')?.doc?.texts[1].text ?? '');
    }
    // A number that is part of a second text is not the clip's number and stays as written.
    expect([...seen].sort()).toEqual(['8 hours', 'eight hours']);
  });

  describe('with no pool', () => {
    it('shuffles a plain numbered list and leaves the rest', () => {
      const { clips } = tips();
      const withCta = [...clips, clip('cta', 'Follow for more', { cta: true })];
      const orders = new Set<string>();
      for (let s = 0; s < 120; s += 1) {
        const out = variantClips(brief(withCta), s);
        expect(out[0]).toBe(withCta[0]);
        expect(out[6]).toBe(withCta[6]);
        expect(numbers(out.slice(0, 6))).toEqual([1, 2, 3, 4, 5]);
        orders.add(out.map((c) => c.id).join());
      }
      expect(orders.size).toBe(120);
    });
    it('uses the list when the pool is stale or still being written', () => {
      const { clips, pool } = tips();
      const stale = brief(clips, { ...pool, for: 'older' });
      const pending = brief(clips, { ...pool, pending: true });
      for (let s = 0; s < 30; s += 1) {
        for (const c of [...variantClips(stale, s), ...variantClips(pending, s)]) expect(c.onScreen).not.toMatch(/always|every time|for real/);
      }
      expect(new Set(Array.from({ length: 30 }, (_, s) => variantClips(stale, s).map((c) => c.id).join())).size).toBeGreaterThan(10);
    });
    it('returns the input order when there is no numbered list', () => {
      const plain = [clip('h', 'Why I left'), clip('a', 'It was time'), clip('b', 'No regrets'), clip('c', 'Follow for more', { cta: true })];
      const two = [clip('h', '2 things'), clip('a', '1. First'), clip('b', '2. Second'), clip('c', 'Follow')];
      const gap = [clip('h', 'Things'), clip('a', '1. First'), clip('b', '3. Third'), clip('c', '4. Fourth')];
      const down = [clip('h', 'Top 3'), clip('a', '3. Third'), clip('b', '2. Second'), clip('c', '1. First')];
      for (const list of [plain, two, gap, down]) {
        for (let s = 0; s < 25; s += 1) {
          const out = variantClips(brief(list), s);
          expect(out).toEqual(list);
          out.forEach((c, i) => expect(c).toBe(list[i]));
        }
      }
    });
  });

  it('gives 500 slots 500 different posts', () => {
    const { clips, pool } = tips();
    const b = brief(clips, pool);
    const posts = new Set<string>();
    const orders = new Set<string>();
    for (let s = 0; s < 500; s += 1) {
      const out = variantClips(b, s);
      posts.add(JSON.stringify(out.map((c) => [c.id, c.onScreen, c.doc?.texts.map((t) => t.text)])));
      orders.add(out.map((c) => c.id).join());
    }
    expect(posts.size).toBe(500);
    // The first 120 creators each get their own order as well.
    expect(new Set(Array.from({ length: 120 }, (_, s) => variantClips(b, s).map((c) => c.id).join())).size).toBe(120);
    expect(orders.size).toBe(120);
    // Another brief hands the same slots other versions.
    const other = brief(clips, pool, 'brief-2');
    expect(Array.from({ length: 10 }, (_, s) => onScreens(variantClips(other, s)))).not.toEqual(Array.from({ length: 10 }, (_, s) => onScreens(variantClips(b, s))));
  });

  it('is the same every time for the same slot', () => {
    const { clips, pool } = tips();
    const b = brief(clips, pool);
    expect(variantClips(b, 41)).toEqual(variantClips(b, 41));
  });

  it('leaves a Long Text and a one clip post alone', () => {
    const one = [clip('h', 'Just this')];
    expect(variantClips(brief(one), 3)).toEqual(one);
    const lt: B = { id: 'lt', type: 'Long Text', clips: [clip('c', '1. a\n2. b\n3. c')], clipVariants: null };
    expect(variantClips(lt, 3)).toEqual(lt.clips);
    expect(variantClips({ id: 'x', type: 'Talking Head', clips: null, clipVariants: null }, 0)).toEqual([]);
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

  it('does not reword the script of any other type', () => {
    const green: B = { ...head(live), type: 'Greenscreen' };
    for (let slot = 0; slot < 20; slot += 1) expect(variantClips(green, slot).map((c) => c.text).sort()).toEqual(clips.map((c) => c.text).sort());
  });

  it('asks for a new pool until one holds rewordings of the scripts as they are', () => {
    expect(currentPool(head({ texts }))).toBeNull();
    expect(currentPool(head({ texts, sayFor: 'older' }))).toBeNull();
    expect(currentPool(head(live))).not.toBeNull();
    expect(livePool(head({ texts }))).not.toBeNull();
    expect(currentPool({ ...head({ texts }), type: 'Greenscreen' })).not.toBeNull();
  });
});
