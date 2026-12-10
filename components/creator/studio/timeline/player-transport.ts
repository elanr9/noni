// The engine under the fallback preview: two players run under one clock.
// See FallbackStagePlayer for the picture; this file is the timing, kept free
// of anything that draws so it can be run in a test with pretend players.
import type { VideoPlayer } from 'expo-video';
import type { SharedValue } from 'react-native-reanimated';

import { useStudioStore } from '../../../../lib/studio-store';
import { playheadMoving } from './playhead-motion';
import {
  clipIndexAt,
  clockAt,
  clockMs,
  holdClock,
  LAG_START_MS,
  nextLag,
  releaseClock,
  slewClock,
  sourceSeconds,
  timelineMs,
  waitingClip,
  type Clock,
  type Job,
  type Span,
} from './transport';

/** The store hears the playhead this often while playing; the timeline glides between by itself. */
const EMIT_MS = 30;
/** A playing picture that has not changed for this long has stopped by itself. */
const STALL_MS = 250;
/** A stopped player is told to play again this often. */
const KICK_MS = 300;
/** After this many restarts that did not take, the button is told the truth: paused. */
const STALL_TRIES = 20;
/** A file may take this long to open before playback gives up on it. */
const LOAD_WAIT_MS = 10000;
/** A picture further than this from the clock is moved to it; nearer, the clock leans towards the picture. */
const HARD_MS = 250;
const HARD_EVERY_MS = 500;
/** This close to the end of a clip's file, in seconds, a stopped player has run out of file, not stalled. */
const END_SLACK_S = 0.06;
/** The resting player takes its next clip this long after a cut, so that work does not land on the cut itself. */
const REST_DELAY_MS = 120;

type Rig = {
  player: VideoPlayer;
  /** The file it was last told to open, and the take that is. */
  uri: string | null;
  takeId: string | null;
  ready: boolean;
  /** Started ahead of its cut and running out of sight. */
  rolling: boolean;
  token: number;
};

export type Live = { jobs: readonly (Job | null)[]; plan: readonly (0 | 1 | null)[]; spans: readonly Span[]; totalMs: number };

/** A player that was let go (the editor closing) throws on any call; nothing is owed to it. */
function safe(work: () => void): void {
  try {
    work();
  } catch {
    // Released player.
  }
}

