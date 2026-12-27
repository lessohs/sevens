// The temple's hands, off the leash. Each gallops on its fingertips after whoever's most in trouble, and has its own way of
// saying goodbye when it's all over.

import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/rng.ts';
import { layHand, PIECES, type Pose, POSES } from './hand.ts';
import type { Kit } from './kit.ts';
import { paint } from './paint.ts';

export type Mood3 = 'chase' | 'grab' | 'wave' | 'tap' | 'point';

const blank = (): Pose => ({ curl: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], spread: [0, 0, 0, 0], thumb: [0, 0, 0], wrist: 0 });

export class Hand {
  pos = new THREE.Vector3(0, -50, 0);
  yaw = 0;
  /** What it wants: the spot, the way it faces, and what it's doing. */
  to = new THREE.Vector3();
  toYaw = 0;
  mood: Mood3 = 'chase';
  speed = 10;
  size: number;
  shown = false;
  biome = 0;
  pose = blank();
  phase: number;
  /** 0..1: how high it has reared up. */
  rear = 0;
  constructor(readonly n: number) {
    this.size = [1.45, 1.28, 1.02][n];
    this.phase = n * 2.1;
  }
}

export class Hands {
  readonly group = new THREE.Group();
  readonly all = [new Hand(0), new Hand(1), new Hand(2)];
  private mat = paint({ own: true });
  private meshes = new Map<string, { m: THREE.InstancedMesh; inst: THREE.InstancedBufferAttribute }>();
  private t = 0;
  /** A knuckle came down: which hand, and how near the ground shook. */
  onThump: ((h: Hand) => void) | null = null;

  constructor(kit: Kit) {
    for (const n of PIECES) {
      const src = kit.get(n);
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
      g.setIndex(src.index);
      const cap = n === 'h_f0b' ? 9 : n === 'h_f1' || n === 'h_f2' ? 12 : 3;
      const inst = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      g.setAttribute('inst', inst);
      const m = new THREE.InstancedMesh(g, this.mat, cap);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.meshes.set(n, { m, inst });
      this.group.add(m);
    }
  }

  private bend(h: Hand, dt: number) {
    const p = blank();
    const t = this.t;
    const near = 14;
    let rate = near;
    if (h.mood === 'chase') {
      const before = Math.floor(h.phase / Math.PI);
      h.phase += dt * clamp(h.speed * 1.05, 4, 19);
      if (Math.floor(h.phase / Math.PI) !== before && h.shown) this.onThump?.(h);
      for (let i = 0; i < 4; i++) {
        const q = h.phase + [0, 1.9, 3.5, 5.2][i];
        p.curl[i] = [0.5 - Math.sin(q) * 0.62, 0.62 + Math.max(0, Math.cos(q)) * 0.75, 0.35];
        p.spread[i] = [-0.2, -0.06, 0.06, 0.2][i];
      }
      p.thumb = [0.62 + Math.sin(h.phase + 1) * 0.35, 0.75, 0.4];
      p.wrist = -0.25 + Math.sin(h.phase * 2) * 0.12;
      rate = 40;
    } else if (h.mood === 'grab') {
      const f = POSES.fist;
      for (let i = 0; i < 4; i++) p.curl[i] = f.curl[i].map((c, j) => c * 0.86 + Math.sin(t * 24 + i + j) * 0.05) as [number, number, number];
      p.thumb = [1, 0.35, 0.8];
      p.wrist = 0.3;
    } else if (h.mood === 'wave') {
      // Fingers together, folding over and over: bye bye.
      const k = 0.55 + 0.55 * Math.sin(t * 9);
      for (let i = 0; i < 4; i++) {
        p.curl[i] = [k * 0.9, k * 0.8, k * 0.5];
        p.spread[i] = [-0.12, -0.04, 0.04, 0.12][i];
      }
      p.thumb = [0, 0.95, 0.1];
    } else if (h.mood === 'tap') {
      for (let i = 0; i < 4; i++) p.curl[i] = [0.35 + Math.max(0, Math.sin(t * 8 - i * 0.8)) * 0.4, 0.6, 0.4];
      p.thumb = [0.4, 0.8, 0.3];
    } else {
      const q = POSES.point;
      for (let i = 0; i < 4; i++) p.curl[i] = [...q.curl[i]] as [number, number, number];
      p.curl[3] = [Math.max(0, Math.sin(t * 11)) * 0.5, 0.1, 0.05];
      p.thumb = [...q.thumb] as [number, number, number];
    }
    const K = 1 - Math.exp(-rate * dt);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) h.pose.curl[i][j] += (p.curl[i][j] - h.pose.curl[i][j]) * K;
      h.pose.spread[i] += (p.spread[i] - h.pose.spread[i]) * K;
    }
    for (let j = 0; j < 3; j++) h.pose.thumb[j] += (p.thumb[j] - h.pose.thumb[j]) * K;
    h.pose.wrist += (p.wrist - h.pose.wrist) * K;
  }

  update(dt: number) {
    this.t += dt;
    const used: Record<string, number> = {};
    const root = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, 'YXZ');
    for (const h of this.all) {
      if (!h.shown) continue;
      h.pos.x = damp(h.pos.x, h.to.x, 12, dt);
      h.pos.z = damp(h.pos.z, h.to.z, 12, dt);
      h.pos.y = damp(h.pos.y, h.to.y, 10, dt);
      let d = h.toYaw - h.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      h.yaw += d * (1 - Math.exp(-10 * dt));
      h.rear = damp(h.rear, h.mood === 'wave' || h.mood === 'point' ? 1 : 0, 7, dt);
      this.bend(h, dt);
      const s = h.size;
      const gallop = h.mood === 'chase';
      const bob = gallop ? Math.abs(Math.sin(h.phase)) * 0.2 + 0.86 : h.mood === 'grab' ? 1.5 + Math.sin(this.t * 13) * 0.12 : 0.9;
      e.set(gallop ? Math.sin(h.phase * 2) * 0.09 + 0.1 : lerp(0, Math.PI / 2 - 0.1, h.rear), h.yaw + (h.mood === 'grab' ? Math.sin(this.t * 17) * 0.18 : 0), gallop ? Math.sin(h.phase) * 0.1 : h.mood === 'wave' ? Math.sin(this.t * 4.5) * 0.2 : 0);
      root.compose(new THREE.Vector3(h.pos.x, h.pos.y + bob * s + h.rear * 0.5 * s, h.pos.z), q.setFromEuler(e), new THREE.Vector3(h.n === 1 ? -s : s, s, s));
      layHand(root, h.pose, (name, at) => {
        const k = (used[name] = (used[name] ?? -1) + 1);
        const p = this.meshes.get(name)!;
        p.m.setMatrixAt(k, at);
        p.inst.setXYZW(k, h.biome, 0.35, h.n * 0.31, 0);
      });
    }
    for (const [n, p] of this.meshes) {
      p.m.count = (used[n] ?? -1) + 1;
      p.m.instanceMatrix.needsUpdate = p.inst.needsUpdate = true;
    }
  }

  dispose() {
    for (const p of this.meshes.values()) {
      p.m.geometry.dispose();
      p.m.dispose();
    }
    this.mat.dispose();
  }
}
