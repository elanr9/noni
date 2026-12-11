/**
 * What the shared chat model (lib/chat-thread.ts) leaves out: replies and
 * reactions on manager chats, and where a post card in a thread should land.
 * Creator threads (the `messages` table) take reactions too (message_reactions,
 * migration 272); replies stay a manager chat feature.
 */
import type { Href } from 'expo-router';

import type { ChatPost, ChatTarget } from './chat-thread';
import { sendManagerMessage, toggleReaction } from './manager-messages-api';
import type { PostSummary } from './post-event-labels';
import { listPostSummaries } from './post-events';
import { supabase } from './supabase';
import type { Tone } from '../theme/v2';

// message_reactions (migration 272) is not in the generated types yet.
const untyped = supabase as any;

export type MessageReaction = { emoji: string; count: number; mine: boolean };

export type MessageExtras = {
  replyTo: { authorName: string; snippet: string } | null;
  reactions: MessageReaction[];
};

/** Quick reactions offered on long press. */
export const QUICK_REACTIONS = ['\u{1F44D}', '❤️', '\u{1F602}', '\u{1F525}', '\u{1F440}', '\u{1F64F}'] as const;

/** Replies are a manager chat feature; reactions work in every chat. */
export function supportsReplies(target: ChatTarget): boolean {
  return target.kind === 'manager';
}

type Name = { full_name: string | null } | { full_name: string | null }[] | null;
type ExtrasRow = {
  id: string;
  reply_to:
    | { body: string; media_kind: string | null; forward_label: string | null; author: Name }
    | { body: string; media_kind: string | null; forward_label: string | null; author: Name }[]
    | null;
  reactions: { emoji: string; profile_id: string }[] | { emoji: string; profile_id: string } | null;
};

