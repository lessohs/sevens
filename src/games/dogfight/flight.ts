// How a plane flies. You point with the mouse and the plane chases that point: it rolls into the turn, pulls hardest
// once it's banked, gains speed in a dive, loses it in a climb and in hard turns, and slides a little before it bites.
// Pure maths (three's vectors only), so the tests and the computer pilots fly exactly what you fly.

import { Quaternion, Vector3 } from 'three';
import { BOOST, DODGE, type PlaneSpec } from './rules.ts';

export interface Controls {
  /** Where the pilot is looking: the plane flies there. Unit length. */
  aim: Vector3;
  /** The top of the pilot's view; the plane treats it as "level". */
  up: Vector3;
  /** W 1, S -1. */
  thr: number;
  /** D 1, A -1: tip onto a wing. */
  tip: number;
  boost: boolean;
  fire: boolean;
  zoom: boolean;
  /** Barrel roll: E 1, Q -1 (for one step). */
  dodge: number;
  /** Fire the plunger, or the rocket if you're aiming (for one step). */
  hook: boolean;
  /** Drop flares (for one step). */
  flare: boolean;
}
export const idle = (): Controls => ({ aim: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0), thr: 0, tip: 0, boost: false, fire: false, zoom: false, dodge: 0, hook: false, flare: false });

export const FLY = {
  /** Metres a second: with your hands off, W, S, and boosting. */
  cruise: 84,
  fast: 106,
  slow: 50,
  boost: 158,
  /** Turning, radians a second at cruising speed. */
  turn: 1.42,
  roll: 6.2,
  /** How fast the plane's path follows its nose (lower slides more). */
  grip: 4.2,
  drift: 2.3,
  gravity: 21,
  stall: 36,
  ceiling: 460,
  edge: 1330,
};

export interface Body {
  p: Vector3;
  q: Quaternion;
  v: Vector3;
  /** Turning, world space, radians a second (without the roll). */
  w: Vector3;
  rollRate: number;
  boost: number;
  boosting: boolean;
  braking: boolean;
  /** Seconds left of a barrel roll, its direction, and the wait before another. */
  dodge: number;
  dodgeDir: number;
  dodgeWait: number;
  /** 0..1: how close to something solid you're skimming. */
  skim: number;
  /** How hard it's turning, 0..1 (for the wings' vapour, the pilot's face and the sound). */
  load: number;
  stalled: boolean;
}
export const newBody = (): Body => ({ p: new Vector3(), q: new Quaternion(), v: new Vector3(), w: new Vector3(), rollRate: 0, boost: 0.6, boosting: false, braking: false, dodge: 0, dodgeDir: 0, dodgeWait: 0, skim: 0, load: 0, stalled: false });

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const fwd = new Vector3(), up = new Vector3(), side = new Vector3(), turn = new Vector3(), want = new Vector3(), lean = new Vector3(), flat = new Vector3(), tmp = new Vector3(), aim = new Vector3();
const spin = new Quaternion();

/** The turn a plane can make at a speed: tight when slow, wide when fast, mush when nearly stalled. */
export function turnAt(speed: number): number {
  const s = speed / FLY.cruise;
  const high = 1 / (0.45 + 0.55 * s * Math.sqrt(s));
  return FLY.turn * Math.min(1.34, high) * clamp((speed - 14) / 26, 0.18, 1);
}

/** Something solid nearby: how far, and which way is out. */
export interface Near {
  d: number;
  n: Vector3;
}

