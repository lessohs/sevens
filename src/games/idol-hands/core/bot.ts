// A runner that plays by itself: for the tests (is every path beatable?), the practice friends in dev, and the title screen.

import { AIR, through } from './course.ts';
import { clamp } from './rng.ts';
import { brokenKey, type Keys, noKeys, type Runner } from './run.ts';
import { HALF } from './track.ts';

export interface BotMind {
  /** Which way it takes at forks. */
  fork: -1 | 1;
  /** Metres it wanders off the ideal line, so a crowd doesn't run single file. */
  sway: number;
}

export function botKeys(r: Runner, mind: BotMind = { fork: 1, sway: 0 }): Keys {
  const k = noKeys();
  const g = r.seg;
  const left = g.len - r.s;
  if (left < HALF + r.v * 0.45 && !r.want) k.turn = g.turn || mind.fork;
  if (r.meter >= 1 && left > r.v * 2) k.boost = true;
  if (r.item && r.nearT > 0) k.use = true;
  const seen = r.v * 1.6;
  let x: number | null = null;
  for (const o of g.course.obs) {
    if (o.s + o.len < r.s - 0.2 || r.broken.has(brokenKey(g.i, g.alt, o.id))) continue;
    if (o.s > r.s + seen) break;
    const t = through(o);
    if (t !== null && x === null) x = t;
    const to = o.s - r.s;
    if (o.kind === 'gap') {
      // Take off so the middle of the jump is over the middle of the gap.
      if (!r.up && to < r.v * AIR * 0.5 - o.len / 2 + 0.35 && to > -0.3) k.jump = true;
    } else if (o.kind === 'root') {
      if (!r.up && to < r.v * AIR * 0.42 && to > -0.2) k.jump = true;
    } else if (o.kind === 'log' || o.kind === 'fire') {
      if (!r.sliding && to < r.v * 0.28 + 0.5) k.slide = true;
    } else if (o.kind === 'door' && to < 3 && r.hitCool <= 0) k.hit = true;
    if (to > 0 && t !== null) break;
  }
  if (x === null) {
    const c = g.course.coins.find((c, id) => c.s > r.s + 1 && !r.hasCoin(g.i, g.alt, id));
    x = c && c.s < r.s + seen ? c.x : clamp(r.tx, -2, 2);
    x += mind.sway;
  }
  k.lean = clamp(x - r.tx, -0.16, 0.16);
  return k;
}
