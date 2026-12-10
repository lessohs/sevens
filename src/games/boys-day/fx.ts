// Things that go bang: fireballs, smoke and flying junk when a stack of barrels goes up, planks cartwheeling when
// the bus ploughs through a barricade. A fixed pool of pieces, built once at the start of the run (nothing new to
// compile mid-run, and no lights: the fireball's glow is the bloom's job).

import * as THREE from 'three';
import { toon } from './models.ts';

interface Bit {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  spin: THREE.Vector3;
  t: number;
  life: number;
  /** Fire and smoke grow and fade; junk falls and bounces. */
  kind: 'fire' | 'smoke' | 'junk';
  size: number;
  /** How thick a puff of smoke or dust starts. */
  alpha: number;
}

const POOL = { fire: 24, smoke: 70, junk: 48 } as const;

export class Blasts {
  readonly group = new THREE.Group();
  private bits: Bit[] = [];
  private next = { fire: 0, smoke: 0, junk: 0 };
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];

  constructor() {
    const ball = new THREE.IcosahedronGeometry(1, 1);
    const plank = new THREE.BoxGeometry(0.22, 0.08, 1.4);
    this.geos.push(ball, plank);
    for (let k = 0; k < POOL.fire; k++) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.2, 0.3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      this.mats.push(m);
      this.add(new THREE.Mesh(ball, m), 'fire');
    }
    for (let k = 0; k < POOL.smoke; k++) {
      const m = new THREE.MeshBasicMaterial({ color: '#3a3438', transparent: true, depthWrite: false });
      this.mats.push(m);
      this.add(new THREE.Mesh(ball, m), 'smoke');
    }
    const junk = [toon('#8a2a1c'), toon('#b88a4a'), toon('#4a4a52'), toon('#d8261c')];
    this.mats.push(...junk);
    for (let k = 0; k < POOL.junk; k++) {
      const mesh = new THREE.Mesh(plank, junk[k % junk.length]);
      mesh.castShadow = true;
      this.add(mesh, 'junk');
    }
  }

  private add(mesh: THREE.Mesh, kind: Bit['kind']) {
    mesh.visible = false;
    this.group.add(mesh);
    this.bits.push({ mesh, vx: 0, vy: 0, vz: 0, spin: new THREE.Vector3(), t: 0, life: 0, kind, size: 1, alpha: 0.55 });
  }

  /** The next free piece of a kind (or the oldest, round the pool). */
  private take(kind: Bit['kind']) {
    const list = this.bits.filter((b) => b.kind === kind);
    const b = list[this.next[kind] % list.length];
    this.next[kind]++;
    b.t = 0;
    b.mesh.visible = true;
    return b;
  }

  /** One lick of flame (the nitro out of the exhaust): a short-lived fireball moving at (vx, vy, vz). */
  flame(x: number, y: number, z: number, vx: number, vy: number, vz: number, size = 0.5) {
    const b = this.take('fire');
    b.mesh.position.set(x, y, z);
    b.vx = vx;
    b.vy = vy;
    b.vz = vz;
    b.life = 0.28;
    b.size = size;
  }

  /** A stack of barrels going up at (x, y, z). */
  boom(x: number, y: number, z: number) {
    for (let k = 0; k < 7; k++) {
      const b = this.take('fire');
      const a = k * 0.9;
      b.mesh.position.set(x + Math.cos(a) * 0.8, y + 0.4 + k * 0.15, z + Math.sin(a) * 0.8);
      b.vx = Math.cos(a) * 3;
      b.vz = Math.sin(a) * 3;
      b.vy = 3 + k * 0.8;
      b.life = 0.55 + k * 0.05;
      b.size = 1.6 + (k % 3) * 0.7;
    }
    for (let k = 0; k < 9; k++) {
      const b = this.take('smoke');
      const a = k * 0.7;
      b.mesh.position.set(x + Math.cos(a) * 1.2, y + 0.5, z + Math.sin(a) * 1.2);
      b.vx = Math.cos(a) * 1.4;
      b.vz = Math.sin(a) * 1.4;
      b.vy = 2.2 + (k % 3) * 0.8;
      b.life = 2.2 + (k % 4) * 0.4;
      b.size = 1.4 + (k % 3) * 0.6;
      b.alpha = 0.55;
      (b.mesh.material as THREE.MeshBasicMaterial).color.set('#3a3438');
    }
    this.junk(x, y, z, 12, 13);
  }

  /** A puff of dust kicked up behind a wheel at (x, y, z), `color` of whatever it's driving on, `thick` 0..1. */
  dust(x: number, y: number, z: number, color: THREE.ColorRepresentation, thick: number) {
    const b = this.take('smoke');
    b.mesh.position.set(x + (Math.random() - 0.5) * 0.6, y + 0.3, z + (Math.random() - 0.5) * 0.6);
    b.vx = (Math.random() - 0.5) * 1.5;
    b.vz = (Math.random() - 0.5) * 1.5;
    b.vy = 0.6 + Math.random() * 0.8;
    b.life = 0.9 + thick * 0.8;
    b.size = 0.5 + thick * 0.6;
    b.alpha = 0.2 + thick * 0.35;
    (b.mesh.material as THREE.MeshBasicMaterial).color.set(color);
  }

  /** A barricade coming apart at (x, y, z), flung on along `h` (yaw) at the bus's speed. */
  planks(x: number, y: number, z: number, h: number, speed: number) {
    const fx = -Math.sin(h);
    const fz = -Math.cos(h);
    for (let k = 0; k < 10; k++) {
      const b = this.take('junk');
      const across = (k / 9 - 0.5) * 9;
      b.mesh.position.set(x + Math.cos(h) * across, y + 0.9, z - Math.sin(h) * across);
      b.vx = fx * speed * (0.6 + Math.random() * 0.5) + (Math.random() - 0.5) * 6;
      b.vz = fz * speed * (0.6 + Math.random() * 0.5) + (Math.random() - 0.5) * 6;
      b.vy = 5 + Math.random() * 6;
      b.spin.set(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6);
      b.life = 3;
      b.size = 1;
      b.mesh.scale.setScalar(1);
    }
  }

  private junk(x: number, y: number, z: number, n: number, speed: number) {
    for (let k = 0; k < n; k++) {
      const b = this.take('junk');
      const a = Math.random() * Math.PI * 2;
      b.mesh.position.set(x, y + 0.6, z);
      b.vx = Math.cos(a) * speed * (0.4 + Math.random() * 0.6);
      b.vz = Math.sin(a) * speed * (0.4 + Math.random() * 0.6);
      b.vy = 6 + Math.random() * 9;
      b.spin.set(Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7);
      b.life = 2.6;
      b.size = 0.5 + Math.random() * 0.6;
      b.mesh.scale.setScalar(b.size);
    }
  }

  update(dt: number, ground: (x: number, z: number) => number) {
    for (const b of this.bits) {
      if (!b.mesh.visible) continue;
      b.t += dt;
      if (b.t >= b.life) {
        b.mesh.visible = false;
        continue;
      }
      const u = b.t / b.life;
      const p = b.mesh.position;
      if (b.kind === 'junk') {
        b.vy -= 20 * dt;
        p.x += b.vx * dt;
        p.y += b.vy * dt;
        p.z += b.vz * dt;
        b.mesh.rotation.x += b.spin.x * dt;
        b.mesh.rotation.y += b.spin.y * dt;
        b.mesh.rotation.z += b.spin.z * dt;
        const g = ground(p.x, p.z) + 0.05;
        if (p.y < g) {
          p.y = g;
          b.vy = Math.abs(b.vy) * 0.3;
          b.vx *= 0.5;
          b.vz *= 0.5;
          b.spin.multiplyScalar(0.5);
        }
        continue;
      }
      p.x += b.vx * dt;
      p.y += b.vy * dt;
      p.z += b.vz * dt;
      b.vx *= 1 - dt * 2;
      b.vz *= 1 - dt * 2;
      const mat = b.mesh.material as THREE.MeshBasicMaterial;
      if (b.kind === 'fire') {
        b.mesh.scale.setScalar(b.size * (0.5 + u * 1.3));
        mat.opacity = 1 - u;
        mat.color.setRGB(2.4, 1.2 + (1 - u) * 0.6, 0.3 * (1 - u));
      } else {
        b.vy *= 1 - dt * 0.6;
        b.mesh.scale.setScalar(b.size * (0.6 + u * 2));
        mat.opacity = b.alpha * (1 - u);
      }
    }
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