export function fly(b: Body, c: Controls, spec: PlaneSpec, near: Near | null, dt: number) {
  fwd.set(0, 0, -1).applyQuaternion(b.q);
  up.set(0, 1, 0).applyQuaternion(b.q);
  const speed = b.v.length();

  // Too high, or too far out to sea: the plane is eased back.
  aim.copy(c.aim);
  const over = clamp((b.p.y - FLY.ceiling) / 80, 0, 1);
  if (over > 0) aim.addScaledVector(tmp.set(0, -1, 0), over * 2).normalize();
  const out = Math.hypot(b.p.x, b.p.z) - FLY.edge;
  if (out > 0) aim.addScaledVector(tmp.set(-b.p.x, 0, -b.p.z).normalize(), Math.min(3, out / 60)).normalize();

  // --- Turning: the nose chases the aim, quickest when the wings are banked into the turn.
  b.braking = c.thr < 0;
  const dot = clamp(fwd.dot(aim), -1, 1);
  const off = Math.acos(dot);
  turn.copy(aim).addScaledVector(fwd, -dot);
  if (turn.lengthSq() < 1e-8) turn.copy(up);
  turn.normalize();
  const most = turnAt(speed) * spec.turn * (b.braking ? 1.16 : 1) * (c.zoom ? 0.85 : 1);
  const lift = 0.58 + 0.42 * Math.max(0, up.dot(turn));
  const rate = Math.min(most * lift, off * 4.6);
  want.crossVectors(fwd, turn).multiplyScalar(rate);
  b.load = clamp(rate / most, 0, 1);

  // Nearly stalled: the nose falls whatever you do.
  b.stalled = speed < FLY.stall;
  if (b.stalled) {
    tmp.crossVectors(fwd, lean.set(0, -1, 0));
    want.addScaledVector(tmp, 1.1 * (1 - speed / FLY.stall) + 0.25);
  }
  // A cushion of air: close to rock or water the nose is nudged away, so skimming is brave and not suicide.
  if (near && near.d < 16) {
    const into = -fwd.dot(near.n);
    if (into > -0.12) {
      tmp.crossVectors(fwd, near.n);
      want.addScaledVector(tmp, (1 - near.d / 16) * 0.75 * clamp(into * 4 + 0.6, 0, 1));
    }
  }
  b.w.lerp(want, 1 - Math.exp(-9 * dt));

  // --- Rolling: lean into the turn; A and D tip you onto a wing; Q and E go all the way round.
  tmp.copy(c.up).addScaledVector(fwd, -c.up.dot(fwd));
  if (tmp.lengthSq() < 1e-6) tmp.copy(up);
  const level = tmp.normalize();
  flat.crossVectors(fwd, level);
  const push = clamp(rate / (most * 0.62), 0, 1);
  const across = turn.dot(flat) * push;
  const pull = Math.max(0, turn.dot(level)) * push;
  if (c.tip) lean.copy(level).multiplyScalar(0.04).addScaledVector(flat, c.tip);
  else lean.copy(level).multiplyScalar(1 + pull).addScaledVector(flat, across * 4.2);
  lean.normalize();
  side.crossVectors(up, lean);
  const err = Math.atan2(side.dot(fwd), up.dot(lean));
  const rollWant = clamp(err * 6.5, -FLY.roll, FLY.roll);
  b.rollRate += (rollWant - b.rollRate) * (1 - Math.exp(-11 * dt));

  b.dodgeWait = Math.max(0, b.dodgeWait - dt);
  if (c.dodge && !b.dodge && !b.dodgeWait) {
    b.dodge = DODGE.time;
    b.dodgeDir = Math.sign(c.dodge);
    b.dodgeWait = DODGE.wait + DODGE.time;
    b.v.addScaledVector(flat, b.dodgeDir * DODGE.push);
  }
  let roll = b.rollRate;
  if (b.dodge > 0) {
    // A full turn, quick at first and easing out.
    const k = 1 - b.dodge / DODGE.time;
    roll = b.dodgeDir * ((Math.PI * 2) / DODGE.time) * (1.5 - k);
    b.dodge = Math.max(0, b.dodge - dt);
    b.rollRate = b.dodge ? roll : 0;
  }

  tmp.copy(b.w).addScaledVector(fwd, roll);
  const a = tmp.length();
  if (a > 1e-6) b.q.premultiply(spin.setFromAxisAngle(tmp.divideScalar(a), a * dt)).normalize();

  // --- Speed: thrust against drag, plus whatever gravity is doing for you.
  fwd.set(0, 0, -1).applyQuaternion(b.q);
  b.boosting = c.boost && b.boost > 0 && !b.braking;
  if (b.boosting) b.boost = Math.max(0, b.boost - BOOST.drain * dt);
  b.skim = near && near.d < BOOST.skimAt && speed > 55 ? 1 - Math.max(0, near.d - 4) / (BOOST.skimAt - 4) : 0;
  if (!b.boosting) b.boost = Math.min(1, b.boost + (BOOST.regen + BOOST.skim * b.skim) * dt);
  const goal = (b.boosting ? FLY.boost : c.thr > 0 ? FLY.fast : b.braking ? FLY.slow : FLY.cruise) * spec.speed;
  const snap = b.boosting ? 1.5 : b.braking ? 1.35 : 0.72;
  const along = b.v.dot(fwd);
  let acc = clamp((goal - along) * snap, -52, 74);
  acc -= fwd.y * FLY.gravity;
  acc -= b.w.length() * along * 0.09;
  tmp.copy(b.v).addScaledVector(fwd, -along);
  const grip = b.dodge > 0 ? 0.6 : b.braking && b.load > 0.5 ? FLY.drift : FLY.grip;
  tmp.multiplyScalar(Math.exp(-grip * dt));
  b.v.copy(fwd).multiplyScalar(Math.max(6, along + acc * dt)).add(tmp);
  if (b.stalled) b.v.y -= FLY.gravity * (1 - speed / FLY.stall) * dt;
  b.p.addScaledVector(b.v, dt);
}

