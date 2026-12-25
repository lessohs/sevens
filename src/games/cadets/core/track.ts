// The shape of a track: a list of segments (corners, climbs, loops, corkscrews) turned into a ribbon in space.
// Everything in the game lives in track space: s metres along it, x metres right of the centre line, y metres above
// the deck. `frame(s)` says where that is in the world, so a craft in a loop is as easy to fly as one on the flat.

import { clamp, lerp, smooth } from './math.ts';

/** Metres between stored samples. */
export const STEP = 4;
/** Straight deck before the start line and past the finish, so there's always road behind and ahead of the camera. */
export const LEAD_IN = 640;
export const RUN_OUT = 1600;
/** Usual distance from the centre line to the rail. */
export const HALF = 16;

export interface Seg {
  len: number;
  /** Degrees turned over the segment, + is right. */
  turn?: number;
  /** Metres climbed over the segment (the slope eases in and out). */
  rise?: number;
  /** A full loop: metres it shifts sideways so the exit clears the entry (+ right). */
  loop?: number;
  /** A full corkscrew: +1 rolls right, -1 left. */
  cork?: number;
  /** Half width at the end of this segment (stays until changed). */
  half?: number;
  /** Extra banking in degrees, on top of what the corner gives it (+ leans right). */
  bank?: number;
  /** A tunnel runs over this segment. */
  tunnel?: boolean;
  /** An island splits the deck in two along this segment: the fast, crowded side is +1 right or -1 left. */
  fork?: number;
}

export interface Frame {
  px: number; py: number; pz: number;
  /** Forward. */
  tx: number; ty: number; tz: number;
  /** Up out of the deck. */
  ux: number; uy: number; uz: number;
  /** Right. */
  rx: number; ry: number; rz: number;
  half: number;
}

export const newFrame = (): Frame => ({ px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: -1, ux: 0, uy: 1, uz: 0, rx: 1, ry: 0, rz: 0, half: HALF });

export interface Span {
  s0: number;
  s1: number;
}
export interface Fork extends Span {
  /** Which side is the fast one: +1 right, -1 left. */
  fast: number;
  /** Half width of the island at its thickest. */
  w: number;
}

const DEG = Math.PI / 180;
/** Rate shape over a segment: ramps up over the first quarter, holds, ramps down; its integral is 1. */
const EASE = 0.28;
function rate(u: number): number {
  const top = 1 / (1 - EASE);
  if (u < EASE) return top * smooth(u / EASE);
  if (u > 1 - EASE) return top * smooth((1 - u) / EASE);
  return top;
}
const CORK_R = 19;
/** Radians of bank per unit of curvature, and the most a corner leans. */
const BANK_K = 230;
const BANK_MAX = 42 * DEG;

export class Track {
  /** From the start line to the finish line. */
  readonly length: number;
  readonly n: number;
  readonly pos: Float32Array;
  readonly tan: Float32Array;
  readonly up: Float32Array;
  readonly halfs: Float32Array;
  /** Curvature sideways (+ right) and up (+ pulls you into the deck), 1/m. */
  readonly kh: Float32Array;
  readonly kv: Float32Array;
  /** Compass heading in radians (0 looks down -z, + turns right), steady through loops and corkscrews. */
  readonly head: Float32Array;
  readonly loops: Span[] = [];
  readonly corks: Span[] = [];
  readonly tunnels: Span[] = [];
  readonly forks: Fork[] = [];
  readonly corners: (Span & { dir: number; tight: number })[] = [];

