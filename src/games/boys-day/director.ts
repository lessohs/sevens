// The host's half of a run: the zombies, the stops, the money and the bus's health. Every screen draws what the
// director says; only the host's browser runs one (solo is the same with nobody else). Pure: no three.js, no DOM.
//
// What it trusts: the driver's bus pose (the driver drives; movement is client-side like the rest of the site) and
// players' hit claims and minigame results, checked for shape and range. It's co-op between friends: the checks keep a
// broken client from wrecking the run, not a determined cheat from winning it.

import { TWISTS } from './checkpoints.ts';
import { HAZARD, PARTS, ROAD, TRIAL, inTrial, makeRoute, nearby, roadNear, type Route } from './route.ts';
import {
  BUS,
  COMBO,
  comboTier,
  BOOM,
  BOSS,
  CLING,
  CLUB,
  GOLF,
  GORDIE,
  GUNS,
  HORDE,
  JOBS,
  NADE,
  ALL_PARTS,
  BJ_MAX,
  FALL,
  FLOAT,
  TRAIN,
  WINCH,
  BLOAT,
  CHARGE,
  LURK,
  MEDIC,
  PACK,
  SCARE,
  SCREAM,
  SPIT,
  Z_KINDS,
  Z_TIPS,
  kindsFor,
  BUY,
  MAX_PLAYERS,
  PLANKS,
  RUN,
  SLOT_MAX,
  WAVES,
  WAVE_NAMES,
  ZOMBIE,
  waveRate,
  waveStep,
  burnOf,
  canAuto,
  buy,
  chewOf,
  clingLoad,
  KEG,
  PIT,
  type MiniKind,
  fwdOf,
  fromBus,
  kitDamage,
  ownsGun,
  maxFuel,
  maxHp,
  newRun,
  onBus,
  scrapeSide,
  stepLean,
  tipOf,
  rng,
  toBus,
  yeetSpeedOf,
  zSpeed,
  type Bus,
  type RunState,
  type ZKind,
} from './rules.ts';

/** Running for the bus (or someone on foot), hanging off its side, leaping for it, flying (yeeted), dead. */
export type ZState = 'run' | 'climb' | 'fly' | 'dead' | 'leap' | 'lurk';
export const Z_STATES: ZState[] = ['run', 'climb', 'fly', 'dead', 'leap', 'lurk'];

export interface Zombie {
  id: number;
  k: ZKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  st: ZState;
  /** Seconds in this state. */
  t: number;
  /** Where on the bus it's going for / hanging on (bus-local). */
  side: number;
  along: number;
  /** The paint colour of whoever last hit it (-1: clean). */
  paint: number;
  /** Seconds until it can bite someone on foot again. */
  bite: number;
  /** Where a leap took off from, and how long it's in the air. */
  ox: number;
  oy: number;
  oz: number;
  lt: number;
  /** Its health when new; hits since it was last knocked off; seconds left of a screamer's frenzy; a cooldown (a
   *  spitter's next spit, a medic's next patch-up); whether it's screamed (or charged) yet. */
  max: number;
  stagger: number;
  rage: number;
  cd: number;
  used: boolean;
}

export type FxKind = 'fish' | 'yeet' | 'fore' | 'splat' | 'gordie' | 'grab' | 'hurt' | 'shake' | 'heal' | 'bump' | 'round' | 'bite' | 'clear' | 'buy' | 'leg' | 'scrape' | 'roll' | 'boom' | 'planks' | 'golf' | 'leap' | 'scream' | 'pop' | 'spit' | 'ram' | 'scare' | 'mend' | 'train' | 'fall' | 'part' | 'floatie' | 'bridge' | 'crossed' | 'combo';
export interface Fx {
  k: FxKind;
  x: number;
  y: number;
  z: number;
  /** Paint colour, the pickup or site id, or the amount. */
  n: number;
  /** Which player it's about (a bite, a crate). */
  w?: number;
}

/** Somebody off the bus: where they stand (from their own screen). */
export interface Walker {
  id: number;
  x: number;
  z: number;
}

/** Death rattles: how long a body lies there before it's tidied away (s). */
const BODY_TIME = 4;
/** Climbers get flung off a bus going faster than this (m/s), a few each second. */
const SHAKE = { speed: 15, chance: 0.18 };
/** Never more than this many zombies at once (the snapshot's size and the frame rate). */
export const Z_CAP = 120;


export class Director {
  run: RunState;
  route: Route;
  zs: Zombie[] = [];
  /** Things for every screen to show (popups, splats); the session sends and clears them. */
  fx: Fx[] = [];
  /** Lines for everyone's banner. */
  said: string[] = [];
  /** Pickups taken (and barrels blown, barricades smashed) on this leg. */
  taken = new Set<number>();
  private nextId = 1;
  /** Seconds of quiet left at the start of a leg, and until the next jump scare. */
  private hush: number = RUN.legCalm;
  private scareT: number = SCARE.every;
  /** The kinds this run has met (each is introduced once). */
  private met = new Set<ZKind>();
  /** Where the bus was last step (fuel burns by the metre), and the potholes it's just hit (no double jolts). */
  private lastXZ: { x: number; z: number } | null = null;
  private jolted = new Map<number, number>();
  private spawnAcc = 0;
  private gordieT = 0;
  private r: () => number;
  private roadHint = 0;
  private shakeT = 0;
  private walkers: readonly Walker[] = [];

  constructor(
    readonly seed: number,
    /** How many are on the bus (a smaller crew faces a smaller horde). */
    readonly crew = 1,
  ) {
    this.run = newRun(seed, crew);
    this.route = makeRoute(seed, 0);
    this.run.need = JOBS[this.route.cp.job].need(crew, 0);
    this.run.calm = WAVES.time[0];
    this.r = rng(seed ^ 0x5eed);
  }

  /** Bus distance along the road (m), from the last step. */
  busS = 0;
  /** The last bus pose the session gave `step` (for knock-off directions). */
  lastBus: Bus | null = null;
  /** How far over the bus is leaning under the weight hanging off its sides. */
  lean = 0;

  private get twist() {
    return TWISTS[this.route.cp.twist];
  }

  /** One tick: `walkers` is everyone off the bus. */
  step(dt: number, bus: Bus, walkers: readonly Walker[] = []) {
    this.chainT += dt;
    const run = this.run;
    if (run.phase === 'lost') {
      this.moveBodies(dt);
      return;
    }
    run.time += dt;
    this.lastBus = bus;
    this.walkers = walkers;
    const near = roadNear(this.route.road, bus.x, bus.z, this.roadHint);
    this.roadHint = near.i;
    this.busS = near.s;
    if (run.done && near.i >= this.route.gate.i) return this.nextLeg();
    this.checkpoint(bus);
    this.driveOver(bus);
    this.footGrab();
    this.trial(dt, near);
    this.burn(bus);
    this.potholes(bus);
    this.spawn(dt, bus);
    this.zombies(dt, bus);
    this.sides(dt, bus);
    this.gordie(dt);
    if (run.busHp <= 0 || run.rolls >= CLING.rolls) {
      run.busHp = Math.max(0, run.busHp);
      run.phase = 'lost';
      this.said.push(run.rolls >= CLING.rolls ? 'THE BUS IS ON ITS ROOF FOR GOOD.' : 'THE BUS IS TOAST.');
    }
  }

