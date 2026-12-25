// The events: two hand-laid tracks in each of the four worlds (a sprint and a hunt, which ends in a boss), plus the
// endless Survival run. Everything about an event is data: its shape, its villains, its medal times.

import type { BossId, FoeId } from './foes.ts';
import { pick, range, rng } from './math.ts';
import { sceneFor, type SceneId } from './scenes.ts';
import { Track, type Seg } from './track.ts';

export type WorldId = 'halcyon' | 'halo' | 'abyss' | 'ember';
export const WORLD_IDS: readonly WorldId[] = ['halcyon', 'halo', 'abyss', 'ember'];

export interface Encounter {
  /** Where the player is when they show up, as a fraction of the track. */
  at: number;
  foes: readonly FoeId[];
}
export interface TrackDef {
  id: string;
  world: WorldId;
  kind: 'sprint' | 'hunt';
  name: string;
  place: string;
  blurb: string;
  seed: number;
  /** 1 easy .. 5 brutal: how thick the course is and how hard the villains hit. */
  heat: number;
  /** The light and weather preset (render/worlds). 0 is the world's first look, 1 its second. */
  mood: 0 | 1;
  segs: readonly Seg[];
  fights: readonly Encounter[];
  boss?: { id: BossId; at: number };
  /** Set pieces, and the metre of road each one lands on (scenes.ts; `roomFor` says where one fits). */
  scenes?: readonly { id: SceneId; s: number }[];
  /** Finish times in seconds. Set from bot runs (tests/cadets-sim.test.ts keeps them honest). */
  medals: { gold: number; silver: number; bronze: number };
  /** How strongly it pulls: 1 (or nothing) is normal. */
  gravity?: number;
  /** Timing lines, as fractions; the finish is always the last. */
  sectors: readonly number[];
}

// A little shorthand so a track reads like pace notes.
const st = (len: number, x: Partial<Seg> = {}): Seg => ({ len, ...x });
const R = (deg: number, len: number, x: Partial<Seg> = {}): Seg => ({ len, turn: deg, ...x });
const L = (deg: number, len: number, x: Partial<Seg> = {}): Seg => ({ len, turn: -deg, ...x });
const up = (m: number, len: number, x: Partial<Seg> = {}): Seg => ({ len, rise: m, ...x });
const down = (m: number, len: number, x: Partial<Seg> = {}): Seg => ({ len, rise: -m, ...x });
const loop = (side = 46, len = 620): Seg => ({ len, loop: side });
const cork = (dir = 1, len = 420): Seg => ({ len, cork: dir });
const fork = (fast: number, len = 640): Seg[] => [{ len: 120, half: 24 }, { len, fork: fast }, { len: 120, half: 16 }];
const tun = (g: Seg): Seg => ({ ...g, tunnel: true });

