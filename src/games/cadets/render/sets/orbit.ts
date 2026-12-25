// The Broken Halo's set pieces: a length of the ring letting go under you, and four thousand tonnes of lift cable
// coming down out of the sky like a dropped rope.

import * as THREE from 'three';
import { newFrame } from '../../core/track.ts';
import { trackMatrix } from '../field.ts';
import { Kit, type Look } from '../kit.ts';
import { clamp01, ease, inWorld, rnd, type Maker } from './set.ts';

const HULL: Look = { c: '#8d9299', rough: 0.42, metal: 0.7, pat: 'panel' };
const DARK: Look = { c: '#2c2f38', rough: 0.5, metal: 0.65, pat: 'panel' };
const PAINT: Look = { c: '#d96a1c', rough: 0.45, metal: 0.35, pat: 'panel' };
const LIT = (c: string, g = 4): Look => ({ c, glow: g, rough: 0.4 });
const HOT = LIT('#ff8a3a', 6);

export const snap: Maker = (o) => {
  const mat = o.mats.uber({ panel: 9, rim: 0.7, env: 1.2, key2: 0.16, haze: 0.5 });
  const LONG = 280;
  // The road that goes: rows of slabs cut out of it, sitting exactly where it was until they don't.
  const world = inWorld(o);
  const half = o.track.halfAt(o.s);
  const W = (half * 2 + 2.4) / 3;
  const k = new Kit();
  const r = rnd(23);
  k.box(W - 0.3, 1.1, 19.6, HULL, 0, -0.58, 0, { b: 0.25 });
  k.box(W - 1.6, 2.2, 17, DARK, 0, -2.1, 0, { b: 0.5 });
  for (let i = 0; i < 9; i++) k.box(1 + r() * 3, 1 + r() * 2, 1.5 + r() * 5, i % 3 ? DARK : PAINT, (r() - 0.5) * (W - 3), -3.4 - r() * 1.4, (r() - 0.5) * 15, { b: 0.2, rz: (r() - 0.5) * 0.5 });
  for (const z of [-9.7, 9.7]) for (let i = 0; i < 6; i++) k.box(0.5 + r() * 1.4, 0.5 + r(), 0.8 + r() * 1.4, HOT, (r() - 0.5) * W * 0.9, -0.8 - r() * 1.6, z, { b: 0.1, rx: r() });
  k.box(0.3, 0.12, 12, LIT('#5fd0ff', 3.4), 0, 0.02, 0);
  const ROWS = 14;
  const slabs = new THREE.InstancedMesh(k.build(), mat, ROWS * 3);
  slabs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  slabs.frustumCulled = false;
  slabs.castShadow = true;
  world.add(slabs);
  const f = newFrame();
  const home = Array.from({ length: ROWS * 3 }, (_, i) => {
    const row = Math.floor(i / 3);
    const col = (i % 3) - 1;
    const s = o.s + 10 + row * 20;
    return { m: trackMatrix(o.track, s, col * W, 0, new THREE.Matrix4(), f), up: new THREE.Vector3(f.ux, f.uy, f.uz), right: new THREE.Vector3(f.rx, f.ry, f.rz).multiplyScalar(col), go: -1.15 + row * 0.055 + Math.abs(col) * 0.05, a: r() * 6, sp: 0.5 + r() * 1.1, dn: r() < 0.3 ? -(9 + r() * 14) : 7 + r() * 16 };
  });
  // Two ribs of the ring over the road, big enough to be architecture, tearing apart; and the hull either side.
  const rk = new Kit();
  const R0 = 96;
  rk.ring(R0, 6, HULL, 0, -20, 0, { seg: 64, side: 6, arc: Math.PI * 1.25, rz: -0.36 });
  rk.ring(R0 - 9, 2.4, DARK, 0, -20, 0, { seg: 64, side: 5, arc: Math.PI * 1.22, rz: -0.32 });
  for (let i = 0; i < 26; i++) {
    const a = -0.3 + (i / 25) * Math.PI * 1.18;
    rk.box(3, 13, 15, i % 5 ? DARK : PAINT, Math.cos(a) * (R0 - 4), Math.sin(a) * (R0 - 4) - 20, 0, { rz: a - Math.PI / 2, b: 0.6 });
    if (i % 2) rk.box(5, 0.8, 0.8, LIT(i % 4 > 1 ? '#ffb060' : '#5fd0ff', 4), Math.cos(a) * (R0 - 11), Math.sin(a) * (R0 - 11) - 20, 8, { rz: a - Math.PI / 2 });
  }
  for (const a of [-0.36, -0.36 + Math.PI * 1.25]) for (let i = 0; i < 9; i++) rk.box(2 + r() * 5, 2 + r() * 5, 2 + r() * 5, i % 2 ? HOT : DARK, Math.cos(a) * (R0 + (r() - 0.5) * 12), Math.sin(a) * (R0 + (r() - 0.5) * 12) - 20, (r() - 0.5) * 9, { b: 0.4, rx: r() * 3, rz: r() * 3 });
  const rib = rk.build();
  const ribs = [0, 1].map(() => {
    const m = new THREE.Mesh(rib, mat);
    m.castShadow = true;
    o.group.add(m);
    return m;
  });
  const hk = new Kit();
  hk.box(110, 16, 130, HULL, 0, 0, 0, { b: 3 });
  for (let i = 0; i < 34; i++) hk.box(5 + r() * 24, 3 + r() * 14, 5 + r() * 26, i % 3 ? DARK : i % 2 ? HULL : PAINT, (r() - 0.5) * 92, 9 + r() * 4, (r() - 0.5) * 110, { b: 0.8 });
  for (let i = 0; i < 30; i++) hk.box(2 + r() * 8, 0.6, 0.8, LIT(i % 3 ? '#ffd9a0' : '#5fd0ff', 3.6), (r() - 0.5) * 100, 8.4, (r() - 0.5) * 124);
  for (let i = 0; i < 14; i++) hk.box(3 + r() * 9, 2 + r() * 8, 3, HOT, (r() - 0.5) * 100, (r() - 0.5) * 10, i % 2 ? 65 : -65, { b: 0.5, rz: r() });
  for (let i = 0; i < 10; i++) hk.tube([[(r() - 0.5) * 90, 0, 62], [(r() - 0.5) * 90, -6 + r() * 12, 80], [(r() - 0.5) * 100, -14 + r() * 20, 96]], 0.9, DARK, { side: 5, seg: 7 });
  const plate = hk.build();
  const plates = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(plate, mat);
    m.castShadow = true;
    o.group.add(m);
    return m;
  });
  const mm = new THREE.Matrix4();
  const qq = new THREE.Quaternion();
  const ee = new THREE.Euler();
  const pp = new THREE.Vector3();
  return {
    own: [],
    look: (_t, v) => !!v.set(30, 50, -170),
    update(c) {
      const { t } = c;
      slabs.visible = t > SNAP_AT - 0.1;
      if (slabs.visible) {
        for (let i = 0; i < home.length; i++) {
          const h = home[i];
          const u = Math.max(0, t - h.go);
          mm.copy(h.m);
          qq.setFromEuler(ee.set(Math.sin(h.a) * h.sp * u, Math.cos(h.a * 2) * 0.4 * u, Math.cos(h.a) * h.sp * u));
          pp.setFromMatrixPosition(mm).addScaledVector(h.up, -h.dn * u - 7 * u * u).addScaledVector(h.right, (h.dn < 0 ? 34 : 6) * u);
          mm.multiply(_r.makeRotationFromQuaternion(qq)).setPosition(pp);
          slabs.setMatrixAt(i, mm);
        }
        slabs.instanceMatrix.needsUpdate = true;
      }
      const u = Math.max(0, t + 5.5);
      const go = Math.max(0, t + 1.2);
      const tremble = t > -5 && t < -1 ? Math.sin(c.time * 40) * 0.004 * u : 0;
      ribs[0].position.set(0, -go * 2.4, -6);
      ribs[0].rotation.set(0.05 * ease(u / 4) + go * 0.055, 0, tremble + go * 0.05);
      ribs[1].position.set(0, go * 3.2, -278);
      ribs[1].rotation.set(-0.05 * ease(u / 4) - go * 0.06, 0, -tremble - go * 0.045);
      const spread = [[118, -26, -90], [-124, -40, -190], [60, -78, -150]] as const;
      plates.forEach((p, i) => {
        const [x, y, z] = spread[i];
        const e = 0.25 * u + go * 1;
        p.position.set(x + Math.sign(x) * e * 7, y - e * (5 + i * 3), z + (i - 1) * e * 3);
        p.rotation.set(0.12 * i + e * 0.03 * (i - 1.4), i * 1.3 + e * 0.02, (x > 0 ? -1 : 1) * (0.14 + e * 0.05));
      });
      // Cracks run along the joints toward you, and then it all goes at once.
      if (t > -5.5 && t < SNAP_AT && c.chance(24)) {
        const z = -Math.random() * LONG;
        c.sparks((Math.random() - 0.5) * 40, 0.4, z, 5, 26, [2.4, 1.1, 0.3], 0.5);
        if (Math.random() < 0.3) c.bolt([-34, Math.random() * 30, z], [34, Math.random() * 30, z - 20], 2, 0.6, 1.1, 2);
      }
      if (c.pass(-4.2) || c.pass(-2.6)) {
        c.blast(66, 50, -20, 14, '#ffb070');
        c.blast(-70, 40, -270, 14, '#ffb070');
        c.kick(0.45);
      }
      if (c.pass(SNAP_AT)) {
        for (let i = 0; i < 6; i++) c.blast((i % 2 ? 1 : -1) * 18, -2, -i * 54, 12, i % 2 ? '#ff9a50' : '#8fdcff', 0.8);
        c.kick(1.3);
      }
      for (let i = 0; i < 7; i++) if (c.pass(SNAP_AT + 0.12 * i)) c.chunks((Math.random() - 0.5) * 30, 0, -i * 40, 9, 24, 1.6, [0.3, 0.3, 0.33]);
      if (t > SNAP_AT && t < 7 && c.chance(16)) c.sparks((Math.random() - 0.5) * 36, -2, Math.random() < 0.5 ? 2 : -LONG - 2, 6, 20);
      if (t > SNAP_AT && t < 6 && c.chance(10)) {
        const z = -Math.random() * LONG;
        c.bolt([(Math.random() - 0.5) * 60, -30, z], [(Math.random() - 0.5) * 60, -4, z + 20], 2.4, 0.7, 1.2, 2.2);
      }
      // Coolant or air, whatever it is it's leaving.
      if (t > -4 && t < 6) for (const x of [-15, 15]) c.ray([x, -2, 0], [x * 1.6, 34 + 10 * Math.sin(c.time * 23 + x), 14], 1.3 * clamp01((t + 4) / 2), 0.3, 0.42, 0.55);
    },
  };
};
/** When the road itself lets go: a little before you get there, so you see it happen. */
export const SNAP_AT = -1.15;
const _r = new THREE.Matrix4();