  /** Pulling up at the pit stop (under siege: the big one comes for the keg), and clearing it. */
  private checkpoint(bus: Bus) {
    const run = this.run;
    const { stop, cp } = this.route;
    const d = Math.hypot(bus.x - stop.x, bus.z - stop.z);
    if (run.phase === 'drive' && !run.done && d < RUN.parkRadius && Math.abs(bus.v) < RUN.parkSpeed) {
      run.phase = 'stop';
      run.auto = false;
      this.said.push(`${cp.name.toUpperCase()}: ${JOBS[cp.job].goal}.`);
      if (cp.job === 'rest') {
        // The floodlights come on and the horde melts back into the dark: time to chill.
        this.scatter();
        this.clear();
      } else if (run.keg <= 0 && run.prog < run.need) {
        run.keg = KEG.hp;
        const k = this.route.sites.find((q) => q.kind === 'keg');
        const b = this.add(k ? k.x + 26 : bus.x + 26, k ? k.z + 20 : bus.z + 20, 4);
        b.hp = BOSS.hp(run.stage, this.crew);
        this.said.push('SOMETHING BIG IS COMING FOR THE KEG. The horde’s right behind it.');
      }
    } else if (run.phase === 'stop' && d > RUN.parkRadius + 10) run.phase = 'drive';
    if (run.phase === 'stop' && !run.done && run.prog >= run.need) this.clear();
  }

  /** Every zombie but the big one gives up: climbers drop off, the rest melt away. */
  private scatter() {
    for (const z of this.zs) {
      if (z.k === 4 || z.st === 'dead') continue;
      if (z.st === 'climb' || z.st === 'leap') {
        z.st = 'fly';
        z.hp = 0;
        z.t = 0;
        z.vx = z.vz = 0;
        z.vy = 3;
      } else if (z.st === 'run' || z.st === 'lurk') {
        z.st = 'dead';
        z.t = BODY_TIME;
      }
    }
  }

  /** The stop's clear: the prizes, a patch-up, and the gate opens. */
  private clear() {
    const run = this.run;
    const { cp, stop } = this.route;
    run.done = true;
    const scrap = Math.round((RUN.clear + RUN.clearPer * run.stage) * this.twist.pay);
    this.payAll(scrap);
    const before = run.busHp;
    run.busHp = Math.min(maxHp(run), run.busHp + RUN.patch);
    this.fx.push({ k: 'clear', x: stop.x, y: 3, z: stop.z, n: scrap });
    this.fx.push({ k: 'heal', x: stop.x, y: 2, z: stop.z, n: Math.round(run.busHp - before) });
    this.said.push(
      cp.job === 'boss'
        ? `THE SIEGE IS OVER! +${scrap} scrap each. It’s a pit stop now: the shop, the range, the dock.`
        : `${cp.name.toUpperCase()}: a pit stop. +${scrap} scrap each. Hit the shop, the range or the dock; drive on when you’re ready.`,
    );
    if (!run.gordie) {
      run.gordie = true;
      this.said.push('GORDIE hitches a ride! He’s on the bus, shooting out of both sides.');
    }
    const gun = GUNS.find((g) => g.unlock === run.stage + 1);
    if (gun) this.said.push(`NEW GUN: ${gun.name.toUpperCase()}! Q / D-pad right to switch.`);
  }

  /** The bus drives itself (or stops doing so). Not while it's parked: pull away first. */
  setAuto(on: boolean) {
    this.run.auto = on && canAuto(this.run) && !this.trialAhead();
  }

  /** Is the bus on (or just short of) this leg's trial, where the autopilot won't go? */
  trialAhead() {
    const t = this.route.trial;
    return inTrial(t, this.roadHint, TRIAL.warn) && this.roadHint <= t.i1 + 2;
  }

  /** Train speed (m/s), and whether this leg's trial has been crossed (it pays once). */
  private trainV: number = TRAIN.speed;
  private crossed = false;

  /**
   * The leg's trial, on the host: the autopilot hands back the wheel before it; the train on the trestle; the
   * winch at the canyon; and the prize for getting across.
   */
  private trial(dt: number, near: { i: number; s: number }) {
    const run = this.run;
    const t = this.route.trial;
    const road = this.route.road;
    if (run.auto && this.trialAhead()) {
      run.auto = false;
      const what = t.kind === 'water' ? 'the lake' : t.kind === 'rail' ? 'the trestle' : 'the canyon';
      this.said.push(`AUTOPILOT: “I’m not doing ${what}.” Somebody take the wheel!`);
    }
    if (run.phase !== 'drive') return;
    if (!this.crossed && near.i > t.i1 + 4) {
      this.crossed = true;
      const pay = 30 + 6 * run.stage;
      this.payAll(pay);
      const what = t.kind === 'water' ? 'ACROSS THE LAKE' : t.kind === 'rail' ? 'OVER THE TRESTLE' : 'OVER THE CANYON';
      this.said.push(`${what}! +${pay} scrap each.`);
      this.fx.push({ k: 'crossed', x: road[t.i1].x, y: 2, z: road[t.i1].z, n: pay });
    }
    if (t.kind === 'rail') {
      // The train: it comes up the track behind you once you're on the trestle, and it doesn't stop.
      if (run.train === -1 && near.i > t.i0) {
        run.train = near.s - TRAIN.start;
        this.trainV = TRAIN.speed;
        this.said.push('🚂 A TRAIN IS COMING UP THE TRACK BEHIND YOU. GO GO GO!');
        this.fx.push({ k: 'train', x: road[t.i0].x, y: 2, z: road[t.i0].z, n: 0 });
      }
      if (run.train >= 0) {
        this.trainV = Math.min(TRAIN.top, this.trainV + TRAIN.accel * dt);
        run.train += this.trainV * dt;
        if (near.s > road[t.i1].s + 60) {
          run.train = -2;
          this.said.push('The train thunders off into the dark. You made it.');
        } else if (run.train >= near.s - BUS.length / 2 - 1) {
          run.busHp -= TRAIN.damage;
          run.train = near.s - TRAIN.knock;
          this.trainV = TRAIN.speed;
          this.said.push(`🚂 THE TRAIN HIT YOU! −${TRAIN.damage} bus health.`);
          this.fx.push({ k: 'train', x: road[near.i].x, y: 2, z: road[near.i].z, n: TRAIN.damage });
        }
      }
    }
    if (t.kind === 'gap' && t.winch && run.bridge < 1) {
      // Crank the old bridge down: stand at the winch (more of you, quicker).
      let n = 0;
      for (const w of this.walkers) if (Math.hypot(w.x - t.winch.x, w.z - t.winch.z) < WINCH.reach) n++;
      if (n) {
        const was = run.bridge;
        run.bridge = Math.min(1, run.bridge + (dt * (1 + (n - 1) * WINCH.crew)) / WINCH.time);
        if (was === 0) this.said.push('Cranking the old bridge down. Hold the winch, the horde’s coming!');
        if (run.bridge >= 1) {
          this.said.push('THE BRIDGE IS DOWN! Drive across.');
          this.fx.push({ k: 'bridge', x: t.winch.x, y: 2, z: t.winch.z, n: 0 });
        }
      }
    }
  }

