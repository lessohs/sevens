// The pilots: soft pill-shaped people with googly eyes, noodle arms and no idea what they're doing. In the cockpit
// they lean with the turns, stare at whoever's nearest and scream in dives. When the plane goes, they don't.

import * as THREE from 'three';
import type { Air } from './air.ts';
import { blob, tint } from './land.ts';
import type { Island } from './map.ts';
import { Kit } from './props.ts';
import { rng } from './rules.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SKINS = ['#ffcf9e', '#f2b07a', '#c9834f', '#8f5632', '#ffd9b8', '#6d3f26', '#e8a06c'];
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

/** An arm or a leg: a bendy tube through three points. */
class Noodle {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private static readonly L = 9;
  private static readonly S = 7;

  constructor(mat: THREE.Material, colour: string, private r = 0.085) {
    const { L, S } = Noodle, g = new THREE.BufferGeometry(), n = (L + 1) * S, idx: number[] = [], c = new Float32Array(n * 3), col = new THREE.Color(colour);
    for (let i = 0; i < n; i++) col.toArray(c, i * 3);
    for (let i = 0; i < L; i++) for (let j = 0; j < S; j++) {
      const a = i * S + j, b = i * S + ((j + 1) % S);
      idx.push(a, b, a + S, b, b + S, a + S);
    }
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nor);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  set(a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3) {
    const { L, S } = Noodle, t = v1, u = v2, w = v3;
    for (let i = 0; i <= L; i++) {
      const k = i / L, p = (1 - k) * (1 - k), q = 2 * k * (1 - k), r = k * k;
      const x = a.x * p + m.x * q + b.x * r, y = a.y * p + m.y * q + b.y * r, z = a.z * p + m.z * q + b.z * r;
      t.set((m.x - a.x) * (1 - k) + (b.x - m.x) * k, (m.y - a.y) * (1 - k) + (b.y - m.y) * k, (m.z - a.z) * (1 - k) + (b.z - m.z) * k).normalize();
      u.set(t.y, t.z, t.x).cross(t).normalize();
      w.crossVectors(t, u);
      for (let j = 0; j < S; j++) {
        const an = (j / S) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an), o = i * S + j;
        const nx = u.x * c + w.x * s, ny = u.y * c + w.y * s, nz = u.z * c + w.z * s;
        this.pos.setXYZ(o, x + nx * this.r, y + ny * this.r, z + nz * this.r);
        this.nor.setXYZ(o, nx, ny, nz);
      }
    }
    this.pos.needsUpdate = this.nor.needsUpdate = true;
  }
}

export interface Mood {
  /** Push on the pilot, in their own frame (a hard turn squashes them down). */
  g: THREE.Vector3;
  /** Something to look at, in their own frame. */
  look: THREE.Vector3 | null;
  /** 0 calm .. 1 screaming. */
  fear: number;
  /** Air rushing past, 0..1. */
  wind: number;
}

export class Bean {
  readonly group = new THREE.Group();
  /** Leans and squashes. */
  private lean = new THREE.Group();
  private arms: Noodle[] = [];
  private legs: Noodle[] = [];
  private hands: THREE.Mesh[] = [];
  private boots: THREE.Mesh[] = [];
  private eyes: THREE.Group[] = [];
  private pupils: THREE.Mesh[] = [];
  private mouth: THREE.Mesh;
  private scarf: THREE.Mesh;
  private junk: { dispose(): void }[] = [];
  private sway = new THREE.Vector3();
  private swayV = new THREE.Vector3();
  private gaze = new THREE.Vector2();
  private gazeV = new THREE.Vector2();
  private blink = 0;
  private salt: number;
  private fear = 0;
  /** Where the hands and feet are (kept so they lag and flop). */
  private at: THREE.Vector3[] = [];

