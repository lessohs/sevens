// The interns: a bean with noodle arms and legs, enormous eyes and no plan. One mesh with bones, posed by arithmetic (no
// recorded animation), so any mix of running, leaping, flailing and being sat on works.

import * as THREE from 'three';
import { clamp, damp } from '../core/rng.ts';
import type { Kit } from './kit.ts';
import { paint } from './paint.ts';

export const SKINS = ['#ffcf9f', '#e8a06a', '#a9683f', '#6b4029', '#8fd16a', '#7fb8ff', '#ff9fc4', '#c9a2ff'];
export const SHIRTS = ['#ff5a4a', '#ffb32e', '#38b26b', '#2f9fe0', '#7a5bea', '#ff6fb0', '#f4efe2', '#3b4152'];
export const FACES = ['Keen', 'Sleepy', 'Worried', 'Smug', 'Wild'];
export const HATS = ['none', 'pith', 'cap', 'beanie', 'cone', 'bucket', 'cowboy', 'propeller', 'pot', 'chef', 'feathers', 'top', 'duck', 'crown'] as const;

export interface Outfit {
  skin: number;
  shirt: number;
  face: number;
  hat: number;
}

/** What a runner is up to: everything the pose needs, for you and for friends alike. */
export interface Act {
  mode: 'run' | 'lost' | 'ghost' | 'idle';
  why: string | null;
  /** Seconds since it went wrong. */
  lostT: number;
  speed: number;
  up: boolean;
  vy: number;
  y: number;
  sliding: boolean;
  trip: number;
  hit: number;
  /** -1..1: leaning into a turn or a lane change. */
  lean: number;
  boost: boolean;
  chicken: boolean;
  sheet: boolean;
  shroom: boolean;
  idol: boolean;
  scared: boolean;
  /** Seconds left of a shout, and which wave goes with it. */
  shout: number;
  emote: number;
  /** Where the eyes go: across and up, -1..1. */
  look: [number, number];
}
export const idle = (): Act => ({ mode: 'idle', why: null, lostT: 0, speed: 0, up: false, vy: 0, y: 0, sliding: false, trip: 0, hit: 0, lean: 0, boost: false, chicken: false, sheet: false, shroom: false, idol: false, scared: false, shout: 0, emote: 0, look: [0, 0] });

const NAMES = ['hips', 'chest', 'head', 'eyeL', 'eyeR', 'pupL', 'pupR', 'browL', 'browR', 'mouth', 'aL0', 'aL1', 'aL2', 'aR0', 'aR1', 'aR2', 'lL0', 'lL1', 'lL2', 'lR0', 'lR1', 'lR2'] as const;
type BoneName = (typeof NAMES)[number];
const B = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<BoneName, number>;
/** Where each bone sits in the resting pose, and what it hangs from. */
const REST: Record<BoneName, [number, number, number, BoneName | null]> = {
  hips: [0, 0.56, 0, null], chest: [0, 0.8, 0, 'hips'], head: [0, 1.04, 0, 'chest'],
  eyeL: [-0.125, 1.2, -0.27, 'head'], eyeR: [0.125, 1.2, -0.27, 'head'], pupL: [-0.12, 1.2, -0.365, 'head'], pupR: [0.12, 1.2, -0.365, 'head'],
  browL: [-0.135, 1.36, -0.3, 'head'], browR: [0.135, 1.36, -0.3, 'head'], mouth: [0, 1.015, -0.335, 'head'],
  aL0: [-0.31, 0.92, 0, 'chest'], aL1: [-0.31, 0.7, 0, 'aL0'], aL2: [-0.31, 0.48, 0, 'aL1'],
  aR0: [0.31, 0.92, 0, 'chest'], aR1: [0.31, 0.7, 0, 'aR0'], aR2: [0.31, 0.48, 0, 'aR1'],
  lL0: [-0.15, 0.52, 0, 'hips'], lL1: [-0.15, 0.31, 0, 'lL0'], lL2: [-0.15, 0.1, 0, 'lL1'],
  lR0: [0.15, 0.52, 0, 'hips'], lR1: [0.15, 0.31, 0, 'lR0'], lR2: [0.15, 0.1, 0, 'lR1'],
};

