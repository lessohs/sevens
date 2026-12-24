// The field: seven other cadets on the same road. They read the same obstacles and telegraphs you do, make mistakes,
// draft, shove, get shot and get up again. Everything is in track space and everything comes from the race's seed, so
// the same hands get the same race. Nothing here allocates once a race is going.

import type { Loadout } from './craft.ts';
import { SCENE, type Scene } from './scenes.ts';
import { BEAM_Y, LOW_H, type Item } from './course.ts';
import { clamp, damp, lerp, rng, smooth, type Rng } from './math.ts';
import { FLY, type Run } from './run.ts';
import { RIVALS, type Level, type RivalDef, type Say } from './roster.ts';

export const RACE = {
  /** The grid: metres between places, and how far each side of the middle. You start at the back. */
  gridGap: 12,
  gridSide: 6.5,
  /** Finish times the class is aiming for, as a multiple of the track's gold: the quickest of them and the slowest. */
  par: [[1.03, 1.28], [0.955, 1.16], [0.89, 1.04]] as readonly (readonly [number, number])[],
  /** How much of what your garage adds to your speed the class has found too. */
  keepUp: 0.7,
  /**
   * They go off hard and fade, so you reel them in one at a time instead of all at the first corner. The share of the
   * track, for the quickest and the slowest.
   */
  early: [0.3, 0.46] as readonly [number, number],
  /**
   * Every rival flies a real race against the clock (`true`), and that alone decides who is in front of whom. What you
   * see is the same order with the big gaps drawn smaller: this many metres is as far as they get, for the quickest and
   * the slowest of them, in front of you and behind.
   */
  ahead: [118, 56] as readonly [number, number],
  behind: [75, 130] as readonly [number, number],
  /** Never more than this many of them in this many metres of road, so there is always a way through. */
  abreast: 3,
  slot: 21,
  /** By the line the gaps are drawn as they are, so what you see at the finish is what the results say. */
  open: 2600,
  /**
   * And a nudge on the real race too, by level: the most they slow for you when they're in front, and the most they find
   * when they're behind, over this many metres. Each of them drifts either side of you rather than sitting on you.
   */
  wait: [0.06, 0.04, 0.025] as readonly number[],
  chase: [0.17, 0.17, 0.15] as readonly number[],
  waitOver: 500,
  chaseOver: 190,
  sway: 95,
  /** They never drop further back than this while that lasts (quickest, slowest): one mistake and they're on you. */
  lost: [170, 330] as readonly [number, number],
  /** Rook doesn't race the track. Rook races you, from about this far in front. */
  rook: 45,
  /** All of that is gone by the last part of the track: the finish is honest. */
  honest: [0.76, 0.86] as readonly [number, number],
  /** Chance of misreading any one obstacle, by level, for somebody of average tidiness. */
  slip: [0.05, 0.034, 0.02] as readonly number[],
  /** Three and a half seconds of steady fire from the starting guns, and it mends when you leave them alone. */
  hp: 350,
  mend: 60,
  spin: 1.55,
  /** Seconds after a spin or a crash before they can be spun again. */
  safe: 8,
  /** Contact: half length, width and height of a craft against a craft. */
  l: 5.4,
  w: 3.9,
  h: 2.2,
  /** Sideways speed (m/s) at which a touch becomes a ram and spins them. */
  ram: 25,
  /** Slipstream: metres behind, metres either side, seconds to fill, and the most it adds to your top speed. */
  draftNear: 5,
  draftFar: 62,
  draftSide: 3.4,
  draftFill: 1.5,
  draftTop: 0.09,
  /** Fuse's shots: seconds between them, and how fast they come at you. */
  shotEvery: 3.6,
  shotSpeed: 58,
  /** Radio: seconds of quiet between lines. */
  hush: 6.5,
} as const;

/** How much quicker than the academy's starting craft this one gets round, roughly (measured: 1.25 with everything). */
export const pep = (k: Loadout): number =>
  k.speed + (k.accel - 1) * 0.1 + (k.overGain - 1) * 0.1 + (k.power - 1) * 0.06 + (k.perk === 'afterburn' ? 0.04 : 0);

