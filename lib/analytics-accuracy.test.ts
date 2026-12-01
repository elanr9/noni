// The Analytics tab against a known set of view readings: what each post
// really gained each day is written out by hand below, and every figure the
// screen shows (the day feed, the totals, the platform split, the ranked top
// posts) has to come back to exactly that.
import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('../theme/v2', () => ({ color: new Proxy({}, { get: () => '#000' }) }));

import { buildCompanyAnalytics, type AnalyticsRows, type PostRow } from './analytics-api';
import { gainedBetween, firstDate } from '../components/admin/v2/analytics/periods';
import { bucketsFor, metricsFor, sumOf, windowFor } from '../components/admin/v2/analytics/series';
import { parseDayKey } from './v2-format';
import type { V2Post } from './v2-posts';

const COMPANY = 'co';
const NOW = new Date(2026, 10, 30, 15, 0);

const at = (day: string, hour: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour).toISOString();
};

type Reading = [day: string, hour: number, views: number];

function row(id: string, assignment: string, platform: 'tiktok' | 'instagram', creator: string, posted: [string, number] | null, readings: Reading[], over: Partial<PostRow> = {}): PostRow {
  return {
    id,
    platform,
    post_url: `https://example.com/${id}`,
    posted_at: posted ? at(posted[0], posted[1]) : null,
    status: 'posted',
    assignment_id: assignment,
    task_id: null,
    assignments: { company_id: COMPANY, creator_id: creator, brief_id: null, library_brief_id: null, briefs: { title: assignment, format: 'video' }, profiles: { full_name: creator } },
    content_tasks: null,
    // Out of order on purpose: the database promises no order.
    post_metrics: readings
      .map(([d, h, views]) => ({ views, likes: 0, saves: null, comments: 0, shares: 0, fetched_at: at(d, h) }))
      .reverse(),
    ...over,
  };
}

const rows: PostRow[] = [
  // A: both platforms, read hourly on its first day, steady after.
  row('a-tt', 'A', 'tiktok', 'maya', ['2026-11-24', 9], [['2026-11-24', 10, 100], ['2026-11-24', 20, 900], ['2026-11-25', 12, 1500], ['2026-11-26', 12, 1600]]),
  row('a-ig', 'A', 'instagram', 'maya', ['2026-11-24', 9], [['2026-11-24', 10, 50], ['2026-11-25', 12, 300], ['2026-11-26', 12, 320]]),
  // B: an old post that takes off on Nov 28. One reading dips (the platform
  // under-reported) and the last reading is the dip.
  row('b-tt', 'B', 'tiktok', 'jacob', ['2026-09-02', 14], [['2026-09-02', 20, 200], ['2026-09-03', 8, 260], ['2026-11-28', 9, 5260], ['2026-11-28', 21, 20260], ['2026-11-29', 8, 22000], ['2026-11-30', 8, 21000]]),
  // C: posted today, Instagram only.
  row('c-ig', 'C', 'instagram', 'maya', ['2026-11-30', 7], [['2026-11-30', 8, 40], ['2026-11-30', 14, 700]]),
  // D: live, never read yet.
  row('d-tt', 'D', 'tiktok', 'jacob', ['2026-11-30', 13], []),
  // Never count: still going out, failed, and another company's post.
  row('e-tt', 'E', 'tiktok', 'maya', null, [['2026-11-30', 8, 999]], { status: 'pending' }),
  row('f-tt', 'F', 'tiktok', 'maya', ['2026-11-29', 9], [['2026-11-29', 10, 5000]], {
    assignments: { company_id: 'other', creator_id: 'x', brief_id: null, library_brief_id: null, briefs: { title: 'F', format: 'video' }, profiles: { full_name: 'x' } },
  }),
];

/** Views really gained per day, per post, [all, on Instagram], worked out by hand from the readings. */
const TRUTH: Record<string, Record<string, [number, number]>> = {
  A: { '2026-11-24': [950, 50], '2026-11-25': [850, 250], '2026-11-26': [120, 20] },
  B: { '2026-09-02': [200, 0], '2026-09-03': [60, 0], '2026-11-28': [20000, 0], '2026-11-29': [1740, 0] },
  C: { '2026-11-30': [700, 700] },
  D: {},
};
const truthTotal = (id: string, ig = false) => Object.values(TRUTH[id]).reduce((n, v) => n + v[ig ? 1 : 0], 0);
const truthDay = (day: string, ig = false) => Object.values(TRUTH).reduce((n, days) => n + (days[day]?.[ig ? 1 : 0] ?? 0), 0);

const raw: AnalyticsRows = { postRows: rows, conversionRows: [], ledgerRows: [], payouts: [], campaigns: [], salesConnected: false, signupTracking: false };
const analytics = buildCompanyAnalytics(COMPANY, raw, NOW);
const byId = new Map(analytics.posts.map((p) => [p.id, p]));

