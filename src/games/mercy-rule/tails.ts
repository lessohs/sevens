// Loose cloth: coat skirts, a stole, sash ends, a scarf. Each hangs on chains of joints (built in art/gear.py, named
// tail_<set><chain>_<link>) that fall, swing, catch the air and slide over the body. Only for show: the rules never see it.

import * as THREE from 'three';
import type { Model } from './model.ts';
import type { FighterId } from './roster.ts';

/** The body as the cloth feels it: joint, height above it, how far forward its middle is, half width, half depth. */
const TRUNK: Record<FighterId, [string, number, number, number, number][]> = {
  anvil: [['pelvis', 0.02, 0.022, 0.2, 0.148], ['spine_02', 0, 0.066, 0.188, 0.138], ['spine_03', 0.12, 0.072, 0.262, 0.181], ['spine_03', 0.25, 0.069, 0.251, 0.174]],
  nightjar: [['pelvis', 0.02, -0.004, 0.17, 0.115], ['spine_02', 0, 0.047, 0.144, 0.1], ['spine_03', 0.12, 0.036, 0.167, 0.123], ['spine_03', 0.25, 0.004, 0.172, 0.093]],
  cormac: [['pelvis', 0.02, 0.022, 0.191, 0.138], ['spine_02', 0, 0.058, 0.17, 0.127], ['spine_03', 0.12, 0.068, 0.217, 0.15], ['spine_03', 0.25, 0.059, 0.212, 0.141]],
  blackout: [['pelvis', 0.02, 0.014, 0.17, 0.124], ['spine_02', 0, 0.055, 0.153, 0.111], ['spine_03', 0.12, 0.061, 0.197, 0.132], ['spine_03', 0.25, 0.041, 0.202, 0.118]],
};
const LEG: Record<FighterId, [number, number]> = { anvil: [0.125, 0.09], nightjar: [0.092, 0.062], cormac: [0.108, 0.082], blackout: [0.108, 0.082] };
/** How much each set keeps its shape, how heavy the air is on it, and how much it flutters. */
const FEEL: Record<string, { hold: number; air: number; flutter: number }> = {
  coat: { hold: 16, air: 2.2, flutter: 1.1 }, apron: { hold: 22, air: 1.2, flutter: 0.4 }, stolel: { hold: 5, air: 1.5, flutter: 0.8 }, stoler: { hold: 5, air: 1.5, flutter: 0.8 },
  sash: { hold: 3, air: 2.4, flutter: 1.8 }, band: { hold: 2, air: 2.6, flutter: 1.6 }, scarf: { hold: 1.6, air: 2.7, flutter: 2.4 },
};
interface Chain { bones: THREE.Bone[]; rest: THREE.Vector3[]; len: number[]; p: THREE.Vector3[]; o: THREE.Vector3[]; feel: (typeof FEEL)[string]; next: Chain | null; gap: number[]; seed: number }

const V = () => new THREE.Vector3();
const a = V(), b = V(), c = V(), d = V(), root = V(), q = new THREE.Quaternion(), r = new THREE.Quaternion(), t = new THREE.Quaternion(), s = V();
const STEP = 1 / 120;

export class Tails {
  private chains: Chain[] = [];
  private left = 0;
  private time = Math.random() * 50;
  private trunk: { bone: THREE.Bone; y: number; z: number; w: number; d: number; at: THREE.Vector3; q: THREE.Quaternion }[];
  private legs: [THREE.Vector3, THREE.Vector3, number][] = [];

  constructor(private model: Model) {
    const sets = new Map<string, Chain[]>(), { bones, rest } = model;
    for (const n of Object.keys(bones)) {
      const m = /^tail_([a-z]+)(\d+)_0$/.exec(n);
      if (!m) continue;
      const ch: Chain = { bones: [], rest: [], len: [], p: [], o: [], feel: FEEL[m[1]] ?? FEEL.sash, next: null, gap: [], seed: Math.random() * 9 }, at: THREE.Vector3[] = [];
      for (let i = 0; bones[`tail_${m[1]}${m[2]}_${i}`]; i++) { ch.bones.push(bones[`tail_${m[1]}${m[2]}_${i}`]); at.push(rest[`tail_${m[1]}${m[2]}_${i}`]); }
      const k = at.length;
      at.push(at[k - 1].clone().multiplyScalar(2).sub(at[k - 2]));
      for (let i = 0; i < k; i++) { ch.rest.push(at[i + 1].clone().sub(at[i])); ch.len.push(ch.rest[i].length()); }
      for (const p of at) { ch.p.push(p.clone()); ch.o.push(p.clone()); }
      const set = sets.get(m[1]) ?? sets.set(m[1], []).get(m[1])!;
      set[+m[2]] = ch;
      this.chains.push(ch);
    }
    // A sheet: neighbouring chains hold on to each other.
    for (const n of ['coat', 'apron']) sets.get(n)?.forEach((x, i, all) => { const y = all[i + 1]; if (y) { x.next = y; x.gap = x.p.map((p, k) => p.distanceTo(y.p[k])); } });
    this.trunk = TRUNK[model.id].map(([n, y, z, w, dep]) => ({ bone: bones[n], y, z, w, d: dep, at: V(), q: new THREE.Quaternion() }));
  }
  get any() { return this.chains.length > 0; }

