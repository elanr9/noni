/**
 * What a creator's Home offers to copy: the campaign's most viewed posts this
 * week and the briefs worth making next. Pure functions over the posts and
 * the brief library already on the phone.
 */
import { gainedBetween } from '../components/admin/v2/analytics/periods';
import type { Brief } from './brief-library';
import { addDays, sunday, today } from './v2-format';
import type { V2Post } from './v2-posts';

export type TopPost = {
  post: V2Post;
  /** Views it gained this week, or every view it has when the week is still quiet. */
  views: number;
};

/**
 * The campaign's live posts with the most views gained this week, any creator.
 * A quiet week is filled from the most viewed posts of all time, so the row is
 * never short while the campaign has posts.
 */
export function topPosts(posts: V2Post[], count = 3, now = today()): TopPost[] {
  const from = sunday(now);
  const to = addDays(from, 7);
  const live = posts.filter((p) => p.state === 'Posted' && p.assignmentId && p.date <= now);
  const week = live
    .map((post) => ({ post, views: gainedBetween(post, from, to).views }))
    .filter((t) => t.views > 0)
    .sort((a, b) => b.views - a.views)
    .slice(0, count);
  if (week.length >= count) return week;
  const taken = new Set(week.map((t) => t.post.id));
  const rest = live
    .filter((p) => !taken.has(p.id) && p.views > 0)
    .sort((a, b) => b.views - a.views)
    .slice(0, count - week.length)
    .map((post) => ({ post, views: post.views }));
  return [...week, ...rest];
}

export type BriefPick = {
  brief: Brief;
  /** Views on every live post made from it. */
  views: number;
};

/**
 * Briefs to make next: the ones this creator has not made yet first, then by
 * the views their posts got, then newest. An outline saved as the twin of a
 * guided brief is left out, so the same idea is not offered twice.
 */
export function briefPicks(briefs: Brief[], posts: V2Post[], meId: string, count = 3): BriefPick[] {
  const views = new Map<string, number>();
  const made = new Set<string>();
  for (const p of posts) {
    if (!p.libraryBriefId) continue;
    if (p.creatorId === meId) made.add(p.libraryBriefId);
    if (p.state === 'Posted') views.set(p.libraryBriefId, (views.get(p.libraryBriefId) ?? 0) + p.views);
  }
  const ids = new Set(briefs.map((b) => b.id));
  return briefs
    .filter((b) => !(b.from && ids.has(b.from)))
    .map((brief) => ({ brief, views: views.get(brief.id) ?? 0 }))
    .sort((a, b) => Number(made.has(a.brief.id)) - Number(made.has(b.brief.id)) || b.views - a.views || b.brief.ts - a.brief.ts)
    .slice(0, count);
}

/** One poster under Trending: someone's live post, or a brief nobody here has a live post for yet. */
export type TrendItem =
  | { kind: 'post'; key: string; post: V2Post; views: number; /** The brief it was made from, when the campaign still has it. */ brief: Brief | null }
  | { kind: 'brief'; key: string; brief: Brief; views: number };

/**
 * What Home offers to copy, best first: the campaign's most viewed posts, then
 * its briefs (see briefPicks) for the places left. A brief already on show
 * through one of those posts is not offered a second time.
 */
export function trending(posts: V2Post[], briefs: Brief[], meId: string, count = 6, now = today()): TrendItem[] {
  const byId = new Map(briefs.map((b) => [b.id, b]));
  const out: TrendItem[] = topPosts(posts, count, now).map((t) => ({ kind: 'post', key: `p:${t.post.id}`, post: t.post, views: t.views, brief: (t.post.libraryBriefId && byId.get(t.post.libraryBriefId)) || null }));
  const shown = new Set<string>();
  for (const t of out) {
    if (t.kind !== 'post' || !t.brief) continue;
    shown.add(t.brief.id);
    if (t.brief.from) shown.add(t.brief.from);
  }
  for (const pick of briefPicks(briefs, posts, meId, briefs.length)) {
    if (out.length >= count) break;
    if (shown.has(pick.brief.id)) continue;
    out.push({ kind: 'brief', key: `b:${pick.brief.id}`, brief: pick.brief, views: pick.views });
  }
  return out.slice(0, count);
}

/** The words a brief opens on: its first on screen line when it has a short one, else its title. */
export function briefHook(b: Pick<Brief, 'title' | 'g' | 'clips'>): string {
  const line = (b.g?.clips ?? b.clips ?? [])[0]?.onScreen?.trim() ?? '';
  return line && line.length <= 90 ? line : b.title;
}

/** How a brief is made, in the words on its button and chip. */
export function briefHow(b: Pick<Brief, 'type' | 'kind'>): string {
  if (b.type === 'Slideshow') return 'Slideshow';
  return b.kind === 'Guided' ? 'Guided' : 'Outline';
}
