// What's laid on one straight piece of the path: things to jump, slide under, lean round and smash, and the coins that
// show the way through. Everything is placed so there's always a way past, with time to see it coming.

import { clamp, lerp, pick, range, type Rng, rng, smooth } from './rng.ts';
import { HALF, type Seg } from './track.ts';

/**
 * gap: the whole width is missing (jump). half: one side is missing (lean). beam: only a strip is left (lean, and stay on it).
 * root: a low root (jump; clip it and you trip). log: a fallen trunk (slide). fire: idols breathing fire across the path
 * (slide). block: stone in part of the path (lean). rubble: low stones in part of it (jump or lean; clip it and you trip).
 * door: boarded up (smash it, or trip through it).
 */
export type Kind = 'gap' | 'half' | 'beam' | 'root' | 'log' | 'fire' | 'block' | 'rubble' | 'door';
export const KINDS: Kind[] = ['gap', 'half', 'beam', 'root', 'log', 'fire', 'block', 'rubble', 'door'];

export interface Ob {
  id: number;
  kind: Kind;
  /** Where it starts, and how far it goes on. */
  s: number;
  len: number;
  /** Its middle and width (block, rubble, beam); half: x is -1 or 1, the side that's missing. */
  x: number;
  w: number;
  /** 0..1, for whoever draws it. */
  v: number;
}

export interface Coin {
  s: number;
  x: number;
  y: number;
  /** 1 gold, 2 red, 3 blue. */
  v: 1 | 2 | 3;
}

export const RELICS = ['magnet', 'sheet', 'chicken', 'shroom', 'banana', 'jackpot'] as const;
export type Relic = (typeof RELICS)[number];

export interface Course {
  obs: Ob[];
  coins: Coin[];
  relic: { s: number; x: number; kind: Relic } | null;
}

/** Jumping: gravity, take-off speed, and so how long you're up. */
export const G = 23.5;
export const VJ = 8.9;
export const AIR = (2 * VJ) / G;
export const LANES = [-2.2, 0, 2.2] as const;
/** Metres between relics, more or less. */
const RELIC_EVERY = 250;

const DEEP: Record<Kind, number> = { gap: 0, half: 0, beam: 0, root: 0.8, log: 0.9, fire: 0.7, block: 1.7, rubble: 1.2, door: 0.4 };
/** From how far into a run each turns up. */
const FROM: Record<Kind, number> = { gap: 0, root: 0, log: 0, half: 180, block: 240, fire: 420, rubble: 300, door: 560, beam: 720 };
/** How often, in each place: overgrowth, murk, shivers, oven, cloud nine. */
const OFTEN: Record<Kind, readonly number[]> = {
  gap: [1.2, 1.1, 1.2, 1.3, 1.8],
  root: [1.4, 1.3, 1, 0.8, 0.7],
  log: [1.2, 1.2, 1, 1, 0.9],
  fire: [0.9, 0.6, 0.5, 1.8, 0.8],
  half: [1, 1, 1.3, 1.1, 1.4],
  block: [1, 0.8, 1.2, 1.1, 0.9],
  rubble: [0.7, 0.8, 0.8, 0.8, 0.5],
  door: [0.6, 0.7, 0.6, 0.5, 0.5],
  beam: [0.6, 1.2, 0.9, 1, 1.2],
};
/** The first pieces teach one thing each. */
const LESSONS: Partial<Record<number, Kind>> = { 1: 'root', 2: 'gap', 3: 'log' };

/** Can you stand here? (Corners are always whole.) */
export function solid(g: Pick<Seg, 'course' | 'len'>, s: number, x: number): boolean {
  if (s <= HALF || s >= g.len - HALF) return true;
  for (const o of g.course.obs) {
    if (s < o.s || s > o.s + o.len) continue;
    if (o.kind === 'gap') return false;
    if (o.kind === 'half') return o.x < 0 ? x > -0.45 : x < 0.45;
    if (o.kind === 'beam') return Math.abs(x - o.x) < o.w / 2 + 0.2;
  }
  return true;
}

/** Where along the width to be to get past something (null: anywhere). */
export function through(o: Ob): number | null {
  if (o.kind === 'half') return -o.x * 1.9;
  if (o.kind === 'beam') return o.x;
  if (o.kind === 'block' || o.kind === 'rubble') {
    const left = o.x - o.w / 2 + HALF;
    const right = HALF - (o.x + o.w / 2);
    return left > right ? -HALF + left / 2 : HALF - right / 2;
  }
  return null;
}

