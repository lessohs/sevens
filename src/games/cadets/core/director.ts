// The director: given what happened in a run and when, decides which camera is on at every moment, where time slows
// down, and which moments make the highlights. Sums only; where each camera actually stands is render/director.ts.

import { rng, smooth } from './math.ts';
import { DT } from './run.ts';
import type { Note, Tape } from './replay.ts';

export type ShotKind = 'trackside' | 'flyby' | 'chase' | 'front' | 'wing' | 'heli' | 'orbit' | 'wide' | 'line';
export interface Shot {
  /** From this step to that one. */
  a: number;
  b: number;
  kind: ShotKind;
  /** Which side, and a number of its own to vary by. */
  side: 1 | -1;
  seed: number;
  /** What it's about, if anything. */
  note: Note | null;
}
export interface Slow {
  a: number;
  b: number;
  to: number;
}
export interface Cut {
  shots: Shot[];
  slows: Slow[];
  /** The moments to skip between, in order. */
  marks: Note[];
  /** The best bits, start to finish: what plays behind the results. */
  reel: [number, number][];
}

const sec = (t: number) => Math.round(t / DT);

export const CUTS = {
  /** Seconds an ordinary shot lasts. */
  least: 2.2, most: 4.4,
  /** Seconds round a big moment that belong to it. */
  before: 1.3, after: 1.2,
  sceneBefore: 2.4, sceneAfter: 2.2,
  /** Notes worth at least this get their own shot, and this a mark to skip to. */
  big: 3.3, mark: 2,
  /** Two marks closer than this (seconds) are one. */
  apart: 2.5,
  /** The reel: how many moments, at most. */
  reel: 7,
} as const;

const FILL: readonly ShotKind[] = ['trackside', 'chase', 'flyby', 'wing', 'trackside', 'front', 'heli', 'chase'];

export function direct(tape: Pick<Tape, 'notes' | 'steps' | 'from'>, seed = 1): Cut {
  const { notes, steps, from } = tape;
  const r = rng(seed * 977 + steps);
  // The big moments claim their time first, the best of them before the rest.
  const own: Shot[] = [];
  const slows: Slow[] = [];
  for (const n of notes.filter((q) => q.w >= CUTS.big || q.kind === 'finish').sort((p, q) => q.w - p.w)) {
    const scene = n.kind === 'scene';
    let a = Math.max(from, n.k - sec(scene ? CUTS.sceneBefore : CUTS.before));
    let b = Math.min(steps, n.k + sec(scene ? CUTS.sceneAfter : n.kind === 'streak' ? 2.6 : CUTS.after));
    for (const o of own) {
      if (o.a <= n.k && o.b > n.k) a = b = 0;
      else if (o.b > a && o.b <= n.k) a = o.b;
      else if (o.a < b && o.a > n.k) b = o.a;
    }
    if (b - a < sec(0.9)) continue;
    const kind: ShotKind = scene || n.kind === 'leap' || n.kind === 'streak' ? 'wide' : n.kind === 'finish' ? 'line' : 'orbit';
    own.push({ a, b, kind, side: r() < 0.5 ? -1 : 1, seed: r(), note: n });
    // Time thickens just before and lets go just after.
    const to = n.kind === 'boss' ? 0.22 : scene ? 0.5 : n.kind === 'finish' ? 0.45 : 0.32;
    slows.push({ a: Math.max(a, n.k - sec(scene ? 0.35 : 0.22)), b: Math.min(b, n.k + sec(scene ? 0.8 : 0.5)), to });
  }
  own.sort((p, q) => p.a - q.a);
  slows.sort((p, q) => p.a - q.a);
  // Everything between is filled with ordinary coverage that never uses the same camera twice running.
  const shots: Shot[] = [];
  let at = from;
  let i = Math.floor(r() * FILL.length);
  let last: ShotKind | '' = '';
  const fill = (to: number) => {
    while (at < to) {
      let len = sec(CUTS.least + r() * (CUTS.most - CUTS.least));
      if (to - at - len < sec(CUTS.least)) len = to - at;
      if (len > sec(CUTS.most) * 1.4) len = Math.ceil(len / 2);
      while (FILL[i % FILL.length] === last) i++;
      const kind = FILL[i++ % FILL.length];
      shots.push({ a: at, b: at + len, kind, side: r() < 0.5 ? -1 : 1, seed: r(), note: null });
      last = kind;
      at += len;
    }
  };
  for (const o of own) {
    fill(o.a);
    shots.push(o);
    last = o.kind;
    at = o.b;
  }
  fill(steps);

  const marks: Note[] = [];
  for (const n of notes) {
    if (n.w < CUTS.mark || n.k < from) continue;
    const p = marks[marks.length - 1];
    if (p && n.k - p.k < sec(CUTS.apart)) {
      if (n.w > p.w) marks[marks.length - 1] = n;
    } else marks.push(n);
  }
  const reel: [number, number][] = [];
  for (const n of [...marks].sort((p, q) => q.w - p.w).slice(0, CUTS.reel).sort((p, q) => p.k - q.k)) {
    const a = Math.max(from, n.k - sec(2.6));
    const b = Math.min(steps, n.k + sec(2));
    const p = reel[reel.length - 1];
    if (p && a <= p[1] + sec(0.6)) p[1] = Math.max(p[1], b);
    else reel.push([a, b]);
  }
  // Nothing happened? Then the last ten seconds will do.
  if (!reel.length && steps > from) reel.push([Math.max(from, steps - sec(10)), steps]);
  return { shots, slows, marks, reel };
}

export function shotAt(c: Cut, k: number): Shot | null {
  let lo = 0;
  let hi = c.shots.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (c.shots[m].a <= k) lo = m;
    else hi = m - 1;
  }
  return c.shots[lo] ?? null;
}
/** How fast time runs at step k. */
export function rateAt(c: Cut, k: number): number {
  for (const q of c.slows) {
    if (k < q.a || k > q.b) continue;
    const e = Math.min((k - q.a) / sec(0.12), (q.b - k) / sec(0.3));
    return 1 + (q.to - 1) * smooth(e);
  }
  return 1;
}
/** The moment before or after this one, for the skip buttons. */
export function skip(c: Cut, k: number, dir: 1 | -1): number {
  const lead = sec(1.6);
  const at = c.marks.map((n) => Math.max(0, n.k - lead));
  if (dir > 0) return at.find((a) => a > k + sec(0.3)) ?? -1;
  for (let i = at.length - 1; i >= 0; i--) if (at[i] < k - sec(1.2)) return at[i];
  return 0;
}
