// What every set piece is made of. A `Show` is built with its track (so nothing is made while you fly), stands in the
// world at its spot, and is told once a frame what time it is on the scene's own clock (core/scenes.ts): below zero it's
// on its way, zero is the hit, above zero is the aftermath.
//
// Everything is laid out in metres round the middle of the scene: +x is the side of the road it comes from, y is up,
// and -z is the way you're flying.

import * as THREE from 'three';
import type { ItemKind } from '../../core/course.ts';
import type { Run } from '../../core/run.ts';
import type { Scene } from '../../core/scenes.ts';
import { newFrame, type Track } from '../../core/track.ts';
import { BEAM, FX, type Beams, type Particles } from '../fx.ts';
import { skyMaterial, type Shared } from '../glsl.ts';
import type { Materials } from '../materials.ts';

/** What a show gets to build with. */
export interface Make {
  mats: Materials;
  shared: Shared;
  track: Track;
  s: number;
  /** Which side it comes from: the group is mirrored so the show can always build as if it were the right. */
  side: number;
  group: THREE.Group;
  /** 0.45 on a phone to 1.3. */
  dens: number;
  own: { dispose(): void }[];
}

export interface Show {
  /** Kinds of obstacle the show draws itself; the rest fall as wreckage (props.ts). */
  own: readonly ItemKind[];
  /** Where the camera should steal a look at t, or null. */
  look?(t: number, o: THREE.Vector3): boolean;
  update(c: Cue): void;
}
export type Maker = (m: Make) => Show;

const R = () => Math.random() * 2 - 1;

/** This frame of a set piece, and everything it can set off. */
export class Cue {
  run!: Run;
  q!: Scene;
  t = -99;
  was = -99;
  dt = 0;
  time = 0;
  dens = 1;
  P!: Particles;
  B!: Beams;
  /** Scene space to the world, and which way +x points. */
  m = new THREE.Matrix4();
  flash: (p: THREE.Vector3, c: THREE.ColorRepresentation, power: number, t?: number) => void = () => {};
  shockAt: (p: THREE.Vector3, k: number) => void = () => {};
  kick: (k: number) => void = () => {};
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private c = new THREE.Color();

