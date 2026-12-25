// The Broken Halo: a ringworld that came apart, seen from the road that used to run round it. Hull ribs the size of
// cathedrals, drifting wreckage, a dead shipyard, and a planet filling half the sky.

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, range } from '../../core/math.ts';
import { newFrame } from '../../core/track.ts';
import { Field, trackMatrix } from '../field.ts';
import { skyMaterial } from '../glsl.ts';
import { Kit, type Look } from '../kit.ts';
import { finish, type Ctx, type Mood, type WorldBuilder } from './world.ts';

export const HALO_MOODS: [Mood, Mood] = [
  {
    sun: [-0.62, 0.34, -0.7], sunCol: '#ffe9cf', sunPower: 3.6,
    zenith: '#060a18', horizon: '#142a52', nadir: '#0a1630', glow: '#5a4a48', sky: 0.9,
    fog: { density: 0.00034, fall: 0.0, base: 0, most: 0.8, tint: '#8fb4ff' },
    rim: '#5aa0ff', fill: ['#4a6aa8', '#7fa0dc', 1.25], env: 1.5,
    grade: { exposure: 1.02, lift: '#02050c', gain: '#fbfcff', sat: 1.14, contrast: 0.5, bloom: 0.8, rays: 0.75, raysCol: '#ffd9a8' },
    deck: 'halo', strip: ['#ff7a24', '#4fc4ff'],
  },
  {
    sun: [0.5, 0.06, -0.86], sunCol: '#ff9a5c', sunPower: 4.2,
    zenith: '#04030c', horizon: '#1a0c26', nadir: '#08040f', glow: '#8a3018', sky: 0.8,
    fog: { density: 0.0005, fall: 0.0, base: 0, most: 0.85, tint: '#c08fff' },
    rim: '#ff7a5a', fill: ['#3a2c6a', '#2a4a78', 0.8], env: 1.35,
    grade: { exposure: 1.12, lift: '#06020e', gain: '#fff8f2', sat: 1.18, contrast: 0.52, bloom: 0.95, rays: 0.95, raysCol: '#ff8a4a' },
    deck: 'halo', strip: ['#b06aff', '#ff6a2a'],
  },
];

const HULL: Look = { c: '#8b8f98', rough: 0.45, metal: 0.65, pat: 'panel' };
const DARK: Look = { c: '#34373f', rough: 0.5, metal: 0.7, pat: 'panel' };
const RUST: Look = { c: '#a25a30', rough: 0.7, metal: 0.4, pat: 'panel' };
const HOT = (c: string, g = 4): Look => ({ c, glow: g, rough: 0.4 });

/** One rib of the ring: a hooped arch a hundred metres across, plated, piped and broken. */
function rib(broken: boolean, seed: number): THREE.BufferGeometry {
  const k = new Kit();
  const R = 74;
  const n = 26;
  let q = seed;
  const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (broken && u > 0.44 && u < 0.62) continue;
    const a = u * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * R;
    const y = Math.sin(a) * R + 26;
    const L = (Math.PI * 2 * R) / n + 1;
    const near = broken && (Math.abs(u - 0.44) < 0.05 || Math.abs(u - 0.62) < 0.05);
    k.at(x, y, 0, () => {
      k.box(9, L * (near ? 0.8 : 1), 14, i % 5 === 2 ? RUST : HULL, 0, 0, 0, { b: 1.2 });
      k.box(4, L * 0.98, 20, DARK, 4, 0, 0, { b: 0.8 });
      k.box(1.2, L * 0.7, 2, HOT(i % 2 ? '#ff8a3a' : '#5fc4ff', i % 3 ? 0.6 : 5), -4.9, 0, 0, { b: 0.2 });
      for (const z of [-7.4, 7.4]) k.cyl(0.7, 0.7, L, DARK, -3.4, 0, z, { seg: 7 });
      if (rnd() < 0.5) k.box(3 + rnd() * 4, 5 + rnd() * 5, 6 + rnd() * 6, DARK, 7, (rnd() - 0.5) * 6, (rnd() - 0.5) * 8, { b: 0.6 });
      if (near) for (let j = 0; j < 7; j++) k.box(0.7, 7 + rnd() * 11, 0.7, RUST, (rnd() - 0.5) * 8, (u < 0.5 ? 1 : -1) * 9, (rnd() - 0.5) * 12, { rz: (rnd() - 0.5) * 0.7, rx: (rnd() - 0.5) * 0.7, b: 0.1 });
    }, 0, 0, a);
  }
  return k.build();
}

