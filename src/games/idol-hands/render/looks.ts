// The five places: light, air and paint. Everything here is a colour or a number, so walking from one to the next is just
// a blend.

import * as THREE from 'three';

export interface Look {
  name: string;
  /** The light: colour, strength, and where it comes from. */
  sun: string;
  sunPow: number;
  sunAt: readonly [number, number, number];
  /** What fills the shadows, from above and from below. */
  sky: string;
  skyPow: number;
  ground: string;
  /** The dome: overhead, the horizon, the glow round the sun, clouds and how many, stars, and the far hills. */
  zenith: string;
  horizon: string;
  halo: string;
  cloud: string;
  clouds: number;
  stars: number;
  hills: string;
  hillsUp: number;
  /** Air: its colour, how thick, and the mist (or worse) below. */
  fog: string;
  dense: number;
  mist: string;
  /** Metres below the path where the sea starts. */
  sea: number;
  /** How much of each sea: mist, water, lava, cloud. */
  seas: readonly [number, number, number, number];
  seaA: string;
  seaB: string;
  /** Paint: two stone colours, what grows on top (two), how much of it, the cracks, and whether they glow. */
  stoneA: string;
  stoneB: string;
  topA: string;
  topB: string;
  grow: number;
  crack: string;
  ember: string;
  emberPow: number;
  leafA: string;
  leafB: string;
  /** The last touch: exposure, colour strength, and a tint for darks and lights. */
  expose: number;
  sat: number;
  lows: string;
  highs: string;
  bloom: number;
  /** What drifts through the air: colour, how fast it falls, how far it's blown, how much it glows, size, how many (0..1). */
  drift: { col: string; fall: number; blow: number; glow: number; size: number; many: number };
}

export const LOOKS: Look[] = [
  {
    name: 'The Overgrowth',
    sun: '#ffe6b4', sunPow: 1.95, sunAt: [0.55, 0.62, -0.5],
    sky: '#9fd2f2', skyPow: 0.62, ground: '#8f9a4e',
    zenith: '#2a8fd6', horizon: '#cdeee6', halo: '#fff0bc', cloud: '#fffaf0', clouds: 0.55, stars: 0, hills: '#6fb3a0', hillsUp: 0.16,
    fog: '#a4d9d2', dense: 0.0078, mist: '#e6f3d2', sea: 15, seas: [1, 0, 0, 0], seaA: '#d3ecc9', seaB: '#8fc7b0',
    stoneA: '#c7ae84', stoneB: '#97927c', topA: '#86ad3c', topB: '#3f7c38', grow: 0.62, crack: '#4a4a2c', ember: '#000000', emberPow: 0,
    leafA: '#2f8438', leafB: '#b5d63f',
    expose: 1.0, sat: 1.12, lows: '#0d2230', highs: '#fff4da', bloom: 0.32,
    drift: { col: '#fff3a8', fall: 0.12, blow: 0.5, glow: 1, size: 0.05, many: 0.5 },
  },
  {
    name: 'The Murk',
    sun: '#ffa48c', sunPow: 1.5, sunAt: [-0.62, 0.34, -0.6],
    sky: '#7f7fe0', skyPow: 0.85, ground: '#3fa08f',
    zenith: '#241c52', horizon: '#ff9a8f', halo: '#ffc09a', cloud: '#c86f9f', clouds: 0.75, stars: 0.6, hills: '#5b4a86', hillsUp: 0.12,
    fog: '#7a6aa6', dense: 0.0112, mist: '#4fae9f', sea: 6.5, seas: [0.25, 0.75, 0, 0], seaA: '#2f6f74', seaB: '#16303f',
    stoneA: '#8d86a6', stoneB: '#686f88', topA: '#6fae74', topB: '#3f7f78', grow: 0.75, crack: '#2a2440', ember: '#36e0c0', emberPow: 0.12,
    leafA: '#3d6b52', leafB: '#9dbb5c',
    expose: 1.08, sat: 1.15, lows: '#160e33', highs: '#ffe2d6', bloom: 0.6,
    drift: { col: '#b8ff7a', fall: -0.05, blow: 0.35, glow: 3.2, size: 0.055, many: 0.7 },
  },
  {
    name: 'The Shivers',
    sun: '#ffe6c8', sunPow: 1.25, sunAt: [0.5, 0.42, 0.55],
    sky: '#8fbcf5', skyPow: 0.62, ground: '#a9c3ea',
    zenith: '#2f72cf', horizon: '#ffd3c9', halo: '#fff0df', cloud: '#ffffff', clouds: 0.5, stars: 0, hills: '#9db9e2', hillsUp: 0.3,
    fog: '#c9def5', dense: 0.0092, mist: '#f0f6ff', sea: 17, seas: [0.8, 0, 0, 0.2], seaA: '#f0f6ff', seaB: '#a9c6ec',
    stoneA: '#8f9cb8', stoneB: '#6b7a9c', topA: '#eef4ff', topB: '#c9dcf8', grow: 1.0, crack: '#33415f', ember: '#000000', emberPow: 0,
    leafA: '#21594f', leafB: '#5f9f82',
    expose: 0.98, sat: 1.12, lows: '#0c1a3a', highs: '#fff6ee', bloom: 0.28,
    drift: { col: '#ffffff', fall: 1.5, blow: 2.2, glow: 0.35, size: 0.06, many: 1 },
  },
  {
    name: 'The Oven',
    sun: '#ffab72', sunPow: 2.0, sunAt: [-0.45, 0.42, 0.6],
    sky: '#8a5cc0', skyPow: 0.8, ground: '#ff6a28',
    zenith: '#2a1238', horizon: '#ff8a4a', halo: '#ffd08a', cloud: '#7a3050', clouds: 0.95, stars: 0.15, hills: '#4a1f3a', hillsUp: 0.26,
    fog: '#a04a4c', dense: 0.0092, mist: '#ff7a30', sea: 19, seas: [0.1, 0, 0.9, 0], seaA: '#ffb03a', seaB: '#7a1408',
    stoneA: '#a08a94', stoneB: '#6a5a70', topA: '#a5837a', topB: '#776068', grow: 0.4, crack: '#ff5a1a', ember: '#ff5a14', emberPow: 2.6,
    leafA: '#7a3a24', leafB: '#e0862f',
    expose: 1.2, sat: 1.05, lows: '#1c0a2a', highs: '#ffe9cf', bloom: 0.62,
    drift: { col: '#ff9a3a', fall: -0.9, blow: 1.2, glow: 4, size: 0.045, many: 0.85 },
  },
  {
    name: 'Cloud Nine',
    sun: '#ffe2b4', sunPow: 1.15, sunAt: [0.35, 0.6, -0.6],
    sky: '#a9b8ff', skyPow: 0.6, ground: '#ffc0d8',
    zenith: '#4a86ee', horizon: '#f7bfdc', halo: '#ffe9c4', cloud: '#fbf0f6', clouds: 0.7, stars: 0, hills: '#d79ad0', hillsUp: 0.1,
    fog: '#f3c4e0', dense: 0.0062, mist: '#f3dcee', sea: 13, seas: [0.1, 0, 0, 0.9], seaA: '#f4e6f2', seaB: '#c99ad6',
    stoneA: '#ead9bd', stoneB: '#cdb2b0', topA: '#86cf8a', topB: '#4fae90', grow: 0.42, crack: '#c79a5a', ember: '#ffcf6a', emberPow: 0.25,
    leafA: '#f06f9f', leafB: '#ffd9e6',
    expose: 0.92, sat: 1.2, lows: '#241a48', highs: '#fffaf0', bloom: 0.22,
    drift: { col: '#ffc4d8', fall: 0.45, blow: 1.1, glow: 0.5, size: 0.075, many: 0.8 },
  },
];