export type RivalState = 'race' | 'spin' | 'done';

export interface Rival {
  who: RivalDef;
  i: number;
  state: RivalState;
  s: number;
  x: number;
  y: number;
  v: number;
  vx: number;
  vy: number;
  bank: number;
  air: boolean;
  dive: number;
  /** Seconds of tumble left, and which way. */
  spinT: number;
  spinDir: number;
  safeT: number;
  hp: number;
  hitT: number;
  boosting: boolean;
  burnT: number;
  goal: number;
  /** Where their own race has got to, before big gaps are drawn smaller. */
  true: number;
  /** Metres a second they'd average on a clean run. */
  par: number;
  /** Last known side of you: true when they're in front. */
  ahead: boolean;
  /** Seconds before passing this one again pays. */
  passT: number;
  touchT: number;
  shotT: number;
  /** Finish time (0 until they're home). */
  time: number;
  cursor: number;
  hopAt: number;
  wobble: number;
  /** Dropping back to leave a gap. */
  hold: boolean;
}

const LANES = 11;
const cost = new Float32Array(LANES);

export class Field {
  readonly rivals: Rival[] = [];
  /** What each of them can take before they go round: better guns meet better armour. */
  readonly tough: number;
  /** 1 is leading. */
  place: number = RIVALS.length + 1;
  /** Indices of whoever is directly in front and behind (-1 nobody). */
  front = -1;
  back = -1;
  /** Slipstream charge 0..1 and whose it is. */
  draft = 0;
  drafting: number = -1;
  private rand: Rng;
  private tick = 0;
  private quiet = 4;
  private said = new Uint8Array(RIVALS.length * 8);
  /** Times you've been hard on each of them. */
  readonly grudge = new Uint8Array(RIVALS.length);

  constructor(readonly run: Run, readonly level: Level) {
    const { def, track } = run;
    this.rand = rng(def.seed * 31 + level * 7 + 5);
    this.tough = RACE.hp * run.kit.power;
    const [quick, slow] = RACE.par[level];
    const faster = 1 + (pep(run.kit) - 1) * RACE.keepUp;
    // Rook starts near the front; the rest are drawn from the hat, so the grid is different on every track.
    const order = RIVALS.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const rook = order.indexOf(0);
    [order[rook], order[1]] = [order[1], order[rook]];
    for (let i = 0; i < RIVALS.length; i++) {
      const who = RIVALS[i];
      const slot = order.indexOf(i);
      const k = quick + (slow - quick) * clamp(who.form + (this.rand() - 0.5) * 0.16, -0.05, 1.05);
      const time = (def.medals.gold * k) / faster;
      this.rivals.push({
        who, i, state: 'race', s: 0, x: (slot % 2 ? 1 : -1) * RACE.gridSide, y: FLY.hover, v: 60, vx: 0, vy: 0, bank: 0, air: false, dive: 0,
        spinT: 0, spinDir: 1, safeT: 0, hp: this.tough, hitT: 0, boosting: false, burnT: 0.4 + this.rand() * 1.5, goal: 0, true: 0, par: track.length / time,
        ahead: true, passT: 0, touchT: 0, shotT: 6 + this.rand() * 3, time: 0, cursor: 0, hopAt: -1, wobble: this.rand() * 20, hold: false,
      });
      this.rivals[i].cursor = slot; // borrowed until the start: the grid slot
    }
  }

  get size() {
    return this.rivals.length + 1;
  }

  /** Before GO: everyone holds their place in the queue in front of you. */
  grid() {
    const r = this.run;
    for (const q of this.rivals) {
      const slot = q.cursor;
      q.s = r.s + RACE.gridGap * (RIVALS.length - slot);
      q.v = r.v;
      q.goal = q.x;
      q.y = FLY.hover + Math.sin(r.time * 2.1 + q.wobble) * 0.08;
    }
  }
  /** GO. */
  release() {
    for (const q of this.rivals) {
      q.cursor = 0;
      q.true = q.s;
      q.boosting = true;
    }
    // One of them always has something to say about it.
    this.say(this.rand() < 0.5 ? 0 : Math.floor(this.rand() * RIVALS.length), 'grid', true);
  }

