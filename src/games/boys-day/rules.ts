// BOYS DAY's rules, pure (no three.js, no DOM): the bus, walking (on it and off it), the run and its checkpoints' jobs,
// upgrades, the zombies' numbers, the minigames' maths.
// Units are metres and seconds, Y up, yaw 0 faces -Z.

import { FITS } from './roster.ts';

/** Seeded random in [0, 1) (mulberry32): the same seed builds the same run on every screen. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MAX_PLAYERS = 8;

/** Seeds are whole numbers in [0, SEED_MAX). The host rolls one per run; readMsg checks against the same range. */
export const SEED_MAX = 2 ** 31;
export const newSeed = () => Math.floor(Math.random() * SEED_MAX);

// ---------------------------------------------------------------------------------------------
// The bus

export const BUS = {
  length: 11,
  width: 2.7,
  /** Inside: the floor's height, the windows' band (bottom and top), the roof (whose deck you can climb up to). */
  floor: 0.9,
  sill: 1.75,
  lintel: 2.6,
  top: 2.9,
  /** The roof deck you stand on up top. */
  deck: 3.04,
  /** Eye height above what you stand on, and sitting at the wheel. */
  eye: 1.5,
  driverEye: 1.05,
  /** Wheelbase for the steering (m). */
  wheelbase: 6.2,
  maxSpeed: 24,
  reverseSpeed: 7,
  accel: 6.5,
  brake: 16,
  /** Rolling drag (m/s² per m/s): coasting slows the bus, it never stops dead. */
  drag: 0.12,
  handbrake: 22,
  steerMax: 0.62,
  /** At top speed the wheels only turn this fraction of steerMax (a bus at 90 km/h doesn't hairpin). */
  steerAtSpeed: 0.38,
  steerRate: 2.6,
  /** Off the road the grass holds the bus to this fraction of top speed, and drags harder. */
  grass: 0.55,
  grassDrag: 0.45,
  hp: 1000,
  /** Circles down the bus's length that collide with trees and wrecks (offsets from the centre, m). */
  hull: [-3.8, 0, 3.8],
  hullR: 1.5,
  /** Hills: gravity along the slope (m/s² per unit of grade, a bus is heavy and its engine weak). */
  grade: 8.5,
  /** Downhill the bus can run on to this much of its top speed. */
  runaway: 1.2,
  /** Mud: extra drag, and how much grip the steering keeps. */
  mudDrag: 0.9,
  mudGrip: 0.45,
  /** Out of fuel, the bus only splutters along at this (m/s). */
  fumes: 3,
} as const;

/** Where the bus is driving: the hills and the surface under it. */
export interface Ground {
  /** Rise over run along the bus's heading (positive: uphill). */
  grade: number;
  onRoad: boolean;
  mud: boolean;
  /** No fuel left. */
  fumes: boolean;
  /** The engine's pull (1: stock; the engine upgrade raises it). */
  power?: number;
  /** The horde hanging off one side dragging the wheel that way (-1 to 1: see `pullOf`). */
  pull?: number;
}

export const FLAT: Ground = { grade: 0, onRoad: true, mud: false, fumes: false };

export interface Bus {
  x: number;
  z: number;
  /** Heading (yaw): 0 faces -Z. */
  h: number;
  /** Speed along the heading (m/s, negative in reverse). */
  v: number;
  steer: number;
}

export interface Drive {
  /** 0-1 */
  throttle: number;
  /** 0-1: brakes, then reverses once stopped. */
  brake: number;
  /** -1 (left) to 1 (right). */
  steer: number;
  handbrake: boolean;
}

export const NO_DRIVE: Drive = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export const fwdOf = (h: number) => ({ x: -Math.sin(h), z: -Math.cos(h) });
/** The bus's right-hand side. */
export const rightOf = (h: number) => ({ x: Math.cos(h), z: -Math.sin(h) });

/** One step of the bus: a bicycle model with arcade grip, slowed by grass, mud and hills (and an empty tank). */
export function stepBus(b: Bus, d: Drive, dt: number, g: Ground = FLAT): void {
  const onRoad = g.onRoad;
  const speedK = Math.min(1, Math.abs(b.v) / BUS.maxSpeed);
  const maxSteer = BUS.steerMax * (1 - (1 - BUS.steerAtSpeed) * speedK);
  // Zombies hanging off one side haul the wheel that way: you can still steer out of it, from further over.
  const want = Math.max(-1, Math.min(1, d.steer + (g.pull ?? 0))) * maxSteer * (g.mud ? BUS.mudGrip : 1);
  const ds = want - b.steer;
  b.steer += Math.sign(ds) * Math.min(Math.abs(ds), BUS.steerRate * dt);

  const power = g.power ?? 1;
  let top = (onRoad ? BUS.maxSpeed : BUS.maxSpeed * BUS.grass) * power;
  if (g.fumes) top = Math.min(top, BUS.fumes);
  let a = 0;
  if (d.throttle > 0) a += d.throttle * BUS.accel * power * (b.v < 0 ? 2.5 : 1);
  // Going forward the brake pedal brakes; stopped (or rolling back) it reverses.
  const braking = d.brake > 0 && b.v > 0;
  if (braking) a -= d.brake * BUS.brake;
  else if (d.brake > 0) a -= d.brake * BUS.accel * 0.8;
  if (d.handbrake) a -= Math.sign(b.v) * BUS.handbrake;
  a -= b.v * ((onRoad ? BUS.drag : BUS.grassDrag) + (g.mud ? BUS.mudDrag : 0));
  // Uphill pulls the bus back, downhill runs it on: a steep climb from slow can stall it, or roll it backwards.
  a -= BUS.grade * g.grade;
  const before = b.v;
  b.v += a * dt;
  // Brakes and the handbrake stop the bus where they'd push it past zero; reversing waits for the next tick.
  if ((braking || d.handbrake) && before !== 0 && Math.sign(b.v) !== Math.sign(before)) b.v = 0;
  // Downhill it can run on a little past top speed, never away.
  const cap = g.grade < 0 ? top * BUS.runaway : top;
  if (b.v > cap) b.v = Math.max(cap, b.v - BUS.brake * dt);
  b.v = Math.max(-BUS.reverseSpeed, b.v);

  // Steering: right steer turns right, i.e. the heading (yaw) goes down.
  b.h -= (b.v / BUS.wheelbase) * Math.tan(b.steer) * dt;
  const f = fwdOf(b.h);
  b.x += f.x * b.v * dt;
  b.z += f.z * b.v * dt;
}

/** A round thing the bus bumps into (trees, wrecks, lamp posts). */
export interface Obstacle {
  x: number;
  z: number;
  r: number;
}

/** Pushes the bus out of every obstacle it overlaps and scrubs speed. Returns the hardest hit (m/s lost). */
export function collideBus(b: Bus, obstacles: readonly Obstacle[]): number {
  let worst = 0;
  const f = fwdOf(b.h);
  for (const off of BUS.hull) {
    const cx = b.x + f.x * off;
    const cz = b.z + f.z * off;
    for (const o of obstacles) {
      const dx = cx - o.x;
      const dz = cz - o.z;
      const min = BUS.hullR + o.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.001;
      const push = min - d;
      b.x += (dx / d) * push;
      b.z += (dz / d) * push;
      // Only the part of the speed going into the obstacle is lost.
      const into = -(f.x * (dx / d) + f.z * (dz / d)) * Math.sign(b.v);
      if (into > 0) {
        const lost = Math.abs(b.v) * into * 0.8;
        b.v -= Math.sign(b.v) * lost;
        worst = Math.max(worst, lost);
      }
    }
  }
  return worst;
}

/** Bus-local coordinates of a world point: `side` right of centre, `along` ahead of centre. */
export function toBus(b: Pick<Bus, 'x' | 'z' | 'h'>, x: number, z: number) {
  const f = fwdOf(b.h);
  const r = rightOf(b.h);
  const dx = x - b.x;
  const dz = z - b.z;
  return { side: dx * r.x + dz * r.z, along: dx * f.x + dz * f.z };
}

/** Where a bus-local point is in the world. */
export function fromBus(b: Pick<Bus, 'x' | 'z' | 'h'>, side: number, along: number) {
  const f = fwdOf(b.h);
  const r = rightOf(b.h);
  return { x: b.x + r.x * side + f.x * along, z: b.z + r.z * side + f.z * along };
}

/** Is a world point inside the bus's footprint (plus `pad` metres)? */
export function onBus(b: Pick<Bus, 'x' | 'z' | 'h'>, x: number, z: number, pad = 0) {
  const p = toBus(b, x, z);
  return Math.abs(p.side) < BUS.width / 2 + pad && Math.abs(p.along) < BUS.length / 2 + pad;
}

