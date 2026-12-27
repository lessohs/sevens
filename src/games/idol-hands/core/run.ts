// One runner on the path: the Temple Run rules. You never stop running. Lean, jump, slide, take the corners. Trip once
// and the hands close in; trip again while they're on you and you're caught. Hit something solid or miss the stone and
// that's it. No drawing, no sound, no network in here: it moves the runner and says what happened (`events`).

import { G, type Ob, type Relic, solid, VJ } from './course.ts';
import { clamp, damp } from './rng.ts';
import { type Alt, HALF, type Seg, speedAt, type Track, type Turn } from './track.ts';

export const RULE = {
  /** How long the hands stay on your heels after a trip. */
  near: 7,
  /** ...and at the start, when they've just woken up (a trip then never catches you). */
  open: 3.2,
  slide: 0.72,
  /** Coins that fill the bar for ZOOMIES, how long it lasts, and how much faster it is. */
  meter: 60,
  boost: 4.2,
  boostSpeed: 1.6,
  /** How long each relic lasts. */
  magnet: 9,
  sheet: 6,
  chicken: 5,
  shroom: 6.5,
  jackpot: 50,
  /** Nothing hurts for this long after you're saved, brought back, or a power runs out. */
  grace: 1.3,
  /** Side to side: keys, and the fastest anyone can shift. */
  steer: 8.4,
  shift: 12,
  hitCool: 0.5,
} as const;

/** Your half-width against stone, and how near the edge of the path you can get. */
const BODY = 0.32;
export const REACH = HALF - 0.5;

export type Why = 'fall' | 'edge' | 'wall' | 'block' | 'log' | 'fire' | 'caught';
export type Trip = 'root' | 'rubble' | 'block' | 'door' | 'ledge' | 'peel' | 'idol';

export type Event =
  | { t: 'jump' }
  | { t: 'land'; hard: boolean }
  | { t: 'slide' }
  | { t: 'turn'; dir: -1 | 1 }
  | { t: 'trip'; why: Trip }
  | { t: 'lost'; why: Why }
  | { t: 'coin'; id: number; v: 1 | 2 | 3; i: number; alt: Alt }
  | { t: 'relic'; kind: Relic; kept: boolean; i: number; alt: Alt }
  | { t: 'use'; kind: Relic }
  | { t: 'over'; kind: Relic | 'boost' }
  | { t: 'boost' }
  | { t: 'swing' }
  | { t: 'smash'; i: number; alt: Alt; id: number; kind: Ob['kind'] }
  | { t: 'gate'; n: number }
  | { t: 'full' };

/** What the player's doing this instant. */
export interface Keys {
  left: boolean;
  right: boolean;
  /** How far the mouse leaned this step, in metres. */
  lean: number;
  /** Went down this step: A or D, W, S, Shift, Q, the left mouse button. */
  turn: -1 | 0 | 1;
  jump: boolean;
  slide: boolean;
  boost: boolean;
  use: boolean;
  hit: boolean;
}
export const noKeys = (): Keys => ({ left: false, right: false, lean: 0, turn: 0, jump: false, slide: false, boost: false, use: false, hit: false });

export const brokenKey = (i: number, alt: number, id: number) => i * 1000 + alt * 500 + id;

export class Runner {
  i = 0;
  alt: Alt = 0;
  s = 8;
  x = 0;
  /** Where you're leaning to. */
  tx = 0;
  /** Above the stone, and how fast you're rising. */
  y = 0;
  vy = 0;
  v = 0;
  up = false;
  /** Shoved sideways: metres a second, dying away. */
  push = 0;
  mode: 'run' | 'lost' | 'ghost' = 'run';
  why: Why | null = null;
  lostT = 0;
  slideT = 0;
  tripT = 0;
  hitT = 0;
  hitCool = 0;
  nearT: number = RULE.open;
  /** Still in the opening seconds. */
  opening = true;
  /** Powers and grace, in seconds left. */
  boostT = 0;
  magnetT = 0;
  sheetT = 0;
  chickenT = 0;
  shroomT = 0;
  graceT = 0;
  item: Relic | null = null;
  meter = 0;
  coins = 0;
  dist = 0;
  score = 0;
  mult = 10;
  /** A coin is worth this many (carrying the idol: two). */
  coinWorth = 1;
  /** For the end screen and objectives. */
  tally = { jumps: 0, slides: 0, trips: 0, smashes: 0, relics: 0, turns: 0, boosts: 0, gates: 0 };
  events: Event[] = [];
  /** The corner you've already chosen. */
  want: -1 | 0 | 1 = 0;
  private jumpBuf = 0;
  private slideBuf = 0;
  private off = 0;
  private landSlide = false;
  private leapt = false;
  private taken = new Set<number>();
  private seen = new Set<number>();

