// The Emberglass Waste: a desert where a war fleet fell out of the sky and the lava came up to meet it. Mesas, arches,
// crystal the size of buildings, dead ships half under the sand, and a moon in pieces overhead.

import * as THREE from 'three';
import { pick, range, smooth } from '../../core/math.ts';
import { newFrame } from '../../core/track.ts';
import { Field, trackMatrix } from '../field.ts';
import { Kit, type Look } from '../kit.ts';
import { finish, type Ctx, type Mood, type WorldBuilder } from './world.ts';

export const EMBER_MOODS: [Mood, Mood] = [
  {
    sun: [0.5, 0.42, -0.75], sunCol: '#ffe0b0', sunPower: 5.0,
    zenith: '#0a86bc', horizon: '#ffd6a0', nadir: '#b8683c', glow: '#ff9a4a', sky: 1.05,
    fog: { density: 0.0007, fall: 0.0075, base: 0, most: 0.96, tint: '#fbe8dc' },
    rim: '#ffd8b0', fill: ['#86ccf4', '#d8804c', 2.0], env: 0.85,
    grade: { exposure: 0.98, lift: '#0c0a1c', gain: '#fffaf2', sat: 1.24, contrast: 0.42, bloom: 0.7, rays: 0.55, raysCol: '#ffcf90' },
    deck: 'glass', strip: ['#3fe0ff', '#e6f6ff'],
  },
  {
    sun: [-0.12, 0.1, -1], sunCol: '#ff9450', sunPower: 4.2,
    zenith: '#07174a', horizon: '#1f8f9c', nadir: '#0c2038', glow: '#ff5a1c', sky: 0.95,
    fog: { density: 0.0009, fall: 0.0075, base: 0, most: 0.97, tint: '#c4e4ea' },
    rim: '#ff9a5a', fill: ['#4ac0e8', '#3a3a88', 2.1], env: 1.0,
    grade: { exposure: 1.08, lift: '#040a22', gain: '#fcf6f0', sat: 1.12, contrast: 0.48, bloom: 0.95, rays: 0.95, raysCol: '#ff7a3a' },
    deck: 'glass', strip: ['#39d8ff', '#d5ecff'],
  },
];

const ROCK: Look = { c: '#b06a42', rough: 0.92, pat: 'rock' };
const ROCK2: Look = { c: '#8a4a34', rough: 0.92, pat: 'rock' };
const HULL: Look = { c: '#6a625c', rough: 0.6, metal: 0.55, pat: 'panel' };
const DARK: Look = { c: '#2e2826', rough: 0.7, metal: 0.4, pat: 'panel' };
const RUST: Look = { c: '#a0542c', rough: 0.85, metal: 0.25, pat: 'panel' };
const GLASS = (c: string): Look => ({ c, rough: 0.05, metal: 0.25, glow: 0.45 });

const rndOf = (seed: number) => {
  let q = seed;
  return () => ((q = (q * 16807) % 2147483647) / 2147483647);
};