/** A piece of shipyard: girders, tanks, a crane arm, half a hull. */
function wreck(seed: number): THREE.BufferGeometry {
  const k = new Kit();
  let q = seed;
  const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  k.loft([{ z: -46, w: 5, h: 4, n: 3 }, { z: -30, w: 13, h: 9, n: 3.4 }, { z: 6, w: 17, h: 12, n: 4 }, { z: 26, w: 15, h: 10, n: 4 }], HULL, { seg: 18, caps: false });
  k.loft([{ z: -30, w: 11, h: 7.6, n: 3.4 }, { z: 6, w: 15, h: 10.4, n: 4 }, { z: 25, w: 13, h: 8.6, n: 4 }], DARK, { seg: 18, caps: true });
  for (let i = 0; i < 7; i++) k.ring(15 - Math.abs(i - 3) * 0.7, 0.8, RUST, 0, 0, -20 + i * 8, { seg: 18, side: 6 });
  for (let i = 0; i < 12; i++) k.box(1, 1, 16 + rnd() * 26, i % 3 ? DARK : RUST, (rnd() - 0.5) * 26, (rnd() - 0.5) * 18, 30 + rnd() * 10, { rx: (rnd() - 0.5) * 0.5, ry: (rnd() - 0.5) * 0.6, b: 0.15 });
  for (let i = 0; i < 9; i++) k.box(4 + rnd() * 9, 2 + rnd() * 5, 5 + rnd() * 10, i % 2 ? HULL : DARK, (rnd() - 0.5) * 24, 8 + rnd() * 7, -24 + i * 6, { b: 0.7 });
  for (let i = 0; i < 16; i++) k.box(1.4, 0.7, 0.3, HOT('#ffc890', 4), (i % 2 ? 1 : -1) * (15.4 + rnd() * 0.6), -4 + (i % 4) * 2.4, -16 + i * 2.2, { ry: Math.PI / 2, b: 0.05 });
  k.cyl(3, 3, 24, RUST, 18, 6, 0, { rx: Math.PI / 2, seg: 12 });
  k.ball(3, RUST, 18, 6, 12, { seg: 12 });
  k.tube([[0, 12, 0], [6, 30, -8], [22, 42, -20], [44, 44, -26]], 1.1, DARK, { side: 6 });
  return k.build();
}

function rockGeo(seed: number, rough = 0.42): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  const s = seed * 3.7;
  const h = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let d = h.get(key);
    if (d === undefined) {
      d = 1 + rough * (Math.sin(v.x * 2.3 + s) * Math.sin(v.y * 2.7 + s * 1.3) + 0.55 * Math.sin(v.z * 5.1 + s) * Math.sin(v.x * 4.7 + s) + 0.3 * Math.sin(v.y * 9.7 + s) * Math.sin(v.z * 8.9));
      h.set(key, d);
    }
    v.multiplyScalar(d);
    p.setXYZ(i, v.x * 1.25, v.y * 0.85, v.z);
  }
  // Weld it first, or every face shades flat and it looks like cut glass.
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const w = mergeVertices(g, 1e-4);
  w.computeVertexNormals();
  const k = new Kit();
  k.add(w, { c: '#8a8288', rough: 0.95, pat: 'rock' });
  g.dispose();
  w.dispose();
  return k.build();
}

