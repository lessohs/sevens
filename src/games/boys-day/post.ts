// How the frame is drawn: straight to the screen, or ("fancy", the default) the full treatment: ambient occlusion (soft
// contact shadows in every corner, under the bus, round the trees), filmic tone mapping, a bloom pass so the
// headlights, lamps, lit windows, jack-o'-lanterns and the zombies' eyes glow in the fog, light shafts streaming from
// the moon past whatever's in front of it, and a grade (each world's tint, film grain, a touch of lens fringing), with
// the moon casting soft shadows round the bus. The choice is per browser (the pause menu), for laptops that can't keep up.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export const BLOOM = { strength: 0.55, radius: 0.45, threshold: 0.82 } as const;
const KEY = 'boys-day.fancy';

export function loadFancy() {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

/**
 * The last look at the frame: each world's tint and saturation, dark corners, a red pulse when you're bitten, and
 * what the bong does to your eyes (the picture swims and its colours split).
 */
const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Color('#ffffff') },
    uSat: { value: 1 },
    uVig: { value: 0.4 },
    uHigh: { value: 0 },
    uHurt: { value: 0 },
    uTime: { value: 0 },
    uSun: { value: new THREE.Vector2(0.5, 0.8) },
    uShaft: { value: 0 },
    uShaftCol: { value: new THREE.Color('#c4ccff') },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 uTint, uShaftCol; uniform float uSat, uVig, uHigh, uHurt, uTime, uShaft; uniform vec2 uSun;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      uv += uHigh * 0.012 * vec2(sin(uv.y * 9.0 + uTime * 1.7), cos(uv.x * 7.0 + uTime * 1.3));
      // A touch of lens fringing toward the edges, more when you're high.
      vec2 off = (uv - 0.5) * (uHigh * 0.02 + 0.0025 * dot(uv - 0.5, uv - 0.5) * 4.0);
      vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat + uHigh * 0.5) * uTint;
      c += uHigh * 0.06 * vec3(sin(uTime + uv.x * 4.0), sin(uTime * 1.3 + uv.y * 4.0 + 2.0), sin(uTime * 0.7 + 4.0)) * l;
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - uVig * smoothstep(0.35, 0.85, d);
      c = mix(c, vec3(0.75, 0.02, 0.02), uHurt * smoothstep(0.25, 0.8, d));
      // Light shafts: march toward the moon on the screen, gathering what's bright and unblocked.
      if (uShaft > 0.0) {
        vec2 step = (uSun - vUv) / 20.0;
        vec2 p = vUv;
        float acc = 0.0;
        float w = 1.0;
        for (int i = 0; i < 20; i++) {
          p += step;
          vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
          acc += smoothstep(0.55, 1.2, dot(s, vec3(0.3, 0.5, 0.2))) * w;
          w *= 0.93;
        }
        c += uShaftCol * acc * 0.045 * uShaft * (1.0 - smoothstep(0.0, 0.9, distance(vUv, uSun)));
      }
      // Film grain.
      c += (hash(vUv * 1024.0 + fract(uTime) * 61.0) - 0.5) * 0.016;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Post {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private ao: GTAOPass;
  private sun = new THREE.Vector3();
  fancy = loadFancy();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
  ) {
    // Multisampled, so edges stay smooth through the glow and the grade (the canvas's own antialiasing only covers
    // the "Fast" path).
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Ambient occlusion: dark where things meet (the bus on the road, the trees on the ground, inside the trestle).
    this.ao = new GTAOPass(scene, camera, Math.max(1, size.x), Math.max(1, size.y));
    this.ao.blendIntensity = 0.85;
    this.ao.updateGtaoMaterial({ radius: 1.2, distanceExponent: 1.5, thickness: 1.5, scale: 1 });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.composer.addPass(this.ao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    renderer.shadowMap.enabled = this.fancy;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Filmic: highlights roll off instead of clipping, the darks stay rich.
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.35;
  }

  /** Flip fancy on or off (every lit material recompiles once, which is fine from the pause menu). */
  setFancy(on: boolean) {
    this.fancy = on;
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      /* private mode: just this run */
    }
    this.renderer.shadowMap.enabled = on;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
    });
  }

  setSize(w: number, h: number) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  /** A leg's own grade (sky.ts `Look.grade`: tint, saturation, how dark the corners go). */
  setGrade(g: readonly [string, number, number]) {
    const u = this.grade.uniforms;
    (u.uTint.value as THREE.Color).set(g[0]);
    u.uSat.value = g[1];
    u.uVig.value = g[2];
  }

  /** The moon's light, for the shafts: where it is in the sky (a direction) and its colour. */
  setSun(dir: THREE.Vector3, color: THREE.ColorRepresentation) {
    this.sun.copy(dir).normalize();
    (this.grade.uniforms.uShaftCol.value as THREE.Color).set(color);
  }

  /** Per frame: how high you are (0-1) and how freshly bitten (0-1). */
  feel(t: number, high: number, hurt: number) {
    const u = this.grade.uniforms;
    u.uTime.value = t;
    u.uHigh.value = high;
    u.uHurt.value = hurt;
  }

  render() {
    // Where the moon is on the screen; the shafts fade as it leaves the view.
    const cam = this.camera as THREE.PerspectiveCamera;
    const p = this.sun.clone().multiplyScalar(500).add(cam.getWorldPosition(new THREE.Vector3())).project(cam);
    const u = this.grade.uniforms;
    (u.uSun.value as THREE.Vector2).set((p.x + 1) / 2, (p.y + 1) / 2);
    const inView = p.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(p.x), Math.abs(p.y)) / 1.6) : 0;
    u.uShaft.value = inView;
    if (this.fancy) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.ao.dispose();
    this.bloom.dispose();
    this.composer.dispose();
  }
}
