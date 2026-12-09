// Rolling spans and day by day series for the Analytics pane: the last 7, 30
// or 90 days, or everything. Each metric (views, revenue, sign ups,
// creator pay) reads the same buckets, so the big chart, the small lines in
// the metric tabs and the totals always agree. Pure functions.
import type { AnalyticsDay } from '../../../../lib/analytics-api';
import { addDays, dayKey, fmt, fmtRange, sales, shortDate, today, type SalesView } from '../../../../lib/v2-format';
import type { V2Post } from '../../../../lib/v2-posts';
import { color } from '../../../../theme/v2';

export type Span = '7d' | '30d' | '90d' | 'all';

export const SPANS: readonly { key: Span; label: string }[] = [
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: '90d', label: '90D' },
  { key: 'all', label: 'All' },
];

const SPAN_DAYS: Record<Exclude<Span, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};
/** Past this many days a point is a week, so the line stays readable. */
const DAILY_MAX = 120;

export type Bucket = {
  /** Inclusive start, exclusive end. */
  from: Date;
  to: Date;
  /** "Nov 22" for a day, "Nov 16 to 22" for a week. */
  label: string;
  views: number;
  /** The part of views gained on Instagram; TikTok is the rest. */
  igViews: number;
  signups: number;
  revenueCents: number;
  posts: number;
  spentCents: number;
};

export type Window = {
  from: Date;
  /** Exclusive: tomorrow. */
  to: Date;
  /** Start of the span of the same length just before, or null for all time. */
  prevFrom: Date | null;
};

export function windowFor(span: Span, since: Date, now = today()): Window {
  const to = addDays(now, 1);
  if (span === 'all') {
    const week = addDays(now, -6);
    return { from: since < week ? since : week, to, prevFrom: null };
  }
  const n = SPAN_DAYS[span];
  const from = addDays(to, -n);
  return { from, to, prevFrom: addDays(from, -n) };
}

/** One bucket per day in [from, to), or per week (ending on the last day) when the span is long. */
export function bucketsFor(from: Date, to: Date, days: AnalyticsDay[], posts: V2Post[]): Bucket[] {
  const byDay = new Map<
    string,
    {
      views: number;
      igViews: number;
      signups: number;
      revenueCents: number;
      posts: number;
      spentCents: number;
    }
  >();
  const at = (key: string) => {
    let d = byDay.get(key);
    if (!d) {
      d = {
        views: 0,
        igViews: 0,
        signups: 0,
        revenueCents: 0,
        posts: 0,
        spentCents: 0,
      };
      byDay.set(key, d);
    }
    return d;
  };
  for (const d of days) {
    const b = at(d.day);
    b.views += d.views;
    b.igViews += Math.min(d.views, d.instagramViews ?? 0);
    b.signups += d.signups;
    b.revenueCents += d.salesCents;
  }
  for (const p of posts) {
    const b = at(dayKey(p.date));
    b.posts += 1;
    b.spentCents += p.earnedCents;
  }

  const total = Math.max(1, Math.round((to.getTime() - from.getTime()) / 864e5));
  const step = total > DAILY_MAX ? 7 : 1;
  const out: Bucket[] = [];
  // Walk back from the end so the last bucket always ends today.
  for (let end = new Date(to); end > from; end = addDays(end, -step)) {
    const start = addDays(end, -step) < from ? new Date(from) : addDays(end, -step);
    const b: Bucket = {
      from: start,
      to: end,
      label: step === 1 ? shortDate(start) : fmtRange(start, addDays(end, -1)),
      views: 0,
      igViews: 0,
      signups: 0,
      revenueCents: 0,
      posts: 0,
      spentCents: 0,
    };
    for (let d = new Date(start); d < end; d = addDays(d, 1)) {
      const v = byDay.get(dayKey(d));
      if (!v) continue;
      b.views += v.views;
      b.igViews += v.igViews;
      b.signups += v.signups;
      b.revenueCents += v.revenueCents;
      b.posts += v.posts;
      b.spentCents += v.spentCents;
    }
    out.push(b);
  }
  return out.reverse();
}

export type MetricKey = 'views' | 'revenue' | 'signups' | 'spent' | 'posts' | 'perPost' | 'cpm';

