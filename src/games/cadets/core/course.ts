// What's on the track: barriers to hop, beams to dive under, pillars and laser walls to thread, movers, mines, cells,
// speed rings and boost pads. Laid by a seed from small patterns, each with a way through that a human can reach at
// top speed. Fights get a clear road: the villains bring their own trouble.

import { clamp, pick, range, rng, type Rng } from './math.ts';
import { HALF, type Track } from './track.ts';
import { SCENE, SCENES, type Scene } from './scenes.ts';
import type { TrackDef } from './tracks.ts';

export type ItemKind = 'low' | 'beam' | 'pillar' | 'laser' | 'mover' | 'mine' | 'cell' | 'ring' | 'pad' | 'repair' | 'ammo';

export interface Item {
  kind: ItemKind;
  s: number;
  x: number;
  y: number;
  /** Half extents. */
  w: number;
  h: number;
  /** Movers: how far they swing, how fast, and where in the swing they start. */
  swing: number;
  rate: number;
  phase: number;
  /** Part of a set piece: which one (-1 none), and when on its clock this lands. It's asleep until then. */
  scene: number;
  live: number;
}

/** Seconds of clear road between one pattern and the next at a fast cruise, by heat 1..5. */
const GAP = [0, 2.0, 1.65, 1.4, 1.2, 1.05, 1.0] as const;
/** The pace patterns are spaced for, m/s. */
const PACE = 165;
/** Room kept clear before and after a fight starts, metres. */
export const FIGHT_CLEAR = { before: 60, after: 1150 } as const;

export const LOW_H = 2.3;
/** The underside of an overhead beam: the craft fits under only while diving. */
export const BEAM_Y = 2.15;

export function buildCourse(def: TrackDef, track: Track, tutorial = false): Item[] {
  const r = rng(def.seed);
  const items: Item[] = [];
  const add = (kind: ItemKind, s: number, x: number, y: number, w: number, h: number, swing = 0, rate = 0, phase = 0) => {
    items.push({ kind, s, x, y, w, h, swing, rate, phase, scene: -1, live: 0 });
  };
  const fights = def.fights.map((f) => f.at * track.length);
  const bossAt = def.boss ? def.boss.at * track.length : Infinity;
  const quiet = (s: number) => s >= bossAt - 250 || fights.some((f) => s >= f - FIGHT_CLEAR.before - 1 && s < f + FIGHT_CLEAR.after);
  const showpiece = (s: number) => track.within(track.loops, s, 91) || track.within(track.corks, s, 91);
  const forked = (s: number) => track.within(track.forks, s, 130);

  /** Metres until the next stretch that has to be kept clear. */
  const clearRoad = (from: number) => {
    let d = track.length;
    const near = (at: number) => {
      if (at > from) d = Math.min(d, at - from);
    };
    for (const f of fights) near(f - FIGHT_CLEAR.before);
    for (const q of [...track.loops, ...track.corks]) near(q.s0 - 90);
    for (const q of track.forks) near(q.s0 - 130);
    near(bossAt - 250);
    return d;
  };

  let s = tutorial ? tutorialCourse(add) : 420;
  let last = -1;
  const heat = clamp(def.heat, 1, 5);
  while (s < track.length - 260) {
    const half = track.halfAt(s) - 2;
    if (forked(s)) {
      s = forkCourse(add, track, s, r, heat);
      continue;
    }
    if (showpiece(s)) {
      // Loops and corkscrews: a ribbon of cells to ride, and nothing to hit.
      const a = r() * 6;
      for (let i = 0; i < 12; i++) add('cell', s + i * 14, Math.sin(a + i * 0.22) * half * 0.55, 1.5, 0.9, 0.9);
      if (r() < 0.5) add('pad', s + 60, 0, 0, 4, 1);
      s += 200;
      continue;
    }
    if (quiet(s)) {
      const x = range(r, -0.6, 0.6) * half;
      const roll = r();
      if (roll < 0.3) add('pad', s, x, 0, 4, 1);
      else if (roll < 0.42) add('repair', s, x, 2, 1.6, 1.6);
      else if (roll < 0.6) add('ammo', s, x, 2, 1.6, 1.6);
      else cells(add, s, x, clamp(x + range(r, -8, 8), -half, half), 7, 1.5);
      s += range(r, 170, 260);
      continue;
    }
    const sharp = Math.abs(track.curve(s + 60)) > 0.0016;
    const n = patterns.length;
    let k = Math.floor(r() * n);
    if (k === last) k = (k + 1) % n;
    if (patterns[k].heat > heat || (sharp && !patterns[k].corner)) k = r() < 0.5 ? 0 : 2;
    // Nothing long may run on into a fight, a fork or a loop: something short, or a breather.
    const room = clearRoad(s);
    if (room < 780) {
      if (room < 130) {
        s += Math.max(20, room + 1);
        continue;
      }
      k = r() < 0.5 ? 0 : 1;
    }
    last = k;
    s += patterns[k].lay(add, s, half, r, heat);
    s += GAP[Math.round(heat)] * PACE * range(r, 0.85, 1.15);
  }
  items.sort((a, b) => a.s - b.s);
  return items;
}

