// The road itself: a sculpted ribbon swept along the track, drawn in slabs, with one shader per world for the surface.
// The same shader paints everything villains do to the deck (warnings, ice, scorch, holes torn right through), so a
// telegraph lies exactly on the road however it twists.

import * as THREE from 'three';
import type { Run, Zone } from '../core/run.ts';
import { LEAD_IN, STEP, newFrame, type Track } from '../core/track.ts';
import { SCENE } from '../core/scenes.ts';
import type { Materials } from './materials.ts';
import { DANGER, DIVE, HOP } from './props.ts';
import { SNAP_AT } from './sets/orbit.ts';
import { clamp01 } from './sets/set.ts';

export type DeckStyle = 'city' | 'halo' | 'coral' | 'glass';
const STYLE: Record<DeckStyle, number> = { city: 0, halo: 1, coral: 2, glass: 3 };
export const ZONES = 10;
const red = new THREE.Color(DANGER);
const hop = new THREE.Color(HOP);
const duck = new THREE.Color(DIVE);
const SLAB = 40; // samples per slab

/** Cross section, right half: x as (multiple of half width, metres out), y, part (0 deck, 1 light strip, 2 hull). */
const PROFILE: [number, number, number, number][] = [
  [0, 0, 0, 0], [0.35, 0, 0, 0], [0.7, 0, 0, 0], [1, -0.6, 0, 0],
  [1, -0.6, 0, 2], [1, 0, 0.5, 2],
  [1, 0, 0.5, 1], [1, 0.34, 1.02, 1],
  [1, 0.34, 1.02, 2], [1, 1.15, 1.25, 2],
  [1, 1.15, 1.25, 2], [1, 1.7, 0.7, 2],
  [1, 1.7, 0.7, 2], [1, 1.75, -0.7, 2],
  [1, 1.75, -0.7, 1], [1, 1.7, -0.95, 1],
  [1, 1.7, -0.95, 2], [0.92, 0, -2.3, 2],
  [0.92, 0, -2.3, 2], [0.42, 0, -3.5, 2],
  [0.42, 0, -3.5, 2], [0, 0, -3.9, 2],
];

export class Deck {
  readonly group = new THREE.Group();
  private zones = Array.from({ length: ZONES }, () => new THREE.Vector4(0, 0, 0, 0));
  /** kind, warning 0..1, live 0..1, colour as a hue-ish packed number. */
  private info = Array.from({ length: ZONES }, () => new THREE.Vector4(0, 0, 0, 0));
  private tint = Array.from({ length: ZONES }, () => new THREE.Vector4(0, 0, 0, 0));
  private slabs: { s0: number; s1: number; mesh: THREE.Mesh }[] = [];
  private c = new THREE.Color();
  readonly material: THREE.MeshStandardMaterial;
  private here = { value: 0 };
  /** Road that has gone missing altogether: from, to (metres), and 1 when it has. */
  readonly gap = { value: new THREE.Vector4(0, 0, 0, 0) };

  constructor(
    private track: Track,
    mats: Materials,
    style: DeckStyle,
    light: THREE.ColorRepresentation,
    accent: THREE.ColorRepresentation,
  ) {
    this.material = mats.uber({
      side: THREE.DoubleSide,
      panel: 9,
      rim: 0.12,
      key: `deck${style}`,
      uniforms: {
        uZ: { value: this.zones },
        uZi: { value: this.info },
        uZc: { value: this.tint },
        uLight: { value: new THREE.Color(light) },
        uAccent: { value: new THREE.Color(accent) },
        uHere: this.here,
        uGap: this.gap,
      },
      declV: 'attribute vec4 aTrk; varying vec4 vTrk;',
      declF: `varying vec4 vTrk;\n#define STYLE ${STYLE[style]}`,
      vert: 'vTrk = aTrk;',
      frag: DECK,
      calm: true,
    });
  }

