// Everything that bangs, smokes, sprays and flutters: smoke and fire, tracers and sparks, wingtip trails, confetti,
// the plunger on its rope, and bits of plane. All of it lives in a few big buffers, so a messy fight costs no more
// than a tidy one.

import * as THREE from 'three';
import { SKY, type Air } from './air.ts';
import type { Island } from './map.ts';
import type { PlaneModel } from './planes.ts';
import { Kit } from './props.ts';

const OUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';
const R = (a = 1) => (Math.random() - 0.5) * 2 * a;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const v1 = V(), v2 = V(), v3 = V();

/** Colour goes on top (alpha), glow is added: one blend does both. */
const BLEND = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;

export const PUFF = 0, GLOW = 1, RING = 2, PAPER = 3, FEATHER = 4, DROP = 5;

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  col: THREE.Color;
  a: number;
  kind: number;
  heat: number;
  drag: number;
  fall: number;
  rot: number;
  spin: number;
}
type BitOpts = Partial<Pick<Bit, 'life' | 'from' | 'to' | 'a' | 'kind' | 'heat' | 'drag' | 'fall' | 'spin'>> & { col?: THREE.ColorRepresentation };

class Sprites {
  readonly mesh: THREE.Mesh;
  private bits: Bit[] = [];
  private next = 0;
  private pos: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private more: THREE.InstancedBufferAttribute;
  private geo = new THREE.InstancedBufferGeometry();

