// Scout in the app: the creators Noni found for the company outside Noni,
// read straight from scout_creators (campaign managers can read their own
// company's rows). Ranking, filters and the first message are the same as the
// website's (noni-web src/lib/scout.ts): change both together.
import type { SupabaseClient } from '@supabase/supabase-js';

import { monthlyRange, type CampaignTerms } from './marketplace';
import { supabase } from './supabase';

export type ScoutPlatform = 'tiktok' | 'instagram';
export type ScoutStatus = 'found' | 'vetting' | 'match' | 'skipped' | 'contacted' | 'replied' | 'applied' | 'joined' | 'passed';
export type ScoutVideo = { url: string; views: number | null; caption?: string };

export type ScoutCreator = {
  id: string;
  run_id: string | null;
  platform: ScoutPlatform;
  handle: string;
  name: string | null;
  avatar_url: string | null;
  followers: number | null;
  median_views: number | null;
  posts_per_week: number | null;
  last_post_at: string | null;
  engagement_rate: number | null;
  gender: 'female' | 'male' | null;
  videos: ScoutVideo[];
  score: number | null;
  why: string | null;
  dm: string | null;
  status: ScoutStatus;
  contacted_at: string | null;
};

/** The company's side of the first message. */
export type ScoutPitch = { company: string; handle: { tiktok: string; instagram: string }; pay: string };
/** Who is sending it. */
export type ScoutSender = { name: string; phone: string; title: string };

export type ScoutData = {
  creators: ScoutCreator[];
  pitch: ScoutPitch;
  /** Each run's brief: who that search was for. */
  briefs: Record<string, string>;
  /** The newest search's brief, for anyone whose run is gone. */
  brief: string;
};

const COLUMNS =
  'id, run_id, platform, handle, name, avatar_url, followers, median_views, posts_per_week, last_post_at, engagement_rate, gender, videos, score, why, dm, status, contacted_at';

const db = supabase as unknown as SupabaseClient;

/** Everyone found, messaged or not, best first. A search finds hundreds and the API pages at 1000 rows. */
export async function loadScout(companyId: string): Promise<ScoutData> {
  const creators: ScoutCreator[] = [];
  for (let from = 0; from < 5000; from += 1000) {
    const { data, error } = await db
      .from('scout_creators')
      .select(COLUMNS)
      .eq('company_id', companyId)
      .in('status', ['match', 'contacted', 'replied'])
      .order('score', { ascending: false, nullsFirst: false })
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    creators.push(...((data ?? []) as ScoutCreator[]));
    if ((data?.length ?? 0) < 1000) break;
  }
  const [company, listing, runs] = await Promise.all([
    db.from('companies').select('name, website').eq('id', companyId).maybeSingle(),
    db
      .from('marketplace_listings')
      .select('tiktok, instagram, posts_per_day_min, posts_per_day_max, post_days, video_post_cents, static_post_cents, cents_per_1k_views, view_pay_cap_cents, min_views')
      .eq('company_id', companyId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    db.from('scout_runs').select('id, brief, created_at').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200),
  ]);
  const c = (company.data ?? {}) as { name?: string | null; website?: string | null };
  const l = (listing.data ?? null) as (CampaignTerms & { tiktok?: string | null; instagram?: string | null }) | null;
  const site = cleanHandle(c.website ?? '');
  const runRows = ((runs.data ?? []) as { id: string; brief: string | null }[]).filter((r) => r.brief);
  return {
    creators,
    pitch: {
      company: c.name ?? '',
      // The company's own handle; one that was never given falls back to its website, which is what most use.
      handle: { tiktok: cleanHandle(l?.tiktok ?? '') || site, instagram: cleanHandle(l?.instagram ?? '') || site },
      pay: l ? payRange(l) : '',
    },
    briefs: Object.fromEntries(runRows.map((r) => [r.id, r.brief as string])),
    brief: runRows[0]?.brief ?? '',
  };
}

/** Marks them sent or skipped, or keeps a message the manager changed (migration 269). */
export async function updateScoutCreator(id: string, patch: { status?: ScoutStatus; dm?: string }): Promise<void> {
  const { error } = await db.rpc('scout_update_creator', { p_id: id, p_status: patch.status ?? null, p_dm: patch.dm ?? null });
  if (error) throw new Error(error.message);
}

/** Keeps the manager's phone and title on their own profile (migration 269). */
export async function saveScoutSender(phone: string, title: string): Promise<void> {
  const { error } = await db.rpc('scout_save_sender', { p_phone: phone, p_title: title });
  if (error) throw new Error(error.message);
}

export function senderFrom(profile: { full_name?: string | null; phone?: string | null; onboarding_answers?: unknown } | null): ScoutSender {
  const answers = (profile?.onboarding_answers ?? {}) as { scout_title?: unknown };
  return {
    name: (profile?.full_name ?? '').trim().split(' ')[0] ?? '',
    phone: profile?.phone ?? '',
    title: typeof answers.scout_title === 'string' ? answers.scout_title : '',
  };
}

