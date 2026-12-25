// One run: the flight model, the guns, the villains, the score and the clock. Pure and deterministic (same seed, same
// inputs, same run), stepped at a fixed rate, with everything in track space (see track.ts). The renderer and the
// speakers only read it, plus the events it emits. Nothing here allocates once a run is going.

import { onIce, stepAttacks, stepFoe } from './attacks.ts';
import { BEAM_Y, buildCourse, layScenes, LOW_H, type Item } from './course.ts';
import type { Loadout } from './craft.ts';
import { BOSSES, foeDef, isBoss, type AnyFoe, type FoeDef } from './foes.ts';
import { approach, clamp, damp, lerp, rng, type Rng } from './math.ts';
import { Field, RACE } from './rivals.ts';
import type { Level } from './roster.ts';
import { SCENE, type Scene } from './scenes.ts';
import { earned, STREAK } from './streak.ts';
import { Track } from './track.ts';
import type { TrackDef } from './tracks.ts';

/** Simulation rate. Fast enough that nothing at 250 m/s skips through anything. */
export const DT = 1 / 120;
/**
 * How fast the game runs against real time: the one dial for "it's too fast". Speeds, hops, rivals, villains and the race
 * clock all slow together, so the courses, medals, best times and ghosts mean what they always did. Only what turns real
 * seconds into the simulation's uses it (game.ts, replayer.ts, and anything timed to land with it).
 */
export const TEMPO = 0.8;

export const FLY = {
  hover: 1.6,
  /** m/s: easy cruise, boosting, in overdrive, on the air brake. */
  cruise: 138,
  boost: 204,
  over: 236,
  brake: 98,
  accel: 62,
  boostAccel: 150,
  /** Bleeding off speed above the target. */
  drag: 0.9,
  /** Sideways: full-stick speed, how fast the craft answers, and how hard corners throw you wide. */
  side: 44,
  answer: 9.5,
  throwOut: 0.95,
  /** On the air brake the nose comes round harder. */
  brakeSide: 1.3,
  iceAnswer: 1.5,
  gravity: 64,
  hop: 27,
  /** Holding hop floats a little. */
  float: 0.62,
  floatFor: 0.4,
  slam: 74,
  duck: 0.85,
  rollTime: 0.55,
  rollCool: 0.75,
  rollPush: 30,
  /** Rails: how far in from the edge the craft's side stops. */
  rail: 2.1,
  buffer: 0.14,
} as const;

export const HIT = {
  low: 24, beam: 24, pillar: 30, laser: 22, mover: 28, mine: 20, bolt: 9, scrape: 7,
  /** What's left of your speed after hitting something solid. */
  keep: 0.52,
  /** Seconds nothing can hurt you after a knock. */
  grace: 1.05,
  regenAfter: 4.2,
  wreckTime: 1.7,
  respawnSpeed: 90,
  /** A boss still flying at the line costs you this much time. */
  escaped: 10,
  /** How deep into something you have to be before it counts: past its side, over a barrier, under a beam
   * (if you're diving at all). */
  mercy: { side: 0.55, low: 0.75, beam: 0.5 },
} as const;

/** The guns, for now: missiles and nothing else. Hold to keep them coming while the rack lasts. */
export const MISSILE = { every: 0.24, dmg: 96 } as const;
/**
 * The bubble: up for a moment, and whatever would have hit you breaks on it instead (their shots go home). Raise it at the
 * last instant and it's a perfect parry, ready again almost at once; miss with it and you wait.
 */
export const BUBBLE = { time: 0.6, perfect: 0.26, cool: 4, quick: 0.9, grace: 0.3 } as const;

export const BOOST = { max: 100, burn: 27, cell: 1.5, near: 5, kill: 9, drift: 17, ring: 6, pad: 5, start: 35 } as const;
export const OVER = { max: 100, near: 3.2, kill: 9, villain: 34, ring: 1.6, hit: 0.018 } as const;
/** Survival: every stage is quicker and hits harder than the last, and nothing caps it. */
/** The endless road: how much faster it runs with every kilometre (up to `most`), and how much harder things hit with every
 * stretch. The shield mends half as fast after `tired` kilometres, a third after twice that, and gets this share back between worlds. */
export const CLIMB = { pace: 0.014, most: 2.4, hurt: 0.4, tired: 0.8, between: 0.12 } as const;
export const COMBO = { hold: 4.2, step: 5, max: 10 } as const;
export const SCORE = { cell: 10, near: 100, ring: 150, corner: 400, deflect: 250, mine: 60, slab: 200, slam: 150, parry: 150, perfect: 400, metre: 0.4, clean: 5000, second: 250 } as const;

export type EventKind =
  | 'go' | 'count' | 'missile' | 'hit' | 'hurt' | 'crash' | 'kill' | 'bosskill' | 'near' | 'cell' | 'ring' | 'pad' | 'repair' | 'ammo'
  | 'hop' | 'land' | 'slam' | 'roll' | 'bubble' | 'parry' | 'deflect' | 'boost' | 'over' | 'overend' | 'drift' | 'corner' | 'sector' | 'finish' | 'wreck' | 'dead'
  | 'respawn' | 'meet' | 'attack' | 'phase' | 'foebolt' | 'boom' | 'reflect' | 'warp' | 'flip' | 'flipend' | 'scrape' | 'empty' | 'escape' | 'mult'
  | 'strike' | 'rip' | 'spike' | 'blink' | 'pop' | 'record' | 'launch' | 'quake'
  // The field and the streaks.
  | 'radio' | 'spin' | 'draft' | 'sling' | 'pass' | 'passed' | 'swipe' | 'chain' | 'earn' | 'streak' | 'streakend' | 'dayhit'
  // Set pieces: a = 1 it's moving, 2 it hit, 3 you're through; something landed (a = which item, b = its width); over a gap.
  | 'scene' | 'thud' | 'leap';

export interface Ev {
  kind: EventKind;
  /** A number whose meaning depends on the kind (damage, points, delta…). */
  a: number;
  b: number;
  s: number;
  x: number;
  y: number;
  /** An id or a short label. */
  id: string;
}

export interface Foe {
  alive: boolean;
  id: AnyFoe;
  def: FoeDef;
  boss: boolean;
  hp: number;
  max: number;
  /** Metres ahead of the player, across, and above the deck. */
  d: number;
  x: number;
  y: number;
  /** Where they're heading. */
  tx: number;
  ty: number;
  vx: number;
  state: 'enter' | 'fight' | 'leave' | 'dying';
  t: number;
  /** Which attack they're in the middle of ('' none), and for how long. */
  atk: string;
  atkT: number;
  next: number;
  step: number;
  phase: number;
  /** Seconds they can't be hurt (a boss changing phase). */
  guard: number;
  hitT: number;
  slot: number;
  seed: number;
}

export type BodyKind = 'slab' | 'shard' | 'clone' | 'mirror' | 'well' | 'shock' | 'sweep' | 'car' | 'tentacle' | 'moon' | 'beam' | 'meteor';
/** Something a villain put on the track: thrown, grown, or rolling toward you. */
export interface Body {
  alive: boolean;
  kind: BodyKind;
  s: number;
  x: number;
  y: number;
  /** Half extents across, up and along. */
  w: number;
  h: number;
  l: number;
  vs: number;
  vx: number;
  vy: number;
  hp: number;
  dmg: number;
  t: number;
  /** Harmless (and see-through) until this age. */
  arm: number;
  life: number;
  /** Set once it has gone by, so it can only be a near miss once. */
  passed: boolean;
  seed: number;
  /** Flies relative to the player (thrown things close at a readable pace whatever your speed). */
  rel: boolean;
}

export type ZoneKind = 'ice' | 'hole' | 'strike' | 'lane' | 'slam' | 'half';
/** A patch of deck: a telegraph that turns into something. */
export interface Zone {
  alive: boolean;
  kind: ZoneKind;
  s0: number;
  s1: number;
  x0: number;
  x1: number;
  t: number;
  /** Seconds of warning, then seconds it stays live. */
  warn: number;
  live: number;
  dmg: number;
  hit: boolean;
  color: string;
}

export interface Bolt {
  alive: boolean;
  /** 0 yours, 1 theirs, 2 deflected (yours now). */
  side: number;
  missile: boolean;
  /** Metres ahead of the player. */
  d: number;
  x: number;
  y: number;
  vd: number;
  vx: number;
  vy: number;
  dmg: number;
  t: number;
  target: number;
  pierce: boolean;
  color: string;
}

