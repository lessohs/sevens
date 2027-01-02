// One match, on one computer. Every computer flies its own pilot and believes the others about theirs; the host also
// flies the computer pilots and is the referee (who's safe, who loses a plane, who has won). Solo is the same with
// nobody else in the room. No graphics here: the picture and the sound follow `news`.

import { Quaternion, Vector3 } from 'three';
import { Brain } from './bots.ts';
import { facing, fly, FLY, idle, launch, newBody, type Body, type Controls, type Near } from './flight.ts';
import { Island } from './map.ts';
import {
  BOARD, BOOST, botName, COLD, DODGE, EVENTS, FLARE, freeHue, GUN, HOOK, HP, INTRO, isTrial, LAPS, LIVES, mapOf, MAPS, MAX_PILOTS, MODES, newPilot, PLANES, PODIUM, ranking, RESPAWN, rng, ROCKET, safeSpots, STORM_DPS, stormRadius, takePlanes, TRIAL,
  type EventId, type Match, type Mode, type Pilot, type PlaneSpec,
} from './rules.ts';
import { alive, courseTargets, makeTargets, targetAt, WORTH, type Target } from './targets.ts';

export const TICK = 1 / 60;
/** Position messages a second. */
const RATE = 15;

/** The room, as far as the match cares. */
export interface Link {
  readonly id: number;
  readonly host: boolean;
  readonly hostId: number;
  readonly members: readonly { id: number; name: string }[];
  send(data: unknown, to?: number): void;
}

/** Things that happened, for the picture, the sound and the kill feed. */
export type News =
  | { k: 'match' }
  | { k: 'shot'; id: number }
  | { k: 'hit'; id: number; by: number; p: Vector3 }
  | { k: 'ping'; id: number; by: number; p: Vector3 }
  | { k: 'dust'; p: Vector3; water: boolean }
  | { k: 'down'; id: number; by: number; how: How; p: Vector3; v: Vector3 }
  | { k: 'pop'; target: Target; by: number; p: Vector3 }
  | { k: 'gate'; id: number; n: number; ring: boolean }
  | { k: 'finish'; id: number; t: number }
  | { k: 'missed'; id: number }
  | { k: 'hook'; id: number; to: number }
  | { k: 'unhook'; id: number; to: number; cut: boolean }
  | { k: 'dodge'; id: number }
  /** A rocket's away (`to`: who it's after, 0 for nobody), it went off, or someone dropped flares. */
  | { k: 'rocket'; id: number; to: number }
  | { k: 'blast'; p: Vector3; by: number }
  | { k: 'flare'; id: number }
  | { k: 'scrape'; id: number; p: Vector3; n: Vector3; water: boolean }
  | { k: 'spawn'; id: number };
export type How = 'shot' | 'crash' | 'splash' | 'ram' | 'storm' | 'rocket';
const HOWS: readonly How[] = ['shot', 'crash', 'splash', 'ram', 'storm', 'rocket'];

export interface Plane {
  id: number;
  spec: PlaneSpec;
  body: Body;
  c: Controls;
  hp: number;
  heat: number;
  /** Guns too hot to fire until they've cooled. */
  jam: boolean;
  nextShot: number;
  gunSide: number;
  hurtAt: number;
  hurtBy: number;
  dead: boolean;
  backAt: number;
  safeTill: number;
  ramTill: number;
  hookTo: number;
  hookTill: number;
  hookWait: number;
  /** Who has a harpoon in this plane (0: nobody). */
  hookedBy: number;
  rocketWait: number;
  flareWait: number;
  /** Flares are burning until then; and a roll throws off everyone's aim until then. */
  flareTill: number;
  slipTill: number;
  firing: boolean;
  gate: number;
  gateAt: number;
  /** The last word from its owner's computer, and how far off we were drawing it. */
  net: { p: Vector3; q: Quaternion; v: Vector3; w: Vector3; roll: number; at: number; got: boolean };
  err: Vector3;
}

export interface Bullet {
  p: Vector3;
  v: Vector3;
  life: number;
  by: number;
  /** Fired on this computer, so this computer says what it hits. */
  mine: boolean;
  /** Dodged, or led astray: it can't hit a plane any more. */
  spent?: boolean;
}

export interface Rocket {
  /** Counted per pilot, so everyone means the same one. */
  n: number;
  by: number;
  /** Who it's following (0: nobody, straight on). */
  to: number;
  p: Vector3;
  v: Vector3;
  life: number;
  /** The flare it's chasing instead. */
  lure: Vector3 | null;
}

type Ev = ['r', number, number, number] | ['b', number, number, number] | ['l', number] | ['h', number, number, number, number] | ['k', number, number, number] | ['p', number, number] | ['g', number, number, number] | ['f', number, number] | ['x', number, number] | ['y', number, number];
type Snap = number[];
export type Wire =
  | { t: 's'; c: number; a: Snap[]; e?: Ev[] }
  | { t: 'm'; c: number; m: Match }
  | { t: 'me'; plane: number }
  | { t: 'c'; a: number }
  | { t: 'C'; a: number; b: number };

const F = { fire: 1, boost: 2, brake: 4, dodgeL: 8, dodgeR: 16, dead: 32, safe: 64 };
const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3(), fw = new Vector3();
const q1 = new Quaternion();
const near: Near = { d: 99, n: new Vector3() }, near2: Near = { d: 99, n: new Vector3() };
/** Where a plane touches things: nose, tail, wingtips, belly, top. */
export const TOUCH = [new Vector3(0, 0, -4), new Vector3(0, 0.4, 3.9), new Vector3(-4.7, 0, -0.4), new Vector3(4.7, 0, -0.4), new Vector3(0, -1, 0), new Vector3(0, 1.4, 0.6)];

export class Core {
  match: Match;
  isle: Island;
  targets: Target[] = [];
  readonly popped = new Set<number>();
  readonly planes = new Map<number, Plane>();
  readonly brains = new Map<number, Brain>();
  bullets: Bullet[] = [];
  rockets: Rocket[] = [];
  private fired = 0;
  news: News[] = [];
  /** The room's clock, as of the last step; and how far the real clock is past it (under one step). */
  now = 0;
  ahead = 0;
  /** My controls; the input fills them in. */
  readonly mine: Controls = idle();
  private offset = 0;
  private bestTrip = 1e9;
  private synced = false;
  private askAt = 0;
  private sendAt = 0;
  private matchAt = 0;
  private queue: Ev[] = [];
  private wasHost: boolean;
  private endAt = 0;
  private myPlane = 2;
  /** The host's match has arrived (always true for the host). */
  get ready(): boolean {
    return this.synced;
  }

  constructor(readonly link: Link, private wall: () => number, seed: number, size = 6, isle?: Island) {
    this.wasHost = link.host;
    this.now = wall();
    this.match = { n: 1, seed, mode: 'match', phase: 'lobby', ev: 0, at: this.now, size, pilots: [], winner: 0 };
    this.isle = isle?.seed === seed ? isle : new Island(seed);
    if (link.host) {
      this.synced = true;
      this.roster();
    }
  }

