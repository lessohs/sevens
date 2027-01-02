// What there is to shoot at The Range: bunches of balloons drifting up out of the lagoon, bullseyes, and a golden
// goose now and then. Where each one is depends only on the seed and the clock, so nobody has to send it.

import { Vector3 } from 'three';
import type { Near } from './flight.ts';
import { LAGOON, type Island } from './map.ts';
import { rng } from './rules.ts';

export type TargetKind = 'balloon' | 'bullseye' | 'goose';
export const WORTH: Record<TargetKind, number> = { balloon: 1, bullseye: 2, goose: 5 };

export interface Target {
  id: number;
  kind: TargetKind;
  /** On show from `born` to `dies`, seconds after GO. */
  born: number;
  dies: number;
  /** Where it starts, how fast it rises, and a random number for its wobble and colour. */
  x: number;
  y: number;
  z: number;
  rise: number;
  salt: number;
  r: number;
}

export function makeTargets(isle: Island, seconds: number): Target[] {
  const r = rng(isle.seed ^ 0x7a26e7), out: Target[] = [];
  const add = (t: Omit<Target, 'id' | 'salt'>) => out.push({ ...t, id: out.length, salt: r() });
  const clear = (x: number, z: number, m: number) => isle.stacks.every((s) => Math.hypot(s.x - x, s.z - z) > s.r + m) && [0, 1, 2, 3, 4, 5, 6].every((k) => isle.ground(x + (k ? Math.cos(k) * m : 0), z + (k ? Math.sin(k) * m : 0)) < -2);
  const spot = (m: number) => {
    for (let k = 0; k < 60; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (LAGOON - 10), x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (clear(x, z, m)) return [x, z];
    }
    return [0, 0];
  };
  for (let t = -14; t < seconds; t += 1.55) {
    const [x, z] = spot(20), n = 3 + Math.floor(r() * 4), rise = 6 + r() * 5;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r(), d = n > 1 ? 6 + r() * 7 : 0;
      add({ kind: 'balloon', born: t + r() * 1.2, dies: t + 24, x: x + Math.cos(a) * d, y: 2 + r() * 8, z: z + Math.sin(a) * d, rise: rise + r() * 1.5, r: 4.4 });
    }
  }
  // Bullseyes hang from their own little parachutes, coming down.
  for (let t = -10; t < seconds; t += 4.2) {
    const [x, z] = spot(26);
    add({ kind: 'bullseye', born: t, dies: t + 26, x, y: 170 + r() * 40, z, rise: -5.6, r: 5.4 });
  }
  for (const t of [9, 29, 50]) add({ kind: 'goose', born: t, dies: t + 19, x: 0, y: 62 + r() * 40, z: 0, rise: 0, r: 4.6 });
  return out;
}

/** The target trial: bunches of balloons and the odd bullseye, hanging still beside the course where you can see them coming. */
export function courseTargets(isle: Island): Target[] {
  const r = rng(isle.seed ^ 0x3c04), out: Target[] = [], p = new Vector3(), at = new Vector3(), dir = new Vector3(), eye = new Vector3(), ray = new Vector3(), near: Near = { d: 99, n: new Vector3() };
  /** Room round it whatever's swinging or passing by, and nothing in the way from back along the course. */
  const fits = (s: number, m: number) => {
    for (let t = 0; t < 24; t += 1.5) if (isle.near(p, t, near).d < m) return false;
    isle.along(s - 130, eye);
    for (let k = 1; k < 24; k++) if (isle.solid(ray.lerpVectors(eye, p, k / 24), 0)) return false;
    return true;
  };
  const put = (kind: TargetKind, s: number, wide: number, up: number, size: number): boolean => {
    isle.along(s, at);
    isle.heading(s, dir);
    for (let k = 0; k < 40; k++) {
      const side = (r() < 0.5 ? -1 : 1) * wide * (0.45 + r() * 0.55);
      p.set(at.x - dir.z * side, at.y + up * (r() * 1.3 - 0.3), at.z + dir.x * side);
      if (p.y < size + 3 || out.some((o) => Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) < o.r + size + 1) || !fits(s, size + 1.5)) continue;
      out.push({ id: out.length, kind, born: -1000, dies: 1e6, x: p.x, y: p.y, z: p.z, rise: 0, salt: r(), r: size });
      return true;
    }
    return false;
  };
  // Nothing in the first stretch, while everyone's finding their feet.
  for (let s = 330, i = 0; s < isle.length - 60; s += 150, i++) {
    if (i % 3 === 2) put('bullseye', s, 34, 30, 5.4);
    else for (let k = 0; k < 2; k++) put('balloon', s + k * 9, 24, 15, 4.4);
  }
  return out;
}

export const alive = (g: Target, t: number) => t >= g.born && t < g.dies;

/** Where a target is, `t` seconds after GO. */
export function targetAt(g: Target, t: number, out: Vector3): Vector3 {
  const a = t - g.born;
  if (g.kind === 'goose') {
    // A big wandering loop round the lagoon, dodging up and down.
    const w = a * 0.36 * (g.salt < 0.5 ? 1 : -1) + g.salt * 20, R = 175 + Math.sin(a * 0.7 + g.salt * 9) * 60;
    return out.set(Math.cos(w) * R, g.y + Math.sin(a * 1.1) * 18, Math.sin(w) * R);
  }
  return out.set(g.x + Math.sin(a * 0.5 + g.salt * 6) * 5, g.y + g.rise * a, g.z + Math.cos(a * 0.42 + g.salt * 9) * 5);
}