  // --------------------------------------------------------------------------------------------- the radio

  say(i: number, what: Say, must = false) {
    if (this.quiet > 0 && !must) return;
    const lines = this.rivals[i].who.lines[what];
    const k = i * 8 + SAYS.indexOf(what);
    // Everything once before anything twice.
    const n = this.said[k]++;
    if (n >= lines.length && !must) return;
    this.quiet = RACE.hush;
    this.run.emit('radio', (n + this.run.def.seed) % lines.length, 0, 0, 0, 0, `${this.rivals[i].who.id}:${what}`);
  }

  // --------------------------------------------------------------------------------------------- every step

  step(dt: number) {
    const run = this.run;
    this.tick++;
    this.quiet = Math.max(0, this.quiet - dt);
    for (let i = 0; i < this.rivals.length; i++) {
      const q = this.rivals[i];
      // Everyone looks up fifteen times a second, not all at once.
      if ((this.tick + i) % 8 === 0) this.plan(q);
      this.fly(q, dt);
      if (run.state === 'go') this.touch(q, dt);
    }
    if (run.state === 'go') {
      this.slipstream(dt);
      this.order();
    }
  }

  /** Their own race, moved on a step. Returns how fast it's going. */
  private race(q: Rival, dt: number): number {
    const run = this.run;
    const { who } = q;
    const duty = who.burn / (who.burn + who.rest);
    let k = q.boosting ? who.burst : (1 - duty * who.burst) / (1 - duty);
    // Quick off the line, a little slow two thirds of the way round, back on pace by the end.
    const u = clamp(q.true / run.track.length, 0, 1);
    k *= 1 + lerp(RACE.early[0], RACE.early[1], who.form) * (1 - u) * (1 - 3 * u);
    const help = run.state === 'go' ? 1 - smooth((u - RACE.honest[0]) / (RACE.honest[1] - RACE.honest[0])) : 0;
    if (help > 0) {
      if (help > 0.99) q.true = Math.max(q.true, run.s - lerp(RACE.lost[0], RACE.lost[1], who.form));
      const gap = q.true - run.s - Math.sin(run.time * 0.17 + q.wobble) * RACE.sway - (q.i === 0 ? RACE.rook : 0);
      k *= gap > 0 ? 1 - RACE.wait[this.level] * help * clamp(gap / RACE.waitOver, 0, 1) : 1 + RACE.chase[this.level] * help * clamp(-gap / RACE.chaseOver, 0, 1);
    }
    const v = q.par * k;
    q.true += v * dt;
    return v;
  }
  /** How fast to fly to be where you should see them. */
  private pace(q: Rival, dt: number): number {
    const run = this.run;
    const v = this.race(q, dt);
    if (run.state !== 'go' || q.state === 'done') return v;
    const gap = q.true - run.s;
    const u = clamp((run.s / run.track.length - RACE.honest[0]) / (0.97 - RACE.honest[0]), 0, 1);
    const far = lerp(lerp(...(gap > 0 ? RACE.ahead : RACE.behind), q.who.form), RACE.open, u * u);
    const near = Math.exp(-Math.abs(gap) / far);
    const at = run.s + Math.sign(gap) * far * (1 - near);
    // Behind you and out of sight they can hurry; where you can see them they fly like craft.
    const most = q.s < run.s - 45 ? Math.max(q.par * 1.34, run.v * 1.16) : q.par * 1.34;
    return clamp(run.v + near * (v - run.v) + (at - q.s) * 0.9, q.par * 0.74, most);
  }

  private slips(q: Rival, it: Item): boolean {
    // The same rival misreads the same obstacle every time it's asked, whichever half of a laser wall it is.
    const h = Math.sin((Math.round(it.s) + 1) * 12.9898 + q.i * 78.233 + this.run.def.seed) * 43758.5453;
    return h - Math.floor(h) < RACE.slip[this.level] * (3.2 - 2.8 * q.who.tidy);
  }