const COLS = ['sun', 'sky', 'ground', 'zenith', 'horizon', 'halo', 'cloud', 'hills', 'fog', 'mist', 'seaA', 'seaB', 'lows', 'highs'] as const;
const NUMS = ['sunPow', 'skyPow', 'clouds', 'stars', 'hillsUp', 'dense', 'sea', 'expose', 'sat', 'bloom'] as const;
type ColKey = (typeof COLS)[number];
type NumKey = (typeof NUMS)[number];

/** A look somewhere between two places. */
export class Mood {
  c = Object.fromEntries(COLS.map((k) => [k, new THREE.Color()])) as Record<ColKey, THREE.Color>;
  n = Object.fromEntries(NUMS.map((k) => [k, 0])) as Record<NumKey, number>;
  sunAt = new THREE.Vector3();
  seas = new THREE.Vector4();
  drift = { col: new THREE.Color(), fall: 0, blow: 0, glow: 0, size: 0, many: 0 };
  private t = new THREE.Color();

  blend(a: Look, b: Look, t: number) {
    for (const k of COLS) this.c[k].set(a[k]).lerp(this.t.set(b[k]), t);
    for (const k of NUMS) this.n[k] = a[k] + (b[k] - a[k]) * t;
    this.sunAt.set(...a.sunAt).normalize().lerp(new THREE.Vector3(...b.sunAt).normalize(), t);
    this.sunAt.y = Math.max(0.25, this.sunAt.y);
    this.sunAt.normalize();
    this.seas.set(...a.seas).lerp(new THREE.Vector4(...b.seas), t);
    this.drift.col.set(a.drift.col).lerp(this.t.set(b.drift.col), t);
    for (const k of ['fall', 'blow', 'glow', 'size', 'many'] as const) this.drift[k] = a.drift[k] + (b.drift[k] - a.drift[k]) * t;
    return this;
  }
}
