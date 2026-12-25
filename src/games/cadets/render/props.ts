// Everything on the road that isn't the road: barriers, beams, pillars, laser walls, drones, mines, cells, rings,
// pads and pickups, and the things villains leave there. Each kind is one instanced draw, refilled every frame from
// what's near.

import * as THREE from 'three';
import { gapAt, SIGN_Y, signOf, type Gap } from '../core/assist.ts';
import { BEAM_Y, LOW_H } from '../core/course.ts';
import type { Run } from '../core/run.ts';
import { drop, FALL, type Scenes } from './scenes.ts';
import { newFrame } from '../core/track.ts';
import type { WorldId } from '../core/tracks.ts';
import { trackMatrix } from './field.ts';
import { skyMaterial, type Shared } from './glsl.ts';
import { Kit, type Look } from './kit.ts';
import type { Materials } from './materials.ts';

/** A pool of one shape, refilled each frame. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number, parent: THREE.Object3D, shadow = false) {
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    parent.add(this.mesh);
  }
  begin() {
    this.n = 0;
  }
  add(m: THREE.Matrix4, r = 1, g = 1, b = 1, a = 0) {
    if (this.n >= this.cap) return;
    m.toArray(this.mesh.instanceMatrix.array, this.n * 16);
    const i = this.mesh.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute;
    i.setXYZW(this.n++, r, g, b, a);
  }
  end() {
    const m = this.mesh;
    m.count = this.n;
    m.visible = this.n > 0;
    if (!this.n) return;
    m.instanceMatrix.clearUpdateRanges();
    m.instanceMatrix.addUpdateRange(0, this.n * 16);
    m.instanceMatrix.needsUpdate = true;
    const i = m.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute;
    i.clearUpdateRanges();
    i.addUpdateRange(0, this.n * 4);
    i.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/**
 * The one colour that means "this will hurt you", in every world and for every villain. Nothing harmless on or over the road
 * may use it, and nothing harmful uses anything else (bar the yellow you hop and the blue you duck).
 */
export const DANGER = '#ff1f3a';

interface Skin {
  body: Look;
  trim: Look;
  dark: Look;
  warn: string;
  safe: string;
}
const SKINS: Record<WorldId, Skin> = {
  halcyon: { body: { c: '#565a6a', rough: 0.4, metal: 0.7, pat: 'panel' }, trim: { c: '#8b90a2', rough: 0.3, metal: 0.8 }, dark: { c: '#1d1f29', rough: 0.5, metal: 0.6, pat: 'panel' }, warn: DANGER, safe: '#38e8ff' },
  halo: { body: { c: '#a9acb0', rough: 0.45, metal: 0.6, pat: 'panel' }, trim: { c: '#7d838c', rough: 0.4, metal: 0.4 }, dark: { c: '#33363d', rough: 0.5, metal: 0.7, pat: 'panel' }, warn: DANGER, safe: '#5fd0ff' },
  abyss: { body: { c: '#2c5a5c', rough: 0.35, metal: 0.1, pat: 'organic' }, trim: { c: '#8a3f7c', rough: 0.4, metal: 0.1, pat: 'organic' }, dark: { c: '#122a30', rough: 0.4, metal: 0.2, pat: 'organic' }, warn: DANGER, safe: '#4dffd0' },
  ember: { body: { c: '#8a5638', rough: 0.8, metal: 0.05, pat: 'rock' }, trim: { c: '#c9a06a', rough: 0.4, metal: 0.8, pat: 'panel' }, dark: { c: '#3a2620', rough: 0.7, metal: 0.2, pat: 'rock' }, warn: DANGER, safe: '#59e6ff' },
};
const LIT = (c: string, g: number): Look => ({ c, glow: g, rough: 0.4 });

/** One colour, one meaning, in every world: yellow is hop it, blue is get under it, green is the way through. */
export const HOP = '#ffcf1a';
export const DIVE = '#2f7bff';
const GO = '#3dff6e';
export const SIGNS = {
  /** Seconds ahead they appear, and metres from the obstacle they've gone. */
  ahead: 2.6, gone: 9,
  /** A strip of road is laid in pieces this long, so it follows a bend. */
  piece: 15, lane: 11, mark: 9,
  /** They grow with distance, so they read the same size from far off. */
  grow: 0.027, most: 6.2,
} as const;

