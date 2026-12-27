// What players' browsers say to each other. Everyone runs their own runner and tells the rest where it is; nobody's
// message is trusted to be the right shape until `readMsg` has looked at it.

import { RULE, type Runner, type Why } from './run.ts';
import { clamp } from './rng.ts';
import { type Alt, HALF, type Track } from './track.ts';

export const WHYS: Why[] = ['fall', 'edge', 'wall', 'block', 'log', 'fire', 'caught'];
const FLAGS = ['up', 'slide', 'trip', 'boost', 'chicken', 'sheet', 'shroom', 'hit', 'ghost', 'lost', 'magnet', 'near'] as const;
export type Flag = (typeof FLAGS)[number];

export interface Fix {
  i: number;
  a: Alt;
  s: number;
  x: number;
}
/** Where a runner is and what they're up to. */
export interface State extends Fix {
  t: 's';
  y: number;
  v: number;
  vy: number;
  f: number;
  w: number;
  c: number;
  d: number;
}
/** Skin, shirt, face, hat. */
export type Look4 = [number, number, number, number];
/** For the end screen: score, coins, metres, trips, rescues, shoves given, boos, idol passes. */
export type Sum = [number, number, number, number, number, number, number, number];

export type Msg =
  | State
  | { t: 'hi'; o: Look4; run: number; S: number }
  | { t: 'look'; o: Look4 }
  | { t: 'c'; x: number; z: number; r: number; m: number }
  | { t: 'ask' }
  | { t: 'go'; seed: number }
  | { t: 'shove'; to: number; d: -1 | 1 }
  | { t: 'boo'; to: number }
  | ({ t: 'save'; to: number } & Fix)
  | { t: 'idol'; to: number; n: number; b: number }
  | { t: 'smash'; i: number; a: Alt; id: number }
  | ({ t: 'peel' } & Fix)
  | { t: 'e'; m: number; w: number }
  | { t: 'gate'; n: number }
  | { t: 'sum'; v: Sum }
  | { t: 'over' };

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const int = (v: unknown, lo: number, hi: number): number | null => (num(v, lo, hi) !== null && Number.isInteger(v) ? (v as number) : null);