  get me(): Plane | undefined {
    return this.planes.get(this.link.id);
  }
  get myPilot(): Pilot | undefined {
    return this.pilot(this.link.id);
  }
  pilot(id: number): Pilot | undefined {
    return this.match.pilots.find((p) => p.id === id);
  }
  get event(): EventId {
    return EVENTS[this.match.ev].id;
  }
  /** Seconds since GO (negative: the build-up). */
  get eventTime(): number {
    return this.now - this.match.at;
  }
  /** A run against the clock: everyone flies at once, but nobody can touch anybody. */
  get trial(): boolean {
    return isTrial(this.match.mode);
  }
  /** The time everything that swings, spins or drives by goes by. In a trial it starts with the run, so every run is the same. */
  get clock(): number {
    return this.trial ? this.eventTime + 60 : this.now;
  }
  /** Seconds I've taken off my time by shooting (trials). */
  get bonus(): number {
    let s = 0;
    if (this.trial) for (const g of this.targets) if (this.popped.has(g.id)) s += WORTH[g.kind];
    return s;
  }
  /** Seconds from the start of the build-up to GO. */
  get intro(): number {
    return this.trial ? TRIAL.intro : INTRO;
  }
  get gatesToWin(): number {
    return this.isle.gates.length * LAPS + 1;
  }
  /** Planes are in the air and flown by someone (including while the results are up). */
  get flying(): boolean {
    return (this.match.phase === 'live' && this.eventTime >= 0) || this.match.phase === 'board';
  }
  isMine(id: number): boolean {
    return id === this.link.id || (id < 0 && this.link.host);
  }

  // --- Time -----------------------------------------------------------------------------------------------------

  /** Runs the match up to now. Call it every frame (and now and then while the tab is hidden). */
  advance() {
    const to = this.wall() + this.offset;
    if (to < this.now || to - this.now > 1.6) this.now = to - TICK;
    while (this.now + TICK <= to) {
      this.now += TICK;
      this.step(TICK);
    }
    this.ahead = to - this.now;
    this.talk();
  }

  private step(dt: number) {
    if (this.link.host) this.referee();
    const m = this.match;
    if (m.phase === 'live' && this.eventTime < 0) {
      for (const p of this.planes.values()) this.buildUp(p);
      return;
    }
    if (!this.flying) return;
    for (const p of this.planes.values()) if (this.isMine(p.id)) this.flyMine(p, dt);
      else this.flyTheirs(p, dt);
    this.shoot(dt);
    this.chase(dt);
  }

  // --- The start ------------------------------------------------------------------------------------------------

  /** Where pilot `i` of `n` is at GO, and which way they point. */
  startSpot(i: number, n: number): { p: Vector3; dir: Vector3 } {
    if (this.event === 'course') return this.isle.deckSpot(i);
    const a = (i / n) * Math.PI * 2 + (this.match.seed % 7), R = this.event === 'range' ? 330 : 560;
    const p = new Vector3(Math.cos(a) * R, this.event === 'range' ? 215 : 235, Math.sin(a) * R);
    this.above(p, R - 120, R + 600);
    return { p, dir: new Vector3(-Math.cos(a), -0.12, -Math.sin(a)).normalize() };
  }

  /** High enough to fly in (or come back) from `p` toward the middle without meeting a hill. */
  private above(p: Vector3, from: number, to: number): Vector3 {
    const R = Math.hypot(p.x, p.z) || 1;
    for (let d = from; d <= to; d += 25) p.y = Math.max(p.y, this.isle.ground((p.x / R) * d, (p.z / R) * d) + 45);
    return p;
  }

  /** Before GO: sitting on the deck, or already flying in on rails. */
  private buildUp(p: Plane) {
    const i = this.match.pilots.findIndex((x) => x.id === p.id), n = this.match.pilots.length;
    const s = this.startSpot(Math.max(0, i), n), wait = this.event === 'course' ? 0 : Math.max(0, -this.eventTime);
    p.body.p.copy(s.p).addScaledVector(s.dir, -FLY.cruise * wait);
    facing(s.dir, p.body.q);
    p.body.v.copy(s.dir).multiplyScalar(this.event === 'course' ? 0 : FLY.cruise);
    p.dead = !!this.pilot(p.id)?.out;
  }

  private begin() {
    this.popped.clear();
    this.bullets = [];
    this.rockets = [];
    this.planes.clear();
    this.brains.clear();
    this.targets = this.event === 'range' ? makeTargets(this.isle, EVENTS[1].cap) : this.match.mode === 'shoot' ? courseTargets(this.isle) : [];
    for (const p of this.match.pilots) this.addPlane(p);
  }

  private addPlane(p: Pilot): Plane {
    const plane: Plane = {
      id: p.id, spec: PLANES[p.plane] ?? PLANES[0], body: newBody(), c: idle(), hp: HP.max, heat: 0, jam: false, nextShot: 0, gunSide: 1, hurtAt: -99, hurtBy: 0,
      dead: !!p.out, backAt: 0, safeTill: 0, ramTill: 0, hookTo: 0, hookTill: 0, hookWait: 0, hookedBy: 0, rocketWait: ROCKET.first, flareWait: 0, flareTill: 0, slipTill: 0, firing: false, gate: 0, gateAt: 0,
      net: { p: new Vector3(), q: new Quaternion(), v: new Vector3(), w: new Vector3(), roll: 0, at: 0, got: false }, err: new Vector3(),
    };
    this.planes.set(p.id, plane);
    this.buildUp(plane);
    return plane;
  }

  // --- My planes ------------------------------------------------------------------------------------------------