/** Collects shapes into one skinned geometry. */
class Clay {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  b: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  ix: number[] = [];
  private col = new THREE.Color();

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, col: string, bone: [number, number, number], ao = 1, glow = 0) {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.p.push(x, y, z);
    this.n.push(nx / l, ny / l, nz / l);
    this.col.set(col);
    this.c.push(Math.sqrt(this.col.r), Math.sqrt(this.col.g), Math.sqrt(this.col.b), glow);
    this.b.push(ao, 0.2, 0.5, 0);
    this.si.push(bone[0], bone[1], 0, 0);
    this.sw.push(1 - bone[2], bone[2], 0, 0);
    return this.p.length / 3 - 1;
  }

  /** A blob: middle, radii, colour. */
  ball(at: [number, number, number], r: [number, number, number], col: string, bone: BoneName, o: { seg?: number; ao?: number; glow?: number; tilt?: number } = {}) {
    const S = o.seg ?? 16;
    const R = Math.ceil(S * 0.6);
    const first = this.p.length / 3;
    const ct = Math.cos(o.tilt ?? 0);
    const st = Math.sin(o.tilt ?? 0);
    for (let i = 0; i <= R; i++)
      for (let j = 0; j <= S; j++) {
        const a = (i / R) * Math.PI;
        const t = (j / S) * Math.PI * 2;
        const u = [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)];
        const x = u[0] * r[0];
        const y = u[1] * r[1];
        const nx = u[0] / r[0];
        const ny = u[1] / r[1];
        this.vert(at[0] + x * ct - y * st, at[1] + x * st + y * ct, at[2] + u[2] * r[2], nx * ct - ny * st, nx * st + ny * ct, u[2] / r[2], col, [B[bone], 0, 0], o.ao ?? 1, o.glow ?? 0);
      }
    this.weave(first, R, S);
  }

  private weave(first: number, rows: number, cols: number) {
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = first + i * (cols + 1) + j;
        const d = a + cols + 1;
        this.ix.push(a, a + 1, d, a + 1, d + 1, d);
      }
  }

  /** The bean: rings from the bottom up, coloured by height, bending with hips, chest and head. */
  bean(skin: string, shirt: string, pants: string) {
    const S = 28;
    const at = (y: number) => {
      const lo = 0.42;
      const hi = 1.46;
      const r = 0.345;
      if (y < lo + r * 0.8) return (r * 1.0 * Math.sqrt(Math.max(0, 1 - ((lo + r * 0.8 - y) / (r * 0.8)) ** 2)));
      if (y > hi - r) return r * Math.sqrt(Math.max(0, 1 - ((y - hi + r) / r) ** 2));
      return r * (1 + 0.02 * Math.sin((y - lo) * 6));
    };
    const cuts: [number, number, string][] = [
      [0.421, 0.6, pants],
      [0.6, 0.645, '#4a3222'],
      [0.645, 0.985, shirt],
      [0.985, 1.459, skin],
    ];
    for (const [a, b, col] of cuts) {
      const rows = Math.max(1, Math.round((b - a) / 0.04));
      const first = this.p.length / 3;
      for (let i = rows; i >= 0; i--) {
        const y = a + ((b - a) * i) / rows;
        const puff = col === shirt ? 0.012 : col === '#4a3222' ? 0.02 : 0;
        const r = at(y) + puff;
        const dr = (at(y + 0.004) - at(y - 0.004)) / 0.008;
        for (let j = 0; j <= S; j++) {
          const t = (j / S) * Math.PI * 2;
          const bone: [number, number, number] = y < 0.8 ? [B.hips, B.chest, clamp((y - 0.5) / 0.3, 0, 1)] : [B.chest, B.head, clamp((y - 0.86) / 0.24, 0, 1)];
          this.vert(Math.cos(t) * r, y, Math.sin(t) * r * 0.94, Math.cos(t), -dr, Math.sin(t), col, bone, y < 0.55 ? 0.65 : 1);
        }
      }
      this.weave(first, rows, S);
    }
  }

  /** A noodle: straight down through three bones, bending smoothly at the joints. */
  limb(x: number, top: number, bones: [BoneName, BoneName, BoneName], ends: [number, number, number], radii: [number, number], cols: [string, number, string]) {
    const S = 10;
    const N = 14;
    const [, j1, j2] = ends;
    const first = this.p.length / 3;
    let rows = 0;
    const ring = (y: number, col: string) => {
      const u = (top - y) / (top - j2);
      const r = radii[0] + (radii[1] - radii[0]) * u;
      const soft = 0.07;
      const w = clamp((j1 + soft - y) / (2 * soft), 0, 1);
      for (let j = 0; j <= S; j++) {
        const t = (j / S) * Math.PI * 2;
        this.vert(x + Math.cos(t) * r, y, Math.sin(t) * r, Math.cos(t), 0, Math.sin(t), col, [B[bones[0]], B[bones[1]], w], u < 0.1 ? 0.7 : 1);
      }
      rows++;
    };
    for (let i = 0; i <= N; i++) {
      const y = top + (j2 - 0.02 - top) * (i / N);
      const prev = top + (j2 - 0.02 - top) * ((i - 1) / N);
      if (i && prev > cols[1] && y <= cols[1]) {
        ring(cols[1], cols[0]);
        ring(cols[1], cols[2]);
      }
      ring(y, y > cols[1] ? cols[0] : cols[2]);
    }
    this.weave(first, rows - 1, S);
  }

  /** One of the Blender models, worn on a bone. */
  wear(g: THREE.BufferGeometry, at: [number, number, number], scale: number, turn: number, bone: BoneName) {
    const first = this.p.length / 3;
    const P = g.attributes.position;
    const N = g.attributes.normal;
    const C = g.attributes.col;
    const K = g.attributes.bake;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) * scale;
      const z = P.getZ(i) * scale;
      this.p.push(at[0] + x * c + z * s, at[1] + P.getY(i) * scale, at[2] - x * s + z * c);
      this.n.push(N.getX(i) * c + N.getZ(i) * s, N.getY(i), -N.getX(i) * s + N.getZ(i) * c);
      this.c.push(C.getX(i), C.getY(i), C.getZ(i), C.getW(i));
      this.b.push(K.getX(i), K.getY(i), K.getZ(i), K.getW(i));
      this.si.push(B[bone], 0, 0, 0);
      this.sw.push(1, 0, 0, 0);
    }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) this.ix.push(first + ix.getX(i));
  }

  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('col', new THREE.Float32BufferAttribute(this.c, 4));
    g.setAttribute('bake', new THREE.Float32BufferAttribute(this.b, 4));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.ix);
    return g;
  }
}

