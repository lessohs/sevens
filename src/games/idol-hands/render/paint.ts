// The paint: one shader for everything solid. It takes what the models carry (colour, traced shade, worn edges, a number
// per stone) and lays gouache over it: mottled brush texture, moss or snow on whatever faces up, warm light with a soft
// edge, cool coloured shadow, light through leaves, embers in the cracks, and air that thickens with distance and depth.

import * as THREE from 'three';
import { LOOKS, type Mood } from './looks.ts';

const GLOWS = 6;
const col = (h: string) => new THREE.Color(h);

/** Shared by every material: the light, the air, each place's palette, the clock. */
export const U = {
  uTime: { value: 0 },
  uTex: { value: null as THREE.Texture | null },
  uSun: { value: new THREE.Vector3(0.5, 0.6, 0.4).normalize() },
  uSunCol: { value: new THREE.Color() },
  uSky: { value: new THREE.Color() },
  uGround: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uHalo: { value: new THREE.Color() },
  uDense: { value: 0.008 },
  uMist: { value: new THREE.Color() },
  /** World heights: where the mist starts to bite and where it's all there is. */
  uMistY: { value: new THREE.Vector2(-4, -15) },
  uGlowAt: { value: Array.from({ length: GLOWS }, () => new THREE.Vector4(0, -999, 0, 1)) },
  uGlowCol: { value: Array.from({ length: GLOWS }, () => new THREE.Color(0, 0, 0)) },
  uStoneA: { value: LOOKS.map((l) => col(l.stoneA)) },
  uStoneB: { value: LOOKS.map((l) => col(l.stoneB)) },
  uTopA: { value: LOOKS.map((l) => col(l.topA)) },
  uTopB: { value: LOOKS.map((l) => col(l.topB)) },
  uCrack: { value: LOOKS.map((l) => col(l.crack)) },
  uEmber: { value: LOOKS.map((l) => col(l.ember).multiplyScalar(l.emberPow)) },
  uLeafA: { value: LOOKS.map((l) => col(l.leafA)) },
  uLeafB: { value: LOOKS.map((l) => col(l.leafB)) },
  uGrow: { value: LOOKS.map((l) => l.grow) },
};

export function setMood(m: Mood, level: number) {
  U.uSun.value.copy(m.sunAt);
  U.uSunCol.value.copy(m.c.sun).multiplyScalar(m.n.sunPow);
  U.uSky.value.copy(m.c.sky).multiplyScalar(m.n.skyPow);
  U.uGround.value.copy(m.c.ground).multiplyScalar(m.n.skyPow * 0.55);
  U.uFog.value.copy(m.c.fog);
  U.uHalo.value.copy(m.c.halo);
  U.uDense.value = m.n.dense;
  U.uMist.value.copy(m.c.mist);
  // Over water and lava things stay clear nearly to the surface; into mist they fade the whole way down.
  const clear = m.seas.y * 0.75 + m.seas.z * 0.35;
  U.uMistY.value.set(level - m.n.sea * (0.22 + clear * 0.6), level - m.n.sea * (1.02 + clear * 1.6));
}

/** Little lights that follow whatever's glowing nearby (cheap: no shadows). */
export class Glows {
  private n = 0;
  begin() {
    this.n = 0;
  }
  add(x: number, y: number, z: number, color: THREE.Color, power: number, radius: number) {
    if (this.n >= GLOWS) return;
    U.uGlowAt.value[this.n].set(x, y, z, radius);
    U.uGlowCol.value[this.n].copy(color).multiplyScalar(power * 0.6);
    this.n++;
  }
  end() {
    for (let i = this.n; i < GLOWS; i++) U.uGlowCol.value[i].setRGB(0, 0, 0);
  }
}

