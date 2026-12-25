// The camera: chases the craft with a little lag, leans with it, dives and climbs with it, widens as you go faster,
// and shakes when the world does. It also knows a few tricks: the start's fly-in, the wreck, the finish and the menu.

import * as THREE from 'three';
import { clamp, damp, lerp, smooth } from '../core/math.ts';
import { FLY, type Run } from '../core/run.ts';
import { newFrame } from '../core/track.ts';

export const CAM = {
  back: 11.6, high: 4.3, look: 26, fov: 66, fovFast: 92, fovOver: 100,
  /** Phones held upright get a taller picture: pull back and up so the road still fits. */
  tallBack: 5.5, tallHigh: 2.6,
} as const;

/** How far from the middle of the picture you can drift (1 is its edge): down, up, and to a side. It resists from `ease` of the way, with a `pull`, and nothing gets past `edge`. */
const KEEP = { down: 0.7, up: 0.46, side: 0.74, ease: 0.68, edge: 0.8, pull: 13 } as const;
/** `v` as it is, up to `ease` of the limit; past that it only ever approaches it. */
const hold = (v: number, most: number) => {
  const a = Math.abs(v);
  const from = most * KEEP.ease;
  return a <= from ? v : Math.sign(v) * (most - (most - from) * Math.exp(-(a - from) / (most - from)));
};

/** A soft spring, so turning to keep you in sight starts and stops gently: a dive from high up used to snap the picture down. */
class Soft {
  v = 0;
  private r = 0;
  /** Toward `want`, never outside `lo`..`hi`. */
  to(want: number, dt: number, lo: number, hi: number) {
    // The exact step of a critically damped spring: the same at any frame rate.
    const e = Math.exp(-KEEP.pull * dt);
    const d = this.v - want;
    const j = (this.r + KEEP.pull * d) * dt;
    this.v = clamp(want + (d + j) * e, lo, hi);
    this.r = (this.r - KEEP.pull * j) * e;
  }
  stop() {
    this.v = this.r = 0;
  }
}

export class Rig {
  readonly cam = new THREE.PerspectiveCamera(CAM.fov, 1, 0.3, 9000);
  /** How hard things are shaking (0..1+), decays by itself. */
  shake = 0;
  punch = 0;
  private x = 0;
  private y = 3;
  private back: number = CAM.back;
  private fov: number = CAM.fov;
  private lean = 0;
  private fall = 0;
  private tip = new Soft();
  private pan = new Soft();
  private f = newFrame();
  private g = newFrame();
  private p = new THREE.Vector3();
  private t = new THREE.Vector3();
  private u = new THREE.Vector3();
  private time = 0;
  scale = 1;
  /** 0 for anyone who asked for less motion. */
  scale0 = 1;
  private v = new THREE.Vector3();
  private q = new THREE.Quaternion();
  orbit = 0;

  private at = new THREE.Vector3();
  private atK = 0;
  private atK2 = 0;
  /** Steal a look at something: k is how much you want to (it's eased, and never takes your eyes off the road). */
  glance(p: THREE.Vector3, k: number) {
    if (k > 0) this.at.copy(p);
    this.atK = k;
  }
  kick(k: number) {
    this.shake = Math.min(1.4, this.shake + k);
  }
  reset(run: Run) {
    this.x = run.x * 0.7;
    this.y = 3;
    this.shake = 0;
    this.lean = this.fall = 0;
    this.tip.stop();
    this.pan.stop();
    this.back = CAM.back;
  }