  /** True on the one frame the clock goes past t. */
  pass(t: number): boolean {
    return this.was < t && this.t >= t;
  }
  /** 0 before a, 1 after b. */
  ramp(a: number, b: number): number {
    return Math.min(1, Math.max(0, (this.t - a) / (b - a)));
  }
  /** About n times a second, never on a frozen frame. */
  chance(n: number): boolean {
    return this.dt > 0 && Math.random() < n * this.dt * (0.4 + 0.6 * this.dens);
  }
  at(x: number, y: number, z: number, o = this.v): THREE.Vector3 {
    return o.set(x, y, z).applyMatrix4(this.m);
  }
  /** The big one: fireball, ring, sparks, chunks, light and a shove. */
  blast(x: number, y: number, z: number, size: number, color: THREE.ColorRepresentation, k = 1) {
    const p = this.at(x, y, z);
    this.P.burst(p, this.w.set(0, size * 0.3, 0), size, color, this.dens * k);
    this.flash(p, color, Math.min(2200, 60 * size), 0.35);
    // A ripple in the picture for the big ones only: a few at once turns the road to jelly.
    if (size >= 18) this.shockAt(p, Math.min(0.55, size / 60));
  }
  /** Rolling cloud: a few very big soft puffs thrown outward. */
  dust(x: number, y: number, z: number, size: number, n: number, color = '#8a7a72', out = 1) {
    this.c.set(color);
    const c = Math.ceil(n * (0.4 + 0.6 * this.dens));
    for (let i = 0; i < c; i++) {
      const p = this.at(x + R() * size, y + Math.random() * size * 0.4, z + R() * size);
      this.P.add(FX.smoke, p.x, p.y, p.z, R() * size * 1.1 * out, size * (0.12 + Math.random() * 0.35), R() * size * 1.1 * out, 2.2 + Math.random() * 2, size * 0.5, size * (1.5 + Math.random()), this.c.r, this.c.g, this.c.b, 0.9);
    }
  }
  fire(x: number, y: number, z: number, size: number, up = 12) {
    const p = this.at(x, y, z);
    this.P.add(FX.fire, p.x + R() * size * 0.4, p.y, p.z + R() * size * 0.4, R() * 5, up * (0.6 + Math.random() * 0.8), R() * 5, 0.8 + Math.random() * 0.6, size * 0.5, size * 1.5, 1.35, 0.52, 0.14, 0.8);
  }
  smoke(x: number, y: number, z: number, size: number, up = 16, k = 0.13) {
    const p = this.at(x, y, z);
    this.P.add(FX.smoke, p.x + R() * size * 0.3, p.y, p.z + R() * size * 0.3, R() * 4, up, R() * 4, 2.4 + Math.random() * 1.6, size * 0.6, size * 2.6, k, k * 0.9, k, 0.4);
  }
  sparks(x: number, y: number, z: number, n: number, speed: number, c: [number, number, number] = [2.2, 1.2, 0.4], size = 0.4) {
    const p = this.at(x, y, z);
    const k = Math.ceil(n * (0.4 + 0.6 * this.dens));
    for (let i = 0; i < k; i++) this.P.add(FX.spark, p.x, p.y, p.z, R() * speed, Math.random() * speed, R() * speed, 0.5 + Math.random() * 0.8, size, size * 0.2, c[0], c[1], c[2], 0.8);
  }
  chunks(x: number, y: number, z: number, n: number, speed: number, size: number, c: [number, number, number] = [0.2, 0.18, 0.18]) {
    const p = this.at(x, y, z);
    const k = Math.ceil(n * (0.4 + 0.6 * this.dens));
    for (let i = 0; i < k; i++) this.P.add(FX.chunk, p.x + R() * size * 3, p.y, p.z + R() * size * 3, R() * speed, (0.3 + Math.random()) * speed, R() * speed, 1.4 + Math.random() * 1.2, size * (0.4 + Math.random()), size * 0.5, c[0], c[1], c[2], 0.25);
  }
  /** White water thrown up in a crown. */
  splash(x: number, y: number, z: number, size: number, n: number, tint: [number, number, number] = [0.55, 0.75, 0.8]) {
    const k = Math.ceil(n * (0.4 + 0.6 * this.dens));
    for (let i = 0; i < k; i++) {
      const a = Math.random() * 6.28;
      const p = this.at(x + Math.cos(a) * size * 0.5, y, z + Math.sin(a) * size * 0.5);
      const o = size * (0.4 + Math.random() * 0.9);
      this.P.add(i % 3 ? FX.smoke : FX.spark, p.x, p.y, p.z, Math.cos(a) * o * 0.7, size * (1 + Math.random() * 1.7), Math.sin(a) * o * 0.7, 1.2 + Math.random() * 1.3, i % 3 ? size * 0.22 : 0.9, i % 3 ? size * (0.5 + Math.random() * 0.5) : 0.3, tint[0], tint[1], tint[2], 0.7);
    }
  }
  bolt(a: [number, number, number], b: [number, number, number], w: number, r: number, g: number, bl: number) {
    const p = this.at(...a, this.v);
    const q = this.at(...b, this.w);
    this.B.add(BEAM.zap, p.x, p.y, p.z, q.x, q.y, q.z, w, r, g, bl, Math.floor(this.time * 30));
  }
  ray(a: [number, number, number], b: [number, number, number], w: number, r: number, g: number, bl: number, kind: number = BEAM.ray) {
    const p = this.at(...a, this.v);
    const q = this.at(...b, this.w);
    this.B.add(kind, p.x, p.y, p.z, q.x, q.y, q.z, w, r, g, bl, 1);
  }
}