// ---------------------------------------------------------------------------------------------------- the cable

const SEG = 150;
const SIDES = 8;
const THICK = 2;
export const tether: Maker = (o) => {
  const mat = o.mats.uber({ panel: 5, rim: 1, env: 1.3, key2: 0.25, haze: 0.45, key: 'cable', frag: 'float band = smoothstep(.62, .7, fract(vRun * 64.)); float run = .4 + .6 * step(.5, fract(vRun * 9. - uTime * 2.4)); totalEmissiveRadiance += mix(vec3(.25, .9, 1.7), vec3(4., 1.5, .3), band) * (.34 + .8 * band * run) + vec3(1.2, .35, .08) * smoothstep(.5, .95, vn2(vec2(vRun * 90., uTime * 2.)));', declV: 'attribute float aRun; varying float vRun;', declF: 'varying float vRun;', vert: 'vRun = aRun;' });
  // How it ends up: a rope thrown over a road. Down across it, off the side, up and over, away, and back up into the sky.
  const rest = new THREE.CatmullRomCurve3(
    [
      [-420, -190, -150], [-260, -90, -80], [-130, -22, -26], [-46, 0.2, 2], [-18, 0.3, 0], [18, 0.3, 0], [46, 2, -8], [104, 26, -62], [112, 52, -128], [62, 22, -186],
      [22, 4.4, -195], [-22, 4.2, -195], [-64, 14, -206], [-128, 58, -262], [-120, 110, -380], [-20, 210, -520], [160, 520, -700], [420, 1100, -900],
    ].map((p) => new THREE.Vector3(...(p as [number, number, number]))),
    false,
    'centripetal',
  );
  const pts = Array.from({ length: SEG + 1 }, (_, i) => rest.getPoint(i / SEG));
  const n = (SEG + 1) * (SIDES + 1);
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos);
  g.setAttribute('normal', nor);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.2), 3));
  const am = new Float32Array(n * 4);
  const run = new Float32Array(n);
  const idx: number[] = [];
  for (let i = 0; i <= SEG; i++)
    for (let j = 0; j <= SIDES; j++) {
      const v = i * (SIDES + 1) + j;
      am.set([0.4, 0.8, 0, 1], v * 4);
      run[v] = i / SEG;
      if (i < SEG && j < SIDES) idx.push(v, v + SIDES + 1, v + 1, v + 1, v + SIDES + 1, v + SIDES + 2);
    }
  g.setAttribute('aMat', new THREE.BufferAttribute(am, 4));
  g.setAttribute('aRun', new THREE.BufferAttribute(run, 1));
  g.setIndex(idx);
  const cable = new THREE.Mesh(g, mat);
  cable.frustumCulled = false;
  cable.castShadow = true;
  o.group.add(cable);
  // The station it was holding, going the wrong way.
  const solid = o.mats.uber({ panel: 22, rim: 0.7, env: 1.2, key2: 0.16, haze: 0.4 });
  const k = new Kit();
  const r = rnd(61);
  k.lathe([[4, -150], [16, -130], [22, -60], [40, -40], [44, 0], [40, 30], [20, 48], [15, 130], [3, 170]], HULL, 0, 0, 0, { seg: 22 });
  for (const [y, q] of [[-20, 92], [22, 74]] as const) {
    k.ring(q, 6, HULL, 0, y, 0, { rx: Math.PI / 2, seg: 46, side: 7 });
    k.ring(q + 5, 1, LIT('#ffb060', 5), 0, y, 0, { rx: Math.PI / 2, seg: 46, side: 5 });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; k.box(q - 36, 5, 7, DARK, Math.cos(a) * (q + 34) * 0.5, y, Math.sin(a) * (q + 34) * 0.5, { ry: -a, b: 0.8 }); }
  }
  for (let i = 0; i < 40; i++) { const a = r() * 6.283; const y = -120 + r() * 230; k.box(5 + r() * 8, 3 + r() * 9, 5 + r() * 8, i % 4 ? DARK : PAINT, Math.cos(a) * 26, y, Math.sin(a) * 26, { ry: -a, b: 0.7 }); }
  for (let i = 0; i < 16; i++) k.box(3 + r() * 7, 2 + r() * 6, 3 + r() * 7, HOT, (r() - 0.5) * 60, -30 + r() * 60, (r() - 0.5) * 60, { b: 0.4, rx: r() * 3 });
  const hub = new THREE.Mesh(k.build(), solid);
  o.group.add(hub);
  o.own.push(g);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const u1 = new THREE.Vector3();
  const u2 = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const now = pts.map((p) => p.clone());
  /** When each bit of it lands: the end first, then up the length of it like a wave down a whip. */
  const land = (u: number) => (u < 0.2 ? -0.35 : -0.35 + (u - 0.2) * 1.9);
  let drawn = Infinity;
  return {
    own: ['low', 'beam'],
    look: (_t, v) => !!v.set(20, 170, -330),
    update(c) {
      const { t } = c;
      const T = Math.max(-7, t);
      if (Math.abs(T - drawn) > 1e-5) {
        drawn = T;
        for (let i = 0; i <= SEG; i++) {
          const u = i / SEG;
          const left = Math.max(0, land(u) - T);
          const p = now[i].copy(pts[i]);
          // Still falling: higher, further off, and snaking.
          p.y += 15 * left * left + 26 * left;
          p.x += Math.sin(u * 15 + left * 1.7) * 60 * Math.min(1, left * 0.7);
          p.z += Math.cos(u * 11 + left * 1.3) * 44 * Math.min(1, left * 0.7) - left * 26;
          const since = T - land(u);
          if (since > 0 && since < 1.5) p.y += Math.abs(Math.sin(since * 11)) * 2.2 * Math.exp(-since * 5) * (Math.abs(p.x) < 24 ? 0.12 : 1);
        }
        for (let i = 0; i <= SEG; i++) {
          a.copy(now[Math.max(0, i - 1)]);
          b.copy(now[Math.min(SEG, i + 1)]);
          tan.subVectors(b, a).normalize();
          u1.crossVectors(tan, Math.abs(tan.y) > 0.95 ? _x : up).normalize();
          u2.crossVectors(u1, tan);
          // Only as thick as it has to be where it lies on the road; away from it you should be able to see it from orbit.
          const fat = THICK + 4 * ease((Math.abs(pts[i].x) - 26) / 60) + 3 * ease((now[i].y - 60) / 200);
          for (let j = 0; j <= SIDES; j++) {
            const q = (j / SIDES) * Math.PI * 2;
            const cs = Math.cos(q);
            const sn = Math.sin(q);
            const v = i * (SIDES + 1) + j;
            const nx = u1.x * cs + u2.x * sn;
            const ny = u1.y * cs + u2.y * sn;
            const nz = u1.z * cs + u2.z * sn;
            pos.setXYZ(v, now[i].x + nx * fat, now[i].y + ny * fat, now[i].z + nz * fat);
            nor.setXYZ(v, nx, ny, nz);
          }
        }
        pos.needsUpdate = nor.needsUpdate = true;
      }
      const w = Math.max(0, t + 6.5);
      hub.position.set(-170 + w * 5, 470 - w * 22 - w * w * 2.2, -720 + w * 10);
      hub.scale.setScalar(1.35);
      hub.rotation.set(0.5 + w * 0.05, w * 0.03, 0.45 + w * 0.07);
      if (t > -6.5 && c.chance(9)) {
        const p = hub.position;
        c.fire(p.x + (Math.random() - 0.5) * 80, p.y, p.z, 26, 20);
        if (Math.random() < 0.3) c.blast(p.x + (Math.random() - 0.5) * 90, p.y + (Math.random() - 0.5) * 60, p.z + 40, 24, '#ffa060', 0.6);
      }
      // Lightning crawls down it: it's still got the station's power in it.
      if (t > -5 && t < 6 && c.chance(20)) {
        const i = Math.floor(Math.random() * (SEG - 8));
        const p = now[i];
        const q = now[i + 6];
        c.bolt([p.x, p.y + 2, p.z], [q.x, q.y + 2, q.z], 1.8, 0.8, 1.3, 2.4);
      }
      if (c.pass(-0.35)) {
        c.blast(0, 1, 0, 9, '#9fe0ff');
        c.sparks(0, 1, 0, 60, 70, [1.4, 1.8, 2.6]);
        c.dust(0, 0, 0, 14, 6, '#8a8a92');
        c.kick(1.2);
      }
      if (c.pass(0.3)) {
        c.blast(26, 5, -195, 10, '#9fe0ff');
        c.sparks(0, 4, -195, 50, 50, [1.4, 1.8, 2.6]);
        c.kick(0.7);
      }
      if (t > -0.3 && t < 5 && c.chance(26)) c.sparks((Math.random() - 0.5) * 36, 1.6, Math.random() < 0.5 ? 0 : -195, 4, 18, [2.2, 1.5, 0.7]);
    },
  };
};
const _x = new THREE.Vector3(1, 0, 0);
