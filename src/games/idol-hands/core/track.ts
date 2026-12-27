// The endless path. It's a chain of straight pieces joined by square corners, laid out from a seed so every player's
// screen builds the same one. Positions on it are "track space": which piece, `s` metres along it, `x` metres right of
// the middle, `y` metres above the stone. Only this file knows how that turns into the world.
//
// At a fork the path splits left and right round a rectangle and meets itself again on the far side. Both ways are the
// same length, so friends who split up come back together.

import { type Course, layCourse } from './course.ts';
import { clamp, lerp, mix, range, type Rng, rng, smooth } from './rng.ts';

/** How wide the path is, and half of that. */
export const WIDE = 7;
export const HALF = WIDE / 2;
/** 0 is "forward" (the world's -Z), then clockwise: 1 is right (+X), 2 back, 3 left. */
export type Dir = 0 | 1 | 2 | 3;
export const FX = [0, 1, 0, -1] as const;
export const FZ = [-1, 0, 1, 0] as const;
/** Left, right, or 0: a fork, take your pick. */
export type Turn = -1 | 0 | 1;
/** Which way round a fork: 0 left, 1 right (everywhere else it's 0). */
export type Alt = 0 | 1;

export const BIOMES = ['overgrowth', 'murk', 'shivers', 'oven', 'cloudnine'] as const;
export type Biome = 0 | 1 | 2 | 3 | 4;
/** Metres between shrines (each one starts a new place and brings the fallen back). */
export const SHRINE_EVERY = 480;

export interface Seg {
  i: number;
  alt: Alt;
  h: Dir;
  /** The middle of the corner it starts from. */
  x: number;
  z: number;
  y0: number;
  y1: number;
  /** Corner middle to corner middle. */
  len: number;
  /** How far the start is from the very beginning. */
  s0: number;
  biome: Biome;
  /** The turn at its far end. */
  turn: Turn;
  /** Which leg of a fork it is (1 to 3), or 0. */
  leg: 0 | 1 | 2 | 3;
  /** A shrine piece: where along it the gate stands (else -1), and which shrine it is. */
  gate: number;
  shrine: number;
  /** The steps, if it climbs or drops: from `s` a to b. */
  step: { a: number; b: number } | null;
  /** The far corner's outer edge is a wall (you splat) or open air (you fall). */
  wall: boolean;
  course: Course;
}

/** How fast everyone runs after `S` metres: a jog at first, flat out by a few kilometres. */
export const speedAt = (S: number) => 10.4 + 10.6 * (1 - Math.exp(-Math.max(0, S) / 2700));

export const turnDir = (h: Dir, t: Turn): Dir => ((h + t + 4) % 4) as Dir;

interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
/** Clear space kept round every piece so the scenery of one never lands on another. */
const CLEAR = 17;
const hits = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
const boxOf = (x: number, z: number, h: Dir, len: number, grow: number): Box => {
  const x2 = x + FX[h] * len;
  const z2 = z + FZ[h] * len;
  return { x0: Math.min(x, x2) - grow, x1: Math.max(x, x2) + grow, z0: Math.min(z, z2) - grow, z1: Math.max(z, z2) + grow };
};

export class Track {
  /** One entry per piece; two for a piece that's part of a fork (left way, right way). */
  readonly segs: Seg[][] = [];
  private r: Rng;
  /** Where the next piece starts. */
  private at = { x: 0, z: 0, y: 0, h: 0 as Dir, s: 0 };
  private boxes: { i: number; b: Box }[] = [];
  private shrines = 0;
  private sinceFork = 0;

  constructor(readonly seed: number) {
    this.r = rng(mix(seed, 77));
  }

  seg(i: number, alt: Alt = 0): Seg {
    while (this.segs.length <= i + 1) this.grow();
    const s = this.segs[i];
    return s[alt] ?? s[0];
  }

  /** The piece that holds distance `S` (from the start), and how far along it. */
  find(S: number): { i: number; s: number } {
    let i = 0;
    while (true) {
      const g = this.seg(i);
      if (S < g.s0 + g.len) return { i, s: S - g.s0 };
      i++;
    }
  }