// ---------------------------------------------------------------------------------------------
// On the bus: walking about inside and on the roof

/** The driver's seat (bus-local), and how far the driver can look round the cab from straight ahead (rad). */
export const DRIVER = { side: -0.65, along: 4.25, look: 1.7 } as const;

/** Where you are on the bus: bus-local, and inside (0) or up on the roof (1). */
export interface Spot {
  side: number;
  along: number;
  level: 0 | 1;
}

export const WALK = {
  speed: 3.4,
  /** The hatch in the roof (with a ladder under it): climb up or down here. */
  hatch: { side: 0, along: -3.4, r: 0.8 },
  /** Close enough to the driver's seat to take the wheel. */
  cab: 1.5,
} as const;

/** How far you can walk: inside (clear of the walls, behind the driver's seat) and on the roof (inside the rail). */
export function walkBounds(level: 0 | 1) {
  return level === 0
    ? { side: BUS.width / 2 - 0.35, back: -BUS.length / 2 + 0.4, front: DRIVER.along - 0.5 }
    : { side: BUS.width / 2 - 0.3, back: -BUS.length / 2 + 0.35, front: BUS.length / 2 - 0.35 };
}

/**
 * Walks you about the bus: `fwd` and `side` input (−1..1), looking `yaw` (relative to the bus: 0 is toward the front,
 * positive turns left). Clamped to where you can stand.
 */
export function walk(p: Spot, fwd: number, strafe: number, yaw: number, dt: number) {
  const l = Math.hypot(fwd, strafe);
  if (l > 0) {
    const k = (WALK.speed * dt) / Math.max(1, l);
    p.side += (-Math.sin(yaw) * fwd + Math.cos(yaw) * strafe) * k;
    p.along += (Math.cos(yaw) * fwd + Math.sin(yaw) * strafe) * k;
  }
  const b = walkBounds(p.level);
  p.side = Math.max(-b.side, Math.min(b.side, p.side));
  p.along = Math.max(b.back, Math.min(b.front, p.along));
}

export const atHatch = (p: Spot) => Math.hypot(p.side - WALK.hatch.side, p.along - WALK.hatch.along) < WALK.hatch.r;
export const atCab = (p: Spot) => p.level === 0 && Math.hypot(p.side - DRIVER.side, p.along - DRIVER.along) < WALK.cab;
/** Where you stand when you get up from the wheel. */
export const OFF_CAB: Spot = { side: 0.2, along: DRIVER.along - 0.9, level: 0 };

/** Where each player starts: down the aisle, in join order. */
export const startSpot = (i: number): Spot => ({ side: i % 2 ? 0.55 : -0.55, along: 2.4 - Math.floor(i / 2) * 1.6, level: 0 });

/**
 * A paintball leaving the bus from inside: does the step from `a` to `b` (bus-local, x across, y up, z toward the
 * back: three.js's frame on the bus model) go through a wall? It only gets out through a window (or the windscreen).
 * Returns where it hit the wall, or null.
 */
export function wallHit(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
  const W = BUS.width / 2;
  const L = BUS.length / 2;
  const inside = (p: { x: number; y: number; z: number }) => Math.abs(p.x) < W && Math.abs(p.z) < L && p.y > BUS.floor && p.y < BUS.top;
  if (!inside(a) || inside(b)) return null;
  // The first face the step crosses on its way out.
  let t = Infinity;
  let face = '';
  const tryFace = (from: number, to: number, at: number, name: string) => {
    if ((from - at) * (to - at) >= 0) return;
    const k = (at - from) / (to - from);
    if (k < t) {
      t = k;
      face = name;
    }
  };
  tryFace(a.x, b.x, W, 'side');
  tryFace(a.x, b.x, -W, 'side');
  tryFace(a.z, b.z, L, 'back');
  tryFace(a.z, b.z, -L, 'front');
  tryFace(a.y, b.y, BUS.top, 'roof');
  tryFace(a.y, b.y, BUS.floor, 'floor');
  if (!face) return null;
  const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  const band = p.y > BUS.sill && p.y < BUS.lintel;
  const open = face === 'side' ? band : face === 'back' ? band && Math.abs(p.x) < W - 0.4 : face === 'front' ? p.y > 1.5 && p.y < BUS.lintel : false;
  return open ? null : p;
}

// ---------------------------------------------------------------------------------------------
// On foot: off the bus at a checkpoint

export const FOOT = {
  speed: 6,
  /** Lugging a jerry can, you walk at this share of your speed (and can't shoot). */
  r: 0.4,
  eye: 1.6,
  hp: 100,
  /** Health back per second while you're on the bus. */
  regen: 6,
  /** How close you have to be to use something, and to the bus's side to climb aboard (m). */
  reach: 2.8,
  board: 2.8,
  /** How far from the parking spot you can wander. */
  leash: 62,
  /** Bitten down to nothing: the boys drag you back aboard and you sit out this long (s), then wake on this much. */
  ko: 6,
  wake: 50,
  /** Left behind this far from the bus, you sprint back aboard (m). */
  left: 95,
  /** A jump: how fast you leave the ground (m/s) and what pulls you back down. */
  jump: 5.4,
  gravity: 18,
} as const;

/** One tick of a jump: how high you are above the ground and how fast, and whether you've just landed. */
export function stepJump(y: number, vy: number, dt: number): { y: number; vy: number; landed: boolean } {
  if (y <= 0 && vy <= 0) return { y: 0, vy: 0, landed: false };
  const nvy = vy - FOOT.gravity * dt;
  const ny = y + nvy * dt;
  return ny <= 0 ? { y: 0, vy: 0, landed: true } : { y: ny, vy: nvy, landed: false };
}

/**
 * Walks you over the ground: `fwd` and `strafe` input (−1..1), looking `yaw` (world: 0 faces −Z). Pushed out of
 * obstacles and of the bus, and kept within `leash` of `centre`.
 */
export function stepFoot(p: { x: number; z: number }, fwd: number, strafe: number, yaw: number, dt: number, obstacles: readonly Obstacle[], bus: Pick<Bus, 'x' | 'z' | 'h'>, centre: { x: number; z: number }) {
  const l = Math.hypot(fwd, strafe);
  if (l > 0) {
    const k = (FOOT.speed * dt) / Math.max(1, l);
    const f = fwdOf(yaw);
    const r = rightOf(yaw);
    p.x += (f.x * fwd + r.x * strafe) * k;
    p.z += (f.z * fwd + r.z * strafe) * k;
  }
  for (const o of obstacles) {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    const min = o.r + FOOT.r;
    if (Math.abs(dx) >= min || Math.abs(dz) >= min) continue;
    const d = Math.hypot(dx, dz);
    if (d >= min) continue;
    const k = d > 1e-6 ? min / d : 0;
    p.x = o.x + (d > 1e-6 ? dx * k : min);
    p.z = o.z + dz * k;
  }
  // The bus is a solid box: out through its nearest side.
  const q = toBus(bus, p.x, p.z);
  const W = BUS.width / 2 + FOOT.r;
  const L = BUS.length / 2 + FOOT.r;
  if (Math.abs(q.side) < W && Math.abs(q.along) < L) {
    if (W - Math.abs(q.side) < L - Math.abs(q.along)) q.side = Math.sign(q.side || 1) * W;
    else q.along = Math.sign(q.along || 1) * L;
    const w = fromBus(bus, q.side, q.along);
    p.x = w.x;
    p.z = w.z;
  }
  const dx = p.x - centre.x;
  const dz = p.z - centre.z;
  const d = Math.hypot(dx, dz);
  if (d > FOOT.leash) {
    p.x = centre.x + (dx / d) * FOOT.leash;
    p.z = centre.z + (dz / d) * FOOT.leash;
  }
}

/** Where you land when you hop off the bus from `spot`: just outside the nearer side. */
export function hopOff(bus: Pick<Bus, 'x' | 'z' | 'h'>, spot: Spot) {
  const side = (spot.side >= 0 ? 1 : -1) * (BUS.width / 2 + FOOT.r + 0.5);
  return fromBus(bus, side, Math.max(-BUS.length / 2 + 1, Math.min(BUS.length / 2 - 1, spot.along)));
}

/** Where you stand inside once you climb back aboard from (x, z). */
export function hopOn(bus: Pick<Bus, 'x' | 'z' | 'h'>, x: number, z: number): Spot {
  const q = toBus(bus, x, z);
  const b = walkBounds(0);
  return { side: Math.max(-b.side, Math.min(b.side, q.side * 0.3)), along: Math.max(b.back, Math.min(b.front, q.along)), level: 0 };
}

/** Close enough to the bus's side to climb aboard? */
export const canBoard = (bus: Pick<Bus, 'x' | 'z' | 'h'>, x: number, z: number) => onBus(bus, x, z, FOOT.board);

