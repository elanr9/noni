// Fake view watch: reads a post's view history and says whether the views
// look bought. Pure, so it is tested without a database.
//
// People who watch a video also like, comment, share and save it. Bought
// views do not, and they tend to land in one block, often on a post that had
// already gone quiet. Three checks, any one raises a flag:
//
//   no_engagement    a lot of views in about a day with almost nobody reacting
//   late_spike       a post that had gone flat for days suddenly jumps
//   far_above_usual  far more views than this creator's other posts, and
//                    almost nobody reacting
//
// A real viral post passes all three: its likes grow with its views, and it
// takes off in its first days.

export type Reading = {
  /** When it was read, ms since epoch. */
  at: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  /** Null when the platform does not report saves. */
  saves: number | null;
};

export type ViewFlagReason = 'no_engagement' | 'late_spike' | 'far_above_usual';

export type ViewVerdict = {
  reason: ViewFlagReason;
  /** Views on the post now. */
  views: number;
  /** Views gained in the window. */
  gained: number;
  /** How long the window is, whole hours, at least 1. */
  hours: number;
  /** Likes, comments, shares and saves gained in the window. */
  engaged: number;
  /** Likes on the post now. */
  likes: number;
  /** What this creator's other posts usually get; only for far_above_usual. */
  usual: number | null;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Posts under this many views are never looked at. */
export const WATCH_MIN_VIEWS = 3_000;

export const RULES = {
  /** The window a spike is measured over. Past days keep one reading each, so it can run to two days. */
  windowMs: DAY,
  /** no_engagement: at least this many views gained in the window... */
  spikeViews: 5_000,
  /** ...with fewer reactions than this share of them. Real posts sit at 1% to 10%. */
  spikeEngagement: 0.005,
  /** late_spike: the post has been live at least this long... */
  lateAfterMs: 5 * DAY,
  /** ...and in the days before the window it grew by no more than this share (or 200 views)... */
  flatDaysMs: 3 * DAY,
  flatGrowth: 0.05,
  flatViews: 200,
  /** ...then gained this many views, at least doubling... */
  lateViews: 5_000,
  /** ...with reactions under this share, or whatever the reactions when it grew this many times over. */
  lateEngagement: 0.02,
  lateTimes: 10,
  lateTimesViews: 10_000,
  /** far_above_usual: at least this many views, this many times the creator's usual post... */
  usualViews: 10_000,
  usualTimes: 25,
  usualFloor: 200,
  /** ...from at least this many other posts, with reactions on the whole post under this share. */
  usualPosts: 3,
  usualEngagement: 0.01,
} as const;

function reactions(r: Pick<Reading, 'likes' | 'comments' | 'shares' | 'saves'>): number {
  return r.likes + r.comments + r.shares + (r.saves ?? 0);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export type WatchInput = {
  /** Every reading on record for the post, any order. */
  readings: Reading[];
  /** When the post went live, ms; null when unknown. */
  liveSince: number | null;
  /** Views on each of the same creator's other posts that have been live a few days. */
  otherPosts?: number[];
  /**
   * False when this platform has never reported a like for any post: then
   * "nobody reacted" means nothing and only late_spike's size test is used.
   */
  reactionsReported?: boolean;
  /** Only readings after this count: set when an earlier flag was settled as real. */
  since?: number | null;
};

export function judgeViews(input: WatchInput): ViewVerdict | null {
  const readings = input.readings
    .filter((r) => Number.isFinite(r.at) && Number.isFinite(r.views))
    .sort((a, b) => a.at - b.at);
  const latest = readings.at(-1);
  if (!latest || latest.views < WATCH_MIN_VIEWS) return null;
  if (input.since != null && latest.at <= input.since) return null;
  const reported = input.reactionsReported !== false;

  // Where the window starts: the last reading a full window back. A post
  // younger than that starts from nothing at the time it went live. After a
  // flag settled as real, nothing before that moment counts again.
  const cutoff = latest.at - RULES.windowMs;
  let base: Reading | null = null;
  for (const r of readings) {
    if (r.at <= cutoff) base = r;
    else break;
  }
  if (input.since != null) {
    const floor = readings.filter((r) => r.at <= input.since!).at(-1) ?? null;
    if (floor && (!base || floor.at > base.at)) base = floor;
  }
  const first = readings[0];
  const born = Math.min(input.liveSince ?? first.at, first.at);
  const start: Reading = base ?? { at: born, views: 0, likes: 0, comments: 0, shares: 0, saves: 0 };

  const gained = latest.views - start.views;
  const engaged = Math.max(0, reactions(latest) - reactions(start));
  const hours = Math.max(1, Math.round((latest.at - start.at) / HOUR));
  const rate = gained > 0 ? engaged / gained : 1;
  const verdict = (reason: ViewFlagReason, usual: number | null = null): ViewVerdict => ({
    reason,
    views: latest.views,
    gained,
    hours,
    engaged,
    likes: latest.likes,
    usual,
  });

  // A dead post that jumps. Checked first: it is the clearest sign.
  if (base && latest.at - born >= RULES.lateAfterMs && gained >= RULES.lateViews && gained >= base.views) {
    const before = readings.filter((r) => r.at <= base!.at && r.at >= base!.at - RULES.flatDaysMs);
    const earliest = before[0];
    const quiet =
      earliest !== undefined &&
      base.at - earliest.at >= DAY &&
      base.views - earliest.views <= Math.max(RULES.flatViews, base.views * RULES.flatGrowth);
    if (quiet) {
      const huge = gained >= RULES.lateTimesViews && gained >= Math.max(base.views, 1) * RULES.lateTimes;
      if (huge || (reported && rate < RULES.lateEngagement)) return verdict('late_spike');
    }
  }

  if (!reported) return null;

  if (gained >= RULES.spikeViews && rate < RULES.spikeEngagement) return verdict('no_engagement');

  const others = (input.otherPosts ?? []).filter((v) => Number.isFinite(v));
  if (latest.views >= RULES.usualViews && others.length >= RULES.usualPosts && input.since == null) {
    const usual = Math.round(median(others));
    const whole = reactions(latest) / latest.views;
    if (latest.views >= Math.max(usual, RULES.usualFloor) * RULES.usualTimes && whole < RULES.usualEngagement) {
      return verdict('far_above_usual', usual);
    }
  }
  return null;
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}m`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return String(n);
}

function span(hours: number): string {
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

/** "12.4k views in 3 hours" for the push and the email. */
export function gainedLine(v: Pick<ViewVerdict, 'gained' | 'hours'>): string {
  return `${compact(v.gained)} views in ${span(v.hours)}`;
}
