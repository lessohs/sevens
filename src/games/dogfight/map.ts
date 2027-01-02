// The island, made from a seed: a crescent of red rock round a lagoon, with a flooded canyon running through it. The
// course is one loop: off the carrier's deck, up the canyon, over the plateau, back down a second canyon, home past
// the sea stacks. Everything solid lives here, so what you see is exactly what you can hit. Same seed, same island.

import { Vector3 } from 'three';
import { styleOf, type Style } from './looks.ts';
import { rng } from './rules.ts';
import type { Near } from './flight.ts';

export const LAND = { half: 1300, cell: 4, n: 651, sea: 0 };
export const LAGOON = 330;
export const CARRIER = { length: 168, width: 38, deck: 18 };

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** Smooth random hills: value noise on whole-number corners, so every computer agrees on it. */
export class Noise {
  constructor(private seed: number) {}
  private at(x: number, y: number) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + this.seed) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
  }
  get(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    const a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
    const p = this.at(i, j), q = this.at(i + 1, j), r = this.at(i, j + 1), s = this.at(i + 1, j + 1);
    return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b;
  }
  /** Layers of it, -1..1 or so. */
  fbm(x: number, y: number, layers = 4) {
    let sum = 0, amp = 0.55;
    for (let k = 0; k < layers; k++) {
      sum += this.get(x, y) * amp;
      x = x * 2.03 + 17.1;
      y = y * 2.03 - 9.7;
      amp *= 0.5;
    }
    return sum;
  }
}

/** A solid shape: a fat line, or a box turned about the vertical. */
export type Solid =
  | { k: 'cap'; a: Vector3; b: Vector3; r: number }
  | { k: 'box'; c: Vector3; h: Vector3; yaw: number };

/** Something built on the course. `u` is how far round the loop, `solids` what you can crash into. */
export interface Prop {
  kind: 'arch' | 'aqueduct' | 'bridge' | 'needle' | 'mill' | 'hangar' | 'blimp' | 'ball' | 'carrier' | 'lighthouse';
  p: Vector3;
  yaw: number;
  /** Size, whatever that means for the kind; and a random number for its looks. */
  size: number;
  salt: number;
  solids: Solid[];
}

/** Solids that move with the clock. */
export interface Mover {
  prop: Prop;
  /** Everything it can ever touch is inside this ball. */
  c: Vector3;
  r: number;
  at(t: number): Solid[];
}

export interface Gate {
  p: Vector3;
  dir: Vector3;
  r: number;
  /** Metres round the loop. */
  s: number;
}

export interface Stack {
  x: number;
  z: number;
  r: number;
  h: number;
}

export const BLADES = 4;
export const millAngle = (salt: number, t: number) => t * 0.75 + salt * 6;
export const BALL = { rope: 34, r: 6.5, swing: 0.95 };
export const ballAngle = (salt: number, t: number) => Math.sin(t * 1.25 + salt * 6.3) * BALL.swing;
/** Where the train is along its bridge: -1 (before one end) to 1 (past the other). */
export const trainAt = (salt: number, t: number) => ((t / 15 + salt) % 1) * 2 - 1;

const Y = new Vector3(0, 1, 0);
/** `v` turned by `yaw`, moved to `p`. */
const place = (p: Vector3, yaw: number, x: number, y: number, z: number) => new Vector3(x, y, z).applyAxisAngle(Y, yaw).add(p);