  constructor(
    readonly track: Track,
    /** Things already smashed, by anyone (`brokenKey`). */
    readonly broken: Set<number> = new Set(),
  ) {}

  get seg(): Seg {
    return this.track.seg(this.i, this.alt);
  }
  /** Metres from the start. */
  get S() {
    return this.seg.s0 + this.s;
  }
  get alive() {
    return this.mode === 'run';
  }
  get sliding() {
    return this.slideT > 0;
  }
  /** Held up over nothing, and passing through everything. */
  get spooky() {
    return this.sheetT > 0 || this.boostT > 0 || this.chickenT > 0 || this.graceT > 0;
  }
  hasCoin(i: number, alt: number, id: number) {
    return this.taken.has(brokenKey(i, alt, id));
  }

  private say(e: Event) {
    this.events.push(e);
  }

  step(dt: number, k: Keys, pace = 1) {
    if (this.mode === 'ghost') return;
    if (this.mode === 'lost') return this.fallen(dt);
    for (const t of ['tripT', 'hitT', 'hitCool', 'graceT', 'magnetT', 'slideT', 'jumpBuf', 'slideBuf'] as const) this[t] = Math.max(0, this[t] - dt);
    if (this.nearT > 0 && !(this.nearT = Math.max(0, this.nearT - dt))) this.opening = false;
    for (const [t, kind] of [['boostT', 'boost'], ['sheetT', 'sheet'], ['chickenT', 'chicken'], ['shroomT', 'shroom']] as const) {
      if (this[t] <= 0) continue;
      this[t] = Math.max(0, this[t] - dt);
      if (!this[t]) {
        this.graceT = Math.max(this.graceT, RULE.grace);
        if (kind === 'chicken') this.up = true;
        this.say({ t: 'over', kind });
      }
    }

    // Speed: the path's own, slower for a moment after a trip.
    const want = speedAt(this.S) * pace * (this.boostT > 0 ? RULE.boostSpeed : 1) * (1 - 0.42 * clamp(this.tripT / 0.8, 0, 1));
    this.v = damp(this.v, want, this.v < 6 ? 2.6 : 5, dt);

    this.buttons(k);
    this.steer(dt, k);
    const from = this.s;
    this.s += this.v * dt;
    this.corner(k);
    if (this.mode !== 'run') return;
    this.fly(dt);
    if (this.mode !== 'run') return;
    if (this.i === this.seg.i && this.s >= from) this.meet(from);
    if (this.mode !== 'run') return;
    this.collect();
    const g = this.seg;
    if (g.gate > 0 && this.s >= g.gate && !this.seen.has(g.shrine)) {
      this.seen.add(g.shrine);
      this.tally.gates++;
      this.say({ t: 'gate', n: g.shrine });
    }
    if (this.S > this.dist) {
      this.score += (this.S - this.dist) * this.mult;
      this.dist = this.S;
    }
  }