  constructor(air: Air, colour: string, seed: number) {
    const r = rng(seed * 7919 + 13), tone = SKINS[Math.floor(r() * SKINS.length)];
    this.salt = r() * 100;
    const mat = air.airy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, side: THREE.DoubleSide }), (s) => {
      // Soft skin: light wraps round and the edges glow a little.
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float rimB = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0); totalEmissiveRadiance += diffuseColor.rgb * (0.16 + rimB * 0.5) * uSkyLight;');
    }, 'bean');
    this.junk.push(mat);
    const jacket = new THREE.Color(colour), dark = `#${jacket.clone().multiplyScalar(0.55).getHexString()}`;
    const k = new Kit();
    // The pill: jacket below, face above.
    const pill = (y0: number, y1: number, grow = 1) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 22; i++) {
        const y = y0 + ((y1 - y0) * i) / 22, top = 1.86, R = 0.47 + 0.035 * Math.cos(y * 2.2);
        const x = y < 0.42 ? R * Math.sqrt(Math.max(0, 1 - Math.pow((0.42 - y) / 0.42, 2))) : y > top - 0.47 ? R * Math.sqrt(Math.max(0, 1 - Math.pow((y - top + 0.47) / 0.47, 2))) : R;
        pts.push(new THREE.Vector2(x * grow, y));
      }
      return new THREE.LatheGeometry(pts, 26);
    };
    k.put(pill(0, 0.98, 1.04), dark, colour).put(pill(0.9, 1.86), tone);
    // Fluffy collar, belt and buckle, buttons.
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, f = 0.095 + r() * 0.045;
      k.put(new THREE.SphereGeometry(f, 9, 7).translate(Math.sin(a) * 0.47, 0.96 + (i % 2) * 0.06, Math.cos(a) * 0.47), '#e8d3ac', '#fff8e8');
    }
    k.put(new THREE.TorusGeometry(0.505, 0.045, 6, 26).rotateX(Math.PI / 2).translate(0, 0.4, 0), '#4a2a18').box(0.16, 0.13, 0.06, 0, 0.4, -0.53, '#ffd23f');
    for (const y of [0.56, 0.74]) k.put(new THREE.SphereGeometry(0.04, 8, 6).translate(0, y, -0.51), '#ffe08a');
    // A nose to be proud of.
    const nose = r();
    k.put(new THREE.SphereGeometry(0.1 + nose * 0.075, 14, 10).scale(1, 0.9 + nose * 0.25, 1.1).translate(0, 1.27, -0.5), `#${new THREE.Color(tone).lerp(new THREE.Color('#ff5a4a'), 0.3).getHexString()}`);
    // Whiskers: none, a brush, a handlebar, or a beard.
    const hair = ['#3a2418', '#7a4a26', '#d8a04a', '#1c1c20', '#c8c8c8', '#b5502a'][Math.floor(r() * 6)], style = Math.floor(r() * 4);
    if (style === 1) k.put(blob(0.2, 1, 0.16, 5).scale(1.1, 0.42, 0.5).translate(0, 1.13, -0.49), hair);
    if (style === 2) for (const s of [-1, 1]) k.put(new THREE.TorusGeometry(0.13, 0.052, 8, 14, Math.PI * 1.05).rotateZ(Math.PI + s * 0.35).translate(s * 0.15, 1.16, -0.49), hair);
    if (style === 3) k.put(blob(0.36, 2, 0.16, 8).scale(1.15, 0.85, 0.62).translate(0, 0.96, -0.32), hair);
    // Flying cap, ear flaps, goggles pushed up.
    const cap = ['#7a4526', '#5a3620', '#8a5a30', '#3d4a3a'][Math.floor(r() * 4)];
    k.put(new THREE.SphereGeometry(0.535, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.5).rotateX(0.42).translate(0, 1.4, 0.02), cap);
    for (const s of [-1, 1]) k.put(new THREE.SphereGeometry(0.19, 12, 10).scale(0.42, 1.25, 1).translate(s * 0.47, 1.28, 0.08), cap).put(new THREE.TorusGeometry(0.165, 0.05, 8, 18).rotateX(-0.75).translate(s * 0.175, 1.79, -0.33), '#c9a24a').put(new THREE.SphereGeometry(0.15, 14, 8).scale(1, 1, 0.35).rotateX(-0.75).translate(s * 0.175, 1.79, -0.33), '#8fd6e8', '#d6f4ff');
    k.put(new THREE.TorusGeometry(0.5, 0.04, 6, 30).rotateX(Math.PI / 2 + 0.42).translate(0, 1.6, 0.05), '#2a1a12');
    const body = new THREE.Mesh(k.done(), mat);
    body.castShadow = body.receiveShadow = true;
    this.junk.push(body.geometry);
    this.lean.add(body);

    const white = tint(new THREE.SphereGeometry(0.2, 22, 18), '#ffffff'), black = tint(new THREE.SphereGeometry(0.085, 14, 12).scale(1, 1.15, 0.45), '#0c0c10');
    const shine = tint(new THREE.SphereGeometry(0.024, 8, 6), '#ffffff'), glossy = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.junk.push(white, black, shine, glossy);
    for (const s of [-1, 1]) {
      const eye = new THREE.Group(), ball = new THREE.Mesh(white, mat), pupil = new THREE.Mesh(black, mat), dot = new THREE.Mesh(shine, glossy);
      eye.position.set(s * 0.195, 1.47, -0.38);
      dot.position.set(0.03, 0.04, -0.035);
      pupil.add(dot);
      eye.add(ball, pupil);
      eye.scale.set(1, 1.12, 0.8);
      this.eyes.push(eye);
      this.pupils.push(pupil);
      this.lean.add(eye);
    }
    const m = new Kit().put(new THREE.SphereGeometry(0.15, 16, 12).scale(1, 1, 0.5), '#5a1414').put(new THREE.SphereGeometry(0.09, 10, 8).scale(1.1, 0.6, 0.6).translate(0, -0.07, -0.03), '#ff6f7d').box(0.17, 0.04, 0.05, 0, 0.115, -0.045, '#ffffff').done();
    this.mouth = new THREE.Mesh(m, mat);
    this.mouth.position.set(0, 1.06, -0.45);
    this.junk.push(m);
    this.lean.add(this.mouth);

    const glove = tint(blob(0.15, 2, 0.08, 4), '#5a3620', '#a5673a'), boot = new Kit().put(new THREE.SphereGeometry(0.17, 12, 8).scale(0.95, 0.75, 1.5).translate(0, -0.02, -0.08), '#2a1a12', '#5a3620').can(0.125, 0.15, 0.24, 0, 0.12, 0, '#5a3620', '#7a4a2a', 10).done();
    this.junk.push(glove, boot);
    for (let i = 0; i < 2; i++) {
      const a = new Noodle(mat, colour), l = new Noodle(mat, '#c9b48a', 0.1), h = new THREE.Mesh(glove, mat), b = new THREE.Mesh(boot, mat);
      h.castShadow = b.castShadow = true;
      this.arms.push(a);
      this.legs.push(l);
      this.hands.push(h);
      this.boots.push(b);
      this.junk.push(a.mesh.geometry, l.mesh.geometry);
      this.group.add(a.mesh, l.mesh, h, b);
    }
    for (let i = 0; i < 4; i++) this.at.push(V(0, 0, 0));
    // The scarf: a ribbon in the pilot's colour.
    const N = 12, g = new THREE.BufferGeometry(), idx: number[] = [], c = new Float32Array((N + 1) * 6), light = jacket.clone();
    for (let i = 0; i <= N; i++) {
      const q = Math.floor(i / 2) % 3 === 2 ? new THREE.Color('#fff4dc') : light;
      q.toArray(c, i * 6);
      q.toArray(c, i * 6 + 3);
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((N + 1) * 6).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setIndex(idx);
    this.junk.push(g);
    this.scarf = new THREE.Mesh(g, mat);
    this.scarf.frustumCulled = false;
    this.scarf.castShadow = true;
    this.group.add(this.scarf, this.lean);
  }

  /** Springs for the wobble, eyes, blinking, scarf: whatever the pose. */
  private live(t: number, dt: number, m: Mood) {
    const d = Math.min(dt, 0.04);
    this.fear += (m.fear - this.fear) * Math.min(1, d * 9);
    // A jelly on a spring.
    this.swayV.addScaledVector(v1.copy(m.g).multiplyScalar(0.05).sub(this.sway), 130 * d).multiplyScalar(Math.exp(-7 * d));
    this.sway.addScaledVector(this.swayV, d).clampLength(0, 0.75);
    this.lean.rotation.set(-this.sway.z * 1.1, 0, -this.sway.x * 1.3);
    const sq = 1 + THREE.MathUtils.clamp(this.sway.y, -0.35, 0.35) * 0.7;
    this.lean.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    // Pupils slide about: toward what they're watching, and loosely.
    const want = m.look ? v1.copy(m.look).normalize() : v1.set(Math.sin(t * 0.7 + this.salt) * 0.5, Math.sin(t * 0.43 + this.salt * 2) * 0.25, -1);
    const wx = THREE.MathUtils.clamp(want.x, -1, 1) * (want.z > 0 ? 1.4 : 1), wy = THREE.MathUtils.clamp(want.y, -1, 1);
    this.gazeV.x += ((wx - this.gaze.x) * 160 - this.swayV.x * 26) * d;
    this.gazeV.y += ((wy - this.gaze.y) * 160 - this.swayV.y * 26) * d;
    this.gazeV.multiplyScalar(Math.exp(-11 * d));
    this.gaze.addScaledVector(this.gazeV, d).clampScalar(-1, 1);
    this.blink -= d;
    if (this.blink < 0) this.blink = 1.5 + ((t * 7.3 + this.salt) % 3);
    const shut = this.blink < 0.12 && this.fear < 0.4 ? 0.12 : 1, big = 1 + this.fear * 0.28;
    this.eyes.forEach((e, i) => {
      e.scale.set(big, 1.12 * big * shut, 0.8);
      const x = this.gaze.x * 0.11 * (1 - this.fear * 0.3), y = this.gaze.y * 0.11;
      this.pupils[i].position.set(x, y, -Math.sqrt(Math.max(0.001, 0.038 - x * x - y * y)));
      this.pupils[i].scale.setScalar(1 - this.fear * 0.35);
    });
    const yell = this.fear > 0.35 ? this.fear * (0.8 + 0.2 * Math.sin(t * 31)) : 0;
    this.mouth.scale.set(0.62 + yell * 0.75, 0.2 + yell * 1.45, 1);
    this.mouth.position.y = 1.08 - yell * 0.09;
    // The scarf streams out behind; hangs when there's no wind.
    const p = this.scarf.geometry.attributes.position as THREE.BufferAttribute, N = p.count / 2 - 1;
    for (let i = 0; i <= N; i++) {
      const k = i / N, w = m.wind, a = k * (0.1 + 0.34 * w);
      const y = 1.0 - (1 - w) * k * 0.95 + Math.sin(t * 17 - k * 8 + this.salt) * a * 0.7 * w - this.sway.y * k, x = 0.16 + Math.sin(t * 12 - k * 6 + this.salt * 2) * a - this.sway.x * k * 1.4, z = 0.42 + k * (0.18 + 1.65 * w) * (w > 0.1 ? 1 : 0.4);
      const h = 0.15 * (1 - k * 0.2), roll = Math.sin(t * 9 - k * 5) * 0.8 * w;
      p.setXYZ(i * 2, x - Math.sin(roll) * h, y + Math.cos(roll) * h, z);
      p.setXYZ(i * 2 + 1, x + Math.sin(roll) * h, y - Math.cos(roll) * h, z);
    }
    p.needsUpdate = true;
    this.scarf.geometry.computeVertexNormals();
  }

  /** Moves a hand (0, 1) or foot (2, 3) toward where it wants to be, late. */
  private limb(i: number, x: number, y: number, z: number, dt: number, quick: number) {
    this.at[i].lerp(v1.set(x, y, z), 1 - Math.exp(-quick * dt));
    const leg = i > 1, s = i % 2 ? 1 : -1, end = (leg ? this.boots : this.hands)[i % 2];
    end.position.copy(this.at[i]);
    const from = leg ? v2.set(s * 0.2, 0.16, 0) : v2.set(s * 0.45, 0.8, 0);
    this.lean.updateMatrix();
    from.applyMatrix4(this.lean.matrix);
    const a = from.clone(), b = this.at[i], len = a.distanceTo(b), mid = a.clone().lerp(b, 0.5);
    mid.x += s * Math.max(0.05, 0.34 - len * 0.3);
    mid.y -= leg ? 0 : Math.max(0, 0.3 - len * 0.25);
    if (leg) mid.z -= Math.max(0, 0.42 - len * 0.45);
    (leg ? this.legs : this.arms)[i % 2].set(a, mid, b);
  }

  /** You can't see your own face: from inside the cockpit only the arms are left. */
  inside(yes: boolean) {
    this.lean.visible = this.scarf.visible = !yes;
  }

  /** In the cockpit: hands on the stick, or in the air. */
  sit(t: number, dt: number, m: Mood) {
    this.lean.position.y = 0;
    this.live(t, dt, m);
    for (let i = 0; i < 2; i++) {
      this.legs[i].mesh.visible = this.boots[i].visible = false;
      const s = i ? 1 : -1, up = this.fear > 0.62;
      if (up) this.limb(i, s * (0.72 + Math.sin(t * 19 + i) * 0.14), 1.75 + Math.sin(t * 23 + i * 2) * 0.22, 0.05 + m.wind * 0.35 + Math.cos(t * 21 + i) * 0.16, dt, 16);
      else this.limb(i, s * 0.13 + this.sway.x * 0.4, 0.72, -0.62, dt, 14);
    }
  }

  /** On their feet: `wave` 0..1, `dance` 0..1. */
  stand(t: number, dt: number, wave: number, dance: number, look: THREE.Vector3 | null) {
    const b = t * 8.4 + this.salt, bob = Math.sin(t * 2.1 + this.salt) * 0.5 + Math.sin(b) * dance * 5;
    this.live(t, dt, { g: v3.set(Math.sin(b * 0.5) * dance * 6 + Math.sin(t * 1.1 + this.salt) * 0.7, bob, 0).clone(), look, fear: dance * 0.42 * (Math.sin(b * 0.25) > 0 ? 1 : 0), wind: 0.32 });
    const hop = Math.abs(Math.sin(b * 0.5)) * dance * 0.34;
    this.lean.position.y = 0.42 + hop;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, w = i ? Math.max(wave, dance) : dance;
      this.legs[i].mesh.visible = this.boots[i].visible = true;
      this.limb(i, s * (0.66 + w * 0.12 + Math.sin(t * 10 + i * 3) * 0.16 * w), 0.72 + hop + w * 1.15 + Math.sin(b * 0.5 + i * 3.1) * 0.2 * dance, -0.12 - w * 0.12, dt, 15);
      this.limb(i + 2, s * (0.22 + dance * 0.14 * Math.sin(b * 0.5 + i * 3.1)), 0.13 + Math.max(0, Math.sin(b * 0.5 + i * 3.14)) * dance * 0.4, -0.03, dt, 20);
    }
  }

  /** Flying through the air without a plane. `chute` 0..1. */
  flail(t: number, dt: number, chute: number) {
    this.lean.position.y = 0;
    const wild = 1 - chute;
    this.live(t, dt, { g: v3.set(Math.sin(t * 9) * 5 * wild, Math.sin(t * 7) * 4 * wild, Math.cos(t * 8) * 5 * wild).clone(), look: null, fear: 0.25 + wild * 0.75, wind: 0.3 + wild * 0.5 });
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      this.legs[i].mesh.visible = this.boots[i].visible = true;
      this.limb(i, s * (chute > 0.5 ? 0.42 : 0.85 + Math.sin(t * 15 + i * 2) * 0.4), chute > 0.5 ? 1.95 : 1.2 + Math.sin(t * 17 + i * 4) * 0.8, Math.cos(t * 13 + i) * 0.6 * wild, dt, 14);
      this.limb(i + 2, s * 0.3 + Math.sin(t * 6 + i * 3) * (0.15 + 0.4 * wild), -0.72 + Math.sin(t * 13 + i * 3) * 0.35 * wild, Math.cos(t * (5 + 8 * wild) + i * 3) * 0.4, dt, 12);
    }
  }

  dispose() {
    for (const j of this.junk) j.dispose();
  }
}