  /** Reads the road ahead and picks a line. */
  private plan(q: Rival) {
    const run = this.run;
    if (q.state === 'spin') return;
    const { items, gone, track } = run;
    const half = track.halfAt(q.s) - FLY.rail - 0.6;
    const lane = (i: number) => (i / (LANES - 1) - 0.5) * 2 * half;
    cost.fill(0);
    const v = Math.max(70, q.v);
    const avoid = (x: number, w: number, t: number, k: number) => {
      const near = clamp(1.25 - t, 0.15, 1.25);
      for (let i = 0; i < LANES; i++) {
        const g = Math.abs(lane(i) - x) - w - 2.5;
        if (g < 0) cost[i] += (50 + Math.min(30, -g * 9)) * near * k;
        else if (g < 1.4) cost[i] += (1.4 - g) * 9 * near * k;
      }
    };
    while (q.cursor < items.length && items[q.cursor].s < q.s - 6) q.cursor++;
    q.hopAt = -1;
    let dive = false;
    for (let i = q.cursor; i < items.length; i++) {
      const it = items[i];
      const t = (it.s - q.s) / v;
      if (t > 1.35) break;
      if ((gone[i] && !run.looming(i)) || t < -0.02) continue;
      if (it.kind === 'cell' || it.kind === 'repair' || it.kind === 'ammo') continue;
      if (it.kind === 'pad' || it.kind === 'ring') {
        for (let k = 0; k < LANES; k++) cost[k] -= 5 * Math.max(0, 1 - Math.abs(lane(k) - it.x) / 5);
        continue;
      }
      if (this.slips(q, it)) continue;
      const x = it.kind === 'mover' ? Math.sin((run.time + Math.max(0, t)) * it.rate * 2 + it.phase) * it.swing : it.x;
      if (it.kind === 'low') {
        if (Math.abs(q.x - x) < it.w + 2.4) q.hopAt = Math.max(q.hopAt, it.s);
      } else if (it.kind === 'beam') {
        if (Math.abs(q.x - x) < it.w + 2.4 && t < 0.42) dive = true;
      } else avoid(x, it.w, t, 1);
    }
    q.dive = dive ? 0.5 : 0;
    // What the villains are up to, when it's near enough to see.
    if (Math.abs(q.s - run.s) < 420) {
      for (const z of run.zones) {
        if (!z.alive || z.dmg <= 0 || Number.isNaN(z.x0) || z.t < 0 || z.kind === 'lane' || z.s1 < q.s || z.s0 > q.s + v * 1.3) continue;
        avoid((z.x0 + z.x1) / 2, (z.x1 - z.x0) / 2, Math.max(0, (z.s0 - q.s) / v), 0.9 * q.who.tidy);
      }
      for (const b of run.bodies) {
        if (!b.alive || b.passed || b.kind === 'meteor' || b.kind === 'sweep' || b.kind === 'shock' || b.s < q.s) continue;
        const t = (b.s - q.s) / Math.max(40, b.rel ? q.v - run.v - b.vs : v);
        if (t < 1.1) avoid(b.x, b.w, t, 0.9 * q.who.tidy);
      }
    }
    // Room for each other, and never a wall of them: whoever is last in a crowd lifts off.
    let crowd = 0;
    for (const o of this.rivals) {
      if (o === q || o.state === 'done') continue;
      const ds = o.s - q.s;
      if ((ds > 0 || (ds === 0 && o.i > q.i)) && ds < RACE.slot) crowd++;
      if (ds < -7 || ds > 26) continue;
      for (let i = 0; i < LANES; i++) cost[i] += 15 * Math.max(0, 1 - Math.abs(lane(i) - o.x) / 5.2);
    }
    q.hold = crowd >= RACE.abreast;
    // And you. Some give you room, some don't, and nobody is allowed to do it with a wall coming.
    const ds = run.s - q.s;
    let line = -Math.sign(track.curve(q.s + 60)) * -half * 0.42 * Math.min(1, Math.abs(track.curve(q.s + 60)) * 500);
    line += Math.sin(run.time * 0.45 + q.wobble) * half * 0.34;
    const { who } = q;
    if (run.wreckT <= 0 && run.state === 'go' && ds > -70 && ds < 14) {
      if (ds < -6 && who.block > 0.3 && ds > -58) line = line * (1 - who.block) + run.x * who.block;
      else if (Math.abs(ds) < 9 && who.shove > 0.5 && this.fair() > 0.9) line = line * 0.2 + run.x * 0.8;
      else if (Math.abs(ds) < 12) for (let i = 0; i < LANES; i++) cost[i] += 13 * (1 - who.shove * 0.7) * Math.max(0, 1 - Math.abs(lane(i) - run.x) / 5);
    }
    // The fork: gamblers go for the quick side.
    for (const f of track.forks) {
      if (q.s > f.s1 || q.s < f.s0 - 260) continue;
      const side = who.risk > 0.45 ? f.fast : -f.fast;
      if (q.s < f.s0 + 20) line = side * half * 0.6;
      const keep = q.s > f.s0 + 20 ? Math.sign(q.x || side) : side;
      for (let i = 0; i < LANES; i++) if (lane(i) * keep < f.w + 2.6) cost[i] += 70;
    }
    let best = 0;
    let bc = Infinity;
    for (let i = 0; i < LANES; i++) {
      const c = cost[i] + Math.abs(lane(i) - q.x) * 0.55 + Math.abs(lane(i) - line) * 0.62;
      if (c < bc) {
        bc = c;
        best = i;
      }
    }
    q.goal = bc < 6 ? clamp(line, -half, half) : lane(best);
  }