export interface Input {
  steer: number;
  /** Pressed this step. */
  hop: boolean;
  /** Held. */
  up: boolean;
  dive: boolean;
  fire: boolean;
  /** Raise the bubble (pressed). */
  parry: boolean;
  boost: boolean;
  brake: boolean;
  roll: number;
  over: boolean;
  /** Spend the streak you're holding (pressed). */
  streak: boolean;
  /** Free aim (mouse, right stick): metres off the nose at 100 m. 0,0 leaves it to the assist. */
  aimX: number;
  aimY: number;
}
export const newInput = (): Input => ({ steer: 0, hop: false, up: false, dive: false, fire: false, parry: false, boost: false, brake: false, roll: 0, over: false, streak: false, aimX: 0, aimY: 0 });

export interface Stats {
  kills: number;
  villains: number;
  near: number;
  cells: number;
  rings: number;
  shots: number;
  hits: number;
  crashes: number;
  wrecks: number;
  corners: number;
  deflects: number;
  parries: number;
  topSpeed: number;
  bestMult: number;
  damage: number;
  air: number;
  /** Rivals passed and spun out, and the longest run of takedowns without a wreck. */
  passes: number;
  spins: number;
  chain: number;
}
const newStats = (): Stats => ({ kills: 0, villains: 0, near: 0, cells: 0, rings: 0, shots: 0, hits: 0, crashes: 0, wrecks: 0, corners: 0, deflects: 0, parries: 0, topSpeed: 0, bestMult: 1, damage: 0, air: 0, passes: 0, spins: 0, chain: 0 });

const EVENTS = 128;
/** Target ids from here up are rivals (foes and bodies sit below, items from 1000). */
const RIVAL = 101;

export type RunState = 'intro' | 'go' | 'finish' | 'dead' | 'warp';

export class Run {
  track!: Track;
  def!: TrackDef;
  items: Item[] = [];
  /** 0 untouched, 1 taken or destroyed. */
  gone!: Uint8Array;
  /** First item that isn't behind the player yet. */
  cursor = 0;
  rand!: Rng;
  state: RunState = 'intro';
  /** The race clock. */
  clock = 0;
  /** Runs always, for movers and animation. */
  time = 0;
  introT = 0;
  introLen = 3.4;
  endT = 0;
  /** Seconds added for a boss who got away. */
  penalty = 0;
  bossDown = false;

  // The craft.
  s = 0;
  x = 0;
  y: number = FLY.hover;
  v = 40;
  vx = 0;
  vy = 0;
  bank = 0;
  /** Barrel roll: seconds left, direction, and seconds until the next. */
  rollT = 0;
  rollDir = 0;
  rollCool = 0;
  /** The bubble: seconds it's still up, and until it can be raised again. */
  bubT = 0;
  bubCool = 0;
  air = false;
  airT = 0;
  floatT = 0;
  slamming = false;
  diving = false;
  hopBuf = 0;
  boost: number = BOOST.start;
  boosting = false;
  braking = false;
  driftT = 0;
  padT = 0;
  shield = 100;
  hurtT = 99;
  grace = 0;
  wreckT = 0;
  rack = 3;
  reloadT = 0;
  over = 0;
  overT = 0;
  overMissile = 0;
  fireT = 0;
  /** Fire was already held last step. */
  private wasFire = false;
  onIce = false;
  scraping = false;
  /** Gravity turned over by Plumbline: seconds left, and how far round we are (0..1). */
  flipT = 0;
  flip = 0;
  gust = 0;
  gustT = 0;
  steerIn = 0;

  // Score.
  score = 0;
  combo = 0;
  comboT = 0;
  stats = newStats();
  stage = 0;
  /** Metres flown in earlier Survival stages. */
  base = 0;
  sector = 0;
  splits: number[] = [];
  fight = 0;
  bossMet = false;
  /** No villain starts a big attack before this (sim time): one thing to read at a time. */
  busy = 0;
  cornerI = 0;
  cornerDrift = 0;
  cornerClean = true;

  foes: Foe[] = [];
  bodies: Body[] = [];
  zones: Zone[] = [];
  bolts: Bolt[] = [];
  /** Set pieces on this track, and the one happening now. */
  scenes: Scene[] = [];
  scene: Scene | null = null;
  /** Being thrown across a gap in the road. */
  leaping = false;
  /** The other cadets, when there are any. */
  readonly field: Field | null = null;
  /** Takedowns since you last wrecked, and the streak in the slot (-1 none). */
  chain = 0;
  held = -1;
  /** Drones: seconds left. The wave: metres out (-1 none). The strike: seconds in (-1 none). */
  wingT = 0;
  private wingFire = 0;
  /** Which wing the next missile leaves from. */
  private side = 1;
  wave = -1;
  day = -1;
  private dayTick = 0;
  private sweeping = false;

  /** What the guns are leaning toward: 0 none, >0 foe index+1, 101+ rival, <0 -(body index+1), or 1000+item. */
  target = 0;
  lockT = 0;
  aimX = 0;
  aimY = 0;
  aimD = 100;

  /** Where you were every tenth of a second: s, x, y, roll. */
  trail: Float32Array = new Float32Array(4 * 4096);
  trailN = 0;
  private trailT = 0;

  readonly ev: Ev[] = [];
  evHead = 0;

  constructor(
    def: TrackDef,
    readonly kit: Loadout,
    readonly mode: 'race' | 'survival',
    readonly tutorial = false,
    /** Race the class at this level; null flies the road alone against the clock. */
    level: Level | null = null,
  ) {
    for (let i = 0; i < 12; i++) this.foes.push(newFoe());
    for (let i = 0; i < 48; i++) this.bodies.push(newBody());
    for (let i = 0; i < 16; i++) this.zones.push(newZone());
    for (let i = 0; i < 120; i++) this.bolts.push(newBolt());
    for (let i = 0; i < EVENTS; i++) this.ev.push({ kind: 'go', a: 0, b: 0, s: 0, x: 0, y: 0, id: '' });
    this.shield = kit.shield;
    this.rack = kit.rack;
    this.load(def, new Track(def.segs));
    this.s = -120;
    if (level !== null && mode === 'race') this.field = new Field(this, level);
  }

  /** Puts a track under the craft: at the start, and at every new Survival stage. */
  load(def: TrackDef, track: Track, items?: Item[]) {
    this.def = def;
    this.track = track;
    this.items = items ?? buildCourse(def, track, this.tutorial);
    this.scenes = items ? [] : layScenes(track, this.items, (def.scenes ?? []).filter((q) => q.s < track.length - 300), def.seed);
    this.scene = null;
    this.leaping = false;
    // 1 is gone for good; 2 is part of a set piece that hasn't landed yet.
    this.gone = new Uint8Array(this.items.length);
    this.items.forEach((it, i) => (this.gone[i] = it.scene >= 0 ? 2 : 0));
    this.cursor = 0;
    this.rand = rng(def.seed ^ 0x5bd1e995);
    this.fight = 0;
    this.bossMet = false;
    this.bossDown = false;
    this.sector = 0;
    this.cornerI = 0;
    this.clearTrouble();
  }

  /** Survival: the next stage is built; drop in at full speed. */
  enterStage(def: TrackDef, track: Track, items?: Item[]) {
    this.base += this.track.length;
    this.stage++;
    this.load(def, track, items);
    this.s = 0;
    this.y = FLY.hover;
    this.vy = 0;
    this.air = false;
    this.state = 'go';
    this.grace = 1.5;
    this.emit('launch', this.stage, 0);
  }

  emit(kind: EventKind, a = 0, b = 0, s = this.s, x = this.x, y = this.y, id = '') {
    const e = this.ev[this.evHead % EVENTS];
    e.kind = kind;
    e.a = a;
    e.b = b;
    e.s = s;
    e.x = x;
    e.y = y;
    e.id = id;
    this.evHead++;
  }

  get mult(): number {
    return Math.min(COMBO.max, 1 + Math.floor(this.combo / COMBO.step));
  }
  /** How much faster than normal the endless road is by now. A race is always 1. */
  get pace(): number {
    return this.mode === 'survival' ? Math.min(CLIMB.most, 1 + (this.dist / 1000) * CLIMB.pace) : 1;
  }
  /** How worn your shield is by the endless road: 1 is new. */
  private get wear(): number {
    return this.mode === 'survival' ? 1 + this.dist / 1000 / CLIMB.tired : 1;
  }
  get dist(): number {
    return this.base + Math.max(0, this.s);
  }
  /** What the clock will say (a boss who got away adds to it). */
  get finalTime(): number {
    return this.clock + this.penalty;
  }
  get boss(): Foe | null {
    for (const f of this.foes) if (f.alive && f.boss && f.state !== 'dying') return f;
    return null;
  }

