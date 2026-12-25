// Help with getting past what's on the road. `gapAt` finds the way through a wall (the signs on the road point at it, the
// assist steers for it), and `assist` leans on the player's own controls before the simulation sees them. Because it only
// ever changes the input, a run still replays exactly and ghosts and medals need no special cases.

import { BEAM_Y, LOW_H } from './course.ts';
import { clamp, lerp } from './math.ts';
import { FLY, type Input, type Run } from './run.ts';

/** 0 off, 1 leans you into the gap, 2 also hops and dives if you've left it too late. */
export type Assist = 0 | 1 | 2;

export const ASSIST = {
  /** How far ahead it looks, seconds. */
  look: 1.25,
  /** Room to leave either side of a wall, metres, and the least a gap can be and still be one. */
  room: 2.7, least: 1.2,
  /** How hard it leans at each level (1 takes the stick). */
  lean: [0, 0.8, 1],
  /** Seconds before it would be too late that it starts to lean, and takes to lean fully. */
  early: 0.3,
  /** Seconds away at which it hops or dives for you. */
  hop: 0.17, dive: 0.16,
} as const;

/** A way through a wall: its middle and half its width. */
export interface Gap {
  x: number;
  w: number;
}

const MAX = 24;
/** Blocked stretches of one wall, as left and right edges. */
const lo = new Float64Array(MAX);
const hi = new Float64Array(MAX);
let blocked = 0;

const block = (x: number, w: number) => {
  if (blocked >= MAX) return;
  // Kept in order, left to right.
  let k = blocked++;
  while (k > 0 && lo[k - 1] > x - w) {
    lo[k] = lo[k - 1];
    hi[k] = hi[k - 1];
    k--;
  }
  lo[k] = x - w;
  hi[k] = x + w;
};
/** Of the gaps between what's blocked, the best one for somebody at `from` who is pulling toward `pull` (-1..1). */
function choose(half: number, from: number, pull: number, room: number, out: Gap): boolean {
  let at = -half - room;
  let best = Infinity;
  for (let k = 0; k <= blocked; k++) {
    const end = k < blocked ? lo[k] : half + room;
    const a = Math.max(-half, at + room);
    const b = Math.min(half, end - room);
    if (b - a > ASSIST.least * 0.5) {
      const to = clamp(from, a, b);
      const c = Math.abs(to - from) - (to - from) * pull * 0.6;
      if (c < best) {
        best = c;
        out.x = (a + b) / 2;
        out.w = (b - a) / 2;
      }
    }
    if (k < blocked) at = Math.max(at, hi[k]);
  }
  return best < Infinity;
}

const solid = (k: string) => k === 'pillar' || k === 'laser' || k === 'mover' || k === 'mine';

/**
 * The way through the wall that item `i` is part of, for somebody at `from`; false when there's none, or when it isn't a
 * wall. `t` is how many seconds off it is (drones will have moved).
 */
export function gapAt(run: Run, i: number, t: number, from: number, pull: number, out: Gap): boolean {
  const s = run.items[i].s;
  blocked = 0;
  for (let j = i; j >= 0 && s - run.items[j].s < 4; j--) add(run, j, t);
  for (let j = i + 1; j < run.items.length && run.items[j].s - s < 4; j++) add(run, j, t);
  if (!blocked) return false;
  const isle = run.track.island(s);
  if (isle > 0) block(0, isle);
  return choose(run.track.halfAt(s) - FLY.rail, from, pull, ASSIST.room, out);
}
function add(run: Run, j: number, t: number) {
  const it = run.items[j];
  if (!solid(it.kind) || (run.gone[j] && !run.looming(j))) return;
  block(it.kind === 'mover' ? Math.sin((run.time + Math.max(0, t)) * it.rate * 2 + it.phase) * it.swing : it.x, it.w);
}

const gap: Gap = { x: 0, w: 0 };