  private fly(q: Rival, dt: number) {
    const run = this.run;
    const { track } = run;
    q.safeT = Math.max(0, q.safeT - dt);
    q.passT = Math.max(0, q.passT - dt);
    q.touchT = Math.max(0, q.touchT - dt);
    q.hitT = Math.max(0, q.hitT - dt);
    if (q.hitT <= 0) q.hp = Math.min(this.tough, q.hp + RACE.mend * dt);
    const from = q.s;
    if (q.state === 'spin') {
      q.spinT -= dt;
      q.true += q.v * dt;
      q.v = damp(q.v, 62, 2.1, dt);
      q.vx = damp(q.vx, 0, 1.6, dt);
      q.y = damp(q.y, FLY.hover + 1.3 * Math.sin(clamp(q.spinT / RACE.spin, 0, 1) * Math.PI), 9, dt);
      if (q.spinT <= 0) {
        q.state = q.time ? 'done' : 'race';
        q.hp = this.tough;
        q.air = false;
        q.vy = 0;
      }
    } else {
      q.burnT -= dt;
      if (q.burnT <= 0) {
        q.boosting = !q.boosting;
        q.burnT = (q.boosting ? q.who.burn : q.who.rest) * (0.75 + this.rand() * 0.5);
      }
      const want = this.pace(q, dt) * (q.hold ? 0.84 : 1);
      if (q.v < want) q.v = Math.min(want, q.v + (q.boosting ? 95 : 52) * dt * clamp((want - q.v) / 20, 0.3, 1));
      else q.v = damp(q.v, want, 1.1, dt);
      const push = clamp((q.goal - q.x) * 2.9, -34, 34);
      q.vx = damp(q.vx, push, 7.5, dt);
      // Hopping what's in the way.
      if (!q.air && q.hopAt > 0 && q.hopAt - q.s < q.v * 0.24) {
        q.air = true;
        q.vy = FLY.hop * 0.94;
        q.hopAt = -1;
      }
      const gap = run.overGap(q.s);
      if (gap >= 0) q.y = FLY.hover + SCENE.leap * 4 * gap * (1 - gap);
      else if (q.air) {
        q.vy -= FLY.gravity * dt;
        q.y += q.vy * dt;
        if (q.y <= FLY.hover) {
          q.y = FLY.hover;
          q.air = false;
        }
      } else q.y = damp(q.y, q.dive > 0 ? FLY.duck : FLY.hover + Math.sin(run.time * 2.3 + q.wobble) * 0.07, 17, dt);
    }
    q.x += q.vx * dt;
    const edge = track.halfAt(q.s) - FLY.rail;
    if (Math.abs(q.x) > edge) {
      q.x = Math.sign(q.x) * edge;
      q.vx *= -0.2;
    }
    const isle = track.island(q.s);
    if (isle > 0 && Math.abs(q.x) < isle + FLY.rail) {
      q.x = (q.x >= 0 ? 1 : -1) * (isle + FLY.rail);
      q.vx = Math.max(0, q.vx * Math.sign(q.x)) * Math.sign(q.x);
    }
    q.bank = damp(q.bank, clamp(q.vx / 40, -1, 1) * 0.8, 9, dt);
    q.s += q.v * dt;
    if (q.state === 'race') this.hazards(q, from);
    if (!q.time && q.s >= track.length) {
      // Your clock stops at the line. Theirs doesn't.
      q.time = run.clock + (run.state === 'finish' ? run.endT : 0) - (q.s - track.length) / Math.max(40, q.v);
      if (q.state === 'race') q.state = 'done';
    }
  }

