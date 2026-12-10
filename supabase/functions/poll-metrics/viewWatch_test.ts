import { assertEquals } from 'jsr:@std/assert@1';

import { gainedLine, judgeViews, type Reading } from './viewWatch.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 9, 18);

/** A reading `hoursAgo` back; reactions default to a healthy 6% of views. */
function r(hoursAgo: number, views: number, likes = Math.round(views * 0.05), rest = Math.round(views * 0.01)): Reading {
  return { at: NOW - hoursAgo * HOUR, views, likes, comments: rest, shares: 0, saves: null };
}

Deno.test('a small post is never flagged', () => {
  assertEquals(judgeViews({ readings: [r(30, 100, 0, 0), r(0, 2_900, 0, 0)], liveSince: NOW - 2 * DAY }), null);
});

Deno.test('a real viral post, likes growing with views, passes', () => {
  const readings = [r(30, 800), r(20, 6_000), r(10, 40_000), r(0, 120_000)];
  assertEquals(judgeViews({ readings, liveSince: NOW - 31 * HOUR, otherPosts: [900, 1_200, 700] }), null);
});

Deno.test('a day of views with almost no reactions is flagged', () => {
  const readings = [r(30, 400, 20, 4), r(3, 900, 40, 6), r(0, 13_300, 43, 6)];
  const v = judgeViews({ readings, liveSince: NOW - 2 * DAY });
  assertEquals(v?.reason, 'no_engagement');
  assertEquals(v?.gained, 12_900);
  assertEquals(v?.engaged, 25);
  assertEquals(v?.hours, 30);
});

Deno.test('a brand new post counts from the moment it went live', () => {
  const v = judgeViews({ readings: [r(1, 200, 5, 0), r(0, 9_000, 6, 0)], liveSince: NOW - 4 * HOUR });
  assertEquals(v?.reason, 'no_engagement');
  assertEquals(v?.gained, 9_000);
  assertEquals(v?.hours, 4);
});

Deno.test('a platform that never reports likes is not judged on reactions', () => {
  const readings = [r(30, 400, 0, 0), r(0, 13_300, 0, 0)];
  assertEquals(judgeViews({ readings, liveSince: NOW - 2 * DAY, reactionsReported: false }), null);
});

Deno.test('a post flat for days that suddenly doubles with few reactions is a late spike', () => {
  const readings = [r(240, 2_900), r(120, 3_000), r(96, 3_010), r(72, 3_020), r(48, 3_030), r(26, 3_040), r(0, 9_500, 190, 30)];
  const v = judgeViews({ readings, liveSince: NOW - 12 * DAY });
  assertEquals(v?.reason, 'late_spike');
  assertEquals(v?.gained, 6_460);
});

Deno.test('a dead post that grows more than ten times over is flagged whatever the likes', () => {
  const readings = [r(200, 500), r(96, 600), r(72, 605), r(48, 610), r(26, 612), r(0, 40_000)];
  assertEquals(judgeViews({ readings, liveSince: NOW - 10 * DAY, reactionsReported: false })?.reason, 'late_spike');
});

Deno.test('a post picked up again by real people after going quiet passes', () => {
  const readings = [r(240, 2_900), r(96, 3_010), r(72, 3_020), r(48, 3_030), r(26, 3_040), r(0, 9_500)];
  assertEquals(judgeViews({ readings, liveSince: NOW - 12 * DAY }), null);
});

Deno.test('slow drip far above the creator\'s usual with no reactions is flagged', () => {
  const readings = [r(96, 3_000, 10, 0), r(72, 6_500, 14, 0), r(48, 10_000, 30, 1), r(25, 14_000, 60, 2), r(0, 18_500, 120, 4)];
  const v = judgeViews({ readings, liveSince: NOW - 5 * DAY, otherPosts: [300, 450, 280, 610] });
  assertEquals(v?.reason, 'far_above_usual');
  assertEquals(v?.usual, 375);
});

Deno.test('too few other posts to know what is usual', () => {
  const readings = [r(96, 3_000, 10, 0), r(72, 6_500, 14, 0), r(48, 10_000, 30, 1), r(25, 14_000, 60, 2), r(0, 18_500, 120, 4)];
  assertEquals(judgeViews({ readings, liveSince: NOW - 5 * DAY, otherPosts: [300, 450] }), null);
});

Deno.test('after a flag was settled as real, only a new spike counts', () => {
  const readings = [r(30, 400, 20, 4), r(3, 900, 40, 6), r(2, 13_300, 43, 6), r(0, 13_900, 50, 6)];
  const since = NOW - 1 * HOUR;
  assertEquals(judgeViews({ readings, liveSince: NOW - 2 * DAY, since }), null);
  const again = [...readings, { ...r(-2, 30_000, 52, 6) }];
  const v = judgeViews({ readings: again, liveSince: NOW - 2 * DAY, since });
  assertEquals(v?.reason, 'no_engagement');
  assertEquals(v?.gained, 16_700);
});

Deno.test('the line that names the spike', () => {
  assertEquals(gainedLine({ gained: 12_400, hours: 3 }), '12k views in 3 hours');
  assertEquals(gainedLine({ gained: 5_400, hours: 1 }), '5.4k views in 1 hour');
  assertEquals(gainedLine({ gained: 2_000_000, hours: 72 }), '2m views in 3 days');
});
