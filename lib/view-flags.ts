/**
 * Fake view flags (migration 261). The server watches every post's views and
 * flags the ones that look bought; a manager checks the post and settles the
 * flag as real or fake. A flag never changes pay.
 */
import { supabase } from './supabase';

export type ViewFlagReason = 'no_engagement' | 'late_spike' | 'far_above_usual';

export type ViewFlag = {
  id: string;
  post_id: string;
  assignment_id: string | null;
  creator_id: string | null;
  creator_name: string;
  post_title: string | null;
  post_url: string | null;
  platform: string | null;
  reason: ViewFlagReason;
  /** Views on the post when it was flagged. */
  views: number;
  /** Views gained in the window. */
  gained: number;
  window_hours: number;
  /** Likes, comments, shares and saves gained in the window. */
  engaged: number;
  likes: number;
  /** What the creator's other posts usually get; only for far_above_usual. */
  usual_views: number | null;
  status: 'open' | 'real' | 'fake';
  created_at: string;
  resolved_at: string | null;
};

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
// These functions are newer than the generated types.
const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;

/** The company's open flags, newest first. */
export async function listViewFlags(companyId: string): Promise<ViewFlag[]> {
  const { data, error } = await rpc('view_flags_feed', { p_company: companyId, p_open_only: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ViewFlag[]).map((f) => ({
    ...f,
    views: Number(f.views),
    gained: Number(f.gained),
    engaged: Number(f.engaged),
    likes: Number(f.likes),
    usual_views: f.usual_views === null ? null : Number(f.usual_views),
  }));
}

export async function resolveViewFlag(flagId: string, status: 'real' | 'fake'): Promise<void> {
  const { error } = await rpc('resolve_view_flag', { p_flag: flagId, p_status: status });
  if (error) throw new Error(error.message);
}

/** 12400 to "12.4k". */
export function compactViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}m`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return String(n);
}

/** "3 hours", "2 days". */
export function flagSpan(hours: number): string {
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

/** "12k views in 3 hours". */
export function flagLine(f: Pick<ViewFlag, 'gained' | 'window_hours'>): string {
  return `${compactViews(f.gained)} views in ${flagSpan(f.window_hours)}`;
}

/** Why it was flagged, in a few words. */
export function flagReason(f: Pick<ViewFlag, 'reason' | 'usual_views'>): string {
  if (f.reason === 'late_spike') return 'Jumped after days of no views';
  if (f.reason === 'far_above_usual') return f.usual_views ? `Usual post gets ${compactViews(f.usual_views)}` : 'Far above their usual post';
  return 'Almost no likes or comments';
}
