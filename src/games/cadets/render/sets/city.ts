// Halcyon Prime's set pieces: an elevated train that runs out of track, a tower that comes down across the road with
// you going through its floors, and the sea wall letting go.

import * as THREE from 'three';
import { newFrame } from '../../core/track.ts';
import { trackMatrix } from '../field.ts';
import { Kit, type Look } from '../kit.ts';
import { clamp01, ease, inWorld, rnd, sweep, water, type Maker } from './set.ts';

const WALL: Look = { c: '#4a4d5c', rough: 0.55, metal: 0.4, pat: 'window' };
const FRAME: Look = { c: '#6a6d7c', rough: 0.42, metal: 0.65, pat: 'panel' };
const DARK: Look = { c: '#23242e', rough: 0.55, metal: 0.55, pat: 'panel' };
const STONE: Look = { c: '#6d6a68', rough: 0.9, metal: 0.05, pat: 'rock' };
const LIT = (c: string, g = 4): Look => ({ c, glow: g, rough: 0.4 });
const HOT = LIT('#ff7a2a', 5);

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const crowd = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, parent: THREE.Object3D) => {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = true;
  parent.add(m);
  return m;
};

// ---------------------------------------------------------------------------------------------------- the train

const CARS = 10;
const PITCH = 62;
/** The line: metres to your side, metres up, and how far short of the road it lets go. */
const RAIL = { x: 45, y: 25, end: 74 } as const;
export const derail: Maker = (o) => {
  const mat = o.mats.uber({ windows: true, panel: 8, rim: 0.7, env: 1.1, key2: 0.16, haze: 0.5 });
  // It runs beside the road for a kilometre, in the world's own space so it bends when the road does.
  const world = inWorld(o);
  const f = newFrame();
  const m4 = new THREE.Matrix4();
  const on = (s: number, x: number, y: number, out: THREE.Matrix4) => trackMatrix(o.track, s, x * o.side, y, out, f);
  const k = new Kit();
  for (const x of [-4.4, 4.4]) {
    k.box(1.2, 3.4, 40.4, FRAME, x, -2.6, 0, { b: 0.3 });
    k.box(0.3, 0.3, 40.4, LIT('#4fe0ff', 4.4), x, -0.7, 0);
  }
  for (let i = -3; i <= 3; i++) k.box(10, 1, 1.6, DARK, 0, -2.4, i * 6, { b: 0.2 });
  k.box(5, 130, 5, DARK, 0, -68, 0, { b: 0.7, tx: 0.7, tz: 0.7 });
  k.box(13, 3, 7, FRAME, 0, -5.6, 0, { b: 0.7 });
  k.box(13.4, 0.5, 7.4, LIT('#ffb347', 2.6), 0, -7.4, 0);
  const LEN = 27;
  const line = crowd(k.build(), mat, LEN, world);
  for (let i = 0; i < LEN; i++) line.setMatrixAt(i, on(o.s - RAIL.end - 20 - i * 40, RAIL.x, RAIL.y, m4));
  line.instanceMatrix.needsUpdate = true;
  // Its broken end, and the curve that isn't there any more.
  const r = rnd(41);
  const tk = new Kit();
  for (let i = 0; i < 30; i++) tk.tube([[(r() - 0.5) * 10, -4 + r() * 4, 0], [(r() - 0.5) * 11, -4 + r() * 3, -4 - r() * 4], [(r() - 0.5) * 15, -9 + r() * 9, -8 - r() * 9]], 0.2, i % 3 ? DARK : HOT, { side: 4, seg: 5 });
  for (let i = 0; i < 12; i++) tk.box(2 + r() * 3, 1.4 + r() * 2.6, 2.4 + r() * 3, i % 4 ? FRAME : HOT, (r() - 0.5) * 9, -4 + r() * 3, -r() * 5, { b: 0.3, rx: r(), rz: r() });
  const torn = new THREE.Mesh(tk.build(), mat);
  torn.matrixAutoUpdate = false;
  on(o.s - RAIL.end, RAIL.x, RAIL.y, torn.matrix);
  world.add(torn);
  const sk = new Kit();
  for (const x of [-4.4, 4.4]) sk.box(1.2, 3.4, 46, FRAME, x, 0, 0, { b: 0.3 });
  for (let i = -3; i <= 3; i++) sk.box(10, 1, 1.6, DARK, 0, 0, i * 7, { b: 0.2 });
  sk.box(5, 60, 5, DARK, 0, -30, 0, { b: 0.7 });
  const span = new THREE.Mesh(sk.build(), mat);
  span.castShadow = true;
  o.group.add(span);
  // A car: sixty metres of lit windows with a stripe down it.
  const c = new Kit();
  c.loft([{ z: -29, w: 3.4, h: 2.4, n: 5 }, { z: -26, w: 5, h: 3.6, n: 5 }, { z: 26, w: 5, h: 3.6, n: 5 }, { z: 29, w: 3.4, h: 2.4, n: 5 }], { c: '#dfe4ec', rough: 0.28, metal: 0.5, pat: 'panel' }, { seg: 18 });
  for (const x of [-4.96, 4.96]) {
    for (let i = -8; i <= 8; i++) c.box(0.14, 1.9, 2.3, LIT(i % 5 === 2 ? '#8fdcff' : '#ffe2ae', 3.4), x, 0.9, i * 2.95, { b: 0.05 });
    c.box(0.16, 0.6, 52, LIT('#ff5a26', 4), x, -1.2, 0);
  }
  for (const z of [-18, 18]) c.box(7, 1.6, 8, DARK, 0, -3.8, z, { b: 0.4 });
  c.box(0.9, 0.3, 52, LIT('#ff3a2a', 5), 0, 3.62, 0);
  const cars = crowd(c.build(), mat, CARS, world);
  // From the broken end: over the road, and down.
  const V = 270;
  const lead = -0.62;
  const over = new THREE.Matrix4();
  const _w = new THREE.Vector3();
  const local = new THREE.Matrix4();
  const back = new THREE.Matrix4().copy(o.group.matrix);
  const place = (i: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    local.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.setScalar(1));
    over.multiplyMatrices(back, local);
    // The scene is mirrored when it comes from the left; a car isn't, so turn it back over.
    if (o.side < 0) over.multiply(_flip);
    cars.setMatrixAt(i, over);
  };
  return {
    own: ['low'],
    look: (t, v) => (t > -3 ? !!v.set(RAIL.x * (1 - ease((t + 1) / 1)), RAIL.y, 60 - 40 * ease(t + 1)) : false),
    update(c) {
      const { t } = c;
      const fall = Math.max(0, t - lead + 0.12);
      span.position.set(RAIL.x - 14, RAIL.y - 4 - 34 * fall * fall, 46);
      span.rotation.set(0.6 * fall, 0.5, 0.5 * fall);
      span.visible = fall < 1.7;
      for (let i = 0; i < CARS; i++) {
        const d = (t - lead) * V - i * PITCH;
        if (d < 0) {
          cars.setMatrixAt(i, on(o.s - RAIL.end + d, RAIL.x, RAIL.y + 1.4, m4));
          continue;
        }
        const h = d / V;
        if (i === 0) {
          // The first one comes down flat across the road and grinds to a stop.
          const u = clamp01(h / -lead);
          const y = u < 1 ? RAIL.y + 1.4 + 14 * u - (RAIL.y + 16.4) * u * u : -1 + Math.abs(Math.sin(t * 8)) * 1.6 * Math.exp(-t * 5);
          place(i, RAIL.x * (1 - ease(u)) + (t > 0 ? -3 * (1 - Math.exp(-t * 3)) : 0), y, RAIL.end * (1 - u), (1 - u) * 0.3 * Math.sin(u * 5), -(Math.PI / 2) * ease(u * 1.05), Math.sin(u * 3.14) * 1.1);
          continue;
        }
        // The rest pile through after it, high over your head and away down the other side.
        const side = i % 2 ? 1 : -1;
        const e = Math.min(h, 3.4);
        place(i, RAIL.x - 150 * e - (i % 3) * 6, RAIL.y + 1.4 + (54 + (i % 3) * 14) * e - 62 * e * e, RAIL.end - (118 + side * 16) * e - i * 3, e * 1.5 * side, -0.9 - e * 0.8, -e * 2.2);
      }
      cars.instanceMatrix.needsUpdate = true;
      // Sparks off the pickup the whole way along.
      if (t > -5 && t < lead + 2 && c.dt > 0) {
        for (let i = 0; i < 3; i++) {
          const d = (t - lead) * V - i * 2 * PITCH;
          if (d > 0) continue;
          on(o.s - RAIL.end + d, RAIL.x - 5, RAIL.y - 0.6, m4);
          _w.setFromMatrixPosition(m4).applyMatrix4(world.matrix);
          c.sparks(_w.x, _w.y, _w.z, 2, 34, [1.2, 1.9, 2.8], 0.5);
        }
      }
      if (c.pass(-5)) c.kick(0.2);
      if (c.pass(lead - 0.12)) {
        c.blast(RAIL.x - 8, RAIL.y - 3, 52, 15, '#ffb060', 1.3);
        c.sparks(RAIL.x - 6, RAIL.y, 56, 50, 70, [1.4, 2, 3]);
        c.kick(0.6);
      }
      if (c.pass(0)) {
        for (const x of [-16, 14]) c.blast(x, 2, 0, 10, '#ff9a50', 1.2);
        for (const x of [-34, 34]) c.dust(x, 0, 0, 20, 5, '#7a7480');
        c.sparks(0, 1, 0, 90, 70, [2.6, 1.6, 0.6], 0.6);
        c.kick(1.3);
      }
      if (t > 0 && t < 2.4 && c.chance(26)) c.sparks((Math.random() - 0.5) * 34, 1.6, 0, 6, 26);
      for (let i = 1; i < CARS; i++)
        if (c.pass(lead + (i * PITCH) / V + 1.5)) {
          c.blast(-170, -30, -110 - (i % 2) * 40, 22, '#ff8a40');
          c.kick(0.3);
        }
      if (t > lead && t < 6 && c.chance(9)) c.bolt([RAIL.x + 4, RAIL.y - 2, RAIL.end], [RAIL.x - 14, RAIL.y - 20, RAIL.end - 14], 1.6, 0.8, 1.3, 2.2);
      if (t > lead && t < 7 && c.chance(6)) c.fire(RAIL.x, RAIL.y - 4, RAIL.end, 7, 14);
    },
  };
};
const _flip = new THREE.Matrix4().makeScale(-1, 1, 1);

