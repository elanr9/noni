// The engine run against pretend players on a pretend clock: what the
// recording of 2026-12-09 showed (the playhead leaping seconds ahead at a
// cut) cannot happen, whatever the players do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state = { playing: false, playheadMs: 0, totalMs: 0 };
  const log: number[] = [];
  const store = {
    ...state,
    setPlayhead(ms: number) {
      const next = Math.min(Math.max(0, Math.round(ms)), store.totalMs);
      store.playheadMs = next;
      log.push(next);
    },
    setPlaying(on: boolean) {
      store.playing = on;
    },
  };
  return { store, log };
});

vi.mock('../../../../lib/studio-store', () => ({ useStudioStore: { getState: () => h.store } }));
vi.mock('./playhead-motion', () => ({ playheadMoving: { set: () => undefined } }));

import { Transport } from './player-transport';
import { slotPlan, type Job } from './transport';

/** A player as the engine sees one: it takes `startMs` to get going after play(), then runs in real time. */
class FakePlayer {
  muted = false;
  playbackRate = 1;
  duration = 600;
  private at = 0;
  private since: number | null = null;
  startMs = 80;
  loadMs = 5;
  get playing(): boolean {
    return this.since !== null;
  }
  get currentTime(): number {
    if (this.since === null) return this.at;
    const ran = Math.max(0, performance.now() - this.since - this.startMs);
    return this.at + (ran * this.playbackRate) / 1000;
  }
  set currentTime(s: number) {
    this.at = s;
    if (this.since !== null) this.since = performance.now() - this.startMs;
  }
  play(): void {
    if (this.since === null) this.since = performance.now();
  }
  pause(): void {
    this.at = this.currentTime;
    this.since = null;
  }
  replaceAsync(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.loadMs));
  }
  /** Something went wrong inside it: it is suddenly somewhere else. */
  throwOff(seconds: number): void {
    this.currentTime = this.currentTime + seconds;
  }
}

const job = (id: string, startMs: number, endMs: number, inMs: number): Job => ({
  take: { id, uri: `file:///${id}.mov` },
  seg: { startMs, endMs, inMs, speed: 1, muted: false },
});

// The owner's video: one take cut into pieces, the pauses between taken out.
const JOBS = [job('a', 0, 4100, 300), job('a', 4100, 8300, 6000), job('a', 8300, 12000, 15000), job('b', 12000, 14000, 0)];

function rig(jobs: (Job | null)[] = JOBS) {
  const players = [new FakePlayer(), new FakePlayer()];
  const front = { value: 0, set(v: number) { this.value = v; } };
  const broken: string[] = [];
  const total = jobs.length ? (jobs[jobs.length - 1]?.seg.endMs ?? 0) : 0;
  const transport = new Transport(players as never, front as never, (id) => broken.push(id));
  const spans = jobs.map((j, i) => (j ? { startMs: j.seg.startMs, endMs: j.seg.endMs } : { startMs: i * 1000, endMs: (i + 1) * 1000 }));
  transport.live = { jobs, plan: slotPlan(jobs), spans, totalMs: total };
  h.store.totalMs = total;
  h.store.playheadMs = 0;
  h.store.playing = false;
  h.log.length = 0;
  return { transport, players, front, broken };
}

