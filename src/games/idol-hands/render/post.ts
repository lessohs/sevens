// The finished picture: glow round what's bright, light shafts from the sun, each place's colours, speed streaks, a red
// edge when the hands are close, and a little grain. On "Low" it all goes straight to the screen with just the colours.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Mood } from './looks.ts';

const FINAL = {
  uniforms: {
    tDiffuse: { value: null },
    uExpose: { value: 1 },
    uSat: { value: 1 },
    uLows: { value: new THREE.Color() },
    uHighs: { value: new THREE.Color() },
    uSunXY: { value: new THREE.Vector2(0.5, 0.5) },
    uShaft: { value: 0 },
    uShaftCol: { value: new THREE.Color() },
    uRush: { value: 0 },
    uDanger: { value: 0 },
    uGrey: { value: 0 },
    uFlash: { value: 0 },
    uTime: { value: 0 },
    uAspect: { value: 1.6 },
  },
  vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uExpose, uSat, uShaft, uRush, uDanger, uGrey, uFlash, uTime, uAspect; uniform vec3 uLows, uHighs, uShaftCol; uniform vec2 uSunXY;
  varying vec2 v;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // A film curve that keeps bright colours colourful (after Khronos's neutral one).
  vec3 film(vec3 c) {
    float x = min(c.r, min(c.g, c.b));
    float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
    c -= off * 0.6;
    float p = max(c.r, max(c.g, c.b));
    float a = 0.68;
    if (p < a) return c;
    float d = 1.0 - a, q = 1.0 - d * d / (p + d - a);
    c *= q / p;
    float g = 1.0 - 1.0 / (0.18 * (p - q) + 1.0);
    return mix(c, vec3(q), g);
  }
  void main() {
    vec2 mid = v - 0.5;
    float r = length(mid * vec2(uAspect, 1.0)) / 0.9;
    vec2 fr = mid * (0.0016 + uRush * 0.006) * r;
    vec3 c = vec3(texture2D(tDiffuse, v + fr).r, texture2D(tDiffuse, v).g, texture2D(tDiffuse, v - fr).b);
    if (uShaft > 0.01) {
      vec2 st = (uSunXY - v) / 18.0, p = v + st * hash(v * 911.0 + uTime);
      float s = 0.0, w = 1.0;
      for (int i = 0; i < 18; i++) {
        vec3 q = texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb;
        s += smoothstep(1.15, 2.4, dot(q, vec3(0.33))) * w;
        w *= 0.94; p += st;
      }
      c += uShaftCol * s * 0.022 * uShaft * smoothstep(1.3, 0.1, distance(v * vec2(uAspect, 1.0), uSunXY * vec2(uAspect, 1.0)));
    }
    c *= uExpose;
    c = film(c);
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = max(vec3(0.0), mix(vec3(l), c, uSat));
    // Darks lean one way, lights the other.
    c = mix(c + uLows * (1.0 - smoothstep(0.0, 0.45, l)) * 0.16, c * mix(vec3(1.0), uHighs, 0.75), smoothstep(0.0, 0.7, l));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.3);
    if (uRush > 0.01) {
      vec2 q = mid * vec2(uAspect, 1.0);
      float an = atan(q.y, q.x) * 26.0, lane = floor(an);
      float on = step(0.66, hash(vec2(lane, floor(uTime * 16.0 + hash(vec2(lane, 3.0)) * 9.0))));
      float thin = smoothstep(0.5, 0.1, abs(fract(an) - 0.5));
      c = mix(c, vec3(1.0, 0.98, 0.9), on * thin * smoothstep(0.62, 1.25, r + uRush * 0.15) * min(1.0, uRush) * 0.32);
    }
    c *= 1.0 - 0.3 * smoothstep(0.55, 1.25, r);
    float beat = 0.75 + 0.25 * sin(uTime * 9.0);
    c = mix(c, vec3(0.62, 0.03, 0.02), uDanger * beat * smoothstep(0.62, 1.25, r) * 0.62);
    c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(0.8, 0.95, 1.1), uGrey);
    c = mix(c, vec3(1.0, 0.97, 0.88), uFlash);
    c += (hash(v * 1311.0 + fract(uTime) * 51.0) - 0.5) * 0.014;
    gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`,
};

export class Post {
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private final: ShaderPass | null = null;
  private target: THREE.WebGLRenderTarget | null = null;
  private samples = -1;
  private wantBloom = true;
  private w = 1;
  private h = 1;
  readonly u = THREE.UniformsUtils.clone(FINAL.uniforms) as typeof FINAL.uniforms;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    renderer.toneMapping = THREE.NoToneMapping;
  }

  setup(samples: number, bloom: boolean) {
    if (samples === this.samples && bloom === this.wantBloom && this.composer) return;
    this.samples = samples;
    this.wantBloom = bloom;
    this.drop();
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(this.renderer, this.target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.55, 1.25);
      this.composer.addPass(this.bloom);
    }
    this.final = new ShaderPass({ ...FINAL, uniforms: this.u });
    // ShaderPass copies the uniforms; keep hold of the ones it really uses.
    Object.assign(this.u, this.final.uniforms);
    this.composer.addPass(this.final);
    this.size(this.w, this.h);
  }

  size(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    // The glow is soft anyway: half size does.
    const r = this.renderer.getPixelRatio();
    this.bloom?.setSize((w * r) / 2, (h * r) / 2);
    this.u.uAspect.value = w / Math.max(1, h);
  }

  mood(m: Mood) {
    this.u.uExpose.value = m.n.expose;
    this.u.uSat.value = m.n.sat;
    this.u.uLows.value.copy(m.c.lows);
    this.u.uHighs.value.copy(m.c.highs);
    this.u.uShaftCol.value.copy(m.c.halo);
    if (this.bloom) this.bloom.strength = m.n.bloom;
  }

  render(sun: THREE.Vector3, shafts: boolean) {
    const p = sun.clone().multiplyScalar(400).add(this.camera.position).project(this.camera);
    this.u.uSunXY.value.set((p.x + 1) / 2, (p.y + 1) / 2);
    this.u.uShaft.value = shafts && p.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(p.x), Math.abs(p.y)) / 1.7) : 0;
    this.composer!.render();
  }

  private drop() {
    this.composer?.passes.forEach((q) => q.dispose?.());
    this.composer?.dispose();
    this.target?.dispose();
    this.composer = null;
    this.bloom = null;
  }

  dispose() {
    this.drop();
  }
}
