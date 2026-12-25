// The Viridian Abyss: an ocean moon at night. A living reef-jungle stands out of black water that lights up when
// anything touches it; trees the size of towers, jellyfish the size of airships, and something big underneath.

import * as THREE from 'three';
import { pick, range } from '../../core/math.ts';
import { newFrame } from '../../core/track.ts';
import { Field, trackMatrix } from '../field.ts';
import { skyMaterial } from '../glsl.ts';
import { Kit, type Look } from '../kit.ts';
import { finish, type Ctx, type Mood, type WorldBuilder } from './world.ts';

export const ABYSS_MOODS: [Mood, Mood] = [
  {
    sun: [0.44, 0.44, -0.78], sunCol: '#a8e4ff', sunPower: 2.1,
    zenith: '#07163c', horizon: '#14707e', nadir: '#03141c', glow: '#1a7a80', sky: 0.85,
    fog: { density: 0.0016, fall: 0.006, base: 0, most: 0.97, tint: '#a8e8ea' },
    rim: '#4dffd8', fill: ['#3f86c0', '#2aa896', 1.7], env: 1.5,
    grade: { exposure: 1.3, lift: '#010a12', gain: '#f2fffb', sat: 1.22, contrast: 0.45, bloom: 1.1, rays: 0.45, raysCol: '#7fe8ff' },
    deck: 'coral', strip: ['#35f0c8', '#5fb4ff'],
  },
  {
    sun: [-0.3, 0.6, -0.7], sunCol: '#b0ccff', sunPower: 1.5,
    zenith: '#0a1420', horizon: '#1c3e48', nadir: '#060e14', glow: '#20505a', sky: 0.9,
    fog: { density: 0.0021, fall: 0.0045, base: 0, most: 0.98, tint: '#a8c8d0' },
    rim: '#7fffe0', fill: ['#4a6a8a', '#1a5a58', 1.15], env: 1.6,
    grade: { exposure: 1.35, lift: '#030a10', gain: '#f0faff', sat: 1.12, contrast: 0.5, bloom: 1.1, rays: 0, raysCol: '#9fd8ff' },
    deck: 'coral', strip: ['#4dffe0', '#8f6aff'],
  },
];

const BARK: Look = { c: '#2f6672', rough: 0.55, pat: 'organic' };
const FLESH: Look = { c: '#5a3f94', rough: 0.4, pat: 'organic' };
const LIT = (c: string, g = 3): Look => ({ c, glow: g, rough: 0.4 });

/** A tower-tree: braided trunk, shelves of glowing gills, a canopy like an umbrella. */
function tree(seed: number, tint: string, glow: string): THREE.BufferGeometry {
  const k = new Kit();
  let q = seed;
  const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const H = 150;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const pts: [number, number, number][] = [];
    for (let j = 0; j <= 7; j++) {
      const u = j / 7;
      const w = 15 * Math.pow(1 - u, 1.7) + 4 + Math.sin(u * 9 + i) * 1.6;
      pts.push([Math.cos(a + u * 2.4) * w, u * H - 24, Math.sin(a + u * 2.4) * w]);
    }
    k.tube(pts, (u) => 4.6 * (1 - u * 0.62), BARK, { side: 6, seg: 10 });
    k.tube(pts.map(([x, y, z]) => [x * 1.28, y, z * 1.28] as [number, number, number]), (u) => 0.3 * (1 - u * 0.5), LIT(glow, 1.5), { side: 3, seg: 9 });
  }
  // Shelves.
  for (let i = 0; i < 9; i++) {
    const y = 14 + i * 12 + rnd() * 5;
    const a = i * 2.3;
    const s = 15 - i * 0.8 + rnd() * 5;
    k.at(Math.cos(a) * 8, y, Math.sin(a) * 8, () => {
      k.lathe([[0.4, 2.6], [s * 0.6, 2.2], [s, 0], [s * 0.96, -0.8], [s * 0.5, -0.4], [0.4, -1.8]], { c: tint, rough: 0.45, pat: 'organic' }, 0, 0, 0, { seg: 14 });
      // The underside glows softly, brighter toward the lip.
      k.lathe([[s * 0.96, -0.5], [s * 0.7, -0.75], [s * 0.3, -1.1]], LIT(glow, 0.5), 0, 0, 0, { seg: 14 });
      k.ring(s * 0.98, 0.2, LIT(glow, 3), 0, -0.3, 0, { rx: Math.PI / 2, seg: 16, side: 4 });
    }, 0.16 * Math.sin(a), 0, 0.16 * Math.cos(a));
  }
  // The crown, with lights hanging from it.
  k.lathe([[0.5, 20], [16, 18], [34, 11], [46, 0], [44, -3], [28, 3], [10, 5], [0.5, 2]], { c: tint, rough: 0.4, pat: 'organic' }, 0, H - 26, 0, { seg: 24 });
  k.lathe([[44, H - 28.6], [28, H - 22.4], [12, H - 20.6]], LIT(glow, 0.55), 0, 0, 0, { seg: 24 });
  k.ring(45.4, 0.42, LIT(glow, 3.4), 0, H - 27, 0, { rx: Math.PI / 2, seg: 32, side: 4 });
  for (let i = 0; i < 20; i++) {
    const a = i * 2.4;
    const rr = 16 + (i % 6) * 5;
    const l = 10 + rnd() * 26;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    k.tube([[x, H - 24, z], [x + 1, H - 24 - l * 0.5, z + 1], [x, H - 24 - l, z]], 0.13, LIT(glow, 1.1), { side: 3, seg: 2 });
    k.ball(0.8, LIT(i % 3 ? glow : '#ff6ad8', 5), x, H - 24 - l, z, { seg: 5 });
  }
  return k.build();
}