  /** The driver's bus went off the trestle or into the canyon: it costs the bus, and the train backs off. */
  fall() {
    const run = this.run;
    if (run.phase !== 'drive') return;
    run.busHp -= FALL.damage;
    if (run.train >= 0) run.train = this.busS - FALL.back * ROAD.step - TRAIN.start;
    const t = this.route.trial;
    this.said.push(t.kind === 'rail' ? `OFF THE TRESTLE! −${FALL.damage}. The boys winch it back up.` : `INTO THE CANYON! −${FALL.damage}. The boys winch it back up. Find the plane parts, or crank the bridge down.`);
    this.fx.push({ k: 'fall', x: this.lastBus?.x ?? 0, y: 0, z: this.lastBus?.z ?? 0, n: FALL.damage });
  }

  /** Through the gate: the next leg, a new world. */
  private nextLeg() {
    const run = this.run;
    run.stage++;
    this.route = makeRoute(this.seed, run.stage);
    const cp = this.route.cp;
    run.phase = 'drive';
    run.prog = 0;
    run.done = false;
    run.need = JOBS[cp.job].need(this.crew, run.stage);
    run.wave = 0;
    run.calm = WAVES.time[0];
    this.hush = RUN.legCalm;
    this.zs = [];
    this.taken = new Set();
    this.jolted.clear();
    this.lastXZ = null;
    this.roadHint = 0;
    run.floaties = 0;
    run.bridge = 0;
    run.train = -1;
    this.crossed = false;
    this.fx.push({ k: 'leg', x: 0, y: 0, z: 0, n: run.stage });
    if (this.twist.note) this.said.push(this.twist.note);
  }

  /**
   * The waves on the road: a lull, a build, a surge, round again, each wave bigger. They come out of the scenery
   * beside the road ahead (and some stand right in it); under siege they come from all round. At a pit stop: none.
   */
  private spawn(dt: number, bus: Bus) {
    const run = this.run;
    let alive = 0;
    for (const z of this.zs) if (z.k !== 4 && (z.st === 'run' || z.st === 'climb' || z.st === 'leap' || z.st === 'lurk')) alive++;
    run.left = alive;
    const siege = run.phase === 'stop' && !run.done && this.route.cp.job === 'boss';
    if (run.phase !== 'drive' && !siege) return;
    if (!siege) {
      if ((this.hush -= dt) > 0) return;
      const was = run.wave;
      const w = waveStep({ phase: run.wave, left: run.calm, n: run.round }, dt);
      run.wave = w.phase;
      run.calm = w.left;
      run.round = w.n;
      if (w.phase !== was) {
        this.said.push(w.phase === 0 ? `WAVE ${run.round} SURVIVED. Breathe.` : w.phase === 1 ? `${WAVE_NAMES[1]}!` : `${WAVE_NAMES[2]}! HOLD ON!`);
        this.fx.push({ k: 'round', x: bus.x, y: 0, z: bus.z, n: w.phase });
      }
    }
    const phase = siege ? 2 : run.wave;
    const rate = waveRate(phase, run.round, run.stage, this.crew) * this.twist.horde * (siege ? 0.6 : 1);
    const cap = Math.min(Z_CAP, Math.round(WAVES.alive[phase] * HORDE.crewScale(this.crew) * this.twist.horde));
    this.spawnAcc = Math.min(4, this.spawnAcc + dt * rate);
    while (this.spawnAcc >= 1 && alive < cap) {
      this.spawnAcc -= 1;
      alive++;
      if (siege) {
        const a = this.r() * Math.PI * 2;
        const dist = HORDE.near + this.r() * (HORDE.far - HORDE.near);
        this.add(bus.x - Math.sin(a) * dist, bus.z - Math.cos(a) * dist);
        continue;
      }
      // Out of the trees beside the road ahead, or standing in it (lurkers lie in it, playing dead).
      const road = this.route.road;
      const kind = this.pick();
      const ahead = HORDE.ahead + this.r() * HORDE.aheadVar + (kind === 13 ? 40 : 0);
      const p = road[Math.min(road.length - 1, this.roadHint + Math.round(ahead / ROAD.step))];
      const inRoad = kind === 13 || this.r() < HORDE.inRoad;
      const off = inRoad ? (this.r() - 0.5) * 2 * (ROAD.half - 1) : (this.r() < 0.5 ? -1 : 1) * (HORDE.off + this.r() * HORDE.offVar);
      const x = p.x + Math.cos(p.h) * off;
      const z = p.z - Math.sin(p.h) * off;
      this.add(x, z, kind);
      // Gremlins come in a gang.
      if (ZOMBIE[kind].trait === 'pack') for (let g = 1; g < PACK; g++) this.add(x + (this.r() - 0.5) * 4, z + (this.r() - 0.5) * 4, kind);
    }
    if (!siege && run.wave > 0) this.scare(dt, bus);
  }

  /**
   * A jump scare: every so often in a build or a surge, something comes out of nowhere right at the bus and lands
   * on the windscreen or at a window.
   */
  private scare(dt: number, bus: Bus) {
    if ((this.scareT -= dt) > 0) return;
    this.scareT = SCARE.every + this.r() * SCARE.everyVar;
    const k = SCARE.kinds[Math.floor(this.r() * SCARE.kinds.length)];
    const front = this.r() < 0.4;
    const side = this.r() < 0.5 ? -1 : 1;
    // From just off the hood, or from right beside a window, already in the air.
    const along = front ? BUS.length / 2 + 0.3 : (this.r() - 0.5) * (BUS.length - 3);
    const from = front ? fromBus(bus, side * 1.5, BUS.length / 2 + 5) : fromBus(bus, side * (BUS.width / 2 + 3), along + 2);
    const z = this.add(from.x, from.z, k);
    z.st = 'run';
    this.leap(z, bus, front ? 0 : side * (BUS.width / 2 + 0.2), along);
    z.lt = 0.32;
    this.fx.push({ k: 'scare', x: z.x, y: 1.5, z: z.z, n: k });
  }

  /** The tank empties by the metre driven. */
  private burn(bus: Bus) {
    if (this.lastXZ) {
      const d = Math.hypot(bus.x - this.lastXZ.x, bus.z - this.lastXZ.z);
      // A jump of more than a few metres is a teleport (a join, a new leg), not driving.
      if (d < 5) {
        this.run.fuel = Math.max(0, this.run.fuel - d * burnOf(this.run));
        this.run.dist += d;
      }
    }
    this.lastXZ = { x: bus.x, z: bus.z };
  }

  /** Hitting a pothole at speed hurts the bus (the driver's screen takes the speed off). */
  private potholes(bus: Bus) {
    const t = this.run.time;
    this.route.hazards.forEach((h, i) => {
      if (h.kind !== 'pothole' || Math.abs(h.x - bus.x) > 9 || Math.abs(h.z - bus.z) > 9) return;
      if (!onBus(bus, h.x, h.z, h.r * 0.5) || Math.abs(bus.v) < 4 || t - (this.jolted.get(i) ?? -9) < 2) return;
      this.jolted.set(i, t);
      this.run.busHp -= HAZARD.potholeDamage;
      this.fx.push({ k: 'bump', x: h.x, y: 1, z: h.z, n: HAZARD.potholeDamage });
    });
  }

