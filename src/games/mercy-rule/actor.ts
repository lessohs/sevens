// A fighter you can see: takes what the rules say they're doing and moves the body to match. Recorded clips do most of
// it; on top, feet stay planted, heads and eyes follow the other fighter, fists meet their mark, and hair swings.

import * as THREE from 'three';
import { type ClipSet, CLIP_FPS, mixPose, type Pose, readClips, samplePose } from './clips.ts';
import { loadModel, type Model } from './model.ts';
import { GRIP } from './movedata.ts';
import { POWERS } from './powers.ts';
import { file } from './retry.ts';
import { type FighterId, STATS } from './roster.ts';
import { Tails } from './tails.ts';
import { armed, B, CAGE, LANDED, moveLen, moveOf, type P, type State } from './sim.ts';

const animFiles = import.meta.glob<string>('./assets/fighters/*.anim', { query: '?url', import: 'default', eager: true });

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const v0 = new THREE.Vector3();
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), v6 = V(), q1 = Q(), q2 = Q(), q3 = Q(), q4 = Q();
const UP = new THREE.Vector3(0, 1, 0), I = Q();
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const ease = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
/** Moves `a` towards `b` at a rate that doesn't depend on the frame rate. */
export const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt);

/** How thick an arm is, sleeve and all: above the elbow, below it, and the hand. */
const ARM = [0.066, 0.052, 0.04];
const LEG = [0.1, 0.07, 0.055];
const LIMB: Record<string, [string, string, string]> = { h: ['upperarm_', 'lowerarm_', 'hand_'], f: ['thigh_', 'calf_', 'foot_'] };
/** How fast one kind of movement blends into another, in seconds. */
const FADE: Record<string, number> = { atk: 0.05, cast: 0.07, jump: 0.07, hit: 0.035, stagger: 0.04, crumple: 0.05, bstun: 0.03, parry: 0.05, blk: 0.08, air: 0.05, thrown: 0.09, thr: 0.07, ko: 0.07, down: 0.1, getup: 0.12, duck: 0.11, win: 0.35, dizzy: 0.25, intro: 0 };

export class Actor {
  readonly group = new THREE.Group();
  /** Where the eyes are, and which way the head points, in the world. */
  readonly eye = V();
  readonly headQ = Q();
  /** Where each hand and foot is, for sparks and trails. */
  readonly tip: Record<string, THREE.Vector3> = { lh: V(), rh: V(), lf: V(), rf: V() };
  readonly chest = V();
  readonly headAt = V();
  sweat = 0.3;
  private pose: Pose;
  private from: Pose;
  private tmp: Pose;
  private key = '';
  private wasKind = '';
  private fade = 0;
  private fadeT = 0;
  private clock = Math.random() * 5;
  private feet = [0, 1].map(() => ({ at: V(), from: V(), t: 1, dur: 0.2, on: false }));
  private lastStep = 0;
  private vel = V();
  private last = V();
  private lean = V();
  private grip = [1, 1];
  private curl: { bone: THREE.Bone; axis: THREE.Vector3; a: number }[][] = [[], []];
  private face: Record<string, number> = { blink: 0, pain: 0, rage: 0, open: 0, smirk: 0, glare: 0 };
  private blink = 2;
  private braid: { p: THREE.Vector3; o: THREE.Vector3; len: number }[] = [];
  private look = V();
  /** Loose cloth. */
  private readonly tails: Tails;
  private flash = 0;
  private hurt = 0;
  private stepped: (() => void) | null = null;
  /** We're looking out of this one's eyes. */
  mine = false;
  private ready = 0;
  private grasp = 0;
  private lo: number;
  readonly scale: number;

  private constructor(readonly model: Model, private set: ClipSet) {
    this.pose = new Float32Array(set.stride);
    this.from = new Float32Array(set.stride);
    this.tmp = new Float32Array(set.stride);
    this.lo = model.rest.Root.y;
    this.group.add(model.root);
    model.root.position.y = -this.lo;
    this.scale = (model.rest.head.y - this.lo) / 1.6;
    this.fingers();
    this.tails = new Tails(model);
    if (model.bones.braid_0) {
      const n = Object.keys(model.bones).filter((b) => b.startsWith('braid_')).length;
      for (let i = 0; i < n; i++) { const p = model.rest[`braid_${i}`].clone(); this.braid.push({ p, o: p.clone(), len: i ? p.distanceTo(model.rest[`braid_${i - 1}`]) : 0 }); }
      this.braid.push({ p: model.rest[`braid_${n - 1}`].clone().add(new THREE.Vector3(0, -0.06, 0)), o: V(), len: 0.06 });
    }
  }

  static async load(id: FighterId): Promise<Actor> {
    const [model, buf] = await Promise.all([loadModel(id), file(animFiles[`./assets/fighters/${id}.anim`])]);
    return new Actor(model, readClips(buf));
  }

  /** A foot came down (for the sound). */
  onStep(f: () => void) { this.stepped = f; }

