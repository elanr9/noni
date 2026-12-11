import { describe, expect, it } from 'vitest';

import { dayWords, nextPostDay, sendDay, windowClosed } from './post-window';

// 2026-12-11 is a Friday. New York is UTC-5 in December.
const at = (iso: string) => new Date(iso);
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('posting window', () => {
  it('is open until two minutes before 9pm New York', () => {
    expect(windowClosed(at('2026-12-11T20:00:00-05:00'))).toBe(false);
    expect(windowClosed(at('2026-12-11T20:57:00-05:00'))).toBe(false);
    expect(windowClosed(at('2026-12-11T20:58:00-05:00'))).toBe(true);
    expect(windowClosed(at('2026-12-11T23:30:00-05:00'))).toBe(true);
    expect(windowClosed(at('2026-12-11T08:00:00-05:00'))).toBe(false);
  });

  it('skips days the campaign does not post on', () => {
    const sat = new Date(2026, 11, 12);
    expect(key(nextPostDay(sat, [1, 2, 3, 4, 5]))).toBe('2026-12-14');
    expect(key(nextPostDay(sat, null))).toBe('2026-12-12');
    expect(key(nextPostDay(new Date(2026, 11, 14), [1, 2, 3, 4, 5]))).toBe('2026-12-14');
  });

  it('says tomorrow, then the weekday', () => {
    const now = new Date(2026, 11, 11);
    expect(dayWords(now, now)).toBeNull();
    expect(dayWords(new Date(2026, 11, 12), now)).toBe('tomorrow');
    expect(dayWords(new Date(2026, 11, 14), now)).toBe('on Monday');
  });

  it('never answers a day before today', () => {
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    expect(sendDay(null, now).getTime()).toBeGreaterThanOrEqual(midnight.getTime());
  });
});