  points(n: number, chain = true): number {
    if (chain) {
      const m = this.mult;
      this.combo++;
      this.comboT = COMBO.hold;
      if (this.mult > m) this.emit('mult', this.mult);
      this.stats.bestMult = Math.max(this.stats.bestMult, this.mult);
    }
    const got = Math.round(n * this.mult);
    this.score += got;
    return got;
  }
  private addBoost(n: number) {
    this.boost = Math.min(BOOST.max, this.boost + n);
  }
  giveBoost(n: number) {
    this.addBoost(n);
  }
  addOver(n: number) {
    if (this.overT <= 0) this.over = Math.min(OVER.max, this.over + n * this.kit.overGain);
  }

  clearTrouble() {
    for (const f of this.foes) f.alive = false;
    for (const b of this.bodies) b.alive = false;
    for (const z of this.zones) z.alive = false;
    for (const b of this.bolts) b.alive = false;
    this.flipT = 0;
    this.gustT = 0;
    this.busy = 0;
    this.wave = this.day = -1;
  }

  // ------------------------------------------------------------------------------------------- the step

  step(dt: number, input: Input) {
    this.time += dt;
    if (this.state === 'intro') {
      const before = Math.ceil(this.introLen - this.introT);
      this.introT += dt;
      const left = this.introLen - this.introT;
      const now = Math.ceil(left);
      if (now !== before && now >= 1 && now <= 3) this.emit('count', now);
      // A rolling start that reaches the line exactly on GO.
      const v = lerp(70, FLY.cruise * 0.8, clamp(this.introT / this.introLen, 0, 1));
      this.v = v;
      this.s = -((v + FLY.cruise * 0.8) / 2) * Math.max(0, left);
      this.lateral(dt, input);
      this.field?.grid();
      if (left <= 0) {
        this.state = 'go';
        this.s = 0;
        this.emit('go');
        this.field?.release();
        if (input.boost) {
          this.v = FLY.boost;
          this.padT = 0.8;
          this.emit('launch', 0, 1);
        }
      }
      return;
    }
    if (this.state === 'dead') {
      this.endT += dt;
      this.v = damp(this.v, 0, 2.2, dt);
      this.s += this.v * dt;
      this.y = damp(this.y, 0.5, 3, dt);
      return;
    }
    if (this.state === 'finish') this.endT += dt;
    if (this.state === 'warp') {
      this.v = damp(this.v, 230, 2, dt);
      this.lateral(dt, input);
      this.vertical(dt, input);
      return;
    }
    if (this.state === 'go') this.clock += dt;

    if (this.wreckT > 0) {
      this.wreckT -= dt;
      this.v = damp(this.v, 0, 5, dt);
      if (this.wreckT <= 0) this.respawn();
      this.timers(dt);
      this.field?.step(dt);
      this.record(dt);
      return;
    }

    this.speed(dt, input);
    this.lateral(dt, input);
    this.vertical(dt, input);
    this.s += this.v * dt;
    if (this.scenes.length) this.stepScenes(dt);
    this.timers(dt);
    this.field?.step(dt);
    if (this.state === 'go') {
      if (input.streak) this.spend();
      this.streaks(dt);
      this.guns(dt, input);
      this.encounters();
    }
    for (let i = 0; i < this.foes.length; i++) if (this.foes[i].alive) stepFoe(this, this.foes[i], dt);
    stepAttacks(this, dt);
    this.stepBolts(dt);
    this.course();
    this.corners();
    this.record(dt);

    if (this.state === 'go') {
      this.score += this.v * dt * SCORE.metre * this.mult;
      const q = this.def.sectors[this.sector];
      if (q !== undefined && this.s >= q * this.track.length) {
        this.splits.push(this.clock);
        this.emit('sector', this.sector, this.clock);
        this.sector++;
      }
      if (this.s >= this.track.length) this.finish();
    }
  }

  private finish() {
    if (this.mode === 'survival') {
      this.state = 'warp';
      this.shield = Math.min(this.kit.shield, this.shield + this.kit.shield * CLIMB.between);
      this.points(2000);
      this.clearTrouble();
      this.emit('warp', this.stage + 1);
      return;
    }
    const b = this.boss;
    if (b) {
      this.penalty = HIT.escaped;
      this.emit('escape', HIT.escaped, 0, this.s, 0, 0, b.id);
      b.state = 'leave';
      b.t = 0;
    }
    // Whatever's in the air stops mattering at the line.
    for (const k of this.bodies) k.alive = false;
    for (const z of this.zones) z.alive = false;
    this.state = 'finish';
    this.endT = 0;
    this.splits.push(this.clock);
    this.wave = this.day = -1;
    this.wingT = 0;
    if (this.stats.crashes === 0) this.score += SCORE.clean;
    const over = this.def.medals.bronze - this.finalTime;
    if (over > 0) this.score += Math.round(over * SCORE.second);
    this.field?.settle();
    this.emit('finish', this.finalTime);
  }

  private speed(dt: number, input: Input) {
    const k = this.kit;
    const wantBoost = input.boost && this.boost > 0 && this.state === 'go';
    if (wantBoost && !this.boosting) this.emit('boost', 1);
    this.boosting = wantBoost;
    if (this.boosting) this.boost = Math.max(0, this.boost - BOOST.burn * (k.perk === 'afterburn' ? 0.67 : 1) * dt);
    this.padT = Math.max(0, this.padT - dt);
    this.braking = input.brake && !this.boosting;
    let top: number = FLY.cruise * k.speed;
    let acc = FLY.accel * k.accel;
    if (this.boosting || this.padT > 0) {
      top = FLY.boost * k.speed;
      acc = FLY.boostAccel * k.accel;
    }
    if (this.overT > 0) {
      top = Math.max(top, FLY.over * k.speed);
      acc = FLY.boostAccel * k.accel;
    }
    if (this.boosting && this.overT > 0) top *= 1.05;
    if (this.braking) top = Math.min(top, FLY.brake);
    if (this.diving && !this.air) top *= 1.03;
    if (this.field && this.field.drafting >= 0) top *= 1 + RACE.draftTop * this.field.draft;
    top *= this.pace;
    if (this.v < top) this.v = Math.min(top, this.v + acc * dt * clamp((top - this.v) / 26, 0.25, 1));
    else this.v = damp(this.v, top, this.braking ? 1.7 : FLY.drag, dt);
    this.stats.topSpeed = Math.max(this.stats.topSpeed, this.v);
  }

  private lateral(dt: number, input: Input) {
    const steer = clamp(input.steer, -1, 1) * (this.flip > 0.5 ? -1 : 1);
    this.steerIn = damp(this.steerIn, steer, 14, dt);
    const grip = this.kit.grip;
    this.onIce = onIce(this);
    if (input.roll && this.rollCool <= 0 && this.state !== 'intro') {
      this.rollDir = Math.sign(input.roll) * (this.flip > 0.5 ? -1 : 1);
      this.rollT = FLY.rollTime * (this.kit.perk === 'deflector' ? 1.4 : 1);
      this.rollCool = this.rollT + FLY.rollCool;
      this.vx += this.rollDir * FLY.rollPush;
      this.emit('roll', this.rollDir);
    }
    this.rollCool = Math.max(0, this.rollCool - dt);
    this.rollT = Math.max(0, this.rollT - dt);
    const answer = (this.onIce ? FLY.iceAnswer : FLY.answer) * grip * (this.rollT > 0 ? 0.55 : 1);
    const max = FLY.side * (0.85 + 0.15 * grip) * (this.braking ? FLY.brakeSide : 1);
    this.vx = damp(this.vx, steer * max, answer, dt);
    // Corners throw you wide; the air brake holds you in.
    const kh = this.track.curve(this.s);
    this.vx -= kh * this.v * this.v * FLY.throwOut * (this.braking ? 0.45 : 1) * dt;
    if (this.gustT > 0) this.vx += this.gust * dt;
    this.x += this.vx * dt;
    // Holding the brake through a corner banks a drift; letting go spends it.
    if (this.braking && Math.abs(steer) > 0.3 && Math.abs(this.vx) > 6) {
      this.driftT += dt;
      this.cornerDrift += dt;
    } else if (!this.braking && this.driftT > 0) {
      if (this.driftT > 0.45) {
        const p = clamp(this.driftT / 1.4, 0.35, 1);
        this.addBoost(BOOST.drift * p);
        this.padT = Math.max(this.padT, 0.35 + p * 0.55);
        this.emit('drift', p);
      }
      this.driftT = 0;
    }
    const edge = this.track.halfAt(this.s) - FLY.rail;
    const was = this.scraping;
    this.scraping = false;
    if (Math.abs(this.x) > edge) {
      const side = Math.sign(this.x);
      if (this.vx * side > 14) this.vx *= -0.28;
      else this.vx = Math.min(0, this.vx * side) * side;
      this.x = side * edge;
      this.scrape(dt, was, side);
    }
    const isle = this.track.island(this.s);
    if (isle > 0 && Math.abs(this.x) < isle + FLY.rail) {
      const side = this.x >= 0 ? 1 : -1;
      this.x = side * (isle + FLY.rail);
      if (this.vx * side < 0) this.vx *= -0.25;
      this.scrape(dt, was, -side);
    }
    const lean = clamp(this.vx / FLY.side, -1.3, 1.3) * 0.62 + this.steerIn * 0.32;
    this.bank = damp(this.bank, lean, 11, dt);
  }