/** A warship big enough to have weather. */
function capital(): THREE.BufferGeometry {
  const k = new Kit();
  k.loft([{ z: -190, w: 4, h: 3, n: 1.6 }, { z: -120, w: 26, h: 12, n: 1.8 }, { z: 0, w: 48, h: 22, n: 2.4 }, { z: 120, w: 58, h: 28, n: 3 }, { z: 170, w: 50, h: 24, n: 3 }], HULL, { seg: 22 });
  k.box(40, 16, 200, DARK, 0, 24, 40, { b: 3, tx: 0.6, tz: 0.8, sz: 14 });
  k.box(24, 30, 46, HULL, 0, 46, 110, { b: 4, tx: 0.6, tz: 0.55 });
  k.box(44, 6, 20, DARK, 0, 62, 116, { b: 2 });
  for (let i = 0; i < 9; i++) {
    k.both(() => {
      k.box(10, 5, 10, DARK, 26 - i * 0.6, 17 - i * 0.2, -90 + i * 24, { b: 1.4, tx: 0.7, tz: 0.7 });
      k.cyl(0.9, 0.6, 22, RUST, 28 - i * 0.6, 20 - i * 0.2, -100 + i * 24, { rx: -Math.PI / 2 + 0.12, seg: 8 });
      k.box(0.5, 1, 18, HOT('#ffd9a8', 3), 50 - Math.abs(i - 5) * 5, 2 + (i % 3) * 3, -90 + i * 24, { b: 0.1 });
    });
  }
  for (const [x, y, r] of [[-28, 0, 15], [28, 0, 15], [0, 10, 10], [0, -12, 10]] as const) {
    k.cyl(r, r * 1.15, 22, DARK, x, y, 176, { rx: Math.PI / 2, seg: 18 });
    k.cyl(r * 0.92, r * 0.92, 2, HOT('#ff9a5a', 9), x, y, 187, { rx: Math.PI / 2, seg: 18 });
  }
  return k.build();
}