  /** Which kind turns up next: any the leg has reached, by how common it is (the twist leans on some). */
  private pick(): ZKind {
    const twist = this.route.cp.twist;
    const list = kindsFor(this.run.stage).map((q) => ({
      k: q.k,
      share: q.share * (twist === 'chonk' && (q.k === 2 || q.k === 7 || q.k === 17) ? 4 : twist === 'sprint' && (q.k === 1 || q.k === 16 || q.k === 18) ? 4 : 1),
    }));
    let roll = this.r() * list.reduce((t, q) => t + q.share, 0);
    for (const q of list) if ((roll -= q.share) <= 0) return q.k;
    return 0;
  }

  /** A new zombie at (x, z): of kind `k`, or one the leg picks. Tougher the further you get. */
  add(x: number, z: number, k?: ZKind) {
    const kind: ZKind = k ?? this.pick();
    const spec = ZOMBIE[kind];
    const hp = kind === 4 ? spec.hp : Math.round(spec.hp * (1 + Math.min(1.5, this.run.stage * 0.08)));
    const zb: Zombie = {
      id: this.nextId++,
      k: kind,
      x,
      y: 0,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      hp,
      st: spec.trait === 'lurk' ? 'lurk' : 'run',
      t: 0,
      side: (this.r() < 0.5 ? -1 : 1) * (BUS.width / 2 + spec.r),
      along: (this.r() - 0.5) * (BUS.length - 2),
      paint: -1,
      bite: 0,
      ox: x,
      oy: 0,
      oz: z,
      lt: HORDE.leapTime,
      max: hp,
      stagger: 0,
      rage: 0,
      cd: SPIT.every * this.r(),
      used: false,
    };
    if (!this.met.has(kind)) {
      this.met.add(kind);
      const tip = Z_TIPS[kind];
      if (tip && this.run.time > 1) this.said.push(`NEW ZOMBIE — ${tip}`);
    }
    this.zs.push(zb);
    return zb;
  }

  /**
   * The weight hanging off the sides: it leans the bus, and far enough over it goes. Everyone's screen works the
   * lean out for itself from the zombies it can see (so it's smooth), but the roll is the host's call.
   */
  private sides(dt: number, bus: Bus) {
    const r = this.run;
    if (r.down > 0) {
      r.down = Math.max(0, r.down - dt);
      return;
    }
    const on = this.zs.filter((z) => z.st === 'climb');
    const { lean, rolled } = stepLean(this.lean, clingLoad(on), bus, dt, tipOf(r));
    this.lean = lean;
    if (rolled) {
      r.rolls++;
      r.down = CLING.rollTime;
      r.busHp -= CLING.rollDamage;
      this.lean = 0;
      // Everyone hanging on is thrown clear.
      for (const z of on) {
        z.st = 'fly';
        z.t = 0;
        z.vx = Math.sign(z.side) * Math.cos(bus.h) * 9;
        z.vz = -Math.sign(z.side) * Math.sin(bus.h) * 9;
        z.vy = 5;
      }
      this.fx.push({ k: 'roll', x: bus.x, y: 2, z: bus.z, n: r.rolls });
      this.said.push(r.rolls >= CLING.rolls ? 'THE BUS IS ON ITS ROOF.' : `ROLLED! ${CLING.rolls - r.rolls} more and it’s over.`);
    }
    // Scraping them off along something solid: a wreck, a boulder, the gate's posts.
    const side = scrapeSide(bus, nearby(this.route.obstacles, bus.x, bus.z, 12));
    if (!side) return;
    const f = fwdOf(bus.h);
    for (const z of on) {
      if (Math.sign(z.side) !== side) continue;
      // Wiped down the side of whatever the bus is passing.
      z.hp = 0;
      z.st = 'fly';
      z.t = 0;
      z.vx = -f.x * Math.abs(bus.v) * 0.6 + Math.sign(z.side) * Math.cos(bus.h) * 4;
      z.vz = -f.z * Math.abs(bus.v) * 0.6 - Math.sign(z.side) * Math.sin(bus.h) * 4;
      z.vy = 1.5;
      this.killed();
      this.payAll(CLING.scrapePay);
      this.fx.push({ k: 'scrape', x: z.x, y: z.y + 1, z: z.z, n: CLING.scrapePay });
    }
  }