  private near = 0;
  /** Whatever you wear on your own head isn't drawn, wherever your head is just now. */
  clear(cam: THREE.Camera) {
    const v = v1.copy(this.headAt).applyMatrix4(cam.matrixWorldInverse);
    this.model.state.uHead.value.set(v.x, v.y, v.z, this.near ? 0.19 : 0);
  }
  private sunk = 0;
  private shrug = new THREE.Vector2();
  private dip = 0;
  private flail = 0;
  /** Off your feet your chest swings up between your eyes and them. So your body drops down out of the picture, and your hands fly out in
   * front of you: low while you're going up, over your head as you come down. Only for your own eyes: everything that's worked out from
   * where the body is was worked out before. */
  sink(cam: THREE.Camera, p: P, dt: number) {
    const off = p.st === 'air' || p.st === 'down';
    this.sunk = damp(this.sunk, off ? 1 : 0, off ? 16 : 7, dt); this.flail = damp(this.flail, p.st === 'air' ? 1 : 0, p.st === 'air' ? 13 : 8, dt);
    if (this.sunk < 0.01) return;
    const S = this.scale, B = this.model.bones, t = this.clock;
    this.group.position.addScaledVector(v1.set(0, -1, 0).applyQuaternion(cam.quaternion), 0.32 * S * this.sunk);
    this.group.updateMatrixWorld(true);
    if (this.flail < 0.02) return;
    for (const k of 'lr') {
      const out = k === 'l' ? -1 : 1, n = k === 'l' ? 0 : 1.9, up = clamp(-0.13 - p.vy * 0.034, -0.27, 0.06);
      const to = new THREE.Vector3(out * (0.30 + 0.05 * Math.sin(t * 5.1 + n)), up + 0.05 * Math.sin(t * 6.3 + n * 2), -0.46 - 0.05 * Math.sin(t * 4.3 + n)).multiplyScalar(S).applyQuaternion(cam.quaternion).add(cam.position);
      this.bend(LIMB.h, k, v1.setFromMatrixPosition(B['hand_' + k].matrixWorld).clone().lerp(to, this.flail));
    }
    this.twists();
  }
  /** Nothing of your own arms ever comes so close to your eyes that the picture cuts through it (you'd see inside your own hand). */
  room(cam: THREE.PerspectiveCamera, dt: number) {
    const S = this.scale, B = this.model.bones, ty = Math.tan(cam.fov * Math.PI / 360), tx = ty * cam.aspect;
    // Nor do your shoulders: leaning into a blow slides your body back and down out of the picture, and your fists stay where they are.
    let down = 0, back = 0;
    for (const k of 'lr') {
      const s = v1.setFromMatrixPosition(B['upperarm_' + k].matrixWorld).applyMatrix4(cam.matrixWorldInverse), R = 0.085 * S, cy = Math.hypot(1, ty), cx = Math.hypot(1, tx);
      const under = (-s.z * ty + s.y) / cy + R, over = (-s.z * ty - s.y) / cy + R, side = (-s.z * tx - Math.abs(s.x)) / cx + R, front = -s.z + R;
      const g = clamp(Math.min(under, over, side, front) / (0.05 * S), 0, 1);
      if (g <= 0) continue;
      const a = 1 / (under * cy + 0.02) ** 2, b = 1 / (front + 0.02) ** 2;
      down = Math.max(down, g * under * cy * a / (a + b)); back = Math.max(back, g * front * b / (a + b));
    }
    // A flip or a high kick puts your hips there too: down they go, and the leg swings up from under the picture.
    const p = v1.setFromMatrixPosition(B.pelvis.matrixWorld).applyMatrix4(cam.matrixWorldInverse), R = 0.19 * S, under = -p.z * ty + p.y + R, over = -p.z * ty - p.y + R, side = -p.z * tx - Math.abs(p.x) + R;
    const g = clamp((Math.min(under, over, side) - 0.02) / (0.22 * S), 0, 1) * clamp((-p.z - 0.05) / 0.2, 0, 1), hips = under * g * g * (3 - 2 * g);
    this.dip = damp(this.dip, hips, hips > this.dip ? 45 : 11, dt); down = Math.max(down, this.dip);
    this.shrug.set(Math.max(down, damp(this.shrug.x, down, 11, dt)), Math.max(back, damp(this.shrug.y, back, 11, dt)));
    if (this.shrug.x + this.shrug.y > 0.002) {
      const hands = ['hand_l', 'hand_r'].map((n) => new THREE.Vector3().setFromMatrixPosition(B[n].matrixWorld));
      const feet = this.dip > 0.01 ? ['foot_l', 'foot_r'].map((n) => new THREE.Vector3().setFromMatrixPosition(B[n].matrixWorld)) : null;
      // Upside down, your hands swing out wide, so you see what you kicked.
      const wide = clamp(this.dip / 0.3, 0, 1);
      if (wide > 0.02) hands.forEach((h, i) => h.lerp(v1.set((i ? 0.44 : -0.44) * S, -0.2 * S, -0.5 * S).applyMatrix4(cam.matrixWorld), wide * 0.8));
      this.group.position.addScaledVector(v1.set(0, -Math.min(0.75 * S, this.shrug.x), Math.min(0.3 * S, this.shrug.y)).applyQuaternion(cam.quaternion), 1);
      this.group.updateMatrixWorld(true);
      for (const k of 'lr') this.bend(LIMB.h, k, hands[k === 'l' ? 0 : 1]), feet && this.bend(LIMB.f, k, feet[k === 'l' ? 0 : 1]);
    }
    let moved = this.shrug.x + this.shrug.y > 0.002;
    for (const k of 'lr') moved = this.part(cam, LIMB.h, 'middle_03_', k, ARM, 0.03, v0.set(k === 'l' ? -0.012 : 0.012, -0.02, -0.025)) || moved;
    if (moved) this.twists();
  }
  /** The same courtesy to someone else's eyes: a fist or a foot stops just short of them, in one piece. The picture freezes there. */
  spare(cam: THREE.PerspectiveCamera) {
    let moved = false;
    for (const k of 'lr') {
      moved = this.part(cam, LIMB.h, 'middle_03_', k, ARM, 0.075, v0.set(0, -0.02, -0.06)) || moved;
      this.part(cam, LIMB.f, 'ball_', k, LEG, 0.075, v0.set(0, -0.02, -0.06));
    }
    if (moved) this.twists();
  }
  /** Moves the end of a limb until none of it is within `room` of where the picture starts. `lean` is which way to go, all else being equal. */
  private part(cam: THREE.PerspectiveCamera, limb: [string, string, string], tip: string, k: string, thick: number[], room: number, lean: THREE.Vector3): boolean {
    const S = this.scale, B = this.model.bones, z = cam.near, h = z * Math.tan(cam.fov * Math.PI / 360), w = h * cam.aspect;
    for (let pass = 0; pass < 3; pass++) {
      const at = [...limb, tip].map((b) => new THREE.Vector3().setFromMatrixPosition(B[b + k].matrixWorld).applyMatrix4(cam.matrixWorldInverse));
      let gap = 1, lever = 1;
      for (let i = 0; i < 3; i++) {
        const a = at[i], d = v2.copy(at[i + 1]).sub(a), l = d.lengthSq();
        for (let x = -2; x <= 2; x++) for (let y = -1; y <= 1; y++) {
          const p = v3.set(x * w / 2, y * h, -z), t = clamp(v4.copy(p).sub(a).dot(d) / l, 0, 1), c = v4.copy(a).addScaledVector(d, t).sub(p), g = c.length() - thick[i] * S;
          if (g < gap) { gap = g; lever = i > 1 ? 1 : i ? 0.45 + t * 0.55 : 0.4; v5.copy(c); }
        }
      }
      if (gap > room) return pass > 0;
      v5.add(lean).normalize().multiplyScalar((room + 0.002 - gap) / lever);
      this.bend(limb, k, at[2].add(v5).applyMatrix4(cam.matrixWorld));
    }
    return true;
  }
  /** First person: the head moves to its own layer, which your own eyes don't draw (its shadow and reflection stay). */
  headless(on: boolean) {
    for (const [n, m] of Object.entries(this.model.meshes)) if (HEAD.test(n)) m.layers.set(on ? 1 : 0);
    this.near = this.model.state.uNear.value = on ? { blackout: 0.3, cormac: 0.19, nightjar: 0.13, anvil: 0.01 }[this.model.id] : 0;
    if (!on) this.model.state.uHead.value.w = 0;
  }

