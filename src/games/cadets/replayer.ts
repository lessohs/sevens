// Showing a run again: flies the tape in a second simulation, points the director's cameras at it, and runs time at
// whatever speed the moment deserves. The same thing plays quietly behind the results (just the best bits, round and
// round) and full screen with a bar to scrub along.

import type { Sound } from './audio/sound.ts';
import { direct, rateAt, shotAt, skip, type Cut, type Shot } from './core/director.ts';
import { Player, type Tape } from './core/replay.ts';
import { DT, type Run } from './core/run.ts';
import { Guide } from './render/director.ts';
import type { View } from './render/view.ts';

/** Most time a frame may spend catching the simulation up to where you've scrubbed (ms). */
const CATCH_UP = 10;
const CHASE: Shot = { a: 0, b: 1e9, kind: 'chase', side: 1, seed: 0.5, note: null };

export class Replayer {
  readonly cut: Cut;
  private player: Player;
  private guide: Guide;
  private acc = 0;
  private target = -1;
  private evAt = 0;
  private leg = 0;
  playing = true;
  /** The director's cameras; false is your own seat. */
  auto = true;

  constructor(
    private view: View,
    private sound: Sound,
    readonly tape: Tape,
    /** Behind the results: best bits only, no sound. */
    readonly reel: boolean,
    calm: boolean,
  ) {
    this.cut = direct(tape, tape.start.def.seed);
    this.player = new Player(tape);
    this.guide = new Guide(view);
    if (calm) this.guide.steady = 0;
    this.seek(reel ? this.cut.reel[0][0] : tape.from);
  }

  get run(): Run {
    return this.player.run;
  }
  /** The step on screen (or about to be). */
  get at(): number {
    return this.target >= 0 ? this.target : this.player.k;
  }
  get ended(): boolean {
    return this.target < 0 && this.player.done;
  }
  get busy(): boolean {
    return this.target >= 0;
  }
  get shot(): Shot | null {
    return shotAt(this.cut, this.at);
  }

  seek(k: number) {
    k = Math.min(this.tape.steps, Math.max(this.tape.from, Math.round(k)));
    if (k < this.player.k) this.player.rewind();
    this.target = k;
    this.acc = 0;
  }
  skip(dir: 1 | -1) {
    const to = skip(this.cut, this.at, dir);
    this.seek(to < 0 ? this.tape.steps : to);
    this.play(to >= 0);
  }
  play(on: boolean) {
    if (on && this.ended) this.seek(this.tape.from);
    this.playing = on;
    if (!this.reel) this.sound.engine(on);
  }

  frame(dt: number) {
    const p = this.player;
    let landed = false;
    if (this.target >= 0) {
      if (!p.seek(this.target, CATCH_UP, () => performance.now())) return void this.view.render(dt);
      this.target = -1;
      this.view.reset(p.run);
      this.evAt = p.run.evHead;
      this.guide.reset();
      landed = true;
    }
    const rate = this.playing ? rateAt(this.cut, p.k) : 0;
    this.acc += (dt * rate) / DT;
    for (let n = 0; this.acc >= 1 && n < 24; n++) {
      if (!p.step()) break;
      this.acc--;
    }
    if (this.acc >= 1) this.acc = 0;
    const run = p.run;
    this.evAt = Math.max(this.evAt, run.evHead - run.ev.length);
    for (; this.evAt < run.evHead; this.evAt++) if (!this.reel) this.sound.event(run, run.ev[this.evAt % run.ev.length]);
    if (!this.reel && this.playing) this.sound.fly(run, dt);
    // Stopped: the last picture is still true, and drawing it again must not add sparks to it.
    if (rate > 0 || landed) this.pose(dt, landed ? 1e-4 : dt * rate);
    this.view.render(dt);
    if (this.reel) {
      const legs = this.cut.reel;
      if (p.k >= legs[this.leg % legs.length][1] || p.done) this.seek(legs[++this.leg % legs.length][0]);
    } else if (p.done && this.playing) {
      this.playing = false;
      this.sound.engine(false);
    }
  }
  /** Draws the craft and everyone else where they'd be part way to the next step, so slow motion glides instead of ticking. */
  private pose(dt: number, sim: number) {
    const run = this.player.run;
    const f = this.acc * DT;
    const sc = run.scene;
    const { s, x, y, time } = run;
    const go = this.player.done ? 0 : f;
    run.s = s + run.v * go;
    run.x = x + run.vx * go;
    run.y = run.air ? y + run.vy * go : y;
    run.time = time + go;
    if (sc) sc.t += go;
    const rivals = run.field?.rivals;
    if (rivals) for (const q of rivals) q.s += q.v * go;
    this.view.guide = (r) => this.guide.aim(r, this.tape, this.auto ? (this.shot ?? CHASE) : CHASE, this.player.k + this.acc, dt);
    this.view.sync(run, sim);
    run.s = s;
    run.x = x;
    run.y = y;
    run.time = time;
    if (sc) sc.t -= go;
    if (rivals) for (const q of rivals) q.s -= q.v * go;
  }
  /** Lets go of the camera and the speakers. */
  stop() {
    this.view.guide = null;
    if (!this.reel) this.sound.engine(false);
  }
}

/** Flies the whole tape out of sight, a few milliseconds at a time, and says whether it ended exactly where the run did. */
export async function faithful(tape: Tape, stale: () => boolean): Promise<boolean> {
  if (tape.full || !tape.end || tape.steps < 240) return false;
  const p = new Player(tape);
  while (!p.seek(tape.steps, 4, () => performance.now())) {
    await new Promise((r) => setTimeout(r, 24));
    if (stale()) return false;
  }
  const { s, x, clock, score } = p.run;
  const e = tape.end;
  return s === e.s && x === e.x && clock === e.clock && score === e.score;
}