// ---------------------------------------------------------------------------------------------
// The run: an endless road of checkpoints. Each has a job to do on foot; the bus dies when its health runs out.

/**
 * What a stop wants of you. Every leg is a long drive that ends at a pit stop; every third one is under siege (the
 * big one comes for the keg, with the horde behind it) until you put it down. Then it's a pit stop like any other.
 */
export type Job = 'rest' | 'boss';

export const JOBS: Record<Job, { need: (crew: number, stage: number) => number; goal: string }> = {
  /** One big one to put down, while it tries to make off with the keg. */
  boss: { need: () => 1, goal: 'Defend the keg: put the big one down' },
  /** A pit stop: the shop, the range, the dock. Nothing to do but enjoy it. */
  rest: { need: () => 0, goal: 'Pit stop: hit the shop, the range or the dock' },
};

/** The big one at a boss stop, and the keg it's after. */
export const BOSS = {
  /** It grows with the run and the crew. */
  hp: (stage: number, crew: number) => Math.round((260 + stage * 45) * (0.6 + 0.2 * Math.max(1, Math.min(8, crew)))),
  speed: 3.4,
  r: 1.6,
  /** Keg health a second while it's smashing, and how close it has to be. */
  smash: 26,
  reach: 3.2,
  /** What putting it down pays everyone. */
  pay: 120,
  /** How hard it swats someone on foot who gets in the way. */
  bite: 34,
};

export const KEG = { hp: 300, r: 1.1 };

/** Off the dock: how long the fish takes to bite, how long you have to set the hook, and the fight. */
export const FISH = {
  /** Seconds before a bite, and how long the window to strike is. */
  waitMin: 1.2,
  waitVar: 3.5,
  window: 0.9,
  /** How far out it starts, and how fast reeling brings it in. */
  far: 1,
  reel: 0.3,
  /** The fish pulls back: tension climbs while you reel and falls when you don't; over 1 the line snaps. */
  tension: 0.85,
  ease: 0.75,
  /** How hard it fights, by size, and how the fight wanders. */
  fight: 0.55,
  /** What the biggest one is worth on top of the flat pay. */
  prize: 40,
};

/** Casting off the dock: how far a cast of `power` (0..1) lands (m), and how long the bobber's in the air. */
export const CAST = { min: 4, max: 17, flight: 0.9 } as const;
export const castFar = (power: number) => CAST.min + (CAST.max - CAST.min) * Math.max(0, Math.min(1, power));

/** How hard a fish of this size pulls at moment `t` (0…1, a wandering surge). */
export const fishPull = (t: number, size: number) => FISH.fight * (0.55 + size * 0.75) * (0.75 + 0.45 * Math.sin(t * 2.3) * Math.sin(t * 0.7 + 1.3));

/** One tick of the fight: reeling raises the tension and brings it in; letting go eases both. */
export function fishStep(far: number, tension: number, size: number, t: number, reeling: boolean, dt: number) {
  const pull = fishPull(t, size);
  const next = Math.max(0, Math.min(1.2, tension + (reeling ? pull : -FISH.ease) * dt));
  return {
    far: Math.max(0, far - (reeling ? FISH.reel * dt : -FISH.reel * 0.35 * dt)),
    tension: next,
    snapped: next >= 1,
  };
}

/** What you can play at a pit stop. */
export type MiniKind = 'golf' | 'slots' | 'fish';

/** What the pit stop's own amusements pay. */
export const PIT = { fish: 14, golf: 10, slots: 1 };

export const RUN = {
  /** Stop when the bus is this close to the checkpoint's marker, going slower than `parkSpeed`. */
  parkRadius: 16,
  parkSpeed: 4,
  /** Scrap in each of your pockets when you wake up. */
  startScrap: 20,
  /** A repair kit's worth of bus; then what everyone gets for a scrap pile, a crate, and a cleared checkpoint
   *  (plus `clearPer` a leg). */
  repair: 250,
  scrap: 15,
  crate: 12,
  /** Paint a zombie dead and it's a little scrap in your own pocket (a chonk's worth more). */
  kill: 1,
  chonk: 3,
  clear: 40,
  clearPer: 6,
  /** Each cleared checkpoint patches the bus up this much (duct tape); a teed-off zombie this much. */
  patch: 150,
  teeHeal: 20,
  /** A full tank, what a metre of driving burns, a gas can by the road, and a jerry can lugged from the pump. */
  fuel: 100,
  burn: 0.02,
  gas: 35,
  jerry: 20,
  /** Getting knocked out costs you this share of your scrap (dropped in the scramble). */
  koLoss: 0.1,
  /** Seconds of lull at the start of each leg. */
  legCalm: 12,
} as const;

/** What scrap buys at the bus's store (B / D-pad up), out of your own pocket. Upgrades cost more a level at a time. */
export const UPGRADES = [
  { id: 'armor', name: 'Scrap armour', what: '+250 max bus health (and fills it)', max: 6, cost: 50 },
  { id: 'plow', name: 'Snow plow', what: 'A blade on the front: zombies bounce off at lower speed', max: 4, cost: 45 },
  { id: 'engine', name: 'Engine swap', what: '+8% speed, pulls harder up hills', max: 5, cost: 40 },
  { id: 'tank', name: 'Jerry-rigged tank', what: '+25 fuel and sips less', max: 4, cost: 35 },
  { id: 'hopper', name: 'Big hoppers', what: '+20 paintballs, quicker reloads for everyone', max: 4, cost: 30 },
  { id: 'forks', name: 'Pitchforks', what: 'Spikes down both sides: zombies chew the bus slower', max: 4, cost: 40 },
] as const;
/** Comforts bolted to the bus: everyone's, and you can sit on them. */
export const COMFORTS = [
  { id: 'couch', name: 'Roof couch', what: 'A couch on the roof deck. Sit down, feel better, watch the world go by', cost: 80 },
  { id: 'boombox', name: 'Boombox', what: 'Tunes on the roof. Everyone aboard heals a little quicker', cost: 60 },
  { id: 'bbq', name: 'Rooftop BBQ', what: 'Burgers up top: a bite back to full health whenever it’s hot', cost: 90 },
] as const;

export const REPAIR = { cost: 30, hp: 200 } as const;
/** For yourself: a paint grenade, and a bandage (back to full health). */
export const STORE = { nade: 15, bandage: 10 } as const;

/** Guns on the rack: what they cost before the run hands them out for free. */
export const GUN_COST = [0, 70, 130, 180, 240] as const;

/** Bolted to your own marker, for the rest of the run. */
export const KITS = [
  { id: 'scope', name: 'Red dot', what: 'Tighter shots with every gun', cost: 55 },
  { id: 'barrel', name: 'Long barrel', what: 'Every paintball hits harder', cost: 75 },
  { id: 'loader', name: 'Speed loader', what: 'Reload in half the time', cost: 50 },
] as const;
export const KIT = { scope: 0, barrel: 1, loader: 2 } as const;

/**
 * What `buy` takes: the bus upgrades first, then the one-offs, then the comforts, the guns, the kit and the
 * costumes, so a client's number always means the same thing.
 */
export const BUY = {
  repair: UPGRADES.length,
  nade: UPGRADES.length + 1,
  bandage: UPGRADES.length + 2,
  comfort: UPGRADES.length + 3,
  gun: UPGRADES.length + 3 + COMFORTS.length,
  kit: UPGRADES.length + 3 + COMFORTS.length + GUN_COST.length,
  fit: UPGRADES.length + 3 + COMFORTS.length + GUN_COST.length + KITS.length,
  /** At the pit stop's shop: fill the tank, and a full overhaul (the bus back to new). */
  fill: UPGRADES.length + 3 + COMFORTS.length + GUN_COST.length + KITS.length + FITS.length,
  overhaul: UPGRADES.length + 4 + COMFORTS.length + GUN_COST.length + KITS.length + FITS.length,
} as const;
/** How many different things are for sale (the highest `k` a client may send). */
export const BUY_MAX = BUY.overhaul;
/** The full tank and the overhaul at the pit shop. */
export const PIT_SHOP = { fill: 25, overhaul: 90 } as const;
/**
 * Where you can buy it. On the road the bus's store sells what you need right now (grenades, bandages, a quick
 * patch); everything else (parts, comforts, guns, gear, clothes, gas, the overhaul) is on the pit stop shop's shelves.
 */
/** The autopilot drives on the road, or out of a pit stop you've cleared (not mid-siege). */
export const canAuto = (r: Pick<RunState, 'phase' | 'done'>) => r.phase === 'drive' || (r.phase === 'stop' && r.done);