// ---------------------------------------------------------------- pictures
//
// Nothing is stored: a cover or a face is asked for when it is shown. TikTok's
// come through the website, which reads the page's own preview picture.

const SITE = 'https://www.usenoni.app';
const TIKTOK_PAGE = /^https:\/\/www\.tiktok\.com\/@[A-Za-z0-9._]{1,40}(\/video\/\d{5,25})?\/?$/;
const INSTAGRAM_POST = /^https:\/\/www\.instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})/;

function viaTikTok(page: string): string | null {
  const clean = page.split('?')[0];
  return TIKTOK_PAGE.test(clean) ? `${SITE}/api/scout/thumb?u=${encodeURIComponent(clean)}` : null;
}

export function coverSrc(postUrl: string): string | null {
  const code = INSTAGRAM_POST.exec(postUrl)?.[1];
  if (code) return `https://www.instagram.com/p/${code}/media/?size=m`;
  return viaTikTok(postUrl);
}

/** Their profile picture, then what to fall back on: the kept copy, then the cover of their newest video. */
export function faceSources(c: Pick<ScoutCreator, 'platform' | 'handle' | 'avatar_url' | 'videos'>): string[] {
  const first = c.videos[0]?.url ? coverSrc(c.videos[0].url) : null;
  const live = c.platform === 'tiktok' ? viaTikTok(`https://www.tiktok.com/@${c.handle.replace(/^@/, '')}`) : null;
  return [live, c.avatar_url, first].filter((x): x is string => Boolean(x));
}

// ---------------------------------------------------------------- ranking and filters

const DAY = 86_400_000;

export function daysSince(iso: string | null, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : null;
}

function activityOf(c: Pick<ScoutCreator, 'posts_per_week' | 'last_post_at'>, now: number): number {
  const days = daysSince(c.last_post_at, now);
  if (c.posts_per_week === null && days === null) return 0;
  const often = Math.min(1, (c.posts_per_week ?? 0) / 5);
  const recent = days === null ? 0 : days <= 7 ? 1 : Math.max(0, 1 - (days - 7) / 53);
  return Math.round(100 * (0.6 * often + 0.4 * recent));
}

function sizeOf(followers: number | null): number {
  if (followers === null) return 50;
  if (followers < 300) return 40;
  if (followers < 1_000) return 70;
  if (followers <= 50_000) return 100;
  if (followers <= 150_000) return 70;
  if (followers <= 500_000) return 45;
  return 25;
}

/** Fit, how often they post, how their audience answers, and small enough to sign: 0 to 100. */
export function rankOf(c: ScoutCreator, now = Date.now()): number | null {
  if (c.score === null) return null;
  const engagement = c.engagement_rate === null ? 40 : Math.min(100, (c.engagement_rate / 8) * 100);
  return Math.round(0.5 * c.score + 0.2 * activityOf(c, now) + 0.15 * engagement + 0.15 * sizeOf(c.followers));
}

export const SCOUT_SORTS = [
  { key: 'best', label: 'Best' },
  { key: 'small', label: 'Smallest' },
  { key: 'active', label: 'Most active' },
] as const;
export type ScoutSort = (typeof SCOUT_SORTS)[number]['key'];

export const SIZE_BANDS = [
  { key: 'xs', label: 'Under 5k', min: 0, max: 5_000 },
  { key: 's', label: '5k to 25k', min: 5_000, max: 25_000 },
  { key: 'm', label: '25k to 100k', min: 25_000, max: 100_000 },
  { key: 'l', label: 'Over 100k', min: 100_000, max: Infinity },
] as const;
export type SizeBand = (typeof SIZE_BANDS)[number]['key'];

export type ScoutFilters = { platform: ScoutPlatform[]; size: SizeBand[]; gender: ('female' | 'male')[]; week: boolean };
export const NO_FILTERS: ScoutFilters = { platform: [], size: [], gender: [], week: false };

export function filterCount(f: ScoutFilters): number {
  return f.platform.length + f.size.length + f.gender.length + (f.week ? 1 : 0);
}

export function passes(c: ScoutCreator, f: ScoutFilters, now = Date.now()): boolean {
  if (f.platform.length && !f.platform.includes(c.platform)) return false;
  if (f.size.length) {
    const n = c.followers;
    if (n === null || !SIZE_BANDS.some((b) => f.size.includes(b.key) && n >= b.min && n < b.max)) return false;
  }
  if (f.gender.length && (!c.gender || !f.gender.includes(c.gender))) return false;
  if (f.week) {
    const d = daysSince(c.last_post_at, now);
    if (d === null || d > 7) return false;
  }
  return true;
}