  private fingers() {
    const { rest: R, bones } = this.model;
    'lr'.split('').forEach((k, side) => {
      const s = k === 'l' ? -1 : 1, al = R['middle_01_' + k].clone().sub(R['hand_' + k]).normalize(), ac = R['index_01_' + k].clone().sub(R['pinky_01_' + k]);
      ac.addScaledVector(al, -ac.dot(al)).normalize();
      const up = V().crossVectors(al, ac).multiplyScalar(s), add = (b: string, axis: THREE.Vector3, a: number) => this.curl[side].push({ bone: bones[b], axis, a });
      for (const f of ['index', 'middle', 'ring', 'pinky']) [1.42, 1.78, 1.05].forEach((a, i) => add(`${f}_0${i + 1}_${k}`, ac, a * s));
      add('thumb_01_' + k, al, -0.75 * s); add('thumb_01_' + k, up, -0.75 * s); add('thumb_02_' + k, up, -0.85 * s); add('thumb_03_' + k, up, -1.0 * s);
    });
  }

  /** Looking away from the opponent (only ever you, in first person): the body stays turned the way you're looking. */
  astray = false;

  /** Which clip, how far in (seconds), and whether it loops. */
  private clip(p: P, o: P, t: number): [string, number, boolean] {
    const s = t / 60, len = (c: string) => (this.set.clips[c].n - 1) / CLIP_FPS;
    switch (p.st) {
      case 'atk': return [p.mv || 'idle', s, false];
      case 'cast': { const w = POWERS[p.id][p.pw - 1], [c, a, b] = w.clip; return [c, a + (b - a) * clamp(t / (w.kind === 'drain' ? w.s + 10 : w.len), 0, 1), false]; }
      case 'thr': return ['thr', s, false];
      case 'thrown': return ['v_' + o.id, s, false];
      case 'blk': return p.gd & B.B || p.prev & B.duck ? ['duck', this.clock, true] : ['blk', 0, false];
      case 'bstun': return ['bh', Math.min(s, 0.33), false];
      case 'parry': return ['par', s, false];
      case 'tech': return ['bh', s, false];
      case 'hit': return [p.re && this.set.clips[p.re] ? p.re : 'hf', s * clamp(34 / Math.max(p.stun, 1), 0.7, 1.5), false];
      case 'stagger': return p.stun > 44 && t > 20 ? ['st', s, true] : [this.set.clips[p.re] ? p.re : 'hf', Math.min(s, 0.3), false];
      case 'crumple': return ['cr', s * (1.55 / 1.32), false];
      case 'dizzy': return ['st', this.clock, true];
      case 'air': {
        const g = 9.2 + p.jug * 1.1, left = ((p.vy + Math.sqrt(Math.max(0, p.vy * p.vy + 2 * g * Math.max(0, p.y)))) / g) * 60, c = p.re === 'kd' ? 'kd' : 'la';
        return [c, (t / Math.max(t + left, 1)) * (c === 'kd' ? 0.7 : 0.62), false];
      }
      case 'down': return ['kd', len('kd'), false];
      case 'getup': return ['gu', s * (1.05 / 0.95), false];
      case 'ko': return t >= 200 ? ['kd', len('kd'), false] : ['ko', s, false];
      case 'win': return ['win', s, false];
      case 'intro': return ['intro', s, false];
      case 'jump': return [t < 5 || t >= LANDED ? 'duck' : 'idle', this.clock, true];
      case 'duck': return ['duck', this.clock, true];
      default: return ['idle', this.clock, true];
    }
  }

