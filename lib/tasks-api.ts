import { budgetBlocked, isBudgetError } from './budget-gate';
import { RELEVANCE_THRESHOLD } from '../supabase/functions/_shared/relevance';
import { clearDraft } from './recording-drafts';
import { recordStreakDay } from './streaks';
import { supabase } from './supabase';
import {
  type Assignment,
  assertTransition,
  type ContentTask,
  type TaskStatus,
} from './tasks';
import type { Database } from './types';

export type TrendItem = Database['public']['Tables']['trend_items']['Row'];

export type Brief = Database['public']['Tables']['briefs']['Row'];

export type AssignmentWithBrief = Assignment & { briefs: Brief };

type AssignmentUpdate = Database['public']['Tables']['assignments']['Update'];

const STREAK_COUNT_STATUSES = new Set<TaskStatus>([
  'submitted',
  'approved',
  'posted',
]);

/** Shape of assignments.metrics jsonb, written by the metrics poller. */
export type AssignmentMetrics = {
  views?: number;
  likes?: number;
  revenue_cents?: number;
};

export function parseAssignmentMetrics(
  metrics: Assignment['metrics'],
): AssignmentMetrics {
  if (metrics === null || typeof metrics !== 'object' || Array.isArray(metrics)) {
    return {};
  }
  const raw = metrics as Record<string, unknown>;
  const out: AssignmentMetrics = {};
  if (typeof raw.views === 'number') out.views = raw.views;
  if (typeof raw.likes === 'number') out.likes = raw.likes;
  if (typeof raw.revenue_cents === 'number') out.revenue_cents = raw.revenue_cents;
  return out;
}

const ASSIGNMENT_SELECT = '*, briefs:brief_id (*)';

export async function listMyAssignments(
  companyId: string,
  creatorId: string,
): Promise<AssignmentWithBrief[]> {
  const { data, error } = await supabase
    .from('assignments')
    .select(ASSIGNMENT_SELECT)
    .eq('company_id', companyId)
    .eq('creator_id', creatorId)
    .order('scheduled_date', { ascending: true })
    .order('slot_index', { ascending: true });

  if (error) throw error;
  return (data ?? []) as AssignmentWithBrief[];
}

export async function getAssignment(
  companyId: string,
  assignmentId: string,
): Promise<AssignmentWithBrief | null> {
  const { data, error } = await supabase
    .from('assignments')
    .select(ASSIGNMENT_SELECT)
    .eq('company_id', companyId)
    .eq('id', assignmentId)
    .maybeSingle();

  if (error) throw error;
  return data as AssignmentWithBrief | null;
}

/**
 * The creator's swap pool: briefs in the assignment's published campaign
 * that are not laid out on this creator's week (the shuffle remainder).
 * Never reaches into the backlog.
 */
export async function listSwapPool(
  assignment: Assignment,
): Promise<Brief[]> {
  if (assignment.campaign_id === null) return [];

  const [poolRes, mineRes] = await Promise.all([
    supabase
      .from('campaign_briefs')
      .select('brief_id, briefs:brief_id (*)')
      .eq('campaign_id', assignment.campaign_id),
    supabase
      .from('assignments')
      .select('brief_id')
      .eq('campaign_id', assignment.campaign_id)
      .eq('creator_id', assignment.creator_id),
  ]);

  if (poolRes.error) throw poolRes.error;
  if (mineRes.error) throw mineRes.error;

  const taken = new Set((mineRes.data ?? []).map((a) => a.brief_id));
  return (poolRes.data ?? [])
    .filter((row) => !taken.has(row.brief_id))
    .map((row) => row.briefs as unknown as Brief)
    // Partial publishes leave unreviewed rows in the campaign; creators
    // only ever swap onto finished briefs.
    .filter((b) => b.reviewed_at !== null && b.kill_reason === null);
}

/**
 * Swap the assignment's brief for one from the creator's pool. Content only;
 * status is untouched and the compare on 'assigned' blocks swapping work
 * that already started.
 */
export async function swapAssignmentBrief(
  assignmentId: string,
  briefId: string,
): Promise<AssignmentWithBrief> {
  const { data, error } = await supabase
    .from('assignments')
    // slides_variant was written for the old brief; applySlidesVariant only
    // checks the length, so a same length brief would show the old text.
    // vary-copy writes the new brief's variant when it has one.
    // slides_variant (migration 118) is not in the generated types yet.
    .update({ brief_id: briefId, caption: null, slides_variant: null } as unknown as AssignmentUpdate)
    .eq('id', assignmentId)
    .eq('status', 'assigned')
    .select(ASSIGNMENT_SELECT)
    .single();

  if (error) throw error;
  const updated = data as AssignmentWithBrief;

  void supabase.functions
    .invoke('vary-copy', { body: { brief_id: briefId, assignment_ids: [assignmentId] } })
    .catch(() => undefined);

  // Clips drafted against the old brief must not resume against the new
  // one; a stale draft would submit the wrong clips under this brief.
  await clearDraft(updated.company_id, assignmentId).catch(() => undefined);

  return updated;
}

export type InspirationTrend = {
  id: string;
  platform: string | null;
  source_url: string | null;
  author_handle: string | null;
  cover_url: string | null;
  views: number | null;
  why_it_works: string | null;
};

export type TaskWithTrend = ContentTask & {
  trend_items: InspirationTrend | null;
};

export type TaskWithPosts = ContentTask & {
  posts: Array<{
    id: string;
    platform: string | null;
    post_url: string | null;
    status: string | null;
    posted_at: string | null;
  }>;
};

