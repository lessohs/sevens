// The Emberglass Waste's set pieces: the thing in the lava standing up, the last dreadnought coming down, and a piece
// of the moon.

import * as THREE from 'three';
import { newFrame } from '../../core/track.ts';
import { BEAM } from '../fx.ts';
import { Kit, type Look } from '../kit.ts';
import { clamp01, ease, rnd, type Maker } from './set.ts';

const ROCK: Look = { c: '#4a332c', rough: 0.9, pat: 'rock' };
const ROCK2: Look = { c: '#2c211f', rough: 0.85, pat: 'rock' };
const LIT = (c: string, g = 4): Look => ({ c, glow: g, rough: 0.4 });
const LAVA = LIT('#ff6a1a', 5);
const HULL: Look = { c: '#6f747c', rough: 0.5, metal: 0.65, pat: 'panel' };
const DARK: Look = { c: '#25262c', rough: 0.55, metal: 0.55, pat: 'panel' };
const TRIM: Look = { c: '#8a2c1c', rough: 0.5, metal: 0.3, pat: 'panel' };

/** Broken stone packed round a bone, with fire in the gaps. */
function stone(k: Kit, r: () => number, len: number, w0: number, w1: number, n: number) {
  k.loft([{ z: 0, w: w0 * 0.72, h: w0 * 0.72 }, { z: len * 0.5, w: (w0 + w1) * 0.36, h: (w0 + w1) * 0.36 }, { z: len, w: w1 * 0.72, h: w1 * 0.72 }], LAVA, { seg: 12 });
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const w = w0 + (w1 - w0) * u;
    const a = i * 2.4 + r();
    k.box(w * (0.8 + r() * 0.5), w * (0.5 + r() * 0.4), (len / n) * (2.2 + r() * 1.6), i % 3 ? ROCK : ROCK2, Math.cos(a) * w * 0.72, Math.sin(a) * w * 0.72, u * len, { b: w * 0.12, rz: a - Math.PI / 2, rx: (r() - 0.5) * 0.3 });
  }
}