  private grow() {
    const r = this.r;
    const n = this.segs.length;
    const { x, z, y, h, s } = this.at;
    const v = speedAt(s);
    const biome = (this.shrines % BIOMES.length) as Biome;
    if (n === 0) {
      const turn: Turn = r() < 0.5 ? -1 : 1;
      this.lay([{ x, z, h, len: 78, y0: 0, y1: 0, turn, leg: 0, alt: 0, wall: true, biome }], s);
      this.follow(turn);
      return;
    }
    const due = s >= (this.shrines + 1) * SHRINE_EVERY;
    if (due) {
      this.shrines++;
      const len = 58;
      const turn = this.choose(x, z, h, len);
      this.lay([{ x, z, h, len, y0: y, y1: y, turn, leg: 0, alt: 0, wall: true, biome: (this.shrines % BIOMES.length) as Biome }], s, this.shrines);
      this.follow(turn);
      return;
    }
    this.sinceFork++;
    // A fork, now and then, when there's room for the whole rectangle and no shrine about to land in the middle of it.
    const legA = Math.round(range(r, 27, 33) + (v - 10) * 0.9);
    const legB = Math.round(v * range(r, 3.2, 4.4));
    const lead = Math.round(v * range(r, 3, 4));
    const wants = n > 4 && this.sinceFork > 3 && r() < 0.55 && s + lead + legA * 2 + legB < (this.shrines + 1) * SHRINE_EVERY + 40;
    if (wants && this.room(x, z, h, lead, legA, legB)) {
      this.sinceFork = 0;
      this.lay([{ x, z, h, len: lead, y0: y, y1: y, turn: 0, leg: 0, alt: 0, wall: true, biome }], s);
      const a = this.at;
      const start = { ...a };
      // One way round goes up, the other down, by the same amount.
      const lift = r() < 0.65 ? (r() < 0.5 ? 1 : -1) * range(r, 2.5, 4) : 0;
      let S = start.s;
      const ways = ([-1, 1] as const).map((d, k) => ({ d, alt: k as Alt, x: start.x, z: start.z, h: turnDir(start.h, d), lift: k ? -lift : lift }));
      const legs: [number, (d: -1 | 1) => Turn][] = [
        [legA, (d) => -d as Turn],
        [legB, (d) => -d as Turn],
        [legA, (d) => d],
      ];
      legs.forEach(([len, turn], k) => {
        const parts = ways.map((w) => {
          const y0 = start.y + (k === 0 ? 0 : w.lift);
          const y1 = start.y + (k === 2 ? 0 : w.lift);
          const part = { x: w.x, z: w.z, h: w.h, len, y0, y1, turn: turn(w.d), leg: (k + 1) as 1 | 2 | 3, alt: w.alt, wall: r() < 0.6, biome };
          w.x += FX[w.h] * len;
          w.z += FZ[w.h] * len;
          w.h = turnDir(w.h, part.turn);
          return part;
        });
        this.lay(parts, S);
        S += len;
      });
      this.at = { x: ways[0].x, z: ways[0].z, y: start.y, h: start.h, s: S };
      return;
    }
    const len0 = n < 4 ? [0, 52, 56, 60][n] : Math.round(v * range(r, 3.5, 6.2));
    const { len, turn } = this.wayOut(x, z, h, len0);
    let y1 = y;
    if (n > 3 && len > 48 && r() < 0.42) y1 = y + (r() < 0.45 || y < -14 ? 1 : -1) * (y > 14 ? -1 : 1) * range(r, 2, 4.5);
    this.lay([{ x, z, h, len, y0: y, y1, turn, leg: 0, alt: 0, wall: r() < 0.62, biome }], s);
    this.follow(turn);
  }

  /** After a corner: face the new way. */
  private follow(turn: Turn) {
    this.at.h = turnDir(this.at.h, turn);
  }

