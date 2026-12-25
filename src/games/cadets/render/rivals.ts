// The class, drawn. All seven craft are one mesh with one bone each, so the whole field is a single draw call however
// many of them are in shot; their engines, wingtip vapour and the hole they leave in the air for you to tuck into are
// ribbons in the same batch as the tracer.

import * as THREE from 'three';
import { clamp, damp, smooth } from '../core/math.ts';
import { RACE, type Rival } from '../core/rivals.ts';
import { RIVALS } from '../core/roster.ts';
import type { Run } from '../core/run.ts';
import { newFrame } from '../core/track.ts';
import { craftShape } from './craft.ts';
import { trackMatrix } from './field.ts';
import { BEAM, FX, type Beams, type Particles } from './fx.ts';
import { Kit } from './kit.ts';
import type { Materials } from './materials.ts';
import type { Tier } from './post.ts';

/** How finely the craft are cut at each graphics level: they're rarely nearer than ten metres. */
const FINE: Record<Tier, number> = { low: 0.36, medium: 0.5, high: 0.62, ultra: 0.8 };
/** Parts too small to make out from there are left off: bolts, fan blades, lamps. */
const LEAST: Record<Tier, number> = { low: 0.75, medium: 0.5, high: 0.3, ultra: 0 };
/** Metres away at which they're not worth drawing. */
const FAR = 620;
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

interface Look { jets: { p: THREE.Vector3; r: number }[]; tips: THREE.Vector3[]; glow: THREE.Color; roll: number; yaw: number }

export class RivalsView {
  readonly mesh: THREE.SkinnedMesh;
  readonly glow = RIVALS.map((r) => new THREE.Color(r.tag));
  private bones: THREE.Bone[] = [];
  private looks: Look[] = [];
  private f = newFrame();
  private m = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private e = new THREE.Euler();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private v = new THREE.Vector3();
  private eye = new THREE.Vector3();

  constructor(mats: Materials, tier: Tier) {
    const k = new Kit();
    k.fine = FINE[tier];
    k.least = LEAST[tier];
    RIVALS.forEach((who, i) => {
      k.lock = i;
      k.coat = { paintA: new THREE.Color(who.a), paintB: new THREE.Color(who.b), glow: new THREE.Color(who.glow), metal: 0.15 };
      const sh = craftShape(who.craft, k);
      // Fewer flames than engines: from behind you read two, or one big one.
      const jets = sh.jets.slice().sort((p, q) => q.r - p.r).slice(0, 2);
      this.looks.push({ jets, tips: sh.tips.slice(0, 2), glow: new THREE.Color(who.glow), roll: 0, yaw: 0 });
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      b.matrixWorldAutoUpdate = false;
      this.bones.push(b);
    });
    const mat = mats.uber({ panel: 4.4, rim: 1.5, env: 1.3, key2: 0.42, key: 'rivals' });
    this.mesh = new THREE.SkinnedMesh(k.build(true), mat);
    this.mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
  }

  reset() {
    for (const l of this.looks) l.roll = l.yaw = 0;
  }

  sync(run: Run, dt: number, time: number, B: Beams, P: Particles, eye: THREE.Vector3) {
    this.eye.copy(eye);
    const field = run.field;
    this.mesh.visible = !!field;
    if (!field) return;
    for (const q of field.rivals) this.one(run, q, dt, time, B, P);
    // The slipstream you're in, or could be in.
    const near = field.drafting >= 0 ? field.rivals[field.drafting] : field.front >= 0 ? field.rivals[field.front] : null;
    if (near && near.state === 'race' && run.state === 'go') this.wake(run, near, field.drafting >= 0 ? 0.55 + field.draft * 0.9 : 0.3, B);
  }

  private spot(run: Run, s: number, x: number, y: number, o: THREE.Vector3): THREE.Vector3 {
    const f = run.track.frame(s, this.f);
    return o.set(f.px + f.rx * x + f.ux * y, f.py + f.ry * x + f.uy * y, f.pz + f.rz * x + f.uz * y);
  }

