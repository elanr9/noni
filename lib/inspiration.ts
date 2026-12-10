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

export type Winner = {
  post: V2Post;
  /** The platform it did best on, and its views and link there. */
  platform: 'tiktok' | 'instagram';
  views: number;
  url: string;
};

/** Where a post did best: the platform with the most views that has a link to it. Null when the post has no link. */
export function bestPlatform(p: Pick<V2Post, 'tiktok' | 'instagram' | 'postUrl' | 'postUrls'>): Omit<Winner, 'post'> | null {
  const guess = p.postUrl && /instagram\.com/i.test(p.postUrl) ? 'instagram' : 'tiktok';
  const link = { tiktok: p.postUrls?.tiktok ?? (guess === 'tiktok' ? p.postUrl : null), instagram: p.postUrls?.instagram ?? (guess === 'instagram' ? p.postUrl : null) };
  const sides = (['tiktok', 'instagram'] as const)
    .filter((k) => !!link[k])
    .map((platform) => ({ platform, views: p[platform].views, url: link[platform] as string }))
    .sort((a, b) => b.views - a.views);
  return sides[0] ?? null;
}

/**
 * The campaign's top performing videos, from the views tracked on each platform. A video that went out on TikTok and
 * Instagram is one winner, never two: it counts where it did best, and its link is the one to that platform.
 */
export function winningPosts(posts: V2Post[], count = 6, now = today()): Winner[] {
  const seen = new Set<string>();
  const out: Winner[] = [];
  for (const post of posts) {
    if (post.state !== 'Posted' || !post.assignmentId || post.date > now) continue;
    const best = bestPlatform(post);
    // Under the floor on both platforms it is not a winning format, anywhere: Home, or the manager's list to pin from (owner 2026-12-10, twice).
    if (!best || best.views < WINNING_MIN_VIEWS) continue;
    out.push({ post, ...best });
  }
  out.sort((a, b) => b.views - a.views);
  // The same link twice is the same video.
  return out.filter((w) => !seen.has(w.url) && !seen.has(w.post.id) && !!seen.add(w.url) && !!seen.add(w.post.id)).slice(0, count);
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
  | { kind: 'post'; key: string; post: V2Post; views: number; /** The brief it was made from, when the campaign still has it. */ brief: Brief | null; /** Where it did best, and its own link there: a tap opens the video itself. */ platform?: Winner['platform']; url?: string }
  | { kind: 'brief'; key: string; brief: Brief; views: number }
  /** A reference video the manager pinned by its link: any TikTok or Instagram post, the campaign's own or not. */
  | { kind: 'link'; key: string; url: string; platform: Winner['platform']; /** The guided post made from this video, once there is one. */ brief: Brief | null; /** The views the video had when its post was made; 0 when not known. */ views: number };

/** How many winning formats a manager can pin (the server keeps seven). */
export const FORMAT_PICKS = 7;

/** The reference videos a company gives before its first creators arrive, so Winning formats is never empty. */
export const REFERENCE_VIDEOS = 5;

/** A video's address without its scheme, www, query or trailing slash, so two copies of one link compare equal. */
export function videoKey(url: string | null | undefined): string {
  return (url ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}

/** Two links to the same video. */
export function sameVideo(a: string | null | undefined, b: string | null | undefined): boolean {
  const k = videoKey(a);
  return !!k && k === videoKey(b);
}

/** A pinned entry that is a link to a video, not a post's id. */
export function isFormatLink(entry: string | null | undefined): entry is string {
  return !!entry && /^https:\/\//i.test(entry);
}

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

/** A post of the campaign's own with this many views has blown up: it leads Winning formats, so every creator is told to make it. */
export const BLEW_UP_VIEWS = 10_000;

/** A post of the campaign's own is a winning format from this many views on TikTok or on Instagram; under it, it is not shown (owner 2026-12-10). */
export const WINNING_MIN_VIEWS = 2_000;

/**
 * Home's Winning formats: one mix of the campaign's own posts and the reference videos the company gave, the best
 * first (owner 2026-12-09). A post of the campaign's that the manager pinned leads, then its own posts that blew up
 * (BLEW_UP_VIEWS), then everything else by views: reference videos by the views they had, own posts by theirs. A
 * reference whose views are not known keeps the manager's order, after those. Each video once (see winningPosts).
 * Only videos with a link of their own: a brief nobody has a live post for is not here. Empty when nothing is pinned
 * and nothing is live yet, and Home then leaves the section out.
 */
export function winningFormats(winners: Winner[], briefs: Brief[], picked: readonly string[] | null = null, count = 6): TrendItem[] {
  const byId = new Map(briefs.map((b) => [b.id, b]));
  const ofPost = (w: Winner): TrendItem => ({ kind: 'post', key: `p:${w.post.id}`, post: w.post, views: w.views, brief: (w.post.libraryBriefId && byId.get(w.post.libraryBriefId)) || null, platform: w.platform, url: w.url });
  const out: TrendItem[] = [];
  const seen = new Set<string>();
  const add = (t: TrendItem) => {
    if (seen.has(t.key)) return;
    seen.add(t.key);
    out.push(t);
  };
  const links: TrendItem[] = [];
  for (const entry of picked ?? []) {
    if (isFormatLink(entry)) {
      const made = briefs.filter((b) => sameVideo(b.link, entry));
      const brief = made.find((b) => b.kind === 'Guided') ?? made[0] ?? null;
      const views = made.map((b) => b.g?.refViews ?? 0).find((n) => n > 0) ?? 0;
      links.push({ kind: 'link', key: `l:${entry}`, url: entry, platform: /instagram\.com/i.test(entry) ? 'instagram' : 'tiktok', brief, views });
      continue;
    }
    // A post of the campaign's the manager pinned leads.
    const w = entry ? winners.find((x) => x.post.assignmentId === entry) : undefined;
    if (w && w.views >= WINNING_MIN_VIEWS) add(ofPost(w));
  }
  // A pinned link to one of the campaign's own posts is that post once, not twice.
  const linked = new Set(links.map((t) => (t.kind === 'link' ? t.url : '')));
  const own = winners.filter((w) => !linked.has(w.url) && w.views >= WINNING_MIN_VIEWS).map(ofPost);
  for (const t of own) if (t.views >= BLEW_UP_VIEWS) add(t);
  const known = [...own, ...links.filter((t) => t.views > 0)].sort((a, b) => b.views - a.views);
  for (const t of known) add(t);
  for (const t of links) add(t);
  return out.slice(0, count);
}