  /**
   * Moves the body. `at` and `face` are where the rules have them (already smoothed between steps), `t` how many frames
   * into what they're doing, `aim` what to look at, `mark` what a landing strike should touch.
   */
  update(s: State, i: number, at: { x: number; y: number; z: number; fx: number; fz: number; t: number }, aim: THREE.Vector3, mark: ((level: string) => THREE.Vector3) | null, dt: number) {
    const p = s.p[i], o = s.p[1 - i], { bones, state } = this.model, frozen = s.stop > 0;
    if (!frozen) this.clock += dt * (p.st === 'free' && p.hp < STATS[p.id].hp * 0.3 ? 0.8 : 1);
    const [name, time, loop] = this.clip(p, o, at.t), key = p.st + (p.st === 'free' || p.st === 'dash' ? '' : name + (p.st === 'atk' || p.st === 'hit' || p.st === 'bstun' || p.st === 'air' ? at.t < 2 ? 'n' : '' : ''));
    const kind = p.st === 'dash' ? 'free' : p.st;
    if (key.replace(/n$/, '') !== this.key || (key.endsWith('n') && this.fadeT > 0.09 && at.t < 1)) {
      this.key = key.replace(/n$/, '');
      this.from.set(this.pose);
      // One blow flowing into the next, rather than snapping to it.
      this.fade = kind === 'atk' && this.wasKind === 'atk' ? 0.095 : FADE[kind] ?? 0.14;
      this.wasKind = kind;
      this.fadeT = 0;
    }
    this.fadeT += dt;
    samplePose(this.set, name, time, this.tmp, loop);
    const w = this.fade ? ease(this.fadeT / this.fade) : 1;
    this.pose.set(this.from);
    mixPose(this.pose, this.tmp, w);

    // ---- where the body is
    let want = Math.atan2(at.fx, at.fz);
    // Someone suddenly behind you: the body is seen to come round quicker than the rules turn it, so a parry is never made facing away.
    const foe = s.p[1 - i];
    if (foe && !this.astray && ROUND.has(p.st)) { const off = wrap(Math.atan2(foe.x - at.x, foe.z - at.z) - want); if (Math.abs(off) > 0.6) want += off - Math.sign(off) * 0.6; }
    // Knocked round from behind: the body whips round quickly instead of being suddenly back to front.
    const turned = wrap(want - this.yaw);
    if (Math.hypot(at.x - this.last.x, at.z - this.last.z) > 0.7) this.twist = 0; else if (Math.abs(turned) > 0.5) this.twist = wrap(this.twist - turned);
    this.yaw = want;
    if (!frozen || p.st === 'parry') this.twist *= Math.exp(-15 * dt);
    const g = this.group, yaw = want + this.twist, shake = frozen && (p.st === 'hit' || p.st === 'stagger' || p.st === 'air' || p.st === 'crumple' || p.st === 'bstun') ? Math.sin(s.stop * 2.6) * 0.012 : 0;
    g.position.set(at.x + shake, at.y * 0.8, at.z - shake);
    g.quaternion.setFromAxisAngle(UP, yaw);
    this.vel.set((at.x - this.last.x) / Math.max(dt, 1e-3), 0, (at.z - this.last.z) / Math.max(dt, 1e-3));
    if (this.vel.lengthSq() > 200) this.vel.set(0, 0, 0);
    this.last.set(at.x, 0, at.z);
    const P0 = this.pose, rest = this.model.rest;
    bones.pelvis.position.set(P0[0] - rest.Root.x, P0[1], P0[2] - rest.Root.z);
    this.set.bones.forEach((b, k) => { const e = 3 + k * 4; bones[b].quaternion.set(P0[e], P0[e + 1], P0[e + 2], P0[e + 3]); });

    // ---- leaning into a walk, and breathing
    const walking = p.st === 'free' || p.st === 'cast' || p.st === 'dash' || p.st === 'blk' || p.st === 'bstun' || p.st === 'tech' || p.st === 'parry';
    q1.copy(g.quaternion).invert();
    v1.copy(this.vel).applyQuaternion(q1).multiplyScalar(walking ? 0.035 : 0);
    this.lean.x = damp(this.lean.x, clamp(v1.x, -0.16, 0.16), 9, dt); this.lean.z = damp(this.lean.z, clamp(v1.z, -0.12, 0.2), 9, dt);
    q2.setFromAxisAngle(v2.set(1, 0, 0), this.lean.z).multiply(q3.setFromAxisAngle(v3.set(0, 0, 1), -this.lean.x));
    bones.pelvis.quaternion.premultiply(q2);
    const tired = 1 - p.hp / STATS[p.id].hp, br = Math.sin(this.clock * (2.1 + tired * 2.4)) * (0.012 + tired * 0.022);
    bones.spine_03.quaternion.multiply(q2.setFromAxisAngle(v2.set(1, 0, 0), -br));
    g.updateMatrixWorld(true);

    this.contain(!walking);
    this.walk(walking && at.y < 0.02, dt);
    this.tuck = damp(this.tuck, p.st === 'jump' && at.y > 0.1 ? Math.min(1, at.y * 1.6) : 0, 14, dt);
    // The guard: forearms up either side of the face with a gap to see through, or raised, or swung across to one side.
    const held = p.st === 'blk' || p.st === 'bstun', aim2 = held ? p.gd : 0;
    this.shield.x = damp(this.shield.x, aim2 & B.L ? 1 : aim2 & B.R ? -1 : 0, 22, dt); this.shield.y = damp(this.shield.y, aim2 & B.F ? 1 : 0, 22, dt);
    this.shield.z = damp(this.shield.z, held && name === 'blk' ? (p.st === 'bstun' ? 0.7 : 0.9) : 0, 22, dt);
    if (this.shield.z > 0.02) for (const k of 'lr') {
      const { x: X, y: Y, z: W } = this.shield, S = this.scale, out = k === 'l' ? 1 : -1, lead = Math.max(0, X * out), trail = Math.max(0, -X * out);
      const hand = v1.setFromMatrixPosition(bones['hand_' + k].matrixWorld), eye = v2.setFromMatrixPosition(bones.head.matrixWorld);
      // Metres from the eyes: forward, to this hand's own side, and up.
      const f = (0.36 - 0.03 * Y - 0.04 * lead) * S, a = out * (0.15 + 0.02 * Y + 0.09 * lead - 0.2 * trail) * S, u = (-0.08 + 0.19 * Y + 0.09 * lead - 0.01 * trail) * S;
      this.bend(LIMB.h, k, hand.lerp(v3.set(eye.x + at.fx * f + at.fz * a, eye.y + u, eye.z + at.fz * f - at.fx * a), W).clone());
    }
    // Through your own eyes the fists, and what's in them, are carried up where you can see them, whatever this fighter's stance does.
    this.ready = damp(this.ready, this.mine && CARRIED.has(p.st) ? 1 : 0, p.st === 'atk' ? 24 : 11, dt);
    this.grasp = damp(this.grasp, p.arm > 0 ? 1 : 0, 9, dt);
    if (this.ready > 0.02) for (const k of 'lr') {
      const S = this.scale, out = k === 'l' ? 1 : -1, hand = v1.setFromMatrixPosition(bones['hand_' + k].matrixWorld).clone(), eye = v2.setFromMatrixPosition(bones.head.matrixWorld).clone(), sway = Math.sin(this.clock * 2.3 + (k === 'l' ? 0 : 1.1)) * 0.006;
      const spot = (c?: number[]) => (c ? new THREE.Vector3(eye.x + (at.fx * c[0] + at.fz * out * c[1]) * S, eye.y + (c[2] + sway) * S, eye.z + (at.fz * c[0] - at.fx * out * c[1]) * S) : hand.clone());
      const to = spot(BARE[p.id][k as 'l' | 'r']).lerp(spot(CARRY[p.id][k as 'l' | 'r']), this.grasp);
      if (to.distanceToSquared(hand) > 1e-8) this.bend(LIMB.h, k, hand.lerp(to, this.ready));
    }
    // Reaching out for them: a drain, a mark, a finger on the switch.
    const w0 = p.st === 'cast' ? POWERS[p.id][p.pw - 1] : null, out = w0 && (w0.kind === 'drain' ? at.t > w0.s - 9 && at.t < w0.s + w0.n : (w0.kind === 'mark' || w0.kind === 'dark') && at.t > 4 && at.t < w0.s + 9);
    this.point = damp(this.point, out ? 1 : 0, out ? 15 : 11, dt);
    if (this.point > 0.02) {
      const from = new THREE.Vector3().setFromMatrixPosition(bones.upperarm_r.matrixWorld), hand = new THREE.Vector3().setFromMatrixPosition(bones.hand_r.matrixWorld), to = new THREE.Vector3().copy(aim).sub(from).setY((aim.y - from.y) * 0.5).normalize().multiplyScalar(0.5 * this.scale).add(from);
      this.bend(LIMB.h, 'r', hand.lerp(to, this.point));
    }
    if (this.tuck > 0.02) for (const k of [0, 1]) {
      // Knees up in the air, one higher than the other.
      const foot = v1.setFromMatrixPosition(bones[k ? 'foot_r' : 'foot_l'].matrixWorld);
      this.bend(LIMB.f, k ? 'r' : 'l', new THREE.Vector3(foot.x - at.fx * 0.08 * this.tuck, foot.y + (k ? 0.2 : 0.32) * this.tuck, foot.z - at.fz * 0.08 * this.tuck));
    }
    // An open hand held out in front mustn't fill the picture of whoever's looking: hands that aren't hitting keep their distance from those eyes.
    const blow = p.st === 'atk' && p.mv ? moveOf(p.id, p.mv) : null, calm = p.st !== 'thr' && p.st !== 'thrown' && p.st !== 'parry' && p.st !== 'cast';
    for (const [n, k] of (['l', 'r'] as const).entries()) {
      const free = this.shy && calm && !(blow && (blow.hits || (blow.limb[0] === k && !/[fk]$/.test(blow.limb))));
      this.off[n] = damp(this.off[n], free ? 1 : 0, free ? 9 : 20, dt);
      if (!this.shy || this.off[n] < 0.02) continue;
      const hand = v1.setFromMatrixPosition(bones['hand_' + k].matrixWorld).clone(), way = v2.setFromMatrixPosition(bones['middle_01_' + k].matrixWorld).sub(this.shy).clone(), d = Math.max(0.05, way.length()), body = v3.setFromMatrixPosition(bones.spine_03.matrixWorld).distanceTo(this.shy);
      const far = Math.max(d, Math.min((d ** 5 + 0.72 ** 5) ** 0.2, body - 0.2));
      if (far - d > 0.004) this.bend(LIMB.h, k, hand.addScaledVector(way, ((far - d) / d) * this.off[n]));
    }
    if (mark && p.st === 'atk' && p.mv) this.reach(p, at.t, mark);
    this.gaze(p, aim, dt);
    this.hands(name, p.arm > 0, dt);
    if (this.ready * this.grasp > 0.02) this.carry(at, this.ready * this.grasp);
    this.twists();
    if (this.braid.length) this.swing(frozen ? 0 : dt);
    this.tails.update(frozen ? dt * 0.06 : dt);

    // ---- skin and face
    const low = 1 - p.hp / STATS[p.id].hp;
    this.hurt = damp(this.hurt, Math.pow(low, 0.8), 6, dt);
    state.uHurt.value = this.hurt;
    state.uSweat.value = Math.min(1, this.sweat + (s.round - 1) * 0.12 + low * 0.3);
    state.uTime.value += dt;
    this.flash = damp(this.flash, 0, 14, dt);
    state.uFlash.value = this.flash;
    state.uPower.value = damp(state.uPower.value, p.mv === 'sup' && p.st === 'atk' ? 1 : p.st === 'cast' ? 0.8 : p.arm || p.fast ? 0.45 : p.meter >= 100 ? 0.22 : 0, 8, dt);
    state.uGlow.value = damp(state.uGlow.value, p.id !== 'blackout' ? 0 : 0.2 + (p.meter / 100) * 0.7 + (p.fast ? 1.4 : 0) + (p.arm ? 0.6 : 0) + (p.st === 'cast' ? 1.6 : 0) + (p.st === 'atk' && p.mv && moveOf(p.id, p.mv).zap ? 2.4 : 0) + (p.st === 'thr' ? 2 : 0), 10, dt);
    this.mood(p, name, dt);

    // ---- landmarks
    bones.head.getWorldQuaternion(this.headQ);
    this.headAt.setFromMatrixPosition(bones.head.matrixWorld);
    v1.copy(rest.eye_l ?? rest.head).add(rest.eye_r ?? rest.head).multiplyScalar(0.5).sub(rest.head).applyQuaternion(this.headQ);
    this.eye.copy(this.headAt).add(v1);
    this.chest.setFromMatrixPosition(bones.spine_03.matrixWorld);
    this.tip.lh.setFromMatrixPosition(bones.middle_01_l.matrixWorld); this.tip.rh.setFromMatrixPosition(bones.middle_01_r.matrixWorld);
    this.tip.lf.setFromMatrixPosition(bones.ball_l.matrixWorld); this.tip.rf.setFromMatrixPosition(bones.ball_r.matrixWorld);
  }

