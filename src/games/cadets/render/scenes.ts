// Puts a track's set pieces in the world and runs them. What each one looks like is in sets/; when and where is
// core/scenes.ts. Built as part of the stage, driven from action.ts so they share its particles, beams and light.

import * as THREE from 'three';
import { SCENE, SCENES, type SceneId } from '../core/scenes.ts';
import type { Run } from '../core/run.ts';
import type { Track } from '../core/track.ts';
import type { TrackDef } from '../core/tracks.ts';
import type { Placer } from './field.ts';
import type { Shared } from './glsl.ts';
import type { Materials } from './materials.ts';
import { derail, flood, topple } from './sets/city.ts';
import { snap, tether } from './sets/orbit.ts';
import { barrel, leviathan } from './sets/sea.ts';
import { Cue, type Maker, type Show } from './sets/set.ts';
import { colossus, dreadnought, moonstrike } from './sets/waste.ts';

const MAKE: Record<SceneId, Maker> = { derail, topple, flood, snap, tether, leviathan, barrel, colossus, dreadnought, moonstrike };
/** Where each needs the scenery kept out: x (on its own side), metres on past the middle, radius. */
const ROOM: Record<SceneId, readonly [number, number, number][]> = {
  derail: [[0, 0, 70], [-90, 40, 60], [-160, 60, 60], [60, -60, 40]],
  topple: [[120, -130, 60], [130, -260, 60], [120, -380, 50], [150, 0, 90], [-190, 0, 70], [-260, 0, 60], [70, 0, 70], [-40, 0, 70], [-120, 0, 70]],
  flood: [[-60, 60, 50], [-60, 180, 50], [-60, 300, 50]],
  snap: [[0, 60, 90], [0, 220, 90]],
  tether: [[100, -120, 50], [-100, -120, 50], [0, 40, 80], [90, 90, 70], [-90, 90, 70], [0, 200, 80]],
  leviathan: [[110, -60, 60], [110, -200, 50], [-120, -60, 50], [0, 90, 80], [110, 90, 60], [-130, 90, 60], [60, 90, 60], [-70, 90, 60]],
  barrel: [[0, 40, 74], [0, 140, 74], [0, 240, 74], [0, 340, 74], [0, 430, 70]],
  colossus: [[130, -120, 80], [120, -280, 70], [130, 40, 110], [60, 20, 60], [170, 120, 80]],
  dreadnought: [[0, 0, 80], [100, 0, 90], [-110, 0, 90], [-200, 0, 60], [190, 0, 60]],
  moonstrike: [[-130, -60, 80], [-150, -240, 80], [-130, -400, 80], [-120, -540, 70], [130, -330, 90], [130, -500, 90], [-150, 60, 90], [-60, 40, 50], [-345, 330, 300]],
};

/** Keeps the scenery off a track's stages before the world is built round them. */
export function reserve(def: TrackDef, track: Track, place: Placer) {
  (def.scenes ?? []).forEach((q, n) => {
    const side = (def.seed + n) % 2 ? 1 : -1;
    place.open.push({ s0: q.s - 560, s1: q.s + SCENES[q.id].len + 30 });
    // Some of them run beside the road for a good way first: the train's line, the sea wall, the ship ploughing in.
    const along = ({ derail: [40, 1120, 45, 12], flood: [-440, 640, 66, 22], dreadnought: [40, 640, 108, 62] } as Partial<Record<SceneId, readonly [number, number, number, number]>>)[q.id];
    if (along) for (let d = along[0]; d < along[1]; d += 30) {
      const o = place.at(q.s - d, along[2] * side);
      place.keep.push({ x: o.x, z: o.z, r: along[3] });
    }
    for (const [x, ahead, r] of ROOM[q.id]) {
      const h = track.heading(q.s);
      const o = place.at(q.s, x * side);
      place.keep.push({ x: o.x + Math.sin(h) * ahead, z: o.z - Math.cos(h) * ahead, r });
    }
  });
}

export class Scenes {
  readonly group = new THREE.Group();
  private shows: { show: Show; g: THREE.Group; s: number; len: number; mats: Materials; own: { dispose(): void }[]; was: number; m: THREE.Matrix4 }[] = [];
  readonly cue = new Cue();
  private p = new THREE.Vector3();
  /** Where the camera should steal a glance, and how much (0 none). */
  readonly glance = new THREE.Vector3();
  glanceK = 0;

  constructor(all: Materials, shared: Shared, def: TrackDef, track: Track, dens: number) {
    const f = { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, ux: 0, uy: 0, uz: 0, rx: 0, ry: 0, rz: 0, half: 0 };
    (def.scenes ?? []).forEach((q, n) => {
      if (q.s > track.length - 300) return;
      const side = (def.seed + n) % 2 ? 1 : -1;
      const mats = all.fork();
      const own: { dispose(): void }[] = [];
      const g = new THREE.Group();
      track.frame(q.s, f);
      const m = new THREE.Matrix4().makeRotationY(-track.heading(q.s)).setPosition(f.px, f.py, f.pz).scale(new THREE.Vector3(side, 1, 1));
      g.matrixAutoUpdate = false;
      g.matrix.copy(m);
      const show = MAKE[q.id]({ mats, shared, track, s: q.s, side, group: g, dens, own });
      this.group.add(g);
      this.shows.push({ show, g, s: q.s, len: SCENES[q.id].len, mats, own, was: -99, m });
    });
  }

  /** Kinds this scene draws for itself. */
  draws(n: number, kind: string): boolean {
    return (this.shows[n]?.show.own as readonly string[] | undefined)?.includes(kind) ?? false;
  }

  /** `reach` is how far off they're worth drawing. */
  sync(run: Run, dt: number, time: number, reach: number) {
    const c = this.cue;
    this.glanceK = 0;
    for (let n = 0; n < this.shows.length; n++) {
      const w = this.shows[n];
      const q = run.scenes[n];
      const near = !!q && run.s > w.s - reach - 300 && run.s < w.s + w.len + 520;
      w.g.visible = near;
      if (!near || !q) {
        w.was = -99;
        continue;
      }
      c.run = run;
      c.q = q;
      // Restarting, or a jump back along the road, winds it back without setting anything off.
      const t = q.phase ? q.t : -q.def.lead - 1;
      c.was = t < w.was - 0.5 || w.was === -99 ? t : w.was;
      c.t = t;
      c.dt = Math.abs(t - w.was) < 1e-6 && q.phase ? 0 : dt;
      c.time = time;
      c.m.copy(w.m);
      w.show.update(c);
      w.was = t;
      if (q.phase === 1 || (q.phase === 2 && t < 1.2)) {
        if (w.show.look?.(t, this.p)) {
          this.glance.copy(this.p).applyMatrix4(w.m);
          // In over a second, out before you have to do anything about it.
          const up = Math.min(1, (t + q.def.lead) / 1.2);
          const down = Math.min(1, Math.max(0, (0.1 - t) / 1.1));
          this.glanceK = up * down;
        }
      }
    }
  }

  /** All of them on screen for one hidden frame, so nothing has to be sent to the graphics card mid-run. */
  prime(on: boolean) {
    for (const w of this.shows) w.g.visible = on;
  }

  dispose() {
    for (const w of this.shows) {
      w.g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      for (const o of w.own) o.dispose();
      w.mats.dispose();
    }
    this.group.removeFromParent();
  }
}
/** For the props: how high above the road something falling is, `left` seconds before it lands. */
export const drop = (left: number) => 95 * left * left;
export const FALL = SCENE.mark - 0.2;
