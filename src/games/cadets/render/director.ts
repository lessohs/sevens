// Where each of the replay's cameras stands and what it looks at. The plan (which camera, when, for how long) comes from
// core/director.ts; this turns one shot at one moment into a position, an aim and a lens.

import * as THREE from 'three';
import type { Shot } from '../core/director.ts';
import { clamp, damp, lerp, smooth } from '../core/math.ts';
import type { Tape } from '../core/replay.ts';
import { DT, type Run } from '../core/run.ts';
import { newFrame } from '../core/track.ts';
import type { View } from './view.ts';

/** A fixed camera keeps the craft about this big (metres of picture either side of it), between these lenses. */
const LENS = { frame: 8.5, tight: 13, wide: 66 } as const;

export class Guide {
  private p = new THREE.Vector3();
  private t = new THREE.Vector3();
  private c = new THREE.Vector3();
  private u = new THREE.Vector3();
  private f = newFrame();
  private shot: Shot | null = null;
  private x = 0;
  private y = 0;
  private time = 0;
  /** Metres along the road where a fixed camera has been stood. */
  private spot = 0;
  /** Less hand-held sway for anyone who asked for less motion. */
  steady = 1;

  constructor(private view: View) {}
  /** Forget the last shot, so the next frame is a clean cut. */
  reset() {
    this.shot = null;
  }