  private scrape(dt: number, was: boolean, side: number) {
    this.scraping = true;
    this.cornerClean = false;
    if (this.state !== 'go') return;
    if (!was) this.emit('scrape', side);
    this.v -= this.v * 0.34 * dt;
    if (this.overT <= 0 && this.grace <= 0) this.damage(HIT.scrape * dt, false);
  }

  private vertical(dt: number, input: Input) {
    const gap = this.overGap(this.s);
    if (gap >= 0) {
      // Thrown across: the arc is the same whatever you do, so all there is to think about is steering.
      if (!this.leaping) this.emit('leap');
      this.leaping = this.air = true;
      this.slamming = false;
      this.stats.air += dt;
      this.vy = SCENE.leap * 4 * (1 - 2 * gap);
      this.y = FLY.hover + SCENE.leap * 4 * gap * (1 - gap);
      return;
    }
    if (this.leaping) {
      this.leaping = this.air = false;
      this.y = FLY.hover;
      this.vy = 0;
      this.emit('land', 1.4);
    }
    if (input.hop) this.hopBuf = FLY.buffer;
    else this.hopBuf = Math.max(0, this.hopBuf - dt);
    this.diving = input.dive;
    const pull = this.def.gravity ?? 1;
    if (!this.air) {
      const crest = -this.track.crest(this.s) * this.v * this.v;
      if (this.hopBuf > 0) {
        this.vy = FLY.hop;
        this.air = true;
        this.floatT = 0;
        this.airT = 0;
        this.hopBuf = 0;
        this.slamming = false;
        this.emit('hop');
      } else if (crest > FLY.gravity * pull * 0.95 && this.v > 120 && !this.diving) {
        // The road falls away faster than you do.
        this.air = true;
        this.airT = 0;
        this.floatT = FLY.floatFor;
        this.vy = 4;
        this.slamming = false;
        this.emit('hop', 1);
      } else {
        const want = this.diving ? FLY.duck : FLY.hover + Math.sin(this.time * 2.3) * 0.06;
        this.y = damp(this.y, want, 16, dt);
        this.vy = 0;
      }
    } else {
      this.airT += dt;
      this.stats.air += dt;
      let g = FLY.gravity * pull;
      if (input.up && this.floatT < FLY.floatFor && this.vy > -6) {
        this.floatT += dt;
        g *= FLY.float;
      }
      // Corners in the vertical: a crest keeps you up, a dip pulls you in.
      g += clamp(this.track.crest(this.s) * this.v * this.v, -46, 90);
      if (this.diving && !this.slamming && this.airT > 0.08) {
        this.slamming = true;
        this.vy = -FLY.slam;
      }
      this.vy -= g * dt;
      this.y += this.vy * dt;
      const floor = this.diving ? FLY.duck : FLY.hover;
      if (this.y <= floor) {
        this.y = floor;
        this.air = false;
        if (this.slamming) this.slam();
        else this.emit('land', clamp(-this.vy / 40, 0, 1.4));
        this.vy = 0;
        this.slamming = false;
      }
    }
  }

