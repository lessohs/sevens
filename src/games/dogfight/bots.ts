// The computer pilots. They hold the same controls you do and fly the same planes; they just aren't very bright.

import { Vector3 } from 'three';
import type { Core, Plane } from './core.ts';
import { idle, type Controls } from './flight.ts';
import { HP, rng, ROCKET, stormRadius } from './rules.ts';
import { alive, targetAt, WORTH, type Target } from './targets.ts';

const goal = new Vector3(), tmp = new Vector3(), flat = new Vector3(), ahead = new Vector3(), n = new Vector3();
const UP = new Vector3(0, 1, 0);

export class Brain {
  readonly c: Controls = idle();
  /** 0 hopeless .. 1 ace. */
  readonly skill: number;
  private r: () => number;
  private lane = 0;
  private laneTo = 0;
  private prey = 0;
  private preyTill = 0;
  private target: Target | null = null;
  private hint = -1;
  private mood = 0;
  /** Crashed a moment ago: goes steady for a bit. */
  private shy = 0;

  constructor(id: number, seed: number) {
    this.r = rng(seed ^ (id * 7919));
    this.skill = 0.2 + this.r() * 0.75;
    this.mood = this.r() * 100;
  }

  think(core: Core, me: Plane, dt: number): Controls {
    const c = this.c, t = core.now, b = me.body;
    c.fire = c.boost = c.hook = c.zoom = c.flare = false;
    c.dodge = 0;
    c.tip = 0;
    c.thr = 1;
    const ev = core.event;
    if (ev === 'course') this.race(core, me);
    else if (ev === 'range') this.pop(core, me, t);
    else this.hunt(core, me, t);
    if (ev !== 'course') this.keepClear(core, me);
    // Hands aren't perfect: the aim drifts about, more for the hopeless.
    const wob = (1 - this.skill) * (ev === 'course' ? 0.02 : 0.035);
    goal.x += Math.sin(t * 1.7 + this.mood) * wob;
    goal.y += Math.sin(t * 2.3 + this.mood * 2) * wob;
    goal.z += Math.cos(t * 1.9 + this.mood * 3) * wob;
    goal.normalize();
    c.aim.lerp(goal, 1 - Math.exp(-(5 + this.skill * 7) * dt)).normalize();
    c.up.copy(UP);
    // Shot at? The good ones roll out of it.
    if (t - me.hurtAt < 0.4 && !b.dodge && this.r() < this.skill * 2.4 * dt) c.dodge = this.r() < 0.5 ? 1 : -1;
    // A rocket on the way: flares if there are any, or a roll at the last moment. Not everyone's awake.
    const k = core.chasing(me), far = k ? k.p.distanceTo(b.p) : 1e9;
    if (far < 260 && !me.flareWait && this.r() < (0.25 + this.skill) * 1.1 * dt) c.flare = true;
    else if (far < 60 && !b.dodge && this.r() < this.skill * 5 * dt) c.dodge = this.r() < 0.5 ? 1 : -1;
    else if (me.hp < HP.max * 0.4 && t - me.hurtAt < 0.4 && !me.flareWait && this.r() < this.skill * 1.2 * dt) c.flare = true;
    if (me.hookedBy && this.r() < (0.3 + this.skill) * 1.4 * dt) c.dodge = 1;
    return c;
  }

  private race(core: Core, me: Plane) {
    const isle = core.isle, b = me.body, c = this.c, L = isle.length;
    if (this.r() < 0.004) this.laneTo = (this.r() - 0.5) * 13;
    const at = isle.nearest(b.p.x, b.p.z, this.hint);
    if (Math.abs(at.d) > 90) this.hint = -1;
    else this.hint = at.s;
    const speed = b.v.length();
    // Anything on the line ahead that wants a steady hand?
    let steady = false;
    if (core.now < me.safeTill && core.eventTime > 6) this.shy = core.now + 6;
    for (const p of isle.props) {
      if (p.kind !== 'needle' && p.kind !== 'hangar') continue;
      const d = tmp.copy(p.p).sub(b.p).setY(0);
      const fore = d.dot(flat.copy(b.v).setY(0).normalize());
      if (d.length() > 260 || fore < -14) continue;
      steady = true;
      if (p.kind === 'needle' && fore < 62) c.tip = 1;
    }
    this.lane += ((steady ? 0 : this.laneTo) - this.lane) * 0.03;
    const look = 34 + speed * (steady ? 0.36 : 0.42);
    isle.along(at.s + look, goal);
    isle.heading(at.s + look, tmp);
    goal.x -= tmp.z * this.lane;
    goal.z += tmp.x * this.lane;
    goal.sub(b.p).normalize();
    // The plane slides after its nose turns: point a little past the mark to stop it swinging wide.
    goal.addScaledVector(tmp.copy(goal).addScaledVector(b.v, -1 / speed), steady ? 0.8 : 0.35).normalize();
    // Corners: ease off if the course bends away soon.
    const bend = isle.heading(at.s + 60 + speed * 0.7, ahead).angleTo(isle.heading(at.s + 10, flat));
    c.thr = bend > 0.95 ? -1 : bend > 0.55 || (this.skill < 0.4 && Math.sin(core.now * 0.5 + this.mood) > 0.2) ? 0 : 1;
    if (core.now < this.shy) c.thr = 0;
    c.boost = !steady && core.now > this.shy && bend < 0.3 && b.boost > 0.45 - this.skill * 0.3 && at.s < L * 0.98;
    // A friend in front is a target in front.
    const foe = core.inSights(me, 300, 0.07);
    c.fire = !!foe && Math.sin(core.now * 0.9 + this.mood) > 0.35 - this.skill * 0.3 && core.eventTime > 9;
    if (foe && !steady && this.r() < 0.0016) c.hook = true;
  }