  private buttons(k: Keys) {
    if (k.jump) this.jumpBuf = 0.15;
    if (k.slide) this.slideBuf = 0.15;
    if (k.boost && this.meter >= 1 && this.boostT <= 0) {
      this.meter = 0;
      this.boostT = RULE.boost;
      this.slideT = 0;
      this.tally.boosts++;
      this.say({ t: 'boost' });
    }
    if (k.use && this.item) {
      const kind = this.item;
      this.item = null;
      if (kind === 'magnet') this.magnetT = RULE.magnet;
      if (kind === 'sheet') this.sheetT = RULE.sheet;
      if (kind === 'shroom') this.shroomT = RULE.shroom;
      if (kind === 'chicken') {
        this.chickenT = RULE.chicken;
        this.slideT = 0;
        this.up = true;
      }
      // The hands slip on it.
      if (kind === 'banana') this.nearT = 0;
      this.say({ t: 'use', kind });
    }
    if (k.hit && this.hitCool <= 0) {
      this.hitT = 0.3;
      this.hitCool = RULE.hitCool;
      this.say({ t: 'swing' });
    }
    if (this.chickenT > 0) return;
    if (this.jumpBuf > 0 && (!this.up || (this.off > 0 && this.off < 0.1))) {
      this.jumpBuf = 0;
      this.slideT = 0;
      this.up = true;
      this.off = 1;
      this.leapt = true;
      this.vy = VJ;
      this.y = Math.max(0, this.y);
      this.landSlide = false;
      this.tally.jumps++;
      this.say({ t: 'jump' });
    } else if (this.slideBuf > 0) {
      this.slideBuf = 0;
      if (this.up) {
        this.vy = Math.min(this.vy, -13);
        this.landSlide = true;
      } else this.slide();
    }
  }

  private slide() {
    if (this.slideT <= 0.25) {
      this.tally.slides++;
      this.say({ t: 'slide' });
    }
    this.slideT = RULE.slide;
  }

  private steer(dt: number, k: Keys) {
    const dir = +k.right - +k.left;
    if (dir) {
      // Turning back the other way answers at once.
      if ((this.tx - this.x) * dir < 0) this.tx = this.x;
      this.tx += dir * RULE.steer * dt;
    }
    this.tx += k.lean + this.push * dt;
    this.tx = clamp(this.tx, -REACH, REACH);
    this.push = damp(this.push, 0, 5, dt);
    const go = (this.tx - this.x) * (1 - Math.exp(-16 * dt));
    this.x = clamp(this.x + clamp(go, -RULE.shift * dt, RULE.shift * dt), -REACH, REACH);
  }

  private corner(k: Keys) {
    const g = this.seg;
    const left = g.len - this.s;
    const ok = (d: -1 | 1) => g.turn === 0 || g.turn === d;
    if (left < HALF + this.v * 0.62 && k.turn && ok(k.turn)) this.want = k.turn;
    // Leaning that way as you reach the corner counts too.
    if (!this.want && left < 0.4) {
      const d = (+k.right - +k.left) as -1 | 0 | 1;
      if (d && ok(d)) this.want = d;
      // Zoomies: your legs know the way.
      else if (this.boostT > 0 || this.graceT > 0) this.want = (g.turn || (this.x < 0 ? -1 : 1)) as -1 | 1;
    }
    if (this.want) {
      const d = this.want;
      // Turn where it keeps you in your lane: early on the inside, late on the outside.
      if (left <= d * clamp(this.x, -2.6, 2.6)) {
        const s = d * this.x;
        const x = d * left;
        const next = this.track.seg(this.i + 1, d < 0 ? 0 : 1);
        this.alt = next.leg === 0 ? 0 : next.leg === 1 ? next.alt : this.alt;
        this.i++;
        this.s = s;
        this.x = this.tx = clamp(x, -REACH, REACH);
        this.want = 0;
        this.tally.turns++;
        this.say({ t: 'turn', dir: d });
      }
      return;
    }
    if (g.wall || g.turn === 0) {
      if (left < 0.45 - HALF) this.lose('wall');
    } else if (left < -HALF - 0.2 && !this.up) this.lose('edge');
  }

