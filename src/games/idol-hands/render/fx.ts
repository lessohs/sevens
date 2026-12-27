// Things that burn, burst, fly and sparkle: flames (each a card that always faces you, with fire painted on by a shader),
// a pool of glowing or dusty puffs, and chunks that tumble.

import * as THREE from 'three';
import { AIR_GLSL, U } from './paint.ts';

export class Flames {
  readonly mesh: THREE.InstancedMesh;
  private at: THREE.InstancedBufferAttribute;
  private dir: THREE.InstancedBufferAttribute;
  private free: number[] = [];
  private top = 0;

  constructor(cap = 96) {
    const g = new THREE.PlaneGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.dir = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('at', this.at);
    g.setAttribute('dir', this.dir);
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uTime: U.uTime, uTex: U.uTex },
        vertexShader: /* glsl */ `
          attribute vec4 at, dir; varying vec2 v; varying float vK;
          void main() {
            v = uv; vK = fract(at.x * 0.37 + at.z * 0.71);
            // A card that runs along its axis and turns to face you round it.
            vec3 a = normalize(dir.xyz + 1e-5), p = at.xyz + a * position.y * dir.w;
            vec3 s = normalize(cross(a, cameraPosition - p));
            float flat_ = 1.0 - abs(a.y);
            p += s * position.x * at.w * (1.0 + flat_ * 0.3);
            p.y += flat_ * position.y * position.y * 0.18 * dir.w;
            gl_Position = dir.w > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 v; varying float vK; uniform float uTime; uniform sampler2D uTex;
          void main() {
            float t = uTime * 1.15 + vK * 17.0;
            float n = texture2D(uTex, vec2(v.x * 0.32 + vK, v.y * 0.3 - t * 0.62)).r;
            float n2 = texture2D(uTex, vec2(v.x * 0.55 + vK * 3.0, v.y * 0.55 - t * 0.95)).g;
            float x = (v.x - 0.5) * 2.0 + (n - 0.5) * 0.75 * v.y;
            float w = mix(0.62, 0.12, pow(v.y, 1.2)) * (0.65 + 0.7 * smoothstep(0.0, 0.22, v.y));
            float body = 1.0 - smoothstep(w * 0.35, w * 1.25, abs(x));
            float f = body * (1.25 - v.y * 0.95) + (n * 0.75 + n2 * 0.45 - 0.68) * (0.4 + v.y);
            float a = smoothstep(0.3, 0.46, f) * smoothstep(0.0, 0.05, v.y);
            if (a < 0.01) discard;
            vec3 c = mix(vec3(1.5, 0.16, 0.03), vec3(2.3, 0.85, 0.12), smoothstep(0.4, 0.66, f));
            c = mix(c, vec3(2.8, 2.0, 0.85), smoothstep(0.72, 1.02, f));
            gl_FragColor = vec4(c, a);
          }`,
      }),
      cap,
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.count = cap;
    for (let i = 0; i < cap; i++) this.free.push(cap - 1 - i);
  }

  /** From a point, along a direction, `len` long and `wide` across. */
  add(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, wide: number): number {
    const i = this.free.pop();
    if (i === undefined) return -1;
    this.top = Math.max(this.top, i);
    this.set(i, x, y, z, dx, dy, dz, len, wide);
    return i;
  }

  set(i: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, wide: number) {
    if (i < 0) return;
    this.at.setXYZW(i, x, y, z, wide);
    this.dir.setXYZW(i, dx, dy, dz, len);
    this.at.needsUpdate = this.dir.needsUpdate = true;
  }

  remove(i: number) {
    if (i < 0) return;
    this.dir.setW(i, 0);
    this.dir.needsUpdate = true;
    this.free.push(i);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const PUFFS = 700;

/** Dust, sparks, confetti: little round cards thrown about by the processor, drawn in one go. */
export class Puffs {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private p = new Float32Array(PUFFS * 3);
  private c = new Float32Array(PUFFS * 4);
  private s = new Float32Array(PUFFS * 2);
  private v = new Float32Array(PUFFS * 3);
  private life = new Float32Array(PUFFS);
  private span = new Float32Array(PUFFS);
  private grav = new Float32Array(PUFFS);
  private size = new Float32Array(PUFFS);
  private grow = new Float32Array(PUFFS);
  private alpha = new Float32Array(PUFFS);
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('c', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('s', new THREE.BufferAttribute(this.s, 2).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uPx: { value: 800 }, uFog: U.uFog, uHalo: U.uHalo, uMist: U.uMist, uSun: U.uSun, uDense: U.uDense, uMistY: U.uMistY },
        vertexShader: 'attribute vec4 c; attribute vec2 s; uniform float uPx; varying vec4 vC; varying float vK; varying vec3 vW; void main() { vC = c; vK = s.y; vW = position; vec4 v = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = c.a > 0.0 ? s.x * uPx / max(0.4, -v.z) : 0.0; }',
        fragmentShader: `varying vec4 vC; varying float vK; varying vec3 vW; ${AIR_GLSL}
          void main() {
            vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q);
            // Puffs are lumpy and lit from above; sparks are hot in the middle.
            float lump = 0.12 * sin(atan(q.y, q.x) * 3.0 + vK * 40.0) + 0.08 * sin(atan(q.y, q.x) * 7.0 + vK * 90.0);
            bool hot = max(vC.r, max(vC.g, vC.b)) > 1.4;
            float a = hot ? smoothstep(1.0, 0.0, r) : smoothstep(0.95, 0.7, r + lump);
            if (a * vC.a < 0.01) discard;
            vec3 c = hot ? vC.rgb * (0.5 + smoothstep(0.7, 0.0, r) * 1.4) : vC.rgb * (0.82 - q.y * 0.26);
            gl_FragColor = vec4(hot ? c : inAir(c, vW, cameraPosition), a * vC.a);
          }`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
  }

  one(x: number, y: number, z: number, vx: number, vy: number, vz: number, col: THREE.Color, o: { size: number; life: number; grav?: number; grow?: number; alpha?: number }) {
    const i = this.next;
    this.next = (this.next + 1) % PUFFS;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.c.set([col.r, col.g, col.b, o.alpha ?? 1], i * 4);
    this.life[i] = this.span[i] = o.life;
    this.grav[i] = o.grav ?? 0;
    this.size[i] = o.size;
    this.grow[i] = o.grow ?? 0;
    this.alpha[i] = o.alpha ?? 1;
    this.s.set([o.size, Math.random()], i * 2);
  }

  /** `n` of them from one spot, going every way. */
  burst(at: THREE.Vector3, n: number, col: THREE.Color, o: { speed: number; up?: number; size: number; life: number; grav?: number; grow?: number; alpha?: number; spread?: number }) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283;
      const u = Math.random() * 2 - 1;
      const q = Math.sqrt(1 - u * u);
      const sp = o.speed * (0.4 + Math.random() * 0.8);
      const d = o.spread ?? 0.2;
      this.one(at.x + Math.cos(a) * q * d, at.y + u * d, at.z + Math.sin(a) * q * d, Math.cos(a) * q * sp, u * sp + (o.up ?? 0), Math.sin(a) * q * sp, col, { ...o, size: o.size * (0.6 + Math.random() * 0.8), life: o.life * (0.6 + Math.random() * 0.6) });
    }
  }

  update(dt: number, px: number) {
    this.points.material.uniforms.uPx.value = px;
    for (let i = 0; i < PUFFS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.span[i]);
      this.v[i * 3 + 1] -= this.grav[i] * dt;
      const drag = Math.exp(-dt * (this.grav[i] ? 0.6 : 2.6));
      for (let j = 0; j < 3; j++) {
        this.p[i * 3 + j] += this.v[i * 3 + j] * dt;
        this.v[i * 3 + j] *= drag;
      }
      this.s[i * 2] = this.size[i] * (1 + this.grow[i] * (1 - k));
      this.c[i * 4 + 3] = this.life[i] <= 0 ? 0 : this.alpha[i] * Math.min(1, k * 2.2);
    }
    for (const a of ['position', 'c', 's']) this.points.geometry.attributes[a].needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