function one<T>(v: T | T[] | null | undefined): T | null {
  if (v == null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function nameOf(raw: Name): string {
  return one(raw)?.full_name?.trim() || 'Someone';
}

function snippet(r: { body: string; media_kind: string | null; forward_label: string | null }): string {
  const body = r.body.trim();
  if (body) return body.length > 80 ? `${body.slice(0, 80)}...` : body;
  if (r.media_kind === 'image') return 'Photo';
  if (r.media_kind === 'video') return 'Video';
  if (r.media_kind === 'voice') return 'Voice note';
  return r.forward_label ?? 'Message';
}

function tally(raw: ExtrasRow['reactions'], meId: string): MessageReaction[] {
  const list = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
  const byEmoji = new Map<string, { count: number; mine: boolean }>();
  for (const r of list) {
    const cur = byEmoji.get(r.emoji) ?? { count: 0, mine: false };
    byEmoji.set(r.emoji, { count: cur.count + 1, mine: cur.mine || r.profile_id === meId });
  }
  return [...byEmoji.entries()].map(([emoji, v]) => ({ emoji, ...v }));
}

/** Reply quotes and reactions for every message in a chat, keyed by the ChatMessage id (`m:{id}`). */
export async function loadMessageExtras(target: ChatTarget, meId: string, companyId: string): Promise<Map<string, MessageExtras>> {
  const out = new Map<string, MessageExtras>();
  if (target.kind === 'creator') {
    const { data, error } = await untyped.from('messages').select('id, reactions:message_reactions ( emoji, profile_id )').eq('company_id', companyId).eq('creator_id', target.creatorId);
    if (error) throw error;
    for (const row of (data ?? []) as unknown as ExtrasRow[]) {
      const reactions = tally(row.reactions, meId);
      if (reactions.length > 0) out.set(`m:${row.id}`, { replyTo: null, reactions });
    }
    return out;
  }
  const { data, error } = await supabase
    .from('manager_messages')
    .select('id, reply_to:reply_to_id ( body, media_kind, forward_label, author:author_id ( full_name ) ), reactions:manager_message_reactions ( emoji, profile_id )')
    .eq('chat_id', target.chatId);
  if (error) throw error;
  for (const row of (data ?? []) as unknown as ExtrasRow[]) {
    const reply = one(row.reply_to);
    const reactions = tally(row.reactions, meId);
    if (!reply && reactions.length === 0) continue;
    out.set(`m:${row.id}`, {
      replyTo: reply ? { authorName: nameOf(reply.author), snippet: snippet(reply) } : null,
      reactions,
    });
  }
  return out;
}

function rawId(chatMessageId: string): string | null {
  return chatMessageId.startsWith('m:') ? chatMessageId.slice(2) : null;
}

/** Adds or removes my reaction on a message, in a manager chat or a creator thread. */
export async function reactToMessage(target: ChatTarget, chatMessageId: string, meId: string, emoji: string): Promise<void> {
  const id = rawId(chatMessageId);
  if (!id) throw new Error('This message cannot take reactions');
  if (target.kind === 'manager') return toggleReaction(id, meId, emoji);
  const mine = { message_id: id, profile_id: meId, emoji };
  const { data: had, error } = await untyped.from('message_reactions').select('message_id').match(mine).maybeSingle();
  if (error) throw error;
  const done = had ? await untyped.from('message_reactions').delete().match(mine) : await untyped.from('message_reactions').insert(mine);
  if (done.error) throw done.error;
}

/** Sends a reply in a manager chat. */
export async function sendReply(params: { companyId: string; chatId: string; meId: string; text: string; replyToChatMessageId: string }): Promise<void> {
  const replyToId = rawId(params.replyToChatMessageId);
  await sendManagerMessage({ companyId: params.companyId, chatId: params.chatId, authorId: params.meId, body: params.text, replyToId });
}

export type PostState = { label: string; tone: Tone };

/** The state pill a post card shows, from the assignment's real status. */
export function chatPostState(post: ChatPost): PostState {
  switch (post.status) {
    case 'submitted':
      return { label: post.attempt > 1 ? `Take ${post.attempt} waiting` : 'Waiting on you', tone: 'blue' };
    case 'changes_requested':
      return { label: 'Changes requested', tone: 'amber' };
    case 'approved':
      return { label: 'Approved', tone: 'green' };
    case 'posted':
      return { label: 'Live', tone: 'green' };
    case 'recorded':
      return { label: 'Recording', tone: 'blue' };
    default:
      return { label: 'Assigned', tone: 'grey' };
  }
}

/** Where tapping a post card lands: Review while waiting, the post once approved, its history otherwise. */
export function chatPostRoute(post: ChatPost): Href {
  if (post.status === 'submitted') return { pathname: '/(admin)/review/[id]', params: { id: post.assignmentId } };
  if (post.status === 'approved' || post.status === 'posted') return { pathname: '/(admin)/brief-post/[id]', params: { id: post.assignmentId } };
  return { pathname: '/(admin)/post-thread/[assignmentId]', params: { assignmentId: post.assignmentId } };
}

export type AttachablePosts = { theirs: PostSummary[]; others: PostSummary[] };

/** Statuses with something to watch: a take was sent at least once. */
const SENT_STATUSES = ['submitted', 'changes_requested', 'approved', 'posted'];

/**
 * Posts a manager can share into a creator's thread, newest first: every post
 * of that creator (waiting, sent back, approved, live, not started), and other
 * creators' posts that have a take to watch.
 */
export async function listAttachablePosts(companyId: string, creatorId: string): Promise<AttachablePosts> {
  const [theirs, others] = await Promise.all([
    supabase.from('assignments').select('id').eq('company_id', companyId).eq('creator_id', creatorId).order('created_at', { ascending: false }).limit(40),
    supabase.from('assignments').select('id').eq('company_id', companyId).neq('creator_id', creatorId).in('status', SENT_STATUSES).order('created_at', { ascending: false }).limit(40),
  ]);
  if (theirs.error) throw theirs.error;
  if (others.error) throw others.error;
  const theirIds = (theirs.data ?? []).map((r) => r.id);
  const otherIds = (others.data ?? []).map((r) => r.id);
  const summaries = await listPostSummaries(companyId, [...theirIds, ...otherIds]);
  const pick = (ids: string[]) => ids.flatMap((id) => {
    const s = summaries.get(id);
    return s ? [s] : [];
  });
  return { theirs: pick(theirIds), others: pick(otherIds) };
}
