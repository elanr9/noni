import { describe, expect, it } from 'vitest';

import {
  clipIndexAt,
  clockAt,
  clockMs,
  holdClock,
  LAG_MAX_MS,
  LAG_MIN_MS,
  nextLag,
  releaseClock,
  slewClock,
  SLEW_SHARE,
  slotPlan,
  sourceSeconds,
  timelineMs,
  waitingClip,
  type Job,
} from './transport';

const job = (id: string, startMs: number, endMs: number, inMs: number, speed = 1): Job => ({
  take: { id, uri: `file:///${id}.mov` },
  seg: { startMs, endMs, inMs, speed, muted: false },
});

describe('source and timeline time', () => {
  it('are inverses inside a clip', () => {
    const seg = job('a', 4000, 8000, 12000, 2).seg;
    expect(sourceSeconds(seg, 5000)).toBe(14);
    expect(timelineMs(seg, 14)).toBe(5000);
  });
  it('a player ahead of its clip reads ahead, not clamped', () => {
    const seg = job('a', 4000, 8000, 1000).seg;
    expect(timelineMs(seg, 8.7)).toBe(11700);
  });
});

describe('clipIndexAt', () => {
  const spans = [
    { startMs: 0, endMs: 4000 },
    { startMs: 4000, endMs: 8000 },
  ];
  it('finds the clip and gives a cut to the clip it starts', () => {
    expect(clipIndexAt(spans, 3999)).toBe(0);
    expect(clipIndexAt(spans, 4000)).toBe(1);
    expect(clipIndexAt(spans, 8000)).toBe(1);
    expect(clipIndexAt([], 10)).toBe(-1);
  });
});

describe('slotPlan', () => {
  it('alternates players at a real cut and keeps one through a clean split', () => {
    const jobs = [job('a', 0, 1000, 0), job('a', 1000, 2000, 1000), job('a', 2000, 3000, 5000), null, job('b', 4000, 5000, 0)];
    expect(slotPlan(jobs)).toEqual([0, 0, 1, null, 0]);
  });
});

describe('waitingClip', () => {
  const plan: (0 | 1 | null)[] = [0, 1, 0];
  const spans = [
    { startMs: 0, endMs: 4000 },
    { startMs: 4000, endMs: 8000 },
    { startMs: 8000, endMs: 12000 },
  ];
  it('playing, holds the next clip', () => {
    expect(waitingClip(plan, spans, 1, 4100, true)).toBe(2);
    expect(waitingClip(plan, spans, 2, 9000, true)).toBe(-1);
  });
  it('paused, holds the nearer neighbour', () => {
    expect(waitingClip(plan, spans, 1, 4100, false)).toBe(0);
    expect(waitingClip(plan, spans, 1, 7900, false)).toBe(2);
    expect(waitingClip(plan, spans, 0, 100, false)).toBe(1);
  });
});

describe('the clock', () => {
  it('runs in real time, stands still when held and carries on from there', () => {
    const c = clockAt(1000, 50);
    expect(clockMs(c, 150)).toBe(1100);
    holdClock(c, 150);
    expect(clockMs(c, 900)).toBe(1100);
    releaseClock(c, 900);
    expect(clockMs(c, 1000)).toBe(1200);
  });
  it('never jumps or runs backwards however wrong the picture is', () => {
    const c = clockAt(0, 0);
    let last = 0;
    for (let now = 16; now <= 1600; now += 16) {
      // The 3.7 second runaway from the recording: the picture claims to be far ahead, then far behind.
      slewClock(c, now < 800 ? 3700 : -3700, 16);
      const ms = clockMs(c, now);
      expect(ms).toBeGreaterThan(last);
      expect(ms - last).toBeLessThanOrEqual(16 * (1 + SLEW_SHARE) + 1e-6);
      expect(ms - last).toBeGreaterThanOrEqual(16 * (1 - SLEW_SHARE) - 1e-6);
      last = ms;
    }
  });
  it('closes a small gap', () => {
    const c = clockAt(0, 0);
    let pictureLead = 60;
    for (let now = 16; now <= 2000; now += 16) {
      const before = c.baseMs;
      slewClock(c, pictureLead, 16);
      pictureLead -= c.baseMs - before;
    }
    expect(Math.abs(pictureLead)).toBeLessThan(1);
  });
});

describe('nextLag', () => {
  it('starts earlier after a late start and later after an early one, inside its limits', () => {
    expect(nextLag(90, 0)).toBeGreaterThan(90);
    expect(nextLag(90, 40)).toBeLessThan(90);
    expect(nextLag(340, 0)).toBe(LAG_MAX_MS);
    expect(nextLag(30, 500)).toBe(LAG_MIN_MS);
  });
});
