// Set pieces: the moments when the world comes down across the road. What they look like is render/scenes.ts; this is
// what they do. A set piece runs on its own clock, `t`: zero is the moment it hits. Until then the clock is driven by
// where you are, so it always lands right in front of you however fast you got there, and the same flying gets the same
// scene. After that it runs in real time. Everything it drops on the road is an ordinary course item that's asleep
// until it lands, so the autopilot, the rivals and the tests all see it the way you do.

import type { ItemKind } from './course.ts';
import { pick, type Rng } from './math.ts';
import type { Track } from './track.ts';
import type { TrackDef, WorldId } from './tracks.ts';

export type SceneId = 'derail' | 'topple' | 'flood' | 'snap' | 'tether' | 'leviathan' | 'barrel' | 'colossus' | 'dreadnought' | 'moonstrike';

type Drop = (kind: ItemKind, ds: number, x: number, y: number, w: number, h: number, live: number) => void;
export interface SceneDef {
  id: SceneId;
  world: WorldId;
  /** What the banner shouts, and what to do about it. */
  call: string;
  tell: string;
  /** Seconds before it hits that it starts to move. */
  lead: number;
  /** Metres of road past the middle of it that it uses. */
  len: number;
  /** Lays what lands on the road: `half` is the half width you can use, `side` picks which way round it goes. */
  lay(add: Drop, half: number, side: number): void;
  /** A piece of road that goes missing: metres past the middle, from and to. You're thrown across it. */
  gap?: [number, number];
}

export const SCENE = {
  /** You're this many metres short of it when it hits. */
  hit: 155,
  /** Metres a second the clock before it hits is paced for. */
  pace: 200,
  /** Seconds of warning on the road before anything on it can hurt you. */
  mark: 1.6,
  /** Villains hold their fire from this long before it hits until you're through. */
  hush: 2.4,
  /** The jump across a gap: how high. */
  leap: 13,
  /** Course cleared either side. */
  clear: [90, 50],
} as const;

const LOW = 1.15;
const across = (add: Drop, ds: number, half: number, live: number) => add('low', ds, 0, LOW, half + 2, LOW, live);
const over = (add: Drop, ds: number, half: number, live: number) => add('beam', ds, 0, 7.15, half + 2, 5, live);
/** A wall of wreck from one edge that leaves the other side open. `k` is how much of the road it takes. */
const wall = (add: Drop, ds: number, half: number, side: number, k: number, live: number) => {
  const w = half * k;
  add('pillar', ds, side * (half + 2 - w), 7, w, 7, live);
};