  follow(run: Run, dt: number) {
    const cam = this.cam;
    this.time += dt;
    const tall = clamp(1.25 - cam.aspect, 0, 0.8) / 0.8;
    const fast = clamp((run.v - FLY.cruise * 0.7) / (FLY.boost - FLY.cruise * 0.7), 0, 1.25);
    this.x = damp(this.x, run.x * 0.8, 9, dt);
    this.y = damp(this.y, run.y * 0.62, run.air ? 6 : 11, dt);
    const back = CAM.back + tall * CAM.tallBack - (run.boosting || run.padT > 0 ? -1.6 : 0) - (run.braking ? 2 : 0);
    this.back = damp(this.back, back, 3.2, dt);
    this.punch = damp(this.punch, 0, 5, dt);
    const fov = lerp(CAM.fov, run.overT > 0 ? CAM.fovOver : CAM.fovFast, smooth(fast)) + this.punch * 14 + tall * 6;
    this.fov = damp(this.fov, fov, 4.5, dt);
    this.lean = damp(this.lean, run.bank * 0.16 + run.vx * 0.0012, 7, dt);

    const intro = run.state === 'intro' ? smooth(clamp(run.introT / Math.max(0.1, run.introLen - 0.5), 0, 1)) : 1;
    // Eased, so a wreck pulls the camera back rather than cutting to it.
    const wreck = (this.fall = damp(this.fall, run.wreckT > 0 || run.state === 'dead' ? 1 : 0, 6, dt));
    const end = run.state === 'finish' ? smooth(clamp(run.endT / 2.2, 0, 1)) : 0;
    let along = -this.back;
    let side = this.x;
    let high = CAM.high + tall * CAM.tallHigh + this.y - 1;
    if (intro < 1) {
      // Sweep in from ahead of the nose, low over the road, round to the chase seat.
      const a = (1 - intro) * 2.75;
      along = -Math.cos(a) * lerp(7.5, this.back, intro);
      side += Math.sin(a) * lerp(6.5, 9, intro);
      high = lerp(1.6, high, intro);
    }
    if (end > 0) {
      // Let it go: hang back, drop to the side and watch it leave.
      along = lerp(along, -10 + Math.max(0, run.endT - 0.6) * -14, end);
      side = lerp(side, this.x + 9, end);
      high = lerp(high, 2.4, end);
    }
    if (wreck > 0.001) {
      along -= 4 * wreck;
      high += 2.5 * wreck;
      side += Math.sin(this.time * 0.8) * 3 * wreck;
    }
    run.track.frame(run.s + along, this.f);
    const f = this.f;
    this.p.set(f.px + f.rx * side + f.ux * high, f.py + f.ry * side + f.uy * high, f.pz + f.rz * side + f.uz * high);
    // Look at the road ahead, a touch toward where you're steering.
    const lookS = intro < 1 ? lerp(1, CAM.look, intro) : lerp(CAM.look, 8, end);
    run.track.frame(run.s + lookS, this.g);
    const g = this.g;
    const lx = lerp(this.x * 0.9, run.x, 0.35);
    const ly = lerp(1.6, 2.2 + run.y * 0.32, intro);
    this.t.set(g.px + g.rx * lx + g.ux * ly, g.py + g.ry * lx + g.uy * ly, g.pz + g.rz * lx + g.uz * ly);
    this.atK2 = damp(this.atK2, intro < 1 || end > 0 ? 0 : this.atK, 2.6, dt);
    if (this.atK2 > 0.004) {
      const d = this.t.distanceTo(this.p);
      const far = Math.max(1, this.at.distanceTo(this.p));
      this.v.copy(this.at).sub(this.p).multiplyScalar(d / far).add(this.p);
      this.t.lerp(this.v, 0.36 * this.atK2 * this.scale0);
    }
    // Up comes from both ends, so loops and banked corners turn the picture smoothly.
    const roll = this.lean + run.flip * 0;
    this.u.set(f.ux + g.ux, f.uy + g.uy, f.uz + g.uz).normalize();
    cam.position.copy(this.p);
    cam.up.copy(this.u);
    cam.lookAt(this.t);
    if (end < 1) this.keep(run, smooth(intro) * intro * (1 - end), dt);
    cam.rotateZ(-roll + smooth(run.flip) * Math.PI);
    this.shakeIt(dt, fast * 0.05 + (run.overT > 0 ? 0.06 : 0) + (run.scraping ? 0.14 : 0));
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  /** Whatever there is to look at, you stay in the picture: a glance up at a villain or a long jump stops short of losing you. */
  private keep(run: Run, k: number, dt: number) {
    if (k <= 0) return;
    const cam = this.cam;
    const f = run.track.frame(run.s, this.g);
    const v = this.v.set(f.px + f.rx * run.x + f.ux * run.y, f.py + f.ry * run.x + f.uy * run.y, f.pz + f.rz * run.x + f.uz * run.y);
    v.sub(cam.position).applyQuaternion(this.q.copy(cam.quaternion).invert());
    if (v.z > -1) return;
    const tall = Math.tan((this.fov * Math.PI) / 360);
    const wide = tall * cam.aspect;
    const y = v.y / -v.z;
    const x = v.x / -v.z;
    const up = Math.atan(y);
    const over = Math.atan(x);
    this.tip.to(up - Math.atan(hold(y / tall, y < 0 ? KEEP.down : KEEP.up) * tall), dt, up - Math.atan(KEEP.edge * tall), up + Math.atan(KEEP.edge * tall));
    this.pan.to(over - Math.atan(hold(x / wide, KEEP.side) * wide), dt, over - Math.atan(KEEP.edge * wide), over + Math.atan(KEEP.edge * wide));
    cam.rotateX(this.tip.v * k);
    cam.rotateY(-this.pan.v * k);
  }

  private shakeIt(dt: number, hum: number) {
    this.shake = damp(this.shake, 0, 4.2, dt);
    const k = (this.shake * this.shake * 0.9 + this.shake * 0.25 + hum) * this.scale;
    if (k <= 0.0005) return;
    const t = this.time;
    const n = (a: number, b: number) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.7) * 0.4;
    this.cam.rotateX(n(61, 97) * k * 0.028);
    this.cam.rotateY(n(53, 89) * k * 0.028);
    this.cam.rotateZ(n(47, 71) * k * 0.05);
  }
}
