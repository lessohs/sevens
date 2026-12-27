// Everything that isn't a thing: the dome with its clouds and far hills, the sea of mist (or water, or lava, or cloud)
// far below, what drifts in the air, and the sun with its shadows.

import * as THREE from 'three';
import type { Mood } from './looks.ts';
import { AIR_GLSL, U } from './paint.ts';

const DOME_FRAG = /* glsl */ `
varying vec3 vDir;
uniform sampler2D uTex;
uniform vec3 uZenith, uHorizon, uCloud, uHills, uFog, uHalo, uSunCol, uSun;
uniform float uClouds, uStars, uHillsUp, uTime;
float ridge(float a, float k, float o) {
  float u = a / 6.28318 * k + o;
  return texture2D(uTex, vec2(u, 0.31 + o)).r * 0.65 + texture2D(uTex, vec2(u * 3.0, 0.77 + o)).b * 0.25 + texture2D(uTex, vec2(u * 7.0, 0.13)).g * 0.1;
}
void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  float s = max(0.0, dot(d, uSun));
  vec3 c = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.85, up), 0.72));
  c = mix(c, uFog, smoothstep(0.16, -0.04, up) * 0.85);
  c = mix(c, uHalo, pow(s, 6.0) * 0.5);
  c += uHalo * pow(s, 60.0) * 0.6;
  // Stars, where it's dark enough.
  if (uStars > 0.01 && up > 0.0) {
    vec3 q = floor(d * 190.0);
    float h = fract(sin(dot(q, vec3(12.9, 78.2, 37.7))) * 43758.5);
    float tw = 0.6 + 0.4 * sin(uTime * 2.0 + h * 90.0);
    c += vec3(1.0, 0.92, 0.85) * smoothstep(0.9972, 1.0, h) * smoothstep(0.05, 0.5, up) * uStars * tw * 1.6;
  }
  // Painted clouds: big soft banks with a lit rim toward the sun.
  if (up > 0.0) {
    vec2 p = d.xz / (up + 0.22);
    vec2 w = vec2(uTime * 0.0035, uTime * 0.0012);
    float n = texture2D(uTex, p * 0.07 + w).b * 0.55 + texture2D(uTex, p * 0.16 - w * 1.4 + 0.3).r * 0.32 + texture2D(uTex, p * 0.42 + 0.6).g * 0.13;
    float n2 = texture2D(uTex, p * 0.07 + w + uSun.xz * 0.018).b * 0.55 + texture2D(uTex, p * 0.16 - w * 1.4 + 0.3 + uSun.xz * 0.02).r * 0.32 + 0.065;
    float k = mix(0.78, 0.36, uClouds);
    float a = smoothstep(k, k + 0.2, n) * smoothstep(0.02, 0.2, up);
    float lit = clamp((n - n2) * 3.4 + 0.55, 0.0, 1.0);
    vec3 cc = mix(mix(uZenith, uCloud, 0.45), uCloud * (0.9 + 0.35 * pow(s, 3.0)), lit);
    c = mix(c, cc, a * 0.88);
  }
  c += uSunCol * smoothstep(0.9985, 0.9993, s) * 1.4;
  // Hills beyond hills, each paler than the last.
  float az = atan(d.z, d.x);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float top = uHillsUp * (0.55 + 0.75 * ridge(az, 3.0 - f, f * 0.37)) * (1.0 - f * 0.27) - 0.03;
    float m = smoothstep(top + 0.004, top - 0.004, up);
    vec3 hc = mix(uHills, mix(uFog, uHalo, pow(s, 3.0) * 0.4), 0.72 - f * 0.17 + 0.25 * smoothstep(top, -0.06, up));
    c = mix(c, hc, m);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const SEA_FRAG = /* glsl */ `