export type Metric = {
  key: MetricKey;
  label: string;
  /** Line color and the tint behind the selected tab. */
  color: string;
  tint: string;
  of: (b: Bucket) => number;
  format: (n: number) => string;
  /** A rate (pay a post, pay per 1k views) is worked out from the span's totals, never added up bucket by bucket. */
  total?: (buckets: Bucket[]) => number;
};

/** Dollars, with cents under $100 when there are any: a post at $7.50 reads $7.50, not $8. */
export function money(cents: number): string {
  const c = Math.max(0, Math.round(cents));
  if (c < 10000 && c % 100 !== 0) return `$${(c / 100).toFixed(2)}`;
  return sales(c);
}

const add = (buckets: Bucket[], of: (b: Bucket) => number) => buckets.reduce((n, b) => n + of(b), 0);

const METRICS: Record<MetricKey, Metric> = {
  views: {
    key: 'views',
    label: 'Views',
    color: color.blue,
    tint: color.blueTint,
    of: (b) => b.views,
    format: fmt,
  },
  revenue: {
    key: 'revenue',
    label: 'Revenue',
    color: color.green,
    tint: color.greenTint,
    of: (b) => b.revenueCents,
    format: sales,
  },
  signups: {
    key: 'signups',
    label: 'Sign ups',
    color: color.purple,
    tint: color.purpleTint,
    of: (b) => b.signups,
    format: fmt,
  },
  spent: {
    key: 'spent',
    label: 'Paid out',
    color: color.pink,
    tint: color.pinkTint,
    of: (b) => b.spentCents,
    format: money,
  },
  posts: {
    key: 'posts',
    label: 'Posts',
    color: color.blue,
    tint: color.blueTint,
    of: (b) => b.posts,
    format: fmt,
  },
  perPost: {
    key: 'perPost',
    label: 'Per post',
    color: color.amber,
    tint: color.amberTint,
    of: (b) => (b.posts > 0 ? b.spentCents / b.posts : 0),
    format: money,
    total: (bs) => {
      const n = add(bs, (b) => b.posts);
      return n > 0 ? add(bs, (b) => b.spentCents) / n : 0;
    },
  },
  cpm: {
    key: 'cpm',
    label: 'Per 1k views',
    color: color.purple,
    tint: color.purpleTint,
    of: (b) => (b.views > 0 ? (b.spentCents * 1000) / b.views : 0),
    format: money,
    total: (bs) => {
      const v = add(bs, (b) => b.views);
      return v > 0 ? (add(bs, (b) => b.spentCents) * 1000) / v : 0;
    },
  },
};

/** Analytics > Budget: what the creator program costs, and what each post and view costs. */
export const BUDGET_METRICS: Metric[] = [METRICS.spent, METRICS.posts, METRICS.perPost, METRICS.cpm];

/** Views on one platform: the same tab, wearing that platform's color. */
const PLATFORM_VIEWS: Record<'tt' | 'ig', Metric> = {
  tt: {
    ...METRICS.views,
    color: color.ink,
    tint: color.grey2,
    of: (b) => b.views - b.igViews,
  },
  ig: {
    ...METRICS.views,
    color: color.pink,
    tint: color.pinkTint,
    of: (b) => b.igViews,
  },
};

/** The numbers on top, in order: views (all, or one platform), revenue and sign ups for those who may see them; creator pay fills in when one is hidden. */
export function metricsFor(view: SalesView & { spend?: boolean }, platform: 'all' | 'tt' | 'ig' = 'all', max = 3): Metric[] {
  const keys: MetricKey[] = ['views'];
  if (view.sales) keys.push('revenue');
  if (view.signups) keys.push('signups');
  if (view.spend) keys.push('spent');
  // The full Analytics tab has room for a fourth: how many posts went live.
  if (max > 3) keys.push('posts');
  return keys.slice(0, max).map((k) => (k === 'views' && platform !== 'all' ? PLATFORM_VIEWS[platform] : METRICS[k]));
}

export function sumOf(buckets: Bucket[], m: Metric): number {
  return m.total ? m.total(buckets) : add(buckets, m.of);
}

/** Percent change against the span before, or null with no base to compare. */
export function changeOf(now: number, before: number | null): number | null {
  if (before == null || before <= 0 || now === before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? null : pct;
}

/** Axis top and ticks on round numbers: 0, then two to four even steps that clear the peak. */
export function niceTicks(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow);
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
}
