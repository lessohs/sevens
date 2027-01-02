// Light and air: the sky's colours at each time of day, and the haze that everything far away sinks into. Every
// material in the game is passed through `airy`, so the land, the planes and the clouds all sit in the same air.

import * as THREE from 'three';
import type { Style } from './looks.ts';
import { LAND } from './map.ts';

export interface Light {
  /** Where the sun is: degrees round from the south, degrees up. */
  sun: [number, number];
  sunCol: string;
  power: number;
  zenith: string;
  mid: string;
  horizon: string;
  /** Light from the sky, and light bounced off the ground. */
  sky: string;
  bounce: string;
  fill: number;
  haze: number;
  cloudLit: string;
  cloudDark: string;
  deep: string;
  shallow: string;
  /** Colour grade: tint, saturation, contrast. */
  grade: [string, number, number];
}
export const LIGHTS: Record<'deck' | 'course' | 'range' | 'fight', Light> = {
  // Early evening on the deck: warm and low, everyone lit from the side.
  deck: { sun: [62, 17], sunCol: '#ffc98a', power: 4.1, zenith: '#2f74c4', mid: '#7fb4dc', horizon: '#ffd9a8', sky: '#a9c9ee', bounce: '#d99a6a', fill: 1.25, haze: 0.00026, cloudLit: '#ffe8c9', cloudDark: '#8d9cc4', deep: '#0d4f7c', shallow: '#2fb0a8', grade: ['#fff6ea', 1.1, 1.06] },
  // Late morning: postcard weather.
  course: { sun: [150, 46], sunCol: '#fff0d2', power: 4.3, zenith: '#1c66c9', mid: '#5fa9e6', horizon: '#cfe9f5', sky: '#a8cdf5', bounce: '#d99f6c', fill: 1.35, haze: 0.0002, cloudLit: '#ffffff', cloudDark: '#a9bfe2', deep: '#0a4f86', shallow: '#178e93', grade: ['#fffaf2', 1.12, 1.06] },
  // Golden hour over the lagoon.
  range: { sun: [-58, 15], sunCol: '#ffc48a', power: 4.2, zenith: '#3a62b0', mid: '#a08fc0', horizon: '#ffd2a4', sky: '#a7a8e2', bounce: '#e0895a', fill: 1.2, haze: 0.0003, cloudLit: '#ffd9a6', cloudDark: '#8577a8', deep: '#1b4a78', shallow: '#3aa79c', grade: ['#fff6ec', 1.04, 1.06] },
  // Last light, with the storm coming in.
  fight: { sun: [205, 11], sunCol: '#ffae80', power: 3.6, zenith: '#28305f', mid: '#77598f', horizon: '#ffa77a', sky: '#9da3dc', bounce: '#a8705e', fill: 1.4, haze: 0.00032, cloudLit: '#ffb08a', cloudDark: '#4b4274', deep: '#182f5c', shallow: '#3d9fa6', grade: ['#fff6f4', 0.98, 1.08] },
};

/** The light for a part of the match, in this sort of place. */
export const lightFor = (s: Style, k: keyof typeof LIGHTS): Light => ({ ...LIGHTS[k], ...s.light.all, ...s.light[k] });