export const pitOnly = (k: number) => k !== BUY.nade && k !== BUY.bandage && k !== BUY.repair;
/** Index of each upgrade in `RunState.up`. */
export const UP = { armor: 0, plow: 1, engine: 2, tank: 3, hopper: 4, forks: 5 } as const;
export const upCost = (k: number, level: number) => UPGRADES[k].cost * (level + 1);

export type Phase = 'drive' | 'stop' | 'lost';

export interface RunState {
  seed: number;
  /** The leg you're on, from 0: its checkpoint is `checkpointOf(seed, stage)`. */
  stage: number;
  phase: Phase;
  busHp: number;
  /** Everyone's own scrap, by their place in the crew (join order). Yours to spend at the store, or to bet. */
  cash: number[];
  /** The checkpoint's job: how far along, how much it needs, and whether it's done (the gate's open). */
  prog: number;
  need: number;
  done: boolean;
  club: boolean;
  gordie: boolean;
  kills: number;
  yeets: number;
  /** Seconds since waking up, and metres driven. */
  time: number;
  dist: number;
  fuel: number;
  /** The waves (WAVES): which wave, how many are out there, the seconds left of this part of it, and which part. */
  round: number;
  left: number;
  calm: number;
  wave: WavePhase;
  /** The bus is driving itself (anyone aboard can switch it on; taking the wheel switches it off). */
  auto: boolean;
  /** Upgrade levels, in UPGRADES' order. */
  up: number[];
  /** How many times the bus has gone over (CLING.rolls ends the run), and how long it's lying on its side. */
  rolls: number;
  /** A boss stop's keg, while it's standing (0: no keg, or it's been smashed). */
  keg: number;
  /** Bought by each player, by their place: the guns and the kit they own, and the costume they're wearing. */
  guns: number[];
  kit: number[];
  fit: number[];
  /** The comforts bolted to the bus, for everyone (a bit each, COMFORTS). */
  comfort: number;
  down: number;
  /** This leg's trial: floaties strapped on (the lake), how far the canyon's bridge is cranked down (0-1), where the
   *  train is on the trestle (road distance, m; -1 none yet, -2 gone). */
  floaties: number;
  bridge: number;
  train: number;
  /** The plane parts bolted on (a bitmask of PARTS): they stay for the whole run. All of them and the bus flies. */
  parts: number;
}

export function newRun(seed: number, crew = 1): RunState {
  return {
    seed,
    stage: 0,
    phase: 'drive',
    busHp: BUS.hp,
    cash: Array.from({ length: MAX_PLAYERS }, (_, i) => (i < Math.max(1, crew) ? RUN.startScrap : 0)),
    prog: 0,
    need: 1,
    done: false,
    club: false,
    gordie: false,
    kills: 0,
    yeets: 0,
    time: 0,
    dist: 0,
    fuel: RUN.fuel,
    round: 0,
    left: 0,
    calm: WAVES.time[0],
    wave: 0,
    auto: false,
    up: UPGRADES.map(() => 0),
    rolls: 0,
    keg: 0,
    guns: new Array(MAX_PLAYERS).fill(0),
    kit: new Array(MAX_PLAYERS).fill(0),
    fit: new Array(MAX_PLAYERS).fill(0),
    comfort: 0,
    down: 0,
    floaties: 0,
    bridge: 0,
    train: -1,
    parts: 0,
  };
}

/** All the plane parts (the bitmask with every bit set). */
export const ALL_PARTS = 7;
export const hasWings = (r: Pick<RunState, 'parts'>) => (r.parts & ALL_PARTS) === ALL_PARTS;

/**
 * The trials' tunables (route.ts `TRIAL` has their shapes):
 * - FLOAT: on the lake with enough floaties the bus floats, slower, bobbing; a floatie found with plenty already
 *   pays scrap.
 * - FALL: off the trestle or into the canyon: what it costs the bus, and where the boys winch it back to (road points
 *   back from the edge: the trestle's last stretch, the canyon's run-up).
 * - TRAIN: on the trestle a train comes up behind; it starts this far back, at this speed (faster as it goes), and a
 *   hit costs this and knocks it back.
 * - FLY: off the canyon's lip with the wings: the push up (plus a bit for speed), gravity with the wings (and without).
 * - WINCH: crank the canyon's old bridge down by standing at the winch: seconds alone (more of you go quicker).
 */
export const FLOAT = { speed: 10, bob: 0.18, sink: 0.35, pay: 6 } as const;
export const FALL = { damage: 70, back: 14, run: 22 } as const;
export const TRAIN = { start: 150, speed: 13, accel: 0.25, top: 21, damage: 55, knock: 70 } as const;
export const FLY = { up: 4.5, wings: 3.6, none: 9.8, lift: 0.022 } as const;
export const WINCH = { time: 32, crew: 0.6, reach: 4 } as const;

/** Off the canyon's lip at speed `v`: how fast the bus is rising (with the wings it soars, without it barely hops). */
export const launch = (v: number, wings: boolean) => (wings ? FLY.up + v * FLY.lift * 10 : 2 + v * 0.1);

/** One tick in the air: gravity (much less of it with the wings). */
export function airStep(a: { y: number; vy: number; wings: boolean }, dt: number) {
  a.vy -= (a.wings ? FLY.wings : FLY.none) * dt;
  a.y += a.vy * dt;
  return a;
}

/** How far (m) the bus carries off a lip at speed `v` before it's dropped `drop` m below it. */
export function carry(v: number, wings: boolean, drop: number) {
  const a = { y: 0, vy: launch(v, wings), wings };
  let t = 0;
  while (a.y > -drop || a.vy > 0) {
    airStep(a, 1 / 60);
    t += 1 / 60;
    if (t > 60) break;
  }
  return v * t;
}

export const maxHp = (r: Pick<RunState, 'up'>) => BUS.hp + r.up[UP.armor] * 250;
export const maxFuel = (r: Pick<RunState, 'up'>) => RUN.fuel + r.up[UP.tank] * 25;
export const burnOf = (r: Pick<RunState, 'up'>) => RUN.burn * (1 - r.up[UP.tank] * 0.08);
export const hopperOf = (r: Pick<RunState, 'up'>) => GUN.hopper + r.up[UP.hopper] * 20;
export const reloadKit = (r: Pick<RunState, 'kit'>, who: number) => (hasKit(r, who, KIT.loader) ? 0.5 : 1);
export const reloadOf = (r: Pick<RunState, 'up'>) => GUN.reload * (1 - r.up[UP.hopper] * 0.12);
/** The engine's pull (top speed, acceleration and climbing), from the engine upgrade. */
export const powerOf = (r: Pick<RunState, 'up'>) => 1 + r.up[UP.engine] * 0.08;
export const yeetSpeedOf = (r: Pick<RunState, 'up'>) => HORDE.yeetSpeed - r.up[UP.plow] * 1.1;
export const chewOf = (r: Pick<RunState, 'up'>) => 1 - r.up[UP.forks] * 0.15;

/** What `k` costs right now (Infinity: it can't be bought, e.g. maxed out or the bus is already whole). */
export function priceOf(r: RunState, k: number, who = 0): number {
  if (k === BUY.repair) return r.busHp >= maxHp(r) ? Infinity : REPAIR.cost;
  if (k === BUY.fill) return r.fuel >= maxFuel(r) - 1 ? Infinity : PIT_SHOP.fill;
  if (k === BUY.overhaul) return r.busHp >= maxHp(r) ? Infinity : PIT_SHOP.overhaul;
  if (k > BUY.overhaul || k < 0) return Infinity;
  if (k === BUY.nade) return STORE.nade;
  if (k === BUY.bandage) return STORE.bandage;
  if (k >= BUY.fit) {
    const f = FITS[k - BUY.fit];
    return !f || (r.fit[who] ?? 0) === k - BUY.fit ? Infinity : f.cost;
  }
  if (k >= BUY.kit) {
    const i = k - BUY.kit;
    return !KITS[i] || hasKit(r, who, i) ? Infinity : KITS[i].cost;
  }
  if (k >= BUY.gun) {
    const i = k - BUY.gun;
    return !GUNS[i] || ownsGun(r, who, i) ? Infinity : GUN_COST[i];
  }
  if (k >= BUY.comfort) {
    const i = k - BUY.comfort;
    return !COMFORTS[i] || hasComfort(r, i) ? Infinity : COMFORTS[i].cost;
  }
  const u = UPGRADES[k];
  return !u || r.up[k] >= u.max ? Infinity : upCost(k, r.up[k]);
}

/** Whether `who` can pick gun `g` up: the run hands them out as you clear stops, or you buy them early. */
export const ownsGun = (r: Pick<RunState, 'stage' | 'done' | 'guns'>, who: number, g: number) =>
  g < gunsUnlocked(r.stage + (r.done ? 1 : 0)) || (((r.guns[who] ?? 0) >> g) & 1) === 1;
