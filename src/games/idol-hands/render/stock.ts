// Copies of models by the hundred: one drawing call per model however many there are. Things are put down and picked up
// as the path streams past.

import * as THREE from 'three';
import type { Kit } from './kit.ts';

export interface Put {
  pool: Pool;
  at: number;
}

class Pool {
  mesh: THREE.InstancedMesh;
  private inst: THREE.InstancedBufferAttribute;
  private items: Put[] = [];

  constructor(
    private geo: THREE.BufferGeometry,
    private mat: THREE.Material,
    private parent: THREE.Object3D,
    private cap: number,
    private cast: boolean,
    private order: number,
  ) {
    this.inst = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.mesh = this.make();
  }

  private make() {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(this.geo.attributes)) g.setAttribute(k, a);
    g.setIndex(this.geo.index);
    g.setAttribute('inst', this.inst);
    const m = new THREE.InstancedMesh(g, this.mat, this.cap);
    m.name = this.geo.name;
    m.frustumCulled = false;
    m.castShadow = this.cast;
    m.receiveShadow = true;
    m.renderOrder = this.order;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst.setUsage(THREE.DynamicDrawUsage);
    this.parent.add(m);
    return m;
  }

  private grow() {
    const old = this.mesh;
    const inst = this.inst.array as Float32Array;
    this.cap *= 2;
    this.inst = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4);
    (this.inst.array as Float32Array).set(inst);
    this.mesh = this.make();
    (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    this.mesh.count = old.count;
    this.parent.remove(old);
    old.geometry.dispose();
    old.dispose();
  }

  add(m: THREE.Matrix4, a: number, b: number, c: number, d: number): Put {
    if (this.mesh.count >= this.cap) this.grow();
    const p: Put = { pool: this, at: this.mesh.count++ };
    this.items.push(p);
    this.set(p, m, a, b, c, d);
    return p;
  }

  set(p: Put, m: THREE.Matrix4, a?: number, b = 0, c = 0, d = 0) {
    this.mesh.setMatrixAt(p.at, m);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (a === undefined) return;
    this.inst.setXYZW(p.at, a, b, c, d);
    this.inst.needsUpdate = true;
  }

  flash(p: Put, v: number) {
    this.inst.setW(p.at, v);
    this.inst.needsUpdate = true;
  }

  remove(p: Put) {
    if (p.at < 0) return;
    const last = this.items.pop()!;
    this.mesh.count--;
    if (last !== p) {
      const M = this.mesh.instanceMatrix.array as Float32Array;
      const I = this.inst.array as Float32Array;
      M.copyWithin(p.at * 16, last.at * 16, last.at * 16 + 16);
      I.copyWithin(p.at * 4, last.at * 4, last.at * 4 + 4);
      last.at = p.at;
      this.items[p.at] = last;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.inst.needsUpdate = true;
    }
    p.at = -1;
  }

  dispose() {
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

export interface Style {
  mat: THREE.Material;
  cast?: boolean;
  cap?: number;
  order?: number;
}

export class Stock {
  readonly group = new THREE.Group();
  private pools = new Map<string, Pool>();

  constructor(
    private kit: Kit,
    /** Which material, and whether it throws a shadow, by model name. */
    private style: (name: string) => Style,
  ) {}

  put(name: string, m: THREE.Matrix4, a = 0, b = 0, c = 0, d = 0): Put {
    let p = this.pools.get(name);
    if (!p) {
      const s = this.style(name);
      p = new Pool(this.kit.get(name), s.mat, this.group, s.cap ?? 16, s.cast ?? true, s.order ?? 0);
      this.pools.set(name, p);
    }
    return p.add(m, a, b, c, d);
  }

  /** Models that will be wanted, made now rather than mid-run (a new one has to be sent to the graphics card). */
  warm(names: string[]) {
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    const all = names.map((n) => this.put(n, m));
    return () => all.forEach((p) => p.pool.remove(p));
  }

  dispose() {
    for (const p of this.pools.values()) p.dispose();
    this.pools.clear();
  }
}