/** A tile of four different smooth noises (one per channel) that repeats without a seam. */
export function noiseTile(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number, s: number) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  for (let c = 0; c < 4; c++) {
    const cells = [4, 6, 8, 5][c];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let v = 0, amp = 0.5, n = cells;
      for (let o = 0; o < 5; o++) {
        const fx = (x / size) * n, fy = (y / size) * n, i = Math.floor(fx), j = Math.floor(fy);
        const u = fx - i, w = fy - j, a = u * u * (3 - 2 * u), b = w * w * (3 - 2 * w), s = c * 31 + o;
        const p = hash(i % n, j % n, s), q = hash((i + 1) % n, j % n, s), r = hash(i % n, (j + 1) % n, s), t = hash((i + 1) % n, (j + 1) % n, s);
        v += (p + (q - p) * a + (r - p) * b + (p - q - r + t) * a * b) * amp;
        amp *= 0.5;
        n *= 2;
      }
      data[(y * size + x) * 4 + c] = Math.max(0, Math.min(255, (v / 0.97) * 255));
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Shared by every shader in the game (one object, so changing the time of day changes everything at once). */
export class Air {
  readonly u = {
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSkyLight: { value: new THREE.Color() },
    uHaze: { value: 0.0003 },
    uTime: { value: 0 },
    uNoise: { value: noiseTile() as THREE.Texture },
    uCloudLit: { value: new THREE.Color() },
    uCloudDark: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color() },
    uShallow: { value: new THREE.Color() },
    /** The storm: how wide its eye is (0: no storm), and a flash of lightning. */
    uStorm: { value: 0 },
    uBolt: { value: 0 },
    /** How high the hills' own shadow reaches over every spot on the map (above it, you're in the sun). */
    uShade: { value: null as THREE.Texture | null },
    /** The colours of the land (see looks.ts). */
    uRock: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uGrass: { value: [0, 1, 2].map(() => new THREE.Vector3()) },
    uSand: { value: new THREE.Vector3() },
    uCover: { value: new THREE.Vector4() },
    uLava: { value: 0 },
  };

  paint(s: Style) {
    const p = s.paint, u = this.u;
    p.rock.forEach((c, i) => u.uRock.value[i].set(...c));
    p.grass.forEach((c, i) => u.uGrass.value[i].set(...c));
    u.uSand.value.set(...p.sand);
    u.uCover.value.set(...p.cover);
    u.uLava.value = p.lava;
  }

  light: Light = LIGHTS.deck;

  set(l: Light) {
    this.light = l;
    const a = THREE.MathUtils.degToRad(l.sun[0]), e = THREE.MathUtils.degToRad(l.sun[1]), u = this.u;
    u.uSun.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    u.uSunCol.value.set(l.sunCol);
    u.uZenith.value.set(l.zenith);
    u.uMid.value.set(l.mid);
    u.uHorizon.value.set(l.horizon);
    u.uSkyLight.value.set(l.sky);
    u.uHaze.value = l.haze;
    u.uCloudLit.value.set(l.cloudLit);
    u.uCloudDark.value.set(l.cloudDark);
    u.uDeep.value.set(l.deep);
    u.uShallow.value.set(l.shallow);
  }

  /** Puts a stock three material into this air: haze with distance, plus any extra shader you hand it. */
  airy<M extends THREE.Material>(mat: M, more?: (s: THREE.WebGLProgramParametersWithUniforms) => void, key = ''): M {
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAirW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 airW = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            airW = instanceMatrix * airW;
          #endif
          vAirW = (modelMatrix * airW).xyz;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vAirW;\n${SKY}`)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= sunAt(vAirW);'))
        .replace('#include <fog_fragment>', 'gl_FragColor.rgb = inAir(gl_FragColor.rgb, vAirW);');
      more?.(s);
    };
    mat.customProgramCacheKey = () => `dogfight-${key}`;
    return mat;
  }
}

export const SKY = /* glsl */ `
uniform vec3 uSun, uSunCol, uZenith, uMid, uHorizon, uSkyLight; uniform float uHaze, uTime, uStorm, uBolt; uniform sampler2D uNoise, uShade;
float sunAt(vec3 w) {
  vec2 p = w.xz / ${(LAND.half * 2).toFixed(1)} + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 1.0;
  return smoothstep(-2.5, 3.5, w.y - texture2D(uShade, p).r);
}
vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.26, h));
  c = mix(c, uZenith, smoothstep(0.1, 0.8, h));
  float s = max(dot(d, uSun), 0.0);
  // The glow round the sun, wider along the horizon.
  c += uSunCol * (pow(s, 5.0) * 0.16 * (1.0 - h * 0.6) + pow(s, 40.0) * 0.3);
  return c;
}
vec3 hazeAt(vec3 d) { return skyAt(normalize(vec3(d.x, clamp(d.y, 0.0, 1.0) * 0.4 + 0.015, d.z))); }
vec3 inAir(vec3 c, vec3 w) {
  vec3 v = w - cameraPosition;
  float d = length(v);
  // Thicker down low, so valleys and the far sea go soft first.
  float low = exp(-max(0.0, min(w.y, cameraPosition.y)) * 0.004);
  float f = 1.0 - exp(-d * uHaze * (0.55 + 0.75 * low));
  return mix(c, hazeAt(v / max(d, 0.001)), f * 0.96);
}
`;
