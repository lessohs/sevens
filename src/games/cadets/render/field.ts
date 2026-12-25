// Scenery by the thousand. Everything of one kind is a single instanced draw: the full list is sorted by how far along
// the track it stands, and only the stretch around the player is ever copied to the graphics card.

import * as THREE from 'three';
import type { Track } from '../core/track.ts';
import { LEAD_IN, STEP, newFrame } from '../core/track.ts';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Metres ahead that can still throw a shadow into the lit patch round the player (view.ts sizes that patch). */
const SHADOW_REACH = 210;

export interface Spot {
  s: number;
  m: number[];
  i: [number, number, number, number];
}

/** One kind of thing, placed along the track. */
export class Field {
  readonly spots: Spot[] = [];
  mesh!: THREE.InstancedMesh;
  private mats!: Float32Array;
  private inst!: Float32Array;
  private ss!: Float32Array;
  private lo = -1;
  private hi = -1;
  private close = 0;
  private full = 0;

  constructor(
    readonly geo: THREE.BufferGeometry,
    readonly mat: THREE.Material,
    /** Metres drawn behind and ahead of the player (`near` skips the first stretch: a cheaper stand-in's range). */
    readonly range: { back: number; front: number; near?: number },
    readonly shadow = false,
  ) {}

  add(s: number, x: number, y: number, z: number, yaw: number, scale: number | [number, number, number], tint: [number, number, number] = [1, 1, 1], seed = Math.random(), pitch = 0, roll = 0) {
    _e.set(pitch, yaw, roll, 'YXZ');
    if (typeof scale === 'number') _s.setScalar(scale);
    else _s.set(...scale);
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s);
    this.spots.push({ s, m: _m.toArray(), i: [...tint, seed] });
  }
  addMatrix(s: number, m: THREE.Matrix4, tint: [number, number, number] = [1, 1, 1], seed = 0) {
    this.spots.push({ s, m: m.toArray(), i: [...tint, seed] });
  }

  /** Call once everything is placed. */
  done(parent: THREE.Object3D): this {
    this.spots.sort((a, b) => a.s - b.s);
    const n = this.spots.length;
    this.mats = new Float32Array(n * 16);
    this.inst = new Float32Array(n * 4);
    this.ss = new Float32Array(n);
    this.spots.forEach((p, i) => {
      this.mats.set(p.m, i * 16);
      this.inst.set(p.i, i * 4);
      this.ss[i] = p.s;
    });
    // The most that's ever in view at once.
    let cap = 1;
    let a = 0;
    const span = this.range.back + this.range.front;
    for (let b = 0; b < n; b++) {
      while (this.ss[b] - this.ss[a] > span + 80) a++;
      cap = Math.max(cap, b - a + 1);
    }
    this.spots.length = 0;
    const g = this.geo.clone();
    g.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(g, this.mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.shadow;
    this.mesh.count = 0;
    // The sun's shadow only covers the road around you: the far instances sit that pass out.
    this.mesh.onBeforeShadow = () => {
      this.full = this.mesh.count;
      this.mesh.count = Math.min(this.full, this.close);
    };
    this.mesh.onAfterShadow = () => {
      this.mesh.count = this.full;
    };
    parent.add(this.mesh);
    return this;
  }

  /** `more` keeps extra behind the player, for when the camera looks back. */
  update(s: number, more = 0) {
    const { ss } = this;
    const n = ss.length;
    const from = s - this.range.back - more + (this.range.near ?? 0);
    const to = s + this.range.front;
    let lo = this.lo < 0 ? 0 : this.lo;
    while (lo > 0 && ss[lo - 1] >= from) lo--;
    while (lo < n && ss[lo] < from) lo++;
    let hi = Math.max(lo, this.hi < 0 ? 0 : this.hi);
    while (hi < n && ss[hi] <= to) hi++;
    while (hi > lo && ss[hi - 1] > to) hi--;
    let near = lo;
    while (near < hi && ss[near] < s + SHADOW_REACH) near++;
    this.close = near - lo;
    if (lo === this.lo && hi === this.hi) return;
    this.lo = lo;
    this.hi = hi;
    const count = Math.min(hi - lo, this.mesh.instanceMatrix.count);
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (!count) return;
    (this.mesh.instanceMatrix.array as Float32Array).set(this.mats.subarray(lo * 16, (lo + count) * 16));
    this.mesh.instanceMatrix.needsUpdate = true;
    const a = this.mesh.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute;
    (a.array as Float32Array).set(this.inst.subarray(lo * 4, (lo + count) * 4));
    a.needsUpdate = true;
  }

  dispose() {
    this.mesh?.geometry.dispose();
    this.mesh?.dispose();
    this.geo.dispose();
  }
}