  private flyMine(p: Plane, dt: number) {
    const b = p.body, t = this.eventTime, ev = this.event, pilot = this.pilot(p.id);
    if (!pilot) return;
    if (ev === 'course' && !p.gate && !p.dead && b.v.lengthSq() < 1) {
      // The catapult (late, if this computer dozed off at GO).
      launch(b, b.p, v1.set(0, 0, -1).applyQuaternion(b.q), 96);
      p.gateAt = this.now;
    }
    if (p.dead) {
      if (!pilot.out && pilot.lives > 0 && p.backAt && this.now >= p.backAt) this.respawn(p);
      else return;
    }
    let c = p.id === this.link.id ? this.mine : p.c;
    if (p.id < 0) {
      let brain = this.brains.get(p.id);
      if (!brain) this.brains.set(p.id, (brain = new Brain(p.id, this.match.seed + this.match.n)));
      c = p.c = brain.think(this, p, dt);
    }
    // Should never happen; if it does, a fresh plane beats a broken one.
    if (!Number.isFinite(b.p.x + b.p.y + b.p.z + b.v.x + b.v.y + b.v.z + b.q.w)) return this.respawn(p);
    this.isle.near(b.p, this.clock, near);
    const wasDodging = b.dodge;
    fly(b, c, p.spec, near, dt);
    if (b.dodge && !wasDodging) {
      this.news.push({ k: 'dodge', id: p.id });
      p.slipTill = this.now + DODGE.slip;
      // A barrel roll snaps the rope.
      if (p.hookedBy) this.tell(['y', p.hookedBy, 1]);
    }

    this.guns(p, c, dt);
    this.special(p, c, dt);
    this.harpoon(p, c, dt);
    if (c === this.mine) {
      // One press, one roll; one press, one plunger.
      c.dodge = 0;
      c.hook = c.flare = false;
    }
    if (this.now - p.hurtAt > HP.wait) p.hp = Math.min(HP.max, p.hp + HP.regen * dt);
    if (ev === 'fight' && this.match.phase === 'live') {
      const out = Math.hypot(b.p.x, b.p.z) - stormRadius(t);
      if (out > 0) this.hurt(p, STORM_DPS * dt * (1 + out / 160), 0, 'storm');
      if (p.dead) return;
    }
    // Straight off the deck there's nothing to hit but each other, and that's switched off for a moment.
    if (ev !== 'course' || t >= 1.4) {
      this.touch(p);
      if (!p.dead) this.bump(p);
    }
    if (!p.dead && ev === 'course' && this.match.phase === 'live') this.course(p);
  }

  /** Guns stay cold for a moment after GO. With only targets to hit there's no need, and with nothing to hit there's no point. */
  get gunsOn(): boolean {
    return this.match.mode === 'race' ? false : this.eventTime > (this.trial ? 0 : COLD);
  }

  private guns(p: Plane, c: Controls, dt: number) {
    p.firing = c.fire && !p.jam && !p.body.dodge && this.match.phase === 'live' && this.gunsOn;
    if (!p.firing) {
      p.heat = Math.max(0, p.heat - GUN.cool * dt);
      if (p.jam && p.heat < 0.25) p.jam = false;
      return;
    }
    p.safeTill = Math.min(p.safeTill, this.now);
    if (this.now < p.nextShot) return;
    p.nextShot = Math.max(p.nextShot + GUN.every, this.now);
    p.heat += GUN.heat;
    if (p.heat >= 1) p.jam = true;
    this.fireAlong(p, this.gunLine(p, c.aim, v1), true);
  }

  /** Which way the bullets go: the nose, swung a little toward where you're looking, and a little toward the target. */
  gunLine(p: Plane, aim: Vector3, out: Vector3): Vector3 {
    fw.set(0, 0, -1).applyQuaternion(p.body.q);
    const off = fw.angleTo(aim);
    out.copy(fw).lerp(aim, off < GUN.gimbal ? 1 : GUN.gimbal / off).normalize();
    // A helping hand: aim that's nearly right is made a bit more right.
    let best = GUN.assist;
    v2.copy(out);
    const help = (x: number, y: number, z: number) => {
      v3.set(x, y, z).sub(p.body.p);
      const d = v3.length();
      if (d > 560 || d < 8) return;
      const a = v3.angleTo(out);
      if (a < best) {
        best = a;
        v2.copy(v3).divideScalar(d);
      }
    };
    if (!this.trial) for (const o of this.planes.values()) if (o !== p && !o.dead && !this.slippery(o)) {
      this.lead(p, o, v4);
      help(v4.x, v4.y, v4.z);
    }
    const t = this.eventTime;
    for (const g of this.targets) if (alive(g, t) && !this.popped.has(g.id)) {
      targetAt(g, t, v4);
      const tof = v4.distanceTo(p.body.p) / GUN.speed;
      v4.addScaledVector(p.body.v, -tof);
      help(v4.x, v4.y, v4.z);
    }
    return out.lerp(v2, 0.72).normalize();
  }

  /** Where to aim to hit `o`: in front of it, as you see it from a moving plane. */
  lead(p: Plane, o: Plane, out: Vector3): Vector3 {
    const tof = o.body.p.distanceTo(p.body.p) / GUN.speed;
    return out.copy(o.body.v).sub(p.body.v).multiplyScalar(tof).add(o.body.p);
  }

  private fireAlong(p: Plane, dir: Vector3, mine: boolean) {
    p.gunSide = -p.gunSide;
    const b = p.body, muzzle = v3.set(p.gunSide * 2.3, -0.15, -2.6).applyQuaternion(b.q).add(b.p);
    const v = b.p.clone().addScaledVector(dir, 320).sub(muzzle).normalize().multiplyScalar(GUN.speed).add(b.v);
    this.bullets.push({ p: muzzle.clone(), v, life: GUN.life, by: p.id, mine });
    this.news.push({ k: 'shot', id: p.id });
  }

  /** Flares burning, or just rolled: nobody's aim sticks to them. */
  slippery(p: Plane): boolean {
    return this.now < p.flareTill || this.now < p.slipTill;
  }

  /** Who a rocket would follow if you fired it now. */
  lock(p: Plane, aim?: Vector3): Plane | null {
    const o = this.inSights(p, ROCKET.range, ROCKET.cone, aim);
    return o && this.now >= o.flareTill ? o : null;
  }

  /** The rocket that's after this plane and nearest to it. */
  chasing(p: Plane): Rocket | null {
    let best: Rocket | null = null;
    for (const k of this.rockets) if (k.to === p.id && (!best || k.p.distanceToSquared(p.body.p) < best.p.distanceToSquared(p.body.p))) best = k;
    return best;
  }

  /** The rocket (F while aiming) and the flares (Q or E, held). */
  private special(p: Plane, c: Controls, dt: number) {
    p.rocketWait = Math.max(0, p.rocketWait - dt);
    p.flareWait = Math.max(0, p.flareWait - dt);
    if (this.trial || this.match.phase !== 'live') return;
    if (c.flare && !p.flareWait) {
      p.flareWait = FLARE.wait;
      this.tell(['l', p.id]);
    }
    if (!c.hook || !c.zoom) return;
    c.hook = false;
    if (p.rocketWait || !this.gunsOn) return;
    p.rocketWait = ROCKET.wait;
    p.safeTill = Math.min(p.safeTill, this.now);
    this.tell(['r', p.id, this.lock(p, c.aim)?.id ?? 0, ++this.fired]);
  }