const TREND_JOIN =
  'trend_items:inspiration_trend_id ( id, platform, source_url, author_handle, cover_url, views, why_it_works )';

export async function listMyTasks(userId: string): Promise<TaskWithTrend[]> {
  const { data, error } = await supabase
    .from('content_tasks')
    .select(`*, ${TREND_JOIN}`)
    .eq('assigned_to', userId)
    .order('due_date', { ascending: true, nullsFirst: false });

  if (error) throw error;
  return (data ?? []) as TaskWithTrend[];
}

export async function getTask(taskId: string): Promise<TaskWithTrend | null> {
  const { data, error } = await supabase
    .from('content_tasks')
    .select(`*, ${TREND_JOIN}`)
    .eq('id', taskId)
    .maybeSingle();

  if (error) throw error;
  return data as TaskWithTrend | null;
}

export async function listMyPosts(userId: string): Promise<TaskWithPosts[]> {
  const { data, error } = await supabase
    .from('content_tasks')
    .select(
      `
      *,
      posts ( id, platform, post_url, status, posted_at )
    `,
    )
    .eq('assigned_to', userId)
    .in('status', ['submitted', 'changes_requested', 'approved', 'posted'])
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as TaskWithPosts[];
}

// Creator inspiration feed: gate-passing items ordered by relevance, not raw
// views. Ungated items (scored null, scraped before the gate) stay visible.
export async function listTrends(companyId: string): Promise<TrendItem[]> {
  const { data, error } = await supabase
    .from('trend_items')
    .select('*')
    .eq('company_id', companyId)
    .or(`relevance_score.is.null,relevance_score.gte.${RELEVANCE_THRESHOLD}`)
    .order('relevance_score', { ascending: false, nullsFirst: false })
    .order('views', { ascending: false, nullsFirst: false });

  if (error) throw error;
  return data ?? [];
}

/** Thumbs on a trend. Admin labels also join the golden set (see RPC). */
export async function labelTrend(
  trendId: string,
  label: 'keep' | 'kill' | null,
  reason?: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('label_trend', {
    p_trend_id: trendId,
    p_label: label ?? undefined,
    p_reason: reason ?? undefined,
  });
  if (error) throw error;
}

/** Swap the task's content for a chosen trend. Status is untouched. */
export async function swapTaskTrend(
  taskId: string,
  trend: TrendItem,
): Promise<TaskWithTrend> {
  const patch: { brief: string | null; inspiration_trend_id: string; title?: string } = {
    brief: trend.why_it_works,
    inspiration_trend_id: trend.id,
  };
  if (trend.hook !== null) patch.title = trend.hook;

  const { data, error } = await supabase
    .from('content_tasks')
    .update(patch)
    .eq('id', taskId)
    .select(`*, ${TREND_JOIN}`)
    .single();

  if (error) throw error;
  return data as TaskWithTrend;
}

export async function transitionTask(
  taskId: string,
  from: TaskStatus,
  to: TaskStatus,
): Promise<ContentTask> {
  assertTransition(from, to);

  const { data, error } = await supabase
    .from('content_tasks')
    .update({ status: to })
    .eq('id', taskId)
    .eq('status', from)
    .select('*')
    .single();

  if (error) throw error;

  const task = data as ContentTask;
  if (
    STREAK_COUNT_STATUSES.has(to) &&
    !STREAK_COUNT_STATUSES.has(from) &&
    task.assigned_to &&
    task.company_id
  ) {
    const day = task.due_date ?? task.scheduled_for;
    if (day) {
      void recordStreakDay({
        companyId: task.company_id,
        creatorId: task.assigned_to,
        day,
      });
    }
  }

  return task;
}

/**
 * The only status writer for assignments. All screens must go through this;
 * the compare-and-swap on the current status makes concurrent writes safe.
 */
export async function transitionAssignment(
  assignmentId: string,
  from: TaskStatus,
  to: TaskStatus,
): Promise<Assignment> {
  assertTransition(from, to);

  const { data, error } = await supabase
    .from('assignments')
    .update({ status: to })
    .eq('id', assignmentId)
    .eq('status', from)
    .select('*')
    .single();

  // The company's creator budget is used up (migration 238): say so, with the reminder one tap away.
  if (error && isBudgetError(error)) {
    const { data: row } = await supabase.from('assignments').select('company_id').eq('id', assignmentId).maybeSingle();
    if (row?.company_id) void budgetBlocked(row.company_id as string);
    throw new Error('Out of budget');
  }
  if (error) throw error;

  const assignment = data as Assignment;
  if (STREAK_COUNT_STATUSES.has(to) && !STREAK_COUNT_STATUSES.has(from)) {
    void recordStreakDay({
      companyId: assignment.company_id,
      creatorId: assignment.creator_id,
      day: assignment.scheduled_date,
    });
  }

  return assignment;
}

/**
 * Creator's one-tap "Music added" on a live slideshow. Not a status change
 * (the assignment stays posted), so this writes the timestamp directly. The
 * compare on null makes a double tap harmless, and the admin's music
 * approval queue picks it up via the music_pending notification.
 */
export async function markMusicAdded(assignmentId: string): Promise<Assignment> {
  const { data, error } = await supabase
    .from('assignments')
    .update({ music_marked_by_creator_at: new Date().toISOString() })
    .eq('id', assignmentId)
    .is('music_marked_by_creator_at', null)
    .select('*')
    .single();

  if (error) throw error;

  void supabase.functions.invoke('notify', {
    body: { assignment_id: assignmentId, event: 'music_pending' },
  });

  return data as Assignment;
}
