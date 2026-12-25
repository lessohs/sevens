// Remembering a run so it can be flown again exactly. A run is deterministic (run.ts), so all it takes is what your hands
// did: the inputs, step by step, squashed into runs of identical steps. Playing them back into a fresh Run gives the same
// race to the last digit, for about ten bytes a change. Alongside go notes of what was worth seeing, for the cameras.

import type { Loadout } from './craft.ts';
import { DT, newInput, Run, type Ev, type Input } from './run.ts';
import type { Level } from './roster.ts';
import { Track } from './track.ts';
import type { TrackDef } from './tracks.ts';

export const TAPE = {
  /** The most it will hold: about half an hour of never keeping the stick still, two megabytes. After that there's no replay. */
  max: 200_000,
  notes: 600,
  /** Steps between samples of where the craft was. */
  every: 30,
} as const;

const F = { hop: 1, up: 2, dive: 4, fire: 8, missile: 16, boost: 32, brake: 64, over: 128, streak: 256, left: 512, right: 1024, stage: 2048 } as const;
const STEER = 8192;
const AIM = 256;

export type NoteKind = 'kill' | 'boss' | 'spin' | 'scene' | 'leap' | 'streak' | 'near' | 'pass' | 'crash' | 'wreck' | 'over' | 'finish';
export interface Note {
  /** The step it happened on, and where. */
  k: number;
  kind: NoteKind;
  /** How much it was worth seeing: 0 to 6. */
  w: number;
  s: number;
  x: number;
  y: number;
  label: string;
}

/** Everything needed to fly it again. */
export interface Start {
  def: TrackDef;
  kit: Loadout;
  mode: 'race' | 'survival';
  tutorial: boolean;
  level: Level | null;
  introLen: number;
  /** Survival: what the stage after this one is. */
  next?: (stage: number) => TrackDef;
}

/** Trims an input to what the tape can hold. Do it before the simulation sees it, or the replay would be of somebody else. */
export function trim(i: Input): Input {
  i.steer = Math.round(i.steer * STEER) / STEER;
  i.aimX = Math.round(i.aimX * AIM) / AIM;
  i.aimY = Math.round(i.aimY * AIM) / AIM;
  return i;
}

export class Tape {
  private n = new Uint16Array(4096);
  private f = new Uint16Array(4096);
  private a = new Int16Array(4096 * 3);
  /** Entries used, and steps in all. */
  size = 0;
  steps = 0;
  /** Ran out of room: not worth playing. */
  full = false;
  readonly notes: Note[] = [];
  private path = new Float32Array(1024);
  private paths = 0;
  /** The step the last Survival stage began on (0 for a race). */
  from = 0;
  /** How it ended, to check a replay against. */
  end: { s: number; x: number; clock: number; score: number } | null = null;

  constructor(readonly start: Start) {}

  get bytes(): number {
    return this.n.byteLength + this.f.byteLength + this.a.byteLength + this.path.byteLength;
  }

  private entry(flags: number, st: number, ax: number, ay: number, steps: number) {
    const i = this.size;
    if (i >= TAPE.max) {
      this.full = true;
      return;
    }
    if (i === this.n.length) {
      const grow = <T extends Uint16Array | Int16Array>(o: T, k: number): T => {
        const b = new (o.constructor as new (n: number) => T)(Math.min(TAPE.max, i * 2) * k);
        b.set(o);
        return b;
      };
      this.n = grow(this.n, 1);
      this.f = grow(this.f, 1);
      this.a = grow(this.a, 3);
    }
    this.n[i] = steps;
    this.f[i] = flags;
    this.a[i * 3] = st;
    this.a[i * 3 + 1] = ax;
    this.a[i * 3 + 2] = ay;
    this.size++;
  }

  /** One step is about to be taken with this (trimmed) input. */
  push(run: Run, i: Input) {
    if (this.full) return;
    const flags = (i.hop ? F.hop : 0) | (i.up ? F.up : 0) | (i.dive ? F.dive : 0) | (i.fire ? F.fire : 0) | (i.missile ? F.missile : 0) | (i.boost ? F.boost : 0) | (i.brake ? F.brake : 0) | (i.over ? F.over : 0) | (i.streak ? F.streak : 0) | (i.roll < 0 ? F.left : i.roll > 0 ? F.right : 0);
    const st = Math.round(i.steer * STEER);
    const ax = Math.round(i.aimX * AIM);
    const ay = Math.round(i.aimY * AIM);
    const e = this.size - 1;
    if (e >= 0 && this.f[e] === flags && this.a[e * 3] === st && this.a[e * 3 + 1] === ax && this.a[e * 3 + 2] === ay && this.n[e] < 65535) this.n[e]++;
    else this.entry(flags, st, ax, ay, 1);
    if (this.steps % TAPE.every === 0) {
      if (this.paths === this.path.length) {
        const b = new Float32Array(this.paths * 2);
        b.set(this.path);
        this.path = b;
      }
      this.path[this.paths++] = run.s;
    }
    this.steps++;
  }
  /** Survival went through to the next stage here. */
  stage() {
    this.entry(F.stage, 0, 0, 0, 0);
    this.from = this.steps;
    this.notes.length = 0;
  }
  /** Where the craft was at a step (metres). */
  sAt(k: number): number {
    const u = Math.min(this.paths - 1, Math.max(0, k / TAPE.every));
    const i = Math.floor(u);
    const j = Math.min(this.paths - 1, i + 1);
    return this.path[i] + (this.path[j] - this.path[i]) * (u - i);
  }
  close(run: Run) {
    this.end = { s: run.s, x: run.x, clock: run.clock, score: run.score };
  }