/** The same tree from a long way off. */
function farTree(tint: string, glow: string): THREE.BufferGeometry {
  const k = new Kit();
  k.lathe([[21, -24], [12, 10], [8, 50], [6, 100], [5, 128]], BARK, 0, 0, 0, { seg: 8 });
  k.lathe([[0.5, 144], [16, 142], [34, 135], [46, 124], [40, 122], [10, 128]], { c: tint, rough: 0.4, pat: 'organic' }, 0, 0, 0, { seg: 14 });
  k.lathe([[44, 121.6], [24, 126]], LIT(glow, 0.7), 0, 0, 0, { seg: 14 });
  k.ring(45.4, 0.6, LIT(glow, 3), 0, 123, 0, { rx: Math.PI / 2, seg: 18, side: 3 });
  for (let i = 0; i < 5; i++) {
    const a = i * 2.3;
    k.at(Math.cos(a) * 8, 20 + i * 21, Math.sin(a) * 8, () => k.lathe([[0.4, 2.4], [15, 0], [14, -0.7], [0.4, -1.6]], { c: tint, rough: 0.45, glow: 0.12 }, 0, 0, 0, { seg: 9 }));
  }
  for (let i = 0; i < 9; i++) { const a = i * 2.4; k.ball(1.1, LIT(i % 3 ? glow : '#ff6ad8', 5), Math.cos(a) * (18 + i * 2.4), 112 - (i % 4) * 7, Math.sin(a) * (18 + i * 2.4), { seg: 4 }); }
  return k.build();
}