  /** `dt` 0 holds everything still (a hit freezes the picture). `push` is the wind of a blow, in the world. */
  update(dt: number, push?: THREE.Vector3) {
    if (!this.chains.length) return;
    const { bones, id } = this.model, [thigh, calf] = LEG[id];
    for (const e of this.trunk) { e.bone.matrixWorld.decompose(e.at, e.q, s); e.at.add(a.set(0, e.y, e.z).applyQuaternion(e.q)); e.q.invert(); }
    this.legs.length = 0;
    for (const k of 'lr') {
      const h = V().setFromMatrixPosition(bones['thigh_' + k].matrixWorld), n = V().setFromMatrixPosition(bones['calf_' + k].matrixWorld), f = V().setFromMatrixPosition(bones['foot_' + k].matrixWorld);
      this.legs.push([h, n, thigh], [n, f, calf]);
    }
    this.left = Math.min(this.left + dt, 0.1);
    const n = Math.floor(this.left / STEP);
    this.left -= n * STEP;
    this.time += dt;
    for (const ch of this.chains) {
      // Where it's tied on. A cut or a teleport puts the whole thing back where it hangs.
      root.copy(ch.bones[0].position).applyMatrix4(ch.bones[0].parent!.matrixWorld);
      if (root.distanceToSquared(ch.p[0]) > 0.35) { a.copy(root).sub(ch.p[0]); for (let i = 0; i < ch.p.length; i++) { ch.p[i].add(a); ch.o[i].copy(ch.p[i]); } }
      ch.o[0].copy(ch.p[0]); ch.p[0].copy(root);
    }
    for (let k = 0; k < n; k++) {
      for (const ch of this.chains) this.fall(ch, push);
      for (let it = 0; it < 3; it++) {
        for (const ch of this.chains) {
          for (let i = 1; i < ch.p.length; i++) {
            const u = ch.p[i - 1], w = ch.p[i], l = a.copy(w).sub(u).length() || 1e-4, e = (l - ch.len[i - 1]) / l;
            if (i === 1) w.addScaledVector(a, -e); else { u.addScaledVector(a, e * 0.42); w.addScaledVector(a, -e * 0.58); }
          }
          if (ch.next) for (let i = 1; i < ch.p.length; i++) {
            const u = ch.p[i], w = ch.next.p[i], l = a.copy(w).sub(u).length() || 1e-4, g = ch.gap[i], e = l > g * 1.12 ? l - g * 1.12 : l < g * 0.55 ? l - g * 0.55 : 0;
            if (e) { u.addScaledVector(a, (e / l) * 0.35); w.addScaledVector(a, (-e / l) * 0.35); }
          }
        }
        for (const ch of this.chains) for (let i = 1; i < ch.p.length; i++) this.outside(ch.p[i], ch.o[i], i);
      }
    }
    // Turn each joint so its link points at the next bead.
    for (const ch of this.chains) {
      ch.bones[0].parent!.matrixWorld.decompose(a, q, s);
      for (let i = 0; i < ch.bones.length; i++) {
        b.copy(ch.rest[i]).applyQuaternion(q).normalize();
        c.copy(ch.p[i + 1]).sub(ch.p[i]).normalize();
        r.setFromUnitVectors(b, c).multiply(q);
        ch.bones[i].quaternion.copy(t.copy(q).invert().multiply(r));
        q.copy(r);
      }
      ch.bones[0].updateMatrixWorld(true);
    }
  }

  private fall(ch: Chain, push?: THREE.Vector3) {
    const { hold, air, flutter } = ch.feel, k = ch.p.length;
    ch.bones[0].parent!.matrixWorld.decompose(a, q, s);
    d.copy(ch.p[0]);
    for (let i = 1; i < k; i++) {
      const p = ch.p[i], o = ch.o[i], w = i / (k - 1);
      d.add(b.copy(ch.rest[i - 1]).applyQuaternion(q)); // where it would hang if it were stiff
      a.copy(p).sub(o).multiplyScalar(Math.exp(-air * STEP)).clampLength(0, 9 * STEP);
      o.copy(p); p.add(a);
      const g = STEP * STEP, gust = Math.sin(this.time * 1.9 + ch.seed + w * 2.4) * Math.sin(this.time * 0.77 + ch.seed * 2) + 0.35 * Math.sin(this.time * 6.1 + ch.seed * 3 + w * 5);
      p.y -= 9.8 * g;
      p.addScaledVector(b.copy(d).sub(p), Math.min(0.5, hold * 9 * (1 - w * 0.72) * g));
      p.x += gust * flutter * w * g * 1.6; p.z += Math.cos(this.time * 1.3 + ch.seed + w * 2) * flutter * w * g * 1.6;
      if (push) p.addScaledVector(push, g * w);
    }
  }

  private outside(p: THREE.Vector3, o: THREE.Vector3, i: number) {
    for (const e of this.trunk) {
      a.copy(p).sub(e.at).applyQuaternion(e.q);
      if (Math.abs(a.y) > 0.1) continue;
      const x = a.x / e.w, z = a.z / e.d, m = Math.sqrt(x * x + z * z);
      if (m >= 1 || m < 1e-3) continue;
      a.x /= m; a.z /= m;
      p.copy(a.applyQuaternion(t.copy(e.q).invert())).add(e.at);
      o.lerp(p, 0.12);
    }
    if (i > 0) for (const [u, w, rad] of this.legs) {
      b.copy(w).sub(u);
      const k = Math.min(1, Math.max(0, a.copy(p).sub(u).dot(b) / b.lengthSq()));
      a.copy(p).sub(u).addScaledVector(b, -k);
      const l = a.length();
      if (l < rad && l > 1e-4) { p.addScaledVector(a, rad / l - 1); o.lerp(p, 0.12); }
    }
    if (p.y < 0.012) { p.y = 0.012; o.lerp(p, 0.3); }
  }
}