  /** Something happened: is it worth remembering? */
  note(e: Ev) {
    const w = worth(e);
    if (!w || this.notes.length >= TAPE.notes) return;
    this.notes.push({ k: this.steps, kind: w[0], w: w[1], s: e.s, x: e.x, y: e.y, label: w[2] });
  }

  read(i: number, o: Input): { steps: number; stage: boolean } {
    const f = this.f[i];
    o.hop = !!(f & F.hop);
    o.up = !!(f & F.up);
    o.dive = !!(f & F.dive);
    o.fire = !!(f & F.fire);
    o.missile = !!(f & F.missile);
    o.boost = !!(f & F.boost);
    o.brake = !!(f & F.brake);
    o.over = !!(f & F.over);
    o.streak = !!(f & F.streak);
    o.roll = f & F.left ? -1 : f & F.right ? 1 : 0;
    o.steer = this.a[i * 3] / STEER;
    o.aimX = this.a[i * 3 + 1] / AIM;
    o.aimY = this.a[i * 3 + 2] / AIM;
    return { steps: this.n[i], stage: !!(f & F.stage) };
  }
}

function worth(e: Ev): [NoteKind, number, string] | null {
  switch (e.kind) {
    case 'bosskill': return ['boss', 6, 'BOSS DOWN'];
    case 'kill': return e.id === 'sidekick' ? null : ['kill', 3.5, 'TAKEDOWN'];
    case 'spin': return e.b ? ['spin', 2.2, 'SPIN-OUT'] : null;
    case 'scene': return e.a === 2 ? ['scene', 5, 'DISASTER'] : null;
    case 'leap': return ['leap', 4, 'THE LEAP'];
    case 'streak': return e.a === 2 ? ['streak', 4.5, 'DAYBREAK'] : e.a === 1 ? ['streak', 2.4, 'HUSH'] : null;
    case 'near': return ['near', 0.6, ''];
    case 'pass': return e.a > 0 ? ['pass', 1.2, ''] : null;
    case 'crash': return ['crash', 1.1, ''];
    case 'wreck': return ['wreck', 2.3, 'WRECK'];
    case 'dead': return ['wreck', 4, 'THE END'];
    case 'over': return ['over', 1.3, ''];
    case 'finish': return ['finish', 3, 'THE LINE'];
    default: return null;
  }
}

/** Flies a tape. Only goes forwards; going back means starting again (it's hundreds of times quicker than it was). */
export class Player {
  run!: Run;
  /** Steps taken. */
  k = 0;
  private i = 0;
  private left = 0;
  private stageNow = false;
  private readonly input = newInput();

  constructor(readonly tape: Tape) {
    this.rewind();
  }
  rewind() {
    const q = this.tape.start;
    this.run = new Run(q.def, q.kit, q.mode, q.tutorial, q.level);
    this.run.introLen = q.introLen;
    this.k = this.i = this.left = 0;
    this.take();
  }
  private take() {
    while (this.i < this.tape.size) {
      const e = this.tape.read(this.i, this.input);
      if (!e.stage) {
        this.left = e.steps;
        return;
      }
      this.i++;
      const next = this.tape.start.next;
      if (!next) return void (this.i = this.tape.size);
      const def = next(this.run.stage + 1);
      this.run.enterStage(def, new Track(def.segs));
      this.stageNow = true;
    }
  }
  get done(): boolean {
    return this.i >= this.tape.size;
  }
  /** True once after a new Survival stage has begun. */
  get staged(): boolean {
    const s = this.stageNow;
    this.stageNow = false;
    return s;
  }
  step(): boolean {
    if (this.done) return false;
    this.run.step(DT, this.input);
    this.k++;
    if (--this.left <= 0) {
      this.i++;
      this.take();
    }
    return true;
  }
  /** Runs on toward step `k` for up to `ms` of real time (ask again until it says yes). */
  seek(k: number, ms: number, now: () => number): boolean {
    const until = now() + ms;
    while (this.k < k && !this.done) {
      for (let n = 0; n < 60 && this.k < k; n++) if (!this.step()) break;
      if (now() > until) break;
    }
    return this.k >= k || this.done;
  }
}