/**
 * Moving water: foam torn into streaks along v, glass-dark between, lit through where it's thin. The show gives it a
 * vertex shader that ends by setting `vP` (world), `vN`, `vUv` and `vFoam` (0 calm .. 1 white).
 */
export function water(shared: Shared, vertexShader: string, uniforms: Record<string, THREE.IUniform>, deep: string, thin: string, glow = 0): THREE.ShaderMaterial {
  return skyMaterial(shared, {
    side: THREE.DoubleSide,
    transparent: true,
    uniforms: { ...uniforms, uDeep: { value: new THREE.Color(deep) }, uThin: { value: new THREE.Color(thin) }, uLit: { value: glow } },
    vertexShader,
    fragmentShader: `
      uniform vec3 uDeep, uThin; uniform float uLit; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam;
      void main(){
        vec3 v = normalize(cameraPosition - vP), n = normalize(vN); if (dot(n, v) < 0.) n = -n;
        vec2 q = vec2(vUv.x, vUv.y - uTime * 1.6);
        float s1 = fbm2(q * vec2(9., 1.6)), s2 = vn2(q * vec2(34., 5.) + s1 * 3.);
        n = normalize(n + vec3(s1 - .5, 0., s2 - .5) * .5);
        float fr = pow(1. - clamp(dot(n, v), 0., 1.), 3.);
        float back = pow(max(dot(-v, uSunDir), 0.), 2.);
        vec3 c = mix(uDeep, uThin, clamp(s1 * .7 + fr * .3 + back * .4, 0., 1.));
        c += skyBase(reflect(-v, n)) * (.10 + .75 * fr) + uSunCol * pow(max(dot(reflect(-uSunDir, n), v), 0.), 60.) * .5;
        float foam = smoothstep(.62 - vFoam * .5, .86 - vFoam * .35, s1 * .6 + s2 * .5);
        // Foam has holes in it, and a lit side.
        float torn = smoothstep(.25, .8, vn2(q * vec2(17., 11.) + s2 * 2.));
        c = mix(c, vec3(.66, .78, .82) * (uHorizon * .7 + .3) * (.45 + .75 * torn) * (.6 + .5 * clamp(n.y * .5 + .5, 0., 1.)), foam * .9);
        c += uThin * uLit * smoothstep(.55, .75, s1) * (1. - foam) + uThin * uLit * foam * .35;
        gl_FragColor = vec4(haze(c, vP), clamp(.86 + foam * .14, 0., 1.));
      }`,
  });
}

/**
 * A sheet that follows the road: `n` cross sections from `from` metres before the scene over `len`, `m` points round
 * each. The shader gets the road's centre as `position`, its right and up as `aR` and `aU`, and how far along and
 * round it is as `aT`, and bends the rest itself.
 */
export function sweep(o: Make, from: number, len: number, n: number, m: number): THREE.BufferGeometry {
  const f = newFrame();
  const a: number[] = [];
  const r: number[] = [];
  const u: number[] = [];
  const t: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    o.track.frame(o.s - from + (i / n) * len, f);
    for (let j = 0; j <= m; j++) {
      a.push(f.px, f.py, f.pz);
      r.push(f.rx * o.side, f.ry * o.side, f.rz * o.side);
      u.push(f.ux, f.uy, f.uz);
      t.push(i / n, j / m);
      const v = i * (m + 1) + j;
      if (i < n && j < m) idx.push(v, v + m + 1, v + 1, v + 1, v + m + 1, v + m + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
  g.setAttribute('aR', new THREE.Float32BufferAttribute(r, 3));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(u, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 2));
  g.setIndex(idx);
  return g;
}
/** A child of the scene's group whose own space is the world's, for things that are laid along the road. */
export function inWorld(o: Make): THREE.Group {
  const w = new THREE.Group();
  w.matrixAutoUpdate = false;
  w.matrix.copy(o.group.matrix).invert();
  o.group.add(w);
  return w;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const ease = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
export const rnd = (seed: number) => {
  let q = seed;
  return () => ((q = (q * 16807) % 2147483647) / 2147483647);
};