/** A pilot on the way down: thrown clear, tumbling, and then (usually) a parachute. */
export class Bail {
  readonly group = new THREE.Group();
  readonly v = new THREE.Vector3();
  private spin = new THREE.Vector3();
  private age = 0;
  private open = 0;
  private canopy: THREE.Mesh;
  private junk: { dispose(): void }[] = [];
  /** Landed: 0 not yet, 1 wet, 2 dry. */
  down = 0;

  constructor(air: Air, readonly bean: Bean, colour: string, p: THREE.Vector3, v: THREE.Vector3) {
    this.group.position.copy(p).y += 2;
    this.v.copy(v).multiplyScalar(0.55).add(V((Math.random() - 0.5) * 12, 22 + Math.random() * 10, (Math.random() - 0.5) * 12));
    this.spin.set(Math.random() * 14 - 7, Math.random() * 6 - 3, Math.random() * 14 - 7);
    const k = new Kit(), R = 3.6;
    for (let i = 0; i < 12; i++) k.put(new THREE.SphereGeometry(R, 3, 8, (i / 12) * Math.PI * 2, Math.PI / 6, 0, Math.PI * 0.42).scale(1, 0.78, 1).translate(0, 3.6, 0), i % 2 ? colour : '#fff4dc');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.bar(V(0, 1.6, 0), V(Math.cos(a) * R * 0.95, 4.25, Math.sin(a) * R * 0.95), 0.03, '#fff4dc');
    }
    const m = air.airy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), undefined, 'leaf2');
    this.canopy = new THREE.Mesh(k.done(), m);
    this.canopy.castShadow = true;
    this.canopy.visible = false;
    this.junk.push(this.canopy.geometry, m);
    bean.group.position.set(0, -0.9, 0);
    this.group.add(bean.group, this.canopy);
  }

  update(t: number, dt: number, isle: Island): 'splash' | 'thud' | 'chute' | null {
    this.age += dt;
    const p = this.group.position;
    if (this.down) {
      this.bean.flail(t, dt, 0.7);
      if (this.down === 1) p.y = -0.6 + Math.sin(t * 2) * 0.2;
      this.canopy.scale.y = Math.max(0.05, this.canopy.scale.y - dt * 0.9);
      this.canopy.position.y -= dt * 0.8;
      return null;
    }
    let news: 'chute' | null = null;
    if (this.age > 1.25 && !this.canopy.visible) {
      this.canopy.visible = true;
      news = 'chute';
    }
    if (this.canopy.visible) this.open = Math.min(1, this.open + dt * 2.6);
    const pop = this.open < 1 ? this.open * (1.6 - 0.6 * this.open) : 1;
    this.canopy.scale.set(pop, 0.4 + pop * 0.6, pop);
    this.v.y -= 24 * dt;
    this.v.multiplyScalar(Math.exp(-(0.25 + this.open * 2.2) * dt));
    p.addScaledVector(this.v, dt);
    if (this.open > 0.2) {
      // Under the canopy: swinging like a clock.
      this.group.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(t * 1.9) * 0.3, t * 0.4, Math.cos(t * 1.6) * 0.3)), 1 - Math.exp(-4 * dt));
    } else {
      const a = this.spin.length();
      this.group.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(v1.copy(this.spin).divideScalar(a || 1), a * dt));
    }
    this.bean.flail(t, dt, this.open);
    const g = isle.ground(p.x, p.z);
    if (p.y < Math.max(0, g) + 0.9) {
      p.y = Math.max(0, g) + 0.9;
      if (this.v.y < -15) {
        // No parachute yet: bounce.
        this.v.y *= -0.45;
        this.v.x *= 0.7;
        this.v.z *= 0.7;
        return g > 0 ? 'thud' : 'splash';
      }
      this.down = g > 0 ? 2 : 1;
      return g > 0 ? 'thud' : 'splash';
    }
    return news;
  }

  dispose() {
    for (const j of this.junk) j.dispose();
  }
}