export const hasKit = (r: Pick<RunState, 'kit'>, who: number, i: number) => (((r.kit[who] ?? 0) >> i) & 1) === 1;
export const hasComfort = (r: Pick<RunState, 'comfort'>, i: number) => ((r.comfort >> i) & 1) === 1;

/**
 * Crew member `who` buys `k` (see BUY) if they can afford it, and if they're where it's sold (`atPit`: in the pit
 * stop's shop). Grenades and bandages are theirs: their screen hands them over.
 */
export function buy(r: RunState, k: number, who: number, atPit = false): boolean {
  if (pitOnly(k) && !atPit) return false;
  const cost = priceOf(r, k, who);
  if (!(r.cash[who] >= cost)) return false;
  r.cash[who] -= cost;
  if (k === BUY.repair) r.busHp = Math.min(maxHp(r), r.busHp + REPAIR.hp);
  else if (k === BUY.fill) r.fuel = maxFuel(r);
  else if (k === BUY.overhaul) r.busHp = maxHp(r);
  else if (k >= BUY.fit) r.fit[who] = k - BUY.fit;
  else if (k >= BUY.kit) r.kit[who] |= 1 << (k - BUY.kit);
  else if (k >= BUY.gun) r.guns[who] |= 1 << (k - BUY.gun);
  else if (k >= BUY.comfort) r.comfort |= 1 << (k - BUY.comfort);
  else if (k < UPGRADES.length) {
    r.up[k]++;
    if (k === UP.armor) r.busHp = maxHp(r);
    if (k === UP.tank) r.fuel = Math.min(maxFuel(r), r.fuel + 25);
  }
  return true;
}

/** A short line for the HUD: what to do now. */
export function objective(r: RunState, job: Job, place: string): string {
  if (r.phase === 'lost') return 'The bus is done.';
  if (r.phase === 'drive') return r.done ? 'Back on the road: drive on through the gate' : `Drive to the pit stop: ${place}`;
  if (job === 'boss' && !r.done) return `Defend the keg from the big one${r.keg > 0 ? '' : ' (the keg’s gone)'}`;
  return 'Pit stop: the shop, the range, the dock. Drive on when you’re ready';
}

// ---------------------------------------------------------------------------------------------
// Zombies and guns

export type ZKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19;
/** How many kinds there are (kinds are 0 up to this). */
export const Z_KINDS = 20;

/**
 * What makes a kind different (the director plays these out; models.ts gives each its look):
 * - `crawl`: legless, low and quick along the ground. - `scream`: shrieks when it spots the bus and every zombie
 *   round it goes wild (`SCREAM`). - `bloat`: bursts when it dies, blowing the others off the bus (and hurting it
 *   if it was hanging on: `BLOAT`). - `pounce`: leaps from a long way out. - `spit`: keeps its distance and spits
 *   acid at the bus (`SPIT`). - `charge`: charges and rams the bus (`CHARGE`). - `spider`: climbs up onto the roof.
 *   - `lurk`: lies in the road playing dead, then jumps at the windscreen as you pass (`LURK`). - `burn`: on fire;
 *   chews the bus faster. - `heal`: patches up every zombie round it (`MEDIC`). - `zigzag`: jinks about, hard to hit.
 *   - `drag`: so heavy hanging on that the bus slows (`DRAG`). - `pack`: comes in a gang (`PACK`). - `ghost`: you
 *   can't see it until it's right on you (`GHOST`). - `boss`: the big one, at a siege.
 */
export type ZTrait = 'none' | 'crawl' | 'scream' | 'bloat' | 'pounce' | 'spit' | 'charge' | 'spider' | 'lurk' | 'burn' | 'heal' | 'zigzag' | 'drag' | 'pack' | 'ghost' | 'boss';

/**
 * Every kind. `hp` in paintballs (a Marker hit does 1); `armor`: the share of a hit that gets through; `damage`: bus
 * health a second while it hangs on; `bite`: what one bite takes off a player on foot; `weight`: how hard it hauls on
 * the bus hanging off a side (`CLING`); `reach`: how far out it leaps for the bus from; `unlock`: the first leg it
 * turns up on; `share`: how often, once it does. Fewer of them than there used to be, and they take some killing.
 */
export const ZOMBIE: Record<ZKind, { name: string; speed: number; hp: number; armor: number; r: number; damage: number; bite: number; weight: number; reach: number; unlock: number; share: number; trait: ZTrait }> = {
  0: { name: 'Shambler', speed: 6.5, hp: 6, armor: 1, r: 0.45, damage: 1.2, bite: 12, weight: 1, reach: 5, unlock: 0, share: 5, trait: 'none' },
  1: { name: 'Sprinter', speed: 10, hp: 4, armor: 1, r: 0.4, damage: 0.9, bite: 9, weight: 0.8, reach: 5, unlock: 0, share: 3, trait: 'none' },
  2: { name: 'Chonk', speed: 4.8, hp: 16, armor: 1, r: 0.75, damage: 2.4, bite: 24, weight: 2.3, reach: 2.1, unlock: 2, share: 1.4, trait: 'none' },
  3: { name: 'Leaper', speed: 9.5, hp: 4, armor: 1, r: 0.38, damage: 0.9, bite: 10, weight: 0.9, reach: 9, unlock: 1, share: 1.8, trait: 'none' },
  4: { name: 'The Big One', speed: 3.4, hp: 300, armor: 1, r: 1.6, damage: 9, bite: 34, weight: 4, reach: 0, unlock: 999, share: 0, trait: 'boss' },
  5: { name: 'Crawler', speed: 7.5, hp: 5, armor: 1, r: 0.4, damage: 1, bite: 10, weight: 0.7, reach: 2.6, unlock: 0, share: 2, trait: 'crawl' },
  6: { name: 'Screamer', speed: 8, hp: 6, armor: 1, r: 0.4, damage: 0.8, bite: 8, weight: 0.8, reach: 5, unlock: 2, share: 0.9, trait: 'scream' },
  7: { name: 'Bloater', speed: 4.2, hp: 14, armor: 1, r: 0.8, damage: 1.5, bite: 16, weight: 2, reach: 2.6, unlock: 1, share: 1, trait: 'bloat' },
  8: { name: 'Riot Cop', speed: 6, hp: 12, armor: 0.5, r: 0.5, damage: 1.6, bite: 14, weight: 1.4, reach: 4, unlock: 3, share: 1, trait: 'none' },
  9: { name: 'Pouncer', speed: 9, hp: 5, armor: 1, r: 0.4, damage: 1, bite: 12, weight: 1, reach: 16, unlock: 3, share: 1, trait: 'pounce' },
  10: { name: 'Spitter', speed: 7, hp: 7, armor: 1, r: 0.45, damage: 0.8, bite: 10, weight: 1, reach: 0, unlock: 2, share: 0.9, trait: 'spit' },
  11: { name: 'Linebacker', speed: 9, hp: 20, armor: 0.8, r: 0.7, damage: 2, bite: 20, weight: 2, reach: 0, unlock: 4, share: 0.7, trait: 'charge' },
  12: { name: 'Wall Spider', speed: 9, hp: 6, armor: 1, r: 0.4, damage: 1.4, bite: 12, weight: 0.8, reach: 6, unlock: 4, share: 1, trait: 'spider' },
  13: { name: 'Lurker', speed: 8, hp: 8, armor: 1, r: 0.45, damage: 1.3, bite: 14, weight: 1, reach: 0, unlock: 1, share: 1, trait: 'lurk' },
  14: { name: 'Burner', speed: 8, hp: 8, armor: 1, r: 0.45, damage: 2.6, bite: 16, weight: 1, reach: 5, unlock: 3, share: 1, trait: 'burn' },
  15: { name: 'Medic', speed: 6, hp: 8, armor: 1, r: 0.45, damage: 1, bite: 10, weight: 1, reach: 5, unlock: 4, share: 0.7, trait: 'heal' },
  16: { name: 'Clown', speed: 10, hp: 5, armor: 1, r: 0.42, damage: 1, bite: 10, weight: 0.9, reach: 6, unlock: 1, share: 1, trait: 'zigzag' },
  17: { name: 'Brute', speed: 5.5, hp: 40, armor: 0.8, r: 0.9, damage: 3, bite: 30, weight: 3, reach: 2.6, unlock: 5, share: 0.5, trait: 'drag' },
  18: { name: 'Gremlin', speed: 11, hp: 2, armor: 1, r: 0.3, damage: 0.5, bite: 6, weight: 0.35, reach: 6, unlock: 0, share: 0.8, trait: 'pack' },
  19: { name: 'Wraith', speed: 9, hp: 7, armor: 1, r: 0.4, damage: 1.4, bite: 14, weight: 0.8, reach: 7, unlock: 3, share: 1, trait: 'ghost' },
};