/** Glowing see-through things share a shader; `kind` picks the drawing. */
function energy(shared: Shared, kind: number, blending: THREE.Blending = THREE.AdditiveBlending) {
  return skyMaterial(shared, {
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending,
    vertexShader: `attribute vec4 aInst; flat varying vec4 vI; varying vec2 vUv; varying vec3 vP, vN, vL; varying vec3 vS;
      void main(){ vI = aInst; vUv = uv; vL = position; vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize(mat3(instanceMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `flat varying vec4 vI; varying vec2 vUv; varying vec3 vP, vN, vL; varying vec3 vS;
      #define KIND ${kind}
      void main(){
        // Multisampling can read a hair outside the card, and pow() of a hair below zero is not a number.
        vec2 uv = clamp(vUv, 0., 1.); vec3 c = vec3(0.); float a = 0.; vec2 m = uv * vS.xy; float al = clamp(vI.w, 0., 1.);
        float fres = pow(clamp(1. - abs(dot(normalize(vN), normalize(cameraPosition - vP))), 0., 1.), 2.);
        #if KIND == 0
          // Laser wall: tight horizontal beams with a hot core, and a lattice that crackles.
          float y = fract(m.y / 1.5), d = abs(y - .5) * 1.5;
          c = vI.rgb * (.05 / (d + .05)) * 1.5 + smoothstep(.07, .02, d) * 3.;
          c += vI.rgb * (.10 + .35 * step(.86, vn2(vec2(m.x * .7 + uTime * 7., m.y * .7 - uTime * 3.))));
          float e = min(m.x, vS.x - m.x); c += vI.rgb * smoothstep(.5, .0, e) * 4.;
        #elif KIND == 1
          // Speed ring's film: ripples running to the middle.
          float r = length(vL.xy); float w = .5 + .5 * sin(r * 9. + uTime * 11.);
          c = vI.rgb * (w * w * .35 + pow(r, 6.) * 1.2) * smoothstep(1., .96, r);
        #elif KIND == 2
          // Boost pad: chevrons rushing forward.
          vec2 q = vec2(abs(uv.x - .5) * 2., uv.y); float k = fract(q.y * 4. - q.x * .8 - uTime * 3.4);
          float ch = smoothstep(.45, .55, k) * smoothstep(1., .9, k); float e = smoothstep(1., .92, q.x) * smoothstep(0., .06, q.y) * smoothstep(1., .94, q.y);
          c = vI.rgb * (ch * 3.2 + .25 + smoothstep(.86, .94, q.x) * 3.) * e;
        #elif KIND == 3
          // Shock front: a rolling wall of force, brightest along the ground.
          float n = fbm2(vec2(m.x * .35 + vI.r, m.y * .5 - uTime * 6.)); float up = 1. - uv.y;
          c = vI.rgb * (pow(up, 3.) * 3.5 + smoothstep(.35, .8, n * (.4 + up)) * 2.4) + smoothstep(.9, 1., up) * 4.; c *= al;
        #elif KIND == 4
          // A sweeping blade of energy at head height.
          float d = uv.y; float n = vn2(vec2(m.x * .4 - uTime * 9., m.y * 1.2 + uTime * 5.));
          c = vI.rgb * (pow(1. - d, 2.5) * 4. + .3 + .7 * n * (1. - d)) + smoothstep(.10, .0, d) * 5.; c *= al;
        #elif KIND == 5
          // Gravity well: a black heart with light falling in round it.
          float rim = clamp(1. - abs(dot(normalize(vN), normalize(cameraPosition - vP))), 0., 1.);
          float an = atan(vL.y, vL.x); float sw = .5 + .5 * sin(an * 3. + rim * 14. - uTime * 10.);
          c = vI.rgb * pow(rim, 2.4) * (1.5 + 3. * sw) * al; a = smoothstep(.95, .55, rim) * al;
        #elif KIND == 6
          // Accretion disc.
          float r = length(vUv - .5) * 2., an = atan(vUv.y - .5, vUv.x - .5);
          float s = fbm2(vec2(an * 1.6 + r * 5. - uTime * 5., r * 9.)); float e = smoothstep(.36, .46, r) * smoothstep(1., .5, r);
          c = mix(vI.rgb, vec3(1.), .25) * e * (s * 3.4 + .2) * al;
        #elif KIND == 7
          // Shield bubble / aura.
          vec2 h = vec2(atan(vL.z, vL.x) * 5., vL.y * 5.); float hx = abs(fract(h.x + floor(h.y) * .5) - .5) + abs(fract(h.y) - .5);
          c = vI.rgb * (fres * 2.6 + smoothstep(.8, .92, hx) * .22 * (.4 + fres)) * al;
        #elif KIND == 8
          // Speed cone (a craft at full tilt): thin shell of shocked air.
          c = vI.rgb * smoothstep(1., .2, uv.y) * pow(uv.y, .4) * (.25 + .75 * smoothstep(.5, .9, vn2(vec2(vUv.x * 40., vUv.y * 4. - uTime * 12.)))) * al;
        #elif KIND == 9
          // A ring running out across the ground: one thin bright edge and the scuffed air behind it.
          float r = length(uv - .5) * 2., an = atan(uv.y - .5, uv.x - .5), w = 1.6 / max(4., vS.x) + .012;
          float rag = (vn2(vec2(an * 9., uTime * 6.)) - .5) * .03; r += rag;
          // Gone by the time it's in the lens: a ring you're inside is just a white screen.
          al *= smoothstep(9., 34., length(vP - cameraPosition));
          c = vI.rgb * (smoothstep(w, 0., abs(r - .95)) * 2.6 + smoothstep(.5, .95, r) * step(r, .95) * .22 * vn2(vec2(an * 24., r * 9. - uTime * 8.))) * al;
        #elif KIND == 10
          // A strip painted in light: a bright line down each side and arrows running along it.
          vec2 q = vec2(abs(uv.x - .5) * 2., uv.y); float wide = vS.x, ed = (1. - q.x) * wide * .5;
          float cell = min(3.4, wide * .5), cx = abs(fract(m.x / cell) - .5) * 2.; if (wide < 9.) cx = q.x * 1.1;
          float k = fract(m.y / 5. - cx * .32 - uTime * 2.6), ch = smoothstep(.5, .56, k) * smoothstep(.96, .9, k) * smoothstep(1.02, .9, cx);
          c = vI.rgb * (ch * 2.1 + .13 + smoothstep(.34, .2, abs(ed - .3)) * 3.) * al;
        #elif KIND == 11
          // Where something is about to land: a red patch with a clear edge that fills from the middle out. Full is now.
          vec2 e = (.5 - abs(uv - .5)) * vS.xy; float ed = min(e.x, e.y), line = smoothstep(.62, .4, ed);
          float inn = step(abs(uv.x - .5) * 2., al), f = smoothstep(520., 320., length(vP - cameraPosition));
          c = (vI.rgb * (.2 + .85 * inn) * (1. - line) + mix(vI.rgb, vec3(1.), .4) * line * 1.5) * f; a = .78 * f;
        #endif
        #if KIND == 5 || KIND == 11
          gl_FragColor = vec4(c, a);
        #else
          gl_FragColor = vec4(haze(c, vP) * smoothstep(900., 500., length(vP - cameraPosition)), 1.);
          gl_FragColor.rgb = max(gl_FragColor.rgb - haze(vec3(0.), vP), 0.);
        #endif
      }`,
  });
}

const _m = new THREE.Matrix4();
const _k = new THREE.Matrix4();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

export class Props {
  readonly group = new THREE.Group();
  private pools: Pool[] = [];
  private own: THREE.Material[] = [];
  private f = newFrame();
  private warn = new THREE.Color();
  private safe = new THREE.Color();
  private p: Record<'low' | 'beam' | 'pillar' | 'post' | 'drone' | 'mine' | 'cell' | 'ring' | 'repair' | 'ammo' | 'slab' | 'shard' | 'car' | 'tent' | 'moon' | 'mirror' | 'laser' | 'film' | 'pad' | 'shock' | 'blade' | 'well' | 'disc' | 'hoop' | 'bubble' | 'sparrow' | 'chunk' | 'up' | 'down' | 'strip' | 'mark', Pool>;
  /** Show the way past things (Settings, and never in a replay). */
  signs = true;
  private gap: Gap = { x: 0, w: 0 };
  private hop = new THREE.Color(HOP);
  private dive = new THREE.Color(DIVE);
  private go = new THREE.Color(GO);
  private red = new THREE.Color(DANGER);
  readonly mat: THREE.MeshStandardMaterial;

  constructor(mats: Materials, shared: Shared, world: WorldId) {
    const S = SKINS[world];
    this.warn.set(S.warn);
    this.safe.set(S.safe);
    const mat = (this.mat = mats.uber({ field: true, panel: 5, rock: 9, rim: 0.65, env: 1.1, key2: 0.2 }));
    const chrome = mats.uber({ field: true, env: 1.8, rim: 0.4, key: 'mirror', frag: 'diffuseColor.rgb = vec3(.92, .88, .96); metalnessFactor = 1.; roughnessFactor = .03; totalEmissiveRadiance = vec3(1., .06, .12) * (.05 + .5 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.) + 3. * smoothstep(.965, .99, max(abs(vObj.x) / 3.3, abs(vObj.y) / 4.2)));' });
    const mk = (f: (k: Kit) => void) => {
      const k = new Kit();
      f(k);
      return k.build();
    };
    const P = (g: THREE.BufferGeometry, cap: number, m: THREE.Material = mat, shadow = m === mat) => {
      const q = new Pool(g, m, cap, this.group, shadow);
      this.pools.push(q);
      return q;
    };
    const E = (g: THREE.BufferGeometry, kind: number, cap: number, bl?: THREE.Blending) => {
      const m = energy(shared, kind, bl);
      if (kind === 5 || kind === 11) {
        m.blending = THREE.CustomBlending;
        m.blendSrc = THREE.OneFactor;
        m.blendDst = THREE.OneMinusSrcAlphaFactor;
      }
      this.own.push(m);
      const q = new Pool(g, m, cap, this.group);
      q.mesh.renderOrder = 55;
      return this.pools.push(q), q;
    };
    const plane = (w = 1, h = 1) => new THREE.PlaneGeometry(w, h);
    this.p = {
      // Four metres of hurdle: a wedge of armour with a burning top edge.
      low: P(mk((k) => {
        k.box(3.96, LOW_H - 0.35, 1.5, S.body, 0, (LOW_H - 0.35) / 2, 0, { b: 0.16, tz: 0.45 });
        k.box(4, 0.32, 0.55, LIT(HOP, 4.5), 0, LOW_H - 0.2, 0, { b: 0.1 });
        for (const x of [-1.3, 0, 1.3]) k.box(0.55, 1.1, 0.12, LIT(HOP, 1.8), x, 0.95, 0.72, { b: 0.03, rz: 0.55, rx: -0.2 });
        k.both(() => k.box(0.3, LOW_H + 0.1, 1.7, S.trim, 1.86, LOW_H / 2, 0, { b: 0.08, tz: 0.5 }));
      }), 60),
      // Four metres of overhead gantry, its belly lit as a line to get under.
      beam: P(mk((k) => {
        k.box(3.98, 3.4, 3, S.body, 0, BEAM_Y + 2.1, 0, { b: 0.35 });
        k.box(4, 0.3, 2.2, LIT(DIVE, 5), 0, BEAM_Y + 0.22, 0, { b: 0.08 });
        k.box(4, 0.7, 3.5, S.trim, 0, BEAM_Y + 3.9, 0, { b: 0.15 });
        k.box(3.4, 1.5, 0.4, S.dark, 0, BEAM_Y + 2.1, 1.5, { b: 0.1 });
        for (const x of [-1.1, 0, 1.1]) k.box(0.5, 1.0, 0.1, LIT(DIVE, 2.4), x, BEAM_Y + 2.1, 1.74, { b: 0.03, rz: -0.55 });
        k.both(() => k.box(0.35, 5, 0.5, S.trim, 1.6, BEAM_Y + 6.4, 0, { b: 0.08, rz: 0.24 }));
        k.box(3.98, 0.6, 1.4, S.dark, 0, BEAM_Y + 9, 0, { b: 0.15 });
      }), 60),
      // A blockhouse, unit half width 1.
      pillar: P(mk((k) => {
        if (world === 'ember') {
          for (let i = 0; i < 6; i++) k.at(((i % 3) - 1) * 0.62, 0, ((i % 2) - 0.5) * 1.4, () => k.cyl(0.52, 0.16, 11 + ((i * 7) % 5), S.body, 0, 6 + ((i * 7) % 5) / 2, 0, { seg: 7 }), 0.06 * (i - 2), i, 0.05 * (i - 3));
          k.box(1.9, 1.4, 3.2, S.dark, 0, 0.6, 0, { b: 0.3 });
        } else if (world === 'abyss') {
          for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.4; k.tube([[x, -0.5, 0], [x * 1.1, 4, Math.sin(i) * 0.5], [x * 0.8 + 0.1, 9, Math.cos(i) * 0.7], [x * 1.15, 14 + (i % 3), 0]], (u) => 0.32 * (1 - u * 0.5), i % 2 ? S.body : S.trim, { side: 9 }); k.ball(0.32, LIT(S.warn, 3.5), x * 1.15, 14 + (i % 3), 0, { seg: 8 }); }
          k.box(1.9, 1.2, 2.4, S.dark, 0, 0.5, 0, { b: 0.4 });
        } else {
          k.box(1.96, 13, 3.4, S.body, 0, 6.5, 0, { b: 0.14, tx: 0.92, tz: 0.8 });
          k.box(2, 1.2, 4, S.dark, 0, 0.6, 0, { b: 0.12 });
          k.box(1.7, 1.6, 2.4, S.trim, 0, 13.5, 0, { b: 0.12, tx: 0.7, tz: 0.7 });
          for (let i = 0; i < 3; i++) k.box(1.7, 0.5, 0.3, S.dark, 0, 8.6 + i * 1.4, 1.5, { b: 0.06 });
        }
        // A light down each side so you can see what's left of the gap.
        k.both(() => k.box(0.05, 11.5, 0.2, LIT(S.warn, 5), 0.985, 6.2, 1.55, { b: 0.01 }));
        for (let i = 0; i < 3; i++) k.box(0.55, 0.5, 0.1, LIT(S.warn, 2.6), (i - 1) * 0.6, 3.2, 1.76, { b: 0.02, rz: 0.6 });
      }), 60),
      post: P(mk((k) => {
        k.box(0.7, 12.4, 0.9, S.body, 0, 6.2, 0, { b: 0.14, tx: 0.7, tz: 0.7 });
        k.box(1.1, 1.4, 1.4, S.trim, 0, 0.7, 0, { b: 0.2 });
        for (let i = 0; i < 8; i++) k.box(0.3, 0.22, 1.0, LIT(S.warn, 4), 0, 0.75 + i * 1.5, 0, { b: 0.05 });
      }), 60),
      drone: P(mk((k) => {
        // A freight drone: slab body, four ducted fans, hazard lights, somebody's shipping containers.
        k.box(6.4, 1.5, 4.6, S.body, 0, 0, 0, { b: 0.4, tx: 0.85, tz: 0.85 });
        k.box(5, 1.9, 3.2, S.trim, 0, -1.4, 0, { b: 0.12 });
        k.box(5.1, 0.16, 3.3, S.dark, 0, -1.1, 0);
        k.box(5.1, 0.16, 3.3, S.dark, 0, -1.8, 0);
        k.box(2.2, 0.8, 1.2, S.dark, 0, 0.9, 1.6, { b: 0.2, tx: 0.7 });
        k.box(1.9, 0.3, 0.1, LIT('#ffd9a0', 3), 0, 0.95, 2.15, { b: 0.05 });
        for (const x of [-1, 1]) for (const z of [-1, 1]) {
          k.ring(1.05, 0.2, S.trim, x * 3.4, 0.3, z * 2.2, { rx: Math.PI / 2, seg: 20, side: 7 });
          k.cyl(0.95, 0.95, 0.06, LIT(S.warn, 2.2), x * 3.4, 0.2, z * 2.2, { seg: 16 });
          k.box(0.35, 0.4, 0.35, LIT(S.warn, 7), x * 3.4, 0.62, z * 3.3, { b: 0.1 });
        }
        k.box(6.2, 0.18, 0.12, LIT(S.warn, 5), 0, -0.5, 2.2, { b: 0.04 });
      }), 14),
      mine: P(mk((k) => {
        k.ball(1.15, S.dark, 0, 0, 0, { seg: 18 });
        k.ring(1.2, 0.12, S.trim, 0, 0, 0, { rx: Math.PI / 2, seg: 24, side: 6 });
        k.ball(0.5, LIT(S.warn, 7), 0, 0, 0.82, { seg: 12, sz: 0.7 });
        k.ball(0.5, LIT(S.warn, 7), 0, 0, -0.82, { seg: 12, sz: 0.7 });
        for (let i = 0; i < 12; i++) { const y = 1 - (i / 11) * 2; const r = Math.sqrt(Math.max(0, 1 - y * y)); const a = i * 2.4; k.at(0, 0, 0, () => k.cyl(0.16, 0.02, 0.85, S.trim, 0, 1.45, 0, { seg: 6 }), Math.acos(y) * Math.cos(a) * (r > 0 ? 1 : 1), 0, Math.acos(y) * Math.sin(a)); }
      }), 40),
      cell: P(mk((k) => {
        k.lathe([[0, -1], [0.52, -0.1], [0.38, 0.32], [0, 1]], { c: S.safe, glow: 2.4, rough: 0.1 }, 0, 0, 0, { seg: 4 });
        k.lathe([[0, -0.55], [0.24, 0], [0, 0.6]], { c: '#ffffff', glow: 5 }, 0, 0, 0, { seg: 4 });
      }), 120),
      ring: P(mk((k) => {
        k.ring(4.5, 0.26, S.trim, 0, 0, 0, { seg: 48, side: 8 });
        k.ring(4.2, 0.1, LIT(S.safe, 6), 0, 0, 0.1, { seg: 48, side: 6 });
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.box(1.3, 0.75, 0.9, S.body, Math.cos(a) * 4.6, Math.sin(a) * 4.6, 0, { rz: a + Math.PI / 2, b: 0.16 }); k.box(0.7, 0.12, 0.95, LIT(S.safe, 5), Math.cos(a) * 5.0, Math.sin(a) * 5.0, 0, { rz: a + Math.PI / 2, b: 0.03 }); }
      }), 16),
      repair: P(mk((k) => {
        k.box(1.7, 0.62, 0.5, LIT('#6dff9a', 3), 0, 0, 0, { b: 0.1 });
        k.box(0.62, 1.7, 0.5, LIT('#6dff9a', 3), 0, 0, 0, { b: 0.1 });
        k.ring(1.5, 0.1, S.trim, 0, 0, 0, { seg: 30 });
        k.ring(1.5, 0.05, LIT('#6dff9a', 6), 0, 0, 0, { seg: 30, ry: Math.PI / 2 });
      }), 6),
      ammo: P(mk((k) => {
        for (const x of [-0.55, 0, 0.55]) { k.cyl(0.2, 0.2, 1.1, S.trim, x, -0.1, 0, { seg: 10 }); k.cyl(0.2, 0.02, 0.5, LIT('#ffb347', 5), x, 0.7, 0, { seg: 10 }); }
        k.ring(1.5, 0.1, S.trim, 0, 0, 0, { seg: 30 });
        k.ring(1.5, 0.05, LIT('#ffb347', 6), 0, 0, 0, { seg: 30, ry: Math.PI / 2 });
      }), 6),
      // A piece of the road itself, ragged and still lit.
      slab: P(mk((k) => {
        k.box(9, 1.7, 6, { c: '#4a4e5c', rough: 0.5, metal: 0.5, pat: 'panel' }, 0, 0.3, 0, { b: 0.2 });
        for (let i = 0; i < 11; i++) k.box(1.6 + (i % 3) * 0.7, 1.4 + (i % 4) * 0.5, 1.6 + (i % 2), { c: '#6a5446', rough: 0.9, pat: 'rock' }, ((i * 37) % 80) / 10 - 4, -1 - (i % 3) * 0.4, ((i * 53) % 50) / 10 - 2.5, { b: 0.3, rx: i, ry: i * 2, rz: i * 0.4 });
        k.both(() => k.box(0.3, 0.3, 6.2, LIT(DANGER, 5), 4.3, 1.2, 0, { b: 0.05 }));
        for (let i = 0; i < 5; i++) k.tube([[(i - 2) * 1.7, 0, 2.8], [(i - 2) * 1.8, 0.2, 3.8], [(i - 2) * 2, -0.6 + (i % 2), 4.8]], 0.07, { c: '#a06a48', metal: 1, rough: 0.4 }, { side: 5 });
      }), 6),
      shard: P(mk((k) => {
        const ice: Look = { c: '#8fdcff', rough: 0.05, metal: 0.3, glow: 0.7 };
        for (let i = 0; i < 9; i++) { const a = i * 2.4; const l = i ? 5 + ((i * 13) % 5) : 12; k.at(Math.cos(a) * (i ? 1.1 : 0), -0.6, Math.sin(a) * (i ? 1.1 : 0), () => k.cyl(i ? 0.6 : 1.05, 0.04, l, ice, 0, l / 2, 0, { seg: 5 }), Math.sin(a) * (i ? 0.35 : 0), a, -Math.cos(a) * (i ? 0.35 : 0)); }
      }), 12),
      car: P(mk((k) => {
        const c: Look = { c: '#ffffff', rough: 0.25, metal: 0.5 };
        k.loft([{ z: -2.6, w: 0.7, h: 0.3, y: -0.1, n: 3 }, { z: -1.6, w: 1.2, h: 0.5, n: 3.4 }, { z: 0.8, w: 1.3, h: 0.6, n: 3.6 }, { z: 2.4, w: 1.1, h: 0.45, n: 3.4 }], c, { seg: 18 });
        k.loft([{ z: -1.2, w: 0.7, h: 0.1, y: 0.4 }, { z: -0.3, w: 0.95, h: 0.42, y: 0.55, n: 3 }, { z: 1, w: 0.95, h: 0.42, y: 0.55, n: 3 }, { z: 1.8, w: 0.7, h: 0.1, y: 0.4 }], { c: '#0a1420', rough: 0.05, metal: 0.6 }, { seg: 16 });
        k.both(() => { k.box(0.5, 0.16, 0.1, LIT('#fff2d0', 7), 0.65, 0.02, -2.4); k.box(0.7, 0.14, 0.1, LIT('#ff2a20', 7), 0.6, 0.1, 2.42); k.cyl(0.42, 0.42, 0.2, LIT('#6fe0ff', 3), 0.8, -0.55, 1.5, { seg: 14 }); k.cyl(0.42, 0.42, 0.2, LIT('#6fe0ff', 3), 0.8, -0.55, -1.4, { seg: 14 }); });
      }), 8),
      tent: P(mk((k) => {
        const sk: Look = { c: '#1f4a52', rough: 0.25, metal: 0.1, pat: 'organic' };
        const pts: [number, number, number][] = [[0, -6, 0], [0.5, 0, 0], [0.9, 5, 0.6], [0.1, 10, 1.6], [-1.2, 13.4, 2.6], [-1.4, 14.6, 4.4], [-0.3, 14.2, 5.4]];
        k.tube(pts, (u) => 2.1 * Math.pow(1 - u, 0.6) + 0.2, sk, { side: 14, seg: 34 });
        for (let i = 0; i < 11; i++) { const u = i / 11; k.ball(0.5 * (1 - u * 0.6), LIT(DANGER, 3.6), 0.9 * Math.sin(u * 3) + (i % 2 ? 0.7 : -0.7) * (1 - u * 0.6), u * 13, 1.7 * Math.pow(1 - u, 0.6) + u * 2.4, { seg: 8, sz: 0.5 }); }
      }), 12),
      moon: P(mk((k) => {
        k.ball(3.5, { c: '#8d86a6', rough: 0.95, pat: 'rock' }, 0, 0, 0, { seg: 26 });
        k.ring(4.6, 0.12, LIT(DANGER, 5), 0, 0, 0, { rx: 1.2, seg: 44, side: 6 });
      }), 8),
      mirror: P(bevelPane(), 16, chrome),
      laser: E(plane(), 0, 40),
      film: E(new THREE.CircleGeometry(1, 40), 1, 16),
      pad: E(plane(), 2, 16),
      shock: E(plane(), 3, 8),
      blade: E(plane(), 4, 6),
      well: E(new THREE.SphereGeometry(1, 26, 18), 5, 6, THREE.NormalBlending),
      disc: E(plane(2, 2), 6, 12),
      hoop: E(plane(2, 2), 9, 24),
      // Wreckage off a set piece: whatever this place is built of, torn off and dropped, seven metres either side of the
      // middle and lit down its edges so you can see what's left of the road.
      chunk: P(mk((k) => {
        let q = 131;
        const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
        const hot = LIT('#ff9a5a', 1.6);
        const main: Look = world === 'halcyon' ? { c: '#7a7683', rough: 0.8, metal: 0.1, pat: 'panel' } : world === 'abyss' ? { c: '#38535a', rough: 0.5, metal: 0.4, pat: 'panel' } : S.body;
        k.box(13.2, 12, 6.4, main, 0, 5.4, 0, { b: 0.7, tx: 0.86, tz: 0.8, rz: 0.04 });
        for (let i = 0; i < 20; i++) k.box(1.6 + r() * 4, 1.2 + r() * 4, 1.6 + r() * 3.4, i % 3 ? main : S.dark, (r() - 0.5) * 11.6, r() * 12.4, (r() - 0.5) * 7, { b: 0.35, rx: r() * 0.8, ry: r(), rz: r() * 0.9 });
        for (let i = 0; i < 4; i++) k.box(11.6 - i, 0.7, 7.2, S.dark, 0, 2 + i * 3, 0, { b: 0.15, rz: (r() - 0.5) * 0.12 });
        for (let i = 0; i < 9; i++) k.tube([[(r() - 0.5) * 11, 11, (r() - 0.5) * 4], [(r() - 0.5) * 12, 13, (r() - 0.5) * 5], [(r() - 0.5) * 13, 14 + r() * 3, (r() - 0.5) * 6]], 0.12, i % 3 ? S.trim : hot, { side: 4, seg: 5 });
        for (let i = 0; i < 9; i++) k.box(0.6 + r() * 2.4, 0.3 + r() * 0.8, 0.3, hot, (r() - 0.5) * 10.6, 1 + r() * 10, 3.3 + r() * 0.4, { b: 0.08, rz: r() });
        k.both(() => k.box(0.3, 11.5, 0.5, LIT(S.warn, 5), 6.75, 5.8, 3.1, { b: 0.06 }));
      }), 10),
      // Your wingmen: a dart with a lamp for an eye and two little guns.
      sparrow: P(mk((k) => {
        const green = LIT('#7dffb0', 5);
        const white: Look = { c: '#e8efe9', rough: 0.3, metal: 0.2 };
        k.loft([{ z: -1.7, w: 0.05, h: 0.05 }, { z: -0.9, w: 0.3, h: 0.24 }, { z: 0.3, w: 0.42, h: 0.34 }, { z: 1.1, w: 0.26, h: 0.24 }], white, { seg: 12 });
        k.ball(0.2, LIT('#7dffb0', 8), 0, 0.16, -0.72, { seg: 8, sz: 1.6 });
        k.both(() => {
          k.plate([[0.2, 0.7], [1.9, -0.5], [2.0, -0.9], [0.3, -0.7]], 0.09, S.dark, 0, 0, 0, { rx: -Math.PI / 2, rz: 0 });
          k.box(0.06, 0.5, 0.7, white, 1.9, 0.12, 0.75, { b: 0.02, rz: -0.3, tz: 0.5 });
          k.box(0.05, 0.05, 0.9, green, 1.1, 0.07, 0.1, { b: 0.01, ry: 0.6 });
          k.cyl(0.06, 0.06, 1.0, S.trim, 0.55, -0.16, -0.8, { rx: Math.PI / 2, seg: 8 });
          k.cyl(0.16, 0.12, 0.3, green, 0.28, 0, 1.2, { rx: Math.PI / 2, seg: 10 });
        });
      }), 2),
      bubble: E(new THREE.SphereGeometry(1, 28, 20), 7, 28),
      mark: E(plane(), 11, 48),
      // Up over it, or down under it: two fat chevrons on a dark backing, so they read against any sky.
      up: P(mk((k) => arrows(k, HOP, 1)), 8, mat, false),
      down: P(mk((k) => arrows(k, DIVE, -1)), 8, mat, false),
      strip: E(plane(), 10, 150),
    };
  }

  /** The track's frame at s, then an offset, a turn and a scale. */
  private place(run: Run, s: number, x: number, y: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    trackMatrix(run.track, s, x, y, _m, this.f);
    _k.compose(_p.set(0, 0, 0), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));
    return _m.multiply(_k);
  }

  sync(run: Run, time: number, view: number, scenes: Scenes | null = null) {
    const p = this.p;
    for (const q of this.pools) q.begin();
    const w = this.warn;
    const g = this.safe;
    const far = Math.min(view, 900);
    for (let i = run.cursor; i < run.items.length; i++) {
      const it = run.items[i];
      const ds = it.s - run.s;
      if (ds > far) break;
      if (it.scene >= 0 && it.kind !== 'ring' && it.kind !== 'pad' && it.kind !== 'mine') {
        if (run.gone[i] !== 1) this.wreck(run, i, scenes);
        continue;
      }
      if (run.gone[i] && !(it.scene >= 0 && it.kind !== 'mine' && run.scene)) continue;
      switch (it.kind) {
        case 'low':
        case 'beam': {
          const n = Math.max(1, Math.round((it.w * 2) / 4));
          const step = (it.w * 2) / n;
          for (let j = 0; j < n; j++) (it.kind === 'low' ? p.low : p.beam).add(this.place(run, it.s, it.x - it.w + step * (j + 0.5), 0, step / 4, 1, 1));
          break;
        }
        case 'pillar':
          p.pillar.add(this.place(run, it.s, it.x, 0, it.w, 1, 1));
          break;
        case 'laser':
          p.laser.add(this.place(run, it.s, it.x, 6, it.w * 2, 12, 1), w.r, w.g, w.b, 1);
          p.post.add(this.place(run, it.s, it.x - it.w, 0));
          p.post.add(this.place(run, it.s, it.x + it.w, 0));
          break;
        case 'mover': {
          const x = run.itemX(it);
          const v = Math.cos(run.time * it.rate * 2 + it.phase);
          p.drone.add(this.place(run, it.s, x, 3.4 + Math.sin(time * 3 + it.phase) * 0.2, 1, 1, 1, 0, 0, -v * 0.22));
          break;
        }
        case 'mine':
          p.mine.add(this.place(run, it.s, it.x, it.y + Math.sin(time * 2.4 + it.s) * 0.3, 1.15 + 0.06 * Math.sin(time * 9 + it.s), undefined, undefined, time * 0.7, time + it.s, 0));
          break;
        case 'cell':
          p.cell.add(this.place(run, it.s, it.x, it.y, 0.78, undefined, undefined, 0, time * 3.4 + it.s * 0.1, 0));
          break;
        case 'ring':
          p.ring.add(this.place(run, it.s, it.x, it.y, 1, 1, 1, 0, 0, time * 0.7 + it.s));
          p.film.add(this.place(run, it.s, it.x, it.y, 4.2, 4.2, 1), g.r, g.g, g.b, 1);
          break;
        case 'pad':
          p.pad.add(this.place(run, it.s, it.x, 0.14, 9, 13, 1, -Math.PI / 2, 0, 0), g.r, g.g, g.b, 1);
          break;
        case 'repair':
          p.repair.add(this.place(run, it.s, it.x, it.y, 1, 1, 1, 0, time * 2, 0));
          break;
        case 'ammo':
          p.ammo.add(this.place(run, it.s, it.x, it.y, 1, 1, 1, 0, time * 2, 0));
          break;
      }
    }
    if (this.signs && (run.state === 'go' || run.state === 'intro')) this.point(run, far);
    for (const b of run.bodies) {
      if (!b.alive || b.s < run.s - 25) continue;
      const live = b.t >= b.arm;
      const grow = Math.min(1, b.t / Math.max(0.05, b.arm));
      const pop = live ? Math.min(1, (b.t - b.arm) / 0.16) : 0;
      // Whatever stands on the road or is thrown at it says so on the road first.
      if (b.kind === 'shard' || b.kind === 'tentacle' || b.kind === 'mirror' || b.kind === 'well') this.mark(run, b.s, b.x, b.w * 2 + 1, 11, grow);
      if (b.kind === 'slab' || b.kind === 'car' || b.kind === 'moon') {
        if (live) this.lands(run, b.s - run.s, -b.vs, b.x, b.vx, b.w + 0.8);
        const r = b.kind === 'slab' ? 6.4 : b.kind === 'car' ? 4.8 : 4.9 * (0.4 + 0.6 * grow);
        p.bubble.add(this.place(run, b.s, b.x, b.y, r), this.red.r, this.red.g, this.red.b, 0.4 + 0.6 * grow);
      }
      switch (b.kind) {
        case 'slab': {
          const t = b.t * (live ? 5 : 1.4) + b.seed * 6;
          p.slab.add(this.place(run, b.s, b.x, b.y, 1.05, undefined, undefined, t * 0.8, b.seed * 6, t * 0.5));
          break;
        }
        case 'car': {
          const t = b.t * (live ? 7 : 2) + b.seed * 6;
          _c.setHSL(b.seed, 0.7, 0.5);
          p.car.add(this.place(run, b.s, b.x, b.y, 1.5, undefined, undefined, t * 0.6, t * 0.4, t), _c.r, _c.g, _c.b, b.seed);
          break;
        }
        case 'moon':
          p.moon.add(this.place(run, b.s, b.x, b.y, 0.4 + 0.6 * grow, undefined, undefined, b.t, b.t * 1.4 + b.seed * 6, 0));
          break;
        case 'shard':
          p.shard.add(this.place(run, b.s, b.x, 0, 1, live ? 0.25 + 0.75 * pop : 0.12 * grow, 1, 0, b.seed * 6, 0));
          break;
        case 'tentacle': {
          const h = live ? 0.2 + 0.8 * pop : 0.08 * grow;
          const sway = Math.sin(time * 3 + b.seed * 9) * 0.14;
          p.tent.add(this.place(run, b.s, b.x, -1, 1, h, 1, sway * 0.5, b.x > 0 ? 0.6 : -0.6, sway));
          break;
        }
        case 'mirror':
          p.mirror.add(this.place(run, b.s, b.x, b.y, b.w / 3.3, grow, 1, 0, Math.sin(time * 1.4 + b.seed * 6) * 0.1, 0));
          break;
        case 'well': {
          const k = grow * (1 + 0.06 * Math.sin(time * 12));
          p.well.add(this.place(run, b.s, b.x, b.y, 2.3 * k), this.red.r, this.red.g, this.red.b, live ? 1 : grow * 0.5);
          p.disc.add(this.place(run, b.s, b.x, b.y, 7.5 * k, 7.5 * k, 1, 1.25, 0, 0.3), this.red.r, this.red.g, this.red.b, live ? 1 : grow * 0.6);
          break;
        }
        case 'shock':
          if (b.t > b.arm - 0.25) for (let j = 0; j < 2; j++) p.shock.add(this.place(run, b.s + j * 1.4, 0, 1.7 + j * 0.6, b.w * 2, 3.4 + j * 1.2, 1), this.hop.r, this.hop.g * 0.85, this.hop.b, live ? 1 - j * 0.45 : 0.3);
          break;
        case 'sweep':
          p.blade.add(this.place(run, b.s, 0, BEAM_Y + 6, b.w * 2.4, 12, 1), 0.25, 0.5, 1, live ? 1 : grow * 0.35);
          break;
        default:
      }
    }
    for (const q of this.pools) q.end();
  }

  /** The signs: an arrow over each barrier and a strip of road that says when, and a lit lane through each wall. */
  private point(run: Run, far: number) {
    const p = this.p;
    const see = Math.min(far, Math.max(300, run.v * SIGNS.ahead));
    let from = run.x;
    let last = -1e9;
    for (let i = run.cursor; i < run.items.length; i++) {
      const it = run.items[i];
      const ds = it.s - run.s;
      if (ds > see) break;
      // A set piece marks its own road.
      if (ds < SIGNS.gone || run.gone[i] || it.scene >= 0) continue;
      const come = Math.min(1, (see - ds) / 50);
      const kind = signOf(it.kind);
      if (kind) {
        const up = kind === 1;
        const reach = Math.max(0, it.w - 3);
        const x = Math.min(it.x + reach, Math.max(it.x - reach, run.x));
        const k = Math.min(SIGNS.most, Math.max(1, ds * SIGNS.grow)) * come;
        (up ? p.up : p.down).add(this.place(run, it.s - (up ? 0 : 4), x, (up ? SIGN_Y.low : SIGN_Y.beam) + (k - 1) * 3.1, k));
        const c = up ? this.hop : this.dive;
        for (let j = 0; j < SIGNS.mark; j++) this.lay(run, it.s - 12 - SIGNS.piece * (j + 0.5), it.x, it.w * 2 - 3, c, come * 0.75);
      } else if ((it.kind === 'pillar' || it.kind === 'laser') && it.s - last >= 4) {
        last = it.s;
        if (!gapAt(run, i, 0, from, 0, this.gap)) continue;
        const g = this.gap;
        from = Math.min(g.x + g.w, Math.max(g.x - g.w, from));
        for (let j = 0; j < SIGNS.lane; j++) this.lay(run, it.s + SIGNS.piece * (0.5 - j), from, 5.4, this.go, come);
      }
    }
  }
  private lay(run: Run, s: number, x: number, w: number, c: THREE.Color, a: number) {
    if (s > run.s + 4) this.p.strip.add(this.place(run, s, x, 0.12, w, SIGNS.piece, 1, -Math.PI / 2, 0, 0), c.r, c.g, c.b, a);
  }

  /** One of a set piece's obstacles: falling into place, or down. */
  private wreck(run: Run, i: number, scenes: Scenes | null) {
    const it = run.items[i];
    const q = run.scenes[it.scene];
    if (!q || q.phase < 1) return;
    const left = run.gone[i] === 2 ? it.live - q.t : 0;
    if (left > FALL) return;
    if (scenes?.draws(it.scene, it.kind)) {
      // The show has this one, bar the moon's shock, which is the same rolling front the villains throw.
      if (q.def.id === 'moonstrike' && it.kind === 'low' && left < 0.3) for (let j = 0; j < 3; j++) this.p.shock.add(this.place(run, it.s + j * 1.4, 0, 1.6 + j * 0.6, it.w * 2, 3.2 + j * 1.3, 1), this.hop.r, this.hop.g * 0.85, this.hop.b, 1 - j * 0.3);
      return;
    }
    const y = left > 0 ? drop(left) : 0;
    const spin = left > 0 ? left * 1.9 * (i % 2 ? 1 : -1) : 0;
    if (it.kind === 'pillar') this.p.chunk.add(this.place(run, it.s, it.x + left * 9 * (i % 2 ? 1 : -1), it.y - 7 + y, it.w / 7, 1, 1, spin * 0.6, 0, spin), 1, 1, 1, i);
    else {
      const n = Math.max(1, Math.round((it.w * 2) / 4));
      const step = (it.w * 2) / n;
      const pool = it.kind === 'low' ? this.p.low : this.p.beam;
      for (let j = 0; j < n; j++) pool.add(this.place(run, it.s, it.x - it.w + step * (j + 0.5), y, step / 4, 1, 1, 0, 0, spin * 0.3));
    }
  }

  /** A shield bubble or aura, for this frame only (call between sync's begin and the draw). */
  bubble(m: THREE.Matrix4, c: THREE.Color, a: number) {
    this.more('bubble', m, c.r, c.g, c.b, a);
  }
  /** A patch of road about to be hit, `k` of the way there (this frame only). */
  mark(run: Run, s: number, x: number, w: number, l: number, k: number) {
    if (s > run.s + 5) this.p.mark.add(this.place(run, s, x, 0.16, w, l, 1, -Math.PI / 2, 0, 0), this.red.r, this.red.g, this.red.b, k);
  }
  /** Something in the air `d` metres off, closing at `v`: marks where on the road it meets you. */
  lands(run: Run, d: number, v: number, x: number, vx: number, half: number) {
    const t = d / Math.max(20, v);
    if (d > 4 && t < 2.2) this.mark(run, run.s + run.v * t + 3, x + vx * t, half * 2, 12, 1 - t / 2.2);
    this.p.mark.end();
  }
  /** One more of something, for this frame only. */
  more(what: 'bubble' | 'disc' | 'hoop' | 'shock' | 'sparrow', m: THREE.Matrix4, r = 1, g = 1, b = 1, a = 0) {
    this.p[what].add(m, r, g, b, a);
    this.p[what].end();
  }

  dispose() {
    for (const q of this.pools) q.dispose();
    for (const m of this.own) m.dispose();
    this.group.removeFromParent();
  }
}

function arrows(k: Kit, c: string, way: 1 | -1) {
  const chev = (w: number, t: number, y: number): [number, number][] => {
    const pts: [number, number][] = [[-w, y - w * 0.62], [0, y + w * 0.38], [w, y - w * 0.62], [w, y - w * 0.62 + t], [0, y + w * 0.38 + t], [-w, y - w * 0.62 + t]];
    return way > 0 ? pts : pts.map(([a, b]) => [a, -b] as [number, number]).reverse();
  };
  for (const y of [-0.75, 0.75]) {
    k.plate(chev(2.05, 1.12, y - 0.16), 0.2, { c: '#07090f', rough: 0.9 }, 0, 0, -0.14);
    k.plate(chev(1.8, 0.78, y), 0.16, LIT(c, 3.4), 0, 0, 0.06);
  }
}

function bevelPane(): THREE.BufferGeometry {
  const k = new Kit();
  k.plate([[-3.3, -4], [-1.4, -4.2], [2.6, -4.1], [3.3, -2.2], [3.1, 3.2], [1.2, 4.2], [-2.4, 4], [-3.2, 1.6]], 0.3, { c: '#ffffff', rough: 0.03, metal: 1 }, 0, 0, 0, { b: 0.08 });
  return k.build();
}