  private pop(core: Core, me: Plane, t: number) {
    const b = me.body, c = this.c, now = core.eventTime;
    const g = this.target;
    if (!g || !alive(g, now + 0.5) || core.popped.has(g.id) || this.r() < 0.003) {
      let best = 1e9;
      this.target = null;
      for (const k of core.targets) {
        if (!alive(k, now + 1) || core.popped.has(k.id)) continue;
        targetAt(k, now, tmp).sub(b.p);
        const d = tmp.length(), off = tmp.angleTo(ahead.copy(b.v));
        if (k.kind === 'goose' && this.skill < 0.5) continue;
        const cost = d * (1 + off * 1.3) * (1 + this.r() * 0.5) - WORTH[k.kind] * 25;
        if (d > 55 && cost < best) {
          best = cost;
          this.target = k;
        }
      }
    }
    if (!this.target) {
      goal.set(-b.p.x, 90 - b.p.y, -b.p.z).normalize();
      return;
    }
    targetAt(this.target, now, goal).sub(b.p);
    const d = goal.length();
    goal.normalize();
    if (d < 40) this.target = null;
    const off = goal.angleTo(tmp.set(0, 0, -1).applyQuaternion(b.q));
    c.thr = off > 0.9 ? -1 : 0;
    c.fire = off < 0.1 && d < 260 + this.skill * 160 && Math.sin(t * 3 + this.mood) > -0.3 - this.skill * 0.7;
  }

  private hunt(core: Core, me: Plane, t: number) {
    const b = me.body, c = this.c;
    let foe = core.planes.get(this.prey);
    if (!foe || foe.dead || t > this.preyTill) {
      let best = 1e9;
      foe = undefined;
      for (const o of core.planes.values()) {
        if (o === me || o.dead) continue;
        tmp.copy(o.body.p).sub(b.p);
        // Spread the love: whoever already has a tail is less interesting.
        let crowd = 0;
        for (const k of core.brains.values()) if (k !== this && k.prey === o.id) crowd++;
        const cost = tmp.length() * (1 + tmp.angleTo(b.v) * 0.7) * (1 + crowd * 0.45) * (0.7 + this.r() * 0.6);
        if (cost < best) {
          best = cost;
          foe = o;
        }
      }
      this.prey = foe?.id ?? 0;
      this.preyTill = t + 5 + this.r() * 8;
    }
    if (!foe) {
      goal.set(-b.p.x, 160 - b.p.y, -b.p.z).normalize();
      return;
    }
    core.lead(me, foe, goal).sub(b.p);
    const d = goal.length();
    goal.normalize();
    const off = goal.angleTo(tmp.set(0, 0, -1).applyQuaternion(b.q));
    c.fire = off < 0.08 + this.skill * 0.06 && d < 340 + this.skill * 150 && Math.sin(t * 1.3 + this.mood) > -0.35 - this.skill * 0.7;
    c.thr = off > 0.8 && d < 420 ? -1 : d < 70 ? -1 : d < 130 && this.skill > 0.5 ? 0 : 1;
    c.boost = (d > 380 && off < 0.4) || (t - me.hurtAt < 1.2 && b.boost > 0.3);
    // About to ram: flinch (mostly).
    if (d < 46 && off < 0.5 && this.skill > 0.35) goal.addScaledVector(UP, 0.9).normalize();
    if (off < 0.3 && d > 90 && d < 210 && this.r() < 0.004) c.hook = true;
    if (!me.rocketWait && off < ROCKET.cone * 0.7 && d > 130 && d < 480 && this.r() < 0.003 + this.skill * 0.006) c.hook = c.zoom = true;
    // Someone on your tail: keep moving.
    if (t - me.hurtAt < 1.5) goal.addScaledVector(flat.crossVectors(tmp, UP), Math.sin(t * 2.2 + this.mood) * 0.9).normalize();
  }

  /** Look a couple of seconds down the road, and don't be there if it's rock. */
  private keepClear(core: Core, me: Plane) {
    const b = me.body, isle = core.isle;
    for (const k of [0.5, 1.1, 1.8, 2.6]) {
      ahead.copy(b.p).addScaledVector(b.v, k);
      const g = Math.max(0, isle.ground(ahead.x, ahead.z)), room = ahead.y - g;
      if (room < 24) {
        isle.slope(ahead.x, ahead.z, n);
        goal.addScaledVector(UP, 1.5).addScaledVector(n, 0.8).normalize();
        this.c.fire = this.c.fire && k > 1.5;
        this.c.thr = k < 0.8 ? 1 : this.c.thr;
        break;
      }
    }
    for (const p of isle.props) {
      if (tmp.copy(p.p).sub(b.p).setY(0).length() > 190 || b.p.y > 150) continue;
      goal.addScaledVector(UP, 0.7).normalize();
      break;
    }
    if (core.event !== 'fight') return;
    const R = stormRadius(core.eventTime + 4), d = Math.hypot(b.p.x, b.p.z);
    if (d > R - 90) goal.add(tmp.set(-b.p.x, 0, -b.p.z).normalize().multiplyScalar(Math.min(4, (d - R + 90) / 40))).normalize();
  }
}