  private zombies(dt: number, bus: Bus) {
    const f = fwdOf(bus.h);
    this.shakeT += dt;
    const shake = this.shakeT >= 1 && Math.abs(bus.v) > SHAKE.speed;
    if (this.shakeT >= 1) this.shakeT = 0;
    const fast = zSpeed(this.run.stage);
    const yeetAt = yeetSpeedOf(this.run);
    const chew = chewOf(this.run) * HORDE.chew;
    for (const z of this.zs) {
      z.t += dt;
      z.bite -= dt;
      if (z.st === 'run' && z.k === 4) {
        this.bossStep(z, dt, bus);
        continue;
      }
      const spec = ZOMBIE[z.k];
      if (z.rage > 0) z.rage -= dt;
      if (spec.trait === 'heal' && (z.st === 'run' || z.st === 'climb')) this.mend(z, dt);
      if (z.st === 'lurk') {
        // Playing dead in the road, until the bus is nearly on top of it: then it goes for the windscreen.
        const rel = toBus(bus, z.x, z.z);
        if (rel.along > 0 && rel.along < LURK.trigger && Math.abs(rel.side) < BUS.width / 2 + 3) {
          z.st = 'run';
          this.leap(z, bus, 0, BUS.length / 2 + 0.3);
          this.fx.push({ k: 'scare', x: z.x, y: 1, z: z.z, n: z.k });
        } else if (Math.hypot(z.x - bus.x, z.z - bus.z) > HORDE.despawn + 60) {
          z.st = 'dead';
          z.t = BODY_TIME;
        }
      } else if (z.st === 'run') {
        let sp = spec.speed * fast * (z.rage > 0 ? SCREAM.boost : 1);
        // Their spot on the bus's side, where the bus will be by the time they get there: they cut it off.
        const spot = fromBus(bus, z.side, z.along);
        const toSpot = Math.hypot(spot.x - z.x, spot.z - z.z);
        const toBusD = Math.hypot(bus.x - z.x, bus.z - z.z);
        if (spec.trait === 'scream' && !z.used && toBusD < SCREAM.spot) this.shriek(z);
        if (spec.trait === 'charge' && toBusD < CHARGE.from) sp *= CHARGE.boost;
        const lead = Math.min(HORDE.lead, toSpot / sp);
        let gx = spot.x + f.x * bus.v * lead;
        let gz = spot.z + f.z * bus.v * lead;
        if (spec.trait === 'spit') {
          // Hangs back alongside, out of reach, and spits.
          // (on whichever side of the bus it's already on)
          const out = Math.sign(toBus(bus, z.x, z.z).side || z.side) * (BUS.width / 2 + SPIT.near + 4);
          const keep = fromBus(bus, out, 0);
          gx = keep.x + f.x * bus.v * lead;
          gz = keep.z + f.z * bus.v * lead;
          if ((z.cd -= dt) <= 0 && toBusD < SPIT.far) {
            z.cd = SPIT.every;
            this.run.busHp -= SPIT.damage;
            this.fx.push({ k: 'spit', x: z.x, y: 1.6, z: z.z, n: SPIT.damage });
          }
        }
        // Caught in the road in front of a bus at speed, it doesn't sidestep: it runs straight at it (and flies).
        const before = toBus(bus, z.x, z.z);
        if (before.along > BUS.length / 2 && before.along < 9 && Math.abs(before.side) < BUS.width / 2 + 0.3 && Math.abs(bus.v) > yeetAt * Math.max(1, spec.weight * 0.7)) {
          gx = bus.x;
          gz = bus.z;
        }
        let dx = gx - z.x;
        let dz = gz - z.z;
        let d = Math.hypot(dx, dz) || 1;
        // Whoever's nearest on foot, if they're closer than the bus.
        let prey: Walker | null = null;
        for (const w of this.walkers) {
          const wd = Math.hypot(w.x - z.x, w.z - z.z);
          if (wd < HORDE.chase && wd < d) {
            prey = w;
            d = wd || 0.01;
            dx = w.x - z.x;
            dz = w.z - z.z;
          }
        }
        if (prey && d < spec.r + HORDE.biteReach) {
          z.vx = z.vz = 0;
          if (z.bite <= 0) {
            z.bite = HORDE.bite;
            this.fx.push({ k: 'bite', x: prey.x, y: 1.4, z: prey.z, n: spec.bite, w: prey.id });
          }
          continue;
        }
        if (spec.trait === 'spit' && d < 1.5) continue;
        z.vx = (dx / d) * sp;
        z.vz = (dz / d) * sp;
        if (spec.trait === 'zigzag') {
          // Jinking side to side as it comes.
          const j = Math.sin(z.t * 5 + z.id) * 0.8;
          z.vx += (-dz / d) * sp * j;
          z.vz += (dx / d) * sp * j;
        }
        z.x += z.vx * dt;
        z.z += z.vz * dt;
        const rel = toBus(bus, z.x, z.z);
        // Heavy ones take more speed to yeet.
        const yeetMe = yeetAt * Math.max(1, spec.weight * 0.7);
        // Dead ahead of a bus at speed: no leaping out of that. YEET.
        const inPath = rel.along > BUS.length / 2 - 1.5 && Math.abs(rel.side) < BUS.width / 2 + 0.9 && Math.abs(bus.v) > yeetMe;
        if (onBus(bus, z.x, z.z, spec.r)) {
          if (Math.abs(bus.v) > yeetMe) this.yeet(z, this.busFling(z, bus), Math.max(Math.abs(bus.v), 10), z.paint, 'yeet');
          else if (spec.trait === 'charge') this.ram(z, bus);
          else if (!prey && spec.trait !== 'spit') this.grabOn(z, bus);
          else this.pushOut(z, bus);
        } else if (!prey && !inPath && spec.reach > 0 && toSpot < spec.reach + spec.r) this.leap(z, bus);
        if (toBusD > HORDE.despawn) {
          z.st = 'dead';
          z.t = BODY_TIME;
        }
      } else if (z.st === 'leap') {
        // Through the air at the bus: it lands hanging off the side (or splat on the windscreen).
        const u = Math.min(1, z.t / z.lt);
        const p = fromBus(bus, z.side, z.along);
        const land = z.side === 0 ? 1.5 : 1.2;
        const arc = HORDE.leapHigh + Math.hypot(z.ox - p.x, z.oz - p.z) * HORDE.leapHighPer;
        z.x = z.ox + (p.x - z.ox) * u;
        z.z = z.oz + (p.z - z.oz) * u;
        z.y = z.oy + (land - z.oy) * u + Math.sin(Math.PI * u) * arc;
        if (u >= 1) {
          z.st = 'climb';
          z.t = 0;
        }
      } else if (z.st === 'climb') {
        // Wall spiders go on up onto the roof after a moment.
        if (spec.trait === 'spider' && z.t > 1.5 && z.side !== 0 && Math.abs(z.side) > 0.6) z.side = Math.sign(z.side) * 0.5;
        const p = fromBus(bus, z.side, z.along);
        z.x = p.x;
        z.z = p.z;
        const top = Math.abs(z.side) < 0.9 && z.side !== 0 ? BUS.deck : z.side === 0 ? 1.5 : 1.2;
        z.y = Math.min(top, z.y + dt * (top > 2 ? 3 : 1.5));
        this.run.busHp -= spec.damage * chew * dt;
        if (shake && this.r() < SHAKE.chance / Math.max(1, spec.weight)) {
          // Flung off at speed: they tumble away behind.
          z.st = 'fly';
          z.t = 0;
          z.vx = -f.x * 4 + Math.sign(z.side || 1) * Math.cos(bus.h) * 6;
          z.vz = -f.z * 4 - Math.sign(z.side || 1) * Math.sin(bus.h) * 6;
          z.vy = 4;
          this.fx.push({ k: 'shake', x: z.x, y: z.y + 1, z: z.z, n: 0 });
        }
      } else if (z.st === 'fly') this.fly(z, dt);
    }
    this.zs = this.zs.filter((z) => !(z.st === 'dead' && z.t > BODY_TIME));
  }

  /** A zombie chasing someone round the parked bus goes round it, not through it. */
  private pushOut(z: Zombie, bus: Bus) {
    const p = toBus(bus, z.x, z.z);
    const w = fromBus(bus, Math.sign(p.side || 1) * (BUS.width / 2 + ZOMBIE[z.k].r), p.along);
    z.x = w.x;
    z.z = w.z;
  }

  /** Off it goes, for the side of the bus nearest it (or for `side`/`along`: 0 is the windscreen). */
  private leap(z: Zombie, bus: Bus, side?: number, along?: number) {
    const p = toBus(bus, z.x, z.z);
    z.st = 'leap';
    z.t = 0;
    z.side = side ?? Math.sign(p.side || 1) * (BUS.width / 2 + 0.2);
    z.along = along ?? Math.max(-BUS.length / 2 + 0.6, Math.min(BUS.length / 2 - 0.6, p.along));
    z.ox = z.x;
    z.oy = z.y;
    z.oz = z.z;
    const to = fromBus(bus, z.side, z.along);
    z.lt = HORDE.leapTime + Math.hypot(to.x - z.x, to.z - z.z) * HORDE.leapPer;
    if (this.r() < 0.25) this.fx.push({ k: 'leap', x: z.x, y: 1.5, z: z.z, n: z.k });
  }

  /** A screamer's shriek: everything round it goes wild for a while. */
  private shriek(z: Zombie) {
    z.used = true;
    for (const q of this.zs) if (q.k !== 4 && Math.hypot(q.x - z.x, q.z - z.z) < SCREAM.r) q.rage = SCREAM.time;
    this.fx.push({ k: 'scream', x: z.x, y: 1.8, z: z.z, n: 0 });
  }