  private harpoon(p: Plane, c: Controls, dt: number) {
    p.hookWait = Math.max(0, p.hookWait - dt);
    if (c.hook && !this.trial && !p.hookWait && !p.hookTo && this.match.phase === 'live' && this.eventTime > COLD) {
      const o = this.inSights(p, HOOK.range, HOOK.cone, c.aim);
      if (o) {
        p.hookWait = HOOK.wait;
        this.tell(['x', p.id, o.id]);
      } else {
        p.hookWait = 0.8;
        this.news.push({ k: 'hook', id: p.id, to: 0 });
      }
    }
    const b = p.body;
    if (p.hookTo) {
      const o = this.planes.get(p.hookTo);
      if (!o || o.dead || this.now > p.hookTill) this.tell(['y', p.id, 0]);
      else {
        v1.copy(o.body.p).sub(b.p);
        const d = v1.length();
        if (d < HOOK.close) {
          // Reeled right in: the slingshot past them.
          b.v.addScaledVector(fw.set(0, 0, -1).applyQuaternion(b.q), HOOK.sling);
          b.boost = 1;
          this.tell(['y', p.id, 0]);
        } else if (b.v.length() < 200) b.v.addScaledVector(v1.divideScalar(d), HOOK.pull * dt);
      }
    }
    const by = p.hookedBy && this.planes.get(p.hookedBy);
    if (by) b.v.addScaledVector(v1.copy(by.body.p).sub(b.p).normalize(), HOOK.drag * dt);
  }

  /** The plane nearest the middle of `p`'s view, within `range` and `cone`. */
  inSights(p: Plane, range: number, cone: number, aim?: Vector3): Plane | null {
    const look = aim ?? fw.set(0, 0, -1).applyQuaternion(p.body.q);
    let best: Plane | null = null, bestA = cone;
    if (this.trial) return best;
    for (const o of this.planes.values()) {
      if (o === p || o.dead) continue;
      v2.copy(o.body.p).sub(p.body.p);
      const d = v2.length();
      if (d > range || d < 1) continue;
      const a = v2.angleTo(look);
      if (a < bestA) {
        bestA = a;
        best = o;
      }
    }
    return best;
  }

  /** Bumping into the world: a glancing blow bounces you off, a square one is the end of the plane. */
  private touch(p: Plane) {
    if (near.d > 9) return;
    const b = p.body;
    let deep = 0;
    for (const s of TOUCH) {
      v1.copy(s).applyQuaternion(b.q).add(b.p);
      this.isle.near(v1, this.clock, near2);
      const d = near2.d - 0.35;
      if (d < deep) {
        deep = d;
        v2.copy(near2.n);
        v3.copy(v1);
      }
    }
    if (deep >= 0) return;
    const into = -b.v.dot(v2), water = v3.y < 0.6;
    if (into > 27 || deep < -3.4) return this.kill(p, this.now - p.hurtAt < 8 ? p.hurtBy : 0, water ? 'splash' : 'crash');
    b.p.addScaledVector(v2, -deep + 0.1);
    if (into > 0) {
      b.v.addScaledVector(v2, into * 1.35);
      b.w.addScaledVector(v4.crossVectors(fw.set(0, 0, -1).applyQuaternion(b.q), v2), 1.4);
      this.news.push({ k: 'scrape', id: p.id, p: v3.clone(), n: v2.clone(), water });
      this.hurt(p, 3 + into * 1.1, 0, water ? 'splash' : 'crash');
    }
  }

  /** Bumping into each other. Each computer looks after its own plane, so both sides feel it. */
  private bump(p: Plane) {
    if (this.trial || this.now < p.ramTill || this.now < p.safeTill) return;
    for (const o of this.planes.values()) {
      if (o === p || o.dead || this.now < o.safeTill) continue;
      v1.copy(p.body.p).sub(o.body.p);
      const d = v1.length();
      if (d > 6.6 || d < 0.01) continue;
      v1.divideScalar(d);
      const closing = Math.max(0, -v2.copy(p.body.v).sub(o.body.v).dot(v1));
      p.body.v.addScaledVector(v1, 14 + closing * 0.6);
      p.ramTill = this.now + 0.7;
      this.news.push({ k: 'scrape', id: p.id, p: o.body.p.clone().lerp(p.body.p, 0.5), n: v1.clone(), water: false });
      this.hurt(p, HP.ram * 0.35 + closing * 0.62, o.id, 'ram');
      return;
    }
  }

  private hurt(p: Plane, dmg: number, by: number, how: How) {
    if (p.dead || (this.now < p.safeTill && how !== 'storm')) return;
    // Finished off by a cliff (or the storm) just after being shot: whoever shot them gets it.
    const blame = by || (this.now - p.hurtAt < 8 ? p.hurtBy : 0);
    p.hp -= dmg / p.spec.tough;
    p.hurtAt = this.now;
    p.hurtBy = blame;
    if (p.hp <= 0) this.kill(p, blame, how);
  }

  private kill(p: Plane, by: number, how: How) {
    if (p.dead || this.match.phase === 'podium') return;
    const wait = RESPAWN[this.event];
    this.tell(['k', p.id, by === p.id ? 0 : by, HOWS.indexOf(how)]);
    p.backAt = this.now + wait;
    p.hurtBy = 0;
  }

  private respawn(p: Plane) {
    const isle = this.isle, b = p.body;
    if (this.event === 'course') {
      const n = isle.gates.length, g = p.gate ? isle.gates[(p.gate - 1) % n] : null;
      const s = g ? g.s : 60;
      launch(b, isle.along(s, v1), isle.heading(s, v2), 88);
      p.gateAt = this.now;
    } else {
      const a = rng((this.now * 977) ^ p.id)() * Math.PI * 2;
      const R = this.event === 'range' ? 300 : Math.max(60, stormRadius(this.eventTime) * 0.72);
      v1.set(Math.cos(a) * R, 235, Math.sin(a) * R);
      this.above(v1, Math.max(0, R - 200), R);
      launch(b, v1, v2.set(-Math.cos(a), -0.1, -Math.sin(a)).normalize(), 92);
    }
    p.dead = false;
    p.hp = HP.max;
    p.heat = 0;
    p.jam = false;
    p.backAt = 0;
    p.hurtAt = -99;
    p.safeTill = this.now + RESPAWN.safe;
    this.news.push({ k: 'spawn', id: p.id });
  }

  /** The course: gates in order. Fly past one and you're put back in front of it. */
  private course(p: Plane) {
    const isle = this.isle, n = isle.gates.length, b = p.body;
    if (this.pilot(p.id)?.done || p.gate >= this.gatesToWin) return;
    const g = isle.gates[p.gate % n];
    v1.copy(b.p).sub(g.p);
    const at = v1.dot(g.dir), was = at - b.v.dot(g.dir) * TICK;
    const wide = v1.addScaledVector(g.dir, -at).length();
    if (was < 0 && at >= 0 && wide < 46) {
      const ring = wide < g.r + 1;
      if (ring) b.boost = Math.min(1, b.boost + BOOST.gate);
      p.gateAt = this.now;
      this.tell(['g', p.id, p.gate + 1, ring ? 1 : 0]);
      if (p.gate >= this.gatesToWin) this.tell(['f', p.id, Math.round(this.eventTime * 1000) / 1000]);
    } else if ((was < 0 && at >= 0 && wide < 300) || this.now - p.gateAt > 15) {
      launch(b, isle.along(g.s - 130, v1), isle.heading(g.s - 130, v2), 78);
      p.gateAt = this.now;
      p.safeTill = this.now + 1;
      this.news.push({ k: 'missed', id: p.id });
    }
  }

