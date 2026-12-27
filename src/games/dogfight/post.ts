// The last look at every frame: glow, rays of light from the sun, the sense of speed, and the film the whole thing is
// shot on. Steps itself down if the computer can't keep up.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Light } from './air.ts';

const FILM = {
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Color('#ffffff') },
    uSat: { value: 1 },
    uCon: { value: 1 },
    uSunAt: { value: new THREE.Vector2(0.5, 0.5) },
    uRays: { value: 0 },
    uRayCol: { value: new THREE.Color('#ffffff') },
    /** Speed (streaks and blur at the edges), pain, a white flash, and how grey the world is (you're out). */
    uRush: { value: 0 },
    uHurt: { value: 0 },
    uFlash: { value: 0 },
    uGrey: { value: 0 },
    uZoom: { value: 0 },
    uTime: { value: 0 },
    uAspect: { value: 1.6 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 uTint, uRayCol; uniform vec2 uSunAt;
    uniform float uSat, uCon, uRays, uRush, uHurt, uFlash, uGrey, uZoom, uTime, uAspect;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    void main() {
      vec2 mid = vUv - 0.5;
      float r2 = dot(mid, mid);
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uRush > 0.02) {
        // Everything at the edges smears toward you.
        vec3 s = c;
        float j = hash(vUv * 913.0 + uTime) * 0.5;
        for (int i = 1; i < 7; i++) s += texture2D(tDiffuse, vUv - mid * r2 * (float(i) + j) * 0.05 * uRush).rgb;
        c = mix(c, s / 7.0, smoothstep(0.02, 0.2, r2));
      }
      if (uRays > 0.01) {
        vec2 st = (uSunAt - vUv) / 18.0;
        vec2 p = vUv + st * hash(vUv * 517.0 + uTime);
        float acc = 0.0, w = 1.0;
        for (int i = 0; i < 18; i++) {
          vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
          acc += smoothstep(1.3, 3.2, dot(s, vec3(0.3, 0.5, 0.2))) * w;
          w *= 0.94;
          p += st;
        }
        c += uRayCol * acc * 0.03 * uRays * (1.0 - smoothstep(0.1, 0.95, distance(vUv, uSunAt)));
      }
      c *= uTint * (1.0 - smoothstep(0.12, 0.62, r2) * 0.42);
      c = film(c * 0.86);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat * (1.0 - uGrey * 0.8));
      c = clamp((c - 0.5) * uCon + 0.5, 0.0, 1.0);
      if (uRush > 0.5) {
        // And streaks of wind.
        vec2 q = mid * vec2(uAspect, 1.0);
        float ang = atan(q.y, q.x), lane = floor(ang * 34.0);
        float on = step(0.86, hash(vec2(lane, floor(uTime * 13.0 + hash(vec2(lane, 3.0)) * 9.0))));
        float thin = 1.0 - smoothstep(0.0, 0.4, abs(fract(ang * 34.0) - 0.5));
        c = mix(c, vec3(1.0), on * thin * smoothstep(0.42, 0.95, length(q)) * (uRush - 0.5) * 0.55);
      }
      c = mix(c, vec3(0.72, 0.03, 0.02), uHurt * smoothstep(0.1, 0.42, r2));
      c *= 1.0 - uZoom * smoothstep(0.1, 0.34, r2 * vec2(1.0).x) * 0.55;
      c = mix(c, vec3(1.0, 0.97, 0.9), uFlash);
      c += (hash(vUv * 1024.0 + fract(uTime) * 61.0) - 0.5) * 0.008;
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
};

export class Post {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private film: ShaderPass;
  private sun = new THREE.Vector3(0, 1, 0);
  private slow = 0;
  private fast = 0;
  /** Pixels drawn per screen pixel; drops when frames take too long. */
  scale: number;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    this.scale = Math.min(devicePixelRatio || 1, 1.75);
    const target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.6, 1.15);
    this.composer.addPass(this.bloom);
    this.film = new ShaderPass(FILM);
    this.composer.addPass(this.film);
  }

  get u() {
    return this.film.uniforms;
  }

  light(l: Light, sun: THREE.Vector3) {
    this.sun.copy(sun);
    (this.u.uTint.value as THREE.Color).set(l.grade[0]);
    this.u.uSat.value = l.grade[1];
    this.u.uCon.value = l.grade[2];
    (this.u.uRayCol.value as THREE.Color).set(l.sunCol);
  }

  size(w: number, h: number) {
    this.renderer.setPixelRatio(this.scale);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.scale);
    this.composer.setSize(w, h);
    this.u.uAspect.value = w / Math.max(1, h);
  }

  /** Watches the frame rate. True if the picture should be resized. */
  pace(dt: number): boolean {
    if (dt > 0.2) return false;
    this.slow = dt > 1 / 45 ? this.slow + dt : Math.max(0, this.slow - dt * 0.6);
    this.fast = dt < 1 / 57 ? this.fast + dt : 0;
    if (this.slow > 2.2 && this.scale > 0.6) {
      this.scale = Math.max(0.6, this.scale * 0.82);
      this.slow = -3;
      return true;
    }
    return false;
  }

  render(t: number) {
    const cam = this.camera, p = this.sun.clone().multiplyScalar(4000).add(cam.position).project(cam), u = this.u;
    (u.uSunAt.value as THREE.Vector2).set((p.x + 1) / 2, (p.y + 1) / 2);
    u.uRays.value = p.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(p.x), Math.abs(p.y)) / 1.7) : 0;
    u.uTime.value = t % 100;
    this.composer.render();
  }

  dispose() {
    this.bloom.dispose();
    this.composer.dispose();
  }
}