export const colossus: Maker = (o) => {
  const mat = o.mats.uber({ rock: 26, rim: 0.7, env: 0.5, key2: 0.34, haze: 0.45, key: 'colossus', frag: 'if (vMat.z > 0.) { float cr = fbm3(vObj * .16 + vec3(0., -uTime * .3, 0.)); totalEmissiveRadiance = mix(vec3(1.2, .12, .01), vec3(7., 2.6, .5), smoothstep(.3, .7, cr)); }' });
  const r = rnd(131);
  const mk = (f: (k: Kit) => void, parent: THREE.Object3D) => {
    const k = new Kit();
    f(k);
    const m = new THREE.Mesh(k.build(), mat);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const body = new THREE.Group();
  o.group.add(body);
  mk((k) => {
    // Chest and shoulders: slabs over a furnace, ribs of old ship through him, a mountain on his back.
    k.loft([{ z: 0, w: 26, h: 19 }, { z: 26, w: 31, h: 22 }, { z: 58, w: 46, h: 27 }, { z: 78, w: 37, h: 22 }, { z: 88, w: 16, h: 14 }], LAVA, { seg: 20, rx: -Math.PI / 2 });
    for (let i = 0; i < 74; i++) {
      const u = r();
      const a = r() * 6.283;
      const w = 28 + 22 * Math.sin(Math.min(1, u * 1.15) * 2.2);
      const s = 9 + r() * 13;
      k.box(s, s * (0.7 + r() * 0.7), s * 0.6, i % 3 ? ROCK : ROCK2, Math.cos(a) * w, u * 84, Math.sin(a) * w * 0.6, { b: s * 0.1, ry: Math.PI / 2 - a, rx: (r() - 0.5) * 0.4, rz: (r() - 0.5) * 0.5 });
    }
    k.both(() => {
      for (let i = 0; i < 9; i++) { const s = 13 + r() * 12; k.box(s, s * 0.8, s, i % 2 ? ROCK : ROCK2, 50 + (r() - 0.5) * 18, 70 + (r() - 0.5) * 18, (r() - 0.5) * 24, { b: 2, rx: r(), rz: r() }); }
      for (let i = 0; i < 6; i++) k.cyl(4 - i * 0.4, 0.4, 24 + r() * 24, ROCK2, 14 + i * 9, 88 - i * 1.4, 18, { seg: 6, rx: 0.5 + r() * 0.3, rz: -0.16 * i });
    });
    for (let i = 0; i < 5; i++) k.tube([[-34 + i * 15, 30, -24], [-30 + i * 14, 52, -31], [-24 + i * 11, 74, -26]], 1.7, HULL, { side: 6, seg: 10 });
  }, body);
  const head = new THREE.Group();
  head.position.set(0, 92, -10);
  body.add(head);
  mk((k) => {
    k.ball(12.5, LAVA, 0, 6, 0, { seg: 14 });
    for (let i = 0; i < 26; i++) { const a = r() * 6.283; const y = -4 + r() * 22; const w = 13 * Math.sqrt(Math.max(0.1, 1 - Math.pow((y - 6) / 15, 2))); if (Math.sin(a) < -0.5 && y > 1 && y < 13) continue; const s = 5 + r() * 7; k.box(s, s, s * 0.7, i % 2 ? ROCK : ROCK2, Math.cos(a) * w, y, Math.sin(a) * w, { b: 0.9, ry: Math.PI / 2 - a, rx: r() * 0.4 }); }
    // A brow, a jaw, and two holes with the inside of a volcano behind them.
    k.box(28, 6, 9, ROCK2, 0, 14, -11, { b: 1.4, rx: 0.25 });
    k.box(22, 8, 12, ROCK, 0, -6, -10, { b: 2, tx: 1.2 });
    k.both(() => {
      k.box(6.4, 3, 1.6, LIT('#ffd87a', 9), 6.2, 8.6, -13.6, { b: 0.6, rz: 0.24 });
      k.tube([[10, 14, 0], [24, 24, 4], [30, 40, -4], [24, 54, -14]], (u) => 5 * (1 - u * 0.9), ROCK2, { side: 7, seg: 14 });
      for (let i = 0; i < 5; i++) k.cyl(1.1, 0.1, 5, ROCK2, 2 + i * 2, -1.6, -15, { seg: 5, rx: Math.PI });
    });
  }, head);
  // Arms, built along z from the joint so they can be pointed.
  const U = 62;
  const F = 74;
  const arm = () => {
    const a = new THREE.Group();
    const b = new THREE.Group();
    body.add(a, b);
    mk((k) => stone(k, r, U, 16, 13, 22), a);
    mk((k) => {
      stone(k, r, F - 14, 14, 17, 24);
      k.ball(10.5, LAVA, 0, 0, F - 4, { seg: 12 });
      for (let i = 0; i < 46; i++) { const q = r() * 6.283; const w = r() * 3.14; k.box(9, 9, 7, i % 2 ? ROCK : ROCK2, Math.cos(q) * Math.sin(w) * 11.5, Math.sin(q) * Math.sin(w) * 11.5, F - 4 + Math.cos(w) * 11.5, { b: 1.6, ry: q, rx: w }); }
    }, b);
    return { a, b };
  };
  const right = arm();
  const left = arm();
  const A = new THREE.Vector3();
  const T = new THREE.Vector3();
  const D = new THREE.Vector3();
  const E = new THREE.Vector3();
  const P = new THREE.Vector3();
  const zed = new THREE.Vector3(0, 0, 1);
  /** Two bones from the shoulder to a hand, elbow out toward `pole`. */
  const reach = (m: ReturnType<typeof arm>, sx: number, target: THREE.Vector3, px: number, py: number, pz: number) => {
    A.set(sx, 72, 0);
    D.subVectors(target, A);
    const d = Math.min(D.length(), U + F - 1);
    D.normalize();
    const along = (U * U - F * F + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, U * U - along * along));
    P.set(px, py, pz).addScaledVector(D, -(px * D.x + py * D.y + pz * D.z)).normalize();
    E.copy(A).addScaledVector(D, along).addScaledVector(P, out);
    m.a.position.copy(A);
    m.a.quaternion.setFromUnitVectors(zed, P.subVectors(E, A).normalize());
    m.b.position.copy(E);
    m.b.quaternion.setFromUnitVectors(zed, P.subVectors(target, E).normalize());
  };
  const inv = new THREE.Matrix4();
  const X = 112;
  return {
    own: [],
    look: (t, v) => !!v.set(X - 20, 40 + 70 * ease((t + 6) / 4), -40),
    update(c) {
      const { t } = c;
      const rise = ease(c.ramp(-6.8, -2.7));
      const down = ease(c.ramp(3.6, 8));
      body.visible = t > -6.9 && down < 1;
      const lean = 0.42 * ease(c.ramp(-0.75, 0)) * (1 - 0.75 * ease(c.ramp(1.4, 3.4)));
      body.position.set(X, -210 + 178 * rise - 190 * down, -84);
      body.scale.setScalar(1.32);
      body.rotation.set(0, 0.62 - lean * 0.5, lean + Math.sin(c.time * 0.9) * 0.02, 'YXZ');
      body.updateMatrixWorld(true);
      head.rotation.set(0.2 - 0.35 * ease(c.ramp(1.2, 2.2)), -0.25 + 0.2 * Math.sin(c.time * 0.7), 0);
      // The hand: out of the lava, up over his head, and down on the road at nought.
      inv.copy(body.matrix).invert();
      const lift = ease(c.ramp(-3.2, -0.9));
      const hit = Math.pow(c.ramp(-0.62, 0), 2.2);
      const off = ease(c.ramp(1.1, 3));
      T.set(X - 60, -40, -10).lerp(D.set(X - 40, 226, -40), lift).lerp(D.set(20, 12, 2), hit).lerp(D.set(X - 90, 60, -60), off).applyMatrix4(inv);
      reach(right, -46, T, -0.4, 0.4, 1);
      T.set(48 + 14 * Math.sin(c.time * 0.8), 6 + 30 * off + 40 * lift * (1 - hit), -40);
      reach(left, 46, T, 1, 0.2, 0.6);
      if (t > -7 && t < -2.4) {
        if (c.chance(16)) c.fire(X + (Math.random() - 0.5) * 120, -52, -44 + (Math.random() - 0.5) * 80, 16, 46);
        if (c.chance(14)) c.sparks(X + (Math.random() - 0.5) * 100, -46, -44, 8, 60, [3, 1, 0.2], 0.9);
      }
      if (c.pass(-6.6)) {
        c.blast(X, -40, -44, 40, '#ff7a2a', 1.2);
        c.dust(X, -40, -44, 60, 8, '#6a4a40');
        c.kick(0.5);
      }
      // Lava runs off him while he stands up.
      if (t > -5.6 && t < 2 && c.chance(22)) {
        const p = body.position;
        c.fire(p.x + (Math.random() - 0.5) * 90, p.y + 40 + Math.random() * 50, p.z - 20, 7, -26);
      }
      if (c.pass(-2.6)) {
        c.kick(0.5);
        c.flash(c.at(X, 60, -70), '#ff8a3a', 1800, 0.6);
      }
      if (c.pass(0)) {
        c.blast(9, 2, 0, 19, '#ff8a3a', 1.4);
        c.chunks(8, 1, 0, 30, 46, 2.2, [0.16, 0.1, 0.08]);
        c.sparks(8, 1, 0, 60, 70, [3, 1.2, 0.3], 0.7);
        c.dust(22, 0, 0, 22, 6, '#6e5046');
        c.kick(1.5);
      }
      if (t > 0 && t < 5) {
        // The road cracked all the way along: fire comes up through it.
        if (c.chance(18)) c.fire((Math.random() - 0.5) * 34, 0, -150 + (Math.random() - 0.5) * 6, 3.4, 14);
        if (c.chance(10)) c.fire(12 + Math.random() * 8, 1, Math.random() * -14, 5, 10);
      }
      if (c.pass(1.5)) c.kick(0.6);
      if (c.pass(3.8)) c.blast(X, -30, -44, 34, '#ff7a2a');
    },
  };
};