async function run(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** Every playhead the store was given goes forward, and never by more than a few frames at once. */
function expectSmooth(maxStepMs = 70): void {
  expect(h.log.length).toBeGreaterThan(10);
  for (let i = 1; i < h.log.length; i++) {
    const step = h.log[i] - h.log[i - 1];
    expect(step, `step ${i} from ${h.log[i - 1]} to ${h.log[i]}`).toBeGreaterThanOrEqual(0);
    expect(step, `step ${i} from ${h.log[i - 1]} to ${h.log[i]}`).toBeLessThanOrEqual(maxStepMs);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  // The screen draws 60 times a second.
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 1000 / 60));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Transport', () => {
  it('plays through every cut at one steady speed and ends on the last frame', async () => {
    const { transport, front } = rig();
    transport.park(0);
    await run(50);
    h.store.playing = true;
    transport.play(0);
    const started = performance.now();
    const fronts: number[] = [];
    for (let i = 0; i < 160 && h.store.playing; i++) {
      await run(100);
      fronts.push(front.value);
    }
    expect(h.store.playing).toBe(false);
    expect(h.store.playheadMs).toBe(14000);
    expectSmooth();
    // 14 seconds of video take 14 seconds, give or take the start of each player.
    const took = performance.now() - started;
    expect(took).toBeGreaterThan(13900);
    expect(took).toBeLessThan(14900);
    // The picture changed hands at the cuts.
    expect(fronts).toContain(0);
    expect(fronts).toContain(1);
  });

  it('shows the right part of each clip after a cut', async () => {
    const { transport, players } = rig();
    transport.park(0);
    await run(50);
    h.store.playing = true;
    transport.play(0);
    await run(6000);
    // Six seconds in is 1.9 s into the second clip, which starts 6 s into its file.
    const clock = h.store.playheadMs;
    expect(clock).toBeGreaterThan(5700);
    expect(clock).toBeLessThan(6050);
    const inFile = players[1].currentTime * 1000;
    expect(Math.abs(inFile - (6000 + (clock - 4100)))).toBeLessThan(120);
    expect(players[1].muted).toBe(false);
    expect(players[0].muted).toBe(true);
  });

  it('a player that runs away never takes the playhead with it', async () => {
    const { transport, players } = rig();
    transport.park(0);
    await run(50);
    h.store.playing = true;
    transport.play(0);
    await run(3000);
    // The waiting player is thrown 3.7 s into its clip, as in the recording, and left running out of sight.
    players[1].throwOff(3.7);
    players[1].play();
    await run(3000);
    expectSmooth();
    const clock = h.store.playheadMs;
    expect(clock).toBeGreaterThan(5600);
    expect(clock).toBeLessThan(6100);
    expect(Math.abs(players[1].currentTime * 1000 - (6000 + (clock - 4100)))).toBeLessThan(120);
    // And the player in front thrown off mid clip is brought back to the clock.
    players[1].throwOff(2);
    await run(1500);
    expectSmooth();
    const later = h.store.playheadMs;
    expect(Math.abs(players[1].currentTime * 1000 - (6000 + (later - 4100)))).toBeLessThan(120);
  });

  it('slow players only hold the picture, the playhead still never jumps', async () => {
    const { transport, players } = rig();
    players[0].startMs = 400;
    players[1].startMs = 400;
    transport.park(0);
    await run(50);
    h.store.playing = true;
    transport.play(0);
    for (let i = 0; i < 200 && h.store.playing; i++) await run(100);
    expect(h.store.playing).toBe(false);
    expect(h.store.playheadMs).toBe(14000);
    expectSmooth();
  });

  it('runs over a picture or a file that will not open on the clock alone', async () => {
    const jobs = [job('a', 0, 1000, 0), null, job('a', 2000, 3000, 5000)];
    const { transport } = rig(jobs);
    transport.park(0);
    await run(50);
    h.store.playing = true;
    transport.play(0);
    for (let i = 0; i < 60 && h.store.playing; i++) await run(100);
    expect(h.store.playing).toBe(false);
    expect(h.store.playheadMs).toBe(3000);
    expectSmooth();
  });

  it('paused, puts the player under the playhead on the exact frame and pause keeps the place', async () => {
    const { transport, players, front } = rig();
    h.store.playheadMs = 5000;
    transport.park(5000);
    await run(50);
    expect(front.value).toBe(1);
    expect(players[1].currentTime).toBeCloseTo(6.9, 3);
    expect(players[1].playing).toBe(false);
    h.store.playing = true;
    transport.play(5000);
    await run(1000);
    h.store.playing = false;
    transport.pause(h.store.playheadMs);
    const at = h.store.playheadMs;
    await run(500);
    expect(h.store.playheadMs).toBe(at);
    expect(players[0].playing || players[1].playing).toBe(false);
  });
});