/** What to do about each kind, said the first time one turns up on a run. */
export const Z_TIPS: Partial<Record<ZKind, string>> = {
  2: 'CHONK: takes a lot of paint, and it’s heavy on the side of the bus.',
  3: 'LEAPER: jumps on from a long way out.',
  5: 'CRAWLER: low and quick. Aim down.',
  6: 'SCREAMER: shoot it before it shrieks, or everything near it goes wild.',
  7: 'BLOATER: pop it before it climbs on. It bursts, and blows the others off.',
  8: 'RIOT COP: armoured. Half your paint bounces off.',
  9: 'POUNCER: on all fours, and it jumps from way out.',
  10: 'SPITTER: hangs back and spits acid at the bus. Pick it off.',
  11: 'LINEBACKER: it charges and rams the bus. Stop it or outrun it.',
  12: 'WALL SPIDER: climbs up onto the roof.',
  13: 'LURKER: that body in the road isn’t dead.',
  14: 'BURNER: on fire. It chews through the bus twice as fast.',
  15: 'MEDIC: heals the others. Shoot it first.',
  16: 'CLOWN: jinks about. Hard to hit.',
  17: 'BRUTE: enormous. Hanging on, it drags the bus to a crawl.',
  18: 'GREMLINS: tiny, quick, and never alone.',
  19: 'WRAITH: you won’t see it until it’s on you.',
};

/** Screamers: how far the shriek carries, and how long (and how much faster) everything in it runs. */
export const SCREAM = { spot: 40, r: 30, time: 7, boost: 1.45 } as const;
/** Bloaters: how far the burst knocks zombies off the bus, and what it does to the bus if it was hanging on. */
export const BLOAT = { r: 5, bus: 22 } as const;
/** Spitters: the range they hang back at, how often they spit, how hard it hits, how long it's in the air. */
export const SPIT = { near: 9, far: 24, every: 2.8, damage: 9, flight: 0.7 } as const;
/** Linebackers: they charge from `from` m out at `boost` times their speed; a ram's damage. */
export const CHARGE = { from: 18, boost: 1.7, damage: 26 } as const;
/** Lurkers: lying in the road, they go for the windscreen once the bus is this close. */
export const LURK = { trigger: 18 } as const;
/** Medics: every `every` s they heal the zombies within `r` m by `hp`. */
export const MEDIC = { r: 9, every: 1, hp: 2 } as const;
/** Brutes hanging on slow the bus by this share a second each. */
export const DRAG = 0.22;
/** Gremlins come in gangs this big. */
export const PACK = 4;
/** Wraiths can't be seen further than this from the bus. */
export const GHOST = { seen: 15 } as const;
/** Jump scares: every so often in a build or a surge, something lands right at a window or on the windscreen. */
export const SCARE = { every: 14, everyVar: 12, kinds: [13, 19, 12, 1, 9] as readonly ZKind[] } as const;

/** Which kinds turn up on leg `stage` (not the big one), and how often each does. */
export function kindsFor(stage: number): { k: ZKind; share: number }[] {
  const out: { k: ZKind; share: number }[] = [];
  for (let k = 0 as ZKind; k < Z_KINDS; k = (k + 1) as ZKind) if (ZOMBIE[k].unlock <= stage && ZOMBIE[k].share > 0) out.push({ k, share: ZOMBIE[k].share });
  return out;
}

/** The further you get, the faster they come (a share on top per leg, capped). */
export const zSpeed = (stage: number) => 1 + Math.min(0.35, stage * 0.02);

/**
 * The drive is a roller coaster: a lull (a few stragglers, time to hit the bong), a build (more and more of them
 * pouring out of the trees), then a surge (everything at once), and round again. Each wave is bigger than the last.
 */
export type WavePhase = 0 | 1 | 2;
export const WAVE_NAMES = ['LULL', 'HORDE INCOMING', 'SURGE'] as const;
export const WAVES = {
  /** Seconds of each part: the lull, the build, the surge. */
  time: [20, 16, 18] as const,
  /** Zombies a second in each (before the crew, the leg and the wave grow it). Not many: they're tough. */
  rate: [0.15, 0.7, 1.6] as const,
  /** Each wave sends this share more than the last (capped). */
  grow: 0.12,
  growMax: 2.2,
  /** How many can be out at once (before the crew). */
  alive: [4, 12, 24] as const,
} as const;

/** One tick of the wave clock: the part it's in, the seconds left of it, and which wave it is. */
export function waveStep(w: { phase: WavePhase; left: number; n: number }, dt: number) {
  w.left -= dt;
  while (w.left <= 0) {
    w.phase = ((w.phase + 1) % 3) as WavePhase;
    if (w.phase === 0) w.n++;
    w.left += WAVES.time[w.phase];
  }
  return w;
}

/** Zombies a second right now. */
export const waveRate = (phase: WavePhase, n: number, stage: number, crew: number) =>
  WAVES.rate[phase] * Math.min(WAVES.growMax, 1 + n * WAVES.grow + stage * 0.05) * HORDE.crewScale(crew);

export const HORDE = {
  /** The horde grows with the crew: solo gets half, four get the lot, a full bus of eight about half again. */
  crewScale: (crew: number) => 0.35 + 0.15 * Math.max(1, Math.min(8, crew)),
  /** Where they come from: out of the scenery beside the road ahead (m ahead of the bus, m off the road's centre). */
  ahead: 45,
  aheadVar: 75,
  off: 9,
  offVar: 30,
  /** A share of them stand right in the road, to be yeeted. */
  inRoad: 0.22,
  /** A siege (parked under attack): a ring round the bus. */
  near: 35,
  far: 70,
  /** Gone if they fall this far behind (or wander this far off). */
  despawn: 95,
  /** Hit by a bus going faster than this and they fly. Slower, they get shoved. */
  yeetSpeed: 5,
  /** There are few of them, so each one hanging on really hurts: this much on top of its kind's `damage`. */
  chew: 2.6,
  /** They grab on from this close (and leap for the side from their kind's `reach`). */
  climbReach: 0.9,
  /** A leap's flight time (s, plus a bit a metre) and how high it arcs (m, plus a bit a metre). */
  leapTime: 0.35,
  leapPer: 0.03,
  leapHigh: 1.2,
  leapHighPer: 0.12,
  /** How far ahead (s) they aim to cut the bus off. */
  lead: 2.2,
  /** They go for someone on foot within this (m) rather than the bus, and bite every `bite` s within `biteReach`. */
  chase: 40,
  bite: 0.9,
  biteReach: 0.7,
} as const;

/**
 * Zombies hanging off the sides, like Zombie Highway: their weight hauls the wheel their way and leans the bus,
 * and far enough over it rolls. Scrape them along something solid (a wreck, a boulder, a gate post) and they come
 * off — cheaper than paint, and the whole point of the plow and the pitchforks.
 */
export const CLING = {
  /** How hard a zombie of weight 1 pulls the wheel, and how far it leans the bus (radians). */
  pull: 0.085,
  lean: 0.05,
  /** Cornering at speed with a load on leans it further. */
  corner: 0.5,
  /** How fast the lean follows what's hanging on (rad/s). */
  settle: 1.6,
  /** Over this far (radians) and the bus goes over; armour plate lowers the bus and buys you a bit more. */
  tip: 0.68,
  tipPerArmor: 0.035,
  /** A roll: the damage, how long the bus lies there, and how many the run survives. */
  rollDamage: 260,
  rollTime: 3,
  rolls: 3,
  /** Scraping: how close the side has to pass something solid, and how fast you have to be going. */
  scrape: 1.1,
  scrapeSpeed: 5,
  /** Scraping one off pays the driver this. */
  scrapePay: 2,
} as const;

/** The net weight hanging off the sides: negative to the left, positive to the right. */
export function clingLoad(on: readonly { side: number; k: ZKind }[]): number {
  let load = 0;
  for (const z of on) load += Math.sign(z.side) * (ZOMBIE[z.k]?.weight ?? 1);
  return load;
}

/** What that load does to the wheel (-1 to 1), given the bus's upgrades. */
export const pullOf = (load: number, r: Pick<RunState, 'up'>) => Math.max(-1, Math.min(1, (load * CLING.pull) / (1 + r.up[UP.armor] * 0.12)));

/** How far over the bus can go before it rolls. */
export const tipOf = (r: Pick<RunState, 'up'>) => CLING.tip + r.up[UP.armor] * CLING.tipPerArmor;