// ---------------------------------------------------------------------------------------------------- the tower

const FOOT = 150;
export const topple: Maker = (o) => {
  const mat = o.mats.uber({ windows: true, panel: 14, rim: 0.6, env: 1.0, key2: 0.12, haze: 0.45 });
  const r = rnd(97);
  // It breaks off at road height: the stump stays, the rest swings over like a felled tree. The stretch that lands on
  // the road has lost its walls: you go through between its columns, floors hanging either side.
  const s = new Kit();
  s.box(50, 260, 74, WALL, 0, -131, 0, { b: 2 });
  for (const z of [-28, -9, 9, 28]) for (const x of [-26, 26]) s.box(2, 260, 3, FRAME, x, -131, z, { b: 0.4 });
  for (let i = 0; i < 26; i++) s.box(3 + r() * 9, 4 + r() * 16, 3 + r() * 9, i % 3 ? STONE : DARK, (r() - 0.5) * 46, 2 + r() * 3, (r() - 0.5) * 70, { b: 0.7, rx: r() * 0.7, rz: r() * 0.7 });
  s.box(44, 1.2, 66, HOT, 0, 0.4, 0);
  const stump = new THREE.Mesh(s.build(), mat);
  stump.position.set(FOOT, 6, 0);
  stump.castShadow = true;
  o.group.add(stump);

  const k = new Kit();
  const block = (y0: number, y1: number, w: number, d: number) => {
    const h = y1 - y0;
    k.box(w, h, d, WALL, 0, (y0 + y1) / 2, 0, { b: 1.6 });
    for (const x of [-1, 1]) for (const z of [-0.36, -0.12, 0.12, 0.36]) k.box(2, h, 3, FRAME, x * (w / 2 + 0.6), (y0 + y1) / 2, z * d, { b: 0.4 });
    for (const z of [-1, 1]) for (const x of [-0.3, 0, 0.3]) k.box(3, h, 2, FRAME, x * w, (y0 + y1) / 2, z * (d / 2 + 0.6), { b: 0.4 });
    for (let y = y0 + 26; y < y1; y += 34) k.box(w + 3, 1, d + 3, LIT(y % 68 < 34 ? '#ffb070' : '#4fe0ff', 2.8), 0, y, 0, { b: 0.2 });
  };
  block(0, 112, 48, 72);
  block(188, 262, 48, 72);
  block(262, 372, 42, 62);
  block(372, 440, 32, 46);
  for (const y of [300, 340, 400]) for (const x of [-1, 1]) k.box(1.2, 30, 40, LIT(x < 0 ? '#4fe0ff' : '#ff4f9a', 3.6), x * (y > 372 ? 17.4 : 22.4), y, 0, { b: 0.2 });
  k.box(46, 5, 66, DARK, 0, 372, 0, { b: 1 });
  k.box(40, 5, 58, DARK, 0, 262, 0, { b: 1 });
  k.box(26, 14, 34, DARK, 0, 447, 0, { b: 2 });
  k.cyl(2, 0.5, 90, FRAME, 0, 498, 0, { seg: 7 });
  k.ball(3, LIT('#ff3030', 9), 0, 544, 0, { seg: 8 });
  k.box(3, 26, 44, LIT('#ff4f9a', 3.4), -25.6, 238, 0, { b: 0.3 }); // the sign everyone gave directions by
  for (let i = 0; i < 6; i++) k.box(3.4, 3, 6, DARK, -26, 229 + i * 4, (i % 2 ? 1 : -1) * 8, { b: 0.3 });
  // The open floors. Falling lays x upright: +x ends up overhead, -x under the road.
  for (const x of [-22, 22]) for (const z of [-33, 0, 33]) k.box(4.4, 78, 4.4, STONE, x, 150, z, { b: 0.6 });
  for (let y = 112; y <= 188; y += 9.5) {
    k.box(6, 1.3, 70, STONE, 20.5, y, 0, { b: 0.2 });
    k.box(5, 1.3, 70, STONE, -21, y, 0, { b: 0.2 });
    k.box(0.5, 0.5, 70, LIT('#ffd9a0', 3), 17.3, y - 0.8, 0);
    // What's left of each storey hangs into the gap, clear of the middle.
    const hang = Math.abs(y - 150) > 21 ? 9 : 3;
    for (let i = 0; i < 4; i++) k.box(hang * (0.5 + r()), 1, 9 + r() * 9, i % 2 ? STONE : DARK, 17 - hang * 0.4, y + r() * 2, -28 + i * 18, { b: 0.2, rz: (r() - 0.5) * 0.4 });
    for (let i = 0; i < 3; i++) k.tube([[16, y, (r() - 0.5) * 60], [12 - r() * 3, y + r() * 4 - 2, (r() - 0.5) * 60], [9, y + r() * 6 - 3, (r() - 0.5) * 60]], 0.12, i ? DARK : HOT, { side: 4, seg: 4 });
  }
  // The torn ends you fly between: smashed floors with the lights still on in some of the rooms.
  for (const y of [112.6, 187.4]) {
    k.box(47, 1.4, 71, DARK, 0, y, 0);
    for (let i = 0; i < 46; i++) {
      const lit = r();
      k.box(2 + r() * 7, 1 + r() * 2.6, 2 + r() * 8, lit < 0.2 ? LIT('#ffc27a', 2.4) : lit < 0.27 ? HOT : i % 2 ? STONE : FRAME, (r() - 0.5) * 42, y + (y < 150 ? 1 : -1) * (0.8 + r()), (r() - 0.5) * 64, { b: 0.3, ry: r() });
    }
  }
  const top = new THREE.Mesh(k.build(), mat);
  top.castShadow = true;
  top.position.set(FOOT, 8, 0);
  o.group.add(top);
  return {
    own: [],
    look: (t, v) => !!v.set(FOOT * (1 - ease((t + 5) / 5) * 0.8), 170 - 140 * ease((t + 4) / 4), 0),
    update(c) {
      const { t } = c;
      // It thinks about it, then it goes: slow at first and then nothing like slow.
      const u = clamp01((t + 6.2) / 6.2);
      const a = (Math.PI / 2) * (0.05 * ease(u * 3) + 0.95 * Math.pow(u, 2.7));
      const jolt = t > 0 ? 0.02 * Math.sin(t * 16) * Math.exp(-t * 3.2) : 0;
      top.rotation.z = a + jolt;
      top.position.y = 8 - 3 * u + (t > 0 ? 1.6 * Math.exp(-t * 5) * Math.sin(t * 22) : 0);
      const shake = u > 0 && u < 0.5 ? Math.sin(c.time * 47) * 0.25 : 0;
      top.position.x = FOOT + shake;
      if (c.pass(-6.4)) {
        for (let i = 0; i < 4; i++) c.blast(FOOT - 24, 6, -30 + i * 20, 11, '#ffab60');
        c.dust(FOOT - 10, 0, 0, 34, 10, '#8a7c80');
        c.kick(0.35);
      }
      if (c.pass(-4.6) || c.pass(-3.4) || c.pass(-2.4)) {
        c.blast(FOOT - 18, 10, (Math.random() - 0.5) * 50, 9, '#ffc070');
        c.kick(0.25);
      }
      // Glass and masonry come off the leading face the whole way over.
      if (t > -5 && t < 0 && c.chance(30)) {
        const h = 60 + Math.random() * 250;
        const x = FOOT - Math.sin(a) * h - Math.cos(a) * 24;
        const y = Math.cos(a) * h - Math.sin(a) * 24;
        c.chunks(x, y, (Math.random() - 0.5) * 60, 3, 9, 1.6, [0.24, 0.22, 0.26]);
        if (Math.random() < 0.4) c.sparks(x, y, 0, 3, 12, [0.8, 1.2, 1.8], 0.3);
      }
      if (t > -6 && t < 9 && c.chance(7)) c.fire(FOOT - 8 + Math.random() * 16, 8, (Math.random() - 0.5) * 60, 8, 16);
      if (t > -6 && t < 12 && c.chance(4)) c.smoke(FOOT, 14, (Math.random() - 0.5) * 50, 15, 22);
      if (c.pass(0)) {
        for (const x of [70, 40, -44, -90, -150]) c.blast(x, -6, (Math.random() - 0.5) * 40, x < 0 ? 20 : 15, '#ff9a58', 0.8);
        // The cloud rolls away to both sides and leaves the road open.
        for (const x of [64, -64, -120]) c.dust(x, -8, 0, 40, 7, '#8d8288', 1);
        c.chunks(0, 24, 30, 26, 34, 2.4);
        c.kick(1.4);
      }
      if (t > 0 && t < 5 && c.chance(10)) c.dust((Math.random() < 0.5 ? -1 : 1) * (36 + Math.random() * 50), -4, (Math.random() - 0.5) * 80, 14, 1, '#857a80');
      if (t > 0 && t < 5 && c.chance(16)) c.sparks((Math.random() - 0.5) * 40, 22, (Math.random() - 0.5) * 60, 4, 9);
      if (t > 0.1 && t < 5 && c.chance(8)) c.bolt([-16, 24, Math.random() * 60 - 30], [-8 + Math.random() * 20, 14, Math.random() * 60 - 30], 1.3, 0.8, 1.3, 2.2);
    },
  };
};