/** The message, if that's what it is; null if it's anything else. */
export function readMsg(d: unknown): Msg | null {
  if (typeof d !== 'object' || d === null) return null;
  const m = d as Record<string, unknown>;
  const id = (v: unknown) => int(v, 0, 1e9);
  const fix = (): Fix | null => {
    const i = int(m.i, 0, 20000);
    const a = int(m.a, 0, 1);
    const s = num(m.s, -20, 400);
    const x = num(m.x, -8, 8);
    return i === null || a === null || s === null || x === null ? null : { i, a: a as Alt, s, x };
  };
  const look = (): Look4 | null => (Array.isArray(m.o) && m.o.length === 4 && m.o.every((v) => int(v, 0, 63) !== null) ? (m.o.slice() as Look4) : null);
  switch (m.t) {
    case 's': {
      const p = fix();
      const [y, v, vy, f, w, c, dd] = [num(m.y, -400, 60), num(m.v, 0, 80), num(m.vy, -99, 99), int(m.f, 0, 65535), int(m.w, -1, 9), num(m.c, 0, 1e9), num(m.d, 0, 1e12)];
      return p && y !== null && v !== null && vy !== null && f !== null && w !== null && c !== null && dd !== null ? { t: 's', ...p, y, v, vy, f, w, c, d: dd } : null;
    }
    case 'hi': {
      const o = look();
      const run = int(m.run, 0, 4294967295);
      const S = num(m.S, 0, 1e7);
      return o && run !== null && S !== null ? { t: 'hi', o, run, S } : null;
    }
    case 'look': {
      const o = look();
      return o && { t: 'look', o };
    }
    case 'c': {
      const [x, z, r, mv] = [num(m.x, -60, 60), num(m.z, -60, 60), num(m.r, -9, 9), num(m.m, 0, 20)];
      return x !== null && z !== null && r !== null && mv !== null ? { t: 'c', x, z, r, m: mv } : null;
    }
    case 'ask':
    case 'over':
      return { t: m.t };
    case 'go': {
      const seed = int(m.seed, 1, 4294967295);
      return seed === null ? null : { t: 'go', seed };
    }
    case 'shove': {
      const to = id(m.to);
      return to !== null && (m.d === 1 || m.d === -1) ? { t: 'shove', to, d: m.d } : null;
    }
    case 'boo': {
      const to = id(m.to);
      return to === null ? null : { t: 'boo', to };
    }
    case 'save': {
      const to = id(m.to);
      const p = fix();
      return to !== null && p ? { t: 'save', to, ...p } : null;
    }
    case 'idol': {
      const to = id(m.to);
      const n = int(m.n, 0, 1e6);
      const b = int(m.b, 0, CREW.maxPass);
      return to !== null && n !== null && b !== null ? { t: 'idol', to, n, b } : null;
    }
    case 'smash': {
      const i = int(m.i, 0, 20000);
      const a = int(m.a, 0, 1);
      const o = int(m.id, 0, 400);
      return i !== null && a !== null && o !== null ? { t: 'smash', i, a: a as Alt, id: o } : null;
    }
    case 'peel': {
      const p = fix();
      return p && { t: 'peel', ...p };
    }
    case 'e': {
      const e = int(m.m, 0, 63);
      const w = int(m.w, 0, 9);
      return e !== null && w !== null ? { t: 'e', m: e, w } : null;
    }
    case 'gate': {
      const n = int(m.n, 1, 20000);
      return n === null ? null : { t: 'gate', n };
    }
    case 'sum':
      return Array.isArray(m.v) && m.v.length === 8 && m.v.every((v) => num(v, 0, 1e12) !== null) ? { t: 'sum', v: m.v.slice() as Sum } : null;
    default:
      return null;
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function stateOf(r: Runner): State {
  const on: Record<Flag, boolean> = {
    up: r.up, slide: r.slideT > 0, trip: r.tripT > 0, boost: r.boostT > 0, chicken: r.chickenT > 0, sheet: r.sheetT > 0, shroom: r.shroomT > 0, hit: r.hitT > 0,
    ghost: r.mode === 'ghost', lost: r.mode === 'lost', magnet: r.magnetT > 0, near: r.nearT > 0 && !r.opening,
  };
  let f = 0;
  FLAGS.forEach((k, n) => on[k] && (f |= 1 << n));
  return { t: 's', i: r.i, a: r.alt, s: r2(r.s), x: r2(r.x), y: r2(clamp(r.y, -400, 60)), v: r2(r.v), vy: r2(clamp(r.vy, -99, 99)), f, w: r.why ? WHYS.indexOf(r.why) : -1, c: r.coins, d: Math.round(r.score) };
}

/** A friend's runner as this screen sees it: carried on at their last known speed between messages. */
export class Remote {
  st: State | null = null;
  /** Where they'd be by now. */
  i = 0;
  alt: Alt = 0;
  s = 0;
  x = 0;
  y = 0;
  vy = 0;
  /** Seconds since the last word from them. */
  age = 0;
  lostT = 0;

  constructor(private track: Track) {}

  has(f: Flag) {
    return !!this.st && !!(this.st.f & (1 << FLAGS.indexOf(f)));
  }
  get known() {
    return !!this.st;
  }
  get alive() {
    return !!this.st && this.age < CREW.silent && !this.has('ghost') && !this.has('lost');
  }
  get lost() {
    return this.has('lost');
  }
  get ghost() {
    return this.has('ghost');
  }
  get S() {
    return this.track.seg(this.i, this.alt).s0 + this.s;
  }
  get why(): Why | null {
    return this.st && this.st.w >= 0 ? (WHYS[this.st.w] ?? null) : null;
  }

  hear(m: State) {
    const was = this.lost;
    this.st = m;
    this.i = m.i;
    this.alt = m.a;
    this.s = m.s;
    this.x = m.x;
    this.y = m.y;
    this.vy = m.vy;
    this.age = 0;
    if (!this.lost) this.lostT = 0;
    else if (!was) this.lostT = 0;
  }

  step(dt: number) {
    if (!this.st) return;
    this.age += dt;
    if (this.lost) this.lostT += dt;
    if (this.age > 1.2) return;
    this.s += this.st.v * dt;
    if (this.has('up') && !this.has('chicken')) {
      this.vy -= 23.5 * dt;
      this.y += this.vy * dt;
      if (this.alive) this.y = Math.max(0, this.y);
    }
    // Round a corner on their own if the word's late (at a fork, wait to hear which way).
    const g = this.track.seg(this.i, this.alt);
    if (this.alive && this.s > g.len) {
      if (g.turn === 0) this.s = Math.min(this.s, g.len + HALF);
      else {
        // What was forward is now sideways, and the other way about.
        const over = this.s - g.len;
        const side = this.x;
        const n = this.track.seg(this.i + 1, this.alt);
        this.i++;
        this.alt = n.leg ? n.alt : 0;
        this.s = side * g.turn;
        this.x = clamp(-over * g.turn, -HALF, HALF);
      }
    }
  }
}

export const CREW = {
  /** How long you can be saved for, from how far, and how often someone can do it. */
  window: 2.6,
  reach: 26,
  cool: 6,
  /** The idol gets too hot to hold after this long; how far it can be thrown; a pass only counts if it had got this warm. */
  heat: 14,
  toss: 34,
  warm: 0.22,
  maxPass: 10,
  /** Not heard from for this long: their tab's asleep, so nobody waits for them. */
  silent: 4,
  /** This far behind the leader you're a ghost until the next shrine. */
  behind: 110,
  shoveS: 2.7,
  shoveX: 2.6,
  shove: 9.5,
};

/** Running together: whoever's behind gets a little quicker, whoever's ahead a little slower. */
export function paceFor(me: number, others: number[]): number {
  if (!others.length) return 1;
  const mid = others.reduce((a, b) => a + b, 0) / others.length;
  return 1 + clamp((mid - me) / 40, -1, 1) * 0.15;
}

/** Coins to get back up on your own: more each time. */
export const reviveCost = (n: number) => 100 * 2 ** n;

/** Gives the runner back their feet next to whoever saved them (never over a hole or inside something). */
export function safeSpot(track: Track, at: Fix, runner: Pick<Runner, 'broken'>): Fix {
  const g = track.seg(at.i, at.a);
  let s = clamp(at.s, 0, g.len - 1);
  for (const o of g.course.obs) if (!runner.broken.has(at.i * 1000 + at.a * 500 + o.id) && s > o.s - 1 && s < o.s + o.len + 1) s = o.s + o.len + 1.2;
  return { ...at, s: Math.min(s, g.len - 0.5) };
}
export { RULE };