  private fly(dt: number) {
    const held = this.sheetT > 0 || this.boostT > 0 || this.graceT > 0;
    if (this.chickenT > 0) {
      this.y = damp(this.y, 3.1 + Math.sin(this.chickenT * 5) * 0.15, 5, dt);
      this.vy = 0;
      return;
    }
    const g = this.seg;
    const floor = held || (solid(g, this.s, this.x) && this.s < g.len + HALF);
    if (!this.up) {
      if (floor) {
        this.off = 0;
        return;
      }
      // Feet keep going for a heartbeat after the edge.
      this.off += dt;
      if (this.off < 0.09) return;
      this.up = true;
      this.leapt = false;
      this.vy = 0;
    }
    this.vy -= G * dt;
    this.y += this.vy * dt;
    if (this.y > 0) return;
    if (floor) {
      const under = this.y;
      const hard = this.vy < -12;
      this.y = 0;
      this.vy = 0;
      this.up = false;
      this.off = 0;
      // Jumped and only just missed: you scramble up. Never jumped at all: that's a face full of ledge.
      if (under < -0.22 && !held && !this.leapt) {
        this.y = under;
        return this.lose('fall');
      }
      if (under < -0.4 && !held) this.trip('ledge');
      else this.say({ t: 'land', hard });
      if (this.landSlide || this.slideBuf > 0) this.slide();
      this.landSlide = false;
      return;
    }
    if (this.y < -0.95) this.lose(this.s > g.len ? 'edge' : 'fall');
  }

  /** Everything on the stone between where you were and where you are. */
  private meet(from: number) {
    const g = this.seg;
    for (const o of g.course.obs) {
      if (o.s > this.s + 0.3) break;
      if (o.s + o.len < from) continue;
      const key = brokenKey(g.i, g.alt, o.id);
      if (this.broken.has(key)) continue;
      const over = o.w / 2 + BODY - Math.abs(this.x - o.x);
      const solidThing = o.kind !== 'gap' && o.kind !== 'half' && o.kind !== 'beam';
      if (!solidThing) continue;
      if (this.chickenT > 0) continue;
      const wide = o.kind === 'root' || o.kind === 'log' || o.kind === 'fire' || o.kind === 'door';
      if ((this.shroomT > 0 || this.boostT > 0) && this.y < 2.4 && (wide || over > 0)) {
        this.smash(g, o);
        continue;
      }
      if (this.sheetT > 0 || this.graceT > 0) continue;
      const fresh = !this.seen.has(-key - 1);
      const once = () => this.seen.add(-key - 1);
      if (o.kind === 'root') {
        if (fresh && this.y < 0.42 && this.s > o.s + 0.1) {
          once();
          this.trip('root');
        }
      } else if (o.kind === 'rubble') {
        if (fresh && over > 0.12 && this.y < 0.5) {
          once();
          this.trip('rubble');
        }
      } else if (o.kind === 'log' || o.kind === 'fire') {
        if (this.s > o.s + 0.3 && this.slideT <= 0 && this.y < 2.2) return this.lose(o.kind);
      } else if (o.kind === 'door') {
        if (this.s < o.s - 0.3) continue;
        if (this.hitT <= 0) this.trip('door');
        this.smash(g, o);
      } else if (o.kind === 'block' && over > 0) {
        const out = this.x < o.x ? -1 : 1;
        if (from <= o.s + 0.35 && over > 0.85) return this.lose('block');
        if (fresh && from <= o.s + 0.35 && over > 0.45) {
          once();
          this.trip('block');
        }
        this.x = clamp(o.x + out * (o.w / 2 + BODY), -REACH, REACH);
        if ((this.tx - this.x) * out < 0) this.tx = this.x;
      }
      if (this.mode !== 'run') return;
    }
    if (this.hitT > 0) for (const o of g.course.obs) if (o.kind === 'door' && o.s > this.s - 0.5 && o.s < this.s + 3.6 && !this.broken.has(brokenKey(g.i, g.alt, o.id))) this.smash(g, o);
  }

  private smash(g: Seg, o: Ob) {
    this.broken.add(brokenKey(g.i, g.alt, o.id));
    this.tally.smashes++;
    this.say({ t: 'smash', i: g.i, alt: g.alt, id: o.id, kind: o.kind });
  }