  /** A body lying against the fence stays inside it, and nobody sinks into the floor. The rules only know where the hips are. */
  private contain(on: boolean) {
    const B = this.model.bones, g = this.group;
    let x = 0, z = 0, up = 0;
    if (on) {
      for (const [n, r, low] of EDGE) {
        v1.setFromMatrixPosition(B[n].matrixWorld);
        up = Math.max(up, low - v1.y);
        for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a), d = (v1.x + x) * c + (v1.z + z) * s - (CAGE - r); if (d > 0) { x -= c * d; z -= s * d; } }
      }
    }
    if (!x && !z && !up) return;
    g.position.x += x; g.position.z += z; g.position.y += up;
    g.updateMatrixWorld(true);
  }

  /** Where a blow aimed high, middle or low should land on this body, coming from `from`. */
  mark(level: string, from: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    if (level === 'L') out.setFromMatrixPosition(this.model.bones.calf_l.matrixWorld).y -= 0.06;
    else if (level === 'M') out.setFromMatrixPosition(this.model.bones.spine_02.matrixWorld);
    else out.copy(this.eye).y -= 0.05;
    const d = v6.copy(from).sub(out).setY(0).normalize();
    return out.addScaledVector(d, level === 'L' ? 0.05 : level === 'M' ? 0.13 : 0.04);
  }

  private yaw = 0;
  private tuck = 0;
  private point = 0;
  private shield = new THREE.Vector3();
  private off = [0, 0];
  /** The eyes looking at this body from close up, if any. */
  shy: THREE.Vector3 | null = null;
  private twist = 0;
  /** Which way the body is turned right now. */
  get facing() { return this.yaw + this.twist; }
  hitFlash(k = 1) { this.flash = k; }

  /** Turns a bone in the world by q, keeping its children attached. */
  private spin(b: THREE.Bone, q: THREE.Quaternion) {
    b.parent!.getWorldQuaternion(q2);
    b.getWorldQuaternion(q3).premultiply(q);
    b.quaternion.copy(q2.invert().multiply(q3));
    b.updateMatrixWorld(true);
  }

  /** Bends a limb so its end sits at `to`, keeping the way it was bending. */
  private bend(chain: [string, string, string], k: string, to: THREE.Vector3) {
    const B = this.model.bones, a = B[chain[0] + k], b = B[chain[1] + k], c = B[chain[2] + k];
    const A = v1.setFromMatrixPosition(a.matrixWorld), M = v2.setFromMatrixPosition(b.matrixWorld), C = v3.setFromMatrixPosition(c.matrixWorld), end = c.getWorldQuaternion(new THREE.Quaternion());
    const l1 = A.distanceTo(M), l2 = M.distanceTo(C), d = v4.copy(to).sub(A), L = clamp(d.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.999);
    d.normalize();
    const mid = v5.copy(A).add(C).multiplyScalar(0.5), pole = v6.copy(M).sub(mid);
    pole.addScaledVector(d, -pole.dot(d));
    if (pole.lengthSq() < 1e-6) pole.set(d.z, 0.3, -d.x);
    pole.normalize();
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const nm = new THREE.Vector3().copy(A).addScaledVector(d, x).addScaledVector(pole, h), ne = new THREE.Vector3().copy(A).addScaledVector(d, L);
    this.spin(a, new THREE.Quaternion().setFromUnitVectors(M.sub(A).normalize(), nm.clone().sub(A).normalize()));
    const M2 = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld), C2 = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
    this.spin(b, new THREE.Quaternion().setFromUnitVectors(C2.sub(M2).normalize(), ne.sub(M2).normalize()));
    // The hand or foot keeps the angle it had.
    b.getWorldQuaternion(q2);
    c.quaternion.copy(q2.invert().multiply(end));
    c.updateMatrixWorld(true);
  }

  /** Feet stay where they were put down until the body has moved on, then take a step. */
  private walk(on: boolean, dt: number) {
    const B = this.model.bones;
    this.lastStep += dt;
    const sp = this.vel.length(), limit = 0.085 + Math.min(sp, 3) * 0.045;
    this.feet.forEach((f, k) => {
      const foot = B[k ? 'foot_r' : 'foot_l'], home = new THREE.Vector3().setFromMatrixPosition(foot.matrixWorld);
      if (!on) { f.on = false; return; }
      if (!f.on) { f.on = true; f.at.copy(home); f.t = 1; }
      const other = this.feet[1 - k];
      f.dur = clamp(0.24 - sp * 0.03, 0.11, 0.24);
      const lead = v4.copy(this.vel).multiplyScalar(f.dur * 0.95);
      if (f.t >= 1) {
        const off = Math.hypot(home.x - f.at.x, home.z - f.at.z), oo = Math.hypot(other.at.x - new THREE.Vector3().setFromMatrixPosition(B[k ? 'foot_l' : 'foot_r'].matrixWorld).x, 0);
        if ((off > limit && other.t >= 0.75 && (off >= oo * 0.8 || other.t < 1)) || off > 0.42) { f.from.copy(f.at); f.t = 0; }
      }
      let lift = 0;
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / f.dur);
        const e = ease(f.t), tx = home.x + lead.x * (1 - 0.4 * e), tz = home.z + lead.z * (1 - 0.4 * e);
        f.at.x = f.from.x + (tx - f.from.x) * e; f.at.z = f.from.z + (tz - f.from.z) * e;
        lift = Math.sin(f.t * Math.PI) * (0.035 + Math.min(sp, 4) * 0.016);
        if (f.t >= 1 && this.lastStep > 0.12) { this.lastStep = 0; this.stepped?.(); }
      }
      for (let j = 0; j < 8; j++) { const a = (j * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a), d = f.at.x * c + f.at.z * s - (CAGE - 0.1); if (d > 0) { f.at.x -= c * d; f.at.z -= s * d; } }
      const to = new THREE.Vector3(f.at.x, home.y + lift, f.at.z);
      if (to.distanceToSquared(home) > 1e-6) this.bend(LIMB.f, k ? 'r' : 'l', to);
    });
  }

  /** Steers a landing punch or kick onto what it's hitting. */
  private reach(p: P, t: number, mark: (level: string) => THREE.Vector3) {
    const m = moveOf(p.id, p.mv), limb = m.limb;
    // (With something in the fist it's the end of that which should land, not the knuckles.)
    if (!/^[lr][hf]$/.test(limb) || m.rch > 3 || armed(p, m)) return;
    const hits = m.hits ?? [m.s];
    let w = 0, side = limb[0], n = 0;
    hits.forEach((h, k) => { const q = ease((t - h + 5) / 5) * (1 - ease((t - h - m.a - 1) / 6)); if (q > w) { w = q; n = k; } });
    if (w < 0.02) return;
    if (m.hits) { const L = this.tip.lh.distanceToSquared(mark(m.v)), R = this.tip.rh.distanceToSquared(mark(m.v)); side = L < R ? 'l' : 'r'; if (limb[1] === 'f' && n < hits.length - 1) return; }
    const chain = LIMB[limb[1]], end = v1.setFromMatrixPosition(this.model.bones[chain[2] + side].matrixWorld), tipv = v2.setFromMatrixPosition(this.model.bones[(limb[1] === 'h' ? 'middle_01_' : 'ball_') + side].matrixWorld).sub(end);
    const to = new THREE.Vector3().copy(mark(m.v)).sub(tipv), d = v3.copy(to).sub(end), l = d.length();
    // Only a nudge: the blow should look thrown, not pulled.
    const k = w * clamp(1 - (l - 0.45) / 0.5, 0, 1);
    if (k > 0) this.bend(chain, side, new THREE.Vector3().copy(end).addScaledVector(d, k * Math.min(1, 0.42 / Math.max(l, 1e-3))));
  }

  private gaze(p: P, aim: THREE.Vector3, dt: number) {
    const B = this.model.bones, loose = p.st === 'ko' || p.st === 'down' || p.st === 'thrown' || p.st === 'air' || p.st === 'dizzy' || p.st === 'intro' || p.st === 'win' || p.st === 'getup';
    const want = loose ? 0 : p.st === 'hit' || p.st === 'stagger' || p.st === 'crumple' ? 0.15 : p.st === 'atk' ? 0.45 : 0.85;
    this.look.x = damp(this.look.x, want, 10, dt);
    const head = B.head;
    head.getWorldQuaternion(q1);
    const at = v1.setFromMatrixPosition(head.matrixWorld), fwd = v2.set(0, 0, 1).applyQuaternion(q1), to = v3.copy(aim).sub(at).setY(aim.y - at.y - 0.06).normalize();
    const ang = Math.acos(clamp(fwd.dot(to), -1, 1));
    if (this.look.x > 0.01 && ang > 1e-3 && ang < 2.4) this.spin(head, new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(fwd, to), this.look.x * Math.min(1, 0.95 / ang)));
    for (const e of ['eye_l', 'eye_r']) {
      const b = B[e];
      if (!b) continue;
      b.quaternion.identity();
      b.updateMatrixWorld(true);
      if (p.st === 'ko') { b.quaternion.setFromAxisAngle(v1.set(1, 0, 0), -0.35); continue; }
      b.getWorldQuaternion(q1);
      v1.setFromMatrixPosition(b.matrixWorld); v2.set(0, 0, 1).applyQuaternion(q1); v3.copy(aim).sub(v1).normalize();
      const a = Math.acos(clamp(v2.dot(v3), -1, 1));
      if (a > 1e-3 && a < 1.6) this.spin(b, new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(v2, v3), Math.min(1, 0.42 / a)));
    }
  }

  private hands(name: string, full: boolean, dt: number) {
    const G = GRIP[this.model.id], g = name.startsWith('v_') || name === 'ko' || name === 'kd' || name === 'la' || name === 'gu' || name === 'st' ? [0.35, 0.35] : (G[name] ?? G['*']);
    const { bones: B, rest: R } = this.model;
    for (const s of [0, 1]) {
      // A closed fist sits in line with the forearm; only an open hand flops.
      const k = s ? 'r' : 'l', h = B['hand_' + k];
      v1.copy(R['hand_' + k]).sub(R['lowerarm_' + k]).normalize();
      twistOf(h.quaternion, v1, q1);
      h.quaternion.slerp(q1, 0.8 + 0.12 * clamp((this.grip[s] - 0.4) / 0.4, 0, 1));
      this.grip[s] = damp(this.grip[s], full && (s || this.model.id !== 'anvil') ? 1 : s && this.point > 0.3 ? 0.12 : g[s], 14, dt);
      const w = this.grip[s];
      const done = new Set<THREE.Bone>();
      for (const c of this.curl[s]) { q1.setFromAxisAngle(c.axis, c.a * (0.14 + 0.86 * w)); if (done.has(c.bone)) c.bone.quaternion.multiply(q1); else c.bone.quaternion.copy(q1); done.add(c.bone); }
    }
  }

  /** Turns the fists so what's in them points up and forward: along the forearm first, then a little at the wrist. */
  private carry(at: { fx: number; fz: number }, much: number) {
    const { bones: B, rest: R } = this.model;
    for (const k of 'lr') {
      const c = CARRY[this.model.id][k as 'l' | 'r'];
      if (!c) continue;
      const h = B['hand_' + k], out = k === 'l' ? 1 : -1, al = v1.copy(R['middle_01_' + k]).sub(R['hand_' + k]).normalize(), up = v2.copy(R['index_01_' + k]).sub(R['pinky_01_' + k]);
      up.addScaledVector(al, -up.dot(al)).normalize();
      h.getWorldQuaternion(q1); al.applyQuaternion(q1); up.applyQuaternion(q1);
      const want = v3.set(at.fx * c[3] + at.fz * out * c[4], c[5], at.fz * c[3] - at.fx * out * c[4]).normalize(), flat = v4.copy(want).addScaledVector(al, -want.dot(al)).normalize();
      const t = Math.atan2(v5.crossVectors(up, flat).dot(al), up.dot(flat));
      q2.setFromAxisAngle(al, t * much); up.applyQuaternion(q2);
      q3.setFromUnitVectors(up, want); q4.identity().slerp(q3, Math.min(1, 0.75 / Math.max(1e-3, up.angleTo(want))) * much);
      this.spin(h, q4.multiply(q2).clone());
    }
  }

  /** Wrists and shoulders turn along their length instead of pinching at the joint. */
  private twists() {
    const B = this.model.bones, R = this.model.rest;
    for (const k of 'lr') {
      const lt = B['lowerarm_twist_' + k], ut = B['upperarm_twist_' + k];
      if (lt) { v1.copy(R['hand_' + k]).sub(R['lowerarm_' + k]).normalize(); twistOf(B['hand_' + k].quaternion, v1, q1); lt.quaternion.copy(I).slerp(q1, 0.75); }
      if (ut) { v1.copy(R['lowerarm_' + k]).sub(R['upperarm_' + k]).normalize(); twistOf(B['upperarm_' + k].quaternion, v1, q1); ut.quaternion.copy(I).slerp(q1.invert(), 0.7); }
    }
  }

  private mood(p: P, name: string, dt: number) {
    const f = { blink: 0, pain: 0, rage: 0, open: 0, smirk: 0, glare: 0 };
    const low = p.hp / STATS[p.id].hp < 0.35;
    if (p.st === 'hit' || p.st === 'stagger' || p.st === 'crumple' || p.st === 'thrown') f.pain = 1;
    else if (p.st === 'air') { f.pain = 0.6; f.open = 0.6; } else if (p.st === 'atk' || p.st === 'thr') f.rage = p.t < moveLen(moveOf(p.id, p.mv || 'l1')) * 0.7 ? (moveOf(p.id, p.mv || 'l1').d > 60 ? 1 : 0.65) : 0.3;
    else if (p.st === 'cast') f.rage = 0.8;
    else if (p.st === 'bstun') f.pain = 0.6;
    else if (p.st === 'ko') { f.open = 0.5; f.blink = 0.8; } else if (p.st === 'dizzy') { f.open = 0.45; f.blink = 0.45; f.pain = 0.2; } else if (p.st === 'down') f.pain = 0.8;
    else if (p.st === 'win') f.smirk = 0.8;
    else if (name === 'intro') { f.glare = 0.8; f.smirk = p.id === 'blackout' ? 0.6 : 0.2; }
    else { f.glare = low ? 0.7 : 1; f.open = low ? 0.3 + 0.2 * Math.sin(this.clock * 5) : 0; }
    this.blink -= dt;
    if (this.blink < 0) this.blink = 1.2 + Math.random() * 3.6;
    if (this.blink < 0.13) f.blink = 1;
    for (const [k, v] of Object.entries(f)) { this.face[k] = damp(this.face[k], v, k === 'blink' ? 45 : v > this.face[k] ? 22 : 8, dt); this.model.face(k, this.face[k]); }
  }

  /** The braid: a chain of weights that falls, swings, and doesn't go through her back. */
  private swing(dt: number) {
    const B = this.model.bones, ch = this.braid, root = ch[0], n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n;
    root.p.setFromMatrixPosition(B.braid_0.matrixWorld);
    if (root.p.distanceToSquared(root.o) > 0.05) for (const c of ch) { c.p.copy(root.p).y -= 0.05 * ch.indexOf(c); c.o.copy(c.p); }
    root.o.copy(root.p);
    const neck = v5.setFromMatrixPosition(B.neck_01.matrixWorld), back = v6.setFromMatrixPosition(B.spine_02.matrixWorld);
    for (let it = 0; it < n; it++) {
      for (let i = 1; i < ch.length; i++) { const c = ch[i]; v1.copy(c.p).sub(c.o).multiplyScalar(0.965).clampLength(0, 3.2 * h); c.o.copy(c.p); c.p.add(v1); c.p.y -= 9.8 * h * h; }
      for (let k = 0; k < 3; k++) for (let i = 1; i < ch.length; i++) {
        const a = ch[i - 1], c = ch[i];
        v1.copy(c.p).sub(a.p);
        const l = v1.length() || 1e-4, e = (l - c.len) / l;
        if (i === 1) c.p.addScaledVector(v1, -e); else { a.p.addScaledVector(v1, e * 0.4); c.p.addScaledVector(v1, -e * 0.6); }
        // Keep off the neck and back.
        const t = clamp(v2.copy(c.p).sub(neck).dot(v3.copy(back).sub(neck)) / Math.max(v3.lengthSq(), 1e-4), 0, 1);
        v2.copy(neck).addScaledVector(v3, t); v4.copy(c.p).sub(v2);
        const r = 0.075 + t * 0.055, q = v4.length();
        if (q < r && q > 1e-4) c.p.addScaledVector(v4, r / q - 1);
      }
    }
    for (let i = 0; i < ch.length - 1; i++) {
      const b = B[`braid_${i}`];
      b.quaternion.identity();
      b.updateMatrixWorld(true);
      b.getWorldQuaternion(q1);
      const rest = i < ch.length - 2 ? v1.copy(this.model.rest[`braid_${i + 1}`]).sub(this.model.rest[`braid_${i}`]) : v1.set(0, -1, 0);
      this.spin(b, new THREE.Quaternion().setFromUnitVectors(rest.applyQuaternion(q1).normalize(), v2.copy(ch[i + 1].p).sub(ch[i].p).normalize()));
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.model.dispose();
  }
}

