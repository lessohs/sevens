// How a frame reaches the screen: the scene in HDR, contact shadows from its depth, a wide soft bloom, light shafts
// from the sun, then one last pass that does the camera's work (motion blur from how the camera really moved, heat
// shimmer, shockwaves bending the picture, lens fringing) and the film's (tone curve, each world's grade, grain).

import * as THREE from 'three';
import type { Tier } from '../core/quality.ts';
import { NOISE } from './glsl.ts';

export type { Tier };

/** What each tier turns on. Without multisampling (the dearest thing here) the last pass smooths edges itself. `dpr` caps the pixel ratio; dynamic resolution works under it. */
export const TIERS: Record<Tier, { dpr: number; msaa: number; shadow: number; ao: number; blur: number; rays: number; bloom: number; dense: number; view: number; parts: number }> = {
  low: { dpr: 0.8, msaa: 0, shadow: 0, ao: 0, blur: 0, rays: 0, bloom: 4, dense: 0.55, view: 1000, parts: 0.45 },
  medium: { dpr: 1, msaa: 0, shadow: 1024, ao: 0, blur: 5, rays: 14, bloom: 5, dense: 0.8, view: 1400, parts: 0.7 },
  high: { dpr: 1.5, msaa: 4, shadow: 2048, ao: 8, blur: 8, rays: 20, bloom: 6, dense: 1, view: 1800, parts: 1 },
  ultra: { dpr: 2, msaa: 4, shadow: 4096, ao: 12, blur: 12, rays: 28, bloom: 6, dense: 1.25, view: 2300, parts: 1.3 },
};

export interface Grade {
  exposure: number;
  /** Colour added to the shadows, multiplied through the middle, and the highlights' tint. */
  lift: THREE.ColorRepresentation;
  gain: THREE.ColorRepresentation;
  sat: number;
  contrast: number;
  bloom: number;
  rays: number;
  raysCol: THREE.ColorRepresentation;
}

const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const SHOCKS = 4;

