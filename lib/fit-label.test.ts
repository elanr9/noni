import { describe, expect, it } from 'vitest';

import { fitLabel, meantLines } from './brief-library';
import { classicWidth } from './classic-metrics';

describe('meantLines', () => {
  it('drops breaks in the middle of a run of words and keeps the ones that start or end a thought', () => {
    expect(meantLines('3. EMAIL\nSCHOOLS (as many\nas possible)\n(i use inkbound, it emails\nhundreds of coaches weekly for me)')).toEqual([
      '3. EMAIL SCHOOLS',
      '(as many as possible)',
      '(i use inkbound, it emails hundreds of coaches weekly for me)',
    ]);
    expect(meantLines("4. Give inkbound a try\nso the emailing\nisn't on you")).toEqual(["4. Give inkbound a try so the emailing isn't on you"]);
    expect(meantLines('No offers yet\nHere is why')).toEqual(['No offers yet', 'Here is why']);
    expect(meantLines('Stop.\nread this first')).toEqual(['Stop.', 'read this first']);
  });
  it('gives an aside in brackets its own line', () => {
    expect(meantLines('2. GET YOUR GRADES\nUP (scholarships)')).toEqual(['2. GET YOUR GRADES UP', '(scholarships)']);
  });
});

describe('fitLabel', () => {
  const cases = [
    '3. EMAIL\nSCHOOLS (as many\nas possible)\n(i use inkbound, it emails\nhundreds of coaches weekly for me)',
    'HOW TO PLAY COLLEGE SOCCER IN USA',
    'POV: you emailed 200 coaches and 14 replied in the first week of sending',
    "4. Give inkbound a try\nso the emailing\nisn't on you",
  ];
  it('keeps every word and every line inside the box', () => {
    for (const label of cases) {
      const f = fitLabel(label);
      expect(f.text.replace(/\s+/g, ' ')).toBe(label.replace(/\s+/g, ' '));
      for (const line of f.text.split('\n')) expect(classicWidth(line) * f.size).toBeLessThanOrEqual(3 * f.w);
      expect(f.text.split('\n').length).toBeLessThanOrEqual(5);
    }
  });
  it('breaks one run of words into even lines, never one stray word', () => {
    expect(fitLabel("4. Give inkbound a try so the emailing isn't on you").text).toBe("4. Give inkbound a\ntry so the emailing\nisn't on you");
    expect(fitLabel('Short one')).toMatchObject({ text: 'Short one', size: 26, w: 88 });
  });
});