  private lay(parts: (Pick<Seg, 'x' | 'z' | 'h' | 'len' | 'y0' | 'y1' | 'turn' | 'leg' | 'alt' | 'wall' | 'biome'>)[], s0: number, shrine = 0) {
    const i = this.segs.length;
    const out = parts.map((p): Seg => {
      const climb = Math.abs(p.y1 - p.y0);
      const run = climb ? clamp(climb * 3.4, 8, p.len - WIDE - 8) : 0;
      const mid = p.len * lerp(0.38, 0.62, rng(mix(this.seed, i, 5))());
      const a = clamp(mid - run / 2, HALF + 3, p.len - HALF - 3 - run);
      const seg: Seg = { ...p, i, s0, gate: shrine ? 15 : -1, shrine, step: climb ? { a, b: a + run } : null, course: null as unknown as Course };
      return seg;
    });
    for (const seg of out) {
      seg.course = layCourse(seg, mix(this.seed, i, seg.alt, 1234), speedAt(s0));
      this.boxes.push({ i, b: boxOf(seg.x, seg.z, seg.h, seg.len, CLEAR) });
    }
    this.segs.push(out);
    const p = out[0];
    this.at = { x: p.x + FX[p.h] * p.len, z: p.z + FZ[p.h] * p.len, y: p.y1, h: p.h, s: s0 + p.len };
    this.boxes = this.boxes.filter((b) => b.i > i - 16);
  }

  /** Would a piece from the end of this one, turned `t`, be clear of everything laid lately? */
  private free(x: number, z: number, h: Dir, len: number, t: Turn, next = 58): boolean {
    const ex = x + FX[h] * len;
    const ez = z + FZ[h] * len;
    const n = this.segs.length;
    const me = boxOf(x + FX[h] * 40, z + FZ[h] * 40, h, Math.max(1, len - 40), CLEAR);
    const h2 = turnDir(h, t);
    // Starting a little way out so it doesn't count the corner it shares.
    const on = boxOf(ex + FX[h2] * 38, ez + FZ[h2] * 38, h2, Math.max(1, next - 38), CLEAR);
    return !this.boxes.some((b) => b.i < n - 1 && (hits(b.b, me) || hits(b.b, on))) && !this.boxes.some((b) => b.i === n - 1 && hits(b.b, on));
  }

  private choose(x: number, z: number, h: Dir, len: number): Turn {
    return this.wayOut(x, z, h, len, true).turn;
  }

  /** The turn (and, if it's boxed in, the length) that leaves the most room ahead, starting with a coin toss. */
  private wayOut(x: number, z: number, h: Dir, len: number, fixed = false): { len: number; turn: Turn } {
    const first: Turn = this.r() < 0.5 ? -1 : 1;
    const turns = [first, -first as Turn];
    const lens = fixed ? [len] : [1, 0.85, 1.2, 0.7, 1.45, 0.55, 1.8].map((k) => Math.max(34, Math.round(len * k)));
    for (const ahead of [120, 85, 58, 30]) for (const l of lens) for (const turn of turns) if (this.free(x, z, h, l, turn, ahead)) return { len: l, turn };
    return { len, turn: first };
  }

  private room(x: number, z: number, h: Dir, lead: number, a: number, b: number): boolean {
    const n = this.segs.length;
    const cx = x + FX[h] * lead;
    const cz = z + FZ[h] * lead;
    // From just behind the split to well past where the ways meet, and as wide as they spread.
    const back = -13;
    const on = b + 80;
    const side = a + 12;
    const rx = FX[turnDir(h, 1)] * side;
    const rz = FZ[turnDir(h, 1)] * side;
    const xs = [back, on].flatMap((d) => [cx + FX[h] * d + rx, cx + FX[h] * d - rx]);
    const zs = [back, on].flatMap((d) => [cz + FZ[h] * d + rz, cz + FZ[h] * d - rz]);
    const whole = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    const front = boxOf(x + FX[h] * 40, z + FZ[h] * 40, h, Math.max(1, lead - 40), CLEAR);
    return !this.boxes.some((q) => hits(q.b, whole) || (q.i < n - 1 && hits(q.b, front)));
  }
}

/** The height of the stone `s` metres along (flat at both corners, steps in between). */
export function floorAt(g: Seg, s: number): number {
  if (!g.step) return g.y0;
  return lerp(g.y0, g.y1, smooth((s - g.step.a) / (g.step.b - g.step.a)));
}

/** Track space to the world. */
export function place(g: Seg, s: number, x: number, y = 0): { x: number; y: number; z: number } {
  const r = ((g.h + 1) % 4) as Dir;
  return { x: g.x + FX[g.h] * s + FX[r] * x, y: floorAt(g, s) + y, z: g.z + FZ[g.h] * s + FZ[r] * x };
}

/** Which way a heading faces, as three.js turns things (0 looks down -Z, right turns are negative). */
export const yawOf = (h: Dir) => (-h * Math.PI) / 2;