  private collect() {
    const g = this.seg;
    const pull = this.magnetT > 0 || this.boostT > 0;
    const reachS = pull ? 5.5 : 0.95;
    const cs = g.course.coins;
    for (let id = 0; id < cs.length; id++) {
      const c = cs[id];
      const ds = c.s - this.s;
      if (ds > reachS || ds < (pull ? -2 : -0.95)) continue;
      const key = brokenKey(g.i, g.alt, id);
      if (this.taken.has(key)) continue;
      if (!pull && (Math.abs(c.x - this.x) > 1.0 || Math.abs(c.y - this.y - (this.slideT > 0 ? 0.5 : 0.95)) > 1.15) && !(this.chickenT > 0 && Math.abs(c.x - this.x) < 1.5)) continue;
      this.taken.add(key);
      this.pay(c.v * this.coinWorth);
      this.say({ t: 'coin', id, v: c.v, i: g.i, alt: g.alt });
    }
    const p = g.course.relic;
    if (p && Math.abs(p.s - this.s) < 1.2 && Math.abs(p.x - this.x) < 1.35 && this.y < 2.4 && !this.seen.has(1e6 + g.i * 2 + g.alt)) {
      this.seen.add(1e6 + g.i * 2 + g.alt);
      this.tally.relics++;
      const kept = p.kind !== 'jackpot' && !this.item;
      if (p.kind === 'jackpot') this.pay(RULE.jackpot);
      else if (this.item) this.pay(15);
      else this.item = p.kind;
      this.say({ t: 'relic', kind: p.kind, kept, i: g.i, alt: g.alt });
    }
  }

  relicTaken(i: number, alt: number) {
    return this.seen.has(1e6 + i * 2 + alt);
  }

  pay(n: number) {
    this.coins += n;
    this.score += 5 * n * this.mult;
    if (this.boostT > 0) return;
    const was = this.meter;
    this.meter = Math.min(1, this.meter + n / RULE.meter);
    if (was < 1 && this.meter >= 1) this.say({ t: 'full' });
  }

  /** Trips you: the hands close in, or if they already had, that's you caught. */
  trip(why: Trip) {
    if (this.mode !== 'run' || this.graceT > 0 || this.boostT > 0 || this.shroomT > 0) return;
    this.tripT = 0.8;
    this.slideT = 0;
    this.tally.trips++;
    this.say({ t: 'trip', why });
    if (this.nearT > 0 && !this.opening) return this.lose('caught');
    this.opening = false;
    this.nearT = RULE.near;
  }

  /** Someone gave you a shove. */
  shoved(dir: number, power: number) {
    if (this.mode !== 'run' || this.chickenT > 0) return;
    this.push += dir * power * (this.shroomT > 0 ? 0.2 : 1);
  }

  lose(why: Why) {
    if (this.mode !== 'run') return;
    this.mode = 'lost';
    this.why = why;
    this.lostT = 0;
    this.slideT = 0;
    this.magnetT = this.sheetT = this.chickenT = this.shroomT = this.boostT = 0;
    this.say({ t: 'lost', why });
  }

  private fallen(dt: number) {
    this.lostT += dt;
    if (this.why === 'fall' || this.why === 'edge') {
      this.vy = Math.max(-34, this.vy - G * dt);
      this.y += this.vy * dt;
      this.v = damp(this.v, 1.5, 1.6, dt);
      // Dropping down a hole you don't come out through the far side of it.
      this.s += this.v * dt * (this.y < -1.2 ? 0.25 : 1);
    } else {
      this.v = 0;
      if (this.y > 0) {
        this.vy -= G * dt;
        this.y = Math.max(0, this.y + this.vy * dt);
      }
    }
  }

  /** Back on your feet, here. */
  revive(at: { i: number; alt: Alt; s: number; x: number }, grace: number = RULE.grace) {
    this.mode = 'run';
    this.why = null;
    this.i = at.i;
    this.alt = at.alt;
    this.s = at.s;
    this.x = this.tx = clamp(at.x, -REACH, REACH);
    this.y = 0;
    this.vy = 0;
    this.up = false;
    this.off = 0;
    this.push = 0;
    this.want = 0;
    this.nearT = 0;
    this.opening = false;
    this.tripT = this.slideT = 0;
    this.graceT = grace;
    this.v = speedAt(this.S) * 0.9;
    this.dist = Math.max(this.dist, this.S);
  }
}

/** Which way the coming corner goes, for signs and hints: null if it's not close. */
export function cornerSoon(r: Runner, seconds = 1.4): { turn: Turn; in: number } | null {
  const left = r.seg.len - r.s;
  return left < r.v * seconds + HALF ? { turn: r.seg.turn, in: left } : null;
}