export const TRACKS: readonly TrackDef[] = [
  {
    id: 'skyline', world: 'halcyon', kind: 'sprint', name: 'SKYLINE RUN', place: 'Halcyon Prime',
    blurb: 'The academy’s first solo. Sunset, forty million lit windows and no speed limit.',
    seed: 2501, heat: 1, mood: 0,
    segs: [
      st(720), R(24, 420), up(26, 360), L(42, 520), down(46, 460), st(260), R(58, 620), up(34, 420),
      ...fork(1), tun(L(30, 480)), tun(st(260)), down(40, 480), cork(1), st(220), L(64, 700), up(40, 460), R(36, 460),
      down(60, 560), loop(), st(260), R(30, 440), up(24, 380), st(520),
    ],
    fights: [
      { at: 0.17, foes: ['sidekick', 'sidekick', 'sidekick'] },
      { at: 0.38, foes: ['kelvane'] },
      { at: 0.56, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.68, foes: ['stutterstep'] },
      { at: 0.87, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick'] },
    ],
    scenes: [{ id: 'derail', s: 2600 }, { id: 'topple', s: 10140 }],
    medals: { gold: 65.5, silver: 71.5, bronze: 84 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'undercity', world: 'halcyon', kind: 'hunt', name: 'DOWNPOUR', place: 'Halcyon Prime, Lower Tiers',
    blurb: 'Rain, midnight, and something ninety metres tall is walking down Ninth Avenue.',
    seed: 2502, heat: 2, mood: 1,
    segs: [
      st(420), down(70, 520), R(66, 640), tun(L(34, 420)), tun(st(300)), tun(R(26, 360)), up(50, 460), L(80, 760),
      ...fork(-1), down(54, 480), R(48, 520), cork(-1), up(30, 380), L(46, 500), st(300), R(38, 520), down(40, 460),
      R(30, 520), L(62, 800), up(44, 520), R(40, 620), L(36, 560), down(36, 460), st(620), R(24, 520), st(700), L(20, 560), st(900),
    ],
    fights: [
      { at: 0.08, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.22, foes: ['overburden'] },
      { at: 0.4, foes: ['stutterstep', 'sidekick', 'sidekick'] },
    ],
    boss: { id: 'highrise', at: 0.53 },
    scenes: [{ id: 'flood', s: 7060 }],
    medals: { gold: 88.5, silver: 95.5, bronze: 112 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'halo-break', world: 'halo', kind: 'sprint', name: 'HALO BREAK', place: 'The Broken Halo',
    blurb: 'A dead ringworld around a living planet. Half the road is missing. The rest is yours.',
    seed: 2511, heat: 2, mood: 0,
    segs: [
      st(420), up(80, 620), cork(1, 460), L(52, 620), down(90, 640), tun(st(420)), tun(R(28, 420)), up(40, 420), loop(-46, 640),
      R(74, 760), st(220), cork(-1, 460), L(40, 480), down(60, 520), ...fork(1), up(90, 660), R(46, 540), down(80, 560),
      loop(46, 640), L(50, 560), st(480),
    ],
    fights: [
      { at: 0.12, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.3, foes: ['plumbline'] },
      { at: 0.5, foes: ['overburden'] },
      { at: 0.66, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.78, foes: ['plumbline', 'sidekick', 'sidekick'] },
    ],
    scenes: [{ id: 'snap', s: 8260 }],
    medals: { gold: 63.5, silver: 70.5, bronze: 84 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'terminator', world: 'halo', kind: 'hunt', name: 'TERMINATOR LINE', place: 'The Broken Halo, Night Side',
    blurb: 'Race the edge of the planet’s shadow. She is dropping moons on it.',
    seed: 2512, heat: 3, mood: 1,
    segs: [
      st(380), down(80, 560), R(60, 600), cork(-1, 460), up(70, 540), tun(L(44, 520)), tun(st(260)), loop(46, 640), R(38, 460),
      ...fork(-1), L(72, 720), up(60, 520), cork(1, 460), down(90, 640), R(50, 640), st(320), L(44, 620), up(50, 560),
      R(60, 820), down(40, 520), L(40, 640), st(520), R(28, 560), up(30, 480), L(24, 600), st(900),
    ],
    fights: [
      { at: 0.07, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.2, foes: ['specula'] },
      { at: 0.38, foes: ['plumbline', 'sidekick', 'sidekick'] },
    ],
    boss: { id: 'syzygy', at: 0.53 },
    scenes: [{ id: 'tether', s: 7360 }],
    medals: { gold: 86.5, silver: 94, bronze: 110 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'lumen', world: 'abyss', kind: 'sprint', name: 'LUMEN DEEP', place: 'Viridian Abyss',
    blurb: 'Night on an ocean moon where everything glows and most of it bites.',
    seed: 2521, heat: 2, mood: 0,
    segs: [
      st(400), down(30, 420), R(70, 680), L(70, 680), up(46, 440), tun(R(30, 420)), tun(L(40, 440)), down(50, 520), st(240), cork(1, 440),
      L(84, 820), up(30, 360), ...fork(-1), R(56, 560), down(36, 420), L(38, 440), loop(46, 620), R(66, 640), up(40, 440),
      L(52, 540), down(40, 460), st(480),
    ],
    fights: [
      { at: 0.1, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.27, foes: ['volta'] },
      { at: 0.47, foes: ['kelvane', 'sidekick', 'sidekick'] },
      { at: 0.64, foes: ['specula'] },
      { at: 0.83, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick', 'sidekick'] },
    ],
    scenes: [{ id: 'leviathan', s: 10300 }],
    medals: { gold: 64, silver: 71, bronze: 85 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'fathom', world: 'abyss', kind: 'hunt', name: 'OLD FATHOM’S WAKE', place: 'Viridian Abyss, Storm Season',
    blurb: 'The storm has a rider. The rider has a whale. The whale has not eaten.',
    seed: 2522, heat: 3, mood: 1,
    segs: [
      st(380), L(58, 580), up(40, 440), R(88, 840), down(56, 540), cork(-1, 440), tun(st(300)), tun(L(46, 520)), up(30, 380),
      ...fork(1), R(60, 600), down(20, 360), loop(-46, 620), L(66, 680), up(30, 420), R(44, 560), st(260), L(50, 700), down(24, 480),
      R(56, 760), L(48, 700), up(24, 460), st(440), R(30, 600), L(26, 600), st(1000),
    ],
    fights: [
      { at: 0.08, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.21, foes: ['volta', 'sidekick', 'sidekick'] },
      { at: 0.4, foes: ['specula', 'sidekick', 'sidekick'] },
    ],
    boss: { id: 'fathom', at: 0.53 },
    scenes: [{ id: 'barrel', s: 2140 }],
    medals: { gold: 80.5, silver: 87.5, bronze: 103 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'emberglass', world: 'ember', kind: 'sprint', name: 'EMBERGLASS', place: 'The Emberglass Waste',
    blurb: 'Dead warships, live lava. The moon came apart last century and it is still falling.',
    seed: 2531, heat: 3, mood: 0,
    segs: [
      st(400), up(44, 420), down(70, 520), L(48, 520), tun(R(36, 460)), tun(st(260)), up(50, 440), R(92, 860), down(40, 420), loop(46, 640),
      L(60, 580), ...fork(1), up(36, 360), down(52, 440), cork(-1, 440), R(54, 540), L(76, 720), up(44, 440), down(60, 500),
      R(40, 460), cork(1, 440), st(480),
    ],
    fights: [
      { at: 0.09, foes: ['sidekick', 'sidekick', 'sidekick', 'sidekick', 'sidekick'] },
      { at: 0.25, foes: ['overburden', 'sidekick', 'sidekick'] },
      { at: 0.45, foes: ['stutterstep', 'sidekick', 'sidekick'] },
      { at: 0.62, foes: ['volta'] },
      { at: 0.81, foes: ['kelvane', 'stutterstep'] },
    ],
    scenes: [{ id: 'colossus', s: 6550 }, { id: 'dreadnought', s: 9700 }],
    medals: { gold: 65.5, silver: 72, bronze: 86 },
    sectors: [0.25, 0.5, 0.75],
  },
  {
    id: 'moonfall', world: 'ember', kind: 'hunt', name: 'MOONFALL', place: 'The Emberglass Waste, Last Light',
    blurb: 'The most beloved hero who ever lived is waiting at the end of the road. Bring everything.',
    seed: 2532, heat: 4, mood: 1,
    segs: [
      st(380), down(56, 460), R(76, 700), up(60, 500), cork(1, 440), L(66, 620), down(60, 520), tun(R(40, 480)), tun(L(30, 420)), up(40, 420),
      loop(-46, 640), ...fork(-1), R(58, 560), down(50, 480), L(88, 860), up(50, 520), R(46, 600), st(280), L(52, 720), down(30, 480),
      R(60, 820), up(30, 520), L(40, 640), st(460), R(34, 620), L(28, 620), st(1000),
    ],
    fights: [
      { at: 0.07, foes: ['stutterstep', 'sidekick', 'sidekick'] },
      { at: 0.2, foes: ['overburden', 'volta'] },
      { at: 0.38, foes: ['specula', 'kelvane'] },
    ],
    boss: { id: 'aureon', at: 0.53 },
    scenes: [{ id: 'moonstrike', s: 7560 }],
    medals: { gold: 90.5, silver: 98.5, bronze: 116 },
    sectors: [0.25, 0.5, 0.75],
  },
];

export const trackById = (id: string) => TRACKS.find((t) => t.id === id);

/** Metres a Survival stage is meant to run, and how many stages go by between bosses. */
export const SURVIVAL = { segs: 15, bossEvery: 3, heatPerStage: 0.55 } as const;

/** One stage of Survival: the worlds come round in turn, each stage longer on villains and shorter on mercy. */
export function survivalStage(seed: number, stage: number): TrackDef {
  const r = rng((seed ^ Math.imul(stage + 1, 0x9e3779b1)) >>> 0);
  const world = WORLD_IDS[(Math.abs(seed) + stage) % WORLD_IDS.length];
  const segs: Seg[] = [st(320)];
  let height = 0;
  let heading = 0;
  let last = '';
  for (let i = 0; i < SURVIVAL.segs; i++) {
    let k = r();
    if (last === 'big' && k < 0.24) k = 0.24 + r() * 0.7;
    if (k < 0.12) {
      segs.push(loop(r() < 0.5 ? 46 : -46, 640), st(160));
      last = 'big';
    } else if (k < 0.24) {
      segs.push(cork(r() < 0.5 ? 1 : -1, 440));
      last = 'big';
    } else if (k < 0.34) {
      segs.push(...fork(r() < 0.5 ? 1 : -1));
      last = 'fork';
    } else if (k < 0.72) {
      // Keep the road heading roughly one way, so it never comes back across itself.
      const dir = heading > 50 ? -1 : heading < -50 ? 1 : r() < 0.5 ? 1 : -1;
      const deg = range(r, 34, 84);
      heading += dir * deg;
      const g = R(dir * deg, deg * range(r, 8.5, 11) + 120);
      segs.push(r() < 0.25 ? tun(g) : g);
      last = 'turn';
    } else {
      const h = height > 60 ? -range(r, 30, 60) : height < -40 ? range(r, 30, 60) : pick(r, [-1, 1]) * range(r, 26, 60);
      height += h;
      segs.push(up(h, range(r, 380, 560)));
      last = 'hill';
    }
  }
  segs.push(st(420));
  const pool: FoeId[] = ['kelvane', 'stutterstep', 'overburden', 'volta', 'plumbline', 'specula'];
  const boss = stage % SURVIVAL.bossEvery === SURVIVAL.bossEvery - 1;
  const fights: Encounter[] = [];
  const last2 = boss ? 0.32 : 0.86;
  for (let at = 0.1; at <= last2; at += 0.19) {
    const foes: FoeId[] = [];
    const kicks = Math.min(6, 3 + Math.floor(stage / 2));
    if (fights.length % 2 === 0) for (let i = 0; i < kicks; i++) foes.push('sidekick');
    else {
      foes.push(pick(r, pool));
      if (stage >= 2) foes.push('sidekick', 'sidekick');
      if (stage >= 5) foes.push(pick(r, pool));
    }
    fights.push({ at, foes });
  }
  const bosses: Record<WorldId, BossId> = { halcyon: 'highrise', halo: 'syzygy', abyss: 'fathom', ember: 'aureon' };
  if (boss) segs.push(R(range(r, -30, 30), 700), st(300), L(range(r, -30, 30), 700), st(700));
  const def: TrackDef = {
    id: 'survival', world, kind: boss ? 'hunt' : 'sprint', name: `STAGE ${stage + 1}`, place: 'Survival', blurb: '',
    seed: (seed + stage * 977) >>> 0, heat: Math.min(5, 1.5 + stage * SURVIVAL.heatPerStage), mood: ((stage >> 2) % 2) as 0 | 1,
    segs, fights, boss: boss ? { id: bosses[world], at: 0.36 } : undefined,
    medals: { gold: 0, silver: 0, bronze: 0 }, sectors: [],
  };
  const scene = sceneFor(def, new Track(segs), r);
  if (scene) def.scenes = [scene];
  return def;
}