  /** A medic patching up everything round it. */
  private mend(z: Zombie, dt: number) {
    if ((z.cd -= dt) > 0) return;
    z.cd = MEDIC.every;
    let n = 0;
    for (const q of this.zs) {
      if (q === z || q.hp <= 0 || q.hp >= q.max || Math.hypot(q.x - z.x, q.z - z.z) > MEDIC.r) continue;
      q.hp = Math.min(q.max, q.hp + MEDIC.hp);
      n++;
    }
    if (n) this.fx.push({ k: 'mend', x: z.x, y: 2, z: z.z, n });
  }

  /** A linebacker ploughing into the bus: it hurts, and it bounces off (still up). */
  private ram(z: Zombie, bus: Bus) {
    this.run.busHp -= CHARGE.damage;
    const p = toBus(bus, z.x, z.z);
    const out = fromBus(bus, Math.sign(p.side || 1) * 6, p.along);
    const dx = out.x - z.x;
    const dz = out.z - z.z;
    const l = Math.hypot(dx, dz) || 1;
    z.st = 'fly';
    z.t = 0;
    z.vx = (dx / l) * 7;
    z.vz = (dz / l) * 7;
    z.vy = 5;
    this.fx.push({ k: 'ram', x: z.x, y: 1.5, z: z.z, n: CHARGE.damage });
  }

  /** A bloater bursting: everything round it is blown off its feet (and off the bus); hanging on, the bus is hurt. */
  private burst(z: Zombie, wasOn: boolean) {
    if (wasOn) this.run.busHp -= BLOAT.bus;
    for (const q of this.zs) {
      if (q === z || q.k === 4 || (q.st !== 'run' && q.st !== 'climb' && q.st !== 'leap')) continue;
      const dx = q.x - z.x;
      const dz = q.z - z.z;
      const d = Math.hypot(dx, dz);
      if (d > BLOAT.r) continue;
      q.st = 'fly';
      q.t = 0;
      q.vx = (dx / (d || 1)) * 8;
      q.vz = (dz / (d || 1)) * 8;
      q.vy = 5;
    }
    this.fx.push({ k: 'pop', x: z.x, y: z.y + 1, z: z.z, n: wasOn ? BLOAT.bus : 0 });
  }

  private grabOn(z: Zombie, bus: Bus) {
    const p = toBus(bus, z.x, z.z);
    z.st = 'climb';
    z.t = 0;
    z.side = Math.sign(p.side || 1) * (BUS.width / 2 + 0.2);
    z.along = Math.max(-BUS.length / 2 + 0.6, Math.min(BUS.length / 2 - 0.6, p.along));
  }

  private fly(z: Zombie, dt: number) {
    z.vy -= 18 * dt;
    z.x += z.vx * dt;
    z.y += z.vy * dt;
    z.z += z.vz * dt;
    if (z.y <= 0 && z.t > 0.2) {
      z.y = 0;
      if (z.hp <= 0) {
        z.st = 'dead';
        z.t = 0;
      } else {
        z.st = 'run';
        z.t = 0;
      }
    }
  }

  private moveBodies(dt: number) {
    if (dt <= 0) return;
    for (const z of this.zs) {
      z.t += dt;
      if (z.st === 'fly') this.fly(z, dt);
    }
  }

  /** Which way the bus flings a zombie it hits: on ahead, and out to its side. */
  private busFling(z: Zombie, bus: Bus) {
    const f = fwdOf(bus.h);
    const p = toBus(bus, z.x, z.z);
    const r = { x: Math.cos(bus.h), z: -Math.sin(bus.h) };
    const go = Math.sign(bus.v || 1) * 1.1;
    const out = Math.sign(p.side || 1) * 0.5;
    return { x: f.x * go + r.x * out, z: f.z * go + r.z * out };
  }

  /** Scrap for crew member `who` (their place in the crew), or off them; never below nothing. */
  pay(who: number, n: number) {
    if (who >= 0 && who < Math.min(this.crew, MAX_PLAYERS)) this.run.cash[who] = Math.max(0, Math.round(this.run.cash[who] + n));
  }

  /** The same for everyone aboard: what the crew finds, everybody pockets. */
  payAll(n: number) {
    for (let i = 0; i < Math.min(this.crew, MAX_PLAYERS); i++) this.pay(i, n);
  }

  /** The crew's kill chain (`COMBO`): how long it is and how long since its last kill. */
  private chain = 0;
  private chainT = 99;

  /** One more for the count, and for the chain: a tier pays everyone and the announcer shouts it. */
  private killed() {
    this.run.kills++;
    this.chain = this.chainT <= COMBO.window ? this.chain + 1 : 1;
    this.chainT = 0;
    const tier = comboTier(this.chain);
    if (tier >= 0) {
      const pay = COMBO.pay * (tier + 1);
      this.payAll(pay);
      const b = this.lastBus;
      this.fx.push({ k: 'combo', x: b?.x ?? 0, y: 0, z: b?.z ?? 0, n: this.chain });
    }
  }