/**
 * Puts a track's set pieces into its course: clears their stretch and lays what they drop. The rest of the course is
 * exactly what it would have been without them.
 */
export function layScenes(track: Track, items: Item[], at: readonly { id: Scene['def']['id']; s: number }[], seed: number): Scene[] {
  const out: Scene[] = [];
  at.forEach((k, n) => {
    const def = SCENES[k.id];
    const keep = items.filter((i) => i.s < k.s - SCENE.clear[0] || i.s > k.s + def.len + SCENE.clear[1]);
    items.length = 0;
    items.push(...keep);
    const side = (seed + n) % 2 ? 1 : -1;
    def.lay((kind, ds, x, y, w, h, live) => items.push({ kind, s: k.s + ds, x, y, w, h, swing: 0, rate: 0, phase: 0, scene: n, live }), track.halfAt(k.s) - 2, side);
    out.push({ def, s: k.s, side, t: -99, phase: 0, i0: 0, i1: 0 });
  });
  items.sort((a, b) => a.s - b.s);
  out.forEach((q, n) => {
    q.i0 = items.findIndex((i) => i.scene === n);
    q.i1 = q.i0 + items.filter((i) => i.scene === n).length;
  });
  return out;
}

type Add = (kind: ItemKind, s: number, x: number, y: number, w: number, h: number, swing?: number, rate?: number, phase?: number) => void;

function cells(add: Add, s: number, x0: number, x1: number, n: number, y: number) {
  for (let i = 0; i < n; i++) add('cell', s + i * 13, x0 + ((x1 - x0) * i) / Math.max(1, n - 1), y, 0.9, 0.9);
}

interface Pattern {
  heat: number;
  /** Safe to lay on a tight corner. */
  corner: boolean;
  /** Lays it from s and says how long it is. */
  lay(add: Add, s: number, half: number, r: Rng, heat: number): number;
}

const patterns: Pattern[] = [
  {
    // A barrier right across: hop it. The cells draw the arc.
    heat: 1, corner: true,
    lay(add, s, half, r) {
      add('low', s, 0, LOW_H / 2, half + 2, LOW_H / 2);
      const x = range(r, -0.5, 0.5) * half;
      for (let i = -3; i <= 3; i++) add('cell', s + i * 14, x, 1.6 + 4.2 * (1 - (i * i) / 10), 0.9, 0.9);
      return 60;
    },
  },
  {
    // An overhead beam: dive under it.
    heat: 1, corner: true,
    lay(add, s, half, r) {
      add('beam', s, 0, BEAM_Y + 5, half + 2, 5);
      cells(add, s - 30, range(r, -0.5, 0.5) * half, range(r, -0.5, 0.5) * half, 6, 0.9);
      return 60;
    },
  },
  {
    // Slalom: pillars from alternate sides, cells through the gaps.
    heat: 1, corner: true,
    lay(add, s, half, r, heat) {
      const n = 3 + Math.floor(r() * 2);
      const gap = 190 - heat * 12;
      let side = r() < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const w = half * range(r, 0.44, 0.56);
        add('pillar', s + i * gap, side * (half + 2 - w), 7, w, 7);
        cells(add, s + i * gap - 26, -side * half * 0.5, -side * half * 0.5, 5, 1.5);
        side = -side;
      }
      return n * gap;
    },
  },
  {
    // Laser walls with one gap each, stepping across the road.
    heat: 1, corner: true,
    lay(add, s, half, r, heat) {
      const n = heat > 2 ? 3 : 2;
      const gap = 200 - heat * 10;
      let x = range(r, -0.6, 0.6) * half;
      const gw = 5.2 - heat * 0.25;
      for (let i = 0; i < n; i++) {
        // The wall is two items: what's left of the gap and what's right of it.
        const l = x - gw + half + 2;
        const q = half + 2 - (x + gw);
        if (l > 0.6) add('laser', s + i * gap, -half - 2 + l / 2, 6, l / 2, 6);
        if (q > 0.6) add('laser', s + i * gap, half + 2 - q / 2, 6, q / 2, 6);
        add('cell', s + i * gap, x, 1.5, 0.9, 0.9);
        cells(add, s + i * gap - 52, x, x, 3, 1.5);
        x = clamp(x + pick(r, [-1, 1]) * range(r, 8, 13), -half * 0.7, half * 0.7);
      }
      return n * gap;
    },
  },
  {
    // Speed rings down a line that wanders: fly it clean for the boost.
    heat: 1, corner: true,
    lay(add, s, half, r) {
      const a = r() * 6;
      const n = 5;
      for (let i = 0; i < n; i++) add('ring', s + i * 95, Math.sin(a + i * 0.7) * half * 0.6, i % 2 && r() < 0.6 ? 5 : 2.6, 4.4, 4.4);
      return n * 95;
    },
  },
  {
    // Freight drones sliding from side to side.
    heat: 2, corner: false,
    lay(add, s, half, r, heat) {
      const n = heat > 3 ? 4 : 3;
      for (let i = 0; i < n; i++) add('mover', s + i * 150, 0, 2.6, 4.2, 2.6, half - 4, range(r, 0.55, 0.8) + heat * 0.06, r() * 6.28);
      cells(add, s + 60, range(r, -0.4, 0.4) * half, range(r, -0.4, 0.4) * half, 6, 1.5);
      return n * 150;
    },
  },
  {
    // A drift of mines: shoot a hole or weave.
    heat: 1, corner: true,
    lay(add, s, half, r, heat) {
      const n = 6 + Math.round(heat) * 2;
      const clear = range(r, -0.6, 0.6) * half;
      for (let i = 0; i < n; i++) {
        let x = range(r, -1, 1) * half;
        if (Math.abs(x - clear) < 4.5) x = clamp(clear + Math.sign(x - clear || 1) * 6, -half, half);
        if (Math.abs(x - clear) < 4.5) continue;
        add('mine', s + (i * 260) / n, x, 2.2, 1.7, 1.7);
      }
      cells(add, s + 20, clear, clear, 8, 1.5);
      return 270;
    },
  },
  {
    // Hop then dive: the classic.
    heat: 2, corner: false,
    lay(add, s, half, r, heat) {
      const gap = 230 - heat * 10;
      add('low', s, 0, LOW_H / 2, half + 2, LOW_H / 2);
      for (let i = -2; i <= 2; i++) add('cell', s + i * 14, 0, 1.6 + 4.2 * (1 - (i * i) / 8), 0.9, 0.9);
      add('beam', s + gap, 0, BEAM_Y + 5, half + 2, 5);
      cells(add, s + gap - 20, 0, 0, 4, 0.9);
      if (heat >= 3) {
        const side = r() < 0.5 ? -1 : 1;
        add('pillar', s + gap * 2, side * half * 0.5, 7, half * 0.5 + 2, 7);
      }
      return gap * (heat >= 3 ? 2 : 1) + 20;
    },
  },
  {
    // Half and half: a barrier on one side, a beam on the other, a wall between.
    heat: 3, corner: false,
    lay(add, s, half, r) {
      const side = r() < 0.5 ? -1 : 1;
      add('pillar', s, 0, 7, 1.6, 7);
      add('low', s, side * (half / 2 + 1.8), LOW_H / 2, half / 2, LOW_H / 2);
      add('beam', s, -side * (half / 2 + 1.8), BEAM_Y + 5, half / 2, 5);
      for (let i = -3; i <= 3; i++) add('cell', s + i * 14, side * half * 0.55, 1.6 + 4.2 * (1 - (i * i) / 10), 0.9, 0.9);
      return 60;
    },
  },
];