/** Joints to keep inside the cage and above the floor: how thick the body is there, and how low they may go. */
const EDGE: [string, number, number][] = [['head', 0.14, 0.08], ['pelvis', 0.12, 0.08], ['hand_l', 0.04, 0.02], ['hand_r', 0.04, 0.02], ['lowerarm_l', 0.05, 0.03], ['lowerarm_r', 0.05, 0.03], ['foot_l', 0.08, 0.04], ['foot_r', 0.08, 0.04], ['calf_l', 0.06, 0.04], ['calf_r', 0.06, 0.04]];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const HEAD = /^(head(_\d+)?$|eye_|teeth|tongue|lashes|hair|braid_|beard|moustache|tie_|studs)/;

const ROUND = new Set(['free', 'blk', 'duck', 'parry']);
const CARRIED = new Set(['free', 'duck', 'dash', 'jump', 'tech']);
/** How a weapon's carried, as its owner sees it. The fist from the eyes: forward, out to its own side, up (metres). Then which way the weapon points: forward, out, up. */
type Carry = [number, number, number, number, number, number];
const CARRY: Record<FighterId, { l?: Carry; r?: Carry }> = {
  cormac: { l: [0.43, 0.26, -0.26, 0.42, 0.14, 0.9], r: [0.36, 0.26, -0.31, 0.5, 0.06, 0.86] },
  nightjar: { l: [0.41, 0.25, -0.25, 0.62, 0.10, 0.74], r: [0.35, 0.26, -0.29, 0.62, -0.02, 0.74] },
  anvil: { r: [0.40, 0.31, -0.43, 0.42, 0.06, 0.9] },
  blackout: { l: [0.43, 0.25, -0.25, 0.60, 0.08, 0.76], r: [0.35, 0.27, -0.30, 0.66, 0.02, 0.70] },
};
/** The same with empty hands, for the stances that hold them out of sight. */
const BARE: Record<FighterId, { l?: [number, number, number]; r?: [number, number, number] }> = {
  cormac: { r: [0.29, 0.21, -0.25] }, nightjar: {}, anvil: {}, blackout: { l: [0.40, 0.20, -0.26], r: [0.29, 0.20, -0.23] },
};
function twistOf(q: THREE.Quaternion, axis: THREE.Vector3, out: THREE.Quaternion) {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  out.set(axis.x * d, axis.y * d, axis.z * d, q.w);
  if (out.lengthSq() < 1e-8) return out.identity();
  if (out.w < 0) out.set(-out.x, -out.y, -out.z, -out.w);
  return out.normalize();
}
