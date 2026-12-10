import { expect } from 'jsr:@std/expect@1';
import { nudgeDue, nudgeFor } from './setupNudges.ts';
Deno.test('nudges at one, three and seven days, then stop', () => {
  const now = Date.parse('2026-12-10T22:00:00Z');
  const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
  expect(nudgeDue({ since: ago(23), nudges: 0 }, now)).toBeNull();
  expect(nudgeDue({ since: ago(25), nudges: 0 }, now)).toBe(0);
  expect(nudgeDue({ since: ago(25), nudges: 1 }, now)).toBeNull();
  expect(nudgeDue({ since: ago(73), nudges: 1 }, now)).toBe(1);
  expect(nudgeDue({ since: ago(169), nudges: 2 }, now)).toBe(2);
  expect(nudgeDue({ since: ago(900), nudges: 3 }, now)).toBeNull();
});
Deno.test('wording', () => {
  expect(nudgeFor('submit', 'Elan', 'Inkbound AI')).toEqual({ title: 'Elan, upload your feeds!', body: 'The last step before you start earning. Click here to upload' });
  expect(nudgeFor('profile', '', null)?.title).toBe('Finish your profile!');
  expect(nudgeFor('call', 'Jake', null)).toBeNull();
  expect(nudgeFor('made', 'Jake', 'Inkbound AI')?.body).toBe('A new TikTok and Instagram for Inkbound AI. Click here to start');
  expect(nudgeFor('nope', 'Jake', null)).toBeNull();
});
