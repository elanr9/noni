// Reading one platform's numbers out of an Upload-Post post-analytics response.

type PlatformMetrics = {
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  impressions?: number | null;
};

export function asInt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return Math.max(0, Math.floor(n));
  }
  return 0;
}

export type FetchedMetrics = {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  /** Null when the platform does not report saves; distinct from zero. */
  saves: number | null;
};

export function extractMetrics(
  body: Record<string, unknown>,
  platform: string | null,
): FetchedMetrics | null {
  const platforms = body.platforms;
  if (!platforms || typeof platforms !== 'object' || Array.isArray(platforms)) {
    return null;
  }
  const map = platforms as Record<string, unknown>;
  // A post row is one platform: never read another platform's numbers into it.
  const keys = platform ? [platform] : Object.keys(map);
  for (const key of keys) {
    const entry = map[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (row.success === false) continue;
    const metrics = (row.post_metrics ?? row.metrics) as PlatformMetrics | undefined;
    if (!metrics || typeof metrics !== 'object') continue;
    // Upload-Post leaves out what the platform did not report. No view count
    // means no reading, never a reading of zero.
    const reported = metrics.views ?? metrics.impressions;
    if (reported === null || reported === undefined || !Number.isFinite(Number(reported))) {
      continue;
    }
    const views = asInt(reported);
    return {
      views,
      likes: asInt(metrics.likes),
      comments: asInt(metrics.comments),
      shares: asInt(metrics.shares),
      saves: metrics.saves === null || metrics.saves === undefined
        ? null
        : asInt(metrics.saves),
    };
  }
  return null;
}

