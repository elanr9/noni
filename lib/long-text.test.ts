import { describe, expect, it } from 'vitest';

import type { Brief } from './brief-library';
import { creatorLongText, liveVariants, longTextLayout, longTextMaster, longTextOverlay, longTextPreview, plainLongText } from './long-text';

const CONFESSION =
  'nothing is more humbling than going to the gym 6 days a week, taking creatine, hitting your protein shake every morning, and wondering why you still look exactly the same...\njust to realize you\'ve been eating like an unsupervised 8 year old for the past 6 months.\ncalorai really be exposing things i didn\'t need to know';
const LIST = ['If you want to build a startup:', '', ...Array.from({ length: 13 }, (_, i) => `* Tool number ${i + 1} = the one job it does for you. (Free forever)`), '', 'Total monthly cost to run a startup: ~$21'].join('\n');

const brief = (over: Partial<Brief> = {}): Pick<Brief, 'id' | 'clips' | 'lt' | 'title' | 'variants'> => ({
  id: 'b1',
  title: 'Gym',
  lt: null,
  clips: [{ id: 'c', text: '', onScreen: CONFESSION, cta: false, green: false, gs: null, doc: null }],
  variants: null,
  ...over,
});

describe('longTextLayout', () => {
  it('keeps a confession at the long text size, centred a little above the middle', () => {
    const l = longTextLayout(CONFESSION);
    expect(l.size).toBe(15);
    expect(l.lines.length).toBeGreaterThanOrEqual(9);
    expect(l.lines.length).toBeLessThanOrEqual(13);
    expect(l.cy).toBe(45);
    // The first line sits above the middle by half the block.
    expect(l.firstY).toBeLessThan(45);
    expect(l.firstY).toBeGreaterThan(25);
  });
  it('shrinks a long list until it clears the top bar and the caption', () => {
    const l = longTextLayout(LIST);
    const height = l.lines.length * (l.size / 300) * 1.1 * (9 / 16);
    expect(l.size).toBeLessThan(15);
    expect(l.size).toBeGreaterThanOrEqual(8.5);
    expect(height).toBeLessThanOrEqual(0.62);
    expect(l.firstY).toBeGreaterThan(12);
  });
  it('draws a line or two big', () => {
    expect(longTextLayout('nobody warned me').size).toBe(22);
  });
  it('previews the wrapped lines and renders the plain text on the same centre', () => {
    const p = longTextPreview(CONFESSION);
    const o = longTextOverlay(CONFESSION);
    expect(p.text.split('\n')).toEqual(longTextLayout(CONFESSION).lines);
    expect(o.text).toBe(CONFESSION);
    expect(o.y).toBe(45);
    expect(o.size).toBe(p.size);
  });
});

describe('creator copies', () => {
  it('reads older {a|b} saves as their first option', () => {
    expect(plainLongText('{Nobody|No one} told me \n\n\n\nthat')).toBe('Nobody told me\n\nthat');
  });
  it('gives the master until copies exist for the current text', () => {
    expect(creatorLongText(brief(), 'u1')).toBe(CONFESSION);
    const stale = brief({ variants: { for: 'an older text', texts: ['old copy'] } });
    expect(liveVariants(stale)).toEqual([]);
    expect(creatorLongText(stale, 'u1')).toBe(CONFESSION);
  });
  it('gives each creator one steady copy and spreads creators over the pool', () => {
    const b = brief();
    const texts = Array.from({ length: 16 }, (_, i) => `copy ${i}`);
    const withPool = { ...b, variants: { for: longTextMaster(b), texts } };
    expect(creatorLongText(withPool, 'u1')).toBe(creatorLongText(withPool, 'u1'));
    const picks = new Set(Array.from({ length: 60 }, (_, i) => creatorLongText(withPool, `creator-${i}`)));
    expect(picks.size).toBeGreaterThan(10);
    for (const p of picks) expect(texts).toContain(p);
  });
});
