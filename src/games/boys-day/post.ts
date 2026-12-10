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

export const BLOOM = { strength: 0.85, radius: 0.55, threshold: 0.72 } as const;

/**
 * The comic book look: thick ink lines round everything (where the depth jumps or the surface turns), halftone dots
 * in the shadows, and the light pushed into a few bold bands. Reads the depth and normals the AO pass already draws.
 */
export const COMIC = {
  /** How dark the ink is (0 off, 1 solid black) and how thick, in pixels at 720p (it scales with the screen). */
  ink: 0.92,
  width: 2.3,
  /** How strongly the shadows turn to dots, and the dots' cell size in pixels at 720p. */
  dots: 0.55,
  cell: 5.5,
  /** Lighting squeezed into bands (0 smooth, 1 flat poster). */
  bands: 0.4,
  /** Lifts the dark world toward a bright cartoon (0 none), so the black ink reads even at night. */
  lift: 0.55,
};

const INK = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    tNormal: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
    uInk: { value: COMIC.ink },
    uWidth: { value: COMIC.width },
    uDots: { value: COMIC.dots },
    uCell: { value: COMIC.cell },
    uBands: { value: COMIC.bands },
    uLift: { value: COMIC.lift },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth, tNormal; uniform vec2 uRes; uniform float uNear, uFar, uInk, uWidth, uDots, uCell, uBands, uLift;
    varying vec2 vUv;
    float lin(vec2 uv) {
      float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
    }
    vec3 nrm(vec2 uv) { return normalize(texture2D(tNormal, uv).xyz * 2.0 - 1.0); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float raw = texture2D(tDepth, vUv).x;
      float d0 = lin(vUv);
      float scale = max(1.0, uRes.y / 720.0);
      vec2 px = uWidth * scale / uRes;
      // Ink: compare with the four neighbours. A jump in depth (an object against what's behind it) or a sharp turn in
      // the surface (the edge of a box, a crease) is a line. Lines thin out with distance so far trees don't go to mush.
      float dd = 0.0;
      float nd = 0.0;
      vec3 n0 = nrm(vUv);
      vec2 o[4];
      o[0] = vec2(px.x, 0.0); o[1] = vec2(-px.x, 0.0); o[2] = vec2(0.0, px.y); o[3] = vec2(0.0, -px.y);
      for (int i = 0; i < 4; i++) {
        float d = lin(vUv + o[i]);
        dd = max(dd, (d - d0) / max(d0, 0.5));
        nd = max(nd, 1.0 - dot(n0, nrm(vUv + o[i])));
      }
      float far = 1.0 - smoothstep(70.0, 260.0, d0);
      float edge = max(smoothstep(0.02, 0.06, dd), smoothstep(0.18, 0.4, nd) * far);
      bool sky = raw > 0.99999;
      if (!sky) {
        // Bold bands of light, and halftone dots in the shadows (a rotated grid of dots that grow as it gets darker).
        // Cartoon brightness: the darks lifted and the colour pushed, like flat printed ink.
        c = mix(c, pow(c, vec3(0.62)) * 1.12, uLift);
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float band = (floor(l * 4.0 + 0.5) / 4.0);
        c *= mix(1.0, (band + 0.06) / (l + 0.06), uBands);
        vec2 p = vUv * uRes / (uCell * scale);
        p = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p;
        float dist = length(fract(p) - 0.5);
        float dark = smoothstep(0.42, 0.06, l);
        float dot_ = 1.0 - smoothstep(dark * 0.62 - 0.06, dark * 0.62 + 0.06, dist);
        c *= 1.0 - uDots * dot_ * dark;
      }
      c = mix(c, vec3(0.03, 0.015, 0.06), clamp(edge, 0.0, 1.0) * uInk);
      gl_FragColor = vec4(c, 1.0);
    }`,
};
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
    uRush: { value: 0 },
    uDisco: { value: 0 },
    uFlash: { value: 0 },
    uAspect: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 uTint, uShaftCol; uniform float uSat, uVig, uHigh, uHurt, uTime, uShaft, uRush, uFlash, uAspect, uDisco; uniform vec2 uSun;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      uv += uHigh * 0.012 * vec2(sin(uv.y * 9.0 + uTime * 1.7), cos(uv.x * 7.0 + uTime * 1.3));
      // A touch of lens fringing toward the edges, more when you're high.
      vec2 off = (uv - 0.5) * (uHigh * 0.02 + uFlash * 0.05 + 0.0025 * dot(uv - 0.5, uv - 0.5) * 4.0);
      vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat * 1.25 + uHigh * 0.5) * uTint;
      // Punchier: a gentle S-curve on the contrast.
      c = clamp(c, 0.0, 1.5);
      c = c * c * (3.0 - 2.0 * min(c, vec3(1.0))) * 0.35 + c * 0.65;
      c += uHigh * 0.06 * vec3(sin(uTime + uv.x * 4.0), sin(uTime * 1.3 + uv.y * 4.0 + 2.0), sin(uTime * 0.7 + 4.0)) * l;
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - uVig * smoothstep(0.35, 0.85, d);
      c = mix(c, vec3(0.75, 0.02, 0.02), uHurt * smoothstep(0.25, 0.8, d));
      // Disco inferno (a chaos wave): the colours spin round the wheel and the light strobes with the beat.
      if (uDisco > 0.0) {
        float a = uTime * 2.2;
        float cs = cos(a), sn = sin(a);
        mat3 rot = mat3(
          0.299 + 0.701 * cs + 0.168 * sn, 0.299 - 0.299 * cs - 0.328 * sn, 0.299 - 0.3 * cs + 1.25 * sn,
          0.587 - 0.587 * cs + 0.33 * sn, 0.587 + 0.413 * cs + 0.035 * sn, 0.587 - 0.588 * cs - 1.05 * sn,
          0.114 - 0.114 * cs - 0.497 * sn, 0.114 - 0.114 * cs + 0.292 * sn, 0.114 + 0.886 * cs - 0.203 * sn);
        vec3 dc = clamp(rot * c, 0.0, 2.0) * (1.0 + 0.25 * step(0.5, fract(uTime * 2.0)));
        c = mix(c, dc, uDisco);
      }
      // Comic action lines: white streaks rushing in from the edges when the bus is flying (or something blows).
      if (uRush > 0.01) {
        vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
        float ang = atan(q.y, q.x);
        float r = length(q);
        float lane = floor(ang * 38.0);
        float on = step(0.72, hash(vec2(lane, floor(uTime * 14.0 + hash(vec2(lane, 3.0)) * 9.0))));
        float thin = 1.0 - smoothstep(0.0, 0.5, abs(fract(ang * 38.0) - 0.5) * 2.0 - 0.35);
        float reach = smoothstep(0.62 - uRush * 0.22, 0.95, r);
        c = mix(c, vec3(1.0), on * thin * reach * min(1.0, uRush) * 0.8);
      }
      // An impact: a hot white flash that fades out from the middle.
      c = mix(c, vec3(1.0, 0.96, 0.82), uFlash * 0.55 * (1.0 - smoothstep(0.0, 0.9, d)));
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
  private ink: ShaderPass;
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
    // The ink and halftone pass reads the AO pass's depth and normals (drawn every frame for the AO anyway).
    this.ink = new ShaderPass(INK);
    const gb = this.ao as unknown as { depthTexture: THREE.Texture; normalTexture: THREE.Texture };
    this.ink.uniforms.tDepth.value = gb.depthTexture;
    this.ink.uniforms.tNormal.value = gb.normalTexture;
    this.composer.addPass(this.ink);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    renderer.shadowMap.enabled = this.fancy;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Filmic: highlights roll off instead of clipping, the darks stay rich.
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.45;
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
    const r = this.renderer.getPixelRatio();
    (this.ink.uniforms.uRes.value as THREE.Vector2).set(w * r, h * r);
    this.grade.uniforms.uAspect.value = w / Math.max(1, h);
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

  /**
   * Per frame: how high you are (0-1), how freshly bitten (0-1), how much speed rush (0-1, the action lines) and how
   * hard something just hit (0-1, the flash).
   */
  feel(t: number, high: number, hurt: number, rush = 0, flash = 0) {
    const u = this.grade.uniforms;
    u.uTime.value = t;
    u.uHigh.value = high;
    u.uHurt.value = hurt;
    u.uRush.value = rush;
    u.uFlash.value = flash;
    const cam = this.camera as THREE.PerspectiveCamera;
    this.ink.uniforms.uNear.value = cam.near;
    this.ink.uniforms.uFar.value = cam.far;
  }

  /** Disco inferno (0 off, 1 full): the colours cycle and strobe. */
  disco(v: number) {
    this.grade.uniforms.uDisco.value = v;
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