/** Unknowns sort last, whichever way the list runs. */
export function sortScout(rows: ScoutCreator[], sort: ScoutSort, now = Date.now()): ScoutCreator[] {
  const key = (c: ScoutCreator): number | null => {
    if (sort === 'small') return c.followers === null ? null : -c.followers;
    if (sort === 'active') return c.posts_per_week === null && !c.last_post_at ? null : activityOf(c, now) + Math.min(21, c.posts_per_week ?? 0) / 100;
    return rankOf(c, now);
  };
  return rows
    .map((c) => ({ c, k: key(c) }))
    .sort((a, b) => {
      if (a.k === null || b.k === null) return a.k === b.k ? (b.c.score ?? 0) - (a.c.score ?? 0) : a.k === null ? 1 : -1;
      return b.k - a.k || (b.c.score ?? 0) - (a.c.score ?? 0);
    })
    .map((x) => x.c);
}

/** Already reached out to: they stay in the list, with a small Messaged tag. */
export function messaged(c: Pick<ScoutCreator, 'status'>): boolean {
  return c.status === 'contacted' || c.status === 'replied';
}

export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function perWeek(n: number | null): string {
  if (n === null) return '';
  if (n > 0 && n < 1) return '<1';
  return n >= 10 ? String(Math.round(n)) : String(n).replace(/\.0$/, '');
}

export function lastPosted(iso: string | null, now = Date.now()): string {
  const d = daysSince(iso, now);
  if (d === null) return '';
  if (d === 0) return 'Today';
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  return `${Math.floor(d / 30)}mo`;
}

// ---------------------------------------------------------------- first message
//
// One template for every company, filled in from what Noni already knows: no
// model writes it.

function cleanHandle(raw: string): string {
  let h = raw.trim().toLowerCase();
  for (const lead of ['https://', 'http://', 'www.', 'instagram.com/', 'tiktok.com/', '@']) {
    if (h.startsWith(lead)) h = h.slice(lead.length);
  }
  return h.split('/')[0].split('?')[0];
}

function dollars(cents: number): string {
  const n = cents / 100;
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return String(Math.round(n));
}

/** "$600-1.2k": the month the campaign page shows creators (monthlyRange), short. */
export function payRange(t: CampaignTerms): string {
  const { low, high } = monthlyRange(t);
  if (high <= 0) return '';
  if (low <= 0) return `up to $${dollars(high)}`;
  return high > low ? `$${dollars(low)}-${dollars(high)}` : `$${dollars(low)}`;
}

/** The name to greet them by: the first word of their name when it reads as a name, else nothing. */
export function firstName(name: string | null, handle: string): string {
  const first = (name ?? '').trim().split(/[^\p{L}]+/u).filter(Boolean)[0] ?? '';
  if (first.length < 2 || first.length > 14) return '';
  if (first.toLowerCase() === handle.toLowerCase()) return '';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

/** "954-770-9208" from whatever was typed or stored. */
export function phoneLabel(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : raw.trim();
}

/** Who the search was for, as it reads mid sentence. */
export function whoFrom(brief: string): string {
  let t = brief.trim();
  while (t.endsWith('.') || t.endsWith('!')) t = t.slice(0, -1).trim();
  return t ? t.charAt(0).toLowerCase() + t.slice(1) : 'creators';
}

export function scoutMessage(p: { creator: Pick<ScoutCreator, 'name' | 'handle' | 'platform'>; sender: ScoutSender; pitch: ScoutPitch; who: string }): string {
  const first = firstName(p.creator.name, p.creator.handle);
  const handle = p.pitch.handle[p.creator.platform];
  const from = p.sender.title ? ` the ${p.sender.title} at` : handle ? ' from' : ' with';
  const at = handle ? `@${handle}` : p.pitch.company;
  const pay = p.pitch.pay ? `${p.pitch.pay}/month and ` : 'it ';
  return (
    'PAID OPPORTUNITY\n\n' +
    `Hey${first ? ` ${first}` : ''}, I'm ${p.sender.name}${from} ${at}! ` +
    `We're launching a UGC program for ${p.pitch.company} this week and are looking for ${p.who} just like you, ` +
    // With no number on the sender's profile they are asked to answer where they are, never for one (owner 2026-12-10).
    `${pay}will take 5 min/day, if you're interested ${p.sender.phone ? `shoot me a text at ${phoneLabel(p.sender.phone)}` : 'reply here'} and I can tell you a bit more!`
  );
}

export function profileUrl(platform: ScoutPlatform, handle: string): string {
  return platform === 'tiktok' ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`;
}

/** Where a message to them is typed: Instagram opens the chat itself; TikTok has no such link, so their profile. */
export function dmUrl(platform: ScoutPlatform, handle: string): string {
  return platform === 'instagram' ? `https://ig.me/m/${handle}` : profileUrl(platform, handle);
}