export class Post {
  private tri = new THREE.Mesh(new THREE.BufferGeometry(), undefined as unknown as THREE.Material);
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private main!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private aoRT: THREE.WebGLRenderTarget | null = null;
  private raysRT: THREE.WebGLRenderTarget | null = null;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private ao: THREE.ShaderMaterial;
  private rays: THREE.ShaderMaterial;
  readonly final: THREE.ShaderMaterial;
  private w = 2;
  private h = 2;
  private prevVP = new THREE.Matrix4();
  private vp = new THREE.Matrix4();
  private fresh = true;
  private sun = new THREE.Vector3();
  private p = new THREE.Vector3();
  private shocks = Array.from({ length: SHOCKS }, () => ({ pos: new THREE.Vector3(), t: 9, power: 0 }));
  private shock = 0;
  /** Knobs the game turns every frame, all 0..1 unless noted. */
  feel = { speed: 0, hurt: 0, over: 0, flash: 0, impact: 0, low: 0, flip: 0, dead: 0, white: 0, dark: 0 };
  reduced = false;
  /** Photo mode's lens blur: metres to what's sharp, and how much (0 off). */
  readonly dof = new THREE.Vector2();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private tier: Tier,
  ) {
    const g = this.tri.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);
    const mk = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
      new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending, toneMapped: false });
    this.down = mk(DOWN, { t: { value: null }, px: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = mk(UP, { t: { value: null }, tb: { value: null }, px: { value: new THREE.Vector2() }, uK: { value: 0.6 } });
    const T = TIERS[tier];
    this.ao = mk(`#define N ${Math.max(1, T.ao)}\n${AO}`, { tD: { value: null }, uProj: { value: new THREE.Matrix4() }, uInv: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() } });
    this.rays = mk(`#define N ${Math.max(1, T.rays)}\n${RAYS}`, { t: { value: null }, tD: { value: null }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } });
    this.final = mk(`#define BLUR ${T.blur}\n#define AO ${T.ao}\n#define RAYS ${T.rays}\n#define SHOCKS ${SHOCKS}\n#define SMOOTH ${T.msaa ? 0 : 1}\n${NOISE}\n${FINAL}`, {
      t: { value: null }, tD: { value: null }, tB: { value: null }, tAO: { value: null }, tR: { value: null },
      uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 0.1 }, uFarZ: { value: 1000 }, uTime: { value: 0 }, uExposure: { value: 1 }, uLift: { value: new THREE.Color() },
      uGain: { value: new THREE.Color(1, 1, 1) }, uSat: { value: 1 }, uCon: { value: 1 }, uBloom: { value: 0.6 }, uRays: { value: 0 },
      uRaysCol: { value: new THREE.Color() }, uSun: { value: new THREE.Vector2() }, uSunVis: { value: 0 }, uSpeed: { value: 0 }, uHurt: { value: 0 },
      uOver: { value: 0 }, uFlash: { value: 0 }, uImpact: { value: 0 }, uLow: { value: 0 }, uDead: { value: 0 }, uWhite: { value: 0 }, uDark: { value: 0 }, uAspect: { value: 1 },
      uTintS: { value: new THREE.Color(1, 1, 1) }, uDof: { value: this.dof }, uHeatA: { value: new THREE.Vector4(0, 0, 0, 0) }, uShock: { value: Array.from({ length: SHOCKS }, () => new THREE.Vector4()) }, uVel: { value: 1 },
    });
  }

  get target() {
    return this.main;
  }

  setSize(w: number, h: number) {
    w = Math.max(8, Math.round(w));
    h = Math.max(8, Math.round(h));
    if (w === this.w && h === this.h && this.main) return;
    this.w = w;
    this.h = h;
    this.free();
    const T = TIERS[this.tier];
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: T.msaa, depthTexture: depth, generateMipmaps: false });
    const opt = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    let mw = w;
    let mh = h;
    for (let i = 0; i < T.bloom; i++) {
      mw = Math.max(2, mw >> 1);
      mh = Math.max(2, mh >> 1);
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, opt));
      if (i < T.bloom - 1) this.ups.push(new THREE.WebGLRenderTarget(mw, mh, opt));
    }
    if (T.ao) this.aoRT = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false, generateMipmaps: false });
    if (T.rays) this.raysRT = new THREE.WebGLRenderTarget(w >> 2, h >> 2, opt);
    this.fresh = true;
  }

  setGrade(g: Grade) {
    const u = this.final.uniforms;
    u.uExposure.value = g.exposure;
    (u.uLift.value as THREE.Color).set(g.lift);
    (u.uGain.value as THREE.Color).set(g.gain);
    u.uSat.value = g.sat;
    u.uCon.value = g.contrast;
    u.uBloom.value = g.bloom;
    u.uRays.value = g.rays;
    (u.uRaysCol.value as THREE.Color).set(g.raysCol);
    // The street's colour: the world's light, at no particular brightness.
    const c = (u.uTintS.value as THREE.Color).set(g.raysCol).lerp(new THREE.Color(1, 1, 1), 0.35);
    c.multiplyScalar(1 / Math.max(0.05, c.r * 0.3 + c.g * 0.6 + c.b * 0.1));
  }

  /** A blast that bends the air round it. */
  addShock(pos: THREE.Vector3, power: number) {
    const s = this.shocks[this.shock++ % SHOCKS];
    s.pos.copy(pos);
    s.t = 0;
    s.power = power;
  }
  /** The camera jumped: don't smear the cut. */
  cut() {
    this.fresh = true;
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.tri.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.flat);
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, sunDir: THREE.Vector3, time: number, dt: number, heat: THREE.Vector4) {
    const r = this.renderer;
    r.setRenderTarget(this.main);
    r.clear();
    r.render(scene, cam);
    const u = this.final.uniforms;
    // Bloom: down the chain, and back up adding each level.
    let src: THREE.Texture = this.main.texture;
    let sw = this.w;
    let sh = this.h;
    this.mips.forEach((m, i) => {
      this.down.uniforms.t.value = src;
      (this.down.uniforms.px.value as THREE.Vector2).set(1 / sw, 1 / sh);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.down, m);
      src = m.texture;
      sw = m.width;
      sh = m.height;
    });
    let acc = this.mips[this.mips.length - 1];
    for (let i = this.ups.length - 1; i >= 0; i--) {
      this.up.uniforms.t.value = acc.texture;
      this.up.uniforms.tb.value = this.mips[i].texture;
      (this.up.uniforms.px.value as THREE.Vector2).set(1 / acc.width, 1 / acc.height);
      this.pass(this.up, this.ups[i]);
      acc = this.ups[i];
    }
    if (this.aoRT) {
      const a = this.ao.uniforms;
      a.tD.value = this.main.depthTexture;
      (a.uProj.value as THREE.Matrix4).copy(cam.projectionMatrix);
      (a.uInv.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
      (a.uRes.value as THREE.Vector2).set(this.w >> 1, this.h >> 1);
      this.pass(this.ao, this.aoRT);
    }
    // Where the sun is on the picture; the shafts fade out as it leaves.
    this.sun.copy(cam.position).addScaledVector(sunDir, 5000).project(cam);
    const facing = this.p.set(0, 0, -1).applyQuaternion(cam.quaternion).dot(sunDir);
    const off = Math.max(Math.abs(this.sun.x), Math.abs(this.sun.y));
    const vis = facing > 0 ? Math.max(0, 1 - Math.max(0, off - 0.75) / 0.7) : 0;
    (u.uSun.value as THREE.Vector2).set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5);
    u.uSunVis.value = vis;
    if (this.raysRT) {
      this.rays.uniforms.t.value = this.mips[0].texture;
      this.rays.uniforms.tD.value = this.main.depthTexture;
      (this.rays.uniforms.uSun.value as THREE.Vector2).copy(u.uSun.value as THREE.Vector2);
      this.rays.uniforms.uAspect.value = this.w / this.h;
      this.pass(this.rays, this.raysRT);
    }
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (this.fresh) this.prevVP.copy(this.vp);
    (u.uInvVP.value as THREE.Matrix4).copy(this.vp).invert();
    (u.uPrevVP.value as THREE.Matrix4).copy(this.prevVP);
    this.prevVP.copy(this.vp);
    this.fresh = false;
    u.t.value = this.main.texture;
    u.tD.value = this.main.depthTexture;
    u.tB.value = acc.texture;
    u.tAO.value = this.aoRT?.texture ?? null;
    u.tR.value = this.raysRT?.texture ?? null;
    (u.uRes.value as THREE.Vector2).set(this.w, this.h);
    u.uAspect.value = this.w / this.h;
    u.uNear.value = cam.near;
    u.uFarZ.value = cam.far;
    u.uTime.value = time;
    // The shutter is open for the same slice of time at any frame rate.
    u.uVel.value = Math.min(1.5, 1 / 170 / Math.max(0.004, dt));
    const f = this.feel;
    u.uSpeed.value = f.speed;
    u.uHurt.value = f.hurt;
    u.uOver.value = f.over;
    u.uFlash.value = this.reduced ? f.flash * 0.25 : f.flash;
    u.uImpact.value = this.reduced ? 0 : f.impact;
    u.uLow.value = f.low;
    u.uDead.value = f.dead;
    u.uDark.value = f.dark;
    u.uWhite.value = f.white;
    (u.uHeatA.value as THREE.Vector4).copy(heat);
    const su = u.uShock.value as THREE.Vector4[];
    this.shocks.forEach((s, i) => {
      s.t += dt;
      const life = 0.7;
      if (s.t > life) return void su[i].set(0, 0, 0, 0);
      this.p.copy(s.pos).project(cam);
      const near = this.p.z < 1 && this.p.z > -1;
      const dist = Math.max(8, s.pos.distanceTo(cam.position));
      const k = s.t / life;
      su[i].set(this.p.x * 0.5 + 0.5, this.p.y * 0.5 + 0.5, (Math.sqrt(k) * 46 * s.power) / dist, near ? (1 - k) * Math.min(1, s.power) * 0.05 : 0);
    });
    this.pass(this.final, null);
  }

  private free() {
    this.main?.depthTexture?.dispose();
    this.main?.dispose();
    for (const m of [...this.mips, ...this.ups]) m.dispose();
    this.mips = [];
    this.ups = [];
    this.aoRT?.dispose();
    this.raysRT?.dispose();
    this.aoRT = this.raysRT = null;
  }
  dispose() {
    this.free();
    for (const m of [this.down, this.up, this.ao, this.rays, this.final]) m.dispose();
    this.tri.geometry.dispose();
  }
  get materials() {
    return [this.down, this.up, this.ao, this.rays, this.final];
  }
}