/** One tick of the lean: where it settles with that load, plus the cornering, and whether it just went over. */
export function stepLean(lean: number, load: number, b: Bus, dt: number, tip: number): { lean: number; rolled: boolean } {
  const speedK = Math.min(1, Math.abs(b.v) / BUS.maxSpeed);
  const want = load * CLING.lean + Math.sign(load || 1) * Math.abs(b.steer * speedK * CLING.corner * load * CLING.lean);
  const next = lean + (want - lean) * Math.min(1, CLING.settle * dt);
  return Math.abs(next) > tip ? { lean: 0, rolled: true } : { lean: next, rolled: false };
}

/** Which side of the bus is scraping something solid right now (-1 left, 1 right, 0 neither). */
export function scrapeSide(b: Bus, obstacles: readonly Obstacle[]): number {
  if (Math.abs(b.v) < CLING.scrapeSpeed) return 0;
  const f = fwdOf(b.h);
  const rt = rightOf(b.h);
  for (const off of BUS.hull) {
    const cx = b.x + f.x * off;
    const cz = b.z + f.z * off;
    for (const o of obstacles) {
      const dx = o.x - cx;
      const dz = o.z - cz;
      const reach = BUS.hullR + o.r + CLING.scrape;
      if (dx * dx + dz * dz >= reach * reach) continue;
      const lat = rt.x * dx + rt.z * dz;
      const along = f.x * dx + f.z * dz;
      // Beside the bus rather than straight ahead of it: that's a scrape, not a crash.
      if (Math.abs(lat) > Math.abs(along)) return Math.sign(lat) || 1;
    }
  }
  return 0;
}

export const GUN = {
  /** Paintballs per second (held), hopper, reload (s), ball speed (m/s), gravity on the ball. */
  rate: 9,
  hopper: 40,
  reload: 1.4,
  speed: 75,
  gravity: 9,
  /** A ball's life (s). */
  life: 1.6,
  damage: 1,
} as const;

/**
 * The guns, unlocked for the whole crew as checkpoints are cleared (`unlock`: how many). Each fires `pellets`
 * paintballs a shot inside `spread`, `rate` shots a second, each doing `damage`; `hopper` scales the hopper; `splash`
 * (m) paints everything round where it lands; `speed` and `gravity` scale the ball's flight.
 */
export const GUNS = [
  { name: 'Marker', unlock: 0, rate: 9, pellets: 1, spread: 0.025, damage: 1, hopper: 1, splash: 0, speed: 1, gravity: 1 },
  { name: 'Splatter Shotty', unlock: 2, rate: 1.7, pellets: 7, spread: 0.11, damage: 1, hopper: 0.3, splash: 0, speed: 0.9, gravity: 1 },
  { name: 'Paint Minigun', unlock: 4, rate: 22, pellets: 1, spread: 0.06, damage: 1, hopper: 3, splash: 0, speed: 1, gravity: 1 },
  { name: 'Long Tom', unlock: 6, rate: 1.1, pellets: 1, spread: 0.002, damage: 8, hopper: 0.2, splash: 0, speed: 2.2, gravity: 0.3 },
  { name: 'Balloon Launcher', unlock: 9, rate: 0.9, pellets: 1, spread: 0.01, damage: 4, hopper: 0.15, splash: 5.5, speed: 0.5, gravity: 2.2 },
] as const;
/** How many guns the crew has after clearing `cleared` checkpoints. */
export const gunsUnlocked = (cleared: number) => GUNS.filter((g) => g.unlock <= cleared).length;

/** Paint grenades (G / D-pad down): lobbed, they burst where they land. You carry a few; clearing a checkpoint restocks. */
export const NADE = { start: 2, max: 5, perClear: 2, splash: 7, damage: 6, speed: 24, lob: 0.35, gravity: 22, cooldown: 0.8 } as const;

export const CLUB = {
  /** A swing reaches this far from the bus's side (or from you, on foot), in a cone this wide, and launches them. */
  reach: 4.5,
  cone: 1.1,
  cooldown: 0.7,
  damage: 99,
} as const;

/** A stack of red barrels going up: everything within `r` m flies (and, rammed, it costs the bus `bus`). */
export const BOOM = { r: 9, bus: 30, push: 17 } as const;
/** Smashing through a barricade: the speed the bus keeps, and the scrap in the wreckage for everyone. */
export const PLANKS = { keep: 0.82, scrap: 4 } as const;

/** Gordie on the bus: a shot every `every` s at the nearest zombie in range, hitting `hit` of the time. */
export const GORDIE = { every: 0.7, range: 35, hit: 0.55 } as const;

// ---------------------------------------------------------------------------------------------
// Minigames

/**
 * Golf at the pit stop's driving range, for real: stand on the mat, aim down the range, hold to wind up the swing
 * and let go. The ball flies, bounces and rolls over the actual ground; flags stand out at the distances in
 * `flags`, and landing near one pays a bonus.
 */
export const GOLF = {
  /** The swing meter fills over `charge` s, then sweeps back down. */
  charge: 1.1,
  /** A full swing's ball speed (m/s), its loft (radians above where you look, held level-ish), the air's drag. */
  speed: 58,
  loft: 0.32,
  drag: 0.11,
  gravity: 9.8,
  /** Landing: how much of the fall it bounces back up, how much run it keeps, how hard the grass slows the roll. */
  bounce: 0.38,
  keep: 0.72,
  roll: 3.2,
  /** Grass grabs a rolling ball harder the faster it's going (1/s). */
  rollDrag: 1.4,
  /** The flags down the range (m from the mat), and how close counts as "on the pin". */
  flags: [60, 110, 160, 220] as const,
  pin: 7,
  /** What a ball pays: a scrap per `per` metres, plus a pin bonus; never more than `max`. */
  per: 8,
  pinPay: 25,
  max: 120,
} as const;

/** A ball in the air or rolling (world metres, m/s); `done` once it's stopped. */
export interface GolfBall {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  done: boolean;
  /** Seconds since the swing. */
  t: number;
}

/** A sweep from 0 to 1 and back over `period` seconds. */
export const sweep = (t: number, period: number) => {
  const k = ((t % period) + period) % period / period;
  return k < 0.5 ? k * 2 : 2 - k * 2;
};

/** The ball off the club: `power` 0..1 along world yaw `yaw` (0 faces -Z), tilted up by `pitch` plus the loft. */
export function teeOff(x: number, y: number, z: number, yaw: number, pitch: number, power: number): GolfBall {
  const sp = GOLF.speed * Math.max(0.08, Math.min(1, power));
  const up = Math.max(0.05, Math.min(1.2, GOLF.loft + pitch * 0.6));
  return { x, y, z, vx: -Math.sin(yaw) * Math.cos(up) * sp, vy: Math.sin(up) * sp, vz: -Math.cos(yaw) * Math.cos(up) * sp, done: false, t: 0 };
}

/** One step of a golf ball over the ground `g(x, z)`: flight with drag, bounces, then a roll down the slopes. */
export function ballStep(b: GolfBall, dt: number, g: (x: number, z: number) => number) {
  if (b.done) return b;
  b.t += dt;
  const gy = g(b.x, b.z);
  const flying = b.y > gy + 0.03 || b.vy > 0.5;
  if (flying) {
    const k = Math.max(0, 1 - GOLF.drag * dt);
    b.vx *= k;
    b.vz *= k;
    b.vy -= GOLF.gravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    const land = g(b.x, b.z);
    if (b.y <= land) {
      b.y = land;
      b.vy = b.vy < -2.5 ? -b.vy * GOLF.bounce : 0;
      b.vx *= GOLF.keep;
      b.vz *= GOLF.keep;
    }
    return b;
  }
  // Rolling: the grass slows it, the slope pulls it.
  const e = 0.5;
  const sx = (g(b.x + e, b.z) - g(b.x - e, b.z)) / (2 * e);
  const sz = (g(b.x, b.z + e) - g(b.x, b.z - e)) / (2 * e);
  b.vx -= sx * GOLF.gravity * 0.6 * dt;
  b.vz -= sz * GOLF.gravity * 0.6 * dt;
  const sp = Math.hypot(b.vx, b.vz);
  const slow = (GOLF.roll + sp * GOLF.rollDrag) * dt;
  if (sp <= slow || b.t > 20) {
    b.vx = b.vz = b.vy = 0;
    b.done = true;
  } else {
    b.vx *= (sp - slow) / sp;
    b.vz *= (sp - slow) / sp;
  }
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.y = g(b.x, b.z);
  return b;
}

/** What a ball that stopped `dist` m down the range, `pinDist` m from the nearest flag, pays. */
export const golfPay = (dist: number, pinDist: number) =>
  Math.max(0, Math.min(GOLF.max, Math.round(Math.max(0, dist) / GOLF.per) + (pinDist <= GOLF.pin ? GOLF.pinPay : 0)));