  constructor(air: Air, private cap = 1500) {
    const g = this.geo, attr = () => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iPos', (this.pos = attr()));
    g.setAttribute('iCol', (this.col = attr()));
    g.setAttribute('iMore', (this.more = attr()));
    for (let i = 0; i < cap; i++) this.bits.push({ p: V(), v: V(), age: 1, life: 0, from: 1, to: 1, col: new THREE.Color(), a: 1, kind: 0, heat: 0, drag: 0, fall: 0, rot: 0, spin: 0 });
    const mat = new THREE.ShaderMaterial({
      ...BLEND, uniforms: air.u, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 iPos, iCol, iMore; varying vec2 vUv; varying vec4 vCol, vMore; varying vec3 vW, vR, vU;
        void main() {
          vUv = position.xy; vCol = iCol; vMore = iMore; vW = iPos.xyz;
          vR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float c = cos(iMore.z), s = sin(iMore.z);
          vec2 q = position.xy;
          // Paper and feathers flip over as they fall.
          if (iMore.x > 2.5 && iMore.x < 4.5) { q.y *= cos(iMore.z * 2.3 + iMore.w * 6.0); q *= iMore.x > 3.5 ? vec2(1.5, 0.55) : vec2(1.0, 0.62); }
          q = mat2(c, s, -s, c) * q;
          vec3 w = iPos.xyz + (vR * q.x + vU * q.y) * iPos.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `${SKY}
        varying vec2 vUv; varying vec4 vCol, vMore; varying vec3 vW, vR, vU;
        void main() {
          float r = length(vUv), a = 0.0; vec3 c = vCol.rgb, glow = vec3(0.0);
          float near = smoothstep(1.5, 7.0, distance(vW, cameraPosition));
          if (vMore.x < 0.5) {
            float n = texture2D(uNoise, vUv * 0.16 + vMore.w).r * 0.6 + texture2D(uNoise, vUv * 0.42 - vMore.w).g * 0.4;
            a = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.1);
            vec3 nor = normalize(vR * vUv.x + vU * (vUv.y + (n - 0.5)) + cross(vR, vU) * 0.6);
            float lit = clamp(dot(nor, uSun) * 0.5 + 0.5, 0.0, 1.0);
            c = c * (uSkyLight * 0.75 + uSunCol * (0.2 + 0.85 * lit));
            float h = vMore.y * (1.25 - r) * (0.6 + n * 0.8);
            glow = mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.78, 0.3), clamp(h, 0.0, 1.0)) * h * h * 4.5 * a * min(1.0, vCol.a * 2.0);
            c = mix(c, vec3(0.05), clamp(vMore.y, 0.0, 1.0) * 0.7);
            a *= vCol.a * near;
            glow *= near;
          } else if (vMore.x < 1.5) {
            float k = max(0.0, 1.0 - r);
            glow = c * (k * k * k * 2.2 + smoothstep(0.75, 1.0, k) * 4.0) * vCol.a;
          } else if (vMore.x < 2.5) {
            float k = smoothstep(0.7, 0.93, r) * smoothstep(1.0, 0.95, r);
            glow = c * k * vCol.a * 1.6;
          } else if (vMore.x < 4.5) {
            if (vMore.x > 3.5 && r > 1.0) discard;
            a = vCol.a;
            c *= uSkyLight * 0.7 + uSunCol * (0.45 + 0.4 * sin(vMore.z * 2.3 + vMore.w * 6.0));
          } else {
            a = smoothstep(1.0, 0.6, r) * vCol.a;
            c *= uSkyLight * 0.6 + uSunCol * 0.75;
          }
          if (a < 0.004 && dot(glow, vec3(1.0)) < 0.004) discard;
          gl_FragColor = vec4(inAir(c, vW), 1.0);
          ${OUT}
          gl_FragColor = vec4(gl_FragColor.rgb * a + glow, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  add(p: THREE.Vector3, v: THREE.Vector3 | null, o: BitOpts): Bit {
    const b = this.bits[this.next];
    this.next = (this.next + 1) % this.cap;
    b.p.copy(p);
    if (v) b.v.copy(v);
    else b.v.set(0, 0, 0);
    b.age = 0;
    b.life = o.life ?? 1;
    b.from = o.from ?? 1;
    b.to = o.to ?? b.from;
    b.col.set(o.col ?? '#ffffff');
    b.a = o.a ?? 1;
    b.kind = o.kind ?? PUFF;
    b.heat = o.heat ?? 0;
    b.drag = o.drag ?? 1;
    b.fall = o.fall ?? 0;
    b.rot = Math.random() * 6.28;
    b.spin = o.spin ?? R(0.7);
    return b;
  }

  update(dt: number) {
    let n = 0;
    const P = this.pos.array as Float32Array, C = this.col.array as Float32Array, M = this.more.array as Float32Array;
    for (const b of this.bits) {
      if (b.age >= b.life) continue;
      b.age += dt;
      const k = Math.min(1, b.age / b.life);
      b.v.y -= b.fall * dt;
      b.v.multiplyScalar(Math.exp(-b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      b.rot += b.spin * dt;
      const o = n++ * 4, ease = 1 - (1 - k) * (1 - k);
      P[o] = b.p.x;
      P[o + 1] = b.p.y;
      P[o + 2] = b.p.z;
      P[o + 3] = b.from + (b.to - b.from) * ease;
      C[o] = b.col.r;
      C[o + 1] = b.col.g;
      C[o + 2] = b.col.b;
      C[o + 3] = b.a * (b.kind === PUFF ? (1 - k) * Math.min(1, k * 12 + 0.3) : b.kind >= PAPER ? Math.min(1, (1 - k) * 4) : (1 - k) * (1 - k));
      M[o] = b.kind;
      M[o + 1] = b.heat * Math.max(0, 1 - k * 2.4);
      M[o + 2] = b.rot;
      M[o + 3] = (b.life * 7.13) % 1;
    }
    this.geo.instanceCount = n;
    for (const a of [this.pos, this.col, this.more]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = true;
    }
  }
}

/** Bright lines: tracers and sparks. Set afresh every frame. */
class Streaks {
  readonly mesh: THREE.Mesh;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private c: THREE.InstancedBufferAttribute;
  private geo = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(private cap = 700) {
    const g = this.geo, attr = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iA', (this.a = attr(3)));
    g.setAttribute('iB', (this.b = attr(3)));
    g.setAttribute('iC', (this.c = attr(4)));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 iA, iB; attribute vec4 iC; varying vec2 vUv; varying vec3 vC;
        void main() {
          vec3 p = mix(iA, iB, position.y), eye = cameraPosition - p;
          float d = length(eye);
          vec3 side = normalize(cross(iB - iA, eye));
          float w = max(iC.a, d * 0.0016);
          vUv = position.xy; vC = iC.rgb * min(1.0, iC.a / w * 1.6);
          gl_Position = projectionMatrix * viewMatrix * vec4(p + side * w * position.x, 1.0);
        }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vC;
        void main() { float k = 1.0 - vUv.x * vUv.x; gl_FragColor = vec4((vC * k + vec3(1.0) * pow(k, 6.0) * dot(vC, vec3(0.2))) * smoothstep(0.0, 0.7, vUv.y), 1.0); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  begin() {
    this.n = 0;
  }

  line(a: THREE.Vector3, b: THREE.Vector3, col: THREE.Color, glow: number, width: number) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    a.toArray(this.a.array, i * 3);
    b.toArray(this.b.array, i * 3);
    const c = this.c.array as Float32Array;
    c[i * 4] = col.r * glow;
    c[i * 4 + 1] = col.g * glow;
    c[i * 4 + 2] = col.b * glow;
    c[i * 4 + 3] = width;
  }

  done() {
    this.geo.instanceCount = this.n;
    for (const a of [this.a, this.b, this.c]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

interface Knot {
  p: THREE.Vector3;
  w: number;
  c: THREE.Color;
  a: number;
  t: number;
}

/** Long soft ribbons: the trails off the wingtips, and ropes. */
class Ribbons {
  static readonly LEN = 46;
  readonly mesh: THREE.Mesh;
  private p: THREE.BufferAttribute;
  private d: THREE.BufferAttribute;
  private c: THREE.BufferAttribute;
  private geo = new THREE.BufferGeometry();
  private used = 0;

  constructor(air: Air, private strips = 40) {
    const n = strips * Ribbons.LEN * 2, idx: number[] = [];
    for (let s = 0; s < strips; s++) for (let i = 0; i < Ribbons.LEN - 1; i++) {
      const a = (s * Ribbons.LEN + i) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const attr = (k: number) => new THREE.BufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', (this.p = attr(3)));
    this.geo.setAttribute('aDir', (this.d = attr(4)));
    this.geo.setAttribute('aCol', (this.c = attr(4)));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      ...BLEND, uniforms: air.u, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 aDir, aCol; varying vec4 vCol; varying float vS; varying vec3 vW;
        void main() {
          vec3 eye = cameraPosition - position; float d = length(eye);
          float w = aDir.w == 0.0 ? 0.0 : sign(aDir.w) * max(abs(aDir.w), d * 0.0011);
          vCol = aCol; vCol.a *= min(1.0, abs(aDir.w) / max(abs(w), 0.0001) * 1.5); vS = sign(aDir.w);
          vec3 side = cross(aDir.xyz, eye); float l = length(side);
          vW = position + (l > 0.0001 ? side / l : vec3(0.0)) * w;
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        }`,
      fragmentShader: `${SKY}
        varying vec4 vCol; varying float vS; varying vec3 vW;
        void main() {
          float a = vCol.a * smoothstep(1.0, 0.35, abs(vS));
          if (a < 0.004) discard;
          gl_FragColor = vec4(inAir(vCol.rgb * (uSkyLight * 0.55 + uSunCol * 0.6), vW), 1.0);
          ${OUT}
          gl_FragColor = vec4(gl_FragColor.rgb * a, a);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  begin() {
    this.used = 0;
  }

  strip(list: readonly Knot[]) {
    if (this.used >= this.strips || list.length < 2) return;
    const L = Ribbons.LEN, base = this.used++ * L * 2, P = this.p.array as Float32Array, D = this.d.array as Float32Array, C = this.c.array as Float32Array, m = Math.min(L, list.length);
    for (let i = 0; i < L; i++) {
      const j = Math.min(i, m - 1), k = list[j], a = list[Math.max(0, j - 1)].p, b = list[Math.min(m - 1, j + 1)].p;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, w = i < m ? k.w : 0, al = i < m ? k.a : 0;
      for (let s = 0; s < 2; s++) {
        const o = base + i * 2 + s;
        P[o * 3] = k.p.x;
        P[o * 3 + 1] = k.p.y;
        P[o * 3 + 2] = k.p.z;
        D[o * 4] = dx;
        D[o * 4 + 1] = dy;
        D[o * 4 + 2] = dz;
        D[o * 4 + 3] = s ? w : -w;
        C[o * 4] = k.c.r;
        C[o * 4 + 1] = k.c.g;
        C[o * 4 + 2] = k.c.b;
        C[o * 4 + 3] = al;
      }
    }
  }

  done() {
    const n = this.used * Ribbons.LEN;
    this.geo.setDrawRange(0, this.used * (Ribbons.LEN - 1) * 6);
    for (const a of [this.p, this.d, this.c]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 2 * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

/** What comes off one wingtip. */
export class Trail {
  readonly knots: Knot[] = [];
  private since = 0;

  /** `boost` 0..1 paints it in the pilot's colour; `load` 0..1 is white vapour from pulling hard. */
  update(p: THREE.Vector3, dt: number, colour: THREE.Color, boost: number, load: number, on: boolean) {
    const life = 1.15;
    for (const k of this.knots) {
      k.t += dt;
      const f = Math.max(0, 1 - k.t / life);
      k.a = Math.min(k.a, f * 0.9);
      k.w += dt * 0.12;
    }
    while (this.knots.length && this.knots[this.knots.length - 1].t > life) this.knots.pop();
    if (!on) {
      if (this.knots.length && this.knots[0].t > life) this.knots.length = 0;
      return;
    }
    const head = this.knots[0];
    this.since += dt;
    const vapour = Math.max(0, load - 0.55) * 1.4, a = Math.max(boost * 0.85, vapour * 0.6, 0.02);
    if (!head || this.since > 0.028) {
      this.since = 0;
      const k: Knot = this.knots.length >= Ribbons.LEN ? this.knots.pop()! : { p: V(), w: 0, c: new THREE.Color(), a: 0, t: 0 };
      this.knots.unshift(k);
    }
    const k = this.knots[0];
    k.p.copy(p);
    k.w = 0.1 + boost * 0.3 + vapour * 0.1;
    k.c.set('#ffffff').lerp(colour, boost > 0.1 ? 0.9 : 0);
    k.a = a;
    k.t = 0;
  }
}

interface Chunk {
  o: THREE.Group;
  v: THREE.Vector3;
  w: THREE.Vector3;
  t: number;
  puff: number;
}
interface Flare {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  puff: number;
}
interface Spark {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  life: number;
  col: THREE.Color;
}
export interface Rope {
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** 0 slack .. 1 tight. */
  tight: number;
}

const HOT = new THREE.Color('#ffc35a'), PARTY = ['#ff4d4d', '#ffc21a', '#34c8ff', '#4bdc7a', '#c17bff', '#ff8ac2', '#ffffff'];

export class Fx {
  readonly group = new THREE.Group();
  readonly bits: Sprites;
  private lines = new Streaks();
  private ribbons: Ribbons;
  private chunks: Chunk[] = [];
  private sparks: Spark[] = [];
  private plungers: THREE.Mesh[] = [];
  private flying: Flare[] = [];
  private darts: THREE.Mesh[] = [];
  private dart: THREE.BufferGeometry;
  private puff = 0;
  private rubber: THREE.Material;
  private plunger: THREE.BufferGeometry;
  private knots: Knot[][] = [];

  constructor(air: Air) {
    this.bits = new Sprites(air);
    this.ribbons = new Ribbons(air);
    this.rubber = air.airy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), undefined, 'plunger');
    // Pointing down -z: a wooden stick with a red rubber cup.
    this.plunger = new Kit().put(new THREE.CylinderGeometry(0.09, 0.09, 2.2, 8).rotateX(Math.PI / 2).translate(0, 0, 1.5), '#c08a4a').put(new THREE.SphereGeometry(0.72, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(Math.PI / 2).translate(0, 0, 0), '#c81e1e', '#ff5a4a').done();
    // A fat red rocket, like off a fairground ride. Also pointing down -z.
    this.dart = new Kit().put(new THREE.CylinderGeometry(0.42, 0.42, 2.6, 12).rotateX(Math.PI / 2), '#d8321f', '#ef5a44').put(new THREE.ConeGeometry(0.42, 1.1, 12).rotateX(-Math.PI / 2).translate(0, 0, -1.85), '#f4ead2')
      .put(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12).rotateX(Math.PI / 2).translate(0, 0, -0.9), '#f4ead2').box(1.9, 0.08, 0.8, 0, 0, 1, '#2b3a5a').box(0.08, 1.9, 0.8, 0, 0, 1, '#2b3a5a').done();
    this.group.add(this.bits.mesh, this.lines.mesh, this.ribbons.mesh);
  }

  // --- Moments --------------------------------------------------------------------------------------------------

  spark(p: THREE.Vector3, v: THREE.Vector3, n: number, spread: number, col: THREE.Color = HOT, life = 0.5) {
    for (let i = 0; i < n && this.sparks.length < 320; i++) this.sparks.push({ p: p.clone(), v: V(R(spread), R(spread), R(spread)).add(v), t: 0, life: life * (0.5 + Math.random()), col });
  }

  hit(p: THREE.Vector3, v: THREE.Vector3) {
    this.spark(p, v2.copy(v).multiplyScalar(0.7), 7, 34);
    this.bits.add(p, v, { life: 0.12, from: 3.4, to: 5, col: '#ffb04a', kind: GLOW });
    this.bits.add(p, v1.copy(v).multiplyScalar(0.6), { life: 0.6, from: 0.8, to: 2.6, col: '#5a5048', a: 0.6 });
  }

  ping(p: THREE.Vector3, v: THREE.Vector3) {
    this.spark(p, v2.copy(v).multiplyScalar(0.8), 5, 46, new THREE.Color('#bfe8ff'), 0.3);
    this.bits.add(p, v, { life: 0.16, from: 1, to: 6, col: '#d8f2ff', kind: RING });
  }

  dust(p: THREE.Vector3, water: boolean) {
    if (water) {
      this.bits.add(p, v1.set(0, 15, 0), { life: 0.55, from: 0.4, to: 1.7, col: '#eefbff', a: 0.85, drag: 2, fall: 24 });
    } else {
      this.bits.add(p, v1.set(R(2), 4, R(2)), { life: 0.8, from: 0.6, to: 3.2, col: '#d59a6a', a: 0.7, drag: 2 });
      this.spark(p, v2.set(0, 6, 0), 2, 14, HOT, 0.25);
    }
  }

  muzzle(p: THREE.Vector3, v: THREE.Vector3) {
    this.bits.add(p, v, { life: 0.06, from: 1.5 + Math.random(), to: 0.6, col: '#ffc45a', kind: GLOW, drag: 0 });
  }

  boom(p: THREE.Vector3, v: THREE.Vector3, col: string, water: boolean) {
    const slow = v1.copy(v).multiplyScalar(0.22).clone();
    this.bits.add(p, slow, { life: 0.35, from: 30, to: 12, col: '#ffd9a0', kind: GLOW });
    this.bits.add(p, null, { life: 0.5, from: 3, to: 34, col: '#ffe2b8', kind: RING });
    for (let i = 0; i < 16; i++) this.bits.add(v2.set(R(3), R(3), R(3)).add(p), v3.set(R(17), R(15) + 4, R(17)).add(slow), { life: 0.9 + Math.random() * 1.5, from: 1.6, to: 6 + Math.random() * 5, col: i % 3 ? '#4a423e' : '#786a60', a: 0.9, heat: 1.5, drag: 1.7, fall: -3 });
    for (let i = 0; i < 12; i++) this.bits.add(p, v3.set(R(24), 6 + R(22), R(24)).add(slow), { life: 2 + Math.random() * 1.6, from: 0.35, to: 0.35, col: i % 2 ? col : '#f7edd8', kind: PAPER, drag: 1.3, fall: 10, spin: R(12) });
    this.spark(p, slow, 34, 62, HOT, 0.95);
    if (water) this.splash(p, 2);
  }

  /** A rocket going off. */
  burst(p: THREE.Vector3) {
    this.bits.add(p, null, { life: 0.3, from: 22, to: 9, col: '#ffcf8a', kind: GLOW });
    this.bits.add(p, null, { life: 0.4, from: 2, to: 24, col: '#ffe9c8', kind: RING });
    for (let i = 0; i < 10; i++) this.bits.add(v2.set(R(2), R(2), R(2)).add(p), v3.set(R(15), R(15) + 3, R(15)), { life: 0.7 + Math.random(), from: 1.3, to: 5 + Math.random() * 3, col: i % 2 ? '#57504c' : '#8d847c', a: 0.85, heat: 1.3, drag: 2, fall: -3 });
    this.spark(p, v2.set(0, 4, 0), 26, 56, HOT, 0.7);
  }

  /** Six burning flares, thrown out behind in a fan. */
  flares(p: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3) {
    for (let i = 0; i < 6; i++) this.flying.push({ p: p.clone(), v: V((i - 2.5) * 11, -7 - Math.random() * 5, 12 + Math.random() * 8).applyQuaternion(q).addScaledVector(v, 0.62), t: -i * 0.07, puff: 0 });
  }

  /** The rockets in the air, wherever they are now, and the smoke they leave. */
  rockets(list: readonly { p: THREE.Vector3; v: THREE.Vector3 }[], ahead: number, dt: number) {
    const smoke = (this.puff -= dt) < 0;
    if (smoke) this.puff = 0.022;
    list.forEach((k, i) => {
      let m = this.darts[i];
      if (!m) {
        m = this.darts[i] = new THREE.Mesh(this.dart, this.rubber);
        m.castShadow = true;
        this.group.add(m);
      }
      m.visible = true;
      m.position.copy(k.p).addScaledVector(k.v, ahead);
      m.quaternion.setFromUnitVectors(v2.set(0, 0, -1), v1.copy(k.v).normalize());
      const tail = v3.copy(v1).multiplyScalar(-2).add(m.position).clone();
      if (smoke) {
        this.smoke(tail, v2.set(0, 0, 0), '#efe6da', 1.3, 0.75, 0.9, 1.5);
        this.bits.add(tail, k.v, { life: 0.07, from: 3.4, to: 1.4, col: '#ffa63e', kind: GLOW, drag: 0 });
      }
    });
    for (let i = list.length; i < this.darts.length; i++) this.darts[i].visible = false;
  }

  splash(p: THREE.Vector3, k = 1) {
    const at = v2.set(p.x, 0.4, p.z).clone();
    for (let i = 0; i < 12 * k; i++) {
      const a = Math.random() * 6.28, o = Math.random() * 5 * k;
      this.bits.add(v3.set(Math.cos(a) * o * 0.4, 0, Math.sin(a) * o * 0.4).add(at), v1.set(Math.cos(a) * o, 16 + Math.random() * 20 * k, Math.sin(a) * o), { life: 1 + Math.random() * 0.8, from: 1, to: 3.5 * k + Math.random() * 2, col: '#f2fcff', a: 0.85, drag: 0.9, fall: 30 });
      this.bits.add(at, v1.set(R(14 * k), 14 + Math.random() * 22, R(14 * k)), { life: 1.4, from: 0.22, to: 0.1, col: '#ffffff', kind: DROP, drag: 0.3, fall: 34 });
    }
  }

  /** Spray thrown up behind a plane that's skimming the water, or dust off the rock. */
  spray(p: THREE.Vector3, v: THREE.Vector3, k: number, water: boolean) {
    if (water) {
      this.bits.add(v2.set(p.x + R(2.4), 0.3, p.z + R(2.4)), v1.copy(v).multiplyScalar(0.22).add(v3.set(R(5), 7 + Math.random() * 9 * k, R(5))), { life: 0.75 + Math.random() * 0.4, from: 0.6, to: 3 + k * 1.6, col: '#f2fcff', a: 0.55 * k, drag: 1.1, fall: 20 });
    } else this.bits.add(p, v1.set(R(3), R(3), R(3)).addScaledVector(v, 0.1), { life: 0.9, from: 0.7, to: 3, col: '#e0ac7c', a: 0.3 * k, drag: 1.4 });
  }

  pop(p: THREE.Vector3, kind: 'balloon' | 'bullseye' | 'goose', col: string) {
    this.bits.add(p, null, { life: 0.22, from: 2, to: 9, col: '#ffffff', kind: RING });
    const n = kind === 'goose' ? 46 : kind === 'bullseye' ? 22 : 16;
    for (let i = 0; i < n; i++) {
      const goose = kind === 'goose', c = goose ? (i % 3 ? '#ffd23f' : '#fff3c0') : kind === 'balloon' ? (i % 2 ? col : PARTY[i % 7]) : i % 2 ? '#e8352b' : '#f7edd8';
      this.bits.add(v2.set(R(2), R(2), R(2)).add(p), v1.set(R(20), R(20) + 5, R(20)), { life: (goose ? 3 : 1.6) + Math.random(), from: goose ? 0.7 : 0.42, col: c, kind: goose ? FEATHER : PAPER, drag: 2.2, fall: goose ? 3 : 8, spin: R(9) });
    }
    if (kind === 'goose') this.bits.add(p, null, { life: 0.5, from: 16, to: 6, col: '#ffd76a', kind: GLOW });
  }

  /** Through a gate: a ring of sparkle. */
  gate(p: THREE.Vector3, q: THREE.Quaternion, r: number, col: string) {
    const c = new THREE.Color(col).lerp(new THREE.Color('#ffffff'), 0.4);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283, d = v2.set(Math.cos(a), Math.sin(a), 0).applyQuaternion(q).clone();
      this.sparks.push({ p: v1.copy(p).addScaledVector(d, r).clone(), v: d.clone().multiplyScalar(-9 - Math.random() * 15), t: 0, life: 0.5 + Math.random() * 0.4, col: c });
    }
  }

  confetti(p: THREE.Vector3, n: number, up = 18) {
    for (let i = 0; i < n; i++) this.bits.add(v2.set(R(3), R(1), R(3)).add(p), v1.set(R(9), up * (0.6 + Math.random() * 0.8), R(9)), { life: 3.2 + Math.random() * 2, from: 0.17, col: PARTY[i % 7], kind: PAPER, drag: 1.5, fall: 9, spin: R(10) });
  }

  smoke(p: THREE.Vector3, v: THREE.Vector3, col: string, size: number, a: number, heat = 0, life = 1.5) {
    this.bits.add(v2.set(R(0.3), R(0.3), R(0.3)).add(p), v1.copy(v).multiplyScalar(0.25).add(v3.set(R(1.6), 1.5 + R(1), R(1.6))), { life: life * (0.8 + Math.random() * 0.4), from: size * 0.4, to: size * 2.2, col, a, heat, drag: 1.3, fall: -1.5 });
  }

  /** The plane comes apart. */
  wreck(model: PlaneModel, p: THREE.Vector3, v: THREE.Vector3) {
    model.group.updateMatrixWorld();
    for (const part of model.parts) {
      const g = part.geometry, o = new THREE.Group(), m = new THREE.Mesh(g, part.material);
      if (!g.boundingSphere) g.computeBoundingSphere();
      const c = g.boundingSphere!.center;
      m.position.copy(c).negate();
      m.castShadow = true;
      o.add(m);
      o.position.copy(c).applyQuaternion(model.group.quaternion).add(p);
      o.quaternion.copy(model.group.quaternion);
      this.group.add(o);
      this.chunks.push({ o, v: v.clone().multiplyScalar(0.62).add(V(R(20), 8 + R(14), R(20))), w: V(R(9), R(9), R(9)), t: 0, puff: 0 });
    }
  }

  // --- Every frame ----------------------------------------------------------------------------------------------

  update(dt: number, isle: Island, bullets: readonly { p: THREE.Vector3; v: THREE.Vector3; by: number }[], colourOf: (id: number) => THREE.Color, trails: Iterable<Trail>, ropes: readonly Rope[]) {
    for (const c of this.chunks) {
      c.t += dt;
      c.v.y -= 26 * dt;
      c.v.multiplyScalar(Math.exp(-0.25 * dt));
      c.o.position.addScaledVector(c.v, dt);
      const a = c.w.length();
      c.o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(v1.copy(c.w).divideScalar(a || 1), a * dt));
      if ((c.puff -= dt) < 0) {
        c.puff = 0.055;
        this.smoke(c.o.position, c.v, '#4a4440', 1.5, 0.75, c.t < 1.6 ? 1.1 : 0, 1.7);
      }
      const p = c.o.position, g = Math.max(0, isle.ground(p.x, p.z));
      if (p.y < g || c.t > 9) {
        if (p.y < g && g <= 0) this.splash(p, 0.6);
        else for (let i = 0; i < 4; i++) this.dust(p, false);
        c.t = 99;
        this.group.remove(c.o);
      }
    }
    this.chunks = this.chunks.filter((c) => c.t < 90);
    for (const f of this.flying) {
      f.t += dt;
      if (f.t < 0) continue;
      f.v.multiplyScalar(Math.exp(-1.1 * dt)).y -= 15 * dt;
      f.p.addScaledVector(f.v, dt);
      if ((f.puff -= dt) < 0) {
        f.puff = 0.035;
        const k = Math.max(0.2, 1 - f.t / 3.2);
        this.bits.add(f.p, f.v, { life: 0.09, from: (4.5 + Math.random() * 2.5) * k, to: 2.5 * k, col: '#ffd58a', kind: GLOW, drag: 0 });
        this.smoke(f.p, f.v, '#f2ebe0', 0.7, 0.5 * k, 0, 1.3);
      }
    }
    if (this.flying.length) this.flying = this.flying.filter((f) => f.t < 3.2);

    this.lines.begin();
    for (const b of bullets) this.lines.line(v1.copy(b.v).multiplyScalar(-0.034).add(b.p), b.p, colourOf(b.by), 5.5, 0.17);
    for (const s of this.sparks) {
      s.t += dt;
      s.v.y -= 22 * dt;
      s.v.multiplyScalar(Math.exp(-1.6 * dt));
      s.p.addScaledVector(s.v, dt);
      const k = 1 - s.t / s.life;
      if (k > 0) this.lines.line(v1.copy(s.v).multiplyScalar(-0.035).add(s.p), s.p, s.col, 5 * k, 0.09);
    }
    if (this.sparks.length) this.sparks = this.sparks.filter((s) => s.t < s.life);
    this.lines.done();

    this.ribbons.begin();
    ropes.forEach((r, i) => this.rope(r, i));
    for (let i = ropes.length; i < this.plungers.length; i++) this.plungers[i].visible = false;
    for (const t of trails) this.ribbons.strip(t.knots);
    this.ribbons.done();
    this.bits.update(dt);
  }

  private rope(r: Rope, i: number) {
    const N = 16, list = (this.knots[i] ??= Array.from({ length: N + 1 }, (_, k) => ({ p: V(), w: 0.13, c: new THREE.Color(k % 2 ? '#e8c890' : '#a87a44'), a: 1, t: 0 })));
    const len = r.a.distanceTo(r.b), sag = (1 - r.tight) * len * 0.22, wob = performance.now() * 0.02;
    for (let k = 0; k <= N; k++) {
      const f = k / N, s = Math.sin(f * Math.PI);
      list[k].p.lerpVectors(r.a, r.b, f);
      list[k].p.y -= s * sag;
      list[k].p.x += Math.sin(wob + f * 9) * s * (0.25 + sag * 0.12);
    }
    this.ribbons.strip(list);
    let m = this.plungers[i];
    if (!m) {
      m = this.plungers[i] = new THREE.Mesh(this.plunger, this.rubber);
      m.castShadow = true;
      this.group.add(m);
    }
    m.visible = true;
    m.position.copy(r.b);
    m.quaternion.setFromUnitVectors(v2.set(0, 0, 1), v1.copy(r.a).sub(r.b).normalize());
  }

  clear() {
    for (const c of this.chunks) this.group.remove(c.o);
    this.chunks = [];
    this.sparks = [];
    this.flying = [];
  }

  dispose() {
    for (const m of [this.bits.mesh, this.lines.mesh, this.ribbons.mesh]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.plunger.dispose();
    this.dart.dispose();
    this.rubber.dispose();
  }
}