function read(get: () => number, fallback: number): number {
  try {
    const v = get();
    return Number.isFinite(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function tune(rig: Rig, muted: boolean, rate: number): void {
  safe(() => {
    rig.player.muted = muted;
    rig.player.playbackRate = rate;
  });
}

/** Move the player unless it already sits on that frame. */
function seek(rig: Rig, seconds: number, slack: number): void {
  safe(() => {
    if (Math.abs(rig.player.currentTime - seconds) > slack) rig.player.currentTime = seconds;
  });
}

/** Runs the two players under one clock. Everything here is direct: nothing waits for the screen to draw. */
export class Transport {
  live: Live = { jobs: [], plan: [], spans: [], totalMs: 0 };
  /** The last playhead written here, so the store's echo of it is not taken for a seek. */
  emitted = -1;
  private rigs: [Rig, Rig];
  private clock: Clock = clockAt(0, 0);
  private cur = -1;
  private lagMs = LAG_START_MS;
  private raf: number | null = null;
  private restTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private lastFrameAt = 0;
  private lastEmitAt = 0;
  private seenT = -1;
  private seenAt = 0;
  private waitSince = 0;
  private lastKickAt = 0;
  private lastHardAt = 0;
  private tries = 0;

  constructor(
    players: [VideoPlayer, VideoPlayer],
    private front: SharedValue<number>,
    private onBroken: (takeId: string) => void,
  ) {
    this.rigs = [
      { player: players[0], uri: null, takeId: null, ready: false, rolling: false, token: 0 },
      { player: players[1], uri: null, takeId: null, ready: false, rolling: false, token: 0 },
    ];
  }

  setPlayers(players: [VideoPlayer, VideoPlayer]): void {
    for (const n of [0, 1] as const) {
      if (this.rigs[n].player === players[n]) continue;
      this.rigs[n] = { player: players[n], uri: null, takeId: null, ready: false, rolling: false, token: this.rigs[n].token + 1 };
    }
  }

  /** The take a player holds failed to play. */
  failed(n: 0 | 1): void {
    const rig = this.rigs[n];
    const id = rig.takeId;
    rig.uri = null;
    rig.takeId = null;
    rig.ready = false;
    rig.token += 1;
    if (id) this.onBroken(id);
  }

  private rigFor(index: number): Rig | null {
    const n = index >= 0 ? (this.live.plan[index] ?? null) : null;
    return n === null ? null : this.rigs[n];
  }

  private open(rig: Rig, job: Job): void {
    if (rig.uri === job.take.uri) return;
    rig.uri = job.take.uri;
    rig.takeId = job.take.id;
    rig.ready = false;
    rig.rolling = false;
    const token = ++rig.token;
    const takeId = job.take.id;
    safe(() => rig.player.pause());
    let pending: Promise<void>;
    try {
      pending = rig.player.replaceAsync({ uri: job.take.uri });
    } catch {
      return;
    }
    pending
      .then(() => {
        if (rig.token !== token) return;
        rig.ready = true;
        // Opened while the video plays and it is not the one in front: it only takes its resting place.
        if (this.running && rig !== this.rigFor(this.cur)) this.rest(clockMs(this.clock, performance.now()), true);
        else this.refresh();
      })
      .catch(() => {
        if (rig.token !== token) return;
        rig.uri = null;
        rig.takeId = null;
        this.onBroken(takeId);
      });
  }

  /** The player that is not in front waits, silent and still, on the first frame of the clip it plays next. */
  private rest(ms: number, playing: boolean): void {
    const { jobs, plan, spans } = this.live;
    const w = waitingClip(plan, spans, this.cur, ms, playing);
    const job = w >= 0 ? jobs[w] : null;
    const rig = this.rigFor(w);
    if (!job || !rig || rig === this.rigFor(this.cur)) return;
    this.open(rig, job);
    if (!rig.ready) return;
    rig.rolling = false;
    safe(() => rig.player.pause());
    tune(rig, true, 1);
    seek(rig, job.seg.inMs / 1000, 0.02);
  }

  private emit(ms: number, now: number): void {
    this.lastEmitAt = now;
    this.emitted = Math.max(0, Math.round(ms));
    useStudioStore.getState().setPlayhead(ms);
  }

  private hold(now: number): void {
    holdClock(this.clock, now);
    playheadMoving.set(0);
  }

  private release(now: number): void {
    releaseClock(this.clock, now);
    playheadMoving.set(1);
  }

  private clearTimers(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    if (this.restTimer) clearTimeout(this.restTimer);
    this.restTimer = null;
  }

  /** Not playing: the player under the playhead shows that exact frame, the other rests on a neighbour. */
  park(ms: number, slack = 0.001): void {
    this.running = false;
    this.clearTimers();
    playheadMoving.set(1);
    const { jobs, plan, spans } = this.live;
    this.cur = clipIndexAt(spans, ms);
    const job = this.cur >= 0 ? jobs[this.cur] : null;
    const rig = this.rigFor(this.cur);
    for (const other of this.rigs) {
      other.rolling = false;
      safe(() => other.player.pause());
    }
    if (job && rig) {
      this.open(rig, job);
      if (rig.ready) {
        tune(rig, job.seg.muted, job.seg.speed);
        seek(rig, sourceSeconds(job.seg, ms), slack);
      }
      this.front.set(plan[this.cur] ?? 0);
    }
    this.rest(ms, false);
  }

  /** Play from `ms`: the clock stands on it until the picture moves, then runs. */
  play(ms: number): void {
    const now = performance.now();
    this.clearTimers();
    this.running = true;
    const { jobs, plan, spans } = this.live;
    this.clock = clockAt(ms, now);
    this.cur = clipIndexAt(spans, ms);
    this.lastFrameAt = now;
    this.tries = 0;
    this.lastKickAt = now;
    this.waitSince = now;
    const job = this.cur >= 0 ? jobs[this.cur] : null;
    const rig = this.rigFor(this.cur);
    for (const other of this.rigs) {
      if (other === rig) continue;
      other.rolling = false;
      safe(() => other.player.pause());
    }
    if (job && rig) {
      this.open(rig, job);
      rig.rolling = false;
      this.front.set(plan[this.cur] ?? 0);
      if (rig.ready) {
        tune(rig, job.seg.muted, job.seg.speed);
        seek(rig, sourceSeconds(job.seg, ms), 0.03);
        safe(() => rig.player.play());
      }
      // Still until the first new frame shows.
      this.seenT = rig.ready ? read(() => rig.player.currentTime, -1) : -1;
      this.seenAt = now - STALL_MS;
      this.hold(now);
    } else {
      playheadMoving.set(1);
    }
    this.rest(ms, true);
    this.raf = requestAnimationFrame(this.frame);
  }

  /** The clips, a file or a player changed under it: everything is put where it belongs for the time it is now. */
  refresh(): void {
    const store = useStudioStore.getState();
    if (store.playing && this.running) this.play(clockMs(this.clock, performance.now()));
    else if (store.playing) this.play(store.playheadMs);
    else this.park(store.playheadMs);
  }

  /** Pause pressed: the playhead stays exactly where the clock had got to. */
  pause(fallbackMs: number): void {
    const now = performance.now();
    const ms = this.running ? Math.min(this.live.totalMs, clockMs(this.clock, now)) : fallbackMs;
    if (this.running) this.emit(ms, now);
    this.park(ms, 0.05);
  }

  stop(): void {
    this.running = false;
    this.clearTimers();
    playheadMoving.set(1);
    for (const rig of this.rigs) safe(() => rig.player.pause());
  }

  /** The clock reached a new clip. */
  private cut(index: number, ms: number, now: number): void {
    const { jobs, plan } = this.live;
    const before = this.rigFor(this.cur);
    this.cur = index;
    const job = jobs[index] ?? null;
    const rig = this.rigFor(index);
    if (job && rig && rig === before) {
      // The same file carries straight on.
      tune(rig, job.seg.muted, job.seg.speed);
    } else {
      if (job && rig) {
        this.front.set(plan[index] ?? 0);
        this.open(rig, job);
        if (rig.ready) {
          const inS = job.seg.inMs / 1000;
          const progressed = ((read(() => rig.player.currentTime, inS) - inS) * 1000) / job.seg.speed;
          if (rig.rolling) this.lagMs = nextLag(this.lagMs, progressed);
          // Started ahead and about where it should be: left alone, a seek now would show as a stop.
          if (!rig.rolling || progressed < -30 || progressed > 120) seek(rig, sourceSeconds(job.seg, ms), 0.02);
          tune(rig, job.seg.muted, job.seg.speed);
          safe(() => rig.player.play());
        }
        rig.rolling = false;
        this.seenT = -1;
        this.seenAt = now;
        this.waitSince = now;
        this.tries = 0;
      }
      if (before && before !== rig) {
        tune(before, true, 1);
        safe(() => before.player.pause());
      }
    }
    if (this.restTimer) clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => {
      this.restTimer = null;
      if (this.running && this.cur === index) this.rest(clockMs(this.clock, performance.now()), true);
    }, REST_DELAY_MS);
    this.emit(ms, now);
  }

  private frame = (): void => {
    this.raf = null;
    if (!this.running) return;
    const store = useStudioStore.getState();
    if (!store.playing) return;
    const now = performance.now();
    const dt = Math.min(100, now - this.lastFrameAt);
    this.lastFrameAt = now;
    const { jobs, spans, totalMs } = this.live;

    const ms = clockMs(this.clock, now);
    if (ms >= totalMs) {
      this.running = false;
      playheadMoving.set(1);
      this.emit(totalMs, now);
      store.setPlaying(false);
      return;
    }
    const index = clipIndexAt(spans, ms);
    if (index !== this.cur) this.cut(index, ms, now);

    const job = this.cur >= 0 ? (jobs[this.cur] ?? null) : null;
    const rig = this.rigFor(this.cur);
    if (job && rig && !rig.ready) {
      // Its file is still opening: time waits for it.
      this.hold(now);
      if (now - this.waitSince > LOAD_WAIT_MS) {
        store.setPlaying(false);
        return;
      }
    } else if (job && rig) {
      const t = read(() => rig.player.currentTime, this.seenT);
      if (t !== this.seenT) {
        this.seenT = t;
        this.seenAt = now;
        this.tries = 0;
        this.release(now);
      } else if (now - this.seenAt > STALL_MS) {
        const length = read(() => rig.player.duration, 0);
        if (length > 0 && t >= length - END_SLACK_S) {
          // Out of file before its clip ended: the clock walks on to the cut.
          this.release(now);
        } else {
          this.hold(now);
          if (now - this.lastKickAt > KICK_MS) {
            this.lastKickAt = now;
            // It will not start: the button is told the truth.
            if (++this.tries > STALL_TRIES) {
              store.setPlaying(false);
              return;
            }
            safe(() => rig.player.play());
          }
        }
      }
      if (!this.clock.held) {
        const err = timelineMs(job.seg, t) - ms;
        if (Math.abs(err) <= HARD_MS) slewClock(this.clock, err, dt);
        else if (now - this.seenAt < 100 && now - this.lastHardAt > HARD_EVERY_MS) {
          // The picture is somewhere else altogether: it goes to the clock, never the clock to it.
          this.lastHardAt = now;
          seek(rig, sourceSeconds(job.seg, ms), 0);
        }
      }
    } else {
      // A picture, or a file that will not open: the clock runs alone.
      this.release(now);
    }

    // The next clip's player is started, silent and out of sight, just before its cut.
    const next = this.cur + 1;
    const nextJob = next < jobs.length ? (jobs[next] ?? null) : null;
    const nextRig = this.rigFor(next);
    if (!this.clock.held && nextJob && nextRig && nextRig !== rig && nextRig.ready && nextRig.uri === nextJob.take.uri && !nextRig.rolling) {
      const end = spans[this.cur]?.endMs ?? totalMs;
      if (end - ms <= this.lagMs) {
        nextRig.rolling = true;
        seek(nextRig, nextJob.seg.inMs / 1000, 0.02);
        tune(nextRig, true, nextJob.seg.speed);
        safe(() => nextRig.player.play());
      }
    }

    if (!this.clock.held && now - this.lastEmitAt >= EMIT_MS) this.emit(ms, now);
    this.raf = requestAnimationFrame(this.frame);
  };
}