// ---------------------------------------------------------------------------------------------------- the ship

export const dreadnought: Maker = (o) => {
  const mat = o.mats.uber({ panel: 16, rock: 20, rim: 0.8, env: 0.9, key2: 0.2, haze: 0.45 });
  const r = rnd(271);
  // Two halves of one ship, each with its broken end at z = 0. She's drawn whole until her back goes.
  const deckhouse = (k: Kit, z: number, s: number) => {
    k.box(34 * s, 13, 44 * s, HULL, 0, 34, z, { b: 2, tx: 0.8, tz: 0.8 });
    k.box(24 * s, 15, 28 * s, DARK, 0, 47, z, { b: 2, tx: 0.7, tz: 0.7 });
    for (let i = 0; i < 4; i++) k.box(26 * s, 1, 0.8, LIT('#ffd9a0', 4), 0, 38 + i * 4.4, z - 20 * s + i * 2.2);
    k.box(46 * s, 4, 9, HULL, 0, 57, z, { b: 1 });
    k.cyl(1.4, 0.4, 44, DARK, 0, 76, z, { seg: 6 });
  };
  const guns = (k: Kit, z: number, up: number) => {
    k.cyl(10, 9, 8, HULL, 0, 30, z, { seg: 14 });
    k.box(14, 7, 17, DARK, 0, 36, z, { b: 1.4, tx: 0.8, tz: 0.8 });
    for (const x of [-4, 4]) k.cyl(1.5, 1.2, 32, HULL, x, 39, z - 20, { rx: -Math.PI / 2 + up, seg: 9 });
  };
  const wound = (k: Kit) => {
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283; k.box(4 + r() * 8, 2 + r() * 4, 5 + r() * 12, i % 3 ? DARK : HULL, Math.cos(a) * (36 + r() * 4), Math.sin(a) * (24 + r() * 3), (r() - 0.5) * 9, { b: 0.6, rz: a, rx: (r() - 0.5) * 0.8 }); }
    for (let y = -16; y <= 18; y += 8.5) { k.box(62, 1.2, 9, DARK, 0, y, 2, { b: 0.2 }); k.box(56, 0.5, 0.6, LIT('#ffb060', 5), 0, y - 1, -2.6); }
    for (let i = 0; i < 16; i++) k.box(3 + r() * 8, 2 + r() * 5, 3, LAVA, (r() - 0.5) * 60, (r() - 0.5) * 38, 3, { b: 0.5, rz: r() });
  };
  const bowK = new Kit();
  bowK.loft([{ z: -210, w: 3, h: 3, y: -6 }, { z: -190, w: 11, h: 11, y: -4, n: 2.2 }, { z: -130, w: 27, h: 20, y: 0, n: 2.8 }, { z: -60, w: 37, h: 25, n: 3.4 }, { z: 0, w: 39, h: 27, n: 3.6 }], HULL, { seg: 26 });
  bowK.loft([{ z: -204, w: 2, h: 2, y: -12 }, { z: -150, w: 12, h: 9, y: -18 }, { z: -40, w: 24, h: 12, y: -22 }, { z: 0, w: 26, h: 12, y: -22 }], TRIM, { seg: 16 });
  for (const z of [-140, -92, -44]) guns(bowK, z, 0.1);
  bowK.both(() => {
    for (let i = 0; i < 13; i++) bowK.box(1, 1.6, 8, LIT(i % 4 ? '#ffd9a0' : '#ff3a2a', 4), 36.6 - Math.max(0, i - 6) * 1.7, 4, -10 - i * 12.6);
    for (let i = 0; i < 9; i++) bowK.box(5, 9 + r() * 8, 13, i % 2 ? DARK : HULL, 36 - i * 1.2, -6 + r() * 12, -14 - i * 15, { b: 1 });
  });
  wound(bowK);
  const sternK = new Kit();
  sternK.loft([{ z: 0, w: 39, h: 27, n: 3.6 }, { z: 60, w: 40, h: 28, n: 3.6 }, { z: 140, w: 42, h: 30, n: 3.8 }, { z: 170, w: 36, h: 26, n: 3.4 }], HULL, { seg: 26 });
  sternK.loft([{ z: 0, w: 26, h: 12, y: -22 }, { z: 120, w: 27, h: 13, y: -23 }], TRIM, { seg: 16 });
  deckhouse(sternK, 62, 1.15);
  guns(sternK, 120, 0.4);
  sternK.both(() => {
    sternK.box(9, 26, 92, HULL, 47, 0, 104, { b: 2.4, tx: 0.8, tz: 0.8 });
    sternK.box(3, 46, 40, TRIM, 44, 34, 142, { b: 1, tz: 0.5, sz: 12, rz: -0.24 });
    for (let i = 0; i < 9; i++) sternK.box(1, 1.6, 8, LIT(i % 4 ? '#ffd9a0' : '#ff3a2a', 4), 40.6, 6, 8 + i * 9);
    for (const y of [-11, 12]) { sternK.cyl(12, 14.5, 20, DARK, 18, y, 178, { rx: Math.PI / 2, seg: 18, open: true }); sternK.cyl(10.6, 10.6, 1, LIT('#8fd8ff', 7), 18, y, 176, { rx: Math.PI / 2, seg: 18 }); }
  });
  // Her ribs run on past the break and over the road: that's what you go under.
  for (let i = 0; i < 6; i++) sternK.ring(37, 1.7, i % 2 ? DARK : TRIM, 0, 0, -6 - i * 7.4, { seg: 26, side: 6, arc: Math.PI * (0.98 - i * 0.05), rz: 0.05 + i * 0.05 });
  for (const a of [0.5, 1.1, 1.6, 2.2, 2.7]) sternK.box(1.8, 1.8, 40, TRIM, Math.cos(a) * 37, Math.sin(a) * 37, -20, { b: 0.3 });
  wound(sternK);
  const ship = new THREE.Group();
  o.group.add(ship);
  const bow = new THREE.Mesh(bowK.build(), mat);
  const stern = new THREE.Mesh(sternK.build(), mat);
  bow.castShadow = stern.castShadow = true;
  ship.add(bow, stern);
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  // Her way down: over your head from behind, into the sand ahead of you, along beside the road, and across it.
  // Metres of road still to go, metres to the right of it, metres up, by when.
  const path = new THREE.CatmullRomCurve3([[2300, 60, 470], [1700, 56, 300], [1180, 62, 168], [820, 92, 74], [560, 112, 10], [350, 112, 2], [180, 98, 3], [66, 52, 7], [0, 0, 9]].map((q) => new THREE.Vector3(...(q as [number, number, number]))), false, 'centripetal');
  const KEYS: readonly [number, number][] = [[-8.5, 0], [-6.8, 0.27], [-5.3, 0.48], [-4.1, 0.64], [-3.2, 0.76], [-2.2, 0.865], [-1.2, 0.945], [-0.5, 0.985], [0, 1]];
  const when = (t: number) => {
    for (let i = 1; i < KEYS.length; i++) if (t < KEYS[i][0]) return KEYS[i - 1][1] + ((KEYS[i][1] - KEYS[i - 1][1]) * (t - KEYS[i - 1][0])) / (KEYS[i][0] - KEYS[i - 1][0]);
    return 1;
  };
  const world = o.group.matrix.clone().invert();
  const h0 = o.track.heading(o.s);
  const f = newFrame();
  const track = (d: number, x: number, y: number, out: THREE.Vector3) => {
    o.track.frame(o.s - d, f);
    const h = o.track.heading(o.s - d);
    return out.set(f.px + Math.cos(h) * x * o.side, f.py + y, f.pz + Math.sin(h) * x * o.side).applyMatrix4(world);
  };
  const local = (x: number, y: number, z: number) => w.set(x, y, z).applyMatrix4(ship.matrix);
  return {
    own: [],
    look: (_t, o2) => !!o2.copy(ship.position),
    update(c) {
      const { t } = c;
      const e = when(Math.max(-8.5, t));
      path.getPointAt(e, v);
      track(v.x, v.y, v.z, ship.position);
      path.getPointAt(Math.min(1, e + 0.012), w);
      const climb = e < 0.985 ? Math.atan2(w.z - v.z, Math.max(1, v.x - w.x)) : 0;
      // Nose along the road until she digs in, then she slews broadside.
      const slew = ease(c.ramp(-1.75, -0.05));
      const u = c.ramp(-8.5, 0);
      const yaw = -(o.track.heading(o.s - v.x) - h0) * o.side;
      ship.rotation.set(climb * (1 - slew), yaw * (1 - slew) + (Math.PI / 2) * slew, (0.2 * (1 - ease(c.ramp(-4.4, -3))) + 0.05 * Math.sin(c.time * 1.3)) * (1 - slew), 'YXZ');
      ship.updateMatrix();
      // Her back breaks as she comes across the road: the halves end up either side of it.
      const split = ease(c.ramp(-0.9, 0));
      bow.position.set(0, -2 * split, -23 * split);
      bow.rotation.set(-0.05 * split, 0.05 * split, 0.09 * split);
      stern.position.set(0, 0, 27 * split);
      stern.rotation.set(0.04 * split, -0.04 * split, -0.06 * split);
      const p = ship.position;
      if (c.pass(-5.9)) {
        // Three hundred metres of her go over, close enough to read the rivets.
        c.kick(1);
        c.flash(c.at(p.x, p.y - 60, p.z), '#ffb070', 1500, 0.9);
      }
      if (t > -7 && t < -4.4 && c.dt > 0) c.kick(c.dt * 2.2);
      if (t > -8.5 && t < -4.2) {
        // Burning all the way down.
        for (let i = 0; i < 2; i++) if (c.chance(34)) { local((Math.random() - 0.5) * 60, 10, 20 + Math.random() * 150); c.fire(w.x, w.y, w.z, 24, 10); }
        if (c.chance(20)) { local((Math.random() - 0.5) * 40, 20, 170); c.smoke(w.x, w.y, w.z, 34, 14, 0.1); }
        for (const x of [-18, 18]) for (const y of [-11, 12]) { local(x, y, 186); const a: [number, number, number] = [w.x, w.y, w.z]; local(x, y, 280 + 30 * Math.sin(c.time * 40 + x)); c.ray(a, [w.x, w.y, w.z], 11, 0.5, 1, 1.7, BEAM.bolt); }
      }
      if (c.pass(-7.4) || c.pass(-6) || c.pass(-5)) { local(20, 20, 60 - Math.random() * 120); c.blast(w.x, w.y, w.z, 34, '#ffa050', 0.8); c.kick(0.25); }
      if (c.pass(-4)) {
        c.blast(p.x, -14, p.z, 60, '#ffb070', 1.4);
        c.dust(p.x, -10, p.z, 80, 10, '#a8764e');
        c.kick(1);
      }
      if (t > -4 && t < 0.1) {
        // A bow wave of sand and sparks, thirty storeys of it.
        if (c.chance(30)) { local((Math.random() - 0.5) * 70, -20, -150 + Math.random() * 170); c.dust(w.x, -8, w.z, 34, 1, '#b07c50', 1.3); }
        if (c.chance(36)) { local((Math.random() < 0.5 ? -1 : 1) * 36, -14, -120 + Math.random() * 200); c.sparks(w.x, w.y, w.z, 5, 60, [2.6, 1.3, 0.4], 0.8); }
        if (c.chance(14)) { local((Math.random() - 0.5) * 60, 24, Math.random() * 150); c.fire(w.x, w.y, w.z, 20, 24); }
        if (c.dt > 0) c.kick(c.dt * 1.5 * (0.3 + 0.7 * u));
      }
      if (c.pass(-0.8)) {
        c.blast(p.x, 12, p.z, 34, '#ffc070', 1.3);
        c.kick(0.8);
      }
      if (c.pass(0)) {
        for (const x of [-34, 34]) c.blast(x, 6, 0, 20, '#ff9a50');
        for (const x of [-90, 90]) c.dust(x, -8, 10, 50, 5, '#a8764e');
        c.chunks(0, 16, 0, 26, 38, 2.2);
        c.kick(1.4);
      }
      if (t > 0 && t < 9) {
        if (c.chance(12)) c.fire((Math.random() < 0.5 ? -1 : 1) * (24 + Math.random() * 40), 10 + Math.random() * 20, (Math.random() - 0.5) * 60, 9, 18);
        if (c.chance(6)) c.smoke((Math.random() < 0.5 ? -1 : 1) * (30 + Math.random() * 90), 30, 0, 20, 24, 0.09);
        if (c.chance(18)) c.sparks((Math.random() < 0.5 ? -1 : 1) * 21, 14 + Math.random() * 16, (Math.random() - 0.5) * 50, 5, 14);
        if (c.chance(9)) c.bolt([-21, 20, Math.random() * 40 - 20], [21, 24, Math.random() * 40 - 20], 1.6, 0.8, 1.3, 2.2);
      }
    },
  };
};

