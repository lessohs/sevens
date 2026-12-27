// The sky dome, the clouds, the sea, and the storm that closes round a dogfight.

import * as THREE from 'three';
import { SKY, type Air } from './air.ts';
import { LAND, type Island } from './map.ts';
import { rng } from './rules.ts';

const OUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

export function makeDome(air: Air): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: air.u, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: `${SKY}
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec3 c = skyAt(d);
        float s = max(dot(d, uSun), 0.0);
        c += uSunCol * (smoothstep(0.99925, 0.9997, s) * 9.0 + pow(s, 900.0) * 2.2);
        // High thin cloud, combed out by the wind.
        if (d.y > 0.02) {
          vec2 p = d.xz / (d.y + 0.16) * 0.11;
          float a = texture2D(uNoise, p * vec2(1.0, 2.6) + uTime * 0.0006).r, b = texture2D(uNoise, p * vec2(2.3, 6.0) - uTime * 0.0009).g;
          float wisps = smoothstep(0.52, 0.86, a * 0.68 + b * 0.42) * smoothstep(0.03, 0.22, d.y);
          c = mix(c, uSunCol * 0.35 + uHorizon * 0.72, wisps * 0.55);
        }
        gl_FragColor = vec4(c, 1.0);
        ${OUT}
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

/** The same sky as something for shiny things to reflect. Call again when the light changes; dispose the old one. */
export function makeReflection(renderer: THREE.WebGLRenderer, air: Air): THREE.WebGLRenderTarget {
  const s = new THREE.Scene(), dome = makeDome(air), sea = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(air.light.bounce).multiplyScalar(0.7) }));
  sea.position.y = -2;
  s.add(dome, sea);
  const gen = new THREE.PMREMGenerator(renderer), out = gen.fromScene(s, 0.03, 0.1, 200);
  gen.dispose();
  for (const m of [dome, sea]) {
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  }
  return out;
}

/** The sea: colour from how deep it is, foam where it meets rock, the sky and the sun lying on it. */
export class Sea {
  readonly mesh: THREE.Mesh;
  private depth: THREE.DataTexture;
  private mat: THREE.ShaderMaterial;

  constructor(private air: Air) {
    this.depth = new THREE.DataTexture(new Uint8Array(LAND.n * LAND.n), LAND.n, LAND.n, THREE.RedFormat);
    this.depth.minFilter = this.depth.magFilter = THREE.LinearFilter;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...air.u, uDepth: { value: this.depth }, uHalf: { value: LAND.half } },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${SKY}
        uniform sampler2D uDepth; uniform float uHalf; uniform vec3 uDeep, uShallow; varying vec3 vW;
        vec2 ripple(vec2 p, float t) {
          vec2 a = texture2D(uNoise, p * 0.021 + vec2(t * 0.011, t * 0.007)).rg - 0.5;
          vec2 b = texture2D(uNoise, p.yx * 0.0083 - vec2(t * 0.004, t * 0.0062)).gb - 0.5;
          vec2 c = texture2D(uNoise, p * 0.067 + vec2(-t * 0.021, t * 0.017)).ba - 0.5;
          return a * 0.9 + b * 1.2 + c * 0.5;
        }
        void main() {
          vec3 v = vW - cameraPosition;
          float d = length(v);
          v /= d;
          vec2 r = ripple(vW.xz, uTime);
          float far = 1.0 / (1.0 + d * 0.0022);
          vec3 n = normalize(vec3(r.x * 0.62 * far, 1.0, r.y * 0.62 * far));
          // Height of the sea bed, from the island's own map: 0 deep .. 1 at the waterline.
          vec2 uv = (vW.xz + uHalf) / (2.0 * uHalf);
          float bed = (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture2D(uDepth, uv + r * 0.0018).r : 0.0;
          vec3 body = mix(uDeep, uShallow, smoothstep(0.05, 0.86, bed));
          body *= 0.72 + 0.5 * texture2D(uNoise, vW.xz * 0.0019).r;
          float sunUp = clamp(uSun.y * 1.6 + 0.25, 0.0, 1.0);
          body *= (uSkyLight * 0.5 + uSunCol * 0.75 * sunUp);
          float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
          vec3 up = reflect(v, n);
          up.y = abs(up.y);
          vec3 c = mix(body, skyAt(up), clamp(fres, 0.0, 0.86));
          // The sun's road across the water, broken into glitter.
          float s = max(dot(up, uSun), 0.0);
          float glint = texture2D(uNoise, vW.xz * 0.11 + uTime * 0.03).a * texture2D(uNoise, vW.zx * 0.083 - uTime * 0.026).r;
          c += uSunCol * (pow(s, 180.0) * 5.0 * smoothstep(0.16, 0.42, glint) + pow(s, 26.0) * 0.32 * (0.35 + glint * 1.6));
          // Foam: a lacy line on the rocks that breathes in and out, and flecks on the open sea.
          float lace = texture2D(uNoise, vW.xz * 0.047 + r * 0.02).g * 0.6 + texture2D(uNoise, vW.xz * 0.13 - r * 0.03).b * 0.4;
          float swell = sin(uTime * 0.9 + texture2D(uNoise, vW.xz * 0.006).r * 14.0 - bed * 9.0) * 0.5 + 0.5;
          float edge = smoothstep(0.9, 1.0, bed + (lace - 0.5) * 0.3 + swell * 0.05);
          float flecks = smoothstep(0.72, 0.8, lace) * smoothstep(0.55, 0.75, texture2D(uNoise, vW.xz * 0.0041 + uTime * 0.002).a) * far * 0.4 * (1.0 - smoothstep(0.3, 0.7, bed));
          c = mix(c, (uSkyLight * 0.55 + uSunCol * 0.8 * sunUp), clamp(edge * 0.9 + flecks, 0.0, 1.0));
          gl_FragColor = vec4(inAir(c, vW), 1.0);
          ${OUT}
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(16000, 64).rotateX(-Math.PI / 2), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
  }

  /** A new island: read its sea bed. */
  chart(isle: Island) {
    const d = this.depth.image.data as Uint8Array;
    for (let i = 0; i < d.length; i++) d[i] = Math.max(0, Math.min(255, ((isle.height[i] + 26) / 26) * 255));
    this.depth.needsUpdate = true;
  }

  follow(cam: THREE.Vector3) {
    this.mesh.position.set(Math.round(cam.x / 50) * 50, 0, Math.round(cam.z / 50) * 50);
  }

  dispose() {
    this.depth.dispose();
    this.mat.dispose();
    this.mesh.geometry.dispose();
    void this.air;
  }
}

/** Cotton-wool clouds you can fly through: piles of soft round puffs, lit from the sun's side. */
export class Clouds {
  readonly mesh: THREE.InstancedMesh;
  private puffs: { p: THREE.Vector3; s: number; up: number; salt: number }[] = [];
  private order: number[] = [];
  private at = new THREE.Vector3(1e9, 0, 0);
  private wait = 0;
  private data: THREE.InstancedBufferAttribute;

  constructor(air: Air, seed: number) {
    const r = rng(seed ^ 0xc10d5);
    const pile = (x: number, y: number, z: number, size: number, tall: number) => {
      const n = Math.round(14 + size / 9);
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * size, edge = d / size;
        const h = Math.pow(r(), 1.4) * tall * (1 - edge * edge);
        this.puffs.push({ p: new THREE.Vector3(x + Math.cos(a) * d * 1.35, y + h, z + Math.sin(a) * d), s: size * (0.5 + r() * 0.35) * (1 - edge * 0.45), up: Math.min(1, h / tall + 0.12), salt: r() });
      }
    };
    // Great towers all round the horizon, middling ones about the island, and a few low enough to dive through.
    for (let k = 0; k < 17; k++) {
      const a = (k / 17) * Math.PI * 2 + r() * 0.3, d = 2300 + r() * 2300;
      pile(Math.cos(a) * d, 180 + r() * 160, Math.sin(a) * d, 270 + r() * 260, 330 + r() * 520);
    }
    for (let k = 0; k < 22; k++) {
      const a = r() * Math.PI * 2, d = 250 + r() * 1300;
      pile(Math.cos(a) * d, 285 + r() * 130, Math.sin(a) * d, 60 + r() * 75, 34 + r() * 60);
    }
    this.order = this.puffs.map((_, i) => i);
    const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2) as unknown as THREE.InstancedBufferGeometry);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(this.puffs.length * 4), 4);
    geo.setAttribute('aPuff', this.data);
    const more = new THREE.InstancedBufferAttribute(new Float32Array(this.puffs.length * 2), 2);
    geo.setAttribute('aMore', more);
    const mat = new THREE.ShaderMaterial({
      uniforms: air.u, transparent: true, depthWrite: false,
      vertexShader: `
        attribute vec4 aPuff; attribute vec2 aMore; varying vec2 vUv; varying vec3 vW, vR, vU, vF; varying vec2 vMore; varying float vNear;
        void main() {
          vUv = position.xy; vMore = aMore;
          vec3 to = normalize(cameraPosition - aPuff.xyz);
          vR = normalize(cross(vec3(0.0, 1.0, 0.0), to)); vU = cross(to, vR); vF = to;
          vW = aPuff.xyz + (vR * position.x + vU * position.y) * aPuff.w;
          vNear = distance(cameraPosition, aPuff.xyz) / aPuff.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        }`,
      fragmentShader: `${SKY}
        uniform vec3 uCloudLit, uCloudDark; varying vec2 vUv, vMore; varying vec3 vW, vR, vU, vF; varying float vNear;
        void main() {
          float r = length(vUv);
          vec2 q = vUv * 0.23 + vMore.y * 7.0;
          float n = texture2D(uNoise, q + uTime * 0.0012).r * 0.62 + texture2D(uNoise, q * 2.7 - uTime * 0.002).g * 0.38;
          float a = smoothstep(1.0, 0.3, r + (n - 0.5) * 1.05);
          if (a < 0.01) discard;
          vec3 nor = normalize(vR * (vUv.x + (n - 0.5) * 0.9) + vU * (vUv.y + (n - 0.5) * 0.9) + vF * sqrt(max(0.05, 1.0 - r * r)) * 0.7);
          float lit = clamp(dot(nor, uSun) * 0.5 + 0.5, 0.0, 1.0);
          lit = lit * 0.72 + vMore.x * 0.34 + (n - 0.5) * 0.3;
          vec3 c = mix(uCloudDark, uCloudLit * 1.12, smoothstep(0.22, 0.92, lit));
          // Thin edges glow when the sun's behind them.
          float back = pow(max(dot(normalize(vW - cameraPosition), uSun), 0.0), 9.0);
          c += uSunCol * uCloudLit * back * (1.0 - a) * 0.8;
          c += vec3(0.7, 0.75, 1.0) * uBolt * 0.5;
          a *= smoothstep(0.25, 1.3, vNear) * 0.93;
          gl_FragColor = vec4(inAir(c, vW), a);
          ${OUT}
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.puffs.length);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** Far puffs first, or they'd cut holes in each other. Re-sorted when you've moved a bit. */
  update(cam: THREE.Vector3, dt: number) {
    this.wait -= dt;
    if (this.wait > 0 || cam.distanceToSquared(this.at) < 30 * 30) return;
    this.wait = 0.2;
    this.at.copy(cam);
    const P = this.puffs, far = P.map((p) => p.p.distanceToSquared(cam));
    this.order.sort((a, b) => far[b] - far[a]);
    const d = this.data.array as Float32Array, m = this.mesh.geometry.getAttribute('aMore') as THREE.InstancedBufferAttribute, e = m.array as Float32Array;
    this.order.forEach((i, k) => {
      const p = P[i];
      d[k * 4] = p.p.x;
      d[k * 4 + 1] = p.p.y;
      d[k * 4 + 2] = p.p.z;
      d[k * 4 + 3] = p.s;
      e[k * 2] = p.up;
      e[k * 2 + 1] = p.salt;
    });
    this.data.needsUpdate = m.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** The wall of weather round the last fight. */
export function makeStorm(air: Air): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: air.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vW; varying vec2 vP; uniform float uStorm;
      void main() { vP = uv; vW = vec3(position.x * uStorm, position.y, position.z * uStorm); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: `${SKY}
      varying vec3 vW; varying vec2 vP;
      void main() {
        float turn = vP.x * floor(6.2832 * max(uStorm, 60.0) / 420.0 + 1.0);
        vec2 p = vec2(turn + uTime * 0.035, vW.y / 420.0);
        float a = texture2D(uNoise, p + vec2(0.0, -uTime * 0.012)).r, b = texture2D(uNoise, p * 2.6 + vec2(uTime * 0.05, uTime * 0.02)).g, c = texture2D(uNoise, p * 6.3 - vec2(uTime * 0.09, 0.0)).b;
        float n = a * 0.55 + b * 0.3 + c * 0.15;
        vec3 col = mix(vec3(0.028, 0.022, 0.06), vec3(0.2, 0.13, 0.27), smoothstep(0.34, 0.68, n));
        col += uHorizon * smoothstep(0.6, 0.8, n) * 0.28;
        // Lightning somewhere inside it.
        float cell = floor(turn * 1.5), on = step(0.95, fract(sin(cell * 91.7 + floor(uTime * 7.0) * 13.1) * 43758.5));
        float inside = smoothstep(0.5, 0.1, abs(fract(turn * 1.5) - 0.5)) * smoothstep(420.0, 260.0, vW.y);
        col += vec3(0.55, 0.6, 1.0) * (on * inside * smoothstep(0.38, 0.75, a) * 1.8 + uBolt * 0.35);
        float alpha = smoothstep(560.0, 330.0, vW.y + n * 130.0) * smoothstep(0.24, 0.5, n + 0.16) * 0.95;
        alpha *= smoothstep(4.0, 70.0, distance(vW, cameraPosition));
        gl_FragColor = vec4(mix(col, inAir(col, vW), 0.35), alpha);
        ${OUT}
      }`,
  });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 640, 96, 1, true).translate(0, 300, 0), mat);
  m.frustumCulled = false;
  m.renderOrder = 6;
  m.visible = false;
  return m;
}