export function assist(run: Run, o: Input, level: Assist): Input {
  if (!level || run.state !== 'go' || run.overT > 0 || run.wreckT > 0 || run.leaping) return o;
  const v = Math.max(80, run.v);
  const flip = run.flip > 0.5 ? -1 : 1;
  const pull = clamp(o.steer, -1, 1) * flip;
  let leaned = false;
  // One wall at a time: the first that you'd hit as things stand.
  const consider = (t: number): boolean => {
    if (leaned) return true;
    const coast = run.x + run.vx * Math.min(t, 0.22);
    const to = clamp(coast, gap.x - gap.w, gap.x + gap.w);
    const off = Math.abs(to - coast);
    // Inside its edges: free to do as you like, unless you're steering out of it with no time to come back.
    if (off < 0.05) return false;
    const need = off / (FLY.side * 0.8) + 0.16;
    const late = clamp((need + ASSIST.early - t) / ASSIST.early, 0, 1);
    if (late <= 0) return false;
    o.steer = lerp(o.steer, clamp((to - coast) / 2.2, -1, 1) * flip, late * ASSIST.lean[level]);
    return (leaned = true);
  };
  const saves = level === 2;
  const hopAt = (t: number) => {
    if (saves && t > 0 && t < ASSIST.hop && !run.air) o.hop = o.up = true;
    // Coming down on top of it: hold on to what height there is.
    else if (saves && t > 0 && t < 0.3 && run.air) {
      o.up = true;
      o.dive = false;
    }
    if (saves && t > 0 && t < 0.3) o.dive = false;
  };
  const diveAt = (t: number, l = 0.03) => {
    if (saves && t > -l && t < (run.air ? ASSIST.dive + Math.max(0, run.y - BEAM_Y) / FLY.slam + 0.1 : ASSIST.dive)) {
      o.dive = true;
      o.hop = o.up = false;
    }
  };
  let last = -1e9;
  for (let i = run.cursor; i < run.items.length; i++) {
    const it = run.items[i];
    const t = (it.s - run.s) / v;
    if (t > ASSIST.look) break;
    if (run.gone[i] && !run.looming(i)) continue;
    if (it.kind === 'low' || it.kind === 'beam') {
      if (Math.abs(run.x + run.vx * Math.max(0, t) - it.x) > it.w + 1.8) continue;
      if (it.kind === 'low') hopAt(t);
      else diveAt(t);
    } else if (solid(it.kind) && t > 0 && it.s - last >= 4 && !leaned) {
      last = it.s;
      if (gapAt(run, i, t, run.x, pull, gap)) consider(t);
    }
  }
  // What villains leave standing or lying in the road, and what they send along it.
  for (const b of run.bodies) {
    if (!b.alive || b.passed || b.kind === 'meteor') continue;
    const closing = b.rel ? (b.t < b.arm ? 80 : -b.vs) : v;
    const t = (b.s - run.s) / Math.max(30, closing) + (b.rel ? Math.max(0, b.arm - b.t) : 0);
    if (t <= 0 || t > ASSIST.look) continue;
    if (b.kind === 'shock') {
      if (b.t >= b.arm) hopAt(t);
    } else if (b.kind === 'sweep') diveAt(t, 0.05);
    else if (!leaned) {
      blocked = 0;
      block(b.x + (b.rel && b.t >= b.arm ? b.vx * t : 0), b.w);
      if (choose(run.track.halfAt(run.s) - FLY.rail, run.x, pull, ASSIST.room, gap)) consider(t);
    }
  }
  // Holes torn in the deck, and marked ground about to be hit.
  for (const z of run.zones) {
    if (leaned || !z.alive || Number.isNaN(z.x0) || z.kind === 'ice' || z.s1 < run.s) continue;
    let t = (z.s0 - run.s) / v;
    if (z.kind !== 'hole') {
      if (z.t > z.warn + z.live) continue;
      // It matters where you'll be when it goes off.
      const off = Math.max(0, z.warn - z.t);
      const here = run.s + v * off;
      if (here > z.s1 + 25 || t > ASSIST.look) continue;
      t = Math.max(t, off);
    }
    if (t > ASSIST.look) continue;
    blocked = 0;
    block((z.x0 + z.x1) / 2, (z.x1 - z.x0) / 2 - 0.8);
    if (choose(run.track.halfAt(run.s) - FLY.rail, run.x, pull, ASSIST.room, gap)) consider(Math.max(0.02, t));
  }
  return o;
}

/** Whether the sign over a barrier should say up or down, or it isn't one. */
export const signOf = (kind: string): 1 | 2 | 0 => (kind === 'low' ? 1 : kind === 'beam' ? 2 : 0);
export const SIGN_Y = { low: LOW_H + 4.2, beam: BEAM_Y + 4.4 } as const;
