// The preview's timekeeping, with nothing from the phone in it so it can be
// tested. One clock owns the playhead while the video plays. The players
// follow the clock; they never move the playhead themselves. That is what
// keeps the timeline gliding through a cut: a player that starts late, early
// or in the wrong place can only ever be a few frames of picture off, and is
// put right, while the playhead goes on at one steady speed.

export type Segment = { startMs: number; endMs: number; inMs: number; speed: number; muted: boolean };
export type Job = { take: { id: string; uri: string }; seg: Segment };
export type Span = { startMs: number; endMs: number };

/** Two clips of one file this close in source time carry straight on: no cut. */
export const CONTIGUOUS_MS = 45;

/** Source time, in seconds, for an output time inside a segment. */
export function sourceSeconds(seg: Pick<Segment, 'startMs' | 'endMs' | 'inMs' | 'speed'>, playheadMs: number): number {
  const offset = Math.max(0, Math.min(seg.endMs - seg.startMs, playheadMs - seg.startMs));
  return (seg.inMs + offset * seg.speed) / 1000;
}

/** Output time for a source time, in seconds, inside a segment. Not clamped: a player ahead of its clip reads ahead. */
export function timelineMs(seg: Pick<Segment, 'startMs' | 'inMs' | 'speed'>, seconds: number): number {
  return seg.startMs + (seconds * 1000 - seg.inMs) / seg.speed;
}

/** The clip under an output time; the last clip at the very end; -1 with no clips. */
export function clipIndexAt(spans: readonly Span[], ms: number): number {
  if (spans.length === 0) return -1;
  if (ms < 0) return 0;
  for (let i = 0; i < spans.length; i++) {
    if (ms >= spans[i].startMs && ms < spans[i].endMs) return i;
  }
  return spans.length - 1;
}

/** Which of the two players each clip plays on (null for a picture or a file that will not open), in block order. */
export function slotPlan(jobs: readonly (Job | null)[]): (0 | 1 | null)[] {
  let slot: 0 | 1 = 0;
  let prev: { at: number; job: Job } | null = null;
  return jobs.map((job, i) => {
    if (!job) return null;
    if (prev) {
      const p = prev.job;
      const out = p.seg.inMs + (p.seg.endMs - p.seg.startMs) * p.seg.speed;
      const carriesOn = prev.at === i - 1 && p.take.id === job.take.id && p.seg.speed === job.seg.speed && Math.abs(job.seg.inMs - out) <= CONTIGUOUS_MS;
      if (!carriesOn) slot = slot === 0 ? 1 : 0;
    }
    prev = { at: i, job };
    return slot;
  });
}

function neighbour(plan: readonly (0 | 1 | null)[], index: number, step: 1 | -1): number {
  const on = plan[index] ?? null;
  for (let i = index + step; i >= 0 && i < plan.length; i += step) {
    if (plan[i] !== null && plan[i] !== on) return i;
  }
  return -1;
}

/**
 * The clip the resting player should hold. Playing, it is the next clip that needs the other player. Paused, it is
 * whichever such clip is nearer in time, before or after, so a scrub over a cut either way finds its picture ready.
 */
export function waitingClip(plan: readonly (0 | 1 | null)[], spans: readonly Span[], index: number, ms: number, playing: boolean): number {
  if (index < 0) return -1;
  const next = neighbour(plan, index, 1);
  if (playing) return next;
  const before = neighbour(plan, index, -1);
  if (before < 0) return next;
  if (next < 0) return before;
  return ms - spans[before].endMs < spans[next].startMs - ms ? before : next;
}

// ---- The clock ---------------------------------------------------------

export type Clock = { baseMs: number; at: number; held: boolean };

export function clockAt(ms: number, now: number): Clock {
  return { baseMs: ms, at: now, held: false };
}

export function clockMs(c: Clock, now: number): number {
  return c.held ? c.baseMs : c.baseMs + (now - c.at);
}

/** Stand still: the picture is not moving (loading, or the player has not started yet). */
export function holdClock(c: Clock, now: number): void {
  if (c.held) return;
  c.baseMs = clockMs(c, now);
  c.at = now;
  c.held = true;
}

export function releaseClock(c: Clock, now: number): void {
  if (!c.held) return;
  c.at = now;
  c.held = false;
}

/** The clock leans towards the picture by a fraction of its speed, never a step: it stays smooth and never runs back. */
export const SLEW_SHARE = 0.15;
const SLEW_GAIN = 0.1;

/** `errMs` is how far the picture is ahead of the clock (negative: behind). */
export function slewClock(c: Clock, errMs: number, dtMs: number): void {
  if (c.held || !(dtMs > 0)) return;
  const most = SLEW_SHARE * dtMs;
  c.baseMs += Math.max(-most, Math.min(most, errMs * SLEW_GAIN));
}

// ---- Starting the next player ahead of its cut ---------------------------

export const LAG_START_MS = 90;
export const LAG_MIN_MS = 20;
export const LAG_MAX_MS = 350;

/**
 * How long before a cut the waiting player is started, learnt at every cut from how far into its clip it had got
 * when the cut came. Not started yet: start earlier next time. Already in: start that much later.
 */
export function nextLag(lagMs: number, progressedMs: number): number {
  const next = progressedMs <= 0 ? lagMs * 1.25 + 10 : lagMs - progressedMs * 0.6;
  return Math.max(LAG_MIN_MS, Math.min(LAG_MAX_MS, next));
}