/** The fork: the fast side is all pads and rings with pillars to thread; the safe side just has cells. */
function forkCourse(add: Add, track: Track, s: number, r: Rng, heat: number): number {
  const f = track.forks.find((k) => s < k.s1 + 131 && s > k.s0 - 131);
  if (!f) return s + 100;
  const c = f.fast * 14.5;
  for (let q = f.s0 + 10, i = 0; q < f.s1 - 60; q += 92, i++) {
    if (i % 2 === 0) add('pad', q, c + range(r, -2, 2), 0, 4, 1);
    else if (heat < 2 || i % 4 === 1) add('ring', q, c, 2.6, 4.4, 4.4);
    else add('pillar', q, c + (r() < 0.5 ? -1 : 1) * 6.2, 7, 2.6, 7);
  }
  cells(add, f.s0 + 40, -c, -c, 14, 1.5);
  add('repair', (f.s0 + f.s1) / 2 + 60, -c, 2, 1.6, 1.6);
  return f.s1 + 140;
}

/** Where each lesson of a first run happens (the prompts in core/run.ts `LESSONS` key off these). */
export const TUTORIAL = { steer: 60, hop: 640, dive: 1010, roll: 0, end: 1350 } as const;

function tutorialCourse(add: Add): number {
  const half = HALF - 2;
  // Steer: cells that sweep across the road.
  for (let i = 0; i < 26; i++) add('cell', 210 + i * 13, Math.sin(i * 0.26) * half * 0.62, 1.5, 0.9, 0.9);
  add('low', TUTORIAL.hop, 0, LOW_H / 2, half + 2, LOW_H / 2);
  for (let i = -3; i <= 3; i++) add('cell', TUTORIAL.hop + i * 14, 0, 1.6 + 4.2 * (1 - (i * i) / 10), 0.9, 0.9);
  add('pad', 800, 0, 0, 5, 1);
  add('beam', TUTORIAL.dive, 0, BEAM_Y + 5, half + 2, 5);
  for (let i = -2; i <= 4; i++) add('cell', TUTORIAL.dive + i * 13, 0, 0.9, 0.9, 0.9);
  for (let i = 0; i < 4; i++) add('ring', 1130 + i * 80, Math.sin(i * 0.9) * 7, 2.6, 4.4, 4.4);
  return TUTORIAL.end + 160;
}