const DOWN = /* glsl */ `
uniform sampler2D t; uniform vec2 px; uniform float uFirst; varying vec2 vUv;
vec3 s(vec2 o){ return min(texture2D(t, vUv + o * px).rgb, vec3(40.)); }
void main(){
  // 13 taps, in five overlapping boxes, so small bright things don't shimmer.
  vec3 a=s(vec2(-2,2)),b=s(vec2(0,2)),c=s(vec2(2,2)),d=s(vec2(-2,0)),e=s(vec2(0)),f=s(vec2(2,0)),g=s(vec2(-2,-2)),h=s(vec2(0,-2)),i=s(vec2(2,-2));
  vec3 j=s(vec2(-1,1)),k=s(vec2(1,1)),l=s(vec2(-1,-1)),m=s(vec2(1,-1));
  vec3 o = e*.125 + (a+c+g+i)*.03125 + (b+d+f+h)*.0625 + (j+k+l+m)*.125;
  if (uFirst > .5) {
    float br = max(o.r, max(o.g, o.b));
    float soft = clamp(br - .75, 0., 1.);
    o *= max(soft * soft * .5, br - 1.15) / max(br, 1e-4);
    o = max(o, 0.);
  }
  gl_FragColor = vec4(o, 1.);
}`;
const UP = /* glsl */ `
uniform sampler2D t, tb; uniform vec2 px; uniform float uK; varying vec2 vUv;
void main(){
  vec3 c = texture2D(t, vUv).rgb * 4.;
  c += (texture2D(t, vUv+vec2(px.x,0)).rgb + texture2D(t, vUv-vec2(px.x,0)).rgb + texture2D(t, vUv+vec2(0,px.y)).rgb + texture2D(t, vUv-vec2(0,px.y)).rgb) * 2.;
  c += texture2D(t, vUv+px).rgb + texture2D(t, vUv-px).rgb + texture2D(t, vUv+vec2(px.x,-px.y)).rgb + texture2D(t, vUv+vec2(-px.x,px.y)).rgb;
  gl_FragColor = vec4(texture2D(tb, vUv).rgb + c / 16. * 1.05, 1.);
}`;
const AO = /* glsl */ `
uniform sampler2D tD; uniform mat4 uProj, uInv; uniform vec2 uRes; varying vec2 vUv;
vec3 at(vec2 uv){ vec4 p = uInv * vec4(uv * 2. - 1., texture2D(tD, uv).x * 2. - 1., 1.); return p.xyz / p.w; }
float hh(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main(){
  vec3 p = at(vUv);
  if (p.z < -260.) { gl_FragColor = vec4(1.); return; }
  vec2 e = 1. / uRes;
  vec3 r = at(vUv + vec2(e.x, 0.)) - p, l = p - at(vUv - vec2(e.x, 0.)), u = at(vUv + vec2(0., e.y)) - p, d = p - at(vUv - vec2(0., e.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  // Reach grows with distance: rivets up close, whole ledges further off.
  float rad = clamp(-p.z * .055, .5, 6.);
  float sr = rad * uProj[1][1] * .5 / -p.z;
  float a = hh(gl_FragCoord.xy) * 6.283, occ = 0.;
  for (int i = 0; i < N; i++) {
    float f = (float(i) + .5) / float(N);
    float an = a + float(i) * 2.399963;
    vec2 o = vec2(cos(an) * uRes.y / uRes.x, sin(an)) * sr * sqrt(f);
    vec3 v = at(vUv + o) - p;
    float dd = dot(v, v);
    occ += max(0., dot(v, n) - .015 * -p.z * .1 - .02) / (dd + .02) * rad * smoothstep(rad * rad * 1.4, 0., dd);
  }
  gl_FragColor = vec4(vec3(clamp(1. - occ * 1.5 / float(N), 0., 1.)), 1.);
}`;
const RAYS = /* glsl */ `
uniform sampler2D t, tD; uniform vec2 uSun; uniform float uAspect; varying vec2 vUv;
void main(){
  vec2 st = (uSun - vUv) / float(N) * .82;
  vec2 p = vUv + st * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  vec3 a = vec3(0.); float w = 1., tw = 0.;
  for (int i = 0; i < N; i++) {
    vec2 q = clamp(p, 0., 1.);
    float sky = step(.99999, texture2D(tD, q).x);
    a += min(texture2D(t, q).rgb, vec3(3.)) * w * (.12 + .88 * sky);
    tw += w; w *= .955; p += st;
  }
  gl_FragColor = vec4(a / tw, 1.);
}`;
const FINAL = /* glsl */ `
uniform sampler2D t, tD, tB, tAO, tR;
uniform mat4 uInvVP, uPrevVP; uniform vec2 uRes, uSun;
uniform float uNear, uFarZ, uTime, uExposure, uSat, uCon, uBloom, uRays, uSunVis, uSpeed, uHurt, uOver, uFlash, uImpact, uLow, uAspect, uVel, uDead, uWhite, uDark;
uniform vec3 uLift, uGain, uRaysCol, uTintS; uniform vec2 uDof; uniform vec4 uHeatA; uniform vec4 uShock[SHOCKS];
varying vec2 vUv;
float lin(float z){ z = z * 2. - 1.; return 2. * uNear * uFarZ / (uFarZ + uNear - z * (uFarZ - uNear)); }
vec3 aces(vec3 v){ // Filmic curve with the reds kept red (Hill's fit).
  v = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777) * v;
  v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .432951) + .238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602) * v, 0., 1.);
}
float tone(vec3 c){ float l = dot(c, vec3(.3, .6, .1)); return l / (1. + l); }
/** The picture with its stair-steps rubbed down: where brightness jumps, blend along the edge, not across it. */
vec3 pic(vec2 uv){
  vec3 m = texture2D(t, uv).rgb;
  #if SMOOTH > 0
    vec2 e = 1. / uRes;
    vec3 A = texture2D(t, uv + vec2(-e.x, -e.y) * .75).rgb, B = texture2D(t, uv + vec2(e.x, -e.y) * .75).rgb, C = texture2D(t, uv + vec2(-e.x, e.y) * .75).rgb, D = texture2D(t, uv + vec2(e.x, e.y) * .75).rgb;
    float a = tone(A), b = tone(B), c = tone(C), d = tone(D), o = tone(m);
    float lo = min(o, min(min(a, b), min(c, d))), hi = max(o, max(max(a, b), max(c, d)));
    if (hi - lo > max(.03, hi * .1)) {
      vec2 g = vec2(c + d - a - b, a + c - b - d); g = clamp(g / (min(abs(g.x), abs(g.y)) + (a + b + c + d) * .03 + .004), -6., 6.) * e;
      vec3 q = min(texture2D(t, uv + g * .17).rgb, vec3(12.)) + min(texture2D(t, uv - g * .17).rgb, vec3(12.)); q *= .5;
      vec3 w = q * .5 + (min(texture2D(t, uv + g * .5).rgb, vec3(12.)) + min(texture2D(t, uv - g * .5).rgb, vec3(12.))) * .25;
      float lw = tone(w); m = lw < lo || lw > hi ? q : w;
    }
  #endif
  return m;
}
void main(){
  vec2 uv = vUv;
  vec2 c = uv - .5;
  // Shockwaves push the picture outward in a ring.
  for (int i = 0; i < SHOCKS; i++) {
    vec4 s = uShock[i];
    if (s.w <= 0.) continue;
    vec2 d = (uv - s.xy) * vec2(uAspect, 1.);
    float l = length(d);
    float k = 1. - smoothstep(0., .07 + s.z * .3, abs(l - s.z));
    uv -= d / max(l, .001) * k * min(s.w, l * .3);
  }
  // Air boiling behind the engines.
  if (uHeatA.w > 0.) {
    vec2 d = (uv - uHeatA.xy) * vec2(uAspect, 1.) / uHeatA.z;
    float k = exp(-dot(d, d) * 1.6) * uHeatA.w;
    uv += (vec2(vn2(uv * 60. + vec2(0., -uTime * 14.)), vn2(uv * 60. + vec2(9., -uTime * 14.))) - .5) * .012 * k;
  }
  float z = texture2D(tD, uv).x;
  float d0 = lin(z);
  vec3 col;
  #if BLUR > 0
  {
    vec4 wp = uInvVP * vec4(uv * 2. - 1., z * 2. - 1., 1.);
    vec4 pp = uPrevVP * vec4(wp.xyz / wp.w, 1.);
    vec2 v = (uv - (pp.xy / pp.w * .5 + .5)) * uVel;
    float m = length(v * vec2(uAspect, 1.));
    v *= min(1., .045 / max(m, 1e-5));
    // Your own craft stays sharp; so does the middle of the picture.
    v *= smoothstep(14., 26., d0) * smoothstep(.02, .3, length(c)) * (.55 + .75 * uSpeed);
    float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
    // Fringing is folded into the same taps, and only for a knock: a city of small bright windows turns to confetti.
    float knock = clamp(uHurt * 1.5 + uFlash, 0., 1.);
    vec2 ca = c * dot(c, c) * (.03 * uHurt + .02 * uFlash);
    vec3 a = pic(uv), w = vec3(1.);
    for (int i = 1; i < BLUR; i++) {
      float k = float(i) / float(BLUR - 1) * 2. - 1.;
      vec2 q = uv - v * (float(i) + j) / float(BLUR) + ca * k;
      vec3 cw = mix(vec3(1.), vec3(max(0., .5 + k), 1., max(0., .5 - k)), knock) * step(13., lin(texture2D(tD, q).x));
      a += min(texture2D(t, q).rgb, vec3(mix(30., 5., smoothstep(.004, .02, m)))) * cw; w += cw;
    }
    col = a / w;
    // Smeared lights run together into the colour of the street, the way they do on film.
    float run = smoothstep(.012, .045, m) * smoothstep(.12, .42, length(c)) * smoothstep(14., 26., d0);
    float lm = dot(col, vec3(.3, .6, .1)); col = mix(col, mix(vec3(lm), uTintS * lm, .6), run * .5);
  }
  #else
    col = pic(uv);
  #endif
  if (uDof.y > 0.) {
    // Lens blur: a disc of samples, bigger the further from focus. Sharp things don't bleed into what's behind them.
    float R = uDof.y * .02 * clamp(abs(1. / uDof.x - 1. / d0) * uDof.x * 1.7 - .6, 0., 1.);
    vec3 a = min(col, vec3(14.)); float w = 1.;
    for (int i = 1; i < 44; i++) {
      float f = float(i), r = sqrt(f / 44.), an = f * 2.39996; vec2 q = uv + vec2(cos(an) / uAspect, sin(an)) * r * uDof.y * .02;
      float dq = lin(texture2D(tD, q).x), Rq = uDof.y * .02 * clamp(abs(1. / uDof.x - 1. / dq) * uDof.x * 1.7 - .6, 0., 1.);
      if (dq > d0) Rq = min(Rq, R);
      float k = smoothstep(0., .0025, Rq - r * uDof.y * .02 + .0012); a += min(texture2D(t, q).rgb, vec3(14.)) * k; w += k;
    }
    col = a / w;
  }
  #if AO > 0
    vec2 e = 1.5 / uRes;
    float ao = (texture2D(tAO, uv + e).r + texture2D(tAO, uv - e).r + texture2D(tAO, uv + vec2(e.x, -e.y)).r + texture2D(tAO, uv + vec2(-e.x, e.y)).r) * .25;
    float lum = dot(col, vec3(.3, .6, .1));
    col *= mix(1., ao, .85 * (1. - smoothstep(.8, 2.5, lum)));
  #endif
  vec3 b = texture2D(tB, uv).rgb;
  col += b * uBloom * .2;
  // A thin horizontal streak off the brightest lights, like a cinema lens.
  vec3 st = vec3(0.);
  for (int i = 1; i <= 4; i++) { float o = float(i) * .022; st += (texture2D(tB, uv + vec2(o, 0.)).rgb + texture2D(tB, uv - vec2(o, 0.)).rgb) / float(i); }
  col += max(st * .02 - .035, 0.) * vec3(.45, .75, 1.3) * uBloom;
  #if RAYS > 0
    col += texture2D(tR, uv).rgb * uRaysCol * uRays * uSunVis;
  #endif
  col *= uExposure;
  // Daybreak: everything but the light itself falls into dusk.
  if (uDark > .01) { float b = smoothstep(.5, 3.4, max(col.r, max(col.g, col.b))); col *= mix(vec3(1.), mix(vec3(.36, .25, .3), vec3(1.05), b), uDark); }
  col = aces(col);
  // Grade: tinted shadows, warm or cool gain, contrast round the middle, saturation.
  float l = dot(col, vec3(.2126, .7152, .0722));
  col = col * uGain + uLift * (1. - l) * (1. - l);
  col = mix(vec3(l), col, uSat * (1. - .85 * uDead));
  col = pow(max(col, 0.), vec3(1. / 2.2));
  col = mix(col, col * col * (3. - 2. * col), uCon);
  // Overdrive: the world goes electric at the edges.
  float edge = smoothstep(.12, .62, length(c * vec2(1., .9)));
  col = mix(col, col * vec3(1.15, .9, 1.35) + vec3(.1, .0, .2) * edge, uOver * .55);
  // Action lines: thin streaks from the edges at the top of the speed range.
  if (uSpeed > .35) {
    vec2 q = c * vec2(uAspect, 1.);
    float an = atan(q.y, q.x) * 26., rr = length(q);
    float lane = floor(an), h = h11(lane + floor(uTime * 11. + h11(lane) * 7.) * 17.);
    float line = step(.8, h) * (1. - smoothstep(.0, .5, abs(fract(an) - .5) * 1.6)) * smoothstep(.55, .95, rr + h * .1);
    col += line * (uSpeed - .35) * mix(vec3(.5, .6, .75), vec3(.9, .5, 1.), uOver) * .5;
  }
  col *= 1. - (.32 + .12 * uSpeed) * smoothstep(.28, .85, length(c) * 1.08);
  col = mix(col, vec3(.85, .04, .05), clamp(uHurt * .75 + uLow * (.2 + .1 * sin(uTime * 5.)), 0., .8) * smoothstep(.25, .8, length(c)));
  // An impact frame: for a blink the picture is ink and paper.
  if (uImpact > .01) {
    float g = smoothstep(.3, .42, dot(col, vec3(.3, .6, .1)) + (vn2(uv * vec2(220., 90.)) - .5) * .12);
    col = mix(col, mix(vec3(.06, .02, .12), vec3(1., .93, .8), g), uImpact);
  }
  col += uFlash * vec3(1., .95, .85) * .55;
  col = mix(col, vec3(1.), uWhite);
  col += (h21(gl_FragCoord.xy + fract(uTime) * 311.) - .5) * .022;
  gl_FragColor = vec4(col, 1.);
}`;
