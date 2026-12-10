// Fake view watch, the part that reads and writes. After a reading is filed,
// watchPost judges the post's view history (viewWatch.ts) and, when it looks
// bought, files a flag (migration 261) and tells the company: a push and a
// notification to its campaign managers and admins, and an email to its admins,
// who work on the website.
//
// A flag never touches pay. It never throws either: the reading it follows
// must not fail because of it.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { managerLink } from '../_shared/deep-link.ts';
import { sendEmail } from '../_shared/email.ts';
import { asInt } from '../_shared/post-metrics.ts';
import { adminRecipients, sendPush } from '../_shared/push.ts';
import { gainedLine, judgeViews, RULES, WATCH_MIN_VIEWS, type Reading, type ViewVerdict } from './viewWatch.ts';

const WEB_URL = 'https://www.usenoni.app';
const DAY = 86_400_000;

/** Whether a platform has ever reported a like; a platform that has not cannot be judged on reactions. */
const reportsReactions = new Map<string, boolean>();

async function platformReportsReactions(admin: SupabaseClient, platform: string | null): Promise<boolean> {
  const key = platform ?? '';
  const known = reportsReactions.get(key);
  if (known !== undefined) return known;
  let query = admin.from('post_metrics').select('id, posts!inner(platform)').gt('likes', 0).limit(1);
  if (platform) query = query.eq('posts.platform', platform);
  const { data, error } = await query;
  if (error) {
    console.error('view watch: reactions lookup', error.message);
    return false;
  }
  const yes = (data ?? []).length > 0;
  // Once a like is seen it stays seen; "none yet" is asked again next run.
  if (yes) reportsReactions.set(key, true);
  return yes;
}

/** Views on the same creator's other posts in the campaign that have been live a few days. */
async function otherPostViews(admin: SupabaseClient, postId: string): Promise<number[]> {
  const { data: post } = await admin.from('posts').select('assignment_id, platform').eq('id', postId).maybeSingle();
  if (!post?.assignment_id) return [];
  const { data: own } = await admin.from('assignments').select('creator_id, company_id').eq('id', post.assignment_id).maybeSingle();
  if (!own) return [];
  const { data: rows } = await admin
    .from('posts')
    .select('id, posted_at, assignments!inner(creator_id, company_id)')
    .eq('assignments.creator_id', own.creator_id)
    .eq('assignments.company_id', own.company_id)
    .eq('platform', post.platform)
    .eq('status', 'posted')
    .neq('id', postId)
    .lt('posted_at', new Date(Date.now() - 3 * DAY).toISOString())
    .order('posted_at', { ascending: false })
    .limit(30);
  const out: number[] = [];
  for (const row of rows ?? []) {
    const { data: last } = await admin
      .from('post_metrics')
      .select('views')
      .eq('post_id', row.id as string)
      .order('fetched_at', { ascending: false })
      .limit(1);
    if (last?.[0]) out.push(asInt(last[0].views));
  }
  return out;
}

type Raised = {
  id: string;
  company_id: string;
  creator_id: string | null;
  assignment_id: string | null;
  creator_name: string;
  company_name: string | null;
  demo: boolean;
};

async function tell(admin: SupabaseClient, flag: Raised, verdict: ViewVerdict, platform: string | null): Promise<void> {
  const where = platform ? ` on ${platform}` : '';
  const title = `${flag.creator_name}'s post may have fake views, ${gainedLine(verdict)}${where}!`;
  try {
    const recipients = await adminRecipients(admin, flag.company_id);
    await sendPush(admin, recipients, {
      title,
      body: 'Click here to check the post',
      data: {
        event: 'view_flag',
        company_id: flag.company_id,
        deep_link: managerLink(flag.company_id, 'views', flag.id),
        flag_id: flag.id,
        assignment_id: flag.assignment_id,
      },
    });
  } catch (e) {
    console.error(`view flag push ${flag.id}:`, e);
  }

  // Demo companies send no email (as notify-company).
  if (flag.demo) return;
  try {
    const { data: admins } = await admin
      .from('company_members')
      .select('profile_id')
      .eq('company_id', flag.company_id)
      .eq('role', 'company_admin')
      .is('removed_at', null);
    const likes = `${verdict.likes.toLocaleString('en-US')} ${verdict.likes === 1 ? 'like' : 'likes'}`;
    for (const a of admins ?? []) {
      if (a.profile_id === flag.creator_id) continue;
      const { data: person } = await admin.auth.admin.getUserById(a.profile_id as string);
      const to = person.user?.email;
      if (!to) continue;
      try {
        await sendEmail({
          to,
          subject: title,
          content: {
            preview: flag.company_name ?? 'Noni',
            heading: title,
            paragraphs: [`${verdict.views.toLocaleString('en-US')} views, ${likes}.`],
            cta: { label: 'Check the post', url: `${WEB_URL}/admin?views=${flag.id}` },
          },
        });
      } catch (e) {
        console.error(`view flag email ${flag.id}:`, e instanceof Error ? e.message : e);
      }
    }
  } catch (e) {
    console.error(`view flag emails ${flag.id}:`, e);
  }
}