function sculpt(kit: Kit, o: Outfit) {
  const k = new Clay();
  const skin = SKINS[o.skin % SKINS.length];
  const shirt = SHIRTS[o.shirt % SHIRTS.length];
  const pants = '#c2a06a';
  k.bean(skin, shirt, pants);
  for (const [s, L] of [[-1, 'L'], [1, 'R']] as const) {
    const side = (n: string) => (n + L) as BoneName;
    k.limb(s * 0.31, 0.93, [`a${L}0`, `a${L}1`, `a${L}2`], [0.92, 0.7, 0.48], [0.068, 0.05], [shirt, 0.76, skin]);
    k.ball([s * 0.31, 0.43, 0], [0.082, 0.088, 0.075], skin, `a${L}2`, { seg: 12 });
    k.ball([s * 0.255, 0.45, -0.045], [0.03, 0.05, 0.03], skin, `a${L}2`, { seg: 8 });
    k.limb(s * 0.15, 0.54, [`l${L}0`, `l${L}1`, `l${L}2`], [0.52, 0.31, 0.1], [0.085, 0.055], [pants, 0.36, skin]);
    k.ball([s * 0.15, 0.155, 0], [0.066, 0.045, 0.066], '#f6f0e0', `l${L}2`, { seg: 10 });
    k.ball([s * 0.15, 0.07, -0.05], [0.085, 0.075, 0.15], '#7a4526', `l${L}2`, { seg: 14 });
    k.ball([s * 0.15, 0.022, -0.05], [0.092, 0.026, 0.158], '#33241c', `l${L}2`, { seg: 14 });
    // Eyes, a pupil with a spark in it, a brow.
    k.ball([s * 0.125, 1.2, -0.27], [0.118, 0.142, 0.085], '#ffffff', side('eye'), { seg: 18 });
    k.ball([s * 0.12, 1.2, -0.345], [0.052, 0.064, 0.026], '#17131c', side('pup'), { seg: 14 });
    k.ball([s * 0.12 - 0.018, 1.226, -0.368], [0.016, 0.019, 0.01], '#ffffff', side('pup'), { seg: 8, glow: 0.6 });
    const thick = [0.02, 0.017, 0.018, 0.022, 0.03][o.face % 5];
    k.ball([s * 0.135, 1.37, -0.3], [0.088, thick, 0.028], o.skin === 3 ? '#1d120d' : '#4d2f1f', side('brow'), { seg: 10, tilt: 0 });
    k.ball([s * 0.245, 1.08, -0.215], [0.05, 0.034, 0.022], '#ff8f84', 'head', { seg: 10 });
  }
  k.ball([0, 1.015, -0.316], [0.1, 0.085, 0.032], '#5a1420', 'mouth', { seg: 14 });
  k.ball([0, 0.972, -0.338], [0.058, 0.032, 0.018], '#ff7a88', 'mouth', { seg: 10 });
  k.ball([0, 1.07, -0.336], [0.064, 0.018, 0.014], '#ffffff', 'mouth', { seg: 10 });
  // The lanyard: INTERN.
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8 - 0.5) * 1.9;
    k.ball([Math.sin(a) * 0.33, 0.965 - Math.cos(a) * 0.13, -Math.cos(a) * 0.33], [0.05, 0.016, 0.014], '#1f6fd6', 'chest', { seg: 6, tilt: a > 0 ? 0.35 : -0.35 });
  }
  k.ball([0, 0.76, -0.35], [0.075, 0.095, 0.014], '#fffdf4', 'chest', { seg: 12 });
  k.ball([0, 0.785, -0.363], [0.034, 0.036, 0.008], skin, 'chest', { seg: 8 });
  k.ball([0, 0.71, -0.363], [0.05, 0.011, 0.008], '#d8433b', 'chest', { seg: 8 });
  k.wear(kit.get('pack'), [0, 0.52, 0.42], 0.62, Math.PI, 'chest');
  const hat = HATS[o.hat % HATS.length];
  if (hat !== 'none') k.wear(kit.get('hat_' + hat), [0, 1.565, 0.03], 1.04, 0, 'head');
  else for (let i = 0; i < 5; i++) k.ball([(i - 2) * 0.05, 1.47, -0.02 + (i % 2) * 0.05], [0.05, 0.1, 0.05], '#4d2f1f', 'head', { seg: 8, tilt: (2 - i) * 0.35 });
  return k.done();
}