/** Fans, brains and pipes of coral, for the shallows by the road. */
function coral(kind: number): THREE.BufferGeometry {
  const k = new Kit();
  if (kind === 0) {
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4;
      const rr = 1 + (i % 5) * 1.8;
      const h = 10 + ((i * 7) % 11) * 1.5;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      k.lathe([[0.9, 0], [1.1, h * 0.5], [1.7, h * 0.92], [1.5, h], [1.0, h * 0.94], [0.5, h * 0.7]], i % 4 ? FLESH : { c: '#7a2f66', rough: 0.4, pat: 'organic' }, x, -4, z, { seg: 10 });
      k.ring(1.6, 0.16, LIT(i % 2 ? '#ff5ad0' : '#8f7aff', 4), x, h - 4.2, z, { rx: Math.PI / 2, seg: 14, side: 4 });
      k.ball(0.75, LIT('#ffb0f0', 2), x, h - 5.2, z, { seg: 7 });
    }
  } else if (kind === 1) {
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.42;
      const pts: [number, number][] = [];
      const R = 13 + (i % 2) * 5;
      for (let j = 0; j <= 16; j++) { const t = (j / 16) * Math.PI; const w = R * (0.85 + 0.15 * Math.sin(j * 2.6)); pts.push([Math.cos(t) * w * 0.8, Math.sin(t) * w * 1.25]); }
      k.at((i - 2) * 4, -3, (i % 2) * 4, () => { k.plate(pts, 0.6, { c: '#0f6a6a', rough: 0.4, pat: 'organic' }); for (let j = 1; j < 8; j++) { const t = (j / 8) * Math.PI; k.tube([[0, 0, 0.5], [Math.cos(t) * R * 0.4, Math.sin(t) * R * 0.62, 0.6], [Math.cos(t) * R * 0.76, Math.sin(t) * R * 1.18, 0.5]], (u) => 0.32 * (1 - u * 0.6), LIT('#35ffd0', 2.8), { side: 4, seg: 6 }); } }, 0, a, a * 0.4);
    }
  } else {
    k.ball(9, { c: '#25506a', rough: 0.5, pat: 'organic' }, 0, 0, 0, { sy: 0.8, seg: 20 });
    k.ball(6, { c: '#25506a', rough: 0.5, pat: 'organic' }, 9, -1, 4, { sy: 0.8, seg: 16 });
    for (let i = 0; i < 24; i++) { const a = i * 2.4; const y = 1 - (i / 24) * 1.1; const w = Math.sqrt(1 - Math.min(1, y * y)); k.ball(0.75, LIT(i % 5 ? '#9fff6a' : '#ffe06a', 3.4), Math.cos(a) * w * 9, y * 7.2, Math.sin(a) * w * 9, { seg: 6 }); }
    for (let i = 0; i < 7; i++) k.tube([[i - 3, 5, 0], [(i - 3) * 1.6, 13 + (i % 3) * 4, Math.sin(i) * 3], [(i - 3) * 2.6, 17 + (i % 3) * 6, Math.sin(i) * 7]], (u) => 0.55 * (1 - u * 0.7), LIT('#35ffd0', 0.6), { side: 5, seg: 8 });
  }
  return k.build();
}

function stack(): THREE.BufferGeometry {
  // Sea stacks: rock with a waterline of light and a mop of growth on top.
  const k = new Kit();
  k.lathe([[17, -30], [15, 0], [11, 18], [13, 34], [9, 52], [11, 66], [7, 78], [0.2, 82]], { c: '#2c4048', rough: 0.9, pat: 'rock' }, 0, 0, 0, { seg: 13 });
  k.lathe([[10, -30], [9, 10], [6, 26], [7, 38], [0.2, 46]], { c: '#2c4048', rough: 0.9, pat: 'rock' }, 15, 0, 8, { seg: 11 });
  for (let i = 0; i < 9; i++) { const a = i * 2.4; k.ball(4 + (i % 3) * 1.6, { c: '#145048', rough: 0.7, pat: 'organic' }, Math.cos(a) * 7, 74 - (i % 4) * 8, Math.sin(a) * 7, { seg: 9, sy: 0.7 }); }
  for (let i = 0; i < 14; i++) { const a = i * 2.4; k.ball(0.8, LIT(i % 3 ? '#35ffd0' : '#ff6ad8', 4), Math.cos(a) * (12.4 - i * 0.2), 8 + i * 5, Math.sin(a) * (12.4 - i * 0.2), { seg: 6 }); }
  return k.build();
}

function jelly(): THREE.BufferGeometry {
  const k = new Kit();
  const bell: Look = { c: '#3a7fae', rough: 0.15, metal: 0.1, glow: 0.35 };
  k.lathe([[0.2, 12], [7, 10.6], [12, 6], [14, 0], [13, -2.4], [11.4, 0], [9, 3], [0.2, 5]], bell, 0, 0, 0, { seg: 18 });
  k.ring(13.6, 0.3, LIT('#5fe0ff', 5), 0, -1.6, 0, { rx: Math.PI / 2, seg: 18, side: 4 });
  k.ball(3.6, LIT('#ff8ae0', 3), 0, 4.4, 0, { seg: 12, sy: 0.7 });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.tube([[Math.cos(a) * 3, 9.8, Math.sin(a) * 3], [Math.cos(a) * 8, 8, Math.sin(a) * 8], [Math.cos(a) * 13.4, 0, Math.sin(a) * 13.4]], 0.18, LIT('#8ff0ff', 3), { side: 3, seg: 5 }); }
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; const rr = i % 2 ? 12.6 : 5; const l = i % 2 ? 34 : 52; k.tube([[Math.cos(a) * rr, 0, Math.sin(a) * rr], [Math.cos(a + 0.3) * rr * 0.8, -l * 0.33, Math.sin(a + 0.3) * rr * 0.8], [Math.cos(a - 0.2) * rr * 1.1, -l * 0.66, Math.sin(a - 0.2) * rr * 1.1], [Math.cos(a) * rr * 0.6, -l, Math.sin(a) * rr * 0.6]], (u) => (i % 2 ? 0.2 : 0.7) * (1 - u * 0.8), i % 2 ? LIT('#5fe0ff', 1.4) : { c: '#c06ac0', rough: 0.3, glow: 0.8 }, { side: 3, seg: 6 }); }
  return k.build();
}

