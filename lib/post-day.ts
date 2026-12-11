// The day a creator is making a post for, when it is not today. Tapping a
// frame on a day still to come in the week card sets it; the next post that
// is started takes it and is stamped with that day on the server
// (set_creator_post_day, migration 266), so it goes out on that day and counts
// toward it. Today's frames clear it. It lapses by itself, so a pick that was
// never used cannot land on a post made much later.
import { supabase } from './supabase';

const LAPSE_MS = 45 * 60_000;
let picked: { day: Date; at: number } | null = null;

const key = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The day the next post is for; null for today. */
export function setPostDay(day: Date | null): void {
  picked = day ? { day, at: Date.now() } : null;
}

const stamped = new Map<string, Date>();

/** The day ahead this post was made for on this phone, if one was picked. */
export function stampedDay(assignmentId: string | null | undefined): Date | null {
  return (assignmentId && stamped.get(assignmentId)) || null;
}

/** The picked day, once: the post that takes it is the only one stamped with it. */
function takePostDay(): Date | null {
  const p = picked;
  picked = null;
  if (!p || Date.now() - p.at > LAPSE_MS) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return p.day > today ? p.day : null;
}

/**
 * Stamps a post just started with the day picked for it, if one was. Answers the day it now holds (a day key), or
 * null when it stays a post for today. Throws when a day was picked and could not be saved, so the creator is told
 * the post is for today after all.
 */
export async function stampPostDay(assignmentId: string): Promise<string | null> {
  const day = takePostDay();
  if (!day) return null;
  const rpc = supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
  const { error } = await rpc('set_creator_post_day', { p_assignment_id: assignmentId, p_day: key(day) });
  if (error) throw new Error(error.message);
  stamped.set(assignmentId, day);
  return key(day);
}