// ---------------------------------------------------------------------------------------------------- the sea wall

export const flood: Maker = (o) => {
  const mat = o.mats.uber({ panel: 18, rock: 26, rim: 0.7, env: 1.1, key2: 0.3, haze: 0.5 });
  const world = inWorld(o);
  const f = newFrame();
  const m4 = new THREE.Matrix4();
  // The wall runs beside the road, holding the sea up over your head. FROM metres before the middle to TO past it.
  const FROM = 620;
  const PIT = 40;
  const N = 27;
  const X = 66;
  const on = (d: number, x: number, y: number, out: THREE.Matrix4) => trackMatrix(o.track, o.s + d, x * o.side, y, out, f);
  const turn = new THREE.Matrix4().makeRotationY(-o.side * (Math.PI / 2));
  // A buttress and the ribs either side of a panel; built facing +z, then turned to face the road.
  const k = new Kit();
  const r = rnd(7);
  const CON: Look = { c: '#a7a59c', rough: 0.9, metal: 0.05, pat: 'panel' };
  k.box(8, 150, 26, CON, -PIT / 2, 2, -2, { b: 1.4, tz: 0.4, sz: -9 });
  k.box(5, 6, 4, DARK, -PIT / 2, 74, 0, { b: 0.6 });
  k.box(2.4, 1.6, 1.2, LIT('#ff3a2a', 8), -PIT / 2, 78, 1, { b: 0.3 });
  k.box(1.1, 70, 0.8, LIT('#4fe0ff', 3), -PIT / 2, 12, 11.6);
  k.box(PIT, 9, 20, CON, 0, 71, -4, { b: 1.2 });
  k.box(PIT, 1.2, 0.8, LIT('#ffd9a0', 5), 0, 66, 6.4);
  k.box(PIT, 60, 20, CON, 0, -50, -4, { b: 1 });
  for (let i = 0; i < 9; i++) k.box(3 + r() * 7, 2 + r() * 7, 2.4, i % 3 ? DARK : FRAME, (r() - 0.5) * 30, -24 - r() * 40, 6, { b: 0.3 });
  const wall = crowd(k.build(), mat, N, world);
  // The panels, which is where it goes.
  const pk = new Kit();
  pk.box(PIT - 8, 88, 9, CON, 0, 0, 0, { b: 1.4 });
  for (let i = 0; i < 4; i++) pk.box(PIT - 9, 2.4, 10.6, DARK, 0, -33 + i * 22, 0, { b: 0.3 });
  for (let i = 0; i < 9; i++) pk.box(3 + r() * 9, 3 + r() * 9, 10, i % 2 ? FRAME : STONE, (r() - 0.5) * 24, (r() - 0.5) * 76, 0.6, { b: 0.5, rz: (r() - 0.5) * 0.4 });
  pk.box(9, 12, 0.6, LIT('#ffb347', 2.6), 0, 26, 5);
  const pan = crowd(pk.build(), mat, N, world);
  const base = Array.from({ length: N }, (_, i) => on(-FROM + i * PIT, X, 0, new THREE.Matrix4()).multiply(turn));
  base.forEach((m, i) => wall.setMatrixAt(i, m));
  wall.instanceMatrix.needsUpdate = true;
  /** When each one bursts: they go one after another, keeping just ahead of you. */
  const burst = (d: number) => (d - 210) / 250;
  // The sea coming through: an arc from the wall, over your head, down the other side.
  const uT = { value: -9 };
  const arcM = water(o.shared, `
    attribute vec3 aR, aU; attribute vec2 aT; uniform float uT, uTime2; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam;
    vec2 arc(float v, float k, float s){
      float high = 46. + 9. * sin(s * 90.); float x = ${(X - 5).toFixed(1)} - v * 138.; float y = high + 30. * v - 128. * v * v + 1.6 * sin(s * 300. + v * 30. - uTime2 * 13.) * (v + .2);
      return vec2(x, y); }
    void main(){
      float d = aT.x * ${((N - 1) * PIT).toFixed(1)} - ${(FROM - PIT / 2).toFixed(1)}; float since = uT - (d - 210.) / 250.;
      float reach = clamp(since * 1.35, 0., 1.); float gate = smoothstep(.5, .36, abs(fract(d / ${PIT.toFixed(1)}) - .5));
      float v = aT.y * reach; vec2 p = arc(v, 0., aT.x), q = arc(v + .02, 0., aT.x) - p; p.y -= 26. * (1. - gate) * (1. - v * .7); p.y -= 90. * smoothstep(5.2, 7.6, since) * v;
      vec3 w = position + aR * p.x + aU * p.y; if (since <= 0.) w.y -= 900.;
      vP = w; vN = normalize(aR * -q.y + aU * q.x); vUv = vec2(d * .11, v * 1.5); vFoam = .12 + .55 * v + .5 * (1. - reach);
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`, { uT, uTime2: o.shared.uTime }, '#0d4458', '#4fc4d8', 0.5);
  const arc = new THREE.Mesh(sweep(o, FROM - PIT / 2, (N - 1) * PIT, 260, 22), arcM);
  arc.frustumCulled = false;
  arc.renderOrder = 5;
  world.add(arc);
  // The surge that runs across the road, and the jet at head height.
  const uW = { value: 0 };
  const crest = water(o.shared, `
    uniform float uW, uTime2; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam;
    void main(){
      vec2 q = position.xy; float a = q.y * 3.14159; float h = 2.2 + .5 * sin(q.x * 60. + uTime2 * 11.) + .3 * sin(q.x * 131. - uTime2 * 17.);
      float live = smoothstep(q.x, q.x + .12, uW * 1.15);
      vec3 p = vec3((.5 - q.x) * 74., sin(a) * h * live - .2, cos(a) * 7. + sin(q.x * 17. + uTime2 * 4.) * 1.2 - 2.4 * sin(a));
      vec4 w = modelMatrix * vec4(p, 1.); vP = w.xyz; vN = mat3(modelMatrix) * vec3(0., sin(a), cos(a)); vUv = vec2(q.x * 7., q.y * .7); vFoam = .5 + .6 * sin(a);
      gl_Position = projectionMatrix * viewMatrix * w; }`, { uW, uTime2: o.shared.uTime }, '#123848', '#5fd0e0', 0.8);
  const cg = new THREE.PlaneGeometry(1, 1, 70, 10);
  cg.translate(0.5, 0.5, 0);
  const wave = new THREE.Mesh(cg, crest);
  wave.position.set(0, 0, -185);
  wave.frustumCulled = false;
  o.group.add(wave);
  const uJ = { value: 0 };
  const jetM = water(o.shared, `
    uniform float uJ, uTime2; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam;
    void main(){
      vec2 q = position.xy; float a = q.x * 6.28318; float r = 2.9 + q.y * 1.6 + .35 * sin(a * 3. + q.y * 30. - uTime2 * 30.);
      float x = 58. - q.y * 104. * uJ; vec3 p = vec3(x, 6.2 + cos(a) * r * .95 + 3. * q.y * (1. - q.y), sin(a) * r);
      vec4 w = modelMatrix * vec4(p, 1.); vP = w.xyz; vN = mat3(modelMatrix) * vec3(0., cos(a), sin(a)); vUv = vec2(q.x * 3., q.y * 2.2); vFoam = .3 + .5 * q.y;
      gl_Position = projectionMatrix * viewMatrix * w; }`, { uJ, uTime2: o.shared.uTime }, '#1a5a70', '#7fe0f0', 0.9);
  const jg = new THREE.PlaneGeometry(1, 1, 16, 30);
  jg.translate(0.5, 0.5, 0);
  const jet = new THREE.Mesh(jg, jetM);
  jet.frustumCulled = false;
  o.group.add(jet);
  const pk2 = new Kit();
  pk2.cyl(8, 8, 14, CON, 58, 6.2, 0, { rz: Math.PI / 2, seg: 18 });
  pk2.ring(6.4, 1.4, DARK, 51, 6.2, 0, { ry: Math.PI / 2, seg: 22 });
  pk2.ring(8.2, 0.4, LIT('#ff3a2a', 7), 50.6, 6.2, 0, { ry: Math.PI / 2, seg: 22, side: 5 });
  const pipe = new THREE.Mesh(pk2.build(), mat);
  o.group.add(pipe);
  o.own.push(arcM, crest, jetM);
  const at = new THREE.Vector3();
  const spot = (d: number, x: number, y: number) => at.setFromMatrixPosition(on(d, x, y, m4)).applyMatrix4(world.matrix);
  const q4 = new THREE.Matrix4();
  return {
    own: ['low', 'beam'],
    look: (_t, v) => !!v.set(X, 44, 40),
    update(c) {
      const { t } = c;
      uT.value = t;
      uW.value = clamp01((t - 0.05) / 0.45);
      uJ.value = ease((t + 0.35) / 0.35);
      jet.visible = t > -0.4;
      wave.visible = t > 0;
      for (let i = 0; i < N; i++) {
        const d = -FROM + i * PIT;
        const go = burst(d);
        const h = Math.max(0, t - go);
        const near = go - t;
        const shiver = near > 0 && near < 1.2 ? Math.sin(c.time * 70 + i) * 0.3 * (1.2 - near) : 0;
        // Out over the road on the front of the water, turning, and gone down the far side.
        q4.compose(_p.set(shiver, 14 + 26 * h - 44 * h * h, 1 + 118 * h), _q.setFromEuler(_e.set(h * (2.2 + (i % 3) * 0.7), h * 0.5, h * 0.9 * (i % 2 ? 1 : -1))), _s.setScalar(h > 2.6 ? 0.001 : 1));
        pan.setMatrixAt(i, m4.multiplyMatrices(base[i], q4));
        if (near > 0 && near < 3 && c.chance(5)) {
          const p = spot(d + (Math.random() - 0.5) * 26, X - 6, 20 + Math.random() * 40);
          const [x, y, z] = [p.x, p.y, p.z];
          c.ray([x, y, z], [x - 14, y - 34, z], 0.8, 0.3, 0.5, 0.56);
          c.splash(x - 10, y - 24, z, 6, 2);
        }
        if (c.pass(go)) {
          const p = spot(d, X - 8, 40);
          c.splash(p.x, p.y, p.z, 26, 7, [0.65, 0.85, 0.92]);
          c.kick(0.26);
          if (i % 3 === 0) c.flash(c.at(p.x, p.y, p.z), '#9fe8ff', 700, 0.3);
        }
        // Where it comes down beyond the road.
        if (h > 0.7 && h < 6 && c.chance(1.6)) {
          const p = spot(d + (Math.random() - 0.5) * 30, -62, -26);
          c.splash(p.x, p.y, p.z, 22, 2);
        }
      }
      pan.instanceMatrix.needsUpdate = true;
      if (c.pass(-5) || c.pass(-3.6)) c.kick(0.45);
      if (c.pass(0)) {
        c.kick(1.2);
        c.splash(0, 1, 0, 14, 16);
      }
      if (t > -0.2 && t < 6 && c.chance(26)) c.splash(-14 - Math.random() * 20, 1, 0, 6, 2);
      if (t > 0.3 && t < 6 && c.chance(22)) c.splash((Math.random() - 0.5) * 34, 1, -185, 5, 1);
    },
  };
};