/** Puts a body in the air at `p`, flying along `dir`. */
export function launch(b: Body, p: Vector3, dir: Vector3, speed: number) {
  b.p.copy(p);
  b.v.copy(dir).multiplyScalar(speed);
  b.q.copy(facing(dir));
  b.w.set(0, 0, 0);
  b.rollRate = b.dodge = b.dodgeWait = 0;
  b.boost = Math.max(b.boost, 0.6);
}

/** The rotation of something pointing along `dir`, wings level. */
export function facing(dir: Vector3, out = new Quaternion()): Quaternion {
  const yaw = Math.atan2(-dir.x, -dir.z), pitch = Math.asin(clamp(dir.y / (dir.length() || 1), -1, 1));
  return out.setFromAxisAngle(tmp.set(0, 1, 0), yaw).multiply(spin.setFromAxisAngle(tmp.set(1, 0, 0), pitch));
}

/**
 * The pilot's view: a direction you push around with the mouse. It can go right over the top (that's a loop), and it
 * quietly rolls itself upright again, which turns half a loop into the classic way to reverse on someone.
 */
export class Look {
  readonly q = new Quaternion();
  readonly aim = new Vector3(0, 0, -1);
  readonly up = new Vector3(0, 1, 0);

  set(dir: Vector3) {
    facing(dir, this.q);
    this.refresh();
  }

  /** Mouse movement, in radians. */
  move(dx: number, dy: number) {
    if (dx) this.q.multiply(spin.setFromAxisAngle(tmp.set(0, 1, 0), -dx));
    if (dy) this.q.multiply(spin.setFromAxisAngle(tmp.set(1, 0, 0), -dy));
    this.refresh();
  }

  /** Rolls back upright; gently near straight up or down, where "upright" means little. */
  settle(dt: number) {
    const flatness = Math.max(0, 1 - Math.abs(this.aim.y));
    side.set(1, 0, 0).applyQuaternion(this.q);
    const lean = Math.atan2(-side.y, this.up.y);
    const step = clamp(lean * 3.2 * Math.min(1, flatness * 1.8), -2.6, 2.6) * dt;
    this.q.multiply(spin.setFromAxisAngle(tmp.set(0, 0, 1), step)).normalize();
    this.refresh();
  }

  private refresh() {
    this.q.normalize();
    this.aim.set(0, 0, -1).applyQuaternion(this.q);
    this.up.set(0, 1, 0).applyQuaternion(this.q);
  }
}