export function* buildHalo(ctx: Ctx): WorldBuilder {
  const { track, place, rand: r, mats, root, shared, dense, view } = ctx;
  const m = HALO_MOODS[ctx.def.mood];
  const L = track.length;
  const fields: Field[] = [];
  const own: { dispose(): void }[] = [];
  const hull = mats.uber({ field: true, panel: 16, rim: 0.4, rock: 9, env: 1.2 });
  const f = newFrame();
  const mm = new THREE.Matrix4();
  const showy = (s: number, pad: number) => track.within(track.loops, s, pad) || track.within(track.corks, s, pad);

  // The ring's own ribs, whole and broken, striding away ahead of you.
  const whole = new Field(rib(false, 11), hull, { back: 120, front: view }, true);
  const broke = new Field(rib(true, 23), hull, { back: 120, front: view }, true);
  for (let s = -520; s < L + 1500; s += range(r, 120, 190)) {
    if (place.isOpen(s) || showy(s, 110) || track.within(track.tunnels, s, 20)) continue;
    trackMatrix(track, s, 0, 0, mm, f);
    const k = range(r, 0.95, 1.2);
    mm.multiply(new THREE.Matrix4().makeRotationZ(range(r, -0.5, 0.5))).scale(new THREE.Vector3(k, k, 1));
    (r() < 0.45 ? whole : broke).addMatrix(s, mm, [range(r, 0.8, 1.1), range(r, 0.8, 1.05), range(r, 0.85, 1.1)], r());
  }
  fields.push(whole.done(root), broke.done(root));
  yield 0.25;

  // Longerons: the long beams that once tied the ribs together, in snapped lengths.
  const lb = new Kit();
  lb.box(3.4, 3.4, 120, HULL, 0, 0, 0, { b: 0.5 });
  for (let i = 0; i < 12; i++) lb.box(5, 5, 1.4, DARK, 0, 0, -55 + i * 10, { b: 0.4 });
  lb.box(0.5, 0.4, 116, HOT('#ff8a3a', 3), 0, -1.9, 0);
  const longer = new Field(lb.build(), hull, { back: 160, front: 1100 });
  for (let s = -300; s < L + 900; s += 70 / dense) {
    if (place.isOpen(s) || showy(s, 90)) continue;
    trackMatrix(track, s, 0, 26, mm, f);
    const a = range(r, 0, Math.PI * 2);
    mm.multiply(new THREE.Matrix4().makeRotationZ(a)).multiply(new THREE.Matrix4().makeTranslation(70, 0, 0)).multiply(new THREE.Matrix4().makeRotationY(range(r, -0.08, 0.08)));
    longer.addMatrix(s, mm, [1, 1, 1], r());
  }
  fields.push(longer.done(root));

  // Wreckage and rocks hanging at every distance.
  const wrecks = [new Field(wreck(5), hull, { back: 100, front: view }, true), new Field(wreck(91), hull, { back: 100, front: view }, true)];
  for (let s = -300; s < L + 1200; s += 90 / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const x = side * range(r, 95, 420);
    const o = place.at(s, x, range(r, -150, 170));
    const k = range(r, 0.7, 2.4);
    if (!place.clear(o.x, o.z, 60 * k, o.y - 40 * k, o.y + 40 * k)) continue;
    pick(r, wrecks).add(s, o.x, o.y, o.z, r() * 6.28, k, [range(r, 0.7, 1.1), range(r, 0.7, 1.05), range(r, 0.75, 1.1)], r(), r() * 6, r() * 6);
  }
  // Rocks turn over slowly where they hang.
  const tumble = mats.uber({ field: true, panel: 16, rim: 0.4, rock: 9, env: 1.2, key: 'tumble', vert: `{
    float a = uTime * (.12 + .5 * fract(aInst.a * 13.7)) * (fract(aInst.a * 5.1) > .5 ? 1. : -1.), c = cos(a), sn = sin(a); mat3 spin = mat3(c, 0., -sn, 0., 1., 0., sn, 0., c);
    transformed = spin * transformed; vNormal = normalize(normalMatrix * mat3(instanceMatrix) * (spin * normal)); }` });
  const rocks = [1, 2, 3].map((i) => new Field(rockGeo(i), tumble, { back: 80, front: view }));
  for (let s = -300; s < L + 1300; s += 11 / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const far = r();
    const x = side * (far < 0.55 ? range(r, 34, 110) : range(r, 110, 620));
    const o = place.at(s, x, range(r, -110, 130));
    const k = far < 0.55 ? range(r, 0.8, 5) : range(r, 6, 34);
    if (!place.clear(o.x, o.z, k * 1.6, o.y - k * 1.5, o.y + k * 1.5)) continue;
    pick(r, rocks).add(s, o.x, o.y, o.z, r() * 6.28, k, [range(r, 0.8, 1.3), range(r, 0.75, 1.1), range(r, 0.75, 1.2)], r(), r() * 6, r() * 6);
  }
  fields.push(...wrecks.map((w) => w.done(root)), ...rocks.map((w) => w.done(root)));
  yield 0.5;

  // Close to the road: conduits, antennae and running lights on the hull you're flying over.
  const tw = new Kit();
  tw.box(4, 3, 5, DARK, 0, -1.6, 0, { b: 0.5 });
  tw.box(1.4, 11, 1.8, HULL, 0, 5, 0, { b: 0.3, tx: 0.6, tz: 0.6 });
  tw.box(3.4, 0.5, 0.5, RUST, 0, 8, 0, { b: 0.1 });
  tw.ball(0.45, HOT('#ff5a2a', 9), 0, 10.9, 0, { seg: 8 });
  tw.box(0.3, 5, 0.3, HOT('#5fc4ff', 5), -0.8, 5, 0, { b: 0.05 });
  const towers = new Field(tw.build(), hull, { back: 40, front: 800 });
  yield 0.6;
  const box = new Kit();
  for (let i = 0; i < 8; i++) box.box(3 + ((i * 7) % 5), 2 + ((i * 3) % 4), 5 + ((i * 5) % 7), i % 3 === 1 ? RUST : i % 2 ? DARK : HULL, 4 + ((i * 11) % 9), -3 + ((i * 5) % 4), -16 + i * 4.4, { b: 0.45 });
  box.cyl(0.9, 0.9, 38, DARK, 1, -0.6, 0, { rx: Math.PI / 2, seg: 8 });
  box.cyl(0.55, 0.55, 38, RUST, 2.6, 0, 0, { rx: Math.PI / 2, seg: 8 });
  for (let i = 0; i < 5; i++) box.box(1.8, 1.8, 1, HULL, 1.4, -0.4, -16 + i * 8, { b: 0.2 });
  box.box(0.4, 0.4, 30, HOT('#ff8a3a', 3.4), 8, 2.2, 0, { b: 0.08 });
  const clutter = new Field(box.build(), hull, { back: 60, front: 700 }, true);
  for (let s = -300; s < L + 800; s += 40)
    for (const side of [-1, 1]) {
      if (showy(s, 10)) continue;
      track.frame(s, f);
      if (r() < 0.75) {
        trackMatrix(track, s, side * (f.half + 3.4), -1, mm, f);
        if (side < 0) mm.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
        clutter.addMatrix(s, mm, [range(r, 0.8, 1.1), range(r, 0.8, 1.1), range(r, 0.8, 1.1)], r());
      }
      if (s % 80 === 0) towers.addMatrix(s, trackMatrix(track, s, side * (f.half + 3.6), 0, mm, f), [1, 1, 1], r());
    }
  fields.push(towers.done(root), clutter.done(root));

  yield 0.65;

  // Tunnels: down the throat of the ring, hexagonal, with blue light between the frames.
  const hx = new Kit();
  for (let i = 0; i < 6; i++) {
    if (i === 4) continue;
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    hx.box(2.6, 27, 3.4, HULL, Math.cos(a) * 23.5, Math.sin(a) * 23.5 + 9, 0, { rz: a, b: 0.5 });
    hx.box(0.5, 24, 1, HOT(i % 2 ? '#5fc4ff' : '#ff8a3a', 2.2), Math.cos(a) * 21.8, Math.sin(a) * 21.8 + 9, 0, { rz: a, b: 0.1 });
    hx.box(1, 25.6, 13, DARK, Math.cos(a) * 25.4, Math.sin(a) * 25.4 + 9, 7, { rz: a, b: 0.2 });
    hx.box(2, 8, 5, RUST, Math.cos(a) * 24, Math.sin(a) * 24 + 9, 7, { rz: a, b: 0.4 });
  }
  const hexes = new Field(hx.build(), hull, { back: 40, front: 800 });
  for (const t of track.tunnels) for (let s = t.s0 + 10; s < t.s1 - 10; s += 14) hexes.addMatrix(s, trackMatrix(track, s, 0, 0, mm, f), [1, 1, 1], r());
  fields.push(hexes.done(root));
  yield 0.7;

  // The fleet that came too late, still shooting at something.
  const ships = new Field(capital(), hull, { back: 700, front: view + 1500 });
  for (let s = 200; s < L + 1500; s += 900) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 330, 700), range(r, 40, 260));
    const yaw = o.yaw + range(r, -0.7, 0.7);
    const k = range(r, 1.1, 2.4);
    if (!place.clearAlong(o.x, o.z, yaw, 195 * k, 60 * k, o.y - 80 * k, o.y + 80 * k)) continue;
    ships.add(s, o.x, o.y, o.z, yaw, k, [0.95, 0.95, 1.05], r(), range(r, -0.12, 0.12), range(r, -0.2, 0.2));
  }
  fields.push(ships.done(root));
  // Everyone still working here: tugs, couriers and loaders going about it at every height, some of them over your head.
  const sk = new Kit();
  sk.loft([{ z: -9, w: 0.8, h: 0.6 }, { z: -6, w: 2, h: 1.4, n: 3 }, { z: 3, w: 2.4, h: 1.8, n: 3.4 }, { z: 8, w: 1.9, h: 1.4, n: 3 }], HULL, { seg: 10 });
  sk.box(2.6, 0.9, 2, HOT('#bfe6ff', 2.4), 0, 1.1, -5, { b: 0.2 });
  sk.both(() => {
    sk.box(5, 0.5, 4.4, RUST, 4, 0.2, 3, { b: 0.15, tz: 0.7 });
    sk.cyl(1.1, 1.3, 6, DARK, 6.6, 0.2, 4, { rx: Math.PI / 2, seg: 8 });
    sk.cyl(1, 1, 0.6, HOT('#7fcaff', 9), 6.6, 0.2, 7.2, { rx: Math.PI / 2, seg: 8 });
    sk.box(0.4, 0.4, 0.4, HOT('#ff5a2a', 8), 6.6, 1.6, 1, { b: 0.1 });
  });
  sk.box(3.4, 3, 7, RUST, 0, -2.6, 2, { b: 0.3 });
  sk.box(0.7, 0.4, 26, HOT('#5fb4ff', 1.8), 6.6, 0.2, 20, { b: 0.05, tx: 0.1 });
  sk.box(0.7, 0.4, 26, HOT('#5fb4ff', 1.8), -6.6, 0.2, 20, { b: 0.05, tx: 0.1 });
  const fly = mats.uber({ field: true, panel: 6, rim: 0.8, env: 1.2, key2: 0.2, key: 'tug', vert: `{
    float go = fract(uTime * (.07 + .07 * fract(aInst.a * 9.1)) + aInst.a * 5.); transformed *= smoothstep(0., .05, go) * smoothstep(1., .95, go);
    transformed.y += sin(uTime * .9 + aInst.a * 50.) * 2.; transformed.z += 330. - go * 660.; }` });
  const tugs = new Field(sk.build(), fly, { back: 260, front: 900 });
  for (let s = 40; s < L + 900; s += range(r, 45, 85) / dense) {
    const over = r() < 0.3;
    const side = r() < 0.5 ? -1 : 1;
    const o = over ? place.at(s, 0, range(r, 34, 70)) : place.at(s, side * range(r, 34, 150), range(r, -26, 50));
    const yaw = o.yaw + (over ? side * range(r, 0.8, 2.2) : r() < 0.5 ? Math.PI : 0) + range(r, -0.1, 0.1);
    const k = range(r, 0.7, 1.7);
    if (place.isOpen(s) || !place.clearAlong(o.x, o.z, yaw, 335, over ? 4 : 12 * k, o.y - 12, o.y + 12)) continue;
    tugs.add(s, o.x, o.y, o.z, yaw, k, [range(r, 0.8, 1.2), 1, range(r, 0.9, 1.2)], r());
  }
  fields.push(tugs.done(root));
  const shots = skyMaterial(shared, {
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 aR; uniform float uTime2; varying float vA; varying vec3 vC;
      void main(){ float t = uTime2 * .55 + aR.w * 13.; float k = floor(t), u = fract(t); float h = fract(sin(k * 12.9 + aR.w * 78.2) * 43758.5);
        float a = (h - .5) * 2.6; vec3 from = vec3(sin(a) * 1500., 120. + h * 420., -cos(a) * 1500.); vec3 d = normalize(vec3(cos(h * 40.), (h - .5) * .4, sin(h * 40.)));
        vec3 p = from + d * (u * 1400. - 700.) + d * position.y * 46. + vec3(0., 1., 0.) * position.x * 2.2; vA = smoothstep(0., .1, u) * smoothstep(1., .8, u) * step(.35, aR.x); vC = aR.y > .5 ? vec3(.3, 1.2, 2.2) : vec3(2.4, .5, .3);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition, 1.); }`,
    fragmentShader: 'varying float vA; varying vec3 vC; void main(){ if (vA < .01) discard; gl_FragColor = vec4(vC * vA, 1.); }',
  });
  shots.uniforms.uTime2 = shared.uTime;
  const sg = new THREE.InstancedBufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  sg.setIndex([0, 1, 2, 0, 2, 3]);
  sg.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(40 * 4).map(() => r()), 4));
  sg.instanceCount = 40;
  const war = new THREE.Mesh(sg, shots);
  war.frustumCulled = false;
  root.add(war);
  own.push(shots, sg);
  yield 0.9;
  return finish(ctx, 'halo', m, fields, { own });
}