  /** Lays the road a slab at a time, so whoever asks can draw frames in between. */
  *build(): Generator<void, void, void> {
    const f = newFrame();
    const P = PROFILE.length;
    const cols = P * 2;
    const n = this.track.n;
    for (let a = 0; a < n - 1; a += SLAB) {
      if (a) yield;
      const b = Math.min(n - 1, a + SLAB);
      const rows = b - a + 1;
      const pos = new Float32Array(rows * cols * 3);
      const nor = new Float32Array(rows * cols * 3);
      const col = new Float32Array(rows * cols * 3).fill(1);
      const mat = new Float32Array(rows * cols * 4);
      const trk = new Float32Array(rows * cols * 4);
      const idx: number[] = [];
      for (let r = 0; r < rows; r++) {
        const s = (a + r) * STEP - LEAD_IN;
        this.track.frame(s, f);
        for (let c = 0; c < cols; c++) {
          const side = c < P ? 1 : -1;
          const k = c % P;
          const [m, o, y, part] = PROFILE[k];
          const x = side * (m * f.half + o);
          const i = (r * cols + c) * 3;
          pos[i] = f.px + f.rx * x + f.ux * y;
          pos[i + 1] = f.py + f.ry * x + f.uy * y;
          pos[i + 2] = f.pz + f.rz * x + f.uz * y;
          // Each strip of the profile is flat: its normal is square to it.
          const e = k % 2 ? k - 1 : k + 1;
          const q = part === 0 ? null : PROFILE[e];
          let nx = 0;
          let ny = 1;
          if (q) {
            const dx = (q[0] - m) * f.half + (q[1] - o);
            const dy = q[2] - y;
            const l = Math.hypot(dx, dy) || 1;
            const g = k % 2 ? -1 : 1;
            nx = (-dy / l) * g * side;
            ny = (dx / l) * g;
          }
          nor[i] = f.rx * nx + f.ux * ny;
          nor[i + 1] = f.ry * nx + f.uy * ny;
          nor[i + 2] = f.rz * nx + f.uz * ny;
          const j = (r * cols + c) * 4;
          trk[j] = x;
          trk[j + 1] = s;
          trk[j + 2] = part;
          trk[j + 3] = f.half;
          mat[j] = 0.45;
          mat[j + 1] = part === 2 ? 0.7 : 0.2;
          mat[j + 2] = 0;
          mat[j + 3] = part === 2 ? 0 : 11;
          if (r === rows - 1) continue;
        }
        if (r === rows - 1) continue;
        for (let side = 0; side < 2; side++) {
          const strip = (k: number) => {
            const v0 = r * cols + side * P + k;
            const v1 = v0 + 1;
            const v2 = v0 + cols;
            const v3 = v1 + cols;
            // r grows forward (away): right side winds one way, left the other.
            if (side === 0) idx.push(v0, v1, v2, v1, v3, v2);
            else idx.push(v0, v2, v1, v1, v2, v3);
          };
          strip(0);
          strip(1);
          strip(2);
          for (let k = 4; k < P; k += 2) strip(k);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
      g.setAttribute('aTrk', new THREE.BufferAttribute(trk, 4));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.slabs.push({ s0: a * STEP - LEAD_IN, s1: b * STEP - LEAD_IN, mesh });
    }
  }

  update(s: number, view: number, run: Run | null) {
    this.here.value = s;
    for (const b of this.slabs) b.mesh.visible = b.s1 > s - 170 && b.s0 < s + view;
    let n = 0;
    if (run)
      for (const z of run.zones) {
        if (!z.alive || Number.isNaN(z.x0) || n >= ZONES || z.t < 0) continue;
        this.set(n++, z);
      }
    // Where a set piece is about to drop something: the same rings and hatching the villains use, closing as it falls.
    this.gap.value.z = 0;
    const q = run?.scene;
    if (run && q) {
      const g = q.def.gap;
      if (g) this.gap.value.set(q.s + g[0], q.s + g[1], q.t > SNAP_AT ? 1 : 0, 0);
      for (let i = q.i0; i < q.i1 && n < ZONES; i++) {
        const it = run.items[i];
        if (!run.looming(i) || it.kind === 'ring' || it.kind === 'pad' || it.y > 10) continue;
        const k = clamp01(1 - (it.live - q.t) / SCENE.mark);
        const deep = it.kind === 'pillar' ? 7 : 3.4;
        this.zones[n].set(it.s - deep, it.s + deep, Math.max(-18, it.x - it.w), Math.min(18, it.x + it.w));
        this.info[n].set(4, k, 0, 0);
        const c = it.kind === 'beam' ? duck : it.kind === 'low' ? hop : red;
        this.tint[n].set(c.r, c.g, c.b, 1);
        n++;
      }
    }
    for (; n < ZONES; n++) this.info[n].x = 0;
  }

  private set(i: number, z: Zone) {
    const kind = z.kind === 'ice' ? 1 : z.kind === 'hole' ? 2 : z.kind === 'strike' ? 3 : z.kind === 'lane' ? 4 : 5;
    this.zones[i].set(z.s0, z.s1, z.x0, z.x1);
    this.info[i].set(kind, Math.min(1, z.t / Math.max(0.01, z.warn)), z.t < z.warn ? 0 : Math.max(0, 1 - (z.t - z.warn) / z.live), z.dmg > 0 ? 1 : 0);
    // Ice only takes your grip, so it stays the colour of ice. Everything else is danger, whoever sent it.
    this.c.set(z.kind === 'ice' ? z.color : DANGER);
    this.tint[i].set(this.c.r, this.c.g, this.c.b, 1);
  }

  dispose() {
    for (const b of this.slabs) b.mesh.geometry.dispose();
  }
}

const DECK = /* glsl */ `
{
  float x = vTrk.x, s = vTrk.y, part = vTrk.z, half_ = vTrk.w;
  float fs = fwidth(s), fx = fwidth(x);
  float near = clamp(1.3 - fs * .35, 0., 1.);
  if (uGap.z > .5) { // torn off: ragged ends, still hot
    float rag = (vn2(vec2(x * .8, 3.)) - .5) * 5. + (vn2(vec2(x * 3.1, 9.)) - .5) * 2.; float e = min(s - uGap.x - rag, uGap.y + rag - s);
    if (e > 0.) discard; totalEmissiveRadiance += vec3(4., 1.4, .3) * exp(e * .9);
  }
  if (part < .5) {
    vec2 uv = vec2(x, s) * .085;
    vec4 t = texture2D(tPanel, uv);
    vec4 rk = texture2D(tRock, vec2(x, s) * .03);
    float seam = 1. - smoothstep(.0, .09 + fs, abs(fract(s / 24.) - .5) * 24. - 11.86 + .0);
    seam = smoothstep(11.8 - fs, 11.93, abs(fract(s / 24.) - .5) * 24.) * near;
    float edge = smoothstep(half_ - 3.2, half_ - .6, abs(x));
    vec3 glow = vec3(0.);
    #if STYLE == 0
      // Wet black composite over a lit substructure: puddles, painted lanes, chevrons that run ahead of you.
      float wet = smoothstep(.42, .62, fbm2(vec2(x, s) * vec2(.11, .045)));
      diffuseColor.rgb = mix(vec3(.05, .055, .07), vec3(.028, .032, .042), t.w) * (1. - .45 * t.z * near);
      normal = cBump(normal, uv, t.xy * 2. - 1., .16 * near * (1. - wet));
      roughnessFactor = mix(.36 + .2 * t.w, .07, wet);
      metalnessFactor = .35;
      float dash = step(.42, fract(s / 12.)) * (1. - smoothstep(.1, .16 + fx, abs(abs(x) - half_ * .36)));
      glow += uLight * dash * .9;
      float cv = fract((s - abs(x) * .9) / 9. - uTime * 2.2);
      glow += uAccent * smoothstep(.62, .7, cv) * smoothstep(1., .92, cv) * edge * .25;
      diffuseColor.rgb += .10 * seam;
      // The strips mirrored in the wet: a long smear that sharpens where there's water.
      float gz = pow(1. - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.), 3.);
      vec3 stripC = mix(uLight, uAccent, smoothstep(.45, .55, fract(s / 520.)));
      // The city upside down in it: coloured light from the towers either side, sliding as you pass.
      { vec3 rf = reflect(normalize(vWP - cameraPosition), inverseTransformDirection(normalize(vNormal), viewMatrix));
        // Long columns pointing at you, broken up by the ripple, the way lights lie in a wet street; new ones as you go.
        float u = atan(rf.x, rf.z) + (vn2(vec2(x * .5, s * .9)) - .5) * .024, go = dot(cameraPosition.xz, vec2(.013, .009));
        float col = smoothstep(.52, .8, vn2(vec2(u * 26., go))) + .6 * smoothstep(.6, .85, vn2(vec2(u * 70., go * 2. + 9.)));
        vec3 ink = mix(vec3(1., .52, .22), mix(uLight, uAccent, smoothstep(.4, .6, vn2(vec2(u * 13., go + 5.)))), smoothstep(.35, .6, vn2(vec2(u * 19., go + 1.))));
        glow += ink * col * (.01 + .2 * gz) * (.15 + .85 * wet) * near; }
      glow += stripC * exp(-(half_ - abs(x)) * mix(.55, .3, wet)) * (.06 + .5 * gz) * (.45 + .75 * wet) * (.8 + .4 * vn2(vec2(x * 1.5, s * .25)));
    #elif STYLE == 1
      // Old hull plate, scorched and patched, hazard paint worn off by a century of landings.
      diffuseColor.rgb = mix(vec3(.30, .31, .33), vec3(.44, .43, .41), t.w) * (1. - .75 * t.z * near);
      float burn = smoothstep(.52, .8, fbm2(vec2(x * .09, s * .02) + 3.));
      diffuseColor.rgb *= 1. - .72 * burn;
      normal = cBump(normal, uv, t.xy * 2. - 1., .3 * near);
      roughnessFactor = mix(.46, .85, burn) + .1 * t.z;
      metalnessFactor = .55;
      float haz = step(.5, fract((s + x) / 3.4)) * smoothstep(half_ - 3.1, half_ - 3., abs(x)) * smoothstep(.35, .5, t.w + rk.w * .3);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5, .48, .44), haz * .5);
      glow += uLight * (1. - smoothstep(.06, .12 + fx, abs(abs(x) - half_ * .4))) * step(.7, fract(s / 16.)) * 1.6;
      glow += uAccent * seam * .5 * step(.5, fract(s / 96.));
    #elif STYLE == 2
      // Grown, not built: dark glassy coral with light running through its veins.
      vec2 q = vec2(x, s) * .13 + (vn2(vec2(x, s) * .3) - .5) * .35; float v1 = 1.;
      { vec2 ip = floor(q), fp = fract(q); float d1 = 8., d2 = 8.;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j); vec2 o = h22(ip + g); vec2 r = g + o - fp; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
        v1 = sqrt(d2) - sqrt(d1); }
      float vein = exp(-v1 * 26. / (1. + fs * .6)) * .75 + exp(-v1 * 6.) * .10;
      diffuseColor.rgb = mix(vec3(.015, .05, .07), vec3(.03, .10, .11), rk.w) * (1. - .5 * rk.z);
      normal = cBump(normal, vec2(x, s) * .03, rk.xy * 2. - 1., .16);
      roughnessFactor = .22 + .3 * rk.w; metalnessFactor = .1;
      float run = pow(.5 + .5 * sin(s * .05 - uTime * 5. + vn2(q * .5) * 5.), 3.);
      glow += mix(uLight, uAccent, vn2(q * .3)) * vein * (.12 + .45 * run);
      glow += uLight * smoothstep(half_ - 2.4, half_ - .7, abs(x)) * .35 * (.6 + .4 * run);
      float step_ = exp(-abs(s - uHere - 1.) * .11) * exp(-x * x * .0) ;
      glow += uLight * vein * step_ * .3;
    #else
      // Black volcanic glass, cracked, with the heat still in it and sand blowing over the top.
      float cr = smoothstep(.5, .95, rk.z);
      diffuseColor.rgb = mix(vec3(.045, .036, .045), vec3(.10, .07, .07), rk.w) * (1. - .5 * t.z * near);
      normal = cBump(normal, vec2(x, s) * .03, rk.xy * 2. - 1., .15);
      roughnessFactor = .2 + .35 * rk.w; metalnessFactor = .12;
      float hot = smoothstep(half_ * .45, half_, abs(x)) * .75 + .25 * vn2(vec2(x, s) * .02);
      glow += vec3(1.1, .34, .08) * cr * hot * .22;
      float sand = smoothstep(.5, .72, fbm2(vec2(x * .06 + sin(s * .01) * 2., s * .022 + uTime * .0)) + .16 * smoothstep(half_ * .6, half_, abs(x)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .36, .19) * (.75 + .4 * rk.w), sand * .85);
      roughnessFactor = mix(roughnessFactor, .95, sand); glow *= 1. - sand * .8;
      glow += uLight * (1. - smoothstep(.1, .18 + fx, abs(abs(x) - half_ * .36))) * step(.5, fract(s / 14.)) * .9 * (1. - sand);
    #endif
    // What the villains have done to it.
    for (int i = 0; i < ${ZONES}; i++) {
      vec4 k = uZi[i];
      if (k.x < .5) continue;
      vec4 z = uZ[i];
      if (s < z.x - 6. || s > z.y + 6. || x < z.z - 6. || x > z.w + 6.) continue;
      vec3 c = uZc[i].rgb;
      float wob = (vn2(vec2(x, s) * .35) - .5) * 5.;
      vec2 mid = vec2((z.z + z.w) * .5, (z.x + z.y) * .5), hw = vec2((z.w - z.z) * .5, (z.y - z.x) * .5);
      vec2 dd = abs(vec2(x, s) - mid) - hw;
      float box = max(dd.x, dd.y);
      if (k.x < 1.5) {
        // Ice: creeping in from the near end, frosted at the edge, deep and blue inside.
        float grow = smoothstep(0., 30., z.x + (z.y - z.x + 30.) * k.y - s);
        float in_ = (1. - smoothstep(-2.5, 0., box + wob * .6)) * grow;
        float crackle = smoothstep(.45, .8, texture2D(tRock, vec2(x, s) * .06).z);
        vec3 ice = mix(vec3(.30, .62, .78), vec3(.85, .96, 1.), crackle);
        diffuseColor.rgb = mix(diffuseColor.rgb, ice, in_ * .9);
        roughnessFactor = mix(roughnessFactor, .05 + crackle * .3, in_); metalnessFactor *= 1. - in_;
        glow = mix(glow, vec3(.05, .25, .38) * (.6 + crackle), in_);
        glow += c * smoothstep(1.6, .0, abs(box + wob * .6)) * grow * .9;
      } else if (k.x < 2.5) {
        float e = box + wob * .55;
        if (k.y < 1.) { // about to go: cracks spread and light comes up through them
          float cr = smoothstep(.4, .75, texture2D(tRock, vec2(x, s) * .045).z);
          float in_ = 1. - smoothstep(-3., 1., e);
          diffuseColor.rgb *= 1. - .8 * in_; glow *= 1. - in_;
          glow += c * (in_ * (.22 + cr * 1.2 * k.y) + smoothstep(1., .3, abs(e)) * 1.6);
        } else { if (e < 0.) discard; glow += c * 2.6 * exp(-e * 1.4); diffuseColor.rgb *= smoothstep(0., 5., e); }
      } else {
        // Anything about to land, whoever sent it: a patch with a clear edge that fills from the middle out. Full is now. The
        // road goes dark under it, so it reads the same on black glass and on sand in the sun.
        float in_ = 1. - smoothstep(-.3 - fx, 0., box), edge_ = 1. - smoothstep(.2, .32 + fx, abs(box + .3));
        float far = k.x < 4.5 && k.x > 3.5 ? smoothstep(420., 60., s - uHere) : 1.;
        float full = step(abs(x - mid.x) / max(hw.x, .1), k.y), on = 1. - k.z;
        diffuseColor.rgb *= 1. - .85 * in_ * far; glow *= 1. - in_ * far; roughnessFactor = mix(roughnessFactor, .9, in_ * far);
        glow += (c * in_ * (.2 + .8 * full) + mix(c, vec3(1.), .4) * edge_ * 1.5) * far * on;
        if (k.z > 0. && k.w > .5) glow += (c * .9 + .03) * in_ * k.z;
      }
    }
    totalEmissiveRadiance += glow;
    diffuseColor.a = 1.;
  } else if (part < 1.5) {
    float run = .55 + .45 * smoothstep(.0, 1., fract(s / 130. - uTime * 1.4));
    vec3 c = mix(uLight, uAccent, step(0., x) * .0 + smoothstep(.45, .55, fract(s / 520.)));
    totalEmissiveRadiance += c * (.9 + .5 * run);
    diffuseColor.rgb = c * .1;
  } else {
    vec2 uv = vec2(abs(x) + vObj.y * 0., s) * .11;
    vec4 t = texture2D(tPanel, uv);
    normal = cBump(normal, uv, t.xy * 2. - 1., .8 * near);
    cCavity = t.z * near;
    #if STYLE == 2
      diffuseColor.rgb = mix(vec3(.02, .07, .08), vec3(.06, .15, .13), t.w); roughnessFactor = .3; metalnessFactor = .1;
    #elif STYLE == 3
      diffuseColor.rgb = mix(vec3(.10, .065, .06), vec3(.2, .12, .09), t.w); roughnessFactor = .5; metalnessFactor = .3;
    #elif STYLE == 1
      diffuseColor.rgb = mix(vec3(.32, .33, .35), vec3(.5, .48, .45), t.w) * (1. - .6 * cCavity); roughnessFactor = .42; metalnessFactor = .75;
    #else
      diffuseColor.rgb = mix(vec3(.07, .075, .09), vec3(.13, .135, .16), t.w) * (1. - .6 * cCavity); roughnessFactor = .32; metalnessFactor = .7;
    #endif
  }
}
`;