/** A mesa or butte: hard beds standing out as ledges, flutes worn down between them, scree banked at the foot. */
function mesa(seed: number, w: number, h: number): THREE.BufferGeometry {
  const rnd = rndOf(seed);
  const k = new Kit();
  const seg = 24;
  const flute = Array.from({ length: seg }, () => 0.74 + rnd() * 0.5);
  // Up the side in pairs, so a ledge is a ledge: out, then straight up, then in.
  const rows: [number, number][] = [[0, 1.95], [0.1, 1.42], [0.17, 1.14]];
  for (let u = 0.2, r = 1.06; u < 0.93; ) {
    const lift = 0.07 + rnd() * 0.11;
    rows.push([u, r], [Math.min(0.95, u + lift), r - 0.035]);
    u += lift + 0.004;
    r -= rnd() < 0.3 ? -0.05 : 0.03 + rnd() * 0.08;
  }
  rows.push([0.985, rows[rows.length - 1][1] * 0.93], [1, 0.02]);
  const pos: number[] = [];
  const idx: number[] = [];
  rows.forEach(([u, rad], j) => {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const o = 1 + (flute[i % seg] - 1) * Math.min(1, u * 5) + 0.05 * Math.sin(j * 1.9 + i * 1.3);
      pos.push(Math.cos(a) * w * rad * (0.4 + 0.6 * o), u * h - 20, Math.sin(a) * w * rad * (0.4 + 0.6 * o) * 0.8);
    }
  });
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) { const o = j * (seg + 1) + i; idx.push(o, o + seg + 1, o + 1, o + 1, o + seg + 1, o + seg + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  k.add(g, ROCK);
  g.dispose();
  // What has come down off it.
  for (let i = 0; i < 9; i++) { const a = rnd() * 6.28; const q = w * 0.17 * (0.5 + rnd()); k.box(q, q * (0.6 + rnd() * 0.7), q * 1.1, i % 3 ? ROCK : ROCK2, Math.cos(a) * w * 1.3, -9 + rnd() * 7, Math.sin(a) * w * 1.1, { b: w * 0.03, rx: rnd() * 3, ry: rnd() * 3, rz: rnd() * 3 }); }
  return k.build();
}

/** A gate cut into the living rock by whoever was here first. It faces +x, and somebody has left the lights on. */
function ruin(seed: number): THREE.BufferGeometry {
  const rnd = rndOf(seed);
  const k = new Kit();
  const lamp: Look = { c: '#ffb45a', glow: 3.2 };
  k.box(26, 84, 62, ROCK, -20, 22, 0, { b: 5, tx: 0.7, tz: 0.8 });
  k.box(18, 60, 26, ROCK2, -14, 8, 38, { b: 4, tx: 0.7, tz: 0.7, ry: 0.4 });
  k.box(16, 44, 22, ROCK, -12, 2, -40, { b: 4, tx: 0.6, tz: 0.7, ry: -0.5 });
  // The recess, then a front built out from it in layers.
  k.box(1.2, 44, 32, { c: '#1c1412', rough: 0.95 }, -6.6, 12, 0, { b: 0.2 });
  k.box(1, 26, 9, lamp, -6, 4, 0, { b: 0.2 });
  k.box(1.4, 5, 5, lamp, -5.8, 27, 0, { b: 0.4, rx: Math.PI / 4 });
  for (const z of [-15, -8.4, 8.4, 15]) {
    k.lathe([[2.6, -12], [2.6, -9], [1.8, -8], [1.55, 20], [2.4, 22], [2.8, 25]], ROCK, -3.5, 0, z, { seg: 10 });
    if (rnd() < 0.7) k.box(0.5, 13, 0.7, { c: '#5ff0ff', glow: 2.6 }, -1.6, 6, z, { b: 0.1 });
  }
  k.box(9, 5, 40, ROCK2, -4, 27.5, 0, { b: 0.7 });
  k.box(7, 4, 34, ROCK, -4.5, 32, 0, { b: 0.7 });
  k.box(6, 10, 22, ROCK2, -5, 38, 0, { b: 0.8, tz: 0.25 });
  for (let i = 0; i < 6; i++) k.box(5 + i * 2.6, 2.2, 28 + i * 3.4, i % 2 ? ROCK : ROCK2, 0 + i * 1.2, -12 - i * 2.1, 0, { b: 0.3 });
  // Two watchers, one of them missing its head.
  for (const q of [-1, 1]) k.at(4, -10, q * 24, () => {
    k.box(9, 9, 9, ROCK2, 0, 0, 0, { b: 0.6 });
    k.lathe([[4.4, 4], [4, 12], [5, 22], [5.6, 27], [2, 30]], ROCK, 0, 0, 0, { seg: 8 });
    k.both(() => k.box(2.2, 15, 2.6, ROCK2, 5.4, 18, 0, { b: 0.7 }));
    if (q > 0) { k.box(6, 7.5, 5.4, ROCK, 0, 34, 0, { b: 1.2, tx: 0.7, tz: 0.7 }); k.box(0.5, 1, 4, lamp, 3, 35, 0, { b: 0.1 }); } else k.box(6, 7, 6, ROCK, 9, -3, 6, { b: 1.2, rz: 1.1 });
  });
  return k.build();
}

/** A piece of the fleet that stopped when it met a cliff: an engine block and a fin, driven in, still smouldering. */
function stuck(): THREE.BufferGeometry {
  const rnd = rndOf(43);
  const k = new Kit();
  k.box(24, 58, 40, ROCK, -20, 10, 0, { b: 5, tx: 0.7, tz: 0.7 });
  k.at(-4, 20, 0, () => {
    k.loft([{ z: -26, w: 9, h: 7, n: 3 }, { z: -6, w: 11, h: 9, n: 3 }, { z: 14, w: 10, h: 8, n: 3 }], HULL, { seg: 18 });
    k.box(3, 30, 20, HULL, 2, 17, -4, { b: 0.6, tz: 0.4, rz: -0.12 });
    k.box(1.6, 10, 16, RUST, 3, 26, -6, { b: 0.4, tz: 0.5, rz: -0.12 });
    for (const [x, y] of [[-4, -2.6], [4, -2.6], [0, 4]]) { k.cyl(4.2, 3, 8, DARK, x, y, 17, { rx: Math.PI / 2, seg: 12 }); k.cyl(3, 3, 0.8, { c: '#ff6a22', glow: 3.4 }, x, y, 20.6, { rx: Math.PI / 2, seg: 12 }); }
    for (let i = 0; i < 6; i++) k.ring(10.5 - i * 0.5, 0.7, i % 2 ? RUST : DARK, 0, 0, -24 + i * 6, { seg: 18, side: 5, arc: 4.4, rz: i });
  }, 0.5, 1.15, 0.24);
  // Torn plate and hanging cable.
  for (let i = 0; i < 9; i++) k.box(1, 5 + rnd() * 8, 4 + rnd() * 7, i % 2 ? RUST : HULL, -3 + rnd() * 7, -8 + rnd() * 34, (rnd() - 0.5) * 38, { b: 0.2, rx: rnd() * 3, rz: (rnd() - 0.5) * 1.6 });
  for (let i = 0; i < 5; i++) { const z = -14 + i * 7; k.tube([[-3, 28 + rnd() * 6, z], [2 + rnd() * 3, 12, z + 2], [0, -8 - rnd() * 6, z + 4]], () => 0.45, i % 2 ? DARK : { c: '#ff8a3a', glow: 1.4 }, { side: 5, seg: 8 }); }
  return k.build();
}

/** A natural arch wide enough to fly under. */
function arch(seed: number): THREE.BufferGeometry {
  const rnd = rndOf(seed);
  const k = new Kit();
  k.tube([[-46, -30, 0], [-42, 6, 3], [-31, 30, 1], [-8, 44, -2], [16, 42, 1], [35, 26, 3], [44, 2, -1], [49, -30, 0]], (u) => 8.5 + 6 * Math.pow(Math.abs(u - 0.48) * 2, 2) + Math.sin(u * 21 + seed) * 1.4, ROCK, { side: 12, seg: 38 });
  k.tube([[-52, -30, 8], [-48, 0, 9], [-40, 18, 6], [-32, 28, 2]], (u) => 6 * (1 - u * 0.6), ROCK2, { side: 9, seg: 16 });
  for (let i = 0; i < 8; i++) k.box(5 + rnd() * 6, 4 + rnd() * 7, 5 + rnd() * 6, ROCK2, (rnd() < 0.5 ? -1 : 1) * (40 + rnd() * 16), -10 + rnd() * 8, (rnd() - 0.5) * 26, { b: 1.4, rx: rnd() * 3, ry: rnd() * 3 });
  for (let i = 0; i < 7; i++) k.at(-30 + i * 10, 33 - Math.abs(i - 3) * 4.4, 0, () => k.cyl(1.2, 0.1, 7 + rnd() * 7, GLASS('#5fe0ff'), 0, -3, 0, { seg: 5, rx: Math.PI }));
  return k.build();
}

function crystals(c: string, seed: number): THREE.BufferGeometry {
  const rnd = rndOf(seed);
  const k = new Kit();
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const t = i ? 0.18 + rnd() * 0.5 : 0.08;
    const l = i ? 12 + rnd() * 26 : 52;
    const w = i ? 1.6 + rnd() * 3 : 5.4;
    k.at(Math.cos(a) * (i ? 4 : 0), -4, Math.sin(a) * (i ? 4 : 0), () => {
      k.cyl(w * 0.8, w, l * 0.8, GLASS(c), 0, l * 0.4, 0, { seg: 6 });
      k.cyl(w, 0.05, l * 0.26, GLASS(c), 0, l * 0.93, 0, { seg: 6 });
      k.cyl(w * 0.3, w * 0.35, l * 0.7, { c: '#ffffff', glow: 1.6 }, 0, l * 0.4, 0, { seg: 5 });
    }, Math.sin(a) * t, 0, -Math.cos(a) * t);
  }
  for (let i = 0; i < 8; i++) k.box(4 + rnd() * 5, 3 + rnd() * 3, 4 + rnd() * 5, ROCK2, (rnd() - 0.5) * 20, -2, (rnd() - 0.5) * 20, { b: 1, rx: rnd() * 3, ry: rnd() * 3 });
  return k.build();
}