/** Air, shared with the sea and the sky so everything fades into the same place. */
export const AIR_GLSL = /* glsl */ `
uniform vec3 uFog, uHalo, uMist, uSun; uniform float uDense; uniform vec2 uMistY;
vec3 airColor(vec3 dir) {
  float s = max(0.0, dot(dir, uSun));
  return mix(uFog, uHalo, pow(s, 7.0) * 0.62 + pow(s, 2.0) * 0.12);
}
vec3 inAir(vec3 c, vec3 world, vec3 eye) {
  vec3 d = world - eye;
  float far = length(d);
  float a = 1.0 - exp(-pow(max(0.0, far - 9.0) * uDense, 1.55));
  float b = smoothstep(uMistY.x, uMistY.y, world.y);
  b *= b * (0.55 + 0.45 * smoothstep(0.0, 60.0, far));
  c = mix(c, uMist, b);
  return mix(c, airColor(d / max(far, 0.001)), a);
}`;

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
attribute vec4 col, bake;
#ifdef USE_INSTANCING
attribute vec4 inst;
#endif
uniform vec4 uOne;
uniform float uTime;
varying vec3 vN, vW, vO; varying vec4 vCol, vBake, vInst;
void main() {
  vCol = vec4(col.rgb * col.rgb, col.a);
  vBake = bake;
  #ifdef USE_INSTANCING
  vInst = inst;
  #else
  vInst = uOne;
  #endif
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vO = position;
  vec4 worldPosition = vec4(transformed, 1.0);
  vec3 n = objectNormal;
  #ifdef USE_INSTANCING
  worldPosition = instanceMatrix * worldPosition;
  mat3 im = mat3(instanceMatrix);
  n = im * (n / vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])));
  #endif
  worldPosition = modelMatrix * worldPosition;
  vN = normalize(mat3(modelMatrix) * n);
  // Leaves stir in the wind, tips most.
  if (bake.a > 0.2 && bake.a < 0.3) {
    float k = bake.g * 0.16;
    vec3 p = worldPosition.xyz;
    worldPosition.x += sin(uTime * 1.6 + p.x * 0.7 + p.y * 0.9) * k;
    worldPosition.y += sin(uTime * 2.3 + p.z * 0.9 + p.x) * k * 0.7;
    worldPosition.z += cos(uTime * 1.3 + p.z * 0.6 + p.y) * k;
  }
  vW = worldPosition.xyz;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  vec4 shadowWorldPosition = worldPosition + vec4(vN * directionalLightShadows[0].shadowNormalBias, 0.0);
  vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * shadowWorldPosition;
  #endif
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}`;

const FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${AIR_GLSL}
uniform sampler2D uTex;
uniform vec3 uSunCol, uSky, uGround;
uniform vec3 uStoneA[5], uStoneB[5], uTopA[5], uTopB[5], uCrack[5], uEmber[5], uLeafA[5], uLeafB[5];
uniform float uGrow[5];
uniform vec4 uGlowAt[${GLOWS}]; uniform vec3 uGlowCol[${GLOWS}];
uniform float uTime;
uniform vec3 uFlash; uniform float uFade, uGhost;
varying vec3 vN, vW, vO; varying vec4 vCol, vBake, vInst;

float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec4 brush(vec3 p, vec3 w) {
  return texture2D(uTex, p.zy) * w.x + texture2D(uTex, p.xz) * w.y + texture2D(uTex, p.xy) * w.z;
}
void main() {
  #ifdef FADES
  // Thins out in a fine weave instead of blending (nothing to sort).
  if (uFade < 1.0 && uFade < fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;
  #endif
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  int b = int(vInst.x + 0.5);
  #ifdef OWN_SPACE
  vec3 P = vO * 1.6;
  #else
  vec3 P = vW;
  #endif
  vec3 w = pow(abs(N), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec4 big = brush(P * 0.085, w);
  vec4 fine = brush(P * 0.36 + big.rgb * 0.05, w);
  float ao = vBake.r, edge = vBake.g, rnd = fract(vBake.b + vInst.z), kind = vBake.a;
  float isStone = step(0.75, kind), isGold = step(0.4, kind) * step(kind, 0.6), isLeaf = step(0.15, kind) * step(kind, 0.35);

  // A little relief from the brushwork, so light catches on it.
  float h = fine.g * 0.6 + fine.r * 0.5;
  float bump = isLeaf > 0.5 ? 0.0 : (0.012 + 0.045 * isStone);
  vec3 dx = dFdx(vW), dy = dFdy(vW);
  float near = 1.0 - smoothstep(14.0, 46.0, distance(cameraPosition, vW));
  vec3 r1 = cross(dy, N), r2 = cross(N, dx);
  float det = dot(dx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  grad *= bump * near;
  // Between brush strokes the slope is nearly a cliff: never tilt further than this, or single pixels go black.
  grad *= min(1.0, 0.42 * abs(det) / max(length(grad), 1e-9));
  vec3 bumped = abs(det) * N - grad;
  N = dot(bumped, bumped) > 1e-12 ? normalize(bumped) : N;

  vec3 c = vCol.rgb;
  vec3 glow = c * vCol.a * 1.7;
  if (isStone > 0.5) {
    float m = clamp(rnd * 0.75 + (big.r - 0.5) * 1.1 + 0.12, 0.0, 1.0);
    c = mix(uStoneB[b], uStoneA[b], m) * vCol.rgb;
    c *= 0.86 + rnd * 0.24;
  }
  // Brush mottling and worn, paler edges.
  c *= 0.8 + 0.28 * big.g + 0.24 * fine.r;
  c = mix(c, c * 1.32 + 0.035, smoothstep(0.35, 1.0, edge + (fine.g - 0.5) * 0.8) * (0.55 * isStone + 0.18) * (1.0 - isLeaf));
  c *= 1.0 - 0.3 * isStone * smoothstep(0.55, 0.85, fine.a);
  if (isLeaf > 0.5) {
    float t = clamp(edge * 0.95 + (big.r - 0.5) * 0.7 + (rnd - 0.5) * 0.25, 0.0, 1.0);
    c = mix(uLeafA[b] * 0.62, uLeafB[b], t * t * 0.8 + t * 0.2);
    c *= 0.86 + 0.28 * fine.r;
  }
  // What grows on top.
  float up = vN.y + (big.b - 0.5) * 0.95 + (1.0 - ao) * 0.55 + (fine.g - 0.5) * 0.35;
  float g = uGrow[b] * vInst.y * (1.0 - isGold);
  float top = smoothstep(1.24 - g * 0.72, 1.36 - g * 0.72, up) * step(0.02, g) * (isStone + 0.62 * (1.0 - isStone)) * (1.0 - step(0.3, vCol.a));
  if (isLeaf > 0.5) top *= b == 2 ? 1.25 : 0.0;
  c = mix(c, mix(uTopB[b], uTopA[b], clamp(fine.r * 0.9 + big.g * 0.5 - 0.2, 0.0, 1.0)), clamp(top, 0.0, 1.0));
  // Dirt, or fire, in the cracks.
  float deep = isStone * (1.0 - smoothstep(0.18, 0.62, ao)) * (1.0 - top);
  c = mix(c, c * 0.5 + uCrack[b] * 0.22, deep * 0.75);
  glow += uEmber[b] * deep * smoothstep(0.35, 0.8, big.r + 0.25 * sin(uTime * 1.4 + vW.x * 0.3 + vW.z * 0.4)) * smoothstep(-0.2, 0.6, vN.y) * vInst.y;

  // Light: a soft-edged step from sun to shade, with a warm blush where they meet.
  float shade = getShadowMask();
  float nl = dot(N, uSun);
  float wrap = isLeaf > 0.5 ? 0.45 : 0.16;
  float d = clamp((nl + wrap) / (1.0 + wrap), 0.0, 1.0);
  float lit = mix(d, smoothstep(0.08, 0.5, d), 0.62) * shade;
  float blush = smoothstep(0.0, 0.2, d) * (1.0 - smoothstep(0.2, 0.55, d)) * shade;
  float open = mix(0.24, 1.0, ao * ao);
  vec3 amb = mix(uGround, uSky, smoothstep(-0.9, 0.9, N.y)) * open;
  vec3 light = uSunCol * lit * mix(0.62, 1.0, ao);
  vec3 o = c * (light + amb);
  o += c * c * uSunCol * blush * 0.3 * ao;
  // Through the leaves.
  if (isLeaf > 0.5) o += uLeafB[b] * c * uSunCol * pow(max(0.0, dot(-V, uSun)), 3.0) * 1.5 * mix(0.35, 1.0, shade) * ao;
  float fres = pow(1.0 - clamp(dot(normalize(vN), V), 0.0, 1.0), 3.2);
  o += uSky * fres * 0.3 * open * (0.35 + 0.65 * smoothstep(-0.2, 0.7, N.y)) * (0.4 + 0.6 * lum(c));
  if (isGold > 0.5) {
    // Gold: no mirror, just the idea of one. Warm bands from the way it faces.
    vec3 R = reflect(-V, N);
    float s = smoothstep(-0.15, 0.35, R.y + 0.12 * sin(R.x * 6.0 + R.z * 5.0));
    vec3 gold = mix(vec3(0.68, 0.3, 0.02), vec3(1.0, 0.74, 0.12), s);
    gold = mix(gold, vec3(1.0, 0.95, 0.62), smoothstep(0.45, 0.95, R.y) * 0.8);
    float bright = dot(uSunCol, vec3(0.2)) * mix(0.55, 1.0, shade) + dot(uSky, vec3(0.3)) + 0.25;
    o = gold * mix(vec3(1.0), vCol.rgb * 1.6, 0.5) * bright * mix(0.55, 1.0, open) * (0.85 + 0.25 * fine.r) * mix(0.85, 1.25, edge);
    o += uSunCol * pow(max(0.0, dot(R, uSun)), 26.0) * 0.9 * shade + vec3(1.0, 0.7, 0.25) * fres * 0.35;
  }
  for (int i = 0; i < ${GLOWS}; i++) {
    vec3 q = uGlowAt[i].xyz - vW;
    float a = max(0.0, 1.0 - length(q) / uGlowAt[i].w);
    o += (c + 0.03) * uGlowCol[i] * a * a * (0.4 + 0.6 * max(0.0, dot(N, normalize(q))));
  }
  o += glow;
  o = mix(o, uFlash, vInst.w);
  if (uGhost > 0.0) {
    float e = pow(1.0 - min(1.0, abs(dot(normalize(vN), V))), 1.6);
    o = mix(o, lum(o) * vec3(0.55, 0.95, 1.1) * 0.55 + vec3(0.25, 0.8, 1.0) * (0.12 + e * 1.1), uGhost);
  }
  // One bad number would black out the whole screen through the glow.
  o = min(max(o, vec3(0.0)), vec3(12.0));
  gl_FragColor = vec4(inAir(o, vW, cameraPosition), 1.0);
}`;