// ---------------------------------------------------------------------------------------------------- the moon

export const moonstrike: Maker = (o) => {
  const mat = o.mats.uber({ rock: 60, rim: 0.9, env: 0.5, key2: 0.25, haze: 0.4, key: 'moonbit', uniforms: { uBurn: { value: 0 } }, frag: 'if (uBurn > .01) { float nv = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.); float fl = fbm3(vWP * .012 + uTime * .9); totalEmissiveRadiance += vec3(3.4, .95, .18) * uBurn * (pow(nv, 1.6) * 1.8 + smoothstep(.45, .75, fl) * .8); } if (vMat.z > 0.) { float cr = fbm3(vObj * .05 + uTime * .1); totalEmissiveRadiance = mix(vec3(2., .3, .04), vec3(5., 2., .5), smoothstep(.3, .65, cr)); }' });
  const r = rnd(77);
  // A bite of moon: craters on the old face, raw glowing rock where it broke, somebody's dome still on it.
  const g = new THREE.IcosahedronGeometry(120, 7);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  const pits = Array.from({ length: 22 }, () => ({ d: new THREE.Vector3(r() - 0.5, r() - 0.2, r() - 0.5).normalize(), w: 0.12 + r() * 0.3 }));
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let h = 1 + 0.05 * Math.sin(v.x * 9 + 1) * Math.cos(v.y * 8) + 0.03 * Math.sin(v.z * 21 + v.x * 13);
    for (const q of pits) {
      const a = Math.acos(Math.min(1, v.dot(q.d))) / q.w;
      if (a < 1.35) h += a < 1 ? -0.05 * (1 - a * a) * (q.w * 5) : 0.02 * (1.35 - a) * 3;
    }
    // The broken side is cut back flat and jagged.
    const cut = v.y < -0.12 ? 0.62 + 0.13 * Math.sin(v.x * 11) * Math.sin(v.z * 13 + 2) : 1;
    v.multiplyScalar(120 * h * (v.y < -0.12 ? Math.min(1, (cut * 0.5) / Math.max(0.3, -v.y)) : 1));
    p.setXYZ(i, v.x, v.y, v.z);
    col.fill(v.y < -14 ? 0.5 : 0.92, i * 3, i * 3 + 3);
  }
  g.computeVertexNormals();
  const k = new Kit();
  k.add(g, { c: '#a9a2b4', rough: 0.95, pat: 'rock' });
  k.at(0, 0, 0, () => k.ball(100, LAVA, 0, -16, 0, { seg: 26, sy: 0.62 }));
  for (let i = 0; i < 34; i++) { const a = r() * 6.283; const q = 40 + r() * 60; const s = 9 + r() * 22; k.box(s, s * 1.3, s, i % 3 ? ROCK2 : ROCK, Math.cos(a) * q, -66 - r() * 14, Math.sin(a) * q, { b: 2, rx: r() * 3, rz: r() * 3 }); }
  k.ball(13, { c: '#cfeaff', rough: 0.05, glow: 0.8 }, 50, 100, -30, { seg: 14, sy: 0.6 });
  for (let i = 0; i < 9; i++) k.box(5 + r() * 6, 8 + r() * 14, 5 + r() * 6, HULL, 50 + (r() - 0.5) * 50, 100, -30 + (r() - 0.5) * 50, { b: 0.7 });
  g.dispose();
  const moon = new THREE.Mesh(k.build(), mat);
  moon.castShadow = true;
  o.group.add(moon);
  const bits = new THREE.InstancedMesh((() => { const q = new Kit(); q.ball(1, ROCK, 0, 0, 0, { seg: 7 }); q.ball(0.94, LAVA, 0, -0.18, 0, { seg: 6 }); return q.build(); })(), mat, 22);
  bits.frustumCulled = false;
  bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  o.group.add(bits);
  const to = new THREE.Vector3(-345, 0, -330);
  // Right across the sky in front of you, from over one shoulder of the road to the far side of the other.
  const from = new THREE.Vector3(1150, 1350, -1250);
  const way = from.clone().sub(to);
  const LAND = -1.35;
  // The front of the shock: a wall of dust and light that runs out across the desert.
  const front = o.mats.uber({ transparent: true, side: THREE.DoubleSide, rim: 0, env: 0, key: 'front', uniforms: { uR: { value: 0 }, uA: { value: 0 } }, declV: 'varying float vY;', declF: 'varying float vY;', vert: 'vY = position.y; transformed.xz *= uR; transformed.y *= 14. + 40. * uA;', frag: 'float n = fbm2(vec2(atan(vObj.x, vObj.z) * 24., vY * 2.4 - uTime * 2.)); diffuseColor.a = uA * smoothstep(1., .1, vY) * smoothstep(.2, .7, n + .35 * (1. - vY)); diffuseColor.rgb = vec3(.5, .3, .26); totalEmissiveRadiance = vec3(3., 1., .3) * pow(1. - vY, 3.) * uA * n;' });
  front.depthWrite = false;
  const fg = new THREE.CylinderGeometry(1, 1, 1, 90, 6, true);
  fg.translate(0, 0.5, 0);
  fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(fg.getAttribute('position').count * 3).fill(1), 3));
  fg.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(fg.getAttribute('position').count * 4), 4));
  const ringM = new THREE.Mesh(fg, front);
  ringM.position.set(to.x, -44, to.z);
  ringM.frustumCulled = false;
  ringM.renderOrder = 7;
  o.group.add(ringM);
  const uf = front.userData.u as Record<string, { value: number }>;
  const burn = (mat.userData.u as Record<string, { value: number }>).uBurn;
  const m4 = new THREE.Matrix4();
  const qq = new THREE.Quaternion();
  const ee = new THREE.Euler();
  const s3 = new THREE.Vector3();
  const fly = Array.from({ length: 22 }, () => ({ x: (r() - 0.5) * 700, z: (r() - 0.35) * 760, h: 160 + r() * 330, s: 5 + r() * 15, t: 2 + r() * 2.6, a: r() * 6 }));
  return {
    own: ['low'],
    look: (t, q) => !!q.copy(t < LAND ? moon.position : to).setY(Math.max(40, Math.min(320, moon.position.y))),
    update(c) {
      const { t } = c;
      const u = clamp01((t + 8) / (8 + LAND));
      const h = Math.pow(1 - u, 0.8);
      moon.position.copy(to).addScaledVector(way, h);
      if (t > LAND) moon.position.y -= 34 * ease((t - LAND) / 0.6);
      moon.scale.setScalar(2.5);
      burn.value = t < LAND ? ease(Math.min(1, u * 1.6)) : Math.exp(-(t - LAND) * 1.1);
      moon.rotation.set(0.5 + (1 - u) * 2.2, (1 - u) * 1.5, 0.3 - (1 - u) * 1.1);
      const q = moon.position;
      if (t > -8 && t < LAND) {
        // It brings its own weather: a tail of fire half the sky long.
        const a = way;
        const l = 1 / a.length();
        for (let i = 1; i < 4; i++) c.ray([q.x + a.x * l * (500 + i * 330), q.y + a.y * l * (500 + i * 330), q.z + a.z * l * (500 + i * 330)], [q.x + a.x * l * 40, q.y + a.y * l * 40, q.z + a.z * l * 40], 330 - i * 90, 0.3 * u + 0.05, 0.09 * u + 0.02, 0.02, BEAM.bolt);
        for (let i = 0; i < 2; i++)
          if (c.chance(34)) {
            const back = 90 + Math.random() * 330;
            const w = 240 - back * 0.35;
            c.fire(q.x + a.x * l * back + (Math.random() - 0.5) * w, q.y + a.y * l * back + (Math.random() - 0.5) * w, q.z + a.z * l * back + (Math.random() - 0.5) * w, 95 - back * 0.13, 20);
          }
        if (c.chance(16)) c.smoke(q.x + a.x * l * 380, q.y + a.y * l * 380, q.z + a.z * l * 380, 110, 20, 0.16);
        c.flash(c.at(20, 80, -80), '#ff8a4a', 260 * u, 0.12);
        if (c.dt > 0) c.kick(c.dt * 1.2 * u * u);
      }
      const a = Math.max(0, t - LAND);
      if (c.pass(LAND)) {
        c.blast(to.x, 0, to.z, 130, '#ffb060', 1.6);
        c.dust(to.x, 0, to.z, 190, 12, '#8a5c4c', 1.4);
        c.flash(c.at(-60, 60, -120), '#ffd0a0', 4200, 0.8);
        c.chunks(to.x, 20, to.z, 26, 170, 7, [0.3, 0.2, 0.2]);
        c.sparks(to.x, 20, to.z, 40, 260, [3, 1.3, 0.4], 2.2);
        c.shockAt(c.at(to.x, 20, to.z), 0.9);
        c.kick(1.4);
      }
      // The front reaches the road exactly as the clock says nought.
      uf.uR.value = 170 + a * 150;
      uf.uA.value = t > LAND ? Math.exp(-a * 0.42) * clamp01(a * 5) : 0;
      ringM.visible = t > LAND && a < 6;
      bits.visible = t > LAND - 0.1 && a < 6;
      if (bits.visible) {
        fly.forEach((b, i) => {
          const e = Math.min(1, a / b.t);
          m4.compose(s3.set(to.x + (b.x - to.x) * e, -30 + b.h * 4 * e * (1 - e) - (e >= 1 ? 40 : 0), to.z + (b.z - to.z) * e), qq.setFromEuler(ee.set(a * 2 + b.a, a, a * 1.4)), _one.setScalar(Math.abs(b.x) < 60 ? 0.001 : b.s));
          bits.setMatrixAt(i, m4);
          if (e < 1 && i % 3 === 0 && c.chance(16)) c.smoke(s3.x, s3.y, s3.z, b.s * 1.2, 4, 0.12);
          if (Math.abs(b.x) > 60 && c.pass(LAND + b.t)) c.blast(b.x, -20, b.z, b.s * 1.6, '#ff9a50', 0.7);
        });
        bits.instanceMatrix.needsUpdate = true;
      }
      if (t > LAND && a < 9) {
// What it threw up is still going up: a column of fire and ground with the light in it.
        if (c.chance(26 * Math.exp(-a * 0.5))) {
          const y = Math.random();
          c.fire(to.x + (Math.random() - 0.5) * (90 + y * 120), 60 + y * 330, to.z + (Math.random() - 0.5) * 120, 62 + y * 40, 90);
        }
        if (c.chance(10)) c.smoke(to.x + (Math.random() - 0.5) * 160, 150 + Math.random() * 300, to.z, 90, 60, 0.12);
        if (c.chance(14)) c.fire(to.x + (Math.random() - 0.5) * 260, 0, to.z + (Math.random() - 0.5) * 260, 46, 70);
      }
      if (c.pass(0)) {
        c.kick(1.3);
        for (const x of [-20, 20]) c.dust(x, 0, 0, 20, 4, '#8a5c4c');
      }
      if (c.pass(1.05)) c.kick(0.6);
    },
  };
};
const _one = new THREE.Vector3(1, 1, 1);
