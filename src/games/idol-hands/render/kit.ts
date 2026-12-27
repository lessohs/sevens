// Loads the models (art/kit.bin, built by art/build.py). See art/lib.py for the layout.

import * as THREE from 'three';

interface Entry {
  at: number;
  nv: number;
  ni: number;
  lo: [number, number, number];
  size: [number, number, number];
  wide?: 1;
}

export class Kit {
  private geos = new Map<string, THREE.BufferGeometry>();
  constructor(
    private buf: ArrayBuffer,
    private toc: Record<string, Entry>,
    private base: number,
  ) {}

  static async load(): Promise<Kit> {
    const res = await fetch(new URL('../art/kit.bin', import.meta.url));
    if (!res.ok) throw new Error('models: ' + res.status);
    const buf = await res.arrayBuffer();
    const n = new DataView(buf).getUint32(4, true);
    const toc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as Record<string, Entry>;
    return new Kit(buf, toc, 8 + n);
  }

  get names() {
    return Object.keys(this.toc);
  }

  /** A model's shape (shared: clone it before changing it). */
  get(name: string): THREE.BufferGeometry {
    const had = this.geos.get(name);
    if (had) return had;
    const e = this.toc[name];
    if (!e) throw new Error('no model called ' + name);
    const { nv, ni, lo, size } = e;
    let o = this.base + e.at;
    const q = new Uint16Array(this.buf, o, nv * 4);
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = lo[k] + (q[i * 4 + k] / 65535) * size[k];
    o += nv * 8;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const n4 = new Int8Array(this.buf, o, nv * 4);
    const nor = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) nor[i * 3 + k] = n4[i * 4 + k] / 127;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    o += nv * 4;
    g.setAttribute('col', new THREE.BufferAttribute(new Uint8Array(this.buf, o, nv * 4), 4, true));
    o += nv * 4;
    g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(this.buf, o, nv * 4), 4, true));
    o += nv * 4;
    g.setIndex(new THREE.BufferAttribute(e.wide ? new Uint32Array(this.buf.slice(o, o + ni * 4)) : new Uint16Array(this.buf, o, ni), 1));
    g.name = name;
    g.computeBoundingSphere();
    this.geos.set(name, g);
    return g;
  }

  dispose() {
    for (const g of this.geos.values()) g.dispose();
  }
}