/** A capital ship, nose down in the sand, ribs showing, reactor still leaking light. */
function hulk(): THREE.BufferGeometry {
  const rnd = rndOf(17);
  const k = new Kit();
  k.loft([{ z: -150, w: 10, h: 7, n: 2 }, { z: -110, w: 30, h: 20, n: 2.4 }, { z: -30, w: 44, h: 31, n: 3 }, { z: 26, w: 46, h: 33, n: 3.2 }], HULL, { seg: 26, caps: false });
  k.loft([{ z: -110, w: 27, h: 17, n: 2.4 }, { z: -30, w: 41, h: 28, n: 3 }, { z: 24, w: 43, h: 30, n: 3.2 }], DARK, { seg: 26 });
  // Where it broke: the ribs run on with nothing on them.
  for (let i = 0; i < 9; i++) k.ring(44 - i * 0.9, 1.9, i % 2 ? RUST : DARK, 0, 0, 34 + i * 13, { seg: 30, side: 6, arc: Math.PI * (1.9 - i * 0.13), rz: -0.4 + i * 0.16 });
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 1.4 - 0.2; k.box(2.4, 2.4, 118 - i * 8, RUST, Math.cos(a) * 43, Math.sin(a) * 31, 80 - i * 4, { b: 0.4 }); }
  for (let i = 0; i < 26; i++) k.box(3 + rnd() * 9, 2 + rnd() * 8, 4 + rnd() * 14, i % 3 ? HULL : RUST, (rnd() - 0.5) * 56, 24 + rnd() * 14, -100 + rnd() * 120, { b: 0.7, rx: (rnd() - 0.5) * 0.3 });
  k.box(26, 40, 40, HULL, 0, 46, -10, { b: 4, tx: 0.6, tz: 0.5 });
  k.box(50, 7, 18, HULL, 0, 66, -8, { b: 2 });
  for (let i = 0; i < 12; i++) { const a = rnd() * Math.PI; k.box(rnd() * 8 + 4, 0.8, rnd() * 10 + 4, { c: '#ff7a2a', glow: 3.4 }, Math.cos(a) * 41, Math.sin(a) * 28, 20 + rnd() * 6, { rz: a, b: 0.1 }); }
  k.ball(17, { c: '#ff8a30', glow: 3 }, 0, -4, 30, { seg: 16 });
  for (let i = 0; i < 4; i++) k.both(() => { k.box(9, 4, 9, DARK, 30 - i * 2, 25, -90 + i * 30, { b: 1.2, tx: 0.7, tz: 0.7 }); k.cyl(1.2, 0.8, 26, RUST, 32 - i * 2, 29, -102 + i * 30, { rx: -Math.PI / 2 + 0.3 - i * 0.12, seg: 8 }); });
  return k.build();
}