  constructor(segs: readonly Seg[]) {
    let len = 0;
    for (const g of segs) len += g.len;
    this.length = Math.round(len / STEP) * STEP;
    const total = LEAD_IN + this.length + RUN_OUT;
    const n = (this.n = Math.ceil(total / STEP) + 2);
    const pos = (this.pos = new Float32Array(n * 3));
    const tan = (this.tan = new Float32Array(n * 3));
    const up = (this.up = new Float32Array(n * 3));
    this.halfs = new Float32Array(n);
    this.kh = new Float32Array(n);
    this.kv = new Float32Array(n);
    this.head = new Float32Array(n);

    let x = 0;
    let y = 0;
    let z = 0;
    let heading = 0;
    let half = HALF;
    let k = -1;
    let segStart = 0;
    let segHalf = HALF;
    const flat: Seg = { len: LEAD_IN };
    const tail: Seg = { len: RUN_OUT + 100 };
    let cur: Seg = flat;
    let segHeading = 0;
    const ups = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const d = i * STEP;
      while (d >= segStart + cur.len && cur !== tail) {
        segStart += cur.len;
        segHeading += (cur.turn ?? 0) * DEG;
        heading = segHeading;
        segHalf = half;
        k++;
        cur = k < segs.length ? segs[k] : tail;
        const s0 = segStart - LEAD_IN;
        const s1 = s0 + cur.len;
        if (cur !== tail) {
          if (cur.loop !== undefined) this.loops.push({ s0, s1 });
          if (cur.cork) this.corks.push({ s0, s1 });
          if (cur.tunnel) {
            const last = this.tunnels.at(-1);
            if (last && Math.abs(last.s1 - s0) < 1) last.s1 = s1;
            else this.tunnels.push({ s0, s1 });
          }
          if (cur.fork) this.forks.push({ s0: s0 + cur.len * 0.16, s1: s1 - cur.len * 0.16, fast: Math.sign(cur.fork), w: 5 });
          const turn = (cur.turn ?? 0) * DEG;
          if (Math.abs(turn) / cur.len > 0.0011 && Math.abs(turn) > 0.3) this.corners.push({ s0, s1, dir: Math.sign(turn), tight: Math.abs(turn) / cur.len });
        }
      }
      const u = clamp((d - segStart) / cur.len, 0, 1);
      const r = rate(u);
      const turn = (cur.turn ?? 0) * DEG;
      const kh = (turn / cur.len) * r;
      heading += kh * STEP;
      // The slope of a smooth climb, plus a full turn over for a loop.
      const slope = ((cur.rise ?? 0) / cur.len) * 6 * u * (1 - u);
      const slope2 = ((cur.rise ?? 0) / (cur.len * cur.len)) * 6 * (1 - 2 * u);
      const looping = cur.loop !== undefined;
      const loopAng = looping ? 2 * Math.PI * integral(u) : 0;
      const th = Math.atan(slope) + loopAng;
      half = cur.half !== undefined ? lerp(segHalf, cur.half, smooth(u * 1.6)) : segHalf;
      const dx = Math.sin(heading);
      const dz = -Math.cos(heading);
      const rx = Math.cos(heading);
      const rz = Math.sin(heading);
      const ct = Math.cos(th);
      const st = Math.sin(th);
      // Up is the forward direction turned a quarter over, which stays well behaved upside down.
      const ux = -st * dx;
      const uy = ct;
      const uz = -st * dz;
      let phi = clamp(kh * BANK_K, -BANK_MAX, BANK_MAX) + (cur.bank ?? 0) * DEG * smooth(Math.min(u, 1 - u) * 4);
      let ox = 0;
      let oy = 0;
      let oz = 0;
      if (looping) {
        const side = (cur.loop ?? 0) * smooth(u);
        ox += rx * side;
        oz += rz * side;
      }
      if (cur.cork) {
        const a = cur.cork * 2 * Math.PI * integral(u);
        phi += a;
        // Circle round an axis above the deck, always facing it.
        const c = Math.cos(a);
        const sn = Math.sin(a);
        ox += CORK_R * (ux * (1 - c) - rx * sn);
        oy += CORK_R * uy * (1 - c);
        oz += CORK_R * (uz * (1 - c) - rz * sn);
      }
      const c = Math.cos(phi);
      const sn = Math.sin(phi);
      ups[i * 3] = ux * c + rx * sn;
      ups[i * 3 + 1] = uy * c;
      ups[i * 3 + 2] = uz * c + rz * sn;
      pos[i * 3] = x + ox;
      pos[i * 3 + 1] = y + oy;
      pos[i * 3 + 2] = z + oz;
      this.halfs[i] = half;
      this.kh[i] = kh;
      this.head[i] = heading;
      this.kv[i] = slope2 / (1 + slope * slope) + (looping ? (2 * Math.PI * r) / cur.len : 0);
      x += dx * ct * STEP;
      y += st * STEP;
      z += dz * ct * STEP;
      // A shifted loop's carried offset becomes part of the line once the loop is done.
      const nextD = d + STEP;
      if (looping && nextD >= segStart + cur.len) {
        x += rx * (cur.loop ?? 0);
        z += rz * (cur.loop ?? 0);
      }
    }
    // Tangents from the finished positions (they include the loop shift and the corkscrew), ups squared off to them.
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(n - 1, i + 1) * 3;
      let tx = pos[b] - pos[a];
      let ty = pos[b + 1] - pos[a + 1];
      let tz = pos[b + 2] - pos[a + 2];
      const l = Math.hypot(tx, ty, tz) || 1;
      tx /= l;
      ty /= l;
      tz /= l;
      let ux = ups[i * 3];
      let uy = ups[i * 3 + 1];
      let uz = ups[i * 3 + 2];
      const dt = ux * tx + uy * ty + uz * tz;
      ux -= dt * tx;
      uy -= dt * ty;
      uz -= dt * tz;
      const ul = Math.hypot(ux, uy, uz) || 1;
      tan[i * 3] = tx;
      tan[i * 3 + 1] = ty;
      tan[i * 3 + 2] = tz;
      up[i * 3] = ux / ul;
      up[i * 3 + 1] = uy / ul;
      up[i * 3 + 2] = uz / ul;
    }
  }

  /** Where s metres past the start line is. Allocation free: fills `o`. */
  frame(s: number, o: Frame): Frame {
    const f = clamp((s + LEAD_IN) / STEP, 0, this.n - 1.001);
    const i = Math.floor(f);
    const t = f - i;
    const a = i * 3;
    const b = a + 3;
    const { pos, tan, up } = this;
    // Hermite in position (the chord would put visible corners in the ride at these speeds).
    const t2 = t * t;
    const t3 = t2 * t;
    const h1 = 2 * t3 - 3 * t2 + 1;
    const h2 = -2 * t3 + 3 * t2;
    const h3 = (t3 - 2 * t2 + t) * STEP;
    const h4 = (t3 - t2) * STEP;
    o.px = h1 * pos[a] + h2 * pos[b] + h3 * tan[a] + h4 * tan[b];
    o.py = h1 * pos[a + 1] + h2 * pos[b + 1] + h3 * tan[a + 1] + h4 * tan[b + 1];
    o.pz = h1 * pos[a + 2] + h2 * pos[b + 2] + h3 * tan[a + 2] + h4 * tan[b + 2];
    let tx = lerp(tan[a], tan[b], t);
    let ty = lerp(tan[a + 1], tan[b + 1], t);
    let tz = lerp(tan[a + 2], tan[b + 2], t);
    let l = 1 / (Math.hypot(tx, ty, tz) || 1);
    tx *= l;
    ty *= l;
    tz *= l;
    let ux = lerp(up[a], up[b], t);
    let uy = lerp(up[a + 1], up[b + 1], t);
    let uz = lerp(up[a + 2], up[b + 2], t);
    const d = ux * tx + uy * ty + uz * tz;
    ux -= d * tx;
    uy -= d * ty;
    uz -= d * tz;
    l = 1 / (Math.hypot(ux, uy, uz) || 1);
    ux *= l;
    uy *= l;
    uz *= l;
    o.tx = tx;
    o.ty = ty;
    o.tz = tz;
    o.ux = ux;
    o.uy = uy;
    o.uz = uz;
    o.rx = ty * uz - tz * uy;
    o.ry = tz * ux - tx * uz;
    o.rz = tx * uy - ty * ux;
    o.half = lerp(this.halfs[i], this.halfs[i + 1], t);
    return o;
  }

  private at(arr: Float32Array, s: number): number {
    const f = clamp((s + LEAD_IN) / STEP, 0, this.n - 1.001);
    const i = Math.floor(f);
    return lerp(arr[i], arr[i + 1], f - i);
  }
  halfAt(s: number) {
    return this.at(this.halfs, s);
  }
  heading(s: number) {
    return this.at(this.head, s);
  }
  /** Sideways curvature (+ right). */
  curve(s: number) {
    return this.at(this.kh, s);
  }
  /** Vertical curvature (+ pulls into the deck; - throws you off a crest). */
  crest(s: number) {
    return this.at(this.kv, s);
  }
  /** Half width of the fork's island at s (0 when there's none): it tapers to a point at both ends. */
  island(s: number): number {
    for (const f of this.forks) {
      if (s <= f.s0 || s >= f.s1) continue;
      return f.w * smooth(Math.min(s - f.s0, f.s1 - s) / 60);
    }
    return 0;
  }
  within(spans: readonly Span[], s: number, pad = 0): boolean {
    for (const p of spans) if (s > p.s0 - pad && s < p.s1 + pad) return true;
    return false;
  }
}

/** Integral of `rate` from 0 to u (0..1). */
function integral(u: number): number {
  const top = 1 / (1 - EASE);
  const ramp = (t: number) => t * t * t - (t * t * t * t) / 2; // integral of smoothstep
  if (u < EASE) return top * EASE * ramp(u / EASE);
  if (u > 1 - EASE) return 1 - top * EASE * ramp((1 - u) / EASE);
  return top * (EASE * 0.5 + (u - EASE));
}