export function* buildAbyss(ctx: Ctx): WorldBuilder {
  const { track, place, rand: r, mats, root, shared, dense, view } = ctx;
  const m = ABYSS_MOODS[ctx.def.mood];
  const storm = ctx.def.mood === 1;
  const L = track.length;
  const fields: Field[] = [];
  const own: { dispose(): void }[] = [];
  // Everything here is a little bit lit from inside.
  const live = mats.uber({ field: true, rock: 15, rim: 0.55, env: 1, key2: 0.5, key: 'live', frag: 'if (vMat.z < .01) totalEmissiveRadiance += diffuseColor.rgb * (.28 + .5 * pow(vn3(vWP * .035 + uTime * .05), 2.));' });
  const sway = mats.uber({ field: true, rock: 15, rim: 1, env: 1.2, key: 'jelly', vert: 'float jt = uTime * 1.6 + aInst.a * 40.; float jy = clamp(-position.y * .03, 0., 1.6); transformed.xz *= 1. + .12 * sin(jt) * step(-3., position.y); transformed.x += sin(jt * .8 + position.y * .12) * jy * 4.; transformed.z += cos(jt * .7 + position.y * .1) * jy * 4.; transformed.y += sin(jt) * 1.6;' });
  // The sea sits under the lowest stretch of road.
  let low = Infinity;
  for (let i = 0; i < track.n; i++) low = Math.min(low, track.pos[i * 3 + 1]);
  const sea = low - 15;
  const f = newFrame();
  const mm = new THREE.Matrix4();
  const showy = (s: number, pad: number) => track.within(track.loops, s, pad) || track.within(track.corks, s, pad);

  const inks = [['#2f9c94', '#35ffd0'], ['#7450b8', '#b06aff'], ['#a84c82', '#ff5ac0']] as const;
  const near = 240;
  const trees: Field[] = [];
  for (const [i, [a, b]] of inks.entries()) {
    trees.push(new Field(tree([7, 41, 133][i], a, b), live, { back: 120, front: near }, true));
    yield 0.05 + i * 0.05;
  }
  const farT = inks.map(([a, b]) => new Field(farTree(a, b), live, { back: 0, near, front: Math.min(view, 1500) }));
  yield 0.2;
  for (const [x0, x1, gap] of [[74, 120, 105], [150, 260, 95], [290, 560, 90]] as const)
    for (const side of [-1, 1])
      for (let s = -560 + (side > 0 ? 50 : 0); s < L + 1400; s += (gap * range(r, 0.75, 1.3)) / dense) {
        const o = place.at(s, side * range(r, x0, x1));
        const k = range(r, 0.75, 1.55);
        if (!place.clear(o.x, o.z, 22 * k) || (x0 < 100 && !place.clear(o.x, o.z, 52 * k, sea + 70 * k, sea + 150 * k))) continue;
        const h = Math.max(k, (o.roadY - sea + range(r, 30, 90)) / 150);
        const i = Math.floor(r() * 3);
        const yaw = r() * 6.28;
        const tn: [number, number, number] = [range(r, 0.8, 1.25), range(r, 0.8, 1.25), range(r, 0.8, 1.25)];
        const seed = r();
        for (const set of [trees, farT]) set[i].add(s, o.x, sea, o.z, yaw, [k, h, k], tn, seed);
      }
  fields.push(...trees.map((t) => t.done(root)), ...farT.map((t) => t.done(root)));
  yield 0.4;

  const stacks = new Field(stack(), live, { back: 80, front: view }, true);
  for (let s = -400; s < L + 1200; s += 85 / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 46, 330));
    const k = range(r, 0.5, 1.7);
    if (place.clear(o.x, o.z, 27 * k)) stacks.add(s, o.x, sea, o.z, r() * 6.28, [k, k * range(r, 0.7, 1.7), k], [1, 1, 1], r());
  }
  // Coral crowding the road's edge, close enough to blur.
  const corals = [0, 1, 2].map((i) => new Field(coral(i), live, { back: 50, front: 390 }));
  for (let s = -400; s < L + 900; s += 24 / dense)
    for (const side of [-1, 1]) {
      const o = place.at(s + range(r, -6, 6), side * range(r, 32, 66));
      const lift = o.roadY - sea;
      if (lift < 46) {
        if (place.clear(o.x, o.z, 9 + lift * 0.3)) pick(r, corals).add(s, o.x, sea - 1, o.z, r() * 6.28, range(r, 0.8, 1.5) * (1 + lift * 0.018), [range(r, 0.8, 1.3), range(r, 0.8, 1.2), range(r, 0.8, 1.3)], r());
      } else if (r() < 0.5 && !showy(s, 40)) {
        // High road: it grows on the road itself.
        track.frame(s, f);
        trackMatrix(track, s, side * (f.half + 3.5), -1.6, mm, f).scale(new THREE.Vector3(0.34, 0.42, 0.34));
        pick(r, corals).addMatrix(s, mm, [range(r, 0.8, 1.3), range(r, 0.8, 1.2), range(r, 0.8, 1.3)], r());
      }
    }
  fields.push(stacks.done(root), ...corals.map((c) => c.done(root)));
  yield 0.6;

  const jellies = new Field(jelly(), sway, { back: 100, front: Math.min(view, 1050) });
  for (let s = 100; s < L + 900; s += 80 / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const k = range(r, 0.5, 2.6);
    const o = place.at(s, side * range(r, 40, 240), range(r, 12, 120));
    if (place.clear(o.x, o.z, 14 * k, o.y - 52 * k, o.y + 14 * k)) jellies.add(s, o.x, o.y, o.z, r() * 6, k, [range(r, 0.7, 1.4), range(r, 0.8, 1.2), range(r, 0.8, 1.4)], r());
  }
  fields.push(jellies.done(root));

  // Living arches over the road, and roots under it holding it up.
  const ar = new Kit();
  for (const [z, w] of [[0, 1], [5, 0.7], [-4, 0.6]] as const) {
    ar.tube([[-27, -22, z * 1.6], [-26, 6, z], [-15, 25, z * 0.6], [2, 30, 0], [17, 24, -z * 0.5], [26, 5, -z], [28, -22, -z * 1.4]], (u) => 2.6 * w * (0.7 + 0.5 * Math.abs(u - 0.5)), BARK, { side: 7, seg: 18 });
    ar.tube([[-24.6, 6, z], [-14, 23.2, z * 0.6], [2, 27.6, 0], [16, 22.4, -z * 0.5], [24.4, 5, -z]], 0.2, LIT(z ? '#ff5ad0' : '#35ffd0', 2.4), { side: 4, seg: 24 });
  }
  for (let i = 0; i < 18; i++) { const u = i / 17; const x = -20 + u * 40; const y = 27 - Math.pow(Math.abs(u - 0.5) * 2, 2.4) * 13; const l = 3 + ((i * 7) % 6); ar.tube([[x, y, 0], [x + 0.4, y - l * 0.6, 0.5], [x, y - l, 0]], 0.07, LIT('#35ffd0', 1.2), { side: 3, seg: 2 }); ar.ball(0.32, LIT(i % 3 ? '#9fffe8' : '#ffb0f0', 4), x, y - l, 0, { seg: 5 }); }
  const arches = new Field(ar.build(), live, { back: 40, front: 1000 }, true);
  for (let s = 170; s < L + 900; s += range(r, 190, 330)) {
    if (place.isOpen(s) || showy(s, 70) || track.within(track.tunnels, s, 10)) continue;
    track.frame(s, f);
    trackMatrix(track, s, 0, 0, mm, f).scale(new THREE.Vector3(f.half / 16, range(r, 0.9, 1.25), 1));
    arches.addMatrix(s, mm, [1, 1, 1], r());
  }
  for (const t of track.tunnels) for (let s = t.s0 + 12; s < t.s1 - 12; s += 17) arches.addMatrix(s, trackMatrix(track, s, 0, 0, mm, f).scale(new THREE.Vector3(r() < 0.5 ? 0.86 : -0.86, range(r, 0.72, 0.86), 2.2)), [range(r, 0.8, 1.2), 1, range(r, 0.8, 1.3)], r());
  fields.push(arches.done(root));
  const ro = new Kit();
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ro.tube([[Math.cos(a) * 3, -2, Math.sin(a) * 3], [Math.cos(a + 0.6) * 4.4, -30, Math.sin(a + 0.6) * 4.4], [Math.cos(a + 1.1) * 7, -62, Math.sin(a + 1.1) * 7], [Math.cos(a + 1.4) * 16, -100, Math.sin(a + 1.4) * 16]], (u) => 1.8 + u * 1.2, BARK, { side: 6, seg: 10 }); }
  ro.tube([[4, -2, 2], [5.4, -30, -1], [3, -62, -6], [10, -100, -14]], 0.5, LIT('#35ffd0', 3), { side: 5, seg: 14 });
  const roots = new Field(ro.build(), live, { back: 120, front: 900 });
  for (let s = -300; s < L + 900; s += 78) {
    if (showy(s, 20)) continue;
    const o = place.at(s, 0);
    if (place.clear(o.x, o.z, -18, sea, o.y - 22)) roots.add(s, o.x, o.y, o.z, r() * 6.28, [1, Math.max(0.3, (o.y - sea + 14) / 100), 1], [1, 1, 1], r());
  }
  fields.push(roots.done(root));
  yield 0.8;

  // Shoals wheeling over the water, and great soft rays keeping pace with the road. They swim in the shader: a whole
  // shoal costs less than one tree.
  const fk = new Kit();
  fk.loft([{ z: -1.5, w: 0.05, h: 0.08 }, { z: -0.6, w: 0.3, h: 0.52 }, { z: 0.6, w: 0.2, h: 0.36 }, { z: 1.4, w: 0.04, h: 0.1 }], { c: '#d8fff4', glow: 0.9, rough: 0.3 }, { seg: 5, caps: false });
  fk.box(0.05, 1.1, 0.7, LIT('#5fffd8', 2.4), 0, 0, 1.75, { b: 0.01 });
  const swim = mats.uber({ field: true, rim: 1, env: 1, key: 'fish', vert: `{
    float a0 = aInst.a, a = uTime * (.55 + .2 * fract(aInst.a * 7.3)) + a0 * 6.283, rr = 24. + 11. * sin(a0 * 191.);
    vec3 q = position * 1.25; q.x += sin(uTime * 15. + position.z * 1.6 + a0 * 260.) * .28 * smoothstep(-.8, 1.8, position.z);
    float ca = cos(a), sa = sin(a);
    transformed = vec3(ca * rr, 7. * sin(a0 * 157. + uTime * .8) + 5. * sin(a * 2.), sa * rr) + vec3(ca * q.x + sa * q.z, q.y, sa * q.x - ca * q.z); }` });
  const fish = new Field(fk.build(), swim, { back: 40, front: 620 });
  for (let s = 60; s < L + 700; s += range(r, 90, 190) / dense) {
    const o = place.at(s, (r() < 0.5 ? -1 : 1) * range(r, 58, 130), range(r, 4, 40));
    if (!place.clear(o.x, o.z, 38, o.y - 16, o.y + 16)) continue;
    const at0 = r();
    const n = Math.round(range(r, 20, 34) * dense);
    const ink: [number, number, number] = r() < 0.5 ? [0.4, 1.2, 1] : r() < 0.5 ? [1.3, 0.6, 1.1] : [1.2, 1, 0.5];
    for (let i = 0; i < n; i++) fish.add(s, o.x, o.y, o.z, 0, 1, ink, (at0 + (i / n) * 0.34) % 1);
  }
  const rk = new Kit();
  const hide: Look = { c: '#2a6f86', rough: 0.25, pat: 'organic' };
  rk.loft([{ z: -9, w: 0.6, h: 0.3 }, { z: -6, w: 3, h: 1.1 }, { z: 0, w: 3.6, h: 1.4 }, { z: 6, w: 1.6, h: 0.8 }, { z: 13, w: 0.3, h: 0.3 }, { z: 26, w: 0.1, h: 0.1 }], hide, { seg: 9 });
  rk.both(() => {
    rk.loft([{ z: 2, w: 6.4, h: 0.5 }, { z: 8, w: 4.6, h: 0.34, x: -0.6 }, { z: 14, w: 2.2, h: 0.2, x: -2.6 }, { z: 18, w: 0.3, h: 0.1, x: -5 }], hide, { seg: 8, ry: Math.PI / 2 });
    rk.tube([[2, 0.6, -6], [8, 0.45, -4], [14, 0.25, 0.4], [18, 0.1, 4.6]], 0.16, LIT('#45ffd0', 3.4), { side: 3, seg: 8 });
    for (let i = 0; i < 4; i++) rk.ball(0.42 - i * 0.05, LIT(i % 2 ? '#ff7ad8' : '#7affe0', 4), 3.6 + i * 3, 0.55, -1 + i, { seg: 4 });
  });
  const glide = mats.uber({ field: true, rock: 15, rim: 1.3, env: 1.2, key2: 0.3, key: 'ray', vert: `{
    float beat = uTime * 1.9 + aInst.a * 40., ax = abs(position.x); transformed.y += sin(beat - ax * .16) * ax * ax * .022; transformed.x *= 1. - .06 * sin(beat);
    float go = fract(uTime * .045 + aInst.a * 7.); transformed *= smoothstep(0., .08, go) * smoothstep(1., .92, go);
    transformed.y += sin(beat * .5) * 3.; transformed.x += sin(go * 12.) * 5.; transformed.z += 260. - go * 520.; }` });
  const rays = new Field(rk.build(), glide, { back: 260, front: 760 });
  for (let s = 120; s < L + 700; s += range(r, 90, 150) / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 40, 72), range(r, 2, 34));
    const k = range(r, 0.8, 1.7);
    if (place.clearAlong(o.x, o.z, o.yaw, 270, 22 * k, o.y - 10, o.y + 10)) rays.add(s, o.x, o.y, o.z, o.yaw, k, [range(r, 0.8, 1.4), 1, range(r, 0.9, 1.4)], r());
  }
  fields.push(fish.done(root), rays.done(root));
  yield 0.88;

  // The water: dark glass, slow swell, and light that wakes in rings and streaks.
  const water = skyMaterial(shared, {
    uniforms: { uYou: { value: new THREE.Vector3() }, uRough: { value: storm ? 1 : 0.35 } },
    vertexShader: `varying vec3 vP; uniform float uTime2, uRough;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.); float d = distance(w.xz, cameraPosition.xz); float k = uRough * smoothstep(900., 100., d);
        w.y += (sin(w.x * .03 + uTime2 * 1.1) + sin(w.z * .041 - uTime2 * 1.4) + sin((w.x + w.z) * .017 + uTime2 * .8)) * 2.6 * k; vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vP; uniform vec3 uYou; uniform float uRough;
      float wv(vec2 p){ return fbm2(p * .055 + uTime * vec2(.10, .16)) + .6 * fbm2(p * .13 - uTime * vec2(.21, .05)); }
      void main(){
        vec2 p = vP.xz; float dist = length(vP - cameraPosition); float e = .6 + dist * .012;
        float h = wv(p), hx = wv(p + vec2(e, 0.)), hz = wv(p + vec2(0., e));
        vec3 n = normalize(vec3((h - hx) * (3.4 + 3. * uRough) / e, 1., (h - hz) * (3.4 + 3. * uRough) / e));
        vec3 v = normalize(vP - cameraPosition); vec3 r = reflect(v, n); r.y = abs(r.y);
        float fr = .03 + .97 * pow(1. - max(dot(-v, n), 0.), 5.);
        vec3 c = mix(vec3(.004, .03, .045), skyBase(r) * 1.1, fr);
        c += uSunCol * pow(max(dot(r, uSunDir), 0.), 160.) * .8;
        // Plankton: it glows where the water folds, in drifting shoals, and all along your wake.
        float sh = smoothstep(.5, .85, fbm2(p * .006 + 4.)); float fold = smoothstep(.92, 1.22, h) ;
        float cell = smoothstep(.72, .95, vn2(p * .35 + uTime * .3)) * fold;
        vec3 gl = mix(vec3(.05, 1., .75), vec3(.35, .35, 1.), vn2(p * .004 + 9.));
        c += gl * (cell * 1.7 + fold * .14) * (.25 + sh);
        float w = distance(p, uYou.xz); c += gl * exp(-w * .022) * (.10 + 1.0 * smoothstep(.55, .9, vn2(p * .22 + h * 3.)));
        float foam = smoothstep(1.18, 1.36, h) * uRough; c += foam * vec3(.35, .5, .52);
        gl_FragColor = vec4(haze(c, vP), 1.);
      }`,
  });
  water.uniforms.uTime2 = shared.uTime;
  const wg = new THREE.PlaneGeometry(7000, 7000, 90, 90);
  wg.rotateX(-Math.PI / 2);
  // Finer near the middle, where the swell shows.
  const wp = wg.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < wp.count; i++) { const x = wp.getX(i) / 3500; const z = wp.getZ(i) / 3500; wp.setXYZ(i, Math.sign(x) * Math.pow(Math.abs(x), 2.2) * 3500, 0, Math.sign(z) * Math.pow(Math.abs(z), 2.2) * 3500); }
  const wm = new THREE.Mesh(wg, water);
  wm.frustumCulled = false;
  wm.position.y = sea;
  root.add(wm);
  own.push(water, wg);

  // And under it, sometimes over it, the big ones.
  const lev = new Kit();
  const skin: Look = { c: '#1f4a58', rough: 0.25, pat: 'organic' };
  lev.loft([{ z: -60, w: 1, h: 1 }, { z: -46, w: 9, h: 6 }, { z: -20, w: 15, h: 11 }, { z: 10, w: 13, h: 10 }, { z: 44, w: 6, h: 6 }, { z: 70, w: 1.2, h: 2 }], skin, { seg: 18 });
  lev.both(() => {
    lev.loft([{ z: 9, w: 9, h: 1.4 }, { z: 34, w: 6, h: 0.9, x: 6 }, { z: 58, w: 0.8, h: 0.3, x: 18 }], skin, { seg: 10, ry: Math.PI / 2, z: -10 });
    lev.loft([{ z: 0, w: 4, h: 1 }, { z: 22, w: 1, h: 0.3, x: 9 }], skin, { seg: 8, ry: Math.PI / 2, z: 66 });
    for (let i = 0; i < 12; i++) lev.ball(1.3, LIT(i % 3 ? '#45ffc8' : '#ff6ad0', 4.5), 14.6 - Math.abs(i - 4) * 1.1, 1.4, -36 + i * 7, { seg: 7, sx: 0.5 });
    lev.ball(1.6, LIT('#d0fff0', 7), 10, 2, -44, { seg: 8, sx: 0.5 });
  });
  const levMat = mats.uber({ rock: 15, rim: 1.2, key: 'lev', vert: 'transformed.x += sin(position.z * .035 - uTime * 1.4) * 5. * smoothstep(-30., 60., position.z);' });
  const levGeo = lev.build();
  own.push(levGeo);
  const levs = [0, 1].map(() => {
    const q = new THREE.Mesh(levGeo, levMat);
    q.frustumCulled = false;
    root.add(q);
    return q;
  });
  const fr = newFrame();
  yield 0.95;
  return finish(ctx, 'abyss', m, fields, {
    own,
    tick(s, time, _dt, eye) {
      wm.position.x = eye.x;
      wm.position.z = eye.z;
      track.frame(s, fr);
      (water.uniforms.uYou.value as THREE.Vector3).set(fr.px, fr.py, fr.pz);
      levs.forEach((q, i) => {
        // Each one breaches on its own long clock, off to a side, arcing over and back under.
        const T = 11 + i * 4;
        const u = ((time + i * 6.3) % T) / T;
        const n = Math.floor((time + i * 6.3) / T);
        const side = (n + i) % 2 ? 1 : -1;
        if (u < 0.02) q.userData.s = s + 520 + i * 160;
        const ss = (q.userData.s as number | undefined) ?? s + 520;
        track.frame(ss, fr);
        const a = Math.min(1, u / 0.62) * Math.PI;
        const h = Math.atan2(fr.tx, -fr.tz) + side * 0.5;
        const go = (u / 0.62 - 0.5) * 240;
        const dx = Math.sin(h);
        const dz = -Math.cos(h);
        q.position.set(fr.px + fr.rx * side * 130 + dx * go, sea - 30 + Math.sin(a) * 105, fr.pz + fr.rz * side * 130 + dz * go);
        q.rotation.set(Math.cos(a) * 0.95, -h, side * 0.5, 'YXZ');
        q.visible = u < 0.62;
      });
    },
  });
}