/** The posts as the screens hold them. */
const posts: V2Post[] = analytics.posts.map((p) => ({
  id: p.id, assignmentId: p.assignmentId, briefId: null, libraryBriefId: null, title: p.title, creatorId: p.creatorId, creatorName: p.creatorName, state: 'Posted',
  date: parseDayKey(p.day), format: 'Reel', type: null, views: p.views, tiktok: p.tiktok, instagram: p.instagram, postUrl: p.postUrl, signups: 0, salesCents: 0, earnedCents: 0,
  daily: p.daily, mediaPath: null, mediaFormat: 'video',
}));
const today = new Date(2026, 10, 30);

describe('analytics accuracy', () => {
  it('counts only this company’s live posts', () => {
    expect([...byId.keys()].sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('gives each post the most each platform has shown, never a dipped reading', () => {
    for (const id of ['A', 'B', 'C', 'D']) {
      const p = byId.get(id)!;
      expect(p.views, id).toBe(truthTotal(id));
      expect(p.instagram.views, id).toBe(truthTotal(id, true));
      expect(p.tiktok.views, id).toBe(truthTotal(id) - truthTotal(id, true));
    }
    expect(byId.get('B')!.views).toBe(22000);
  });

  it('puts every view on the day it was gained', () => {
    for (const d of analytics.days) {
      expect(d.views, d.day).toBe(truthDay(d.day));
      expect(d.instagramViews, d.day).toBe(truthDay(d.day, true));
    }
    for (const id of Object.keys(TRUTH)) for (const day of Object.keys(TRUTH[id])) expect(analytics.days.some((d) => d.day === day), day).toBe(true);
    expect(analytics.days.at(-1)!.day).toBe('2026-11-30');
  });

  it('adds up: every day together is every post together', () => {
    const days = analytics.days.reduce((n, d) => n + d.views, 0);
    expect(days).toBe(analytics.posts.reduce((n, p) => n + p.views, 0));
    expect(days).toBe(analytics.totals.views);
    expect(days).toBe(950 + 850 + 120 + 22000 + 700);
    for (const p of analytics.posts) expect(Object.values(p.daily ?? {}).reduce((n, d) => n + d.views, 0), p.id).toBe(p.views);
  });

  it('shows the same total on the chart, the platform split and the posts, in every span', () => {
    const since = firstDate(analytics.days, posts, today);
    const [views] = metricsFor({ sales: false });
    const [tt] = metricsFor({ sales: false }, 'tt');
    const [ig] = metricsFor({ sales: false }, 'ig');
    const expected = { '7d': 950 + 850 + 120 + 21740 + 700, '30d': 950 + 850 + 120 + 21740 + 700, '90d': 950 + 850 + 120 + 22000 + 700, all: 950 + 850 + 120 + 22000 + 700 } as const;
    for (const span of ['7d', '30d', '90d', 'all'] as const) {
      const win = windowFor(span, since, today);
      const buckets = bucketsFor(win.from, win.to, analytics.days, posts);
      const total = sumOf(buckets, views);
      expect(total, span).toBe(expected[span]);
      expect(sumOf(buckets, tt) + sumOf(buckets, ig), span).toBe(total);
      expect(posts.reduce((n, p) => n + gainedBetween(p, win.from, win.to).views, 0), span).toBe(total);
      expect(posts.reduce((n, p) => n + gainedBetween(p, win.from, win.to, 'ig').views, 0), span).toBe(sumOf(buckets, ig));
    }
  });

  it('ranks top posts by what they gained in the span or on the picked day', () => {
    const rank = (from: Date, to: Date, platform: 'all' | 'tt' | 'ig' = 'all') =>
      posts
        .map((p) => ({ id: p.id, views: gainedBetween(p, from, to, platform).views }))
        .filter((r) => r.views > 0)
        .sort((a, b) => b.views - a.views);
    const day = (d: number) => [new Date(2026, 10, d), new Date(2026, 10, d + 1)] as const;
    // The old post leads on the day it took off, and is absent on a day it gained nothing.
    expect(rank(...day(28))).toEqual([{ id: 'B', views: 20000 }]);
    expect(rank(...day(24))).toEqual([{ id: 'A', views: 950 }]);
    expect(rank(...day(30))).toEqual([{ id: 'C', views: 700 }]);
    const week = windowFor('7d', new Date(2026, 8, 2), today);
    expect(rank(week.from, week.to)).toEqual([{ id: 'B', views: 21740 }, { id: 'A', views: 1920 }, { id: 'C', views: 700 }]);
    expect(rank(week.from, week.to, 'ig')).toEqual([{ id: 'C', views: 700 }, { id: 'A', views: 320 }]);
  });
});