varying vec3 vW;
uniform sampler2D uTex;
uniform vec3 uA, uB, uSunCol, uSky, uHorizon, uZenith; uniform vec4 uSeas; uniform float uTime;
${AIR_GLSL}
void main() {
  vec2 p = vW.xz;
  vec3 V = normalize(cameraPosition - vW);
  float t = uTime;
  vec4 a = texture2D(uTex, p * 0.006 + vec2(t * 0.004, t * 0.0016));
  vec4 b = texture2D(uTex, p * 0.017 - vec2(t * 0.007, -t * 0.003) + a.rg * 0.07);
  vec4 e = texture2D(uTex, p * 0.05 + vec2(-t * 0.01, t * 0.006) + b.rg * 0.05);
  // Mist: slow folds.
  float n = a.b * 0.5 + b.r * 0.35 + e.r * 0.15;
  vec3 mist = mix(uB, uA, smoothstep(0.25, 0.75, n));
  // Water: dark, with the sky lying on it in broken strokes.
  float r = e.g * 0.6 + b.g * 0.4;
  float fres = 0.1 + 0.9 * pow(1.0 - max(0.0, V.y), 3.0);
  vec3 N = normalize(vec3((e.r - 0.5) * 0.34, 1.0, (b.r - 0.5) * 0.34));
  vec3 H = normalize(uSun + V);
  vec3 water = mix(uB, uA, r * 0.8) + mix(uHorizon, uZenith, 0.35) * fres * smoothstep(0.3, 0.75, r + 0.12) * 0.62;
  water += uSunCol * pow(max(0.0, dot(N, H)), 180.0) * 2.5;
  // Lava: black crust, white-hot seams that crawl.
  float seam = abs(b.b - 0.5) * 2.0, seam2 = abs(e.r - 0.5) * 2.0;
  float hot = pow(1.0 - min(seam, 1.0), 5.0) + 0.5 * pow(1.0 - min(seam2, 1.0), 7.0) + smoothstep(0.62, 0.95, a.r) * 0.55;
  vec3 lava = uB * (0.25 + 0.6 * e.g) + uA * vec3(1.0, 0.62, 0.45) * hot * (1.9 + 0.5 * sin(t * 0.7 + a.r * 9.0));
  // Cloud tops: bright heads, blue hollows.
  float puff = smoothstep(0.18, 0.82, a.b * 0.42 + b.b * 0.34 + e.r * 0.24);
  float puff2 = smoothstep(0.18, 0.82, a.b * 0.42 + texture2D(uTex, (p + uSun.xz * 5.0) * 0.017 - vec2(t * 0.007, -t * 0.003) + a.rg * 0.07).b * 0.34 + 0.12);
  vec3 cloud = mix(uB, uA, clamp(puff + (puff - puff2) * 1.6, 0.0, 1.0)) * (0.86 + 0.16 * puff);
  vec3 c = mist * uSeas.x + water * uSeas.y + lava * uSeas.z + cloud * uSeas.w;
  vec3 d = vW - cameraPosition;
  float far = length(d);
  float k = 1.0 - exp(-pow(max(0.0, far - 16.0) * uDense * 0.72, 1.5));
  gl_FragColor = vec4(mix(c, airColor(d / far), k), 1.0);
}`;

export class Sky {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight('#ffffff', 1);
  private dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private sea: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private motes: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private depth = 15;

  constructor(motes = 900) {
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 40, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uTex: U.uTex, uTime: U.uTime, uFog: U.uFog, uHalo: U.uHalo, uSun: U.uSun, uSunCol: U.uSunCol,
          uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uHills: { value: new THREE.Color() },
          uClouds: { value: 0 }, uStars: { value: 0 }, uHillsUp: { value: 0 },
        },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
        fragmentShader: DOME_FRAG,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    const dome = this.dome.material.uniforms;
    this.sea = new THREE.Mesh(
      new THREE.CircleGeometry(620, 48).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: {
          uTex: U.uTex, uTime: U.uTime, uFog: U.uFog, uHalo: U.uHalo, uMist: U.uMist, uSun: U.uSun, uDense: U.uDense, uMistY: U.uMistY, uSunCol: U.uSunCol, uSky: U.uSky,
          uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uSeas: { value: new THREE.Vector4(1, 0, 0, 0) }, uHorizon: dome.uHorizon, uZenith: dome.uZenith,
        },
        vertexShader: 'varying vec3 vW; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vW = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
        fragmentShader: SEA_FRAG,
      }),
    );
    this.sea.frustumCulled = false;
    this.sea.renderOrder = 5; // after the solid things, so what they hide costs nothing

    const g = new THREE.BufferGeometry();
    const p = new Float32Array(motes * 3);
    const k = new Float32Array(motes);
    for (let i = 0; i < motes; i++) {
      p[i * 3] = Math.random();
      p[i * 3 + 1] = Math.random();
      p[i * 3 + 2] = Math.random();
      k[i] = Math.random();
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('k', new THREE.BufferAttribute(k, 1));
    this.motes = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: U.uTime, uCol: { value: new THREE.Color() }, uMove: { value: new THREE.Vector4() }, uMany: { value: 0 }, uPx: { value: 800 } },
        vertexShader: /* glsl */ `
          attribute float k; uniform float uTime, uMany, uPx; uniform vec4 uMove; varying float vA; varying float vK;
          void main() {
            vec3 box = vec3(46.0, 24.0, 46.0);
            vec3 p = position * box;
            p.y -= uTime * uMove.x * (0.6 + k * 0.8);
            p.x += uTime * uMove.y * (0.5 + k) + sin(uTime * (0.5 + k) + k * 40.0) * 0.7;
            p.z += sin(uTime * (0.4 + k * 0.6) + k * 90.0) * 0.7;
            p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5;
            vec4 v = viewMatrix * vec4(p + cameraPosition, 1.0);
            gl_Position = projectionMatrix * v;
            float far = length(p.xz) / 23.0;
            vA = step(k, uMany) * (1.0 - smoothstep(0.6, 1.0, far)) * smoothstep(0.6, 2.5, -v.z) * (0.45 + 0.55 * abs(sin(uTime * (1.0 + k * 1.7) + k * 60.0)));
            vK = k;
            gl_PointSize = min(26.0, uMove.z * (0.6 + k * 0.9) * uPx / max(0.5, -v.z));
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uCol; uniform vec4 uMove; varying float vA; varying float vK;
          void main() {
            vec2 q = gl_PointCoord * 2.0 - 1.0;
            float a = smoothstep(1.0, 0.25, length(q)) * vA;
            if (a < 0.01) discard;
            gl_FragColor = vec4(uCol * (0.7 + uMove.w), a * 0.9);
          }`,
      }),
    );
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 8;
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(2048, 2048);
    s.camera.near = 1;
    s.camera.far = 190;
    s.bias = -0.0006;
    s.normalBias = 0.05;
    s.radius = 3;
    this.group.add(this.dome, this.sea, this.motes, this.sun, this.sun.target);
  }

  setShadow(size: number, reach: number) {
    const s = this.sun.shadow;
    this.sun.castShadow = size > 0;
    if (size > 0 && s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    Object.assign(s.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    s.camera.updateProjectionMatrix();
  }

  set(m: Mood, level: number, px: number) {
    const d = this.dome.material.uniforms;
    d.uZenith.value.copy(m.c.zenith);
    d.uHorizon.value.copy(m.c.horizon);
    d.uCloud.value.copy(m.c.cloud);
    d.uHills.value.copy(m.c.hills);
    d.uClouds.value = m.n.clouds;
    d.uStars.value = m.n.stars;
    d.uHillsUp.value = m.n.hillsUp;
    const s = this.sea.material.uniforms;
    s.uA.value.copy(m.c.seaA);
    s.uB.value.copy(m.c.seaB);
    s.uSeas.value.copy(m.seas);
    this.depth = m.n.sea;
    this.sea.position.y = level - this.depth;
    const q = this.motes.material.uniforms;
    q.uCol.value.copy(m.drift.col);
    q.uMove.value.set(m.drift.fall, m.drift.blow, m.drift.size, m.drift.glow);
    q.uMany.value = m.drift.many;
    q.uPx.value = px;
  }

  /** Keeps the sea and the shadows under the player. The shadow box moves in whole texels so edges don't crawl. */
  follow(cam: THREE.Vector3, at: THREE.Vector3) {
    this.sea.position.x = cam.x;
    this.sea.position.z = cam.z;
    const s = this.sun.shadow;
    const dir = U.uSun.value;
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const up = dir.clone().cross(right);
    const texel = (s.camera.right - s.camera.left) / s.mapSize.x;
    const a = Math.round(at.dot(right) / texel) * texel;
    const b = Math.round(at.dot(up) / texel) * texel;
    const c = at.dot(dir);
    this.sun.target.position.set(0, 0, 0).addScaledVector(right, a).addScaledVector(up, b).addScaledVector(dir, c);
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 95);
    this.sun.target.updateMatrixWorld();
  }

  dispose() {
    for (const o of [this.dome, this.sea, this.motes]) {
      o.geometry.dispose();
      o.material.dispose();
    }
    this.sun.dispose();
  }
}