/** Finds places beside the track that the track itself never goes through. */
export class Placer {
  private cells = new Map<number, number[]>();
  private size = 60;
  private f = newFrame();
  readonly o = { x: 0, y: 0, z: 0, yaw: 0, roadY: 0 };
  /** Ground set aside for the set pieces: nothing else gets put there. */
  readonly keep: { x: number; z: number; r: number }[] = [];
  /** And stretches of road kept open to the sky, so you can see one coming. */
  readonly open: { s0: number; s1: number }[] = [];
  isOpen(s: number): boolean {
    for (const o of this.open) if (s > o.s0 && s < o.s1) return true;
    return false;
  }

  constructor(readonly track: Track) {
    for (let i = 0; i < track.n; i++) {
      const k = this.key(track.pos[i * 3], track.pos[i * 3 + 2]);
      const c = this.cells.get(k);
      if (c) c.push(i);
      else this.cells.set(k, [i]);
    }
  }
  private key(x: number, z: number) {
    return (Math.floor(x / this.size) + 5000) * 20000 + Math.floor(z / this.size) + 5000;
  }
  /** Beside the track at s: `x` metres to the right of it (level with the world), `y` over the deck. */
  at(s: number, x: number, y = 0) {
    this.track.frame(s, this.f);
    const h = this.track.heading(s);
    const o = this.o;
    o.x = this.f.px + Math.cos(h) * x;
    o.z = this.f.pz + Math.sin(h) * x;
    o.y = this.f.py + y;
    o.roadY = this.f.py;
    o.yaw = -h;
    return o;
  }
  /** True if a cylinder of radius r from y0 to y1 there keeps off the track. */
  clear(x: number, z: number, r: number, y0 = -1e9, y1 = 1e9): boolean {
    for (const k of this.keep) if ((x - k.x) ** 2 + (z - k.z) ** 2 < (Math.max(0, r) + k.r) ** 2) return false;
    const reach = r + 20;
    const c = Math.ceil(reach / this.size);
    const cx = Math.floor(x / this.size);
    const cz = Math.floor(z / this.size);
    const p = this.track.pos;
    for (let i = -c; i <= c; i++)
      for (let j = -c; j <= c; j++) {
        const list = this.cells.get((cx + i + 5000) * 20000 + cz + j + 5000);
        if (!list) continue;
        for (const k of list) {
          const y = p[k * 3 + 1];
          if (y < y0 - 14 || y > y1 + 14) continue;
          const dx = p[k * 3] - x;
          const dz = p[k * 3 + 2] - z;
          const need = r + this.track.halfs[k] + 5;
          if (dx * dx + dz * dz < need * need) return false;
        }
      }
    return true;
  }
  /** The same for something long: `half` metres either way from the middle along its own z, `r` across. */
  clearAlong(x: number, z: number, yaw: number, half: number, r: number, y0 = -1e9, y1 = 1e9): boolean {
    for (let t = -1; t <= 1.001; t += 0.25) if (!this.clear(x + Math.sin(yaw) * half * t, z + Math.cos(yaw) * half * t, r, y0, y1)) return false;
    return true;
  }
  /** Highest and lowest the track gets within r of a spot (for ground and roofs). null if it isn't near. */
  heights(x: number, z: number, r: number): { lo: number; hi: number; d: number } | null {
    const c = Math.ceil(r / this.size);
    const cx = Math.floor(x / this.size);
    const cz = Math.floor(z / this.size);
    const p = this.track.pos;
    let lo = Infinity;
    let hi = -Infinity;
    let best = r * r;
    for (let i = -c; i <= c; i++)
      for (let j = -c; j <= c; j++) {
        const list = this.cells.get((cx + i + 5000) * 20000 + cz + j + 5000);
        if (!list) continue;
        for (const k of list) {
          const dx = p[k * 3] - x;
          const dz = p[k * 3 + 2] - z;
          const d = dx * dx + dz * dz;
          if (d > r * r) continue;
          if (d < best) best = d;
          const y = p[k * 3 + 1];
          if (y < lo) lo = y;
          if (y > hi) hi = y;
        }
      }
    return lo === Infinity ? null : { lo, hi, d: Math.sqrt(best) };
  }
}

/** Matrix of the track's own frame at s, offset x right, y up. */
export function trackMatrix(track: Track, s: number, x: number, y: number, out: THREE.Matrix4, f = newFrame()): THREE.Matrix4 {
  track.frame(s, f);
  return out.set(
    f.rx, f.ux, -f.tx, f.px + f.rx * x + f.ux * y,
    f.ry, f.uy, -f.ty, f.py + f.ry * x + f.uy * y,
    f.rz, f.uz, -f.tz, f.pz + f.rz * x + f.uz * y,
    0, 0, 0, 1,
  );
}

export const sampleS = (i: number) => i * STEP - LEAD_IN;