export interface PaintOpts {
  /** Seen from both sides (leaves, cloth). */
  double?: boolean;
  /** The brush texture sticks to the model instead of the world (anything that moves). */
  own?: boolean;
  /** Can thin out or turn ghostly (runners). */
  fades?: boolean;
  biome?: number;
  /** How much moss or snow it picks up. */
  grow?: number;
}

/** A material. Instanced models carry a per-copy `inst` (place, growth, tone, flash); others take theirs from `uOne`. */
export function paint(o: PaintOpts = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...U,
      uOne: { value: new THREE.Vector4(o.biome ?? 0, o.grow ?? 0, 0, 0) },
      uFlash: { value: new THREE.Color(3, 3, 3) },
      uFade: { value: 1 },
      uGhost: { value: 0 },
    },
    defines: { ...(o.own ? { OWN_SPACE: 1 } : {}), ...(o.fades ? { FADES: 1 } : {}) },
    vertexShader: VERT,
    fragmentShader: FRAG,
    lights: true,
    side: o.double ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/** Brush strokes, grain and cracks: one small texture that tiles, painted by the graphics card at the start. */
export function brushTexture(renderer: THREE.WebGLRenderer, size = 512): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false });
  target.texture.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
    varying vec2 v;
    float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
    float vn(vec2 p, float per) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      #define H(a) h1(mod(i + a, per))
      return mix(mix(H(vec2(0, 0)), H(vec2(1, 0)), f.x), mix(H(vec2(0, 1)), H(vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p, float per) {
      float a = 0.5, s = 0.0;
      for (int i = 0; i < 5; i++) { s += a * vn(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
      return s / 0.97;
    }
    // Dabs of paint: each little patch smears its noise along its own direction.
    float dabs(vec2 p, float per) {
      float best = 9.0, val = 0.5;
      vec2 i = floor(p), f = fract(p);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y)), id = mod(i + g, per);
        vec2 o = h2(id), q = g + o - f;
        float a = h1(id + 7.0) * 3.1416;
        q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
        float d = length(q * vec2(0.62, 1.5));
        d += 0.12 * vn(q * vec2(3.0, 16.0) + o * 40.0, 400.0);
        if (d < best) { best = d; val = h1(id + 3.0) * 0.75 + 0.25 * vn(q * vec2(2.0, 22.0) + 50.0, 400.0); }
      }
      return val;
    }
    float cracks(vec2 p, float per) {
      vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y)); float d = length(g + h2(mod(i + g, per)) - f);
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      return 1.0 - smoothstep(0.0, 0.07, b - a);
    }
    void main() {
      float soft = smoothstep(0.22, 0.78, fbm(v * 4.0, 4.0));
      vec2 q = v + 0.02 * vec2(fbm(v * 8.0, 8.0), fbm(v * 8.0 + 3.0, 8.0));
      float stroke = 0.6 * dabs(q * 9.0, 9.0) + 0.4 * dabs(q * 22.0 + 5.0, 22.0);
      float patches = smoothstep(0.3, 0.7, fbm(v * 7.0 + 2.0, 7.0));
      float crack = cracks(q * 6.0, 6.0) * smoothstep(0.45, 0.7, fbm(v * 5.0 + 9.0, 5.0));
      gl_FragColor = vec4(mix(soft, stroke, 0.35), stroke, patches, crack);
    }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const scene = new THREE.Scene();
  scene.add(quad);
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(was);
  quad.geometry.dispose();
  mat.dispose();
  U.uTex.value = target.texture;
  return target;
}