  /**
   * The big one. It walks through everything for the keg, and smashes it; with the keg gone it comes for whoever's
   * on foot, and then for the bus. The bus can't yeet it and it never climbs: you have to shoot it.
   */
  private bossStep(z: Zombie, dt: number, bus: Bus) {
    const run = this.run;
    const keg = run.keg > 0 ? this.route.sites.find((s) => s.kind === 'keg') : undefined;
    let tx = bus.x;
    let tz = bus.z;
    let reach = BOSS.reach + 2;
    if (keg) {
      tx = keg.x;
      tz = keg.z;
      reach = BOSS.reach;
    } else {
      let best = Infinity;
      for (const w of this.walkers) {
        const d = Math.hypot(w.x - z.x, w.z - z.z);
        if (d < best) {
          best = d;
          tx = w.x;
          tz = w.z;
          reach = BOSS.reach;
        }
      }
    }
    const dx = tx - z.x;
    const dz = tz - z.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > reach) {
      const sp = BOSS.speed * zSpeed(run.stage);
      z.vx = (dx / d) * sp;
      z.vz = (dz / d) * sp;
      z.x += z.vx * dt;
      z.z += z.vz * dt;
      return;
    }
    z.vx = z.vz = 0;
    if (keg) {
      // Smashing the keg open.
      run.keg = Math.max(0, run.keg - BOSS.smash * dt);
      this.shakeT -= dt;
      if (this.shakeT <= 0) {
        this.shakeT = 0.5;
        this.fx.push({ k: 'bump', x: keg.x, y: 1.5, z: keg.z, n: Math.ceil(BOSS.smash / 2) });
      }
      if (run.keg <= 0) this.said.push('THE KEG! It got the keg. Put it down anyway.');
      return;
    }
    if (z.bite > 0) return;
    z.bite = HORDE.bite;
    // A swat at whoever's nearest on foot; with nobody out there it leans on the bus instead.
    const prey = this.walkers.find((w) => Math.hypot(w.x - z.x, w.z - z.z) < reach + 1);
    if (prey) this.fx.push({ k: 'bite', x: prey.x, y: 1.4, z: prey.z, n: BOSS.bite, w: prey.id });
    else run.busHp -= ZOMBIE[4].damage * chewOf(run) * HORDE.bite;
  }

  /** Sends a zombie flying (hit by the bus or a golf club) along `dir`. It's dead when it lands. */
  private yeet(z: Zombie, dir: { x: number; z: number }, speed: number, paint: number, k: 'yeet' | 'fore') {
    if (ZOMBIE[z.k].trait === 'bloat') this.burst(z, z.st === 'climb');
    z.st = 'fly';
    z.t = 0;
    z.hp = 0;
    z.paint = paint;
    z.vx = dir.x * speed;
    z.vz = dir.z * speed;
    z.vy = 7 + speed * 0.35;
    this.killed();
    this.run.yeets++;
    this.fx.push({ k, x: z.x, y: z.y + 1.5, z: z.z, n: Math.round(speed) });
  }

  /** What a hit from `who`'s gun `g` does (-1: a grenade), if they have that gun, plus whatever's bolted to it. */
  damageOf(g: number, who = 0) {
    if (g === -1) return NADE.damage;
    const gun = GUNS[g];
    return gun && ownsGun(this.run, who, g) ? gun.damage + kitDamage(this.run, who) : 1;
  }

  /** A paintball hit (claimed by a player): `by` is their paint colour. */
  hit(zid: number, by: number, dmg = 1) {
    const z = this.zs.find((q) => q.id === zid);
    if (!z || z.st === 'dead' || z.st === 'fly') return;
    // Armour soaks some of it; a lurker playing dead is up and coming now.
    dmg *= ZOMBIE[z.k].armor;
    const wasOn = z.st === 'climb';
    z.hp -= dmg;
    z.stagger += dmg;
    z.paint = by;
    if (z.st === 'lurk') z.st = 'run';
    this.fx.push({ k: 'splat', x: z.x, y: z.y + 1.2, z: z.z, n: by });
    // Hanging on, it takes a proper battering to knock one off (it'll come back).
    if (z.hp > 0 && (z.st === 'climb' || z.st === 'leap') && z.stagger >= Math.max(2, z.max * 0.4)) {
      z.stagger = 0;
      // A hit knocks a climber off; it'll come back.
      z.st = 'fly';
      z.t = 0;
      const out = { x: z.x - (this.lastBus?.x ?? z.x), z: z.z - (this.lastBus?.z ?? z.z) };
      const l = Math.hypot(out.x, out.z) || 1;
      z.vx = (out.x / l) * 5;
      z.vz = (out.z / l) * 5;
      z.vy = 3;
      return;
    }
    if (z.hp <= 0) {
      this.killed();
      if (z.k === 4) {
        // The big one is down: that's the stop.
        this.payAll(BOSS.pay);
        this.said.push(`THE BIG ONE IS DOWN! +${BOSS.pay} scrap each.`);
        this.run.keg = 0;
        if (this.run.phase === 'stop' && !this.run.done && this.route.cp.job === 'boss') {
          this.run.prog = this.run.need;
          this.scatter();
        }
      }
      if (ZOMBIE[z.k].trait === 'bloat') this.burst(z, wasOn);
      // Tougher ones pay more.
      this.pay(by, z.k === 4 ? RUN.chonk * 3 : RUN.kill + Math.round(z.max / 5));
      z.st = z.y > 0.1 || dmg > 3 ? 'fly' : 'dead';
      if (z.st === 'fly') {
        // A big hit (a grenade, the Long Tom) pops them into the air.
        z.vx = z.vz = 0;
        z.vy = dmg > 3 ? 6 : 1;
      }
      z.t = 0;
    }
  }

  /**
   * A golf-club swing: every zombie in `zids` that really is within reach of the bus's side (or of `from`, a swing
   * on foot) gets teed off, away from the swinger. Only with the club.
   */
  swing(zids: readonly number[], by: number, bus: Bus, from?: { x: number; z: number }) {
    if (!this.run.club) return 0;
    let n = 0;
    for (const id of zids.slice(0, 6)) {
      const z = this.zs.find((q) => q.id === id);
      if (!z || (z.st !== 'run' && z.st !== 'climb' && z.st !== 'leap')) continue;
      if (from ? Math.hypot(z.x - from.x, z.z - from.z) > CLUB.reach + 1.5 : !onBus(bus, z.x, z.z, CLUB.reach + 1.5)) continue;
      const o = from ?? bus;
      const l = Math.hypot(z.x - o.x, z.z - o.z) || 1;
      this.yeet(z, { x: (z.x - o.x) / l, z: (z.z - o.z) / l }, 16, by, 'fore');
      n++;
    }
    return n;
  }

  /**
   * What the pit stop's amusements paid: a drive off the mat (`v`: what it earned, golfPay), a slot pull, a fish
   * landed. They're worth scrap (and the first ball you hit wins the club), and they're only open at a cleared stop.
   */
  mini(kind: MiniKind, v: number, who: number) {
    const run = this.run;
    if (run.phase !== 'stop' || !run.done) return;
    if (kind === 'golf') {
      const won = Math.max(0, Math.min(GOLF.max, Math.round(v)));
      this.pay(who, won);
      this.fx.push({ k: 'golf', x: 0, y: 0, z: 0, n: won, w: who });
      run.busHp = Math.min(maxHp(run), run.busHp + RUN.teeHeal);
      if (!run.club) {
        run.club = true;
        this.said.push('GOLF CLUB GET! Swing it at zombies (V / RB): FORE!');
      }
    } else if (kind === 'fish') {
      // Whatever came out of the pond, by how big it was.
      const size = Math.max(0, Math.min(SLOT_MAX, Math.round(v)));
      this.pay(who, PIT.fish + size);
      this.fx.push({ k: 'fish', x: 0, y: 0, z: 0, n: PIT.fish + size, w: who });
    } else {
      const won = Math.max(0, Math.min(SLOT_MAX, Math.round(v))) * PIT.slots;
      this.pay(who, won);
    }
  }

  /** A hand of blackjack at the card table: what `who` won or lost (held to the top bet, doubled). */
  blackjack(delta: number, who: number) {
    this.pay(who, Math.max(-BJ_MAX, Math.min(BJ_MAX, Math.round(delta))));
  }

  /** Something `who` (their place in the crew) did: getting knocked out on foot drops some of their scrap. */
  did(k: 'ko', who: number) {
    if (k !== 'ko') return;
    const lost = Math.floor((this.run.cash[who] ?? 0) * RUN.koLoss);
    this.pay(who, -lost);
    this.said.push(lost ? `Someone got chomped and dropped ${lost} scrap!` : 'Someone got chomped!');
  }

  /** Scrap `who` spends at the bus's store (see BUY). The 'buy' effect tells their screen (grenades, bandages). */
  buy(k: number, who: number) {
    const before = this.run.busHp;
    if (!buy(this.run, k, who, this.run.phase === 'stop' && this.run.done)) return false;
    const b = this.lastBus;
    this.fx.push({ k: 'buy', x: b?.x ?? 0, y: 3, z: b?.z ?? 0, n: k, w: who });
    if (k === BUY.repair || k === BUY.overhaul) this.fx.push({ k: 'heal', x: b?.x ?? 0, y: 2, z: b?.z ?? 0, n: Math.round(this.run.busHp - before) });
    return true;
  }

  /**
   * A pickup, shot (by `who`) or driven over (`rammed`): scrap, gas or a repair kit; a stack of barrels goes up;
   * a barricade comes apart.
   */
  grab(id: number, who = -1, rammed = false, foot = false) {
    const p = this.route.pickups[id];
    if (!p || this.taken.has(id)) return;
    if (p.kind === 'planks' && !rammed) return;
    // Floaties and plane parts have to be picked up: driven over, or grabbed on foot (paintballs bounce off).
    if ((p.kind === 'floatie' || p.kind === 'part') && !rammed && !foot) return;
    this.taken.add(id);
    if (p.kind === 'floatie') return this.floatie(p.x, p.z);
    if (p.kind === 'part') return this.part(p.n ?? 0, p.x, p.z);
    if (p.kind === 'boom') return this.boom(p.x, p.z, who, rammed);
    if (p.kind === 'planks') {
      this.payAll(PLANKS.scrap);
      this.fx.push({ k: 'planks', x: p.x, y: 1, z: p.z, n: id });
      return;
    }
    this.fx.push({ k: 'grab', x: p.x, y: 1.2, z: p.z, n: id });
    if (p.kind === 'scrap') {
      this.payAll(RUN.scrap);
      return;
    }
    if (p.kind === 'gas') {
      this.run.fuel = Math.min(maxFuel(this.run), this.run.fuel + RUN.gas);
      return;
    }
    // Say what it actually fixed (a full bus gets nothing, and the popup says so).
    const before = this.run.busHp;
    this.run.busHp = Math.min(maxHp(this.run), before + RUN.repair);
    this.fx.push({ k: 'heal', x: p.x, y: 2, z: p.z, n: Math.round(this.run.busHp - before) });
  }

  /** A floatie strapped on (one past what the lake needs pays a little scrap instead). */
  private floatie(x: number, z: number) {
    const run = this.run;
    const need = TRIAL.water.need;
    run.floaties++;
    this.fx.push({ k: 'floatie', x, y: 1.2, z, n: run.floaties });
    if (run.floaties > need) this.payAll(FLOAT.pay);
    else this.said.push(run.floaties === need ? `🛟 FLOATIES ${need}/${need}: the bus will float!` : `🛟 Floatie ${run.floaties}/${need}`);
  }

  /** A plane part bolted on (one you've already got is sold for scrap). */
  private part(n: number, x: number, z: number) {
    const run = this.run;
    const bit = 1 << Math.max(0, Math.min(PARTS.length - 1, n));
    this.fx.push({ k: 'part', x, y: 1.5, z, n });
    if (run.parts & bit) {
      this.payAll(20);
      this.said.push(`Another ${PARTS[n]}: sold for scrap. +20 each.`);
      return;
    }
    run.parts |= bit;
    const have = PARTS.filter((_, k) => run.parts & (1 << k)).length;
    this.said.push(
      run.parts === ALL_PARTS ? `✈ THE ${PARTS[n].toUpperCase()}! THE BUS HAS WINGS. Hit the canyon ramp fast and FLY.` : `✈ PLANE PART: the ${PARTS[n]} (${have}/${PARTS.length}). Bolt them all on and the bus flies.`,
    );
  }

  /** Anyone on foot picks up a floatie or a plane part by walking into it. */
  private footGrab() {
    if (!this.walkers.length) return;
    for (const p of this.route.pickups) {
      if ((p.kind !== 'floatie' && p.kind !== 'part') || this.taken.has(p.id)) continue;
      for (const w of this.walkers) if (Math.abs(w.x - p.x) < 1.8 && Math.abs(w.z - p.z) < 1.8) this.grab(p.id, -1, false, true);
    }
  }

  /** Barrels going up at (x, z): every zombie in reach flies, hanging off the bus or not. Rammed, the bus feels it. */
  private boom(x: number, z: number, who: number, rammed: boolean) {
    let n = 0;
    for (const q of this.zs) {
      if (q.k === 4 || (q.st !== 'run' && q.st !== 'climb' && q.st !== 'leap')) continue;
      const dx = q.x - x;
      const dz = q.z - z;
      const d = Math.hypot(dx, dz);
      if (d > BOOM.r) continue;
      this.yeet(q, { x: dx / (d || 1), z: dz / (d || 1) }, BOOM.push, who, 'yeet');
      n++;
      if (who >= 0) this.pay(who, RUN.kill);
    }
    if (who < 0) this.payAll(n * RUN.kill);
    if (rammed) this.run.busHp -= BOOM.bus;
    this.fx.push({ k: 'boom', x, y: 1, z, n });
  }

  /** The bus picks up whatever it drives over (the driver can't shoot): and ploughs through barrels and barricades. */
  private driveOver(bus: Bus) {
    for (const p of this.route.pickups) {
      if (this.taken.has(p.id) || Math.abs(p.x - bus.x) > 12 || Math.abs(p.z - bus.z) > 12) continue;
      const reach = p.kind === 'planks' ? ROAD.half - BUS.width / 2 + 0.5 : p.kind === 'boom' ? PICKUP_REACH + 0.6 : PICKUP_REACH;
      if (onBus(bus, p.x, p.z, reach)) this.grab(p.id, -1, true);
    }
  }

  private gordie(dt: number) {
    if (!this.run.gordie) return;
    this.gordieT += dt;
    if (this.gordieT < GORDIE.every) return;
    this.gordieT = 0;
    const bus = this.lastBus;
    if (!bus) return;
    let best: Zombie | null = null;
    let bd: number = GORDIE.range;
    for (const z of this.zs) {
      if (z.st !== 'run' && z.st !== 'climb' && z.st !== 'leap') continue;
      const d = Math.hypot(z.x - bus.x, z.z - bus.z);
      if (d < bd) {
        bd = d;
        best = z;
      }
    }
    if (!best) return;
    this.fx.push({ k: 'gordie', x: best.x, y: best.y + 1.2, z: best.z, n: 0 });
    if (this.r() < GORDIE.hit) this.hit(best.id, GORDIE_PAINT, 2);
  }
}