export const SCENES: Record<SceneId, SceneDef> = {
  derail: {
    id: 'derail', world: 'halcyon', call: 'TRAIN’S COMING OFF', tell: 'HOP THE FIRST, WEAVE THE REST', lead: 6, len: 300,
    lay(add, half, side) {
      across(add, 0, half, 0);
      wall(add, 135, half, side, 0.5, 0.4);
      wall(add, 270, half, -side, 0.5, 0.8);
    },
  },
  topple: {
    id: 'topple', world: 'halcyon', call: 'TOWER COMING DOWN', tell: 'STRAIGHT THROUGH THE FLOORS', lead: 7, len: 290,
    lay(add, half, side) {
      wall(add, 0, half, side, 0.46, 0);
      wall(add, 125, half, -side, 0.5, 0.35);
      across(add, 260, half, 0.7);
    },
  },
  flood: {
    id: 'flood', world: 'halcyon', call: 'THE SEA WALL’S GOING', tell: 'UNDER THE JET, OVER THE WAVE', lead: 6, len: 330,
    lay(add, half, side) {
      over(add, 0, half, 0);
      across(add, 185, half, 0.5);
      wall(add, 315, half, side, 0.5, 0.8);
    },
  },
  snap: {
    id: 'snap', world: 'halo', call: 'THE RING IS BREAKING', tell: 'HOLD ON. YOU’RE GOING OVER', lead: 6, len: 330, gap: [0, 280],
    lay(add, half, side) {
      // In the air: steer round what's floating, through the rings.
      add('ring', 60, side * half * 0.35, 1.6 + 13 * 4 * (60 / 280) * (1 - 60 / 280), 5, 5, -1);
      add('pillar', 140, -side * half * 0.5, 14, half * 0.4, 16, -0.4);
      add('ring', 160, side * half * 0.5, 14, 5.4, 5.4, -1);
      add('ring', 235, 0, 1.6 + 13 * 4 * (235 / 280) * (1 - 235 / 280), 5.4, 5.4, -1);
    },
  },
  tether: {
    id: 'tether', world: 'halo', call: 'CABLE DOWN', tell: 'OVER, UNDER, AROUND', lead: 6.5, len: 340,
    lay(add, half, side) {
      across(add, 0, half, 0);
      over(add, 195, half, 0.5);
      wall(add, 325, half, side, 0.46, 0.85);
    },
  },
  leviathan: {
    id: 'leviathan', world: 'abyss', call: 'SOMETHING BIG BELOW', tell: 'UNDER THE BELLY. HOP THE WASH', lead: 6, len: 330,
    lay(add, half, side) {
      const free = side * half * 0.45;
      for (let i = 0; i < 6; i++) {
        let x = (((i * 5) % 7) / 6 - 0.5) * 2 * half;
        if (Math.abs(x - free) < 6) x = free - side * 8;
        add('mine', i * 34, x, 2.2, 1.7, 1.7, i * 0.12);
      }
      across(add, 315, half, 0.8);
    },
  },
  barrel: {
    id: 'barrel', world: 'abyss', call: 'WALL OF WATER', tell: 'INTO THE BARREL', lead: 6, len: 440,
    lay(add, half, side) {
      wall(add, 90, half, side, 0.42, 0.1);
      wall(add, 215, half, -side, 0.42, 0.4);
      add('ring', 280, side * half * 0.3, 2.6, 4.6, 4.6, 0);
      over(add, 420, half, 1.0);
    },
  },
  colossus: {
    id: 'colossus', world: 'ember', call: 'IT’S GETTING UP', tell: 'AWAY FROM THE FIST', lead: 7, len: 335,
    lay(add, half, side) {
      wall(add, 0, half, side, 0.56, 0);
      add('pad', 62, -side * half * 0.5, 0, 4, 1, -0.5);
      across(add, 150, half, 0.4);
      wall(add, 285, half, -side, 0.46, 0.8);
      // Out the far side of a set piece like something fired you: whoever flew it well gets the time back.
      add('pad', 215, side * half * 0.45, 0, 4, 1, 0);
      add('pad', 330, side * half * 0.45, 0, 4, 1, 0);
    },
  },
  dreadnought: {
    id: 'dreadnought', world: 'ember', call: 'DREADNOUGHT DOWN', tell: 'THROUGH THE BREAK IN HER BACK', lead: 8.5, len: 340,
    lay(add, half, side) {
      wall(add, 0, half, 1, 0.32, 0);
      wall(add, 0, half, -1, 0.32, 0);
      add('pad', 58, 0, 0, 4, 1, -0.5);
      wall(add, 140, half, side, 0.5, 0.4);
      across(add, 285, half, 0.8);
      add('pad', 205, -side * half * 0.5, 0, 4, 1, 0);
      add('pad', 335, 0, 0, 5, 1, 0);
    },
  },
  moonstrike: {
    id: 'moonstrike', world: 'ember', call: 'THE MOON IS FALLING', tell: 'HOP THE SHOCK', lead: 8, len: 380,
    lay(add, half, side) {
      across(add, 0, half, 0);
      wall(add, 130, half, side, 0.48, 0.4);
      wall(add, 250, half, -side, 0.48, 0.75);
      across(add, 370, half, 1.05);
    },
  },
};

/** One of them on this run. */
export interface Scene {
  def: SceneDef;
  /** The middle of it. */
  s: number;
  side: number;
  t: number;
  /** 0 waiting, 1 moving, 2 it has hit, 3 behind you. */
  phase: 0 | 1 | 2 | 3;
  /** Its items in the course: first, and one past the last. */
  i0: number;
  i1: number;
}

/** Whether there's room at s for a set piece: no loop, corkscrew, fork or tunnel near, a fairly straight road, no fight about to start. */
export function roomFor(def: TrackDef, track: Track, s: number, len = 330): boolean {
  const a = s - 300;
  const b = s + len + 50;
  if (s < 700 || s > track.length - 190 - len) return false;
  for (const p of [...track.loops, ...track.corks, ...track.forks]) if (p.s1 + 60 > a && p.s0 - 100 < b) return false;
  for (const p of track.tunnels) if (p.s1 > a + 100 && p.s0 - 20 < b) return false;
  for (const f of def.fights) if (f.at * track.length > s - 520 && f.at * track.length < b) return false;
  if (def.boss && def.boss.at * track.length < b + 60) return false;
  for (let q = s - 200; q < s + 250; q += 20) if (Math.abs(track.curve(q)) > 0.0027) return false;
  return true;
}

/** Survival: one for this stage's world, somewhere past the first third, if there's a place for it. */
export function sceneFor(def: TrackDef, track: Track, r: Rng): { id: SceneId; s: number } | null {
  const mine = (Object.keys(SCENES) as SceneId[]).filter((k) => SCENES[k].world === def.world);
  const first = pick(r, mine);
  // Some need more road than others: if there's nowhere for this one, one of its neighbours may fit.
  for (const id of [first, ...mine.filter((k) => k !== first)]) {
    const spots: number[] = [];
    for (let s = track.length * 0.3; s < track.length - 500; s += 40) if (roomFor(def, track, s, SCENES[id].len)) spots.push(s);
    if (spots.length) return { id, s: Math.round(pick(r, spots)) };
  }
  return null;
}