export function layCourse(g: Omit<Seg, 'course'>, seed: number, v: number): Course {
  const r = rng(seed);
  const obs: Ob[] = [];
  const hard = clamp((g.s0 - 250) / 3600, 0, 1);
  const add = (kind: Kind, s: number, len: number, x = 0, w = 0) => obs.push({ id: obs.length, kind, s, len: len || DEEP[kind], x, w, v: r() });

  const from = HALF + v * (g.i === 0 ? 3 : 0.88);
  const to = g.len - HALF - v * 0.72;
  if (g.shrine) {
    // A shrine is a breather: coins and nothing else.
  } else if (LESSONS[g.i]) place1(LESSONS[g.i]!, g.len * 0.52);
  else if (g.i > 3) {
    let s = from + r() * v * 0.3;
    let last: Kind | null = null;
    while (true) {
      const kind = choose(r, g.s0 + s, g.biome, last);
      const end = place1(kind, s);
      if (end < 0) break;
      last = kind;
      s = end + v * (lerp(1.4, 0.92, hard) + r() * lerp(0.8, 0.4, hard));
    }
  }

  /** Lays one thing (or a little set of them) starting at `s`; returns where it ends, or -1 if it doesn't fit. */
  function place1(kind: Kind, s: number): number {
    const gapLen = clamp(v * AIR * range(r, 0.34, lerp(0.44, 0.54, hard)), 3.2, 10);
    // Steps are for running down: keep things off them, except whole-width ones that sit fine on a slope.
    if (g.step && s + v * 0.4 > g.step.a && s < g.step.b + v * 0.25) s = g.step.b + v * 0.3;
    const fits = (len: number) => s + len <= to;
    switch (kind) {
      case 'gap': {
        const twice = hard > 0.12 && r() < 0.25;
        const isle = v * range(r, 0.55, 0.7);
        if (twice && fits(gapLen * 2 + isle)) {
          add('gap', s, gapLen);
          add('gap', s + gapLen + isle, gapLen);
          return s + gapLen * 2 + isle;
        }
        if (!fits(gapLen)) return -1;
        add('gap', s, gapLen);
        return s + gapLen;
      }
      case 'half': {
        const len = v * range(r, 0.7, 1.5);
        const side = r() < 0.5 ? -1 : 1;
        const weave = hard > 0.1 && r() < 0.4;
        const rest = v * lerp(0.75, 0.55, hard);
        if (weave && fits(len * 2 + rest)) {
          add('half', s, len, side);
          add('half', s + len + rest, len, -side);
          return s + len * 2 + rest;
        }
        if (!fits(len)) return -1;
        add('half', s, len, side);
        return s + len;
      }
      case 'beam': {
        const len = v * range(r, 0.8, 1.5);
        if (!fits(len)) return -1;
        add('beam', s, len, pick(r, [-1.7, 0, 1.7]), lerp(2.7, 2.2, hard));
        return s + len;
      }
      case 'block': {
        const many = hard > 0.08 && r() < 0.45 ? (hard > 0.4 && r() < 0.5 ? 3 : 2) : 1;
        const step = v * lerp(0.85, 0.66, hard) + 1.7;
        let side = r() < 0.5 ? -1 : 1;
        let end = -1;
        for (let k = 0; k < many; k++) {
          if (!fits(step * k + 1.7)) break;
          const w = range(r, 3.1, 4);
          if (many === 1 && r() < 0.3) add('block', s, 0, 0, 2.3);
          else add('block', s + step * k, 0, side * (HALF - w / 2), w);
          side = -side;
          end = s + step * k + 1.7;
        }
        return end;
      }
      case 'rubble': {
        if (!fits(1.3)) return -1;
        const w = range(r, 2.6, 4.4);
        add('rubble', s, 0, pick(r, [-1, 1]) * (HALF - w / 2) * r(), w);
        return s + 1.2;
      }
      default: {
        if (!fits(DEEP[kind])) return -1;
        add(kind, s, 0);
        return s + DEEP[kind];
      }
    }
  }

  return { obs, ...treasure(g, r, v, obs) };
}

function choose(r: Rng, S: number, biome: number, last: Kind | null): Kind {
  const w = KINDS.map((k) => (S < FROM[k] ? 0 : OFTEN[k][biome] * (k === last ? 0.35 : 1)));
  let t = r() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < KINDS.length; i++) if ((t -= w[i]) <= 0) return KINDS[i];
  return 'root';
}