/** Driving over a pickup collects it within this much of the bus's sides (m). */
export const PICKUP_REACH = 0.8;

/** Gordie's paint colour (an index past the players'). */
export const GORDIE_PAINT = 8;

/** The zombies as a flat list for the wire: [id, kind, x·10, y·10, z·10, state, paint] per zombie. */
export function packZombies(zs: readonly Zombie[]): number[] {
  const out: number[] = [];
  for (const z of zs) out.push(z.id, z.k, Math.round(z.x * 10), Math.round(z.y * 10), Math.round(z.z * 10), Z_STATES.indexOf(z.st), z.paint);
  return out;
}

export interface ZView {
  id: number;
  k: ZKind;
  x: number;
  y: number;
  z: number;
  st: ZState;
  paint: number;
}

export function unpackZombies(a: readonly number[]): ZView[] {
  const out: ZView[] = [];
  for (let i = 0; i + 6 < a.length; i += 7) {
    const k = a[i + 1];
    const st = Z_STATES[a[i + 5]];
    if (!(k >= 0 && k < Z_KINDS) || !st) continue;
    out.push({ id: a[i], k: k as ZKind, x: a[i + 2] / 10, y: a[i + 3] / 10, z: a[i + 4] / 10, st, paint: a[i + 6] });
  }
  return out;
}