/** Slots: the reel symbols, and what a line pays. */
export const SLOTS = ['🧟', '🍺', '💀', '🎃', '💰', '7'] as const;
/** Each reel spins at its own speed (symbols per second); you stop them one at a time. */
export const REEL_SPEED = [7, 9, 11.5] as const;
/** Which symbol a reel shows `t` seconds after it started at `start`. */
export const reelAt = (t: number, reel: number, start = 0) => Math.floor(start + t * REEL_SPEED[reel]) % SLOTS.length;
export const SLOT_PAY = { triple7: 400, tripleCash: 250, triple: 120, pair: 50 } as const;

export function slotPay(reels: readonly number[]): number {
  const [a, b, c] = reels;
  if (a === b && b === c) return SLOTS[a] === '7' ? SLOT_PAY.triple7 : SLOTS[a] === '💰' ? SLOT_PAY.tripleCash : SLOT_PAY.triple;
  if (a === b || b === c || a === c) return SLOT_PAY.pair;
  return 0;
}

/** The most one pull can pay (the host clamps what it's told). */
export const SLOT_MAX = SLOT_PAY.triple7;

// ---------------------------------------------------------------------------------------------
// Hanging out on the bus: the bong, the cooler, the card table

/** Stations inside the bus (bus-local, like a Spot) and what they do for you. */
export const HANG = {
  bong: { side: 0.75, along: -4.4, heal: 30, high: 12 },
  cooler: { side: -0.75, along: -4.4, heal: 15, tipsy: 14 },
  table: { side: 0.7, along: 0.5 },
  /** Bought and bolted to the roof deck (COMFORTS): a couch to sit on and a BBQ to eat off. */
  couch: { side: -0.55, along: -2.4, heal: 22 },
  bbq: { side: 0.75, along: -4.2, heal: 100 },
  /** How close you have to stand (m). */
  reach: 1.1,
} as const;

export type HangKind = 'bong' | 'cooler' | 'table' | 'couch' | 'bbq';
/** Which station you're standing at, if any: the bong, the cooler and the cards inside, the comforts up top. */
export function hangAt(p: Spot, comfort = 0): HangKind | null {
  const near = (k: HangKind) => Math.hypot(p.side - HANG[k].side, p.along - HANG[k].along) < HANG.reach;
  if (p.level !== 0) {
    if (((comfort >> 0) & 1) === 1 && near('couch')) return 'couch';
    if (((comfort >> 2) & 1) === 1 && near('bbq')) return 'bbq';
    return null;
  }
  for (const k of ['bong', 'cooler', 'table'] as const) if (near(k)) return k;
  return null;
}

/** Your own gear: the red dot tightens every gun, the long barrel hits harder, the speed loader halves reloads. */
export const spreadOf = (r: Pick<RunState, 'kit'>, who: number, g: number) => (GUNS[g]?.spread ?? 0) * (hasKit(r, who, KIT.scope) ? 0.45 : 1);
export const kitDamage = (r: Pick<RunState, 'kit'>, who: number) => (hasKit(r, who, KIT.barrel) ? 1 : 0);
/** The boombox has everyone aboard pulling themselves together quicker. */
export const regenOf = (r: Pick<RunState, 'comfort'>) => FOOT.regen * (hasComfort(r, 1) ? 1.7 : 1);

/** Cards are 0-51: rank c % 13 (0 is a two, 12 an ace), suit ⌊c / 13⌋. */
export const rankOf = (c: number) => c % 13;
export const suitOf = (c: number) => Math.floor(c / 13);

export const HANDS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'] as const;

/**
 * A five-card poker hand as a list to compare (bigger wins, entry by entry): the kind (index into HANDS), then the
 * ranks that break ties.
 */
export function pokerScore(hand: readonly number[]): number[] {
  const ranks = hand.map(rankOf).sort((a, b) => b - a);
  const flush = hand.every((c) => suitOf(c) === suitOf(hand[0]));
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // Groups first (fours, threes, pairs), each by rank.
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const order = groups.map(([r]) => r);
  const wheel = ranks.join() === '12,3,2,1,0';
  const straight = counts.size === 5 && (ranks[0] - ranks[4] === 4 || wheel);
  const top = wheel ? [3] : [ranks[0]];
  if (straight && flush) return [8, ...top];
  if (groups[0][1] === 4) return [7, ...order];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...order];
  if (flush) return [5, ...ranks];
  if (straight) return [4, ...top];
  if (groups[0][1] === 3) return [3, ...order];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...order];
  if (groups[0][1] === 2) return [1, ...order];
  return [0, ...ranks];
}

/** > 0 if hand `a` beats `b`, < 0 if it loses, 0 for a split pot. */
export function pokerCompare(a: readonly number[], b: readonly number[]) {
  const x = pokerScore(a);
  const y = pokerScore(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
export const handName = (hand: readonly number[]) => HANDS[pokerScore(hand)[0]];

/** Blackjack at the card table, against the dealer (who draws to 17). A natural pays 3:2. */
export const BLACKJACK = { bets: [10, 25, 50], dealerStands: 17, natural: 1.5 } as const;
/** The most one hand can win or lose (a doubled top bet), which the host holds results to. */
export const BJ_MAX = BLACKJACK.bets[BLACKJACK.bets.length - 1] * 2;

/** A blackjack hand's best total (aces as 11 while that doesn't bust). */
export function bjTotal(hand: readonly number[]) {
  let t = 0;
  let aces = 0;
  for (const c of hand) {
    const r = rankOf(c);
    if (r === 12) {
      aces++;
      t += 11;
    } else t += r >= 8 ? 10 : r + 2;
  }
  while (t > 21 && aces-- > 0) t -= 10;
  return t;
}

/** What a finished blackjack hand pays on `bet` (negative: lost). The dealer's hand is already drawn out. */
export function bjPay(player: readonly number[], dealer: readonly number[], bet: number) {
  const p = bjTotal(player);
  const d = bjTotal(dealer);
  const natural = (h: readonly number[]) => h.length === 2 && bjTotal(h) === 21;
  if (p > 21) return -bet;
  if (natural(player)) return natural(dealer) ? 0 : Math.round(bet * BLACKJACK.natural);
  if (natural(dealer)) return -bet;
  if (d > 21 || p > d) return bet;
  return p === d ? 0 : -bet;
}

/** A shuffled deck (Fisher-Yates on `rand`). */
export function shuffled(rand: () => number): number[] {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// ---------------------------------------------------------------------------------------------
// The fun layer: combos, nitro and chaos waves.

/**
 * Kill combos: the whole crew's kills chain while each comes within `window` seconds of the last. Hitting a tier pays
 * everyone `pay` × the tier's rank and the announcer shouts it.
 */
export const COMBO = {
  window: 2.6,
  pay: 4,
  tiers: [
    [2, 'DOUBLE KILL!'],
    [3, 'TRIPLE KILL!'],
    [5, 'MULTI-SPLAT!'],
    [8, 'RAMPAGE!'],
    [12, 'UNSTOPPABLE!'],
    [20, 'PAINT-ASTROPHE!'],
    [30, 'GODLIKE!'],
    [50, 'BOYS DAY!!!'],
  ] as const,
} as const;

/** The tier a chain of `n` kills has just reached (its index in `COMBO.tiers`), or −1 if `n` isn't a tier. */
export function comboTier(n: number): number {
  return COMBO.tiers.findIndex(([k]) => k === n);
}

/** Nitro: kills and yeets fill the meter (0-1); the driver burns a full one for a few seconds of rocket bus. */
export const NITRO = { kill: 0.07, yeet: 0.12, time: 3.2, power: 1.75 } as const;

/**
 * Chaos waves: every wave after a leg's first rolls one crazy rule for everyone. Picked from the seed, the leg and
 * the wave, so every screen in a co-op run agrees without a message.
 */
export const CHAOS = [
  { id: 'bighead', name: 'BIG HEAD MODE', what: 'Every zombie’s head is enormous. Aim for the melons.' },
  { id: 'disco', name: 'DISCO INFERNO', what: 'The world won’t stop changing colour. Keep shooting.' },
  { id: 'lowg', name: 'LOW GRAVITY', what: 'Paintballs float for miles and you jump to the moon.' },
  { id: 'storm', name: 'PAINT STORM', what: 'Bottomless hoppers and every shot comes out three at once.' },
  { id: 'turbo', name: 'TURBO BUS', what: 'The engine’s been tampered with. Floor it.' },
] as const;
export type ChaosId = (typeof CHAOS)[number]['id'];

/** The chaos rule for wave `round` of leg `stage` in run `seed` (an index into CHAOS), or −1 for none. */
export function chaosOf(seed: number, stage: number, round: number): number {
  if (round <= 0) return -1;
  let h = (seed ^ Math.imul(stage + 1, 0x9e3779b1) ^ Math.imul(round + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) % CHAOS.length;
}