  /** Points the camera. `k` is the step being shown (with its fraction). */
  aim(run: Run, tape: Tape, shot: Shot, k: number, dt: number) {
    const v = this.view;
    const cam = v.rig.cam;
    const fresh = shot !== this.shot;
    this.shot = shot;
    this.time += dt;
    const u = clamp((k - shot.a) / Math.max(1, shot.b - shot.a), 0, 1);
    const side = shot.side;
    if (fresh) {
      this.x = run.x;
      this.y = run.y;
      v.post.cut();
      // Not inside something: a fixed camera moves up the road until there's nothing solid round it.
      this.spot = tape.sAt(shot.a + (shot.b - shot.a) * (0.45 + 0.2 * shot.seed));
      const solid = run.items.filter((i) => !/cell|ring|pad|repair|ammo/.test(i.kind));
      for (let i = 0; i < 6 && solid.some((q) => Math.abs(q.s - this.spot) < 14); i++) this.spot += 16;
    }
    this.x = damp(this.x, run.x, 5, dt);
    this.y = damp(this.y, run.y, 7, dt);
    const track = run.track;
    const half = track.halfAt(run.s);
    const at = (s: number, x: number, y: number, o: THREE.Vector3) => v.spot(s, x, y, o);
    const me = at(run.s, run.x, run.y, this.c);
    const mid = this.spot;
    // On top of the rail, just over the road's edge: any further out is somebody's building. In a tunnel, on the road.
    const pinch = (s: number) => (track.within(track.tunnels, s, 12) ? track.halfAt(s) - 3.5 : track.halfAt(s) + 0.4);
    let fov: number = 60;
    let upS = run.s;
    let fixed = false;
    const n = shot.note;
    let kind = shot.kind;
    if (kind === 'trackside' && track.within(track.loops, mid, 60)) kind = 'chase';
    switch (kind) {
      case 'trackside':
        at(mid, side * pinch(mid), 2.6 + shot.seed * 4.5, this.p);
        this.t.copy(me);
        upS = mid;
        fixed = true;
        break;
      case 'flyby':
        // Lying in the road as they come over.
        at(mid, clamp(this.x * 0.4 + side * 4, -half + 3, half - 3), 0.9, this.p);
        this.t.copy(me);
        upS = mid;
        fixed = true;
        break;
      case 'line': {
        const s = track.length + 16;
        at(s, side * (track.halfAt(s) - 3), 2.2, this.p);
        this.t.copy(me);
        upS = s;
        fixed = true;
        break;
      }
      case 'chase':
        at(run.s - lerp(9.5, 7.2, u), this.x * 0.85 + side * lerp(3.4, 1.2, u), Math.max(0.9, this.y + lerp(0.5, 1.7, u)), this.p);
        at(run.s + 24, run.x * 0.9, run.y + 0.8, this.t);
        fov = lerp(82, 74, u);
        break;
      case 'front':
        at(run.s + lerp(17, 11, u), clamp(this.x + side * lerp(5, 2.4, u), -half + 1.5, half - 1.5), Math.max(1, this.y + lerp(0.2, 1.8, u)), this.p);
        at(run.s - 6, run.x, run.y + 0.4, this.t);
        fov = 58;
        break;
      case 'wing':
        at(run.s + lerp(-5, 5, smooth(u)), clamp(this.x + side * 8.5, -half, half), Math.max(1.6, this.y + lerp(0.2, 2.2, u)), this.p);
        at(run.s + lerp(5, -1, u), run.x, run.y + 0.2, this.t);
        fov = 62;
        break;
      case 'heli':
        at(run.s - lerp(34, 20, u), side * lerp(13, 5, u), lerp(24, 15, u), this.p);
        at(run.s + 26, run.x * 0.6, 2, this.t);
        fov = 56;
        if (track.within(track.tunnels, run.s, 60) || track.within(track.loops, run.s, 60)) at(run.s - 13, this.x * 0.6, 5.5, this.p);
        break;
      case 'orbit': {
        const lead = n ? clamp(n.s - tape.sAt(n.k), 0, 90) : 0;
        const past = n ? Math.max(0, k - n.k) * DT : 0;
        if (n && lead > 14) {
          // Two of you in it: from your shoulder round toward them as they go.
          const w = smooth(u);
          at(run.s + lerp(-9, lead * 0.5, w), clamp(this.x + side * lerp(4.5, 11, w), -half, half), Math.max(1.6, this.y + lerp(1.4, 5, w)), this.p);
          at(run.s + lead - past * run.v * 0.1, n.x, Math.min(n.y, 16), this.t);
          this.t.lerp(me, lerp(0.22, 0.05, w));
          fov = lerp(66, 52, w);
        } else {
          const a = shot.seed * 6.28 + side * u * 2.4;
          at(run.s + Math.cos(a) * 13, clamp(this.x + Math.sin(a) * 13, -half, half), 3.2 + u * 3, this.p);
          this.t.copy(me);
          fov = 58;
        }
        break;
      }
      case 'wide':
        if (n?.kind === 'leap') {
          const s = tape.sAt(n.k) + 62;
          at(s, side * (track.halfAt(s) + 13), 7, this.p);
          this.t.copy(me);
          upS = s;
          fixed = true;
        } else if (n?.kind === 'streak') {
          at(run.s - lerp(16, 30, u), this.x * 0.5 + side * 9, lerp(6, 17, u), this.p);
          at(run.s + 95, 0, lerp(34, 22, u), this.t);
          fov = 80;
        } else {
          // High behind, drawing back, with whatever is coming down and the speck about to go through it in the same frame.
          at(run.s - lerp(20, 44, u), this.x * 0.4 - side * lerp(6, 12, u), lerp(8, 21, u), this.p);
          at(run.s + 60, run.x * 0.6, 3, this.t);
          const g = v.stage!.scenes;
          if (g.glanceK > 0.02) {
            const far = Math.max(1, g.glance.distanceTo(this.p));
            this.u.copy(g.glance).sub(this.p).multiplyScalar(Math.min(1, 80 / far)).add(this.p);
            this.t.lerp(this.u, 0.42 * Math.min(1, g.glanceK));
          }
          fov = lerp(72, 82, u);
        }
        break;
    }
    if (fixed) {
      const d = Math.max(3, this.p.distanceTo(me));
      fov = clamp((Math.atan(LENS.frame / d) * 360) / Math.PI, LENS.tight, LENS.wide);
    }
    const f = track.frame(upS, this.f);
    this.u.set(f.ux, f.uy, f.uz);
    cam.position.copy(this.p);
    cam.up.copy(this.u);
    cam.lookAt(this.t);
    const w = this.time;
    const sway = this.steady * (fixed ? 0.0016 : 0.0034) * Math.min(1, fov / 50);
    cam.rotateX((Math.sin(w * 2.1) + Math.sin(w * 3.7 + 1)) * sway);
    cam.rotateY((Math.sin(w * 1.7 + 2) + Math.sin(w * 4.1)) * sway);
    // Upright phones see a narrow slice: open the lens so the craft and the road still fit.
    cam.fov = cam.aspect < 1 ? Math.min(100, fov * lerp(1.45, 1, cam.aspect)) : fov;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }
}