  /** The same walls you have to miss. */
  private hazards(q: Rival, from: number) {
    const run = this.run;
    for (let i = q.cursor; i < run.items.length; i++) {
      const it = run.items[i];
      if (it.s > q.s + 1.6) break;
      if (it.s < from + 1.6 || run.gone[i]) continue;
      if (it.kind === 'cell' || it.kind === 'pad' || it.kind === 'ring' || it.kind === 'repair' || it.kind === 'ammo') continue;
      if (Math.abs(run.itemX(it) - q.x) > it.w + 1.2) continue;
      if (it.kind === 'low' && q.y > LOW_H + 0.45) continue;
      if (it.kind === 'beam' && q.y + 0.35 < BEAM_Y) continue;
      if (it.kind === 'mine') {
        run.gone[i] = 1;
        run.emit('pop', 0, 0, it.s, it.x, it.y, 'mine');
      }
      if (q.safeT <= 0) this.spin(q, 0, 'crash');
      return;
    }
    if (q.safeT > 0 || Math.abs(q.s - run.s) > 420) return;
    for (const z of run.zones) {
      if (!z.alive || z.dmg <= 0 || z.t < z.warn || z.kind === 'lane' || z.kind === 'ice') continue;
      if (q.s > z.s0 && q.s < z.s1 && q.x > z.x0 && q.x < z.x1 && q.y < 3) return this.spin(q, 0, 'villain');
    }
    for (const b of run.bodies) {
      if (!b.alive || b.t < b.arm || b.dmg <= 0 || b.kind === 'sweep' || b.kind === 'shock') continue;
      if (Math.abs(b.s - q.s) < b.l + 2 && Math.abs(b.x - q.x) < b.w + 1.4 && Math.abs(b.y - q.y) < b.h + 1) return this.spin(q, 0, 'villain');
    }
  }

  /** Sends one of them round. `by` is 1 when it was you. */
  spin(q: Rival, by: 0 | 1, how: string) {
    if (q.state === 'spin') return;
    q.state = 'spin';
    q.spinT = RACE.spin;
    q.spinDir = q.vx >= 0 ? 1 : -1;
    q.safeT = RACE.safe + RACE.spin;
    q.boosting = false;
    q.burnT = 1;
    q.air = false;
    this.run.emit('spin', by ? this.run.takedown() : 0, by, q.s, q.x, q.y, `${q.who.id}:${how}`);
    if (by) {
      this.grudge[q.i]++;
      this.say(q.i, 'spun');
    }
  }

  /** A set piece has just come down: one of the leaders is under the edge of it. Never Rook, he'd never stop talking about it. */
  caught(q: Scene) {
    let hit: Rival | null = null;
    for (const o of this.rivals) if (o.i > 0 && o.state === 'race' && o.safeT <= 0 && o.s > this.run.s + 25 && (!hit || o.s > hit.s)) hit = o;
    if (hit && (q.def.gap || hit.s < q.s + 60)) this.spin(hit, 0, 'scene');
  }

