// The model shop. Every solid thing in the game (craft, villains, towers, wrecks) is put together here from lofted
// hulls, bevelled blocks, lathes and tubes, into one mesh with one material: the paint, metal, glow and surface
// pattern are stored per vertex, and moving parts are bones. So a villain is a single draw call however fancy.

import * as THREE from 'three';

/** Surface patterns the material knows how to draw (materials.ts). */
export const PAT = { plain: 0, panel: 1, window: 2, rock: 3, organic: 4, cloth: 5, paintA: 6, paintB: 7, glow: 8, skin: 9, hex: 10, deck: 11 } as const;
export type Pat = keyof typeof PAT;

export interface Look {
  c: THREE.ColorRepresentation;
  rough?: number;
  metal?: number;
  /** Glow, in multiples of the colour (HDR: 1 is bright, 6 blooms hard). */
  glow?: number;
  pat?: Pat;
}

const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const ONE = new THREE.Vector3(1, 1, 1);

export interface Section {
  /** Along the loft. */
  z: number;
  /** Half extents. */
  w: number;
  h: number;
  x?: number;
  y?: number;
  /** Roundness: 2 is an ellipse, higher is boxier, under 2 is a diamond. */
  n?: number;
  /** Turn round the loft's axis. */
  r?: number;
}