/** Coins that lead the way (along the clear side, over what you jump, low under what you slide), and the odd relic. */
function treasure(g: Omit<Seg, 'course'>, r: Rng, v: number, obs: Ob[]): Pick<Course, 'coins' | 'relic'> {
  const coins: Coin[] = [];
  const worth = (): 1 | 2 | 3 => {
    const far = g.s0;
    const t = r();
    if (far > 2000 && t < 0.14) return 3;
    if (far > 1000 && t < 0.34) return 2;
    return 1;
  };
  // Where the line of coins should be as it passes each thing.
  const line: { s: number; x: number; a: number; b: number; ob: Ob | null }[] = [];
  let lane = pick(r, LANES) as number;
  line.push({ s: g.gate > 0 ? 20 : HALF + 1.5, x: lane, a: 0, b: g.gate > 0 ? 20 : HALF + 1.5, ob: null });
  for (const o of obs) {
    const t = through(o);
    if (t !== null) lane = t;
    else if (r() < 0.45) lane = pick(r, LANES);
    line.push({ s: o.s + o.len / 2, x: lane, a: o.s, b: o.s + o.len, ob: o });
  }
  line.push({ s: g.len - HALF - 2, x: lane, a: g.len - HALF - 2, b: g.len, ob: null });

  const GAP = 1.75;
  const rich = g.leg ? ((g.i + g.alt) % 2 === 0 ? 1 : 0.35) : 0.66;
  let relic: Course['relic'] = null;
  // A relic falls due every so often; it goes on the first clear stretch of the piece where that happens.
  const due = Math.floor((g.s0 + g.len + 70) / RELIC_EVERY) > Math.floor((g.s0 + 70) / RELIC_EVERY) && g.i > 1;
  for (let k = 0; k < line.length; k++) {
    const p = line[k];
    const n = line[k + 1];
    const jump = p.ob && (p.ob.kind === 'gap' || p.ob.kind === 'root' || (p.ob.kind === 'rubble' && r() < 0.3));
    const value = worth();
    if (jump && r() < 0.62) {
      // The arc you'd fly.
      const half = v * AIR * 0.5;
      const m = Math.max(2, Math.round((half * 1.7) / GAP));
      for (let i = 0; i <= m; i++) {
        const t = (i / m - 0.5) * 1.7;
        coins.push({ s: p.s + t * half, x: p.x, y: 0.95 + (1 - t * t) * ((VJ * VJ) / (2 * G)), v: value });
      }
    } else if (p.ob && (p.ob.kind === 'half' || p.ob.kind === 'beam')) {
      for (let s = p.a + 0.6; s < p.b; s += GAP) coins.push({ s, x: p.x, y: 0.95, v: value });
    } else if (p.ob && (p.ob.kind === 'log' || p.ob.kind === 'fire') && r() < 0.5) {
      for (let i = -1; i <= 1; i++) coins.push({ s: p.s + i * GAP, x: p.x, y: 0.55, v: value });
    }
    if (!n) break;
    const a = p.b + v * (jump ? 0.42 : 0.2);
    const b = n.a - v * (n.ob ? 0.45 : 0.1);
    const mid = (a + b) / 2;
    if (due && !relic && b - a > 3 && (k > 0 || !obs.length)) {
      relic = { s: mid, x: lerp(p.x, n.x, 0.5), kind: relicKind(r) };
      continue;
    }
    if (b - a < GAP * 2 || r() > rich) continue;
    for (let s = a; s <= b; s += GAP) {
      const t = smooth((s - a) / (b - a));
      coins.push({ s, x: lerp(p.x, n.x, t), y: 0.95, v: value });
    }
  }
  // Nothing hangs over a corner, and nothing sits inside the stone.
  const clear = coins.filter((c) => c.s > HALF && c.s < g.len - HALF && !obs.some((o) => (o.kind === 'block' || o.kind === 'door') && c.s > o.s - 0.8 && c.s < o.s + o.len + 0.8 && Math.abs(c.x - o.x) < o.w / 2 + 0.5));
  return { coins: clear, relic };
}

function relicKind(r: Rng): Relic {
  const t = r();
  return t < 0.2 ? 'magnet' : t < 0.38 ? 'sheet' : t < 0.56 ? 'chicken' : t < 0.72 ? 'shroom' : t < 0.88 ? 'banana' : 'jackpot';
}