  /** Coming down hard: a shockwave that pops mines and swats anything flying low in front of you. */
  private slam() {
    this.emit('slam', 1);
    for (let i = this.cursor; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.s > this.s + 55) break;
      if (it.kind === 'mine' && !this.gone[i] && Math.abs(it.x - this.x) < 13) this.popItem(i);
    }
    for (const b of this.bodies) {
      if (b.alive && b.t > b.arm && b.hp > 0 && b.s > this.s && b.s < this.s + 55 && Math.abs(b.x - this.x) < 13) this.hitBody(b, 80);
    }
  }

  private timers(dt: number) {
    this.grace = Math.max(0, this.grace - dt);
    this.bubT = Math.max(0, this.bubT - dt);
    this.bubCool = Math.max(0, this.bubCool - dt);
    this.hurtT += dt;
    if (this.hurtT > HIT.regenAfter && this.shield < this.kit.shield) this.shield = Math.min(this.kit.shield, this.shield + (this.kit.regen * dt) / this.wear);
    if (this.rack < this.kit.rack) {
      this.reloadT += dt;
      if (this.reloadT >= this.kit.reload) {
        this.reloadT = 0;
        this.rack++;
      }
    } else this.reloadT = 0;
    if (this.combo > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) {
        // It slips a step at a time, so one quiet corner doesn't cost the lot.
        this.combo = Math.max(0, this.combo - COMBO.step);
        this.comboT = this.combo > 0 ? COMBO.hold * 0.45 : 0;
      }
    }
    if (this.overT > 0) {
      this.overT -= dt;
      this.over = (this.overT / this.kit.overTime) * OVER.max;
      if (this.overT <= 0) {
        this.over = 0;
        this.overT = 0;
        this.grace = 0.8;
        this.emit('overend');
      }
    }
    if (this.flipT > 0) {
      this.flipT -= dt;
      if (this.flipT <= 0) this.emit('flipend');
    }
    this.flip = approach(this.flip, this.flipT > 0 ? 1 : 0, dt * 2.2);
    this.gustT = Math.max(0, this.gustT - dt);
  }

  // ------------------------------------------------------------------------------------------- set pieces

  private stepScenes(dt: number) {
    this.scene = null;
    for (let n = 0; n < this.scenes.length; n++) {
      const q = this.scenes[n];
      if (q.phase === 3) continue;
      if (q.phase < 2) {
        // Where you are drives it, with a creep so it never stands still while you're being put back together.
        const by = (this.s + SCENE.hit - q.s) / SCENE.pace;
        q.t = Math.max(q.phase ? Math.min(-0.01, q.t + dt * 0.1) : -99, Math.min(0, by));
        if (q.phase === 0 && q.t >= -q.def.lead) {
          q.phase = 1;
          this.emit('scene', 1, q.side, q.s, 0, 0, q.def.id);
        }
        if (by >= 0) {
          q.phase = 2;
          q.t = 0;
          this.emit('scene', 2, q.side, q.s, 0, 0, q.def.id);
          this.field?.caught(q);
        }
      } else q.t += dt;
      if (!q.phase) continue;
      this.scene = q;
      for (let i = q.i0; i < q.i1; i++) {
        const it = this.items[i];
        if (this.gone[i] !== 2 || q.t < it.live) continue;
        this.gone[i] = 0;
        if (it.kind !== 'ring' && it.kind !== 'pad') this.emit('thud', i, it.w, it.s, it.x, it.y, it.kind);
      }
      if (q.t > -SCENE.hush && this.s < q.s + q.def.len) {
        this.busy = Math.max(this.busy, this.time + 0.25);
        // Sidekicks know when to be somewhere else.
        if (q.phase === 1) for (const f of this.foes) if (f.alive && f.id === 'sidekick' && f.state === 'fight') {
          f.state = 'leave';
          f.t = 0;
        }
      }
      if (this.s > q.s + q.def.len + 60) {
        q.phase = 3;
        this.emit('scene', 3, q.side, q.s, 0, 0, q.def.id);
      }
    }
  }
  /** Part of a set piece that's about to land there: not solid yet, but no place to be. */
  looming(i: number): boolean {
    return this.gone[i] === 2 && !!this.scene && this.scene.phase > 0 && this.scene.t > this.items[i].live - SCENE.mark;
  }
  /** How far across the missing road s is, 0..1, or -1 when there's road there. */
  overGap(s: number): number {
    const q = this.scene;
    const g = q?.def.gap;
    if (!q || !g || q.t < -1.2 || s <= q.s + g[0] || s >= q.s + g[1]) return -1;
    return (s - q.s - g[0]) / (g[1] - g[0]);
  }

  // ------------------------------------------------------------------------------------------- the course

  /** Movers swing on the run's clock, so they're in the same place every time you get there at the same pace. */
  itemX(it: Item): number {
    return it.kind === 'mover' ? Math.sin(this.time * it.rate * 2 + it.phase) * it.swing : it.x;
  }

  private course() {
    const { items, gone } = this;
    while (this.cursor < items.length && items[this.cursor].s < this.s - 12) this.cursor++;
    const step = this.v * DT;
    const magnet = this.kit.perk === 'magnet' ? 2 : 1;
    for (let i = this.cursor; i < items.length; i++) {
      const it = items[i];
      if (it.s > this.s + 14) break;
      if (gone[i]) continue;
      const x = this.itemX(it);
      const dx = Math.abs(x - this.x);
      const dy = Math.abs(it.y - this.y);
      const ds = it.s - this.s;
      switch (it.kind) {
        case 'cell':
          if (Math.abs(ds) < 5 && dx < 3.6 * magnet && dy < 2.6 * magnet) {
            gone[i] = 1;
            this.stats.cells++;
            this.addBoost(BOOST.cell);
            this.score += SCORE.cell * this.mult;
            if (this.combo > 0) this.comboT = Math.max(this.comboT, 1.6);
            this.emit('cell', this.stats.cells, 0, it.s, x, it.y);
          }
          continue;
        case 'pad':
          if (Math.abs(ds) < 5 && dx < it.w + 1.2 && this.y < 3.4) {
            gone[i] = 1;
            this.padT = Math.max(this.padT, 1.1);
            this.v = Math.max(this.v, FLY.cruise * 1.12);
            this.addBoost(BOOST.pad);
            this.emit('pad', 0, 0, it.s, x, 0);
          }
          continue;
        case 'repair':
        case 'ammo':
          if (Math.abs(ds) < 5 && dx < 4.4 && dy < 3.4) {
            gone[i] = 1;
            if (it.kind === 'repair') this.shield = Math.min(this.kit.shield, this.shield + (this.kit.shield * 0.35) / Math.sqrt(this.wear));
            else this.rack = this.kit.rack;
            this.emit(it.kind, 0, 0, it.s, x, it.y);
          }
          continue;
        case 'ring':
          if (ds <= 0 && ds > -step - 0.01) {
            if (dx < it.w && dy < it.h) {
              gone[i] = 1;
              this.stats.rings++;
              this.addBoost(BOOST.ring);
              this.addOver(OVER.ring);
              this.padT = Math.max(this.padT, 0.45);
              this.emit('ring', this.points(SCORE.ring), 0, it.s, x, it.y);
            }
          }
          continue;
        default:
      }
      if (it.kind === 'mine' ? Math.abs(ds) > 2.6 : ds > 1.8 || ds < -step - 1.8) continue;
      const gapX = dx - it.w - 1.8;
      let gapY: number;
      if (it.kind === 'beam') gapY = BEAM_Y - (this.y + (this.diving ? 0.4 : 0.7));
      else if (it.kind === 'low') gapY = this.y - 0.7 - LOW_H;
      else gapY = dy - it.h - 0.7;
      const kind = it.kind === 'low' ? HIT.mercy.low : it.kind === 'beam' && this.diving ? HIT.mercy.beam : 0;
      if (gapX < -HIT.mercy.side && gapY < -kind) {
        if (this.grace > 0 && this.overT <= 0) continue;
        if (this.overT > 0 || this.bubT > 0 || it.kind === 'mine') this.popItem(i);
        if (this.overT <= 0) this.crash(HIT[it.kind as 'low'], it.kind, it.s, x);
        gone[i] = 1;
      } else if (ds <= 0 && ds > -step - 0.01 && this.state === 'go') {
        // Level with it: was that close?
        const near = Math.max(gapX, gapY);
        if (near < 2.1 && !(it.kind === 'low' && gapX < 0 && gapY > 1.6)) this.nearMiss(it.s, x);
      }
    }
  }

  nearMiss(s: number, x: number) {
    const m = this.kit.perk === 'showoff' ? 2 : 1;
    this.stats.near++;
    this.addBoost(BOOST.near);
    this.addOver(OVER.near * m);
    this.emit('near', this.points(SCORE.near * m), Math.sign(x - this.x) || 1, s, x, this.y);
  }

  /** Blows up a mine, or anything solid that overdrive flies through. */
  popItem(i: number) {
    const it = this.items[i];
    this.gone[i] = 1;
    this.emit('pop', this.points(SCORE.mine), 0, it.s, this.itemX(it), it.y, it.kind);
  }

  // ------------------------------------------------------------------------------------------- damage

  /** Something just broke on the bubble. */
  private parry(s: number, x: number, y = this.y) {
    const perfect = BUBBLE.time - this.bubT <= BUBBLE.perfect;
    if (perfect) this.bubCool = Math.min(this.bubCool, BUBBLE.quick);
    this.grace = Math.max(this.grace, BUBBLE.grace);
    this.stats.parries++;
    this.addBoost(BOOST.near);
    this.addOver(OVER.near * (perfect ? 2 : 1));
    this.emit('parry', this.points(perfect ? SCORE.perfect : SCORE.parry), perfect ? 1 : 0, s, x, y);
  }

  crash(dmg: number, id: string, s = this.s, x = this.x) {
    if (this.grace > 0 || this.overT > 0 || this.state !== 'go') return;
    if (this.bubT > 0) return this.parry(s, x);
    this.v *= HIT.keep;
    this.stats.crashes++;
    this.combo = Math.floor(this.combo / 2);
    this.grace = HIT.grace;
    this.vx += Math.sign(this.x - x || 1) * 12;
    this.emit('crash', dmg, 0, s, x, this.y, id);
    this.damage(dmg, true);
  }

  damage(n: number, felt: boolean) {
    if (this.state !== 'go' || this.overT > 0 || this.wreckT > 0) return;
    this.shield -= n * (1 + this.stage * CLIMB.hurt);
    this.hurtT = 0;
    if (felt) this.emit('hurt', n);
    if (this.shield > 0) return;
    this.shield = 0;
    this.stats.wrecks++;
    this.combo = 0;
    this.chain = 0;
    this.wingT = 0;
    this.boosting = false;
    if (this.mode === 'survival') {
      this.state = 'dead';
      this.endT = 0;
      this.emit('dead');
    } else {
      this.wreckT = HIT.wreckTime;
      this.emit('wreck');
    }
  }

  private respawn() {
    this.wreckT = 0;
    this.shield = this.kit.shield;
    this.v = HIT.respawnSpeed;
    this.grace = 2.6;
    const isle = this.track.island(this.s);
    this.x = isle > 0 ? isle + 6 : 0;
    this.vx = 0;
    this.y = FLY.hover;
    this.vy = 0;
    this.air = false;
    for (const b of this.bodies) b.alive = false;
    for (const z of this.zones) z.alive = false;
    this.emit('respawn');
  }

  // ------------------------------------------------------------------------------------------- guns

  /** Picks what the assist leans toward: the nearest thing to where you're pointing, villains before furniture. */
  private pickTarget(input: Input) {
    let best = 0;
    let bestScore = 1;
    const free = input.aimX !== 0 || input.aimY !== 0;
    const flip = this.flip > 0.5 ? -1 : 1;
    const consider = (id: number, d: number, x: number, y: number, bias: number) => {
      if (d < 12 || d > 330) return;
      const px = this.x + (free ? (input.aimX * flip * d) / 100 : this.vx * 0.1);
      const py = free ? this.y + (input.aimY * flip * d) / 100 : y;
      const cone = (free ? 9 : 15) + d * 0.06;
      const q = Math.hypot(x - px, (y - py) * 0.8) / cone + bias + (id === this.target ? -0.14 : 0) + d * 0.0006;
      if (q < bestScore) {
        bestScore = q;
        best = id;
      }
    };
    for (let i = 0; i < this.foes.length; i++) {
      const f = this.foes[i];
      if (f.alive && f.state !== 'dying' && f.d > 0) consider(i + 1, f.d, f.x, f.y + (f.boss ? 0 : 0.4), f.boss ? -0.25 : -0.1);
    }
    if (this.field)
      for (const q of this.field.rivals) if (q.state === 'race' && q.safeT <= 0) consider(RIVAL + q.i, q.s - this.s, q.x, q.y, 0.06);
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      if (b.alive && b.hp > 0 && b.t > b.arm * 0.6) consider(-(i + 1), b.s - this.s, b.x, b.y, b.kind === 'mirror' ? 0.35 : -0.2);
    }
    for (let i = this.cursor; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.s > this.s + 230) break;
      if (it.kind === 'mine' && !this.gone[i]) consider(1000 + i, it.s - this.s, it.x, it.y, 0.12);
    }
    if (best !== this.target) this.lockT = 0;
    this.target = best;
  }

  /** Where a target is now, into aimX/aimY/aimD. False if it's gone. */
  private locate(id: number): boolean {
    if (id >= 1000) {
      const i = id - 1000;
      const it = this.items[i];
      if (!it || this.gone[i]) return false;
      this.aimX = it.x;
      this.aimY = it.y;
      this.aimD = it.s - this.s;
      return this.aimD > 0;
    }
    if (id >= RIVAL) {
      const q = this.field?.rivals[id - RIVAL];
      if (!q || q.state !== 'race' || q.safeT > 0) return false;
      this.aimX = q.x;
      this.aimY = q.y;
      this.aimD = q.s - this.s;
      return this.aimD > 8;
    }
    if (id > 0) {
      const f = this.foes[id - 1];
      if (!f?.alive || f.state === 'dying') return false;
      this.aimX = f.x;
      this.aimY = f.y;
      this.aimD = f.d;
      return true;
    }
    if (id < 0) {
      const b = this.bodies[-id - 1];
      if (!b?.alive || b.hp <= 0) return false;
      this.aimX = b.x;
      this.aimY = b.y;
      this.aimD = b.s - this.s;
      return this.aimD > 0;
    }
    return false;
  }

  private guns(dt: number, input: Input) {
    if (input.parry && this.bubCool <= 0) {
      this.bubT = BUBBLE.time;
      this.bubCool = BUBBLE.time + BUBBLE.cool;
      this.emit('bubble');
    }
    this.pickTarget(input);
    if (!this.locate(this.target)) {
      this.target = 0;
      const flip = this.flip > 0.5 ? -1 : 1;
      this.aimX = this.x + input.aimX * flip;
      this.aimY = Math.max(1, this.y + input.aimY * flip);
      this.aimD = 100;
    } else this.lockT += dt;
    this.fireT -= dt;
    const hot = this.overT > 0;
    if (input.fire && this.fireT <= 0) {
      this.fireT = MISSILE.every / (hot ? 1.8 : 1);
      if (this.rack > 0) {
        this.rack--;
        this.stats.shots++;
        this.launch(1);
      } else if (!this.wasFire) this.emit('empty');
    }
    this.wasFire = input.fire;
    if (input.over && this.over >= OVER.max && this.overT <= 0) this.overdrive();
    if (hot) {
      this.overMissile -= dt;
      if (this.overMissile <= 0) {
        this.overMissile = 0.45;
        this.launch(1);
      }
    }
  }

  overdrive() {
    this.overT = this.kit.overTime;
    this.over = OVER.max;
    this.overMissile = 0.2;
    this.emit('over');
  }

  private launch(n: number) {
    for (let i = 0; i < n; i++) {
      const b = this.spawnBolt(0);
      if (!b) return;
      const side = (this.side = -this.side);
      b.missile = true;
      b.d = 3;
      b.x = this.x + side * 1.6;
      b.y = this.y;
      b.vd = 130;
      b.vx = side * (14 + this.rand() * 10);
      b.vy = 9 + this.rand() * 10;
      b.dmg = MISSILE.dmg * this.kit.power;
      b.target = this.target;
    }
    this.emit('missile', n);
  }

  spawnBolt(side: number): Bolt | null {
    for (const b of this.bolts) {
      if (b.alive) continue;
      b.alive = true;
      b.side = side;
      b.missile = false;
      b.t = 0;
      b.target = 0;
      b.pierce = false;
      b.color = '';
      return b;
    }
    return null;
  }

  private stepBolts(dt: number) {
    for (const b of this.bolts) {
      if (!b.alive) continue;
      b.t += dt;
      if (b.side === 1) {
        // Theirs: straight at where you were.
        b.d -= b.vd * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.d < -8) {
          b.alive = false;
          continue;
        }
        if (Math.abs(b.d) < 3.4) {
          const dx = Math.abs(b.x - this.x);
          const dy = Math.abs(b.y - this.y);
          if ((this.rollT > 0 || this.bubT > 0) && dx < 5.5 && dy < 5) {
            // Rolled through it, or it met the bubble: it's yours now, and it knows where it came from.
            b.side = 2;
            b.vd = 420;
            b.t = 0;
            b.target = this.nearestFoe();
            b.dmg = 60 * (this.kit.perk === 'deflector' ? 3 : 1);
            this.stats.deflects++;
            this.addOver(OVER.near);
            if (this.bubT > 0) this.parry(this.s, b.x, b.y);
            else this.emit('deflect', this.points(SCORE.deflect), 0, this.s, b.x, b.y);
          } else if (dx < 2.2 && dy < 1.5 && this.grace <= 0) {
            b.alive = false;
            this.damage(b.dmg, true);
            this.emit('boom', 0.35, 0, this.s, b.x, b.y, 'bolt');
          }
        }
        continue;
      }
      // Yours.
      if (b.t > (b.missile ? 4 : 0.9)) {
        if (b.missile) this.emit('boom', 0.4, 0, this.s + b.d, b.x, b.y, 'missile');
        b.alive = false;
        continue;
      }
      if (b.missile && b.target === 0 && b.t > 0.2) b.target = this.nearestFoe();
      let tx = 0;
      let ty = 0;
      let td = -1;
      if (b.target >= 1000) {
        const i = b.target - 1000;
        if (this.items[i] && !this.gone[i]) {
          tx = this.items[i].x;
          ty = this.items[i].y;
          td = this.items[i].s - this.s;
        }
      } else if (b.target >= RIVAL) {
        const q = this.field?.rivals[b.target - RIVAL];
        if (q && q.state === 'race') {
          tx = q.x;
          ty = q.y;
          td = q.s - this.s;
        }
      } else if (b.target > 0) {
        const f = this.foes[b.target - 1];
        if (f.alive && f.state !== 'dying') {
          tx = f.x;
          ty = f.y;
          td = f.d;
        }
      } else if (b.target < 0) {
        const k = this.bodies[-b.target - 1];
        if (k.alive && k.hp > 0) {
          tx = k.x;
          ty = k.y;
          td = k.s - this.s;
        }
      }
      if (td > b.d) {
        const tof = Math.max(0.03, (td - b.d) / Math.max(60, b.vd));
        const k = b.missile ? clamp(b.t * 9, 0, 10) : b.side === 2 ? 14 : 8;
        b.vx = damp(b.vx, (tx - b.x) / tof, k, dt);
        b.vy = damp(b.vy, (ty - b.y) / tof, k, dt);
      } else if (b.missile) {
        b.vx = damp(b.vx, 0, 2, dt);
        b.vy = damp(b.vy, 0, 2, dt);
      }
      if (b.missile) b.vd = Math.min(330, b.vd + 420 * dt);
      const from = b.d;
      b.d += b.vd * dt;
      b.x += b.vx * dt;
      b.y = Math.max(0.6, b.y + b.vy * dt);
      this.boltHits(b, from);
    }
  }

  private boltHits(b: Bolt, from: number) {
    const reach = b.missile ? 3 : 1.6;
    for (const f of this.foes) {
      if (!f.alive || f.state === 'dying' || f.d < from - 2 || f.d > b.d + 2) continue;
      if (Math.abs(f.x - b.x) < f.def.w + reach && Math.abs(f.y - b.y) < f.def.h + reach) {
        this.stats.hits++;
        this.hitFoe(f, b.dmg, b.x, b.y);
        if (b.missile) this.emit('boom', 0.8, 0, this.s + f.d, b.x, b.y, 'missile');
        if (!b.pierce) {
          b.alive = false;
          return;
        }
        b.target = 0;
      }
    }
    if (this.field)
      for (const q of this.field.rivals) {
        const d = q.s - this.s;
        if (q.state === 'spin' || q.safeT > 0 || d < Math.max(8, from - 2) || d > b.d + 2) continue;
        if (Math.abs(q.x - b.x) > 2 + reach || Math.abs(q.y - b.y) > 1.3 + reach) continue;
        this.stats.hits++;
        this.emit('hit', b.dmg, 0, q.s, b.x, b.y, 'rival');
        this.field.hit(q, b.dmg);
        if (b.missile) this.emit('boom', 0.6, 0, q.s, b.x, b.y, 'missile');
        if (!b.pierce) {
          b.alive = false;
          return;
        }
      }
    for (const k of this.bodies) {
      if (!k.alive || k.hp <= 0 || k.t < k.arm * 0.6) continue;
      const d = k.s - this.s;
      if (d < from - 2 || d > b.d + 2) continue;
      if (Math.abs(k.x - b.x) < k.w + reach && Math.abs(k.y - b.y) < k.h + reach) {
        if (k.kind === 'mirror' && !b.missile) {
          // Straight back at you, slower.
          this.emit('reflect', 0, 0, k.s, b.x, b.y);
          b.side = 1;
          b.vd = 120;
          b.vx = (this.x - b.x) / (d / 120);
          b.vy = (this.y - b.y) / (d / 120);
          b.dmg = HIT.bolt * 0.6;
          b.color = '#ff8adf';
          b.t = 0;
          // Only one shot in four survives the trip, or the scatter gun is suicide.
          if (this.rand() > 0.25) b.alive = false;
          return;
        }
        this.stats.hits++;
        this.hitBody(k, b.dmg);
        if (!b.pierce) {
          b.alive = false;
          return;
        }
      }
    }
    if (b.y > 5 && !b.missile) return;
    for (let i = this.cursor; i < this.items.length; i++) {
      const it = this.items[i];
      const d = it.s - this.s;
      if (d > b.d + 2) break;
      if (it.kind !== 'mine' || this.gone[i] || d < from - 2) continue;
      if (Math.abs(it.x - b.x) < 3 && Math.abs(it.y - b.y) < 3.2) {
        this.stats.hits++;
        this.popItem(i);
        if (!b.pierce) {
          b.alive = false;
          return;
        }
      }
    }
  }

  nearestFoe(): number {
    let best = 0;
    let bd = 1e9;
    for (let i = 0; i < this.foes.length; i++) {
      const f = this.foes[i];
      if (!f.alive || f.state === 'dying') continue;
      const d = f.d + Math.abs(f.x - this.x) - (f.boss ? 0 : 30);
      if (d < bd) {
        bd = d;
        best = i + 1;
      }
    }
    if (best || !this.field) return best;
    // No villains about: the nearest cadet in front will do.
    bd = 200;
    for (const q of this.field.rivals) {
      const d = q.s - this.s;
      if (q.state !== 'race' || q.safeT > 0 || d < 12 || d > bd) continue;
      bd = d;
      best = RIVAL + q.i;
    }
    return best;
  }

  // ------------------------------------------------------------------------------------------- streaks

  private addChain(n: number) {
    // What a streak does for you doesn't count toward the next one.
    if (this.sweeping) return;
    const was = this.chain;
    this.chain += n;
    this.stats.chain = Math.max(this.stats.chain, this.chain);
    this.emit('chain', this.chain, n);
    const got = earned(was, this.chain);
    // The slot keeps the better of what's in it and what's just been won.
    if (got > this.held) {
      this.held = got;
      this.emit('earn', got);
    }
  }
  /** You put a rival out of it for a moment. Returns what it paid. */
  takedown(): number {
    this.stats.spins++;
    this.addBoost(BOOST.kill);
    this.addOver(OVER.kill);
    this.addChain(STREAK.rival);
    return this.points(300);
  }

  private spend() {
    if (this.held < 0 || this.wreckT > 0) return;
    const i = this.held;
    this.held = -1;
    this.emit('streak', i);
    if (i === 0) {
      this.wingT = STREAK.wingTime;
      this.wingFire = 0.5;
    } else if (i === 1) this.wave = 0;
    else {
      this.day = 0;
      this.dayTick = 0;
    }
  }

  /** Metres ahead the strike is landing right now (0 while it's still coming). */
  get dayAt(): number {
    return this.day < STREAK.dayWait ? 0 : STREAK.dayNear + (this.day - STREAK.dayWait) * STREAK.daySpeed;
  }

  private streaks(dt: number) {
    if (this.wingT > 0) {
      this.wingT -= dt;
      this.wingFire -= dt;
      if (this.wingFire <= 0) {
        this.wingFire = STREAK.wingEvery;
        const t = this.nearestFoe();
        const b = t ? this.spawnBolt(0) : null;
        if (b) {
          const side = this.stats.shots++ % 2 ? 1 : -1;
          b.d = 6;
          b.x = this.x + side * 6.5;
          b.y = this.y + 1.6;
          b.vd = 430;
          b.vx = b.vy = 0;
          b.dmg = STREAK.wingDmg * this.kit.power;
          b.target = t;
          b.color = '#7dffb0';
        }
      }
      if (this.wingT <= 0) this.emit('streakend', 0);
    }
    this.sweeping = true;
    if (this.wave >= 0) {
      const from = this.wave;
      this.wave += STREAK.waveSpeed * dt;
      this.sweepRoad(from, this.wave, true);
      for (const f of this.foes) {
        if (!f.alive || f.state === 'dying' || f.d < from || f.d >= this.wave) continue;
        // Whatever they were winding up is gone.
        f.atk = '';
        f.next = Math.max(f.next, 2.4);
        this.hitFoe(f, STREAK.waveDmg, f.x, f.y);
      }
      if (this.wave > STREAK.waveReach) {
        this.wave = -1;
        this.emit('streakend', 1);
      }
    }
    if (this.day >= 0) {
      const from = this.dayAt;
      this.day += dt;
      const at = this.dayAt;
      if (at > 0) {
        this.sweepRoad(from ? from - STREAK.dayReach * 0.4 : 0, at + STREAK.dayReach * 0.7, false);
        this.dayTick -= dt;
        const tick = this.dayTick <= 0;
        if (tick) {
          this.dayTick = 0.12;
          this.emit('dayhit', at, 0, this.s + at, 0, 0);
          for (const f of this.foes) {
            // It finds them wherever they've got to: nobody hovers out of the way of the sun.
            if (!f.alive || f.state === 'dying' || (Math.abs(f.d - at) > STREAK.dayReach && this.day < STREAK.dayWait + 0.6)) continue;
            this.hitFoe(f, (f.boss ? STREAK.dayBoss : STREAK.dayDmg) * 0.12, f.x, f.y);
          }
        }
      }
      if (this.day > STREAK.dayWait + STREAK.dayTime) {
        this.day = -1;
        this.emit('streakend', 2);
      }
    }
    this.sweeping = false;
  }

  /** Clears a stretch of road, `from` to `to` metres ahead: mines, walls, whatever's been thrown, and any rival in it. */
  private sweepRoad(from: number, to: number, soft: boolean) {
    for (let i = this.cursor; i < this.items.length; i++) {
      const it = this.items[i];
      const d = it.s - this.s;
      if (d > to) break;
      if (d < from || this.gone[i]) continue;
      // The wave only switches off what has a switch. Daybreak doesn't ask.
      if (it.kind === 'mine' || it.kind === 'laser' || it.kind === 'mover' || (!soft && (it.kind === 'pillar' || it.kind === 'low' || it.kind === 'beam'))) {
        this.gone[i] = 1;
        this.score += SCORE.mine;
        this.emit('pop', 0, 0, it.s, this.itemX(it), it.y, it.kind);
      }
    }
    for (const k of this.bodies) {
      const d = k.s - this.s;
      if (!k.alive || d < from || d > to) continue;
      k.alive = false;
      if (k.kind !== 'meteor') this.emit('pop', 0, 0, k.s, k.x, k.y, k.kind);
    }
    for (const b of this.bolts) if (b.alive && b.side === 1 && b.d >= from && b.d <= to) b.alive = false;
    for (const z of this.zones) if (z.alive && z.kind !== 'hole' && z.s1 > this.s + from && z.s0 < this.s + to) z.alive = false;
    if (this.field)
      for (const q of this.field.rivals) {
        const d = q.s - this.s;
        if (d >= from && d <= to && q.state === 'race' && q.safeT <= 0) this.field.spin(q, 1, soft ? 'wave' : 'day');
      }
  }

  hitBody(k: Body, dmg: number) {
    k.hp -= dmg;
    this.emit('hit', dmg, 0, k.s, k.x, k.y, 'body');
    if (k.hp > 0) return;
    k.alive = false;
    this.addOver(OVER.near);
    this.emit('pop', this.points(SCORE.slab), 0, k.s, k.x, k.y, k.kind);
  }

  hitFoe(f: Foe, dmg: number, x: number, y: number) {
    if (f.guard > 0 || f.state === 'enter') {
      dmg *= f.boss && f.guard > 0 ? 0 : 0.5;
      if (dmg <= 0) {
        this.emit('hit', 0, 1, this.s + f.d, x, y, 'guard');
        return;
      }
    }
    f.hp -= dmg;
    f.hitT = 0.12;
    this.stats.damage += dmg;
    this.addOver(dmg * OVER.hit);
    this.emit('hit', dmg, f.boss ? 1 : 0, this.s + f.d, x, y, 'foe');
    if (f.boss) {
      const ph = BOSSES[f.id as 'highrise'].phases;
      const n = f.phase + 1;
      if (n < ph.length && f.hp <= f.max * ph[n].from) {
        f.hp = f.max * ph[n].from;
        f.phase = n;
        f.guard = 2.2;
        f.next = 1.9;
        f.step = 0;
        f.atk = '';
        for (const k of this.bodies) k.alive = false;
        for (const z of this.zones) z.alive = false;
        this.busy = this.time + 1.4;
        this.emit('phase', n, 0, this.s + f.d, f.x, f.y, f.id);
        this.addChain(STREAK.phase);
        return;
      }
    }
    if (f.hp > 0) return;
    f.hp = 0;
    f.state = 'dying';
    f.t = 0;
    f.atk = '';
    const got = this.points(f.def.score);
    this.stats.kills++;
    this.addChain(f.id === 'sidekick' ? STREAK.kick : STREAK.villain);
    this.addBoost(f.boss ? 100 : f.id === 'sidekick' ? BOOST.kill : 40);
    if (this.kit.perk === 'scavenger') {
      this.shield = Math.min(this.kit.shield, this.shield + (f.id === 'sidekick' ? 4 : 25));
      if (this.rack < this.kit.rack && (f.id !== 'sidekick' || this.stats.kills % 3 === 0)) this.rack++;
    }
    if (f.id !== 'sidekick') {
      this.stats.villains++;
      if (!f.boss) this.addOver(OVER.villain);
      // Their tricks die with them.
      this.flipT = Math.min(this.flipT, 0.01);
      this.gustT = 0;
      for (const k of this.bodies) if (k.s > this.s + 30) k.alive = false;
      for (const z of this.zones) if (z.kind !== 'hole') z.alive = false;
    } else this.addOver(OVER.kill);
    this.emit(f.boss ? 'bosskill' : 'kill', got, this.stats.kills, this.s + f.d, f.x, f.y, f.id);
    if (f.boss) {
      this.bossDown = true;
      // The way home: overdrive on the house.
      this.overdrive();
    }
  }

  // ------------------------------------------------------------------------------------------- villains arriving

  private encounters() {
    const f = this.def.fights[this.fight];
    if (f && this.s >= f.at * this.track.length) {
      this.fight++;
      let kicks = 0;
      let big = 0;
      for (const id of f.foes) if (id === 'sidekick') kicks++;
      let k = 0;
      for (const id of f.foes) {
        if (id === 'sidekick') this.spawnFoe(id, k++, kicks);
        else this.spawnFoe(id, big++, 1);
      }
    }
    const b = this.def.boss;
    if (b && !this.bossMet && this.s >= b.at * this.track.length) {
      this.bossMet = true;
      for (const x of this.foes) if (x.alive && x.state !== 'dying') x.state = 'leave';
      this.spawnFoe(b.id, 0, 1);
    }
  }

  spawnFoe(id: AnyFoe, slot: number, of: number): Foe | null {
    const f = this.foes.find((q) => !q.alive);
    if (!f) return null;
    const def = foeDef(id);
    const heat = this.def.heat;
    f.alive = true;
    f.id = id;
    f.def = def;
    f.boss = isBoss(id);
    // Tougher as the heat rises; Survival bosses also grow with the stage.
    f.max = f.hp = def.hp * (f.boss ? 0.88 + heat * 0.06 + (this.mode === 'survival' ? this.stage * 0.05 - 0.1 : 0) : 0.85 + heat * 0.12);
    f.d = f.boss ? 460 : 380 + slot * 24;
    const spread = of > 1 ? (slot / (of - 1) - 0.5) * 2 : slot ? (slot % 2 ? 0.6 : -0.6) : 0;
    f.x = spread * 26;
    f.y = def.height + 34;
    f.tx = spread * 11;
    f.ty = def.height;
    f.vx = 0;
    f.state = 'enter';
    f.t = 0;
    f.atk = '';
    f.atkT = 0;
    f.next = f.boss ? 3.4 : id === 'sidekick' ? 1.6 + slot * 0.5 : 1.7 + slot * 1.6;
    f.step = 0;
    f.phase = 0;
    f.guard = f.boss ? 2.6 : 0;
    f.hitT = 0;
    f.slot = slot;
    f.seed = this.rand() * 100;
    if (id !== 'sidekick') this.emit('meet', f.boss ? 1 : 0, 0, this.s + f.d, f.x, f.y, id);
    else if (slot === 0) this.emit('meet', 0, 0, this.s + f.d, f.x, f.y, id);
    return f;
  }

  spawnBody(kind: BodyKind): Body | null {
    for (const b of this.bodies) {
      if (b.alive) continue;
      b.alive = true;
      b.kind = kind;
      b.t = 0;
      b.arm = 0;
      b.life = 8;
      b.vs = b.vx = b.vy = 0;
      b.hp = 0;
      b.dmg = 20;
      b.passed = false;
      b.rel = false;
      b.l = 1.5;
      b.seed = this.rand();
      return b;
    }
    return null;
  }
  spawnZone(kind: ZoneKind): Zone | null {
    for (const z of this.zones) {
      if (z.alive) continue;
      z.alive = true;
      z.kind = kind;
      z.t = 0;
      z.hit = false;
      z.dmg = 20;
      z.color = '#ff3b30';
      return z;
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------- style

  private corners() {
    const cs = this.track.corners;
    const c = cs[this.cornerI];
    if (!c || this.s < c.s0) {
      this.cornerDrift = 0;
      this.cornerClean = true;
      return;
    }
    if (this.s >= c.s1) {
      if (this.cornerClean && this.cornerDrift > 0.35 && this.state === 'go') {
        this.stats.corners++;
        this.addOver(OVER.near * 2);
        this.emit('corner', this.points(SCORE.corner));
      }
      this.cornerI++;
      this.cornerDrift = 0;
      this.cornerClean = true;
    }
  }

  private record(dt: number) {
    if (this.state !== 'go' || this.mode !== 'race') return;
    this.trailT -= dt;
    if (this.trailT > 0 || this.trailN >= this.trail.length / 4) return;
    this.trailT += 0.1;
    const i = this.trailN * 4;
    this.trail[i] = this.s;
    this.trail[i + 1] = this.x;
    this.trail[i + 2] = this.y;
    this.trail[i + 3] = this.bank;
    this.trailN++;
  }
}

function newFoe(): Foe {
  return { alive: false, id: 'sidekick', def: foeDef('sidekick'), boss: false, hp: 0, max: 1, d: 0, x: 0, y: 0, tx: 0, ty: 0, vx: 0, state: 'enter', t: 0, atk: '', atkT: 0, next: 0, step: 0, phase: 0, guard: 0, hitT: 0, slot: 0, seed: 0 };
}
function newBody(): Body {
  return { alive: false, kind: 'slab', s: 0, x: 0, y: 0, w: 1, h: 1, l: 1, vs: 0, vx: 0, vy: 0, hp: 0, dmg: 0, t: 0, arm: 0, life: 0, passed: false, seed: 0, rel: false };
}
function newZone(): Zone {
  return { alive: false, kind: 'ice', s0: 0, s1: 0, x0: 0, x1: 0, t: 0, warn: 0, live: 0, dmg: 0, hit: false, color: '' };
}
function newBolt(): Bolt {
  return { alive: false, side: 0, missile: false, d: 0, x: 0, y: 0, vd: 0, vx: 0, vy: 0, dmg: 0, t: 0, target: 0, pierce: false, color: '' };
}