const scratch = new Vector3(), scratch2 = new Vector3();
/** How far `p` is outside a solid (negative inside), and the way out. */
export function away(s: Solid, p: Vector3, n: Vector3): number {
  if (s.k === 'cap') {
    scratch.copy(s.b).sub(s.a);
    const len = scratch.lengthSq();
    const k = len ? clamp(scratch2.copy(p).sub(s.a).dot(scratch) / len) : 0;
    n.copy(p).sub(s.a).addScaledVector(scratch, -k);
    const d = n.length();
    if (d > 1e-5) n.divideScalar(d);
    else n.set(0, 1, 0);
    return d - s.r;
  }
  const cos = Math.cos(s.yaw), sin = Math.sin(s.yaw);
  const dx = p.x - s.c.x, dy = p.y - s.c.y, dz = p.z - s.c.z;
  const x = dx * cos - dz * sin, z = dx * sin + dz * cos;
  const qx = Math.abs(x) - s.h.x, qy = Math.abs(dy) - s.h.y, qz = Math.abs(z) - s.h.z;
  const sx = x < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1, sz = z < 0 ? -1 : 1;
  let nx = 0, ny = 0, nz = 0, d: number;
  if (qx <= 0 && qy <= 0 && qz <= 0) {
    d = Math.max(qx, qy, qz);
    if (d === qx) nx = sx;
    else if (d === qy) ny = sy;
    else nz = sz;
  } else {
    const ox = Math.max(0, qx), oy = Math.max(0, qy), oz = Math.max(0, qz);
    d = Math.hypot(ox, oy, oz);
    nx = (ox * sx) / d;
    ny = (oy * sy) / d;
    nz = (oz * sz) / d;
  }
  n.set(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
  return d;
}

/** How big a ball a solid fits in. */
function ballOf(s: Solid): { c: Vector3; r: number } {
  if (s.k === 'box') return { c: s.c, r: s.h.length() };
  return { c: s.a.clone().lerp(s.b, 0.5), r: s.a.distanceTo(s.b) / 2 + s.r };
}

const BIN = 64;

export class Island {
  readonly height: Float32Array;
  /** The loop, a point every few metres. */
  readonly path: Vector3[] = [];
  readonly step: number;
  readonly length: number;
  readonly gates: Gate[] = [];
  readonly props: Prop[] = [];
  readonly movers: Mover[] = [];
  readonly stacks: Stack[] = [];
  /** Flat-ish places to put a village: x, y, z, size. */
  readonly towns: Vector3[] = [];
  private bins = new Map<number, Solid[]>();
  private noise: Noise;

  /** What sort of place it is: the lie of the land and its colours. */
  readonly style: Style;

  constructor(readonly seed: number) {
    this.style = styleOf(seed);
    this.noise = new Noise(seed | 0);
    const r = rng(seed);

    // What's in the two canyons, shuffled. The narrow gaps need a straight run at them, so the loop goes calm there.
    const first: Prop['kind'][] = ['arch', 'ball', 'needle', 'bridge'], second: Prop['kind'][] = ['ball', 'needle', 'arch', 'bridge'];
    for (const list of [first, second]) for (let k = list.length - 1; k > 0; k--) {
      const j = Math.floor(r() * (k + 1));
      [list[k], list[j]] = [list[j], list[k]];
    }
    const course = [...first.map((kind, k) => ({ kind, u: 0.17 + k * 0.057 })), ...second.map((kind, k) => ({ kind, u: 0.69 + k * 0.036 }))];
    const calmAt = course.filter((c) => c.kind === 'needle').map((c) => c.u);

    // --- The loop. It starts (u = 0) at the south, out at sea, and goes round.
    const waves = [
      [2, 55 + r() * 20, r()],
      [3, 42 + r() * 18, r()],
      [5, 26 + r() * 10, r()],
      [8, 14 + r() * 6, r()],
      [11, 9 + r() * 5, r()],
    ];
    const raw: Vector3[] = [];
    const M = 1400;
    for (let i = 0; i < M; i++) {
      const u = i / M;
      // Straight and calm by the carrier, wriggly in the canyons.
      let calm = smooth(0.0, 0.1, Math.min(u, 1 - u));
      for (const c of calmAt) calm *= smooth(0.024, 0.056, Math.abs(u - c));
      let R = 640;
      for (const [k, a, f] of waves) R += Math.sin(Math.PI * 2 * (k * u + f)) * a * (k > 4 ? calm : 1);
      const th = Math.PI / 2 - u * Math.PI * 2;
      raw.push(new Vector3(Math.cos(th) * R, this.flightLevel(u), Math.sin(th) * R));
    }
    let total = 0;
    for (let i = 0; i < M; i++) total += raw[i].distanceTo(raw[(i + 1) % M]);
    this.length = total;
    const N = Math.round(total / 4);
    this.step = total / N;
    let i = 0, gone = 0, seg = raw[0].distanceTo(raw[1]);
    for (let k = 0; k < N; k++) {
      const s = k * this.step;
      while (gone + seg < s && i < M - 1) {
        gone += seg;
        i++;
        seg = raw[i].distanceTo(raw[(i + 1) % M]);
      }
      this.path.push(raw[i].clone().lerp(raw[(i + 1) % M], (s - gone) / seg));
    }

    this.placeStacks(r);
    this.height = new Float32Array(LAND.n * LAND.n);
    this.raise();
    this.build(r, course);

    // --- Gates, evenly round the loop; the first is just off the carrier's bow, and it's the finish line too.
    const G = Math.round(total / 205);
    const bow = CARRIER.length * 0.5 + 60;
    for (let g = 0; g < G; g++) {
      const s = this.clearOf((bow + (g * total) / G) % total);
      this.gates.push({ p: this.along(s), dir: this.heading(s), r: 21, s });
    }
  }

  /** Moves a gate so there's room between it and whatever comes next (you start again from here if you crash). */
  private clearOf(s: number): number {
    for (const p of this.props) {
      if (p.kind === 'blimp' || p.kind === 'carrier' || p.kind === 'lighthouse') continue;
      const to = this.nearest(p.p.x, p.p.z), at = to.s;
      if (Math.abs(to.d) > 60) continue;
      const gap = at - s, run = p.kind === 'needle' ? 125 : 80;
      if (gap > -26 && gap < run) return gap < 26 ? at + 30 : at - run;
    }
    return s;
  }

  /** How high the course flies at `u` round the loop. */
  private flightLevel(u: number): number {
    const up = smooth(0.43, 0.53, u) * (1 - smooth(0.615, 0.69, u));
    const deck = 1 - smooth(0.02, 0.09, Math.min(u, 1 - u));
    return lerp(28 + Math.sin(u * 44) * 5, CARRIER.deck + 15, deck) + up * 104;
  }

  /** The point `s` metres round the loop. */
  along(s: number, out = new Vector3()): Vector3 {
    const f = (((s % this.length) + this.length) % this.length) / this.step;
    const i = Math.floor(f) % this.path.length;
    return out.copy(this.path[i]).lerp(this.path[(i + 1) % this.path.length], f - Math.floor(f));
  }
  heading(s: number, out = new Vector3()): Vector3 {
    return this.along(s + 5, out).sub(this.along(s - 5, scratch2)).normalize();
  }

  /** The nearest spot on the loop: metres round it, and how far off to the side (flat, outward is positive). */
  nearest(x: number, z: number, hint = -1): { s: number; d: number } {
    const P = this.path, n = P.length;
    let best = 1e18, at = 0;
    const look = (i: number) => {
      const p = P[((i % n) + n) % n], dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        at = ((i % n) + n) % n;
      }
    };
    if (hint >= 0) {
      const h = Math.round(hint / this.step);
      for (let i = h - 40; i <= h + 40; i++) look(i);
    } else {
      for (let i = 0; i < n; i += 10) look(i);
      const c = at;
      for (let i = c - 10; i <= c + 10; i++) look(i);
    }
    const p = P[at];
    const outward = x * x + z * z > p.x * p.x + p.z * p.z ? 1 : -1;
    return { s: at * this.step, d: Math.sqrt(best) * outward };
  }

  // --- The land -------------------------------------------------------------------------------------------------

  private placeStacks(r: () => number) {
    // Pillars of rock: a slalom on the way home, and cover in the lagoon.
    const L = this.length;
    let sideOf = r() < 0.5 ? 1 : -1;
    for (const u of [0.862, 0.888, 0.914, 0.94, 0.066, 0.092]) {
      const p = this.along(u * L), t = this.heading(u * L);
      const rad = 12 + r() * 9, off = (rad + 23 + r() * 8) * sideOf;
      this.stacks.push({ x: p.x - t.z * off, z: p.z + t.x * off, r: rad, h: 58 + r() * 50 });
      if (r() < 0.6) this.stacks.push({ x: p.x + t.z * (off * 1.5 + 14 * sideOf), z: p.z - t.x * (off * 1.5 + 14 * sideOf), r: 9 + r() * 7, h: 30 + r() * 40 });
      sideOf = -sideOf;
    }
    // The lagoon is where the fighting happens: how much there is to hide behind depends on the place.
    const { stacks, middle } = this.style.land;
    for (let k = 0; k < stacks; k++) {
      const a = r() * Math.PI * 2, d = middle === 'peak' || middle === 'volcano' ? 190 + r() * 130 : 70 + r() * 230;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (this.stacks.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + (stacks > 12 ? 44 : 70))) continue;
      this.stacks.push({ x, z, r: 11 + r() * 13, h: 55 + r() * 75 });
    }
  }

  private raise() {
    const { n, cell, half } = LAND, N = this.noise, H = this.height, L = this.length;
    const stacks = this.stacks, S = this.style.land;
    for (let j = 0; j < n; j++) {
      const z = j * cell - half;
      for (let i = 0; i < n; i++) {
        const x = i * cell - half, R = Math.hypot(x, z);
        let h = -30;
        if (R > LAGOON - 120 && R < 1190) {
          const wx = x + N.fbm(x / 120, z / 120, 3) * 26, wz = z + N.fbm(x / 120 + 40, z / 120 - 31, 3) * 26;
          const near = this.nearest(wx, wz), u = near.s / L, d = near.d;
          // Which part of the loop has land beside it: all of it but the south, where the sea comes in.
          const land = smooth(0.105, 0.165, u) * (1 - smooth(0.795, 0.85, u));
          if (land > 0) {
            const wide = N.fbm(x / 260 - 7, z / 260 + 3, 3);
            const edge = d < 0 ? 200 + wide * 60 + d : 300 + wide * 110 - d;
            const shore = edge * 1 - (1 - land) * 330;
            const m = smooth(-10, d < 0 ? 46 : 120, shore + N.fbm(x / 44, z / 44, 3) * 22);
            const crag = S.crag && 1 - Math.abs(N.fbm(x / 130 - 3, z / 130 + 5, 3));
            const top = S.top + N.fbm(x / 270, z / 270, 4) * S.vary + Math.max(0, N.fbm(x / 150 + 9, z / 150, 3)) * S.peak + crag ** 4 * S.crag;
            h = lerp(-30, Math.max(34, top), m);
            // The corridor: a flooded canyon, or a clear way over the plateau. Its walls are never closer than this.
            const y = this.path[Math.round(near.s / this.step) % this.path.length].y;
            const floor = y > 46 ? y - 34 : -6;
            const w = (y > 46 ? 50 : 36) + N.fbm(x / 90 + 70, z / 90, 3) * 9;
            const wall = smooth(w, w + S.wall, Math.abs(d) + N.fbm(x / 26, z / 26, 3) * 9);
            h = Math.min(h, lerp(floor, 400, wall * wall * 0.62));
            // Ledges: the rock steps up in bands, like it was laid down in layers.
            if (h > 4) {
              const band = S.band, t = h / band + N.get(x / 200, z / 200) * 0.35, k = Math.floor(t), f = t - k;
              h = lerp(h, (k + smooth(0.52, 0.98, f) - (t - h / band)) * band, S.steps);
            }
            h += N.fbm(x / 24, z / 24, 3) * (h > 0 ? 3.2 : 1);
          }
        }
        if (R < 300 && S.middle) h = Math.max(h, this.centre(x, z, R));
        for (const s of stacks) {
          const dx = x - s.x, dz = z - s.z, d2 = dx * dx + dz * dz;
          if (d2 > (s.r + 26) * (s.r + 26)) continue;
          const d = Math.sqrt(d2) + N.fbm(x / 13 + s.x, z / 13, 3) * 5;
          const pillar = s.h * (1 - smooth(s.r * 0.72, s.r + 5, d)) + 9 * (1 - smooth(s.r, s.r + 18, d)) - 30 * smooth(s.r + 6, s.r + 20, d);
          h = Math.max(h, pillar + N.fbm(x / 9, z / 9, 2) * 4 * (pillar > 6 ? 1 : 0));
        }
        H[j * n + i] = h;
      }
    }
    // Take the staircase off the steep walls.
    const was = new Float32Array(H.length);
    for (let pass = 0; pass < 2; pass++) {
      was.set(H);
      for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
        const k = j * n + i, h = was[k];
        if (h < -28 && was[k + 1] < -28) continue;
        H[k] = h * 0.44 + (was[k - 1] + was[k + 1] + was[k - n] + was[k + n]) * 0.1 + (was[k - n - 1] + was[k - n + 1] + was[k + n - 1] + was[k + n + 1]) * 0.04;
      }
    }
  }

  /** Something in the middle of the lagoon to fight round. */
  private centre(x: number, z: number, R: number): number {
    const N = this.noise, d = Math.max(0, R + N.fbm(x / 38, z / 38, 3) * 15), deep = -30;
    switch (this.style.land.middle) {
      case 'peak': {
        const k = 1 - d / 128;
        return k < 0 ? deep : lerp(deep, 205, Math.pow(k, 1.15)) + (1 - Math.abs(N.fbm(x / 46, z / 46, 3))) ** 3 * 26 * smooth(0, 0.3, k) - 16;
      }
      case 'volcano':
        // A bowl at the top, wide enough to dive into and pull out of.
        if (d < 62) return lerp(26, 118, smooth(22, 60, d));
        return d > 165 ? deep : lerp(deep, 118, Math.pow(1 - (d - 62) / 103, 1.35));
      case 'walls': {
        // Six walls like the spokes of a wheel, with gaps to slip between.
        const turn = (Math.PI * 2) / 6, a = Math.atan2(z, x) + (this.seed % 6) * 0.17, k = Math.round(a / turn), off = Math.abs(a - k * turn), far = k % 2 ? 1 : 0;
        const wide = Math.abs(Math.sin(off)) * R + N.fbm(x / 20, z / 20, 3) * 6, long = smooth(84 + far * 50, 98 + far * 50, d) * (1 - smooth(212 + far * 50, 228 + far * 50, d));
        return lerp(deep, 74 + N.get(k * 3.7, 2) * 24, (1 - smooth(8, 17, wide)) * long);
      }
    }
    return deep;
  }

  /** Height of the ground (below 0 is sea bed). */
  ground(x: number, z: number): number {
    const { n, cell, half } = LAND;
    const fx = (x + half) / cell, fz = (z + half) / cell;
    if (fx < 0 || fz < 0 || fx >= n - 1 || fz >= n - 1) return -30;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i, H = this.height;
    // The same two triangles the picture draws.
    return u + v < 1 ? H[k] + (H[k + 1] - H[k]) * u + (H[k + n] - H[k]) * v : H[k + n + 1] + (H[k + n] - H[k + n + 1]) * (1 - u) + (H[k + 1] - H[k + n + 1]) * (1 - v);
  }
  slope(x: number, z: number, n: Vector3): Vector3 {
    const e = LAND.cell;
    return n.set(this.ground(x - e, z) - this.ground(x + e, z), 2 * e, this.ground(x, z - e) - this.ground(x, z + e)).normalize();
  }

  // --- What's built on it ---------------------------------------------------------------------------------------

  private build(r: () => number, course: readonly { kind: Prop['kind']; u: number }[]) {
    const L = this.length;
    const spot = (u: number) => {
      const p = this.along(u * L), d = this.heading(u * L);
      return { p, yaw: Math.atan2(-d.x, -d.z) };
    };
    const add = (kind: Prop['kind'], p: Vector3, yaw: number, size: number, solids: Solid[]) => {
      const prop: Prop = { kind, p, yaw, size, salt: r(), solids };
      this.props.push(prop);
      for (const s of solids) this.file(s);
      return prop;
    };

    // The carrier: the lobby, the launch deck and the finish line.
    {
      const { p, yaw } = spot(0), base = new Vector3(p.x, 0, p.z);
      const { length, width, deck } = CARRIER;
      add('carrier', base, yaw, length, [
        { k: 'box', c: place(base, yaw, 0, deck / 2 - 2, 0), h: new Vector3(width / 2, deck / 2 + 2, length / 2), yaw },
        { k: 'box', c: place(base, yaw, width / 2 + 4, deck + 9, 14), h: new Vector3(4, 9, 15), yaw },
        { k: 'cap', a: place(base, yaw, width / 2 + 4, deck + 18, 12), b: place(base, yaw, width / 2 + 4, deck + 36, 12), r: 1.6 },
      ]);
    }

    const arch = (u: number, at = spot(u)) => {
      const { p, yaw } = at, base = new Vector3(p.x, 0, p.z);
      const span = 56 + r() * 10, rise = p.y + 25 + r() * 10, fat = 7.5 + r() * 3, bits: Solid[] = [];
      let last: Vector3 | null = null;
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI;
        const q = place(base, yaw, -Math.cos(a) * span, Math.pow(Math.sin(a), 0.7) * (rise + 14) - 14, Math.sin(a * 2) * 5);
        if (last) bits.push({ k: 'cap', a: last, b: q, r: fat * (1 + 0.35 * Math.abs(Math.cos(a))) });
        last = q;
      }
      return add('arch', base, yaw, rise, bits);
    };
    const ball = (u: number) => {
      const a = arch(u), c = this.along(u * L);
      const hang = new Vector3(c.x, c.y + 26, c.z);
      const prop = add('ball', hang, a.yaw, BALL.r, []);
      const across = new Vector3(1, 0, 0).applyAxisAngle(Y, a.yaw);
      const one: Solid = { k: 'cap', a: hang.clone(), b: new Vector3(), r: 0.5 }, two: Solid = { k: 'cap', a: new Vector3(), b: new Vector3(), r: BALL.r };
      this.movers.push({
        prop, c: hang, r: BALL.rope + BALL.r + 2,
        at: (t) => {
          const k = ballAngle(prop.salt, t);
          one.b.copy(hang).addScaledVector(across, Math.sin(k) * BALL.rope).addScaledVector(Y, -Math.cos(k) * BALL.rope);
          two.a.copy(one.b);
          two.b.copy(one.b);
          return [one, two];
        },
      });
    };
    const aqueduct = (u: number) => {
      const { p, yaw } = spot(u), base = new Vector3(p.x, 0, p.z), top = p.y + 27, bits: Solid[] = [];
      for (let k = -3; k < 3; k++) {
        const x = (k + 0.5) * 38;
        bits.push({ k: 'box', c: place(base, yaw, x, top / 2 - 6, 0), h: new Vector3(3.6, top / 2 + 6, 4), yaw });
        // The shoulders of each opening, so the top corners are round.
        for (const s of [-1, 1]) bits.push({ k: 'cap', a: place(base, yaw, x + s * 5, top - 5, 0), b: place(base, yaw, x + s * 12, top + 1, 0), r: 3.4 });
      }
      bits.push({ k: 'box', c: place(base, yaw, 0, top + 9, 0), h: new Vector3(136, 9, 4), yaw });
      add('aqueduct', base, yaw, top, bits);
    };
    const bridge = (u: number) => {
      const { p, yaw } = spot(u), base = new Vector3(p.x, 0, p.z), top = p.y + 21, bits: Solid[] = [];
      bits.push({ k: 'box', c: place(base, yaw, 0, top, 0), h: new Vector3(130, 2.4, 4), yaw });
      for (const x of [-96, -64, -30, 30, 64, 96]) bits.push({ k: 'box', c: place(base, yaw, x, top / 2 - 6, 0), h: new Vector3(3, top / 2 + 6, 5), yaw });
      const prop = add('bridge', base, yaw, top, bits);
      const cars: Solid[] = Array.from({ length: 5 }, () => ({ k: 'box' as const, c: new Vector3(), h: new Vector3(6, 3.4, 2.6), yaw }));
      this.movers.push({
        prop, c: place(base, yaw, 0, top, 0), r: 210,
        at: (t) => {
          const x = trainAt(prop.salt, t) * 200;
          cars.forEach((c, k) => c.k === 'box' && c.c.copy(place(base, yaw, x - k * 13.5, top + 6, 0)));
          return cars;
        },
      });
    };
    // Two blades of rock with a gap narrower than your wings: go through on your side, or round the outside.
    const needle = (u: number) => {
      const { p, yaw } = spot(u), base = new Vector3(p.x, 0, p.z), h = p.y + 34, bits: Solid[] = [];
      for (const s of [-1, 1]) bits.push({ k: 'box', c: place(base, yaw, s * 9.9, h / 2 - 5, 0), h: new Vector3(5.2, h / 2 + 5, 9), yaw });
      add('needle', base, yaw, h, bits);
    };
    const mill = (u: number, s: number) => {
      const { p, yaw } = spot(u);
      const base = place(new Vector3(p.x, 0, p.z), yaw, s * 29, 0, 0);
      base.y = this.ground(base.x, base.z) - 2;
      const hub = Math.max(24, p.y - base.y + 2), blade = 21;
      const prop = add('mill', base, yaw, hub, [{ k: 'cap', a: base.clone(), b: base.clone().setY(base.y + hub), r: 6 }]);
      const c = place(base, yaw, 0, hub, 8.5), across = new Vector3(1, 0, 0).applyAxisAngle(Y, yaw);
      const arms: Solid[] = Array.from({ length: BLADES }, () => ({ k: 'cap' as const, a: c, b: new Vector3(), r: 1.5 }));
      this.movers.push({
        prop, c, r: blade + 3,
        at: (t) => {
          const a = millAngle(prop.salt, t);
          arms.forEach((arm, k) => {
            const b = a + (k / BLADES) * Math.PI * 2;
            if (arm.k === 'cap') arm.b.copy(c).addScaledVector(across, Math.cos(b) * blade).addScaledVector(Y, Math.sin(b) * blade);
          });
          return arms;
        },
      });
    };
    const hangar = (u: number) => {
      const { p, yaw } = spot(u), base = new Vector3(p.x, p.y - 13, p.z);
      // The ground comes up to meet it.
      this.flatten(base, 34, 60);
      add('hangar', base, yaw, 32, [
        { k: 'box', c: place(base, yaw, -17.5, 9, 0), h: new Vector3(1.5, 11, 24), yaw },
        { k: 'box', c: place(base, yaw, 17.5, 9, 0), h: new Vector3(1.5, 11, 24), yaw },
        { k: 'box', c: place(base, yaw, -10, 23.5, 0), h: new Vector3(9, 1.5, 24), yaw },
        { k: 'box', c: place(base, yaw, 10, 23.5, 0), h: new Vector3(9, 1.5, 24), yaw },
        { k: 'box', c: place(base, yaw, 0, 28, 0), h: new Vector3(9, 3, 24), yaw },
      ]);
    };
    const blimp = (u: number, off: number) => {
      const { p, yaw } = spot(u), base = place(new Vector3(p.x, -4, p.z), yaw, off, 0, 0), top = p.y + 30 + r() * 26;
      const c = new Vector3(base.x, top, base.z);
      add('blimp', c, yaw + r() * 0.8 - 0.4, 1, [
        { k: 'cap', a: base, b: c, r: 0.45 },
        { k: 'cap', a: place(c, yaw, 0, 6, -8), b: place(c, yaw, 0, 6, 8), r: 6.5 },
      ]);
    };

    // The first canyon teaches, the plateau is a joke, the second canyon is mean.
    const make: Partial<Record<Prop['kind'], (u: number) => unknown>> = { arch, ball, needle, bridge };
    for (const c of course) make[c.kind]!(c.u);
    for (let k = 0, t = 0; k < this.style.land.arches && t < 80; t++) {
      const a = r() * Math.PI * 2, d = 60 + r() * 200, p = new Vector3(Math.cos(a) * d, 20 + r() * 22, Math.sin(a) * d), yaw = r() * Math.PI;
      const out = [-1, 0, 1].map((x) => new Vector3(x * 58, 0, 0).applyAxisAngle(Y, yaw).add(p));
      if (this.stacks.some((s) => out.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < s.r + 24)) || this.props.some((o) => Math.hypot(o.p.x - p.x, o.p.z - p.z) < 125)) continue;
      arch(0, { p, yaw });
      k++;
    }
    aqueduct(0.405);
    let s = r() < 0.5 ? 1 : -1;
    for (const u of [0.528, 0.547, 0.566]) mill(u, (s = -s));
    hangar(0.598);
    for (const [u, off] of [[0.875, -26], [0.882, 24], [0.901, -12], [0.927, 17], [0.953, -20], [0.958, 22], [0.108, -24], [0.114, 20]]) blimp(u, off * (0.85 + r() * 0.3));

    // The lighthouse, on the tip of the crescent.
    {
      const tip = this.along(0.835 * L), at = new Vector3(tip.x * 1.17, 0, tip.z * 1.17);
      at.y = Math.max(2, this.ground(at.x, at.z)) - 2;
      add('lighthouse', at, 0, 40, [{ k: 'cap', a: at.clone(), b: at.clone().setY(at.y + 40), r: 5 }]);
    }
    // Somewhere to live.
    for (let tries = 0; tries < 700 && this.towns.length < 46; tries++) {
      const u = 0.5 + r() * 0.13, q = this.along(u * L), t = this.heading(u * L), off = (r() < 0.5 ? -1 : 1) * (52 + r() * 60);
      const x = q.x - t.z * off, z = q.z + t.x * off, y = this.ground(x, z);
      if (y < 40 || y > q.y + 4 || this.slope(x, z, scratch).y < 0.86) continue;
      if (this.towns.some((o) => Math.hypot(o.x - x, o.z - z) < 15)) continue;
      if (this.props.some((o) => Math.hypot(o.p.x - x, o.p.z - z) < 34)) continue;
      const at = new Vector3(x, y, z);
      this.towns.push(at);
      this.file({ k: 'box', c: new Vector3(x, y + 4, z), h: new Vector3(5, 5, 5), yaw: 0 });
    }
  }

  private flatten(c: Vector3, inner: number, outer: number) {
    const { n, cell, half } = LAND;
    const i0 = Math.max(0, Math.floor((c.x - outer + half) / cell)), i1 = Math.min(n - 1, Math.ceil((c.x + outer + half) / cell));
    const j0 = Math.max(0, Math.floor((c.z - outer + half) / cell)), j1 = Math.min(n - 1, Math.ceil((c.z + outer + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(i * cell - half - c.x, j * cell - half - c.z), k = j * n + i;
      this.height[k] = lerp(this.height[k], c.y, 1 - smooth(inner, outer, d));
    }
  }

  /** Files a still solid under every square of the map it touches. */
  private file(s: Solid) {
    const { c, r } = ballOf(s), n = new Vector3(), mid = new Vector3();
    for (let i = Math.floor((c.x - r - 20) / BIN); i <= Math.floor((c.x + r + 20) / BIN); i++)
      for (let j = Math.floor((c.z - r - 20) / BIN); j <= Math.floor((c.z + r + 20) / BIN); j++) {
        mid.set((i + 0.5) * BIN, c.y, (j + 0.5) * BIN);
        if (s.k === 'box') mid.y = clamp(mid.y, s.c.y - s.h.y, s.c.y + s.h.y);
        if (s.k === 'box' && away(s, mid, n) > BIN * 0.71 + 20) continue;
        const key = (i + 512) * 1024 + j + 512;
        let bin = this.bins.get(key);
        if (!bin) this.bins.set(key, (bin = []));
        bin.push(s);
      }
  }

  private still(x: number, z: number): readonly Solid[] {
    return this.bins.get((Math.floor(x / BIN) + 512) * 1024 + Math.floor(z / BIN) + 512) ?? NONE;
  }

  /**
   * The nearest solid thing to `p` at room time `t`, within about 20 m: how far (negative: inside it) and the way out.
   */
  near(p: Vector3, t: number, out: Near): Near {
    const g = this.ground(p.x, p.z);
    this.slope(p.x, p.z, out.n);
    out.d = (p.y - g) * Math.max(0.35, out.n.y);
    if (p.y < out.d) {
      out.d = p.y;
      out.n.set(0, 1, 0);
    }
    for (const s of this.still(p.x, p.z)) {
      const d = away(s, p, side);
      if (d < out.d) {
        out.d = d;
        out.n.copy(side);
      }
    }
    for (const m of this.movers) {
      if (m.c.distanceToSquared(p) > (m.r + 20) * (m.r + 20)) continue;
      for (const s of m.at(t)) {
        const d = away(s, p, side);
        if (d < out.d) {
          out.d = d;
          out.n.copy(side);
        }
      }
    }
    return out;
  }

  /** Is `p` inside something? (Cheap: for bullets.) 0 no, 1 water, 2 rock or a building. */
  solid(p: Vector3, t: number): 0 | 1 | 2 {
    if (p.y < 0) return 1;
    if (p.y < this.ground(p.x, p.z)) return 2;
    for (const s of this.still(p.x, p.z)) if (away(s, p, side) < 0) return 2;
    for (const m of this.movers) if (m.c.distanceToSquared(p) < m.r * m.r) for (const s of m.at(t)) if (away(s, p, side) < 0) return 2;
    return 0;
  }

  /** Where pilot number `i` waits on the carrier's deck, and which way that points. */
  deckSpot(i: number): { p: Vector3; dir: Vector3 } {
    const c = this.props[0], dir = new Vector3(0, 0, -1).applyAxisAngle(Y, c.yaw);
    const col = (i % 3) - 1, row = Math.floor(i / 3);
    return { p: place(c.p, c.yaw, col * 11.6, CARRIER.deck + 2.1, -CARRIER.length / 2 + 16 + row * 13), dir };
  }
}

const side = new Vector3();
const NONE: readonly Solid[] = [];