  // --- Bullets --------------------------------------------------------------------------------------------------

  private shoot(dt: number) {
    const t = this.eventTime;
    for (const b of this.bullets) {
      b.life -= dt;
      v1.copy(b.p);
      b.p.addScaledVector(b.v, dt);
      const len = b.v.length() * dt;
      v2.copy(b.v).normalize();
      if (!this.trial) for (const o of this.planes.values()) {
        if (o.dead || b.spent || o.id === b.by || this.now < o.safeTill) continue;
        // Closest the bullet's path comes to the plane.
        v3.copy(o.body.p).sub(v1);
        const along = Math.min(len, Math.max(0, v3.dot(v2)));
        if (v3.addScaledVector(v2, -along).lengthSq() > GUN.hitR * GUN.hitR) continue;
        const at = v1.clone().addScaledVector(v2, along);
        if (o.body.dodge > 0) {
          // Rolling planes shrug bullets off.
          this.news.push({ k: 'ping', id: o.id, by: b.by, p: at });
          b.v.addScaledVector(v3.normalize(), -900).multiplyScalar(0.5);
          b.mine = false;
          b.spent = true;
          b.life = Math.min(b.life, 0.3);
          break;
        }
        if (this.now < o.flareTill && Math.random() < FLARE.bullets) {
          // Gone after a flare.
          b.v.addScaledVector(v3.set(Math.random() - 0.5, -0.9, Math.random() - 0.5), 260);
          b.mine = false;
          b.spent = true;
          b.life = Math.min(b.life, 0.4);
          break;
        }
        b.life = 0;
        if (b.mine) this.tell(['h', o.id, b.by, GUN.dmg, 0]);
        break;
      }
      if (b.life <= 0) continue;
      for (const g of this.targets) {
        if (!alive(g, t) || this.popped.has(g.id)) continue;
        targetAt(g, t, v4);
        if (Math.abs(v4.x - b.p.x) > 20 || Math.abs(v4.z - b.p.z) > 20) continue;
        v3.copy(v4).sub(v1);
        const along = Math.min(len, Math.max(0, v3.dot(v2)));
        if (v3.addScaledVector(v2, -along).lengthSq() > (g.r + 0.7) ** 2) continue;
        b.life = 0;
        if (b.mine && !this.home(b.by)) this.tell(['p', b.by, g.id]);
        break;
      }
      const s = b.life > 0 ? this.isle.solid(b.p, this.clock) : 0;
      if (s) {
        b.life = 0;
        this.news.push({ k: 'dust', p: b.p.clone(), water: s === 1 });
      }
    }
    if (this.bullets.some((b) => b.life <= 0)) this.bullets = this.bullets.filter((b) => b.life > 0);
    // Flying through a balloon pops it too.
    if (this.targets.length && this.match.phase === 'live') for (const p of this.planes.values()) {
      if (p.dead || !this.isMine(p.id) || this.home(p.id)) continue;
      for (const g of this.targets) if (alive(g, t) && !this.popped.has(g.id) && targetAt(g, t, v4).distanceToSquared(p.body.p) < (g.r + 3.6) ** 2) this.tell(['p', p.id, g.id]);
    }
  }

  // --- Rockets --------------------------------------------------------------------------------------------------

  /**
   * Flies every rocket. Each computer does this for itself, and each looks after its own planes: if you rolled out of
   * the way on your screen, you rolled out of the way.
   */
  private chase(dt: number) {
    for (const k of this.rockets) {
      k.life -= dt;
      const o = this.planes.get(k.to);
      if (k.to && (!o || o.dead)) k.to = 0;
      else if (o) {
        const d = o.body.p.distanceTo(k.p);
        if (this.now < o.flareTill) {
          k.to = 0;
          k.lure = o.body.p.clone().addScaledVector(o.body.v, -0.15);
        } else if (o.body.dodge > 0 && d < ROCKET.shake) k.to = 0;
        else v1.copy(o.body.v).multiplyScalar(Math.min(1, d / ROCKET.speed) * 0.8).add(o.body.p);
      }
      if (k.lure) v1.copy(k.lure.addScaledVector(v2.set(0, -16, 0), dt));
      v3.copy(k.v).normalize();
      if (k.to || k.lure) {
        v1.sub(k.p).normalize();
        const a = v3.angleTo(v1);
        if (a > 1e-4) v3.lerp(v1, Math.min(1, ((k.lure ? 3 : 1) * ROCKET.turn * dt) / a)).normalize();
      }
      const speed = k.v.length();
      k.v.copy(v3).multiplyScalar(speed + (ROCKET.speed - speed) * Math.min(1, dt * 2.5));
      v1.copy(k.p);
      const len = k.v.length() * dt;
      k.p.addScaledVector(k.v, dt);
      for (const p of this.planes.values()) {
        if (p.dead || p.id === k.by || !this.isMine(p.id) || this.now < p.safeTill || p.body.dodge > 0) continue;
        v2.copy(p.body.p).sub(v1);
        const along = Math.min(len, Math.max(0, v2.dot(v3)));
        if (v2.addScaledVector(v3, -along).lengthSq() > ROCKET.hitR ** 2) continue;
        this.tell(['b', p.id, k.by, k.n]);
        break;
      }
      if (k.life <= 0 || (k.lure && k.lure.distanceToSquared(k.p) < 80) || this.isle.solid(k.p, this.clock)) this.burst(k);
      else if (this.targets.length) {
        const t = this.eventTime, up = (g: Target) => alive(g, t) && !this.popped.has(g.id);
        if (this.targets.some((g) => up(g) && targetAt(g, t, v4).distanceToSquared(k.p) < (g.r + 3) ** 2)) {
          this.burst(k);
          if (this.isMine(k.by)) for (const g of this.targets) if (up(g) && targetAt(g, t, v4).distanceTo(k.p) < g.r + ROCKET.blast) this.tell(['p', k.by, g.id]);
        }
      }
    }
    if (this.rockets.some((k) => k.life < -50)) this.rockets = this.rockets.filter((k) => k.life > -50);
  }

  private burst(k: Rocket) {
    if (k.life < -50) return;
    k.life = -99;
    this.news.push({ k: 'blast', p: k.p.clone(), by: k.by });
  }

  /** They've finished their trial: what they shoot now doesn't count. */
  private home(id: number): boolean {
    return this.trial && (this.planes.get(id)?.gate ?? 0) >= this.gatesToWin;
  }

  // --- What everyone hears about --------------------------------------------------------------------------------

  /** Something happened to one of mine: do it here, and tell the others. */
  private tell(e: Ev) {
    this.queue.push(e);
    this.happen(e);
  }