/** Bones of something that was here before the ships. */
function titan(): THREE.BufferGeometry {
  const k = new Kit();
  const bone: Look = { c: '#e2cdae', rough: 0.75, pat: 'rock' };
  for (let i = 0; i < 11; i++) {
    const z = -70 + i * 14;
    const h = 40 - Math.abs(i - 4) * 3.6;
    k.both(() => k.tube([[2, 4, z], [h * 0.52, 0.5 + h * 0.4, z + 3], [h * 0.72, h * 0.9, z + 7], [h * 0.42, h * 1.4, z + 11]], (u) => 2.5 * (1 - u * 0.72), bone, { side: 7, seg: 14 }));
    k.box(6, 5, 9, bone, 0, 2, z, { b: 1.6 });
    k.box(1.6, 8, 4, bone, 0, 7, z, { b: 0.6, tx: 0.5, tz: 0.5 });
  }
  k.at(0, 14, -104, () => {
    k.loft([{ z: -34, w: 4, h: 3, n: 2 }, { z: -20, w: 9, h: 6 }, { z: -2, w: 13, h: 11 }, { z: 14, w: 10, h: 9 }], bone, { seg: 16 });
    k.both(() => { k.ball(4.2, DARK, 9, 3, -2, { seg: 10 }); k.ball(1.4, { c: '#ff6a2a', glow: 5 }, 10.4, 3, -4, { seg: 8 }); k.tube([[8, 9, 4], [20, 22, 10], [24, 38, 0], [18, 48, -12]], (u) => 3 * (1 - u * 0.85), bone, { side: 7, seg: 14 }); });
    for (let i = 0; i < 12; i++) k.both(() => k.cyl(0.9, 0.1, 5, bone, 3 + i * 0.6, -4, -32 + i * 2.6, { rx: Math.PI, seg: 5 }));
  }, 0.25);
  return k.build();
}