  /** Your guns found one. */
  hit(q: Rival, dmg: number) {
    if (q.state === 'spin' || q.safeT > 0) return;
    q.hp -= dmg;
    q.hitT = 0.35;
    if (q.hp <= 0) this.spin(q, 1, 'shot');
  }

  /**
   * 1 when the road just ahead of you is clear, falling to 0 as something solid gets close. Everything a rival can do
   * to you is multiplied by this, so nobody is ever pushed into a wall they couldn't have missed.
   */
  fair(): number {
    const run = this.run;
    const reach = Math.max(80, run.v) * 1.25;
    for (let i = run.cursor; i < run.items.length; i++) {
      const it = run.items[i];
      const d = it.s - run.s;
      if (d > reach) break;
      if (d < -3 || (run.gone[i] && !run.looming(i)) || it.kind === 'cell' || it.kind === 'pad' || it.kind === 'ring' || it.kind === 'repair' || it.kind === 'ammo') continue;
      return 0;
    }
    for (const z of run.zones) if (z.alive && z.dmg > 0 && z.s1 > run.s) return 0;
    for (const b of run.bodies) if (b.alive && !b.passed && b.dmg > 0 && b.s > run.s - 5) return 0;
    return run.track.island(run.s + reach) > 0 || run.onIce ? 0 : 1;
  }

  /** Paint swapping. It never costs shield. */
  private touch(q: Rival, dt: number) {
    const run = this.run;
    const ds = q.s - run.s;
    if (q.who.shoot > 0 && q.state === 'race') {
      q.shotT -= dt;
      if (q.shotT <= 0) {
        // Only from in front, where you can see it leave, and only with a clear road to dodge on.
        if (ds > 34 && ds < 120 && Math.abs(q.x - run.x) < 16 && run.time > run.busy && run.grace <= 0 && run.wreckT <= 0 && this.fair() === 1) {
          const b = run.spawnBolt(1);
          if (b) {
            b.d = ds - 3;
            b.x = q.x;
            b.y = q.y + 0.3;
            b.vd = RACE.shotSpeed;
            const tof = b.d / b.vd;
            b.vx = (run.x - b.x) / tof;
            b.vy = (FLY.hover - b.y) / tof;
            b.dmg = 9;
            b.color = q.who.tag;
            run.emit('foebolt', 0, 0, q.s, q.x, q.y, q.who.id);
          }
          q.shotT = RACE.shotEvery;
        } else q.shotT = 0.3;
      }
    }
    if (Math.abs(ds) > RACE.l || run.wreckT > 0 || q.state === 'spin' || run.state !== 'go') return;
    const dx = run.x - q.x;
    if (Math.abs(dx) > RACE.w || Math.abs(run.y - q.y) > RACE.h) return;
    const side = Math.sign(dx) || (run.x >= 0 ? -1 : 1);
    const over = RACE.w - Math.abs(dx);
    const fair = this.fair();
    // You keep your line; they give most of the ground.
    const hard = -run.vx * side; // how fast you're moving into them
    const theirs = q.vx * side; // and they into you
    run.x += side * over * 0.12 * fair;
    q.x -= side * over * (0.42 - 0.12 * fair);
    if (run.overT > 0 || run.rollT > 0 || hard > RACE.ram) {
      if (q.safeT <= 0) {
        q.vx = -side * 30;
        return this.spin(q, 1, 'ram');
      }
    }
    q.vx = Math.min(q.vx * side, -9 - Math.max(0, hard) * 0.7) * side;
    if (fair > 0) run.vx += side * clamp(3 + theirs * 0.8 * (0.5 + q.who.shove * 0.6), 0, 17) * (q.touchT > 0 ? 0.1 : 1);
    if (Math.abs(dx) < 1.7 && ds > 0) {
      // Up the back of them: a nudge, not a wall.
      q.v = Math.max(q.v, run.v + 3);
      run.v -= run.v * 0.35 * dt;
    }
    if (q.touchT <= 0) {
      const push = hard > 10;
      run.emit('swipe', push ? run.points(60) : 0, side, q.s, (run.x + q.x) / 2, run.y, q.who.id);
      if (push || theirs > 14) this.say(q.i, 'shove');
      q.touchT = 0.6;
    }
  }

