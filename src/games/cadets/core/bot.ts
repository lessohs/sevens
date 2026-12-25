// The autopilot: flies a run by reading the same state a player can see. It sets the medal times, proves every track
// can be finished, and flies the craft behind the title screen. `skill` 0..1 is how early and how neatly it reacts.

import { BEAM_Y, LOW_H } from './course.ts';
import { clamp } from './math.ts';
import { FLY, OVER, type Input, type Run } from './run.ts';

const LANES = 17;
/** Metres a second it reckons on crossing the road at. */
const ACROSS = 32;
const cost = new Float32Array(LANES);

export function bot(run: Run, o: Input, skill = 1): Input {
  o.hop = o.parry = o.over = o.streak = false;
  o.roll = 0;
  o.aimX = o.aimY = 0;
  const v = Math.max(80, run.v);
  const half = run.track.halfAt(run.s) - FLY.rail - 0.4;
  const horizon = 0.55 + skill * 0.75;
  cost.fill(0);
  let hop = false;
  let dive = false;
  let bait = 0;
  const lane = (i: number) => (i / (LANES - 1) - 0.5) * 2 * half;
  // Something across [x-w, x+w], t seconds away, best avoided. Lanes we can't reach in time cost more.
  const avoid = (x: number, w: number, t: number, k = 1) => {
    if (t > horizon + 0.5 || t < -0.08) return;
    const near = 1.2 - Math.max(0, t) / (horizon + 0.7);
    const late = t > 0 && (Math.abs(run.x - x) + w + 2.3) / ACROSS > t;
    for (let i = 0; i < LANES; i++) {
      const gap = Math.abs(lane(i) - x) - w - 2.3;
      // The far side is only open if there's time to get right across in front of it.
      if (gap < 0 || (late && (lane(i) - x) * (run.x - x) < 0)) cost[i] += 60 * near * k * (1 + Math.min(1, Math.abs(gap) * 0.25));
      else if (gap < 1.5) cost[i] += (1.5 - gap) * 8 * near * k;
    }
  };
  const want = (x: number, t: number, k: number) => {
    if (t < 0 || t > horizon + 0.3) return;
    for (let i = 0; i < LANES; i++) cost[i] -= k * Math.max(0, 1 - Math.abs(lane(i) - x) / 5);
  };
  const hopAt = (t: number) => {
    if (t < 0.36 && t > 0.05) hop = true;
  };
  const diveAt = (t: number, l = 0) => {
    if (t < 0.3 && t > -0.06 - l) dive = true;
  };
  for (let i = run.cursor; i < run.items.length; i++) {
    const it = run.items[i];
    const t = (it.s - run.s) / v;
    if (t > horizon + 0.5) break;
    if (run.gone[i] && !run.looming(i)) continue;
    const x = it.kind === 'mover' ? Math.sin((run.time + Math.max(0, t)) * it.rate * 2 + it.phase) * it.swing : it.x;
    if (it.kind === 'low') {
      if (it.w > half * 0.8) hopAt(t);
      else {
        avoid(x, it.w, t, 0.12);
        if (Math.abs(run.x - x) < it.w + 1.9) hopAt(t);
      }
    } else if (it.kind === 'beam') {
      if (it.w > half * 0.8 || Math.abs(run.x - x) < it.w + 1.9) diveAt(t);
      else avoid(x, it.w, t, 0.12);
    } else if (it.kind === 'pillar' || it.kind === 'laser' || it.kind === 'mover' || it.kind === 'mine') avoid(x, it.w, t);
    else if (it.kind === 'cell') want(x, t, 2.2);
    else if (it.kind === 'ring') want(x, t, 9);
    else if (it.kind === 'pad') want(x, t, 12);
    else if (it.kind === 'repair') want(x, t, run.shield < run.kit.shield * 0.6 ? 14 : 2);
    else want(x, t, 4);
  }
  for (const z of run.zones) {
    if (!z.alive || Number.isNaN(z.x0)) continue;
    const x = (z.x0 + z.x1) / 2;
    const w = (z.x1 - z.x0) / 2;
    if (z.kind === 'ice') {
      if (z.s1 > run.s) avoid(x, w - 1, Math.max(0, (z.s0 - run.s) / v), 0.35);
    } else if (z.kind === 'lane') avoid(x, w - 1.2, Math.max(0, z.warn - z.t), z.dmg > 0 ? 1.4 : 0.8);
    else if (z.kind === 'hole') {
      if (z.s1 > run.s) avoid(x, w - 0.6, Math.max(0, (z.s0 - run.s) / v), 1.2);
    } else if (z.s1 > run.s && z.t < z.warn + z.live) {
      const t = Math.max(0, z.warn - z.t);
      const here = run.s + v * t;
      if (here > z.s0 - 30 && here < z.s1 + 30) avoid(x, w - 0.6, t, 1.3);
    }
  }
  for (const b of run.bodies) {
    if (!b.alive || b.passed || b.kind === 'meteor') continue;
    const closing = b.rel ? (b.t < b.arm ? 80 : -b.vs) : v;
    const t = (b.s - run.s) / Math.max(30, closing) + (b.rel ? Math.max(0, b.arm - b.t) : 0);
    if (t < -0.05) continue;
    if (b.kind === 'sweep') diveAt(t, 0.04);
    else if (b.kind === 'shock') {
      if (b.t >= b.arm) hopAt(t);
    } else if (b.rel && b.t >= b.arm) avoid(b.x + b.vx * t, b.w, t, 1.2);
    else if (!b.rel) avoid(b.x, b.w + (b.kind === 'well' ? 1.5 : 0), t, 1.1);
  }
  let shots = 0;
  for (const b of run.bolts) {
    if (!b.alive || b.side !== 1 || b.t < 0) continue;
    const t = b.d / b.vd;
    if (t < 0 || t > 0.7) continue;
    avoid(b.x + b.vx * t, 0.3, t, 0.5);
    if (t < 0.14 && Math.abs(b.x + b.vx * t - run.x) < 2.6) shots++;
  }
  // Other cadets: tuck in behind one for the tow, then go round.
  if (run.field) {
    for (const q of run.field.rivals) {
      const ds = q.s - run.s;
      if (ds < -4 || ds > 70) continue;
      if (ds < 16 || run.field.draft > 0.9) for (let i = 0; i < LANES; i++) cost[i] += 9 * Math.max(0, 1 - Math.abs(lane(i) - q.x) / 5);
      else if (skill > 0.4) for (let i = 0; i < LANES; i++) cost[i] -= 5 * Math.max(0, 1 - Math.abs(lane(i) - q.x) / 4);
    }
  }
  // Line up on whoever we're fighting when nothing else matters.
  for (const f of run.foes) if (f.alive && f.d > 0) bait = f.x;
  const isle = run.track.island(run.s + v * 0.7);
  if (isle > 0) {
    const side = run.x === 0 ? 1 : Math.sign(run.x);
    for (let i = 0; i < LANES; i++) if (lane(i) * side < isle + 3) cost[i] += 90;
  }
  let best = 0;
  let bestC = Infinity;
  for (let i = 0; i < LANES; i++) {
    const x = lane(i);
    // Measured from where it is already heading, so it never dithers between two ways round the same thing.
    const c = cost[i] + Math.abs(x - run.x - run.vx * 0.14) * 0.32 + Math.abs(x) * 0.05 + Math.abs(x - bait * 0.5) * 0.04;
    if (c < bestC) {
      bestC = c;
      best = i;
    }
  }
  const goal = lane(best);
  const lead = run.x + run.vx * 0.09;
  let steer = clamp((goal - lead) / 2.6, -1, 1);
  if (run.flip > 0.5) steer = -steer;
  o.steer = steer;
  o.up = run.air;
  o.hop = hop && !run.air && run.y > 0;
  o.dive = dive && !(run.air && run.y > LOW_H + 1 && hop);
  if (run.air && run.y > BEAM_Y + 0.4 && !dive) o.dive = false;
  o.fire = run.target !== 0;
  const sharp = Math.abs(run.track.curve(run.s + 25)) > 0.0019;
  o.brake = skill > 0.7 && sharp && Math.abs(run.vx) > 7 && !o.hop && run.driftT < 0.7 && run.boost < 80;
  o.boost = !sharp && run.boost > (run.boosting ? 4 : 45) && bestC < 30;
  o.over = run.over >= OVER.max && (run.nearestFoe() > 0 || !!run.field);
  o.streak = run.held >= 0 && (run.nearestFoe() > 0 || run.held === 1) && run.time % 1 < 0.02;
  if (skill > 0.6 && shots && run.rollCool <= 0) o.roll = (goal > run.x ? 1 : -1) * (run.flip > 0.5 ? -1 : 1);
  return o;
}