  private one(run: Run, q: Rival, dt: number, time: number, B: Beams, P: Particles) {
    const b = this.bones[q.i];
    const d = q.s - run.s;
    if (d > FAR || d < -60 || q.s > run.track.length + 560) {
      b.matrixWorld.copy(HIDE);
      return;
    }
    const L = this.looks[q.i];
    trackMatrix(run.track, q.s, q.x, q.y, this.m, this.f);
    const spin = q.state === 'spin' ? 1 - q.spinT / RACE.spin : 0;
    // Round twice and a wobble, like something that has lost an argument.
    L.yaw = q.state === 'spin' ? -q.spinDir * (1 - Math.pow(1 - spin, 2)) * Math.PI * 4 : damp(L.yaw % (Math.PI * 2), 0, 9, dt);
    L.roll = q.state === 'spin' ? Math.sin(spin * 9) * 0.55 * (1 - spin) : damp(L.roll, 0, 7, dt);
    const pitch = q.air ? clamp(q.vy * 0.012, -0.4, 0.3) : q.boosting ? 0.04 : 0;
    this.r.makeRotationFromEuler(this.e.set(pitch, L.yaw - clamp(q.vx * 0.006, -0.35, 0.35), -q.bank + L.roll, 'YXZ'));
    this.m.multiply(this.r);
    // A touch larger with distance, so a craft two seconds up the road is still a craft; gone when it's in the lens.
    const eye = this.a.setFromMatrixPosition(this.m).distanceTo(this.eye);
    const size = (1 + clamp((d - 20) / 140, 0, 0.75)) * smooth((eye - 6) / 4);
    this.m.multiply(this.r.makeScale(size, size, size));
    b.matrixWorld.copy(this.m);

    if (d > 420) return;
    // Engines.
    const g = L.glow;
    const hot = q.state === 'spin' ? 0.25 : q.boosting ? 1.5 : 0.85;
    for (const j of L.jets) {
      this.a.copy(j.p).applyMatrix4(this.m);
      this.b.set(j.p.x, j.p.y, j.p.z + (q.boosting ? 7.5 : 4.2) * (0.9 + 0.1 * Math.sin(time * 70 + q.i))).applyMatrix4(this.m);
      B.add(BEAM.bolt, this.b.x, this.b.y, this.b.z, this.a.x, this.a.y, this.a.z, j.r * (q.boosting ? 2.6 : 2.0), g.r * hot, g.g * hot, g.b * hot);
      if (d > 60) B.add(BEAM.orb, this.a.x, this.a.y, this.a.z, 0, 0, 0, 0.7 + d * 0.006, g.r * hot * 0.5, g.g * hot * 0.5, g.b * hot * 0.5);
    }
    // A ribbon of their colour laid along the road behind them: how you find somebody, and how you see the line they took.
    if (q.state === 'race' && d > 4 && d < 260 && q.v > 60) {
      const k = (q.boosting ? 0.75 : 0.36) * clamp((d - 4) / 18, 0, 1);
      for (let i = 0; i < 2; i++) {
        const back = (n: number, o: THREE.Vector3) => this.spot(run, q.s - 5 - n * (q.boosting ? 22 : 13), q.x - q.vx * n * 0.085, q.y + 0.25, o);
        back(i, this.a);
        back(i + 1, this.b);
        const e = k * (1 - i * 0.45);
        B.add(BEAM.trail, this.b.x, this.b.y, this.b.z, this.a.x, this.a.y, this.a.z, 0.62, g.r * e, g.g * e, g.b * e);
      }
    }
    // Vapour off the wingtips when they lean on it.
    const lean = clamp(Math.abs(q.bank) * 2.2 + (q.boosting ? 0.35 : 0), 0, 1);
    if (lean > 0.15 && d < 170 && q.state === 'race')
      for (const t of L.tips) {
        this.a.copy(t).applyMatrix4(this.m);
        this.spot(run, q.s - 16, q.x - q.vx * 0.08 + t.x, q.y + t.y, this.b);
        B.add(BEAM.bolt, this.b.x, this.b.y, this.b.z, this.a.x, this.a.y, this.a.z, 0.13, g.r * lean * 0.6, g.g * lean * 0.6, g.b * lean * 0.6);
      }
    if (q.state !== 'spin' || dt <= 0) return;
    const f = run.track.frame(q.s, this.f);
    this.v.set(f.tx, f.ty, f.tz).multiplyScalar(q.v * 0.8);
    this.spot(run, q.s, q.x, q.y, this.a);
    const R = () => Math.random() * 2 - 1;
    P.add(FX.smoke, this.a.x + R(), this.a.y + 0.4, this.a.z + R(), this.v.x * 0.7, this.v.y + 5, this.v.z * 0.7, 0.8, 1.1, 3.6, 0.5, 0.5, 0.56, 1);
    for (let i = 0; i < 2; i++) P.add(FX.spark, this.a.x + R() * 2, this.a.y - 0.4, this.a.z + R() * 2, this.v.x + R() * 26, this.v.y + 6 + Math.random() * 12, this.v.z + R() * 26, 0.45, 0.2, 0.05, 1.9, 1.0, 0.4, 1);
  }

  /** Air streaming back off them: pale lines at the height of your wings, brighter as you soak it up. */
  private wake(run: Run, q: Rival, k: number, B: Beams) {
    const d = q.s - run.s;
    // It stops at your nose: lines running under the camera read as scratches.
    if (d < 14 || d > 130) return;
    const far = clamp((130 - d) / 40, 0, 1) * clamp((d - 14) / 10, 0, 1) * k;
    const long = Math.min(RACE.draftFar, d - 10);
    const n = 3;
    for (let i = 0; i < n; i++) {
      const s0 = q.s - 5 - (long / n) * i;
      const s1 = q.s - 5 - (long / n) * (i + 1);
      const w = 2.6 + i * 0.25;
      const lag = 0.12;
      this.spot(run, s0, q.x - q.vx * lag * (i / n), 1.7, this.a);
      this.spot(run, s1, q.x - q.vx * lag * ((i + 1) / n), 1.7, this.b);
      B.add(BEAM.wake, this.a.x, this.a.y, this.a.z, this.b.x, this.b.y, this.b.z, w, 0.8 * far, 1.15 * far, 1.4 * far, i + 1);
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
    this.mesh.removeFromParent();
  }
}