export class Kit {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private bone: number[] = [];
  private idx: number[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  /** The bone new parts hang from. */
  on = 0;
  /** Many craft in one mesh: everything hangs from this one bone whatever the parts ask for. */
  lock = -1;
  /** How finely round things are cut: 1 as drawn, less for things only ever seen at a distance. */
  fine = 1;
  /** Parts smaller than this (metres, corner to corner) are left off. */
  least = 0;
  /** Paint put on for good, for a mesh whose material has no paint slots of its own. */
  coat: { paintA: THREE.Color; paintB: THREE.Color; glow: THREE.Color; metal: number } | null = null;

  get verts() {
    return this.pos.length / 3;
  }
  private get top() {
    return this.stack[this.stack.length - 1];
  }
  /** Runs `f` with everything moved, turned (radians) and scaled. */
  at(x: number, y: number, z: number, f: () => void, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1): this {
    _e.set(rx, ry, rz, 'YXZ');
    const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    this.stack.push(this.top.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e).clone(), sc)));
    f();
    this.stack.pop();
    return this;
  }
  /** Runs `f` twice: as is, and mirrored left to right. */
  both(f: (side: 1 | -1) => void): this {
    f(1);
    this.stack.push(this.top.clone().multiply(new THREE.Matrix4().makeScale(-1, 1, 1)));
    f(-1);
    this.stack.pop();
    return this;
  }
  private cut(n: number, least = 5): number {
    return this.fine === 1 ? n : Math.max(least, Math.round(n * this.fine));
  }
  bones(i: number, f: () => void): this {
    const was = this.on;
    this.on = i;
    f();
    this.on = was;
    return this;
  }

  /** Adds raw geometry with a look (indexed or not). */
  add(g: THREE.BufferGeometry, look: Look, m?: THREE.Matrix4): this {
    const M = m ? _m.multiplyMatrices(this.top, m) : _m.copy(this.top);
    const flip = M.determinant() < 0;
    _n.getNormalMatrix(M);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const base = this.verts;
    _c.set(look.c);
    const slot = look.pat === 'paintA' || look.pat === 'paintB' || look.pat === 'glow' ? look.pat : null;
    if (this.coat && slot) _c.multiply(this.coat[slot]);
    const mr = look.rough ?? 0.5;
    const mm = this.coat && slot === 'paintA' ? Math.max(look.metal ?? 0, this.coat.metal) : look.metal ?? 0;
    const mg = look.glow ?? 0;
    const mp = PAT[look.pat ?? 'plain'];
    const own = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(M);
      this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(n, i).applyMatrix3(_n).normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      if (own) this.col.push(_c.r * own.getX(i), _c.g * own.getY(i), _c.b * own.getZ(i));
      else this.col.push(_c.r, _c.g, _c.b);
      this.mat.push(mr, mm, mg, mp);
      this.bone.push(this.lock >= 0 ? this.lock : this.on);
    }
    const ix = g.index;
    const count = ix ? ix.count : p.count;
    for (let i = 0; i < count; i += 3) {
      const a = base + (ix ? ix.getX(i) : i);
      const b = base + (ix ? ix.getX(i + 1) : i + 1);
      const c = base + (ix ? ix.getX(i + 2) : i + 2);
      if (flip) this.idx.push(a, c, b);
      else this.idx.push(a, b, c);
    }
    return this;
  }

  private put(g: THREE.BufferGeometry, look: Look, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    if (this.least > 0) {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      if (b.max.distanceTo(b.min) < this.least) {
        g.dispose();
        return this;
      }
    }
    _e.set(rx, ry, rz, 'YXZ');
    this.add(g, look, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e), ONE));
    g.dispose();
    return this;
  }

  /** A block with bevelled edges that catch the light. Full sizes. Taper shrinks the top (x and z). */
  box(w: number, h: number, d: number, look: Look, x = 0, y = 0, z = 0, o: { b?: number; rx?: number; ry?: number; rz?: number; tx?: number; tz?: number; sz?: number } = {}): this {
    return this.put(bevelBox(w, h, d, o.b ?? Math.min(w, h, d) * 0.14, o.tx ?? 1, o.tz ?? 1, o.sz ?? 0), look, x, y, z, o.rx, o.ry, o.rz);
  }
  cyl(r0: number, r1: number, h: number, look: Look, x = 0, y = 0, z = 0, o: { seg?: number; rx?: number; ry?: number; rz?: number; open?: boolean } = {}): this {
    const g = new THREE.CylinderGeometry(r1, r0, h, (o.seg ?? 16) > 6 ? this.cut(o.seg ?? 16, 7) : o.seg, 1, o.open ?? false);
    if ((o.seg ?? 16) > 6) return this.put(g, look, x, y, z, o.rx, o.ry, o.rz);
    // Five or six sides is a crystal or a bolt: hard facets, not a smooth tube.
    const f = g.toNonIndexed();
    f.computeVertexNormals();
    g.dispose();
    return this.put(f, look, x, y, z, o.rx, o.ry, o.rz);
  }
  ball(r: number, look: Look, x = 0, y = 0, z = 0, o: { sx?: number; sy?: number; sz?: number; seg?: number; rx?: number; ry?: number; rz?: number } = {}): this {
    const s = this.cut(o.seg ?? 16);
    const g = new THREE.SphereGeometry(r, s, Math.max(this.fine < 1 ? 4 : 6, Math.round(s * 0.7)));
    g.scale(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
    g.computeVertexNormals();
    return this.put(g, look, x, y, z, o.rx, o.ry, o.rz);
  }
  ring(r: number, t: number, look: Look, x = 0, y = 0, z = 0, o: { seg?: number; side?: number; rx?: number; ry?: number; rz?: number; arc?: number } = {}): this {
    return this.put(new THREE.TorusGeometry(r, t, this.cut(o.side ?? 8, 3), this.cut(o.seg ?? 24, 8), o.arc ?? Math.PI * 2), look, x, y, z, o.rx, o.ry, o.rz);
  }
  /** Spun round Y from [radius, height] pairs. */
  lathe(pts: [number, number][], look: Look, x = 0, y = 0, z = 0, o: { seg?: number; rx?: number; ry?: number; rz?: number } = {}): this {
    return this.put(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), this.cut(o.seg ?? 20)), look, x, y, z, o.rx, o.ry, o.rz);
  }
  /** A flat outline given thickness, bevelled. Drawn in x,y and centred on z. */
  plate(pts: [number, number][], t: number, look: Look, x = 0, y = 0, z = 0, o: { b?: number; rx?: number; ry?: number; rz?: number } = {}): this {
    const sh = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
    const b = o.b ?? t * 0.3;
    const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.001, t - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1, curveSegments: 6 });
    g.translate(0, 0, -(t - 2 * b) / 2);
    return this.put(g, look, x, y, z, o.rx, o.ry, o.rz);
  }
  tube(pts: [number, number, number][], r: number | ((u: number) => number), look: Look, o: { seg?: number; side?: number } = {}): this {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const seg = this.cut(o.seg ?? pts.length * 5);
    const side = this.cut(o.side ?? 8, 3);
    const g = new THREE.TubeGeometry(curve, seg, 1, side, false);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i <= seg; i++) {
      const c = curve.getPointAt(i / seg);
      const rr = typeof r === 'number' ? r : r(i / seg);
      for (let j = 0; j <= side; j++) {
        const k = i * (side + 1) + j;
        p.setXYZ(k, c.x + n.getX(k) * rr, c.y + n.getY(k) * rr, c.z + n.getZ(k) * rr);
      }
    }
    return this.put(g, look, 0, 0, 0);
  }
  /** A smooth hull through superellipse cross sections along z. */
  loft(secs: Section[], look: Look, o: { seg?: number; caps?: boolean; x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number } = {}): this {
    return this.put(loftGeo(secs, this.cut(o.seg ?? 20, 8), o.caps ?? true), look, o.x ?? 0, o.y ?? 0, o.z ?? 0, o.rx, o.ry, o.rz);
  }

  build(skinned = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 4));
    if (skinned) {
      const n = this.verts;
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        si[i * 4] = this.bone[i];
        sw[i * 4] = 1;
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    }
    g.setIndex(this.verts > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Box with chamfered edges, smooth shaded across the chamfers. `tx`/`tz` taper the top, `sz` slides it along z. */
export function bevelBox(w: number, h: number, d: number, b: number, tx = 1, tz = 1, sz = 0): THREE.BufferGeometry {
  const X = w / 2;
  const Y = h / 2;
  const Z = d / 2;
  b = Math.min(b, X * 0.95, Y * 0.95, Z * 0.95);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  // Each corner has three vertices, one on each face it touches.
  const v = (sx: number, sy: number, szz: number, face: number) => {
    const x = sx * (face === 0 ? X : X - b);
    const y = sy * (face === 1 ? Y : Y - b);
    const z = szz * (face === 2 ? Z : Z - b);
    const up = (y + Y) / (2 * Y);
    pos.push(x * (1 + (tx - 1) * up), y, z * (1 + (tz - 1) * up) + sz * up);
    nor.push(face === 0 ? sx : 0, face === 1 ? sy : 0, face === 2 ? szz : 0);
  };
  const id = (sx: number, sy: number, szz: number, f: number) => ((sx > 0 ? 4 : 0) + (sy > 0 ? 2 : 0) + (szz > 0 ? 1 : 0)) * 3 + f;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const s of [-1, 1]) for (let f = 0; f < 3; f++) v(sx, sy, s, f);
  const P = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const centre = new THREE.Vector3(0, 0, sz / 2);
  const tri = (a: number, c: number, e: number) => {
    const A = P(a);
    const n = P(c).sub(A).cross(P(e).sub(A));
    if (n.dot(A.sub(centre)) < 0) idx.push(a, e, c);
    else idx.push(a, c, e);
  };
  const quad = (a: number, c: number, e: number, f: number) => {
    tri(a, c, e);
    tri(a, e, f);
  };
  for (const s of [-1, 1]) {
    quad(id(s, -1, -1, 0), id(s, 1, -1, 0), id(s, 1, 1, 0), id(s, -1, 1, 0));
    quad(id(-1, s, -1, 1), id(1, s, -1, 1), id(1, s, 1, 1), id(-1, s, 1, 1));
    quad(id(-1, -1, s, 2), id(1, -1, s, 2), id(1, 1, s, 2), id(-1, 1, s, 2));
    for (const t of [-1, 1]) {
      quad(id(s, t, -1, 0), id(s, t, 1, 0), id(s, t, 1, 1), id(s, t, -1, 1));
      quad(id(s, -1, t, 0), id(s, 1, t, 0), id(s, 1, t, 2), id(s, -1, t, 2));
      quad(id(-1, s, t, 1), id(1, s, t, 1), id(1, s, t, 2), id(-1, s, t, 2));
      for (const u of [-1, 1]) tri(id(s, t, u, 0), id(s, t, u, 1), id(s, t, u, 2));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export function loftGeo(secs: Section[], seg: number, caps: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const m = secs.length;
  for (const s of secs) {
    const n = s.n ?? 2;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2 + (s.r ?? 0);
      const c = Math.cos(a);
      const q = Math.sin(a);
      const e = 2 / n;
      pos.push((s.x ?? 0) + s.w * Math.sign(c) * Math.pow(Math.abs(c), e), (s.y ?? 0) + s.h * Math.sign(q) * Math.pow(Math.abs(q), e), s.z);
    }
  }
  const dir = secs[m - 1].z > secs[0].z ? 1 : -1;
  const R = seg + 1;
  for (let i = 0; i < m - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * R + j;
      if (dir > 0) idx.push(a, a + 1, a + R, a + 1, a + R + 1, a + R);
      else idx.push(a, a + R, a + 1, a + 1, a + R, a + R + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Weld the seam's shading.
  const nn = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < m; i++) {
    const a = i * R;
    const b = a + seg;
    _v.set(nn.getX(a) + nn.getX(b), nn.getY(a) + nn.getY(b), nn.getZ(a) + nn.getZ(b)).normalize();
    nn.setXYZ(a, _v.x, _v.y, _v.z);
    nn.setXYZ(b, _v.x, _v.y, _v.z);
  }
  if (!caps) return g;
  // Flat ends with their own normals.
  const p2: number[] = [...pos];
  const n2: number[] = [...(nn.array as Float32Array)];
  const i2 = [...idx];
  for (const [i, sgn] of [[0, -dir], [m - 1, dir]] as const) {
    const s = secs[i];
    const c = p2.length / 3;
    p2.push(s.x ?? 0, s.y ?? 0, s.z);
    n2.push(0, 0, sgn);
    for (let j = 0; j <= seg; j++) {
      const k = (i * R + j) * 3;
      p2.push(pos[k], pos[k + 1], pos[k + 2]);
      n2.push(0, 0, sgn);
    }
    for (let j = 0; j < seg; j++) {
      if (sgn > 0) i2.push(c, c + 1 + j, c + 2 + j);
      else i2.push(c, c + 2 + j, c + 1 + j);
    }
  }
  g.dispose();
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(n2, 3));
  o.setIndex(i2);
  return o;
}