  private happen(e: Ev) {
    const p = this.planes.get(e[1]);
    if (!p) return;
    const pilot = this.pilot(p.id), host = this.link.host, live = this.match.phase === 'live';
    switch (e[0]) {
      case 'h':
        this.news.push({ k: 'hit', id: p.id, by: e[2], p: p.body.p.clone() });
        if (this.isMine(p.id)) this.hurt(p, e[3], e[2], 'shot');
        break;
      case 'r': {
        if (p.dead || this.trial || this.rockets.length > 40) break;
        const dir = fw.set(0, 0, -1).applyQuaternion(p.body.q);
        this.rockets.push({ n: e[3], by: p.id, to: e[2], p: p.body.p.clone().addScaledVector(dir, 5).add(v1.set(0, -1.2, 0).applyQuaternion(p.body.q)), v: p.body.v.clone().addScaledVector(dir, 45), life: ROCKET.life, lure: null });
        this.news.push({ k: 'rocket', id: p.id, to: e[2] });
        break;
      }
      case 'b': {
        // Whoever it hit says so.
        const k = this.rockets.find((x) => x.by === e[2] && x.n === e[3]);
        if (k) {
          k.p.copy(p.body.p);
          this.burst(k);
        } else this.news.push({ k: 'blast', p: p.body.p.clone(), by: e[2] });
        this.news.push({ k: 'hit', id: p.id, by: e[2], p: p.body.p.clone() });
        if (this.isMine(p.id)) {
          p.body.w.addScaledVector(v1.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5), 3);
          this.hurt(p, ROCKET.dmg, e[2], 'rocket');
        }
        break;
      }
      case 'l':
        if (p.dead || this.trial) break;
        p.flareTill = this.now + FLARE.time;
        this.news.push({ k: 'flare', id: p.id });
        break;
      case 'k': {
        if (p.dead) break;
        p.dead = true;
        p.firing = false;
        p.hp = 0;
        p.body.dodge = 0;
        p.flareTill = p.slipTill = 0;
        this.unhook(p);
        this.news.push({ k: 'down', id: p.id, by: e[2], how: HOWS[e[3]] ?? 'crash', p: p.body.p.clone(), v: p.body.v.clone() });
        if (host && pilot && live) {
          const by = this.pilot(e[2]);
          if (by) {
            by.kills++;
            if (this.event === 'fight') by.score++;
          }
          const killer = this.planes.get(e[2]);
          if (killer && this.isMine(killer.id)) killer.body.boost = 1;
          if (this.event === 'fight') {
            pilot.lives = Math.max(0, pilot.lives - 1);
            if (!pilot.lives) pilot.out = this.now;
          }
          this.matchAt = 0;
        } else if (e[2] === this.link.id && this.me) this.me.body.boost = 1;
        break;
      }
      case 'p': {
        const g = this.targets[e[2]];
        if (!g) break;
        if (this.trial) {
          // In a trial everyone has the whole set to themselves.
          if (host && pilot && live && !pilot.done) {
            pilot.bonus += WORTH[g.kind];
            this.matchAt = Math.min(this.matchAt, this.wall() + 0.2);
          }
          if (!this.isMine(p.id)) break;
        }
        if (this.popped.has(g.id)) break;
        this.popped.add(g.id);
        this.news.push({ k: 'pop', target: g, by: p.id, p: targetAt(g, this.eventTime, new Vector3()) });
        if (this.isMine(p.id)) p.body.boost = Math.min(1, p.body.boost + BOOST.pop);
        if (host && pilot && live && !this.trial) {
          pilot.score += WORTH[g.kind];
          pilot.at = this.now;
          this.matchAt = Math.min(this.matchAt, this.wall() + 0.2);
        }
        break;
      }
      case 'g':
        p.gate = e[2];
        this.news.push({ k: 'gate', id: p.id, n: e[2], ring: !!e[3] });
        if (host && pilot && live) {
          pilot.score = e[2];
          pilot.at = this.now;
        }
        break;
      case 'f':
        this.news.push({ k: 'finish', id: p.id, t: e[2] });
        if (host && pilot && live && !pilot.done) {
          pilot.done = e[2];
          this.matchAt = 0;
        }
        break;
      case 'x': {
        const o = this.planes.get(e[2]);
        if (!o) break;
        this.unhook(p);
        p.hookTo = o.id;
        p.hookTill = this.now + HOOK.time;
        o.hookedBy = p.id;
        this.news.push({ k: 'hook', id: p.id, to: o.id });
        break;
      }
      case 'y':
        if (p.hookTo) {
          this.news.push({ k: 'unhook', id: p.id, to: p.hookTo, cut: !!e[2] });
          const o = this.planes.get(p.hookTo);
          if (o?.hookedBy === p.id) o.hookedBy = 0;
          p.hookTo = 0;
        }
        break;
    }
  }

  /** Every rope to or from a plane is gone. */
  private unhook(p: Plane) {
    for (const o of this.planes.values()) {
      if (o.hookTo === p.id) o.hookTo = 0;
      if (o.hookedBy === p.id) o.hookedBy = 0;
    }
    p.hookTo = p.hookedBy = 0;
  }

  // --- Everyone else's planes -----------------------------------------------------------------------------------

  /** Where their plane must be by now, given where it was and how it was turning. */
  private guess(p: Plane, out: Vector3): number {
    const n = p.net, age = Math.min(0.45, Math.max(0, this.now - n.at));
    out.copy(n.p).addScaledVector(n.v, age);
    out.addScaledVector(v4.crossVectors(n.w, n.v), age * age * 0.5);
    return age;
  }

  private flyTheirs(p: Plane, dt: number) {
    const b = p.body, n = p.net;
    b.dodge = Math.max(0, b.dodge - dt);
    if (p.dead || !n.got) return;
    const age = this.guess(p, v1);
    p.err.multiplyScalar(Math.exp(-7 * dt));
    b.p.copy(v1).add(p.err);
    b.v.copy(n.v).addScaledVector(v2.crossVectors(n.w, n.v), age);
    fw.set(0, 0, -1).applyQuaternion(n.q);
    v2.copy(n.w).addScaledVector(fw, n.roll);
    const a = v2.length();
    q1.copy(n.q);
    if (a > 1e-4) q1.premultiply(b.q.clone().setFromAxisAngle(v2.divideScalar(a), a * age));
    b.q.slerp(q1, 1 - Math.exp(-20 * dt));
    b.w.copy(n.w);
    b.load = Math.min(1, n.w.length() / FLY.turn);
    p.heat = 0;
    if (p.firing && this.now >= p.nextShot && this.match.phase === 'live') {
      p.nextShot = Math.max(p.nextShot + GUN.every, this.now);
      this.fireAlong(p, v1.set(0, 0, -1).applyQuaternion(b.q), false);
    }
  }

  private snap(p: Plane): Snap {
    const b = p.body, r = Math.round, dead = p.dead;
    const flags = (p.firing ? F.fire : 0) | (b.boosting ? F.boost : 0) | (b.braking ? F.brake : 0) | (b.dodge ? (b.dodgeDir > 0 ? F.dodgeR : F.dodgeL) : 0) | (dead ? F.dead : 0) | (this.now < p.safeTill ? F.safe : 0);
    return [
      p.id, r(b.p.x * 50), r(b.p.y * 50), r(b.p.z * 50), r(b.q.x * 2000), r(b.q.y * 2000), r(b.q.z * 2000), r(b.q.w * 2000), r(b.v.x * 10), r(b.v.y * 10), r(b.v.z * 10),
      r(b.w.x * 100), r(b.w.y * 100), r(b.w.z * 100), r(b.rollRate * 50), flags, Math.ceil(p.hp), p.gate,
    ];
  }

  private unsnap(s: Snap, at: number) {
    if (!Array.isArray(s) || s.length < 18 || s.some((x) => typeof x !== 'number' || !Number.isFinite(x))) return;
    const p = this.planes.get(s[0]);
    if (!p || this.isMine(p.id) || at < p.net.at) return;
    const n = p.net, b = p.body, flags = s[15], dead = !!(flags & F.dead);
    n.p.set(s[1], s[2], s[3]).divideScalar(50);
    n.q.set(s[4], s[5], s[6], s[7]).normalize();
    n.v.set(s[8], s[9], s[10]).divideScalar(10);
    n.w.set(s[11], s[12], s[13]).divideScalar(100);
    n.roll = s[14] / 50;
    n.at = at;
    if (this.flying) {
      this.guess(p, v1);
      p.err.copy(b.p).sub(v1);
      if (!n.got || p.err.length() > 70 || (p.dead && !dead)) {
        p.err.set(0, 0, 0);
        b.q.copy(n.q);
        b.p.copy(v1);
      }
    }
    n.got = true;
    if (p.dead && !dead && !this.pilot(p.id)?.out) {
      p.dead = false;
      this.news.push({ k: 'spawn', id: p.id });
    }
    p.firing = !dead && !!(flags & F.fire);
    b.boosting = !!(flags & F.boost);
    b.braking = !!(flags & F.brake);
    const dodge = flags & (F.dodgeL | F.dodgeR);
    if (dodge && !b.dodge) {
      b.dodge = DODGE.time;
      b.dodgeDir = dodge === F.dodgeR ? 1 : -1;
      p.slipTill = this.now + DODGE.slip;
      this.news.push({ k: 'dodge', id: p.id });
    }
    p.safeTill = flags & F.safe ? this.now + 0.3 : 0;
    if (s[16] < p.hp) p.hurtAt = this.now;
    p.hp = s[16];
    p.gate = Math.max(p.gate, s[17]);
  }

  // --- Talking --------------------------------------------------------------------------------------------------

  private talk() {
    const t = this.wall();
    if (this.link.host !== this.wasHost) {
      this.wasHost = this.link.host;
      // The old host left and it's my turn: carry on from what I know.
      if (this.link.host) {
        this.synced = true;
        this.endAt = 0;
        this.matchAt = 0;
        this.roster();
      }
      this.bestTrip = 1e9;
    }
    if (!this.link.host && t >= this.askAt) {
      this.askAt = t + (this.bestTrip > 1e8 ? 0.4 : 3);
      this.bestTrip *= 1.25;
      this.link.send({ t: 'c', a: t } satisfies Wire, this.link.hostId);
    }
    if (this.link.host && t >= this.matchAt) {
      this.matchAt = t + 1;
      this.link.send({ t: 'm', c: this.now, m: this.match } satisfies Wire);
    }
    if (t < this.sendAt || this.link.members.length < 2) {
      if (this.link.members.length < 2) this.queue.length = 0;
      return;
    }
    this.sendAt = Math.max(this.sendAt + 1 / RATE, t);
    if (!this.flying && !this.queue.length) return;
    const a: Snap[] = [];
    for (const p of this.planes.values()) if (this.isMine(p.id)) a.push(this.snap(p));
    const msg: Wire = { t: 's', c: Math.round(this.now * 1000) / 1000, a };
    if (this.queue.length) msg.e = this.queue.splice(0, 60);
    this.link.send(msg);
  }

  /** A message from the room. It came from a stranger's computer: believe only what makes sense. */
  receive(from: number, data: unknown) {
    const w = data as Wire;
    if (!w || typeof w !== 'object') return;
    if (w.t === 's') {
      if (!Array.isArray(w.a) || typeof w.c !== 'number') return;
      const boss = from === this.link.hostId;
      for (const s of w.a) if (Array.isArray(s) && (s[0] === from || (boss && s[0] < 0))) this.unsnap(s, w.c);
      if (Array.isArray(w.e)) for (const e of w.e) if (Array.isArray(e) && e.slice(1).every((x) => typeof x === 'number')) {
        // People speak for their own plane (and the host for the computers'): who shot, who crashed, who popped what.
        const who = e[0] === 'h' ? e[2] : e[1];
        if (e[0] === 'y' || who === from || (boss && who < 0)) this.happen(e);
      }
    } else if (w.t === 'm' && from === this.link.hostId && !this.link.host) {
      if (!w.m || !Array.isArray(w.m.pilots) || !EVENTS[w.m.ev] || !MODES.some((x) => x.id === w.m.mode) || !Number.isFinite(w.m.seed) || !Number.isFinite(w.c)) return;
      if (!this.synced) {
        this.synced = true;
        this.offset = w.c - this.wall();
        this.now = w.c;
      }
      this.take(w.m);
    } else if (w.t === 'me' && this.link.host) {
      const p = this.pilot(from);
      if (p && PLANES[w.plane] && this.match.phase === 'lobby') {
        p.plane = w.plane;
        this.matchAt = 0;
      }
    } else if (w.t === 'c' && this.link.host) this.link.send({ t: 'C', a: w.a, b: this.wall() + this.offset } satisfies Wire, from);
    else if (w.t === 'C' && from === this.link.hostId) {
      const t = this.wall(), trip = t - w.a;
      if (trip >= 0 && trip < this.bestTrip) {
        this.bestTrip = trip;
        const to = w.b + trip / 2 - t;
        // Small corrections are eased in so nothing jumps.
        this.offset = Math.abs(to - this.offset) > 0.12 ? to : this.offset + (to - this.offset) * 0.5;
      }
    }
  }

  /** The host's word on the match. */
  private take(m: Match) {
    const was = this.match;
    this.match = m;
    if (m.seed !== this.isle.seed) this.isle = new Island(m.seed);
    const fresh = m.n !== was.n || m.phase !== was.phase || m.ev !== was.ev;
    if (m.phase === 'live' && fresh) this.begin();
    else if (m.phase === 'live' || m.phase === 'board') this.fit();
    const mine = this.pilot(this.link.id);
    if (mine && m.phase === 'lobby' && mine.plane !== this.myPlane) {
      if (fresh || !was.pilots.some((p) => p.id === this.link.id)) this.link.send({ t: 'me', plane: this.myPlane } satisfies Wire, this.link.hostId);
    }
    if (fresh) this.news.push({ k: 'match' });
  }

  /** Planes for exactly the pilots in the match. */
  private fit() {
    for (const p of this.match.pilots) if (!this.planes.has(p.id)) {
      const plane = this.addPlane(p);
      if (this.isMine(p.id) && !p.out) {
        plane.dead = true;
        plane.backAt = this.now + 1;
      }
    }
    for (const [id, p] of this.planes) if (!this.pilot(id)) {
      this.unhook(p);
      this.planes.delete(id);
    }
  }

  // --- The host -------------------------------------------------------------------------------------------------

  /** Picks your plane (in the lobby). */
  pick(plane: number) {
    this.myPlane = plane;
    const p = this.myPilot;
    if (p) p.plane = plane;
    if (this.link.host) this.matchAt = 0;
    else this.link.send({ t: 'me', plane } satisfies Wire, this.link.hostId);
  }

  /** Host: how many planes in the sky. */
  resize(size: number) {
    if (!this.link.host || this.match.phase !== 'lobby') return;
    this.match.size = Math.min(MAX_PILOTS, Math.max(2, this.link.members.length, size));
    this.roster();
  }

  /** Host: what to play, and on which map (-1: one nobody's seen before, except in trials). */
  choose(mode: Mode, map = 0) {
    const m = this.match;
    if (!this.link.host || m.phase !== 'lobby') return;
    m.mode = mode;
    const seed = (MAPS[map] ?? (isTrial(mode) ? MAPS[0] : null))?.seed ?? (mapOf(m.seed) ? this.unseen() : m.seed);
    if (seed !== m.seed) {
      m.seed = seed;
      this.isle = new Island(seed);
      this.turn();
    }
    this.roster();
  }

  /** A new island's number. */
  private unseen(): number {
    return 1000 + Math.floor(rng(this.match.seed ^ Math.floor(this.now * 1000))() * 1e9);
  }

  /** The room's people changed. */
  members() {
    if (this.link.host && this.wasHost) this.roster();
  }

  private roster() {
    const m = this.match, people = this.link.members;
    const lobby = m.phase === 'lobby';
    m.pilots = m.pilots.filter((p) => p.bot || people.some((x) => x.id === p.id));
    for (const x of people) {
      const had = this.pilot(x.id);
      if (had) had.name = x.name;
      else {
        if (lobby || m.pilots.length >= MAX_PILOTS) {
          const bot = m.pilots.findIndex((p) => p.bot);
          if (bot >= 0 && m.pilots.length >= m.size) m.pilots.splice(bot, 1);
        }
        const p = newPilot(x.id, x.name, false, x.id === this.link.id ? this.myPlane : Math.abs(x.id) % PLANES.length, freeHue(m.pilots.map((o) => o.hue)));
        if (!lobby) {
          // Late, but welcome: in with as many planes as the worst-off. The dogfight you can only watch.
          const left = m.pilots.filter((o) => !o.out).map((o) => o.lives);
          p.lives = Math.max(1, Math.min(LIVES, ...left));
          if (this.event === 'fight' || this.trial || m.phase === 'podium') {
            p.lives = 0;
            p.out = 1;
          }
        }
        m.pilots.push(p);
      }
    }
    if (lobby) {
      // Trials are for people: no computer pilots.
      const want = this.trial ? people.length : Math.max(2, people.length, Math.min(MAX_PILOTS, m.size));
      while (m.pilots.length > want) {
        const bot = m.pilots.map((p) => p.bot).lastIndexOf(true);
        if (bot < 0) break;
        m.pilots.splice(bot, 1);
      }
      for (let i = 0; m.pilots.length < want; i++) {
        const id = -1 - i;
        if (this.pilot(id)) continue;
        m.pilots.push(newPilot(id, botName(m.seed, i), true, Math.floor(rng(m.seed + i * 31)() * PLANES.length), freeHue(m.pilots.map((o) => o.hue))));
      }
      m.pilots.sort((a, b) => Number(a.bot) - Number(b.bot));
    } else this.fit();
    this.matchAt = 0;
  }

  /** Off you go. In a trial, also how you start again, from the middle of a run or from the results. */
  start() {
    const m = this.match;
    if (!this.link.host || (m.phase !== 'lobby' && !this.trial)) return;
    for (const p of m.pilots) Object.assign(p, newPilot(p.id, p.name, p.bot, p.plane, p.hue));
    m.n++;
    m.winner = 0;
    this.play(m.mode === 'arena' ? 2 : 0);
  }

  private play(ev: number) {
    const m = this.match;
    m.ev = ev;
    m.phase = 'live';
    m.at = this.now + this.intro;
    for (const p of m.pilots) {
      p.score = p.done = p.at = p.bonus = 0;
      p.lost = false;
    }
    this.endAt = 0;
    this.begin();
    this.turn();
  }

  private turn() {
    this.matchAt = 0;
    this.news.push({ k: 'match' });
  }

  private referee() {
    const m = this.match, t = this.eventTime, ps = m.pilots;
    if (m.phase === 'live' && t > 0) {
      const ev = this.event, trial = this.trial;
      let over = t > (trial ? TRIAL.cap : EVENTS[m.ev].cap);
      // The course ends as soon as every safe spot is taken: the rest have already lost.
      if (trial) over ||= ps.every((p) => p.done || p.out);
      else if (ev === 'course') over ||= ps.filter((p) => p.done).length >= safeSpots(ps.length);
      if (ev === 'fight') over ||= ps.filter((p) => !p.out).length <= 1;
      if (!over) this.endAt = 0;
      else if (!this.endAt) this.endAt = this.now + (ev === 'range' ? 0 : trial ? 1.6 : 2.6);
      if (!this.endAt || this.now < this.endAt) return;
      m.at = this.now;
      if (ev === 'fight') {
        m.winner = ranking(ps, 'fight')[0]?.id ?? 0;
        m.phase = 'podium';
      } else {
        if (!trial) takePlanes(ps, ev);
        m.phase = 'board';
      }
      this.turn();
    } else if (m.phase === 'board' && t > BOARD && !this.trial) this.play(m.ev + 1);
    else if (m.phase === 'podium' && t > PODIUM) this.toLobby();
  }

  /** Host: back to the deck, with a new island for next time (unless this one was picked). */
  toLobby() {
    const m = this.match;
    if (!this.link.host) return;
    m.phase = 'lobby';
    m.at = this.now;
    if (!mapOf(m.seed)) {
      m.seed = this.unseen();
      this.isle = new Island(m.seed);
    }
    this.planes.clear();
    this.bullets = [];
    this.rockets = [];
    this.roster();
    this.turn();
  }
}