  private slipstream(dt: number) {
    const run = this.run;
    let who = -1;
    let best: number = RACE.draftFar;
    for (const q of this.rivals) {
      const ds = q.s - run.s;
      if (q.state === 'spin' || ds < RACE.draftNear || ds > best || Math.abs(q.x - run.x) > RACE.draftSide * (this.drafting === q.i ? 1.25 : 1)) continue;
      best = ds;
      who = q.i;
    }
    if (who >= 0 && !run.air && run.wreckT <= 0) {
      if (this.drafting < 0) run.emit('draft', 0, 0, this.rivals[who].s, this.rivals[who].x, 1.6);
      this.drafting = who;
      this.draft = Math.min(1, this.draft + dt / RACE.draftFill);
      return;
    }
    if (this.drafting >= 0 && this.draft > 0.6) {
      // Pulled out of it: thrown forward.
      run.padT = Math.max(run.padT, 0.45 + this.draft * 0.65);
      run.giveBoost(6 * this.draft);
      run.emit('sling', run.points(Math.round(120 * this.draft)), this.draft);
      this.draft = 0;
    }
    this.drafting = -1;
    this.draft = Math.max(0, this.draft - dt * 2.5);
  }

  /** Who's where, and who just went past whom. */
  private order() {
    const run = this.run;
    let place = 1;
    let front = -1;
    let back = -1;
    let fd = Infinity;
    let bd = Infinity;
    for (const q of this.rivals) {
      const d = q.s - run.s;
      const home = q.time > 0 || d > 0;
      if (home) {
        place++;
        if (d < fd) {
          fd = d;
          front = q.i;
        }
      } else if (-d < bd) {
        bd = -d;
        back = q.i;
      }
      if (q.ahead && d < -4) {
        q.ahead = false;
        if (run.wreckT <= 0) {
          const pays = q.passT <= 0 && q.state === 'race';
          q.passT = 7;
          run.stats.passes++;
          run.emit('pass', pays ? run.points(200) : 0, Math.sign(q.x - run.x) || 1, q.s, q.x, q.y, q.who.id);
          if (pays) {
            run.giveBoost(8);
            run.addOver(3);
            if (this.rand() < 0.55) this.say(q.i, 'passed');
          }
        }
      } else if (!q.ahead && d > 4) {
        q.ahead = true;
        run.emit('passed', 0, Math.sign(q.x - run.x) || 1, q.s, q.x, q.y, q.who.id);
        if (run.wreckT <= 0 && this.rand() < 0.5) this.say(q.i, 'pass');
      }
    }
    this.place = place;
    this.front = front;
    this.back = back;
  }

  /** Your place at the line, now that you've crossed it. */
  settle() {
    this.order();
    const w = this.place === 1 ? 'lose' : 'win';
    // Whoever cares most: Rook, unless someone else beat you to it.
    const first = this.place === 1 ? 0 : this.standings()[0].i;
    this.quiet = 0;
    this.say(Math.max(0, first), w, true);
  }

  /** Everyone in finishing order; those still out are timed from where they are. You are i = -1. */
  standings(): { i: number; time: number }[] {
    const run = this.run;
    const L = run.track.length;
    const list = this.rivals.map((q) => ({ i: q.i, time: q.time || run.clock + (run.state === 'finish' ? run.endT : 0) + Math.max(0.02, (L - q.s) / Math.max(120, q.par)) }));
    list.push({ i: -1, time: run.finalTime });
    return list.sort((a, b) => a.time - b.time);
  }
}

const SAYS: readonly Say[] = ['grid', 'pass', 'passed', 'spun', 'shove', 'win', 'lose'];