/**
 * Judges one post after a reading and flags it when the views look bought.
 * `views` is the count now on record. Returns true when a flag was raised.
 */
export async function watchPost(
  admin: SupabaseClient,
  postId: string,
  platform: string | null,
  views: number,
): Promise<boolean> {
  if (views < WATCH_MIN_VIEWS) return false;
  try {
    // One open flag per post; a post settled as fake is not flagged again; one
    // settled as real is only flagged for what happens after that.
    const { data: flags } = await admin
      .from('view_flags')
      .select('status, resolved_at')
      .eq('post_id', postId)
      .order('created_at', { ascending: false })
      .limit(1);
    const last = flags?.[0];
    if (last && (last.status === 'open' || last.status === 'fake')) return false;
    const since = last?.resolved_at ? new Date(last.resolved_at as string).getTime() : null;

    const [{ data: rows, error }, { data: post }] = await Promise.all([
      admin
        .from('post_metrics')
        .select('fetched_at, views, likes, comments, shares, saves')
        .eq('post_id', postId)
        .order('fetched_at', { ascending: false })
        .limit(120),
      admin.from('posts').select('posted_at').eq('id', postId).maybeSingle(),
    ]);
    if (error) throw error;
    const readings: Reading[] = (rows ?? []).map((m) => ({
      at: new Date(m.fetched_at as string).getTime(),
      views: asInt(m.views),
      likes: asInt(m.likes),
      comments: asInt(m.comments),
      shares: asInt(m.shares),
      saves: m.saves === null || m.saves === undefined ? null : asInt(m.saves),
    }));

    const verdict = judgeViews({
      readings,
      liveSince: post?.posted_at ? new Date(post.posted_at as string).getTime() : null,
      otherPosts: views >= RULES.usualViews && since === null ? await otherPostViews(admin, postId) : [],
      reactionsReported: await platformReportsReactions(admin, platform),
      since,
    });
    if (!verdict) return false;

    const { data: raised, error: raiseError } = await admin.rpc('raise_view_flag', {
      p_post: postId,
      p_reason: verdict.reason,
      p_views: verdict.views,
      p_gained: verdict.gained,
      p_window_hours: verdict.hours,
      p_engaged: verdict.engaged,
      p_likes: verdict.likes,
      p_usual: verdict.usual,
    });
    if (raiseError) throw raiseError;
    if (!raised) return false;
    console.log(`view flag raised post=${postId} reason=${verdict.reason} gained=${verdict.gained} hours=${verdict.hours} engaged=${verdict.engaged}`);
    await tell(admin, raised as Raised, verdict, platform);
    return true;
  } catch (e) {
    console.error(`view watch ${postId}:`, e instanceof Error ? e.message : e);
    return false;
  }
}

/** Posts among `postIds` whose views are in question (open) or settled as fake. */
export async function questionedPosts(admin: SupabaseClient, postIds: string[]): Promise<Set<string>> {
  if (postIds.length === 0) return new Set();
  const { data } = await admin.from('view_flags').select('post_id').in('post_id', postIds).in('status', ['open', 'fake']);
  return new Set((data ?? []).map((f) => f.post_id as string));
}