type Turns = Record<BoneName, [number, number, number]>;

export class Body {
  /** Put this where the feet are. */
  readonly group = new THREE.Group();
  readonly mat = paint({ own: true, fades: true, double: true });
  private mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[];
  private now: Turns;
  private drop = 0;
  private phase = Math.random() * 6;
  private t = Math.random() * 60;
  private squash = 1;
  private squashV = 0;
  private blink = 2;
  private scale = 1;
  private size = 1;
  private wasUp = false;
  private props: { sheet: THREE.Mesh; chicken: THREE.Mesh; idol: THREE.Mesh };
  private outfit: Outfit;
  /** Each foot coming down (for the sound of it, and the dust). */
  onStep: ((foot: number) => void) | null = null;

  constructor(
    private kit: Kit,
    outfit: Outfit,
  ) {
    this.outfit = { ...outfit };
    this.bones = NAMES.map((n) => {
      const b = new THREE.Bone();
      b.name = n;
      return b;
    });
    NAMES.forEach((n, i) => {
      const [x, y, z, up] = REST[n];
      const p = up ? REST[up] : [0, 0, 0];
      this.bones[i].position.set(x - (p[0] as number), y - (p[1] as number), z - (p[2] as number));
      if (up) this.bones[B[up]].add(this.bones[i]);
    });
    this.mesh = new THREE.SkinnedMesh(sculpt(kit, outfit), this.mat);
    this.mesh.add(this.bones[0]);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.group.add(this.mesh);
    this.now = Object.fromEntries(NAMES.map((n) => [n, [0, 0, 0]])) as unknown as Turns;
    const prop = (name: string) => {
      const m = new THREE.Mesh(kit.get(name), this.mat);
      m.castShadow = true;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.props = { sheet: prop('r_sheet'), chicken: prop('r_chicken'), idol: prop('idol') };
    this.props.sheet.scale.set(1.35, 1.75, 1.35);
    this.props.sheet.position.y = 0.88;
    this.props.chicken.scale.setScalar(1.25);
    this.props.idol.scale.setScalar(0.5);
  }

  dress(o: Outfit) {
    if (o.skin === this.outfit.skin && o.shirt === this.outfit.shirt && o.face === this.outfit.face && o.hat === this.outfit.hat) return;
    this.outfit = { ...o };
    this.mesh.geometry.dispose();
    this.mesh.geometry = sculpt(this.kit, o);
  }

  /** A quick squash (landing, being hit); it springs back. */
  bounce(v: number) {
    this.squashV -= v;
  }

  get idolAt() {
    return this.props.idol.getWorldPosition(new THREE.Vector3());
  }

  pose(dt: number, a: Act) {
    this.t += dt;
    const t = this.t;
    const to = Object.fromEntries(NAMES.map((n) => [n, [0, 0, 0]])) as unknown as Turns;
    let drop = 0;
    let rate = 20;
    const before = Math.floor(this.phase / Math.PI);
    this.phase += dt * (a.boost ? 30 : 3.4 + a.speed * 0.92) * (a.speed > 0.4 ? 1 : 0);
    if (!a.up && !a.sliding && a.speed > 0.4 && a.mode !== 'lost' && a.mode !== 'ghost' && Math.floor(this.phase / Math.PI) !== before) this.onStep?.(before & 1);
    const p = this.phase;
    const flail = (k: number, sp = 17) => {
      to.aL0 = [Math.sin(t * sp) * k, 0, -1.9 + Math.cos(t * sp * 0.9) * k];
      to.aR0 = [Math.cos(t * sp * 1.1) * k, 0, 1.9 + Math.sin(t * sp) * k];
      to.aL1 = [0.4 + Math.sin(t * sp * 1.3) * 0.6, 0, 0];
      to.aR1 = [0.4 + Math.cos(t * sp * 1.2) * 0.6, 0, 0];
      to.lL0 = [Math.sin(t * sp * 0.8) * k, 0, -0.25];
      to.lR0 = [-Math.sin(t * sp * 0.8) * k, 0, 0.25];
      to.lL1 = [-0.7 + Math.sin(t * sp) * 0.5, 0, 0];
      to.lR1 = [-0.7 - Math.sin(t * sp) * 0.5, 0, 0];
    };
    if (a.mode === 'lost') {
      if (a.why === 'fall' || a.why === 'edge') {
        flail(1);
        to.hips = [Math.min(2.6, a.lostT * 1.6) * -1, 0, Math.sin(t * 3) * 0.3];
      } else if (a.why === 'caught') {
        flail(0.8, 26);
        to.hips = [0.5, Math.sin(t * 9) * 0.3, 0];
      } else {
        // Flat against it, then a slow slide to the floor.
        const k = clamp((a.lostT - 0.45) * 1.4, 0, 1);
        to.hips = [k * 1.45, 0, 0];
        drop = -0.44 * k;
        to.aL0 = [0.4 * (1 - k), 0, -2.0 + k * 0.7];
        to.aR0 = [0.4 * (1 - k), 0, 2.0 - k * 0.7];
        to.lL0 = [0.1, 0, -0.5];
        to.lR0 = [0.1, 0, 0.5];
        rate = 14;
      }
    } else if (a.mode === 'ghost') {
      to.hips = [-0.25 - a.speed * 0.012, 0, a.lean * 0.3];
      to.aL0 = [1.25 + Math.sin(t * 3) * 0.15, 0, -0.25];
      to.aR0 = [1.25 + Math.sin(t * 3 + 1) * 0.15, 0, 0.25];
      to.aL2 = [-0.8, 0, 0];
      to.aR2 = [-0.8, 0, 0];
      for (const [i, L] of (['L', 'R'] as const).entries()) {
        to[`l${L}0`] = [-0.7 + Math.sin(t * 4 + i * 2) * 0.2, 0, 0];
        to[`l${L}1`] = [-0.6 + Math.sin(t * 4 + i * 2 - 1) * 0.3, 0, 0];
      }
      drop = 0.25 + Math.sin(t * 2.2) * 0.12;
    } else if (a.chicken) {
      to.aL0 = [0, 0, -2.95];
      to.aR0 = [0, 0, 2.95];
      to.hips = [-0.35 + Math.sin(t * 5) * 0.08, 0, a.lean * 0.4];
      to.lL0 = [-0.3 + Math.sin(t * 9) * 0.6, 0, 0];
      to.lR0 = [-0.3 - Math.sin(t * 9) * 0.6, 0, 0];
      to.lL1 = to.lR1 = [-0.7, 0, 0];
    } else if (a.sliding) {
      to.hips = [1.12, 0, a.lean * 0.25];
      to.head = [-0.75, 0, 0];
      to.lL0 = [0.45, 0, -0.12];
      to.lR0 = [0.1, 0, 0.2];
      to.lR1 = [-0.9, 0, 0];
      to.aL0 = [2.6 + Math.sin(t * 20) * 0.12, 0, -0.7];
      to.aR0 = [2.4 + Math.cos(t * 21) * 0.12, 0, 0.8];
      drop = -0.33;
      rate = 26;
    } else if (a.up) {
      if (a.vy > 0) {
        to.hips = [-0.22, 0, a.lean * 0.3];
        to.lL0 = [1.2, 0, -0.1];
        to.lL1 = [-1.3, 0, 0];
        to.lR0 = [-0.5, 0, 0.1];
        to.lR1 = [-0.9, 0, 0];
        to.aL0 = [2.6, 0, -0.45];
        to.aR0 = [2.2, 0, 0.45];
      } else {
        flail(0.45, 13);
        to.hips = [-0.12, 0, a.lean * 0.3];
      }
    } else if (a.mode === 'run' || a.speed > 0.4) {
      const k = clamp(a.speed / 9, 0.35, 1);
      const s = Math.sin(p);
      to.hips = [-0.17 * k - (a.boost ? 0.35 : 0), s * 0.16, a.lean * 0.42 + Math.cos(p) * 0.05];
      to.chest = [-0.06, -s * 0.3, 0];
      to.head = [0.12 * k, s * 0.12, -a.lean * 0.25];
      for (const [i, L] of (['L', 'R'] as const).entries()) {
        const q = p + i * Math.PI;
        to[`l${L}0`] = [Math.sin(q) * 1.05 * k + 0.22, 0, 0];
        to[`l${L}1`] = [-0.25 - Math.max(0, Math.cos(q)) * 1.45 * k, 0, 0];
        to[`l${L}2`] = [Math.sin(q) * 0.35, 0, 0];
        const z = i ? 1 : -1;
        if (a.scared || a.boost) {
          // The proper way to run from a giant hand: arms straight up, screaming.
          to[`a${L}0`] = [0.2 + Math.sin(t * 19 + i * 2) * 0.35, 0, z * (2.55 + Math.sin(t * 23 + i) * 0.25)];
          to[`a${L}1`] = [Math.sin(t * 21 + i) * 0.5, 0, 0];
        } else {
          to[`a${L}0`] = [-Math.sin(q) * 1.15 * k, 0, z * (0.34 + 0.1 * Math.sin(p * 2))];
          to[`a${L}1`] = [1.15 * k + Math.sin(q + 0.8) * 0.4, 0, 0];
        }
        to[`a${L}2`] = [Math.sin(q * 2 + 1) * 0.4, 0, 0];
      }
      drop = Math.abs(Math.cos(p)) * 0.085 * k - 0.03;
      rate = 30;
    } else {
      const s = Math.sin(t * 2);
      to.chest = [s * 0.03, Math.sin(t * 0.7) * 0.12, 0];
      to.head = [0, Math.sin(t * 0.45) * 0.2, s * 0.03];
      to.aL0 = [0, 0, -0.32 + s * 0.05];
      to.aR0 = [0, 0, 0.32 - s * 0.05];
      to.aL1 = to.aR1 = [0.25, 0, 0];
      rate = 10;
    }
    if (a.trip > 0 && a.mode === 'run') {
      const k = clamp(a.trip / 0.8, 0, 1);
      to.hips[0] -= 0.75 * Math.sin(k * Math.PI);
      to.aL0 = [Math.sin(t * 30) * 1.2, 0, -1.7];
      to.aR0 = [Math.cos(t * 28) * 1.2, 0, 1.7];
    }
    if (a.idol && a.mode !== 'lost' && !a.chicken) {
      to.aR0 = [0.1, 0, 2.6];
      to.aR1 = [0.15, 0, 0];
      to.aR2 = [0, 0, 0];
    }
    if (a.hit > 0) {
      const k = Math.sin(clamp(a.hit / 0.3, 0, 1) * Math.PI);
      to.aL0 = [1.55, 0, -0.1];
      to.aL1 = [0.2 * (1 - k), 0, 0];
      to.chest = [-0.15, -0.6 * k, 0];
      rate = 40;
    }
    if (a.shout > 0 && a.mode !== 'lost') {
      if (a.emote === 1) {
        to.aL0 = [0, 0, -2.6 + Math.sin(t * 14) * 0.4];
      } else if (a.emote === 2) {
        to.aL0 = [Math.sin(t * 12) * 0.5 + 1.5, 0, -0.9];
        if (!a.idol) to.aR0 = [-Math.sin(t * 12) * 0.5 + 1.5, 0, 0.9];
        to.hips[1] += Math.sin(t * 12) * 0.35;
        drop += Math.abs(Math.sin(t * 12)) * 0.1;
      } else if (a.emote === 3) to.aL0 = [1.5, 0.3, -0.2];
    }
    const K = 1 - Math.exp(-rate * dt);
    for (const n of NAMES) for (let i = 0; i < 3; i++) this.now[n][i] += (to[n][i] - this.now[n][i]) * K;
    this.drop += (drop - this.drop) * K;
    NAMES.forEach((n, i) => {
      if (i < 3 || i > 9) this.bones[i].rotation.set(this.now[n][0], this.now[n][1], this.now[n][2]);
    });
    this.bones[0].position.y = REST.hips[1] + this.drop;
    this.face(dt, a, t);

    if (this.wasUp && !a.up) this.bounce(3.2);
    this.wasUp = a.up;
    this.squashV += (1 - this.squash) * 260 * dt - this.squashV * 14 * dt;
    this.squash = clamp(this.squash + this.squashV * dt, 0.55, 1.4);
    const flat = a.mode === 'lost' && (a.why === 'wall' || a.why === 'block' || a.why === 'log') ? damp(1, 0.3, 16, Math.max(0, 0.9 - a.lostT) * 0.5) : 1;
    this.size = damp(this.size, a.shroom ? 2.15 : 1, 9, dt);
    this.scale = this.size;
    const w = 1 / Math.sqrt(this.squash);
    this.mesh.scale.set(w * this.scale, this.squash * this.scale, w * flat * this.scale);
    this.props.sheet.visible = a.sheet;
    this.props.chicken.visible = a.chicken;
    this.props.idol.visible = a.idol;
    if (a.sheet) this.props.sheet.rotation.set(Math.sin(t * 9) * 0.05 - 0.08, 0, Math.cos(t * 7) * 0.05);
    if (a.chicken) {
      this.props.chicken.position.set(0, 1.95 + Math.sin(t * 24) * 0.05, 0);
      this.props.chicken.rotation.set(Math.sin(t * 24) * 0.12, 0, Math.sin(t * 17) * 0.1);
    }
    if (a.idol) {
      this.props.idol.position.set(0.42 * this.scale, 1.42 * this.scale + this.drop, a.mode === 'run' ? -0.12 : 0);
      if (a.sliding) this.props.idol.position.set(0.3, 0.75, 0.55);
      this.props.idol.rotation.set(0, t * 1.2, Math.sin(t * 6) * 0.1);
    }
    this.mat.uniforms.uGhost.value = damp(this.mat.uniforms.uGhost.value, a.mode === 'ghost' ? 1 : 0, 6, dt);
    if (a.sheet !== !this.mesh.visible) this.mesh.visible = true;
  }

  private face(dt: number, a: Act, t: number) {
    const b = (n: BoneName) => this.bones[B[n]];
    this.blink -= dt;
    if (this.blink < -0.13) this.blink = 1.2 + Math.random() * 3.2;
    const shut = this.blink < 0 ? 0.12 : 1;
    const f = this.outfit.face % 5;
    const bad = a.mode === 'lost' || a.scared || a.trip > 0 || a.boost;
    const open = bad ? 1.2 : [1, 0.62, 1.1, 0.78, 1.15][f];
    for (const [s, L] of [[-1, 'L'], [1, 'R']] as const) {
      const wild = f === 4 && !bad ? 1 - s * 0.14 : 1;
      b(`eye${L}`).scale.set(1, clamp(open * wild * shut, 0.1, 1.25), 1);
      const pup = b(`pup${L}`);
      const [rx, ry, rz] = [REST[`pup${L}`][0], REST[`pup${L}`][1] - REST.head[1], REST[`pup${L}`][2]];
      const jx = bad ? Math.sin(t * 31 + s) * 0.006 : 0;
      const lx = clamp(a.look[0], -1, 1) + (f === 4 ? s * 0.3 : 0);
      pup.position.set(rx + lx * 0.052 + jx, ry + clamp(a.look[1], -1, 1) * 0.055 - (f === 1 && !bad ? 0.03 : 0), rz + Math.abs(lx) * 0.012);
      const ps = bad ? 0.66 : 1;
      pup.scale.set(ps, shut < 1 ? 0.05 : ps, 1);
      const br = b(`brow${L}`);
      const tilt = bad ? -0.45 : [0.05, -0.12, -0.42, s > 0 ? 0.35 : -0.15, 0.45][f];
      br.rotation.z = -tilt * s * -1;
      br.position.y = REST[`brow${L}`][1] - REST.head[1] + (bad ? 0.045 : f === 1 ? -0.035 : f === 3 && s > 0 ? 0.04 : 0);
    }
    const talk = a.shout > 0 ? 0.55 + 0.55 * Math.abs(Math.sin(t * 22) * Math.sin(t * 9 + 1)) : 0;
    const wide = bad ? 1.35 + Math.sin(t * 26) * 0.12 : talk ? 1 : [1.05, 0.5, 0.6, 0.9, 1.2][f];
    const tall = bad ? 1.45 + Math.sin(t * 19) * 0.15 : talk || [0.62, 0.28, 0.3, 0.26, 0.85][f];
    const m = b('mouth');
    m.scale.set(damp(m.scale.x, wide, 18, dt), damp(m.scale.y, tall, 22, dt), 1);
    m.rotation.z = f === 3 && !bad ? 0.22 : 0;
  }

  /** A shadow of itself (the start of a rescue, a dust-up). */
  set fade(v: number) {
    this.mat.uniforms.uFade.value = v;
  }

  dispose() {
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
    this.mat.dispose();
  }
}