export function* buildEmber(ctx: Ctx): WorldBuilder {
  const { track, place, rand: r, mats, root, dense, view } = ctx;
  const m = EMBER_MOODS[ctx.def.mood];
  const L = track.length;
  const fields: Field[] = [];
  const own: { dispose(): void }[] = [];
  const dusk = ctx.def.mood === 1;
  const dust = { color: dusk ? '#4a6a88' : '#eab070', amount: 0.75 };
  // Red sandstone and lava light by day; blue slate with teal crystal running through it under the broken moon.
  const beds = dusk ? { vein: '#1affd8', glow: 2.6, pale: '#93a6cc', deep: '#34356a' } : { vein: '#ff7a1e', glow: 1.9, pale: '#d9a679', deep: '#5c2320' };
  const rock = mats.uber({ field: true, rock: 34, rim: 0.3, env: 0.5, dust, beds });
  const metal = mats.uber({ field: true, rock: 20, panel: 15, rim: 0.4, dust });
  const glass = mats.uber({ field: true, rock: 20, rim: 1.2, env: 1.9, key: 'crystal', frag: 'if (cPat == 0 && vMat.z < 1.) { totalEmissiveRadiance += diffuseColor.rgb * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.) * 5.; }' });
  const f = newFrame();
  const mm = new THREE.Matrix4();
  /** A shade for one piece of stone. */
  const stone = (t: number): [number, number, number] => (dusk ? [t * 0.62, t * 1.0, t * 2.4] : [t * 1.05, t, t * 0.95]);
  const showy = (s: number, pad: number) => track.within(track.loops, s, pad) || track.within(track.corks, s, pad);

  // The ground: dunes everywhere, dropping away wherever the road runs, with lava standing in the low places.
  let low = Infinity;
  for (let i = 0; i < track.n; i++) low = Math.min(low, track.pos[i * 3 + 1]);
  const base = low - 26;
  const n2 = (x: number, z: number) => Math.sin(x * 0.0061 + 1.3) * Math.cos(z * 0.0053) + 0.5 * Math.sin(x * 0.013 - z * 0.011) + 0.28 * Math.sin(z * 0.027 + Math.sin(x * 0.019) * 2);
  const height = (x: number, z: number): number => {
    const near = place.heights(x, z, 300);
    const dune = n2(x, z) * 17 + 11 * Math.abs(Math.sin((x + n2(x, z) * 40) * 0.021 + z * 0.008));
    if (!near) return base + dune + 18;
    // Follow the road's own height, a good way under it, and keep a trench clear beneath.
    const k = smooth((near.d - 34) / 190);
    const under = near.lo - 12;
    const free = Math.max(base + dune, near.lo - 14 + dune * 0.9 + 22 * smooth((near.d - 90) / 200));
    return under * (1 - k) + Math.min(free, near.d < 60 ? under + 6 : free) * k;
  };
  /** How molten the ground is: rivers of it running beside the road, for stretches at a time. */
  const river = (x: number, z: number): number => {
    const near = place.heights(x, z, 130);
    if (!near) return 0;
    const patch = smooth((Math.sin(x * 0.0031 + 2) + Math.sin(z * 0.0043) + 0.5 * Math.sin((x + z) * 0.011) + 0.9) * 0.9);
    return patch * smooth((near.d - 16) / 14) * (1 - smooth((near.d - 70) / 34));
  };
  const cell = 26;
  const T = 14;
  const tiles = new Map<string, THREE.Mesh>();
  const ground = mats.uber({ rock: 46, rim: 0.12, env: 0.35, key: 'sand', frag: `
    {
      float hgt = vMat.x; // painted per vertex: how low this is
      vec3 wn = inverseTransformDirection(normal, viewMatrix);
      vec2 q = vWP.xz; float d = length(vWP - cameraPosition);
      float rip = sin(q.x * .55 + fbm2(q * .035) * 16. + q.y * .16) * smoothstep(240., 30., d);
      vec4 t = texture2D(tRock, q * .011), t2 = texture2D(tRock, q * .0031);
      vec3 sand = mix(vec3(.80, .46, .24), vec3(.62, .30, .17), t2.w) * (.86 + .1 * rip + .16 * t.w);
      ${dusk ? 'sand *= vec3(.34, .62, 1.35);' : ''}
      vec3 rk = vec3(.26, .13, .10) * (.6 + .7 * t.w) * (1. - .6 * t.z);
      float st = smoothstep(.93, .78, wn.y + (t.w - .5) * .1);
      diffuseColor.rgb = mix(sand, rk, st);
      roughnessFactor = .95; metalnessFactor = 0.;
      normal = normalize(normal + vec3(rip * .07, 0., rip * .03));
      // Lava: a crust that cracks and drifts, brightest where it's thin.
      float lv = smoothstep(.55, .62, hgt + (t2.w - .5) * .3);
      if (lv > 0.) {
        vec2 u = q * .024 + vec2(uTime * .025, uTime * .014);
        float w = fbm2(u + fbm2(u * 1.7 + uTime * .02) * 1.5), cr = abs(vn2(u * 2.6 + w * 2.) - .5) * 2.;
        float hot = smoothstep(.34, .0, cr) + smoothstep(.62, .8, w) * .9;
        vec3 lav = mix(vec3(.05, .02, .02), vec3(3.6, .75, .08), clamp(hot, 0., 1.)); lav += vec3(4., 2.4, .5) * smoothstep(.10, .0, cr);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03), lv); totalEmissiveRadiance += lav * lv + vec3(1.2, .25, .03) * smoothstep(.42, .56, hgt) * (1. - lv) * .7;
        roughnessFactor = mix(roughnessFactor, .5, lv);
      }
    }` });
  const reach = Math.min(1100, view * 0.7);
  const want = new Set<string>();
  const size = cell * T;
  for (let i = 0; i < track.n; i += 12) {
    const x = track.pos[i * 3];
    const z = track.pos[i * 3 + 2];
    const c = Math.ceil(reach / size);
    const cx = Math.floor(x / size);
    const cz = Math.floor(z / size);
    for (let a = -c; a <= c; a++) for (let b = -c; b <= c; b++) if (Math.hypot(a, b) <= c + 0.3) want.add(`${cx + a},${cz + b}`);
  }
  yield 0.1;
  const all = [...want];
  const N = T + 1;
  const cache = new Map<number, number>();
  const H = (i: number, j: number) => {
    const key = (i + 5000) * 20000 + j + 5000;
    let v = cache.get(key);
    if (v === undefined) cache.set(key, (v = height(i * cell, j * cell)));
    return v;
  };
  for (let t = 0; t < all.length; t++) {
    const [a, b] = all[t].split(',').map(Number);
    const pos = new Float32Array(N * N * 3);
    const nor = new Float32Array(N * N * 3);
    const mat = new Float32Array(N * N * 4);
    const col = new Float32Array(N * N * 3).fill(1);
    const idx: number[] = [];
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const gi = a * T + i;
        const gj = b * T + j;
        const y = H(gi, gj);
        const o = j * N + i;
        pos.set([gi * cell, y, gj * cell], o * 3);
        const nx = H(gi - 1, gj) - H(gi + 1, gj);
        const nz = H(gi, gj - 1) - H(gi, gj + 1);
        const l = Math.hypot(nx, 2 * cell, nz);
        nor.set([nx / l, (2 * cell) / l, nz / l], o * 3);
        // Lower than its surroundings: where the lava pools.
        const dip = (H(gi - 3, gj) + H(gi + 3, gj) + H(gi, gj - 3) + H(gi, gj + 3)) / 4 - y;
        mat.set([Math.min(1, Math.max(0, 0.3 + dip * 0.035 + river(gi * cell, gj * cell) * 0.55)), 0, 0, 0], o * 4);
        if (i < T && j < T) idx.push(o, o + N, o + 1, o + 1, o + N, o + N + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const q = new THREE.Mesh(g, ground);
    q.matrixAutoUpdate = false;
    q.receiveShadow = true;
    root.add(q);
    tiles.set(all[t], q);
    own.push(g);
    if (t % 10 === 9) yield 0.1 + 0.25 * (t / all.length);
  }
  const groundAt = (x: number, z: number) => height(x, z);
  yield 0.4;

  // Mesas: canyon walls close in, monuments further off.
  const wide = [40, 56, 30, 74];
  const mesas = [mesa(3, wide[0], 130), mesa(29, wide[1], 170), mesa(77, wide[2], 200), mesa(101, wide[3], 110)].map((g) => new Field(g, rock, { back: 140, front: view }, true));
  for (const [x0, x1, gap] of [[78, 140, 96], [170, 330, 110], [380, 760, 100]] as const)
    for (const side of [-1, 1])
      for (let s = -560 + (side > 0 ? 45 : 0); s < L + 1500; s += (gap * range(r, 0.75, 1.35)) / dense) {
        const o = place.at(s, side * range(r, x0, x1));
        const k = range(r, 0.6, 1.4) * (x0 > 300 ? 1.7 : 1);
        // Far enough back for how broad it is: the camera swings wide of the road.
        const which = Math.floor(r() * mesas.length);
        if (!place.clear(o.x, o.z, (wide[which] * 1.2 + 8) * k)) continue;
        const tn = range(r, 0.85, 1.3);
        mesas[which].add(s, o.x, groundAt(o.x, o.z) - 6, o.z, r() * 6.28, [k, k * range(r, 0.6, 1.25), k], dusk ? stone(tn) : [tn * range(r, 0.95, 1.1), tn, tn * range(r, 0.85, 1.05)], r());
      }
  fields.push(...mesas.map((q) => q.done(root)));
  yield 0.55;

  // Gates and wreckage let into the cliffs, turned to face whoever is passing.
  const gates = [ruin(7), ruin(12)].map((g) => new Field(g, rock, { back: 60, front: 1200 }, true));
  const crash = new Field(stuck(), metal, { back: 60, front: 1200 }, true);
  for (let s = 120, i = 0; s < L + 1000; s += range(r, 150, 260) / dense, i++) {
    const side = r() < 0.5 ? -1 : 1;
    const k = range(r, 0.8, 1.35);
    const o = place.at(s, side * (30 + 24 * k));
    const yaw = o.yaw + (side > 0 ? Math.PI : 0) + range(r, -0.2, 0.2);
    if (place.isOpen(s) || !place.clearAlong(o.x, o.z, yaw, 46 * k, 22 * k)) continue;
    const tn = range(r, 0.85, 1.2);
    (i % 5 === 2 || i % 5 === 4 ? crash : gates[i % 2]).add(s, o.x, groundAt(o.x, o.z) + 10 * k, o.z, yaw, k, stone(tn), r());
  }
  fields.push(...gates.map((q) => q.done(root)), crash.done(root));

  yield 0.59;

  // Boulders and shards strewn along the road.
  const bo = new Kit();
  const rb = rndOf(5);
  for (let i = 0; i < 9; i++) bo.box(4 + rb() * 9, 4 + rb() * 11, 4 + rb() * 9, i % 2 ? ROCK : ROCK2, (rb() - 0.5) * 26, rb() * 4, (rb() - 0.5) * 26, { b: 1.6, rx: rb() * 3, ry: rb() * 3, rz: rb() * 3 });
  const bould = new Field(bo.build(), rock, { back: 60, front: 900 }, true);
  const hoo = new Kit();
  for (let i = 0; i < 5; i++) hoo.lathe([[5 - i * 0.5, -14], [4, 6], [2.6, 16], [4.4, 22], [3, 30], [5, 37], [1, 42]].map(([a, b]) => [a * (0.7 + rb() * 0.5), b * (0.7 + rb() * 0.7)] as [number, number]), i % 2 ? ROCK : ROCK2, (i - 2) * 10 + rb() * 5, 0, (rb() - 0.5) * 20, { seg: 9 });
  const hoodoo = new Field(hoo.build(), rock, { back: 60, front: 1100 }, true);
  for (let s = -400; s < L + 1000; s += 22 / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 40, 130));
    const kind = r() < 0.62 ? bould : hoodoo;
    const k = range(r, 0.7, 2.1);
    if (!place.clear(o.x, o.z, 22 * k)) continue;
    kind.add(s, o.x, groundAt(o.x, o.z), o.z, r() * 6.28, k, stone(range(r, 0.8, 1.2)), r());
  }
  fields.push(bould.done(root), hoodoo.done(root));

  yield 0.63;

  const gems = [crystals('#35d8ff', 3), crystals('#9a7bff', 19), crystals('#ffb030', 51)].map((g) => new Field(g, glass, { back: 60, front: view }));
  for (let s = -300; s < L + 1100; s += 44 / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 42, 210));
    const k = range(r, 0.5, 2.2);
    if (!place.clear(o.x, o.z, 24 * k)) continue;
    // Colours come in seams, not confetti.
    gems[Math.floor(s / 900 + 30) % 3].add(s, o.x, groundAt(o.x, o.z) - 2, o.z, r() * 6.28, k, [1, 1, 1], r());
  }
  fields.push(...gems.map((q) => q.done(root)));

  yield 0.67;

  const arches = [arch(4), arch(9)].map((g) => new Field(g, rock, { back: 60, front: view }, true));
  for (let s = 260; s < L + 1000; s += range(r, 330, 560)) {
    if (place.isOpen(s) || showy(s, 130) || track.within(track.tunnels, s, 40)) continue;
    const o = place.at(s, 0, -4);
    pick(r, arches).add(s, o.x, o.y, o.z, o.yaw + range(r, -0.2, 0.2), [track.halfAt(s) > 18 ? 1.35 : range(r, 1, 1.2), range(r, 0.95, 1.4), range(r, 1, 1.5)], stone(range(r, 0.9, 1.15)), r());
  }
  yield 0.71;
  // Slot canyons: rib after rib of rock with daylight between.
  const sl = new Kit();
  sl.both(() => {
    sl.loft([{ z: -11, w: 7, h: 30, x: 26, y: 8, n: 3 }, { z: 0, w: 9, h: 34, x: 25, y: 8, n: 2.6 }, { z: 11, w: 7, h: 30, x: 26.5, y: 8, n: 3 }], ROCK, { seg: 14 });
    sl.loft([{ z: -10, w: 11, h: 5, x: 13, y: 33, n: 2.4 }, { z: 0, w: 13, h: 7, x: 13, y: 33, n: 2.4 }, { z: 9, w: 10, h: 5, x: 14, y: 34, n: 2.4 }], ROCK2, { seg: 12 });
    // Ledges worn into the walls, one of them cut into steps by hand.
    for (let i = 0; i < 6; i++) sl.box(5 + (i % 3) * 1.6, 2.2, 23, i % 2 ? ROCK2 : ROCK, 21 - (i % 3) * 0.7, -8 + i * 7.2, (i % 2) * 2 - 1, { b: 0.6, ry: i % 2 ? 0.12 : -0.1 });
    for (let i = 0; i < 3; i++) sl.at(17.5, 2 + i * 7, -6 + i * 6, () => sl.cyl(0.8, 0.05, 5, GLASS('#ffb030'), 0, 2, 0, { seg: 5 }), 0, 0, 0.9);
  });
  const slot = new Field(sl.build(), rock, { back: 40, front: 900 });
  for (const t of track.tunnels) for (let s = t.s0 + 12; s < t.s1 - 12; s += 21) slot.addMatrix(s, trackMatrix(track, s, 0, 0, mm, f).scale(new THREE.Vector3(1, range(r, 0.8, 1.15), 1)), stone(range(r, 0.85, 1.15)), r());
  fields.push(...arches.map((q) => q.done(root)), slot.done(root));
  yield 0.75;

  // The dead: ships and older things.
  const hulks = new Field(hulk(), metal, { back: 260, front: view + 500 }, true);
  yield 0.8;
  const bones = new Field(titan(), rock, { back: 200, front: view + 200 }, true);
  for (let s = 380, i = 0; s < L + 1200; s += range(r, 300, 460), i++) {
    const side = i % 2 ? 1 : -1;
    const big = i % 3 !== 2;
    const o = place.at(s, side * range(r, big ? 105 : 90, big ? 230 : 170));
    const k = big ? range(r, 0.8, 1.7) : range(r, 0.9, 1.7);
    // They're long: try a few ways round until one clears the road from end to end.
    let yaw = NaN;
    for (let n = 0; n < 7 && Number.isNaN(yaw); n++) {
      const q = o.yaw + range(r, -0.75, 0.75) + (r() < 0.5 ? Math.PI : 0);
      if (place.clearAlong(o.x, o.z, q, (big ? 150 : 135) * k, (big ? 44 : 34) * k)) yaw = q;
    }
    if (Number.isNaN(yaw)) continue;
    const y = groundAt(o.x, o.z);
    if (big) hulks.add(s, o.x, y + 6 * k, o.z, yaw, k, [1, 0.96, 0.9], r(), range(r, -0.24, -0.1), range(r, -0.35, 0.35));
    else bones.add(s, o.x, y - 6, o.z, yaw, k, [1, 1, 1], r());
  }
  fields.push(hulks.done(root), bones.done(root));

  yield 0.86;

  // The road stands on cut stone.
  const pi = new Kit();
  pi.lathe([[9, -110], [6, -60], [4.4, -26], [4.8, -12], [8.5, -4]], ROCK2, 0, 0, 0, { seg: 9 });
  pi.box(16, 2.4, 9, HULL, 0, -5, 0, { b: 0.6 });
  const piers = new Field(pi.build(), rock, { back: 160, front: 900 }, true);
  for (let s = -300; s < L + 900; s += 84) {
    if (showy(s, 24)) continue;
    const o = place.at(s, 0);
    if (place.clear(o.x, o.z, -18, o.y - 110, o.y - 22)) piers.add(s, o.x, o.y, o.z, o.yaw, 1, stone(1), r());
  }
  fields.push(piers.done(root));
  yield 0.9;
  return finish(ctx, 'ember', m, fields, {
    own,
    tick(_s, _time, _dt, eye) {
      for (const [key, q] of tiles) {
        const c = key.indexOf(',');
        const x = (Number(key.slice(0, c)) + 0.5) * size;
        const z = (Number(key.slice(c + 1)) + 0.5) * size;
        q.visible = Math.hypot(x - eye.x, z - eye.z) < reach + size * 0.6;
      }
    },
  });
}
