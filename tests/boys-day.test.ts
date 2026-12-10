import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOMES, BIOME_IDS, CHECKPOINT_COUNT, JOB_IDS, PLACES, TWISTS, checkpointOf } from '../src/games/boys-day/checkpoints.ts';
import { Director, packZombies, unpackZombies } from '../src/games/boys-day/director.ts';
import { readMsg, takeWheel } from '../src/games/boys-day/net.ts';
import { ANY_BOY, BOYS, FITS, castBoys, dressed } from '../src/games/boys-day/roster.ts';
import { ARENA, AUTO, HAZARD, RANGE, ROAD, SHOP, TRIAL, autopilot, groundAt, hazardAt, inTrial, makeRoute, nearby, roadNear, solids } from '../src/games/boys-day/route.ts';
import { TERRAIN, roadHeights, shapedFor, type Shape } from '../src/games/boys-day/terrain.ts';
import {
  BLACKJACK,
  BUS,
  BUY,
  DRIVER,
  FLAT,
  FOOT,
  GOLF,
  GUNS,
  HANG,
  HORDE,
  NO_DRIVE,
  OFF_CAB,
  REEL_SPEED,
  REPAIR,
  WAVES,
  Z_KINDS,
  kindsFor,
  SCREAM,
  BLOAT,
  SPIT,
  CHARGE,
  MEDIC,
  waveStep,
  waveRate,
  PIT_SHOP,
  pitOnly,
  BOOM,
  PLANKS,
  teeOff,
  ballStep,
  golfPay,
  castFar,
  CAST,
  RUN,
  SEED_MAX,
  SLOTS,
  STORE,
  UP,
  UPGRADES,
  WALK,
  ZOMBIE,
  atCab,
  atHatch,
  bjPay,
  bjTotal,
  buy,
  yeetSpeedOf,
  chewOf,
  canBoard,
  collideBus,
  fwdOf,
  gunsUnlocked,
  handName,
  hangAt,
  hopOff,
  hopOn,
  maxFuel,
  maxHp,
  newRun,
  KIT,
  regenOf,
  reloadKit,
  kitDamage,
  spreadOf,
  hasComfort,
  hasKit,
  ownsGun,
  BUY_MAX,
  BOSS,
  KEG,
  PIT,
  stepJump,
  scrapeSide,
  stepLean,
  tipOf,
  pullOf,
  clingLoad,
  CLING,
  newSeed,
  onBus,
  pokerCompare,
  powerOf,
  priceOf,
  reelAt,
  slotPay,
  startSpot,
  stepBus,
  stepFoot,
  sweep,
  upCost,
  walk,
  walkBounds,
  wallHit,
  zSpeed,
  type Bus,
  type Drive,
  type Ground,
  type Spot,
} from '../src/games/boys-day/rules.ts';

const DT = 1 / 60;
const bus = (x = 0, z = 0, h = 0, v = 0): Bus => ({ x, z, h, v, steer: 0 });
const run = (b: Bus, d: Drive, s: number, g: Partial<Ground> = {}) => {
  for (let t = 0; t < s; t += DT) stepBus(b, d, DT, { ...FLAT, ...g });
};
const GRASS: Partial<Ground> = { onRoad: false };
/** A bus parked at a director's checkpoint. */
const parked = (d: Director) => bus(d.route.stop.x, d.route.stop.z, d.route.road[d.route.stop.i].h, 0);
/** Parks, so the checkpoint's job is on. */
const park = (d: Director) => {
  const b = parked(d);
  d.run.busHp = 1e9;
  d.step(DT, b);
  assert.equal(d.run.phase, 'stop');
  return b;
};
/** A director whose current leg has this job (drives on through gates until it does). */
function directorWith(job: string, seed = 5, crew = 1) {
  const d = new Director(seed, crew);
  for (let n = 0; n < 60 && d.route.cp.job !== job; n++) skipLeg(d);
  assert.equal(d.route.cp.job, job);
  return d;
}
function skipLeg(d: Director) {
  d.run.done = true;
  const leg = d.run.stage;
  const route = d.route;
  // Drive the whole leg, point by point: the road is followed from where the bus was, not teleported along.
  for (let i = 0; i <= route.gate.i; i += 8) {
    if (d.run.stage !== leg) return;
    const p = route.road[i];
    d.step(DT, bus(p.x, p.z, p.h, 12));
  }
  const g = route.road[route.gate.i];
  if (d.run.stage === leg) d.step(DT, bus(g.x - Math.sin(g.h) * 9, g.z - Math.cos(g.h) * 9, g.h, 12));
}

test('boys day stops: every leg ends at a pit stop, every third under siege; thousands to find, the same for every screen', () => {
  assert.ok(CHECKPOINT_COUNT > 1000, `${CHECKPOINT_COUNT} stops`);
  const names = new Set<string>();
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    for (let leg = 0; leg < 80; leg++) {
      const c = checkpointOf(seed, leg);
      assert.deepEqual(c, checkpointOf(seed, leg));
      assert.ok(PLACES[c.job].includes(c.place) && BIOME_IDS.includes(c.biome) && c.twist in TWISTS);
      names.add(`${c.name} / ${c.biome}`);
      assert.equal(c.job, leg % 3 === 2 ? 'boss' : 'rest', `leg ${leg}`);
      if (leg > 0) {
        const p = checkpointOf(seed, leg - 1);
        if (p.job === c.job) assert.notEqual(c.place, p.place, `seed ${seed} leg ${leg}: ${c.place} twice`);
        if (leg > 2) assert.notEqual(c.biome, p.biome, `seed ${seed} leg ${leg}: ${c.biome} twice`);
      }
    }
    // The story opens every run: the driving range, where the club is won.
    assert.equal(checkpointOf(seed, 0).place, 'Tee Time Driving Range');
  }
  assert.ok(names.size > 300, `${names.size} different stops in 480 legs`);
  assert.equal(new Set(Array.from({ length: 9 }, (_, l) => checkpointOf(9, l).job)).size, JOB_IDS.length, 'both kinds turn up');
  assert.notDeepEqual(checkpointOf(1, 30), checkpointOf(2, 30));
});

test('boys day route: every leg is its own map (five minutes at the wheel and more), the same on every screen, with a pit stop and a gate', () => {
  for (const seed of [1, 99, 12345]) {
    for (const leg of [0, 1, 7, 30]) {
      const a = makeRoute(seed, leg);
      assert.deepEqual(a, makeRoute(seed, leg));
      assert.equal(a.cp.leg, leg);
      const s = a.road[a.stop.i].s;
      const min = ROAD.legMin + Math.min(leg, ROAD.legGrow) * ROAD.legPer;
      assert.ok(s >= min - ROAD.step && s <= min + ROAD.legVar + ROAD.step, `seed ${seed} leg ${leg}: ${s} m`);
      assert.ok(a.gate.i > a.stop.i && a.gate.i < a.road.length - 3, 'the gate is past the checkpoint, the road runs on through it');
      assert.ok(Math.abs(a.road[a.gate.i].s - s - ROAD.gate) < ROAD.step);
      assert.ok(s / BUS.maxSpeed > 280, `seed ${seed} leg ${leg}: ${(s / BUS.maxSpeed).toFixed(0)} s flat out`);
      // Everything on it knows which stretch of road it's by (the world is built a stretch at a time).
      for (const p of [...a.props, ...a.hazards, ...a.pickups]) assert.ok(roadNear(a.road, p.x, p.z, p.i).d < roadNear(a.road, p.x, p.z).d + 60);
    }
    assert.notDeepEqual(makeRoute(seed, 4).road.at(-1), makeRoute(seed, 5).road.at(-1), 'each leg is a new road');
  }
});

test('boys day route: a bus can take every bend, the road never crosses itself, scenery stays off it', () => {
  for (let seed = 1; seed <= 8; seed++)
    for (const leg of [0, 3, 11]) {
      const r = makeRoute(seed, leg);
      for (let i = 1; i < r.road.length; i++) {
        assert.ok(Math.abs(r.road[i].h - r.road[i - 1].h) <= ROAD.step / ROAD.minRadius + 1e-9, `seed ${seed}: hairpin at ${i}`);
        assert.ok(r.road[i].z < r.road[i - 1].z, 'always heading on (so it never loops back over itself)');
      }
      for (const p of r.props) {
        if (p.kind === 'wreck') continue; // wrecks are meant to be in the way
        const d = roadNear(r.road, p.x, p.z).d;
        assert.ok(d >= ROAD.half, `seed ${seed}: a ${p.kind} on the road (${d.toFixed(1)} m)`);
      }
      // The parking spot is clear to park in, and to step off the bus into.
      for (const o of r.obstacles) assert.ok(Math.hypot(o.x - r.stop.x, o.z - r.stop.z) > o.r + 4, `seed ${seed} leg ${leg}: something in the parking spot`);
    }
});

test('boys day route: the pit stop has a shop you walk into, a range, a pond and a slot machine, in reach on foot, off the road', () => {
  for (let seed = 1; seed <= 6; seed++)
    for (let leg = 0; leg < 6; leg++) {
      const r = makeRoute(seed, leg);
      const kinds = r.sites.map((s) => s.kind).sort();
      assert.deepEqual(kinds, r.cp.job === 'boss' ? ['keg', 'rod', 'shop', 'slot', 'tee'] : ['rod', 'shop', 'slot', 'tee'], `${r.cp.place}: ${kinds}`);
      r.sites.forEach((s, i) => {
        assert.equal(s.id, i);
        assert.ok(Math.hypot(s.x - r.stop.x, s.z - r.stop.z) < FOOT.leash - 2, `${s.kind} out of reach`);
        assert.ok(roadNear(r.road, s.x, s.z).d > ROAD.half, `${s.kind} on the road`);
      });
      // The shop's counter is inside its four walls, and you can walk in through the door from the road side.
      const shop = r.sites.find((s) => s.kind === 'shop')!;
      const solid = r.obstacles;
      const free = (x: number, z: number) => solid.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + FOOT.r);
      assert.ok(free(shop.x, shop.z), 'room to stand at the counter');
      const s = r.stop;
      const inward = { x: Math.sin(s.bh), z: Math.cos(s.bh) };
      const door = { x: s.bx - inward.x * (SHOP.d / 2), z: s.bz - inward.z * (SHOP.d / 2) };
      for (let t = -3; t <= SHOP.d / 2; t += 0.5) assert.ok(free(door.x + inward.x * t, door.z + inward.z * t), `seed ${seed} leg ${leg}: the doorway is blocked ${t} m in`);
      const side = { x: s.bx + Math.cos(s.bh) * (SHOP.w / 2), z: s.bz - Math.sin(s.bh) * (SHOP.w / 2) };
      assert.ok(!free(side.x, side.z), 'but not through the walls');
      // The pond doesn't reach the road; nothing grows on the range.
      assert.ok(roadNear(r.road, r.pond.x, r.pond.z).d > r.pond.r + ROAD.half);
      const down = { x: -Math.sin(r.range.h), z: -Math.cos(r.range.h) };
      for (const p of r.props) {
        const t = (p.x - r.range.x) * down.x + (p.z - r.range.z) * down.z;
        const off = Math.abs((p.x - r.range.x) * down.z - (p.z - r.range.z) * down.x);
        assert.ok(!(t > 0 && t < RANGE.long && off < RANGE.half - 0.01), `a ${p.kind} on the range`);
      }
      // The ground is flat in the shop and dips under the pond.
      assert.ok(Math.abs(groundAt(r, s.bx, s.bz) - s.y) < 0.01 && Math.abs(groundAt(r, shop.x, shop.z) - s.y) < 0.01);
      assert.ok(groundAt(r, r.pond.x, r.pond.z) < s.y - 1);
    }
});

test('boys day: an autopilot bus drives every kind of leg to its gate without leaving the road', () => {
  for (let n = 0; n < 5; n++) {
    const seed = 1 + (n % 4);
    const r = makeRoute(seed, n * 3);
    const b = bus(0, 0, 0, 0);
    let hint = 0;
    let worst = 0;
    let hits = 0;
    for (let t = 0; t < 900 && hint < r.road.length - 14; t += DT) {
      let near = roadNear(r.road, b.x, b.z, hint);
      // The trial is a human's job (trials test has it): past it, the autopilot drives on.
      if (inTrial(r.trial, near.i, TRIAL.warn) && near.i <= r.trial.i1 + 2) {
        const p = r.road[r.trial.i1 + 4];
        Object.assign(b, { x: p.x, z: p.z, h: p.h });
        near = roadNear(r.road, b.x, b.z, r.trial.i1 + 4);
      }
      hint = near.i;
      worst = Math.max(worst, near.d);
      // Over the real hills, through the mud.
      const f = fwdOf(b.h);
      const grade = (groundAt(r, b.x + f.x * 3.5, b.z + f.z * 3.5, hint) - groundAt(r, b.x - f.x * 3.5, b.z - f.z * 3.5, hint)) / 7;
      const mud = hazardAt(r, b.x, b.z)?.kind === 'mud';
      // The real autopilot, through the wrecks and the fallen trees, past the stop (it's open).
      stepBus(b, autopilot(b, r, hint, solids(r, true), false), DT, { grade, onRoad: near.d < ROAD.half + 1, mud, fumes: false });
      if (collideBus(b, nearby(solids(r, true), b.x, b.z, 14)) > 2) hits++;
    }
    assert.ok(hint >= r.road.length - 14, `seed ${seed} leg ${n * 3} (${r.cp.biome}): only got to ${hint}/${r.road.length}`);
    assert.ok(worst < ROAD.half + 1, `seed ${seed} leg ${n * 3} (${r.cp.biome}): strayed ${worst.toFixed(1)} m off the centre line`);
    assert.ok(hits <= 2, `seed ${seed} leg ${n * 3}: hit something ${hits} times`);
  }
  // Told to park, it pulls up in the pit stop's ring.
  const r = makeRoute(3, 0);
  const p0 = r.road[r.stop.i - 60];
  const b = bus(p0.x, p0.z, p0.h, AUTO.cruise);
  let hint = r.stop.i - 60;
  for (let t = 0; t < 60; t += DT) {
    hint = roadNear(r.road, b.x, b.z, hint).i;
    stepBus(b, autopilot(b, r, hint, solids(r, false), true), DT, FLAT);
  }
  assert.ok(Math.hypot(b.x - r.stop.x, b.z - r.stop.z) < RUN.parkRadius && Math.abs(b.v) < RUN.parkSpeed, `stopped ${Math.hypot(b.x - r.stop.x, b.z - r.stop.z).toFixed(1)} m out at ${b.v.toFixed(1)} m/s`);
});

test('boys day bus: throttle to top speed, slower on grass, brakes stop it (never reverse it), holding brake reverses', () => {
  const b = bus();
  run(b, { ...NO_DRIVE, throttle: 1 }, 12);
  assert.ok(b.v > BUS.maxSpeed * 0.9 && b.v <= BUS.maxSpeed + 1e-6, `top ${b.v}`);
  assert.ok(b.z < -100 && Math.abs(b.x) < 1e-6, 'straight down -Z');
  const g = bus();
  run(g, { ...NO_DRIVE, throttle: 1 }, 12, GRASS);
  assert.ok(g.v <= BUS.maxSpeed * BUS.grass + 1e-6, `grass ${g.v}`);
  // From full speed onto the grass it slows to the grass's limit, not a dead stop.
  run(b, { ...NO_DRIVE, throttle: 1 }, 3, GRASS);
  assert.ok(Math.abs(b.v - BUS.maxSpeed * BUS.grass) < 1);
  run(b, { ...NO_DRIVE, brake: 1 }, 0.2);
  const v0 = b.v;
  for (let t = 0; t < 3; t += DT) {
    const was = b.v;
    stepBus(b, { ...NO_DRIVE, brake: 1 }, DT);
    if (was > 0.3) assert.ok(b.v >= 0, 'braking never flips it into reverse');
    if (b.v === 0) break;
  }
  assert.ok(v0 > 0 && b.v === 0, 'stopped');
  run(b, { ...NO_DRIVE, brake: 1 }, 3);
  assert.ok(b.v < -BUS.reverseSpeed * 0.8, `reversing at ${b.v}`);
  // Coasting slows it without stopping it dead.
  const c = bus(0, 0, 0, 20);
  run(c, NO_DRIVE, 1);
  assert.ok(c.v < 20 && c.v > 15);
});

test('boys day bus: steering right turns right; it turns tighter slow than fast', () => {
  const slow = bus(0, 0, 0, 6);
  const fast = bus(0, 0, 0, BUS.maxSpeed);
  run(slow, { ...NO_DRIVE, throttle: 0.1, steer: 1 }, 1);
  run(fast, { ...NO_DRIVE, throttle: 1, steer: 1 }, 1);
  assert.ok(slow.h < 0 && slow.x > 0, 'right turn: heading down, drifting to +X');
  const radius = (b: Bus) => Math.abs(b.v / ((b.v / BUS.wheelbase) * Math.tan(b.steer)));
  assert.ok(radius(slow) < radius(fast), `${radius(slow)} vs ${radius(fast)}`);
  assert.ok(radius(fast) > 20, 'a bus at speed can’t hairpin');
});

test('boys day bus: hitting a tree stops it there, pushed clear; a glancing one keeps most of the speed', () => {
  const b = bus(0, 0, 0, 20);
  const tree = { x: 0, z: -5, r: 0.6 };
  const lost = collideBus(b, [tree]);
  assert.ok(lost > 10 && b.v < 8, `head on: lost ${lost}, at ${b.v}`);
  assert.ok(Math.hypot(b.x - tree.x, b.z + 3.8 - tree.z) >= BUS.hullR + tree.r - 1e-6, 'pushed out');
  const g = bus(0, 0, 0, 20);
  collideBus(g, [{ x: 1.9, z: -3.8, r: 0.6 }]);
  assert.ok(g.v > 14, `glancing: ${g.v}`);
});

test('boys day bus: uphill slows it (a steep climb from a crawl rolls back), downhill runs it on; mud is slow and slippery', () => {
  const flat = bus(0, 0, 0, 0);
  const up = bus(0, 0, 0, 0);
  const down = bus(0, 0, 0, 0);
  run(flat, { ...NO_DRIVE, throttle: 1 }, 4);
  run(up, { ...NO_DRIVE, throttle: 1 }, 4, { grade: TERRAIN.maxGrade });
  run(down, { ...NO_DRIVE, throttle: 1 }, 4, { grade: -TERRAIN.maxGrade });
  assert.ok(up.v < flat.v && flat.v < down.v, `${up.v} < ${flat.v} < ${down.v}`);
  const roll = bus(0, 0, 0, 0);
  run(roll, NO_DRIVE, 2, { grade: TERRAIN.maxGrade });
  assert.ok(roll.v < 0, 'no gas on a hill: it rolls back');
  const coast = bus(0, 0, 0, BUS.maxSpeed);
  run(coast, { ...NO_DRIVE, throttle: 1 }, 20, { grade: -TERRAIN.maxGrade });
  assert.ok(coast.v > BUS.maxSpeed && coast.v <= BUS.maxSpeed * BUS.runaway + 1e-6, `downhill runs you on a bit, never away (${coast.v})`);
  const mud = bus(0, 0, 0, 0);
  run(mud, { ...NO_DRIVE, throttle: 1 }, 4, { mud: true });
  assert.ok(mud.v < flat.v * 0.8, `mud ${mud.v}`);
  const tm = bus(0, 0, 0, 10);
  const tf = bus(0, 0, 0, 10);
  run(tm, { ...NO_DRIVE, throttle: 0.4, steer: 1 }, 0.5, { mud: true });
  run(tf, { ...NO_DRIVE, throttle: 0.4, steer: 1 }, 0.5);
  assert.ok(Math.abs(tm.h) < Math.abs(tf.h), 'mud: the wheel barely bites');
  const dry = bus(0, 0, 0, 0);
  run(dry, { ...NO_DRIVE, throttle: 1 }, 8, { fumes: true });
  assert.ok(dry.v <= BUS.fumes + 1e-6, 'an empty tank splutters along');
});

test('boys day bus: the engine upgrade pulls harder and tops out higher; upgrades change the numbers they say', () => {
  const stock = bus();
  const swapped = bus();
  const r = newRun(1);
  r.up[UP.engine] = 3;
  run(stock, { ...NO_DRIVE, throttle: 1 }, 3);
  run(swapped, { ...NO_DRIVE, throttle: 1 }, 3, { power: powerOf(r) });
  assert.ok(swapped.v > stock.v * 1.1, `${swapped.v} vs ${stock.v}`);
  run(swapped, { ...NO_DRIVE, throttle: 1 }, 30, { power: powerOf(r) });
  assert.ok(Math.abs(swapped.v - BUS.maxSpeed * powerOf(r)) < 0.5);
  r.up[UP.armor] = 2;
  r.up[UP.tank] = 1;
  assert.equal(maxHp(r), BUS.hp + 500);
  assert.equal(maxFuel(r), RUN.fuel + 25);
});

test('boys day store: on the road the bus sells grenades, bandages and duct tape; everything else waits for the pit stop shop', () => {
  const r = newRun(1, 2);
  assert.deepEqual(r.cash.slice(0, 3), [RUN.startScrap, RUN.startScrap, 0]);
  assert.equal(buy(r, UP.armor, 0, true), false, 'can’t afford it yet');
  r.cash[0] = 1000;
  r.busHp = 400;
  assert.equal(buy(r, UP.armor, 0), false, 'parts are on the pit stop shop’s shelves, not the bus’s');
  assert.equal(buy(r, UP.armor, 0, true), true);
  assert.equal(r.cash[0], 1000 - UPGRADES[UP.armor].cost);
  assert.equal(r.cash[1], RUN.startScrap, 'out of the buyer’s pocket only');
  assert.equal(r.busHp, maxHp(r), 'new armour fills the bus');
  assert.equal(priceOf(r, UP.armor), upCost(UP.armor, 1));
  assert.ok(upCost(UP.armor, 1) > upCost(UP.armor, 0));
  assert.equal(priceOf(r, BUY.repair), Infinity, 'nothing to repair');
  assert.equal(buy(r, BUY.repair, 0), false);
  r.busHp = 100;
  assert.equal(buy(r, BUY.repair, 0), true, 'duct tape on the road');
  assert.equal(r.busHp, 100 + REPAIR.hp);
  r.cash[1] = STORE.nade + STORE.bandage;
  assert.equal(buy(r, BUY.nade, 1) && buy(r, BUY.bandage, 1), true);
  assert.equal(r.cash[1], 0);
  assert.equal(buy(r, BUY.nade, 1), false);
  // The pit stop's own: a full tank, and the bus good as new.
  r.cash[0] = 1e6;
  r.fuel = 5;
  r.busHp = 50;
  assert.equal(buy(r, BUY.fill, 0), false);
  assert.ok(buy(r, BUY.fill, 0, true) && buy(r, BUY.overhaul, 0, true));
  assert.deepEqual([r.fuel, r.busHp], [maxFuel(r), maxHp(r)]);
  assert.equal(priceOf(r, BUY.fill), Infinity, 'already full');
  assert.equal(priceOf(r, BUY.overhaul), Infinity);
  assert.ok(PIT_SHOP.overhaul > REPAIR.cost);
  for (const k of [BUY.nade, BUY.bandage, BUY.repair]) assert.equal(pitOnly(k), false);
  for (const k of [UP.engine, BUY.gun + 1, BUY.kit, BUY.fit + 1, BUY.comfort, BUY.fill, BUY.overhaul]) assert.equal(pitOnly(k), true);
  for (let k = 0; k < 20; k++) buy(r, UP.plow, 0, true);
  assert.equal(r.up[UP.plow], UPGRADES[UP.plow].max, 'capped');
  assert.equal(buy(r, 99, 0, true), false);
  assert.equal(buy(r, UP.engine, 7, true), false, 'nobody in that seat has scrap');
});

test('boys day guns: the crew unlocks them by clearing checkpoints; the host only credits a gun you have', () => {
  assert.equal(gunsUnlocked(0), 1);
  assert.equal(GUNS[0].unlock, 0);
  for (let i = 1; i < GUNS.length; i++) {
    assert.ok(GUNS[i].unlock > GUNS[i - 1].unlock);
    assert.equal(gunsUnlocked(GUNS[i].unlock), i + 1);
    assert.equal(gunsUnlocked(GUNS[i].unlock - 1), i);
  }
  assert.ok(GUNS.some((g) => g.pellets > 4), 'a shotgun');
  assert.ok(GUNS.some((g) => g.splash > 0), 'something that bursts');
  const d = new Director(3);
  const tom = GUNS.findIndex((g) => g.damage > 4);
  assert.equal(d.damageOf(tom), 1, 'not unlocked: a plain hit');
  d.run.stage = GUNS[tom].unlock;
  assert.equal(d.damageOf(tom), GUNS[tom].damage);
  assert.ok(d.damageOf(-1) > 1, 'a grenade');
  // Clearing the checkpoint that unlocks a gun says so.
  const e = new Director(3);
  e.run.stage = GUNS[1].unlock - 1;
  park(e);
  assert.ok(e.said.some((s) => s.includes(GUNS[1].name.toUpperCase())), e.said.join(' | '));
});

test('boys day on foot: you walk the ground, round obstacles and the bus, on a leash from the checkpoint; hop off and back on', () => {
  const b = bus(0, 0, 0, 0);
  const centre = { x: 0, z: 0 };
  const p = { x: 10, z: 0 };
  stepFoot(p, 1, 0, 0, 1, [], b, centre);
  assert.ok(Math.abs(p.z + FOOT.speed) < 1e-9 && p.x === 10, 'W walks the way you look (yaw 0: −Z)');
  const q = { x: 10, z: 0 };
  stepFoot(q, 0, 1, 0, 1, [], b, centre);
  assert.ok(Math.abs(q.x - 10 - FOOT.speed) < 1e-9, 'D strafes right');
  const dg = { x: 10, z: 0 };
  stepFoot(dg, 1, 1, 0, 1, [], b, centre);
  assert.ok(Math.hypot(dg.x - 10, dg.z) <= FOOT.speed + 1e-9, 'no faster on the diagonal');
  // Into a tree: stopped at its edge. Into the bus: out through its side.
  const tree = { x: 10, z: -3, r: 1 };
  const w = { x: 10, z: 0 };
  for (let k = 0; k < 60; k++) stepFoot(w, 1, 0, 0, DT, [tree], b, centre);
  assert.ok(Math.hypot(w.x - tree.x, w.z - tree.z) >= tree.r + FOOT.r - 1e-6);
  const in1 = { x: 3, z: 0 };
  for (let k = 0; k < 120; k++) stepFoot(in1, 1, 0, Math.PI / 2, DT, [], b, centre);
  assert.ok(!onBus(b, in1.x, in1.z, FOOT.r - 0.01), 'never inside the bus');
  assert.ok(in1.x > 0, 'stopped at the side you came from');
  const far = { x: 0, z: 30 };
  for (let k = 0; k < 600; k++) stepFoot(far, -1, 0, 0, DT, [], b, centre);
  assert.ok(Math.abs(Math.hypot(far.x, far.z) - FOOT.leash) < 1e-6, 'the leash');
  // Off the bus you land just outside it, on your side; back aboard from anywhere along its side.
  const off = hopOff(b, { side: 0.5, along: 2, level: 0 });
  assert.ok(!onBus(b, off.x, off.z, FOOT.r) && off.x > 0 && canBoard(b, off.x, off.z));
  assert.ok(hopOff(b, { side: -0.5, along: 2, level: 0 }).x < 0);
  assert.ok(!canBoard(b, 20, 0));
  const on: Spot = hopOn(b, off.x, off.z);
  const wb = walkBounds(0);
  assert.ok(on.level === 0 && Math.abs(on.side) <= wb.side && on.along >= wb.back && on.along <= wb.front);
});

test('boys day run: drive to the pit stop and pull in: the horde melts away, everyone’s paid, the gate opens; through it is the next leg', () => {
  const d = new Director(7, 2);
  assert.equal(d.run.stage, 0);
  assert.equal(d.route.cp.job, 'rest');
  const first = d.route;
  // The gate's shut until you've stopped: driving at it does nothing but dent the bus.
  const g = d.route.road[d.route.gate.i + 1];
  d.step(DT, bus(g.x, g.z, g.h, 10));
  assert.equal(d.run.stage, 0);
  assert.ok(solids(d.route, false).length > solids(d.route, true).length, 'the bars are solid while it’s shut');
  const at = bus(d.route.gate.x, d.route.gate.z, d.route.gate.h, 8);
  assert.ok(collideBus(at, solids(d.route, false)) > 0);
  assert.equal(collideBus(bus(d.route.gate.x, d.route.gate.z, d.route.gate.h, 8), solids(d.route, true)), 0, 'and gone once it’s open');
  const runner = d.add(d.route.stop.x + 30, d.route.stop.z, 1);
  const rider = d.add(d.route.stop.x, d.route.stop.z, 0);
  rider.st = 'climb';
  const cash = d.run.cash[0];
  park(d);
  assert.equal(d.run.done, true, 'a pit stop is cleared the moment you pull in');
  assert.ok(d.run.cash[0] >= cash + RUN.clear && d.run.cash[1] >= cash + RUN.clear, 'everyone pockets the clear bonus');
  assert.equal(d.run.cash[2], 0, 'nobody in that seat');
  assert.ok(d.fx.some((f) => f.k === 'clear'));
  assert.equal(d.run.gordie, true, 'Gordie hitches a ride at the first one');
  assert.equal(d.run.club, false, 'the club is won on the range');
  assert.equal(runner.st, 'dead', 'the horde melts away');
  assert.notEqual(rider.st, 'climb', 'and drops off the bus');
  for (let t = 0; t < 30; t += 0.1) d.step(0.1, parked(d));
  assert.equal(d.zs.filter((z) => z.st === 'run' || z.st === 'climb' || z.st === 'leap').length, 0, 'no zombies at a pit stop: chill');
  // Drive the last stretch up to the gate (the road's followed point by point, not teleported past).
  for (let i = Math.max(0, d.route.gate.i - 8); i <= d.route.gate.i + 1; i++) {
    const p = d.route.road[i];
    d.step(DT, bus(p.x, p.z, p.h, 12));
  }
  assert.equal(d.run.stage, 1);
  assert.notEqual(d.route, first);
  assert.equal(d.route.leg, 1);
  assert.deepEqual([d.run.done, d.run.prog, d.run.phase, d.zs.length, d.run.wave], [false, 0, 'drive', 0, 0]);
  assert.ok(d.fx.some((f) => f.k === 'leg' && f.n === 1));
});

test('boys day run: getting knocked out costs you (not the others) some scrap', () => {
  const d = new Director(5, 2);
  d.run.cash[0] = 200;
  d.run.cash[1] = 100;
  d.did('ko', 0);
  assert.equal(d.run.cash[0], 200 - 200 * RUN.koLoss);
  assert.equal(d.run.cash[1], 100);
});

test('boys day zombies: on foot they come for you (not the bus) and bite; the bus at speed yeets them; slow, they climb on', () => {
  const d = new Director(3);
  d.run.calm = 999;
  const b = bus(0, -200, 0, 20);
  const z = d.add(0, -205.6, 0);
  d.step(DT, b);
  assert.equal(z.st, 'fly');
  assert.equal(d.run.yeets, 1);
  assert.ok(d.fx.some((f) => f.k === 'yeet'));
  const slow = bus(0, -200, 0, 0);
  const c = d.add(BUS.width / 2 + 0.3, -200, 0);
  const hp = d.run.busHp;
  for (let t = 0; t < 2; t += DT) d.step(DT, slow);
  assert.equal(c.st, 'climb');
  assert.ok(d.run.busHp < hp, 'climbers chew the bus');
  d.hit(c.id, 2);
  assert.equal(c.st, 'climb', 'one paintball doesn’t shift it');
  d.hit(c.id, 2, 3);
  assert.notEqual(c.st, 'climb', 'a proper battering knocks it off');
  assert.equal(c.paint, 2);
  // Someone on foot 20 m from the bus: a zombie beside them goes for them and bites, again and again.
  const e = new Director(3);
  e.run.calm = 999;
  const me = { id: 42, x: 25, z: -200 };
  const hunter = e.add(33, -200, 0);
  const busHp = e.run.busHp;
  for (let t = 0; t < 4; t += DT) e.step(DT, slow, [me]);
  assert.ok(Math.hypot(hunter.x - me.x, hunter.z - me.z) < 1.5, 'it came for the walker');
  const bites = e.fx.filter((f) => f.k === 'bite');
  assert.ok(bites.length >= 2 && bites.length <= 4, `${bites.length} bites in ~3 s`);
  assert.deepEqual([bites[0].w, bites[0].n], [42, ZOMBIE[0].bite]);
  assert.equal(e.run.busHp, busHp, 'and left the bus alone');
  // With nobody near, it goes for the bus.
  const lone = e.add(60, -200, 0);
  for (let t = 0; t < 1; t += DT) e.step(DT, slow, [{ id: 42, x: -80, z: -200 }]);
  assert.ok(lone.x < 60 - 3, 'heading for the bus');
  assert.ok(zSpeed(20) > zSpeed(0) && zSpeed(999) < 1.5, 'they get faster the further you go, to a point');
});

test('boys day zombies: paintballs kill; bigger guns hit harder; the club works from the bus or on foot, in reach', () => {
  const d = new Director(4);
  const b = bus(0, -300, 0, 0);
  d.lastBus = b;
  const z = d.add(30, -300, 0);
  assert.ok(ZOMBIE[0].hp >= 5, 'they take some killing now');
  for (let k = 0; k < ZOMBIE[0].hp + 2; k++) d.hit(z.id, 1);
  assert.equal(z.hp, 0);
  assert.equal(d.run.kills, 1);
  const chonk = d.add(30, -310, 2);
  d.hit(chonk.id, 1, 8);
  assert.equal(chonk.st, 'run', 'a chonk shrugs off one big hit');
  d.hit(chonk.id, 1, 8);
  assert.equal(chonk.st, 'fly', 'and goes down to the second');
  // Armour: half a riot cop's hits bounce off.
  const cop = d.add(30, -320, 8);
  d.hit(cop.id, 1, 4);
  assert.equal(cop.hp, ZOMBIE[8].hp - 2);
  const near = d.add(BUS.width / 2 + 2, -300, 0);
  const far = d.add(40, -300, 0);
  assert.equal(d.swing([near.id], 1, b), 0, 'no club yet');
  d.run.club = true;
  assert.equal(d.swing([near.id, far.id], 1, b), 1, 'only the one in reach');
  assert.equal(near.st, 'fly');
  assert.ok(near.vx > 0, 'teed off away from the bus');
  assert.ok(d.fx.some((f) => f.k === 'fore'));
  const byMe = d.add(52, -300, 0);
  assert.equal(d.swing([byMe.id], 1, b, { x: 50, z: -300 }), 1, 'on foot: in reach of you');
  assert.equal(d.swing([far.id], 1, b, { x: 80, z: -300 }), 0);
});

test('boys day: the bus dies at 0 hp and that ends the run; pickups pay everyone once', () => {
  let d = new Director(8, 3);
  for (let seed = 9; !d.route.pickups.some((q) => q.kind === 'scrap'); seed++) d = new Director(seed, 3);
  const p = d.route.pickups.find((q) => q.kind === 'scrap')!;
  d.grab(p.id);
  d.grab(p.id);
  assert.deepEqual(d.run.cash.slice(0, 4), [RUN.startScrap + RUN.scrap, RUN.startScrap + RUN.scrap, RUN.startScrap + RUN.scrap, 0]);
  d.run.busHp = 1;
  d.run.calm = 999;
  const b = bus(0, -100, 0, 0);
  for (let k = 0; k < 4; k++) d.add(BUS.width / 2 + 0.2, -100 + k, 2);
  for (let t = 0; t < 3 && d.run.phase !== 'lost'; t += DT) d.step(DT, b);
  assert.equal(d.run.phase, 'lost');
  const time = d.run.time;
  d.step(1, b);
  assert.equal(d.run.time, time, 'the clock stops with the bus');
});

test('boys day waves: a quiet start, then lull, horde, surge and round again, bigger each time; they come out of the scenery ahead', () => {
  const d = new Director(9, 1);
  d.run.busHp = 1e9;
  const live = () => d.zs.filter((z) => z.st === 'run' || z.st === 'climb' || z.st === 'leap');
  const road = d.route.road;
  // Rolling along the road (the bus doesn't move here; the zombies do).
  const p = road[60];
  const b = bus(p.x, p.z, p.h, 0);
  for (let t = 0; t < RUN.legCalm - 0.5; t += 0.1) d.step(0.1, b);
  assert.equal(live().length, 0, 'a quiet start to the leg');
  const parts: number[] = [];
  const most = [0, 0, 0];
  let ahead = 0;
  let total = 0;
  for (let t = 0; t < 2 * (WAVES.time[0] + WAVES.time[1] + WAVES.time[2]); t += 0.1) {
    const before = new Set(d.zs.map((z) => z.id));
    d.step(0.1, b);
    if (parts.at(-1) !== d.run.wave) parts.push(d.run.wave);
    most[d.run.wave] = Math.max(most[d.run.wave], live().length);
    for (const z of d.zs) {
      if (before.has(z.id)) continue;
      total++;
      // New ones turn up ahead of the bus, beside the road.
      const q = roadNear(road, z.x, z.z);
      if (q.i > 60 + 4) ahead++;
    }
    // Paint them as they come so the counts stay honest.
    if (Math.round(t * 10) % 30 === 0) for (const z of live()) d.hit(z.id, 0, 99);
  }
  assert.deepEqual(parts.slice(0, 4), [0, 1, 2, 0], `${parts}`);
  assert.ok(d.run.round >= 1, 'the next wave');
  assert.ok(most[2] > most[0], 'a surge is busier than a lull');
  assert.ok(ahead / total > 0.9, `${ahead}/${total} came from ahead`);
  // Waves grow, with the leg and the crew too, and the clock cycles.
  assert.ok(waveRate(2, 3, 0, 1) > waveRate(2, 0, 0, 1) && waveRate(2, 0, 5, 1) > waveRate(2, 0, 0, 1) && waveRate(2, 0, 0, 8) > waveRate(2, 0, 0, 1));
  assert.ok(waveRate(2, 0, 0, 1) > waveRate(1, 0, 0, 1) && waveRate(1, 0, 0, 1) > waveRate(0, 0, 0, 1));
  const w = { phase: 0 as 0 | 1 | 2, left: 1, n: 0 };
  waveStep(w, 1.5);
  assert.deepEqual([w.phase, w.n], [1, 0]);
  waveStep(w, WAVES.time[1] + WAVES.time[2]);
  assert.deepEqual([w.phase, w.n], [0, 1]);
  assert.equal(HORDE.crewScale(1), 0.5);
  for (let n = 2; n <= 8; n++) assert.ok(HORDE.crewScale(n) > HORDE.crewScale(n - 1));
});

test('boys day zombie highway: they run to cut the bus off and leap onto its sides; dead ahead at speed, they get yeeted', () => {
  const d = new Director(21, 1);
  const p = d.route.road[200];
  // The bus coming down the road at speed, a sprinter off to the side ahead of it.
  const b = bus(p.x, p.z, p.h, 22);
  const f = fwdOf(b.h);
  const r = { x: Math.cos(b.h), z: -Math.sin(b.h) };
  const z = d.add(b.x + f.x * 40 + r.x * 16, b.z + f.z * 40 + r.z * 16, 1);
  let leapt = false;
  for (let t = 0; t < 4 && z.st !== 'climb'; t += DT) {
    b.x += f.x * b.v * DT;
    b.z += f.z * b.v * DT;
    d.step(DT, b);
    if (z.st === 'leap') leapt = true;
  }
  assert.ok(leapt, 'it leapt');
  assert.equal(z.st, 'climb', 'and it’s hanging off the side');
  // One standing in the road in front of the bus: YEET.
  const y = d.add(b.x + f.x * 12, b.z + f.z * 12, 0);
  for (let t = 0; t < 1 && y.st === 'run'; t += DT) {
    b.x += f.x * b.v * DT;
    b.z += f.z * b.v * DT;
    d.step(DT, b);
  }
  assert.equal(y.st, 'fly');
  assert.ok(d.run.yeets >= 1);
  // Shot mid-leap, it falls.
  const l = d.add(b.x + r.x * 4, b.z + r.z * 4, 3);
  d.step(DT, b);
  assert.equal(l.st, 'leap');
  d.hit(l.id, 0, 2);
  assert.equal(l.st, 'fly');
});

test('boys day: zombies round-trip through the wire format (every kind, every state)', () => {
  const d = new Director(10);
  d.add(12.34, -56.78, 1).y = 1.5;
  const big = d.add(0, 0, 4);
  big.st = 'leap';
  const back = unpackZombies(packZombies(d.zs));
  assert.equal(back.length, 2);
  assert.equal(back[0].k, 1);
  assert.ok(Math.abs(back[0].x - 12.3) < 0.06 && Math.abs(back[0].z + 56.8) < 0.06 && back[0].y === 1.5);
  assert.deepEqual([back[1].k, back[1].st], [4, 'leap'], 'the big one and the leap get through');
});

test('boys day pit stop games: a golf ball flies, bounces and rolls (further the harder you swing); a cast lands further the harder; slots pay', () => {
  const flat = () => 0;
  const drive = (power: number, pitch = 0) => {
    const b = teeOff(0, 0, 0, 0, pitch, power);
    let top = 0;
    let bounced = false;
    for (let t = 0; t < 30 && !b.done; t += DT) {
      const vy = b.vy;
      ballStep(b, DT, flat);
      top = Math.max(top, b.y);
      if (vy < 0 && b.vy > 0) bounced = true;
    }
    return { b, top, bounced };
  };
  const full = drive(1);
  const half = drive(0.5);
  assert.ok(full.b.done && half.b.done, 'they stop');
  assert.ok(-full.b.z > 150 && -full.b.z < 320, `a full swing goes ${(-full.b.z).toFixed(0)} m`);
  assert.ok(-full.b.z > -half.b.z * 1.6, 'a soft one goes nowhere near as far');
  assert.ok(Math.abs(full.b.x) < 1e-6, 'straight down where you looked');
  assert.ok(full.top > 10 && full.bounced, 'up in the air, and a bounce when it lands');
  // Uphill it stops sooner than on the flat; a slope rolls it on.
  const up = teeOff(0, 0, 0, 0, 0, 1);
  for (let t = 0; t < 30 && !up.done; t += DT) ballStep(up, DT, (_x, z) => -z * 0.15);
  assert.ok(-up.z < -full.b.z);
  // What it pays: the distance, and a bonus on the pin; never more than the most.
  assert.ok(golfPay(200, 50) > golfPay(100, 50));
  assert.equal(golfPay(160, GOLF.pin - 1) - golfPay(160, GOLF.pin + 1), GOLF.pinPay);
  assert.ok(golfPay(9999, 0) <= GOLF.max && golfPay(-5, 99) === 0);
  assert.ok(castFar(1) > castFar(0.2) && castFar(0) >= CAST.min && castFar(1) <= CAST.max);
  assert.equal(sweep(0, 1), 0);
  assert.equal(sweep(0.5, 1), 1);
  // Each reel cycles every symbol, at its own pace (the third is the hardest to stop on time).
  for (let reel = 0; reel < 3; reel++) {
    const seen = new Set<number>();
    for (let t = 0; t < 2; t += 0.01) seen.add(reelAt(t, reel));
    assert.equal(seen.size, SLOTS.length);
  }
  assert.ok(REEL_SPEED[2] > REEL_SPEED[0]);
  assert.equal(slotPay([5, 5, 5]), 400);
  assert.equal(slotPay([4, 4, 4]), 250);
  assert.equal(slotPay([0, 0, 0]), 120);
  assert.equal(slotPay([0, 1, 0]), 50);
  assert.equal(slotPay([0, 1, 2]), 0);
  // On average a pull pays: bail is reachable.
  let total = 0;
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++) total += slotPay([a, b, c]);
  assert.ok(total / 216 > 24, `average pull $${(total / 216).toFixed(0)}`);
});

test('boys day cards: blackjack totals and pays; poker hands rank and break ties', () => {
  const c = (rank: number, suit = 0) => suit * 13 + rank; // rank 0 = a two … 8 = a ten, 9 J, 10 Q, 11 K, 12 A
  assert.equal(bjTotal([c(12), c(11)]), 21);
  assert.equal(bjTotal([c(12), c(12, 1), c(7)]), 21, 'aces drop to 1 as needed');
  assert.equal(bjTotal([c(8), c(9), c(3)]), 25);
  assert.equal(bjPay([c(12), c(11)], [c(8), c(7)], 10), 10 * BLACKJACK.natural);
  assert.equal(bjPay([c(12), c(11)], [c(12, 1), c(10)], 10), 0, 'two naturals push');
  assert.equal(bjPay([c(8), c(9), c(3)], [c(8), c(4), c(10)], 10), -10, 'a bust loses even if the dealer busts');
  assert.equal(bjPay([c(8), c(7)], [c(8), c(4), c(10)], 25), 25, 'dealer busts');
  assert.equal(bjPay([c(8), c(7)], [c(8), c(6)], 25), 25);
  assert.equal(bjPay([c(8), c(5)], [c(8), c(6)], 25), -25);
  assert.equal(bjPay([c(8), c(6)], [c(8, 1), c(6, 1)], 25), 0);
  assert.equal(bjPay([c(3), c(4), c(12), c(1)], [c(12), c(11)], 10), -10, 'a made 21 loses to a natural');
  const hands: [string, number[]][] = [
    ['High card', [c(0), c(2), c(4), c(6), c(9, 1)]],
    ['Pair', [c(3), c(3, 1), c(4), c(6), c(9)]],
    ['Two pair', [c(3), c(3, 1), c(4), c(4, 1), c(9)]],
    ['Three of a kind', [c(3), c(3, 1), c(3, 2), c(4, 1), c(9)]],
    ['Straight', [c(12), c(0, 1), c(1), c(2), c(3)]],
    ['Flush', [c(0), c(2), c(4), c(6), c(9)]],
    ['Full house', [c(3), c(3, 1), c(3, 2), c(9, 1), c(9)]],
    ['Four of a kind', [c(3), c(3, 1), c(3, 2), c(3, 3), c(9)]],
    ['Straight flush', [c(4), c(5), c(6), c(7), c(8)]],
  ];
  hands.forEach(([name, h], i) => {
    assert.equal(handName(h), name);
    if (i) assert.ok(pokerCompare(h, hands[i - 1][1]) > 0, `${name} beats ${hands[i - 1][0]}`);
  });
  assert.ok(pokerCompare([c(9), c(9, 1), c(2), c(3), c(5)], [c(8), c(8, 1), c(12), c(11), c(10)]) > 0, 'jacks beat tens');
  assert.ok(pokerCompare([c(9), c(9, 1), c(12), c(3), c(5)], [c(9, 2), c(9, 3), c(11), c(10), c(8)]) > 0, 'the kicker');
  assert.ok(pokerCompare([c(12), c(0, 1), c(1), c(2), c(3)], [c(0), c(1, 1), c(2), c(3), c(4)]) < 0, 'the wheel is the lowest straight');
  assert.equal(pokerCompare([c(9), c(9, 1), c(2), c(3), c(5)], [c(9, 2), c(9, 3), c(2, 1), c(3, 1), c(5, 1)]), 0);
});

test('boys day hanging out: the bong, the cooler and the card table are in reach inside the bus, not on the roof', () => {
  const wb = walkBounds(0);
  for (const k of ['bong', 'cooler', 'table'] as const) {
    const s = HANG[k];
    const near: Spot = { side: Math.max(-wb.side, Math.min(wb.side, s.side)), along: Math.max(wb.back, Math.min(wb.front, s.along)), level: 0 };
    assert.equal(hangAt(near), k, `you can stand at the ${k}`);
    assert.equal(hangAt({ ...near, level: 1 }), null);
  }
  assert.equal(hangAt(OFF_CAB), null);
  assert.equal(hangAt(startSpot(0)), null);
});

test('boys day net: every seed the host can roll gets through to the joiners (start and run state)', () => {
  const seeds = [0, 1, 999_999_999, 1_000_000_000, 1_000_000_001, 2 ** 30, SEED_MAX - 1];
  for (let k = 0; k < 200; k++) seeds.push(newSeed());
  for (const s of seeds) {
    assert.ok(Number.isInteger(s) && s >= 0 && s < SEED_MAX, `seed ${s} in range`);
    assert.deepEqual(readMsg({ t: 'start', seed: s, driver: 2, boys: [0, 3] }), { t: 'start', seed: s, driver: 2, boys: [0, 3] }, `start, seed ${s}`);
    const r = { ...newRun(s, 3), stage: 250, round: 400 };
    const m = readMsg(JSON.parse(JSON.stringify({ t: 'run', run: r, taken: [1, 2] })));
    assert.deepEqual(m, { t: 'run', run: r, taken: [1, 2] }, `run, seed ${s}`);
  }
  assert.equal(readMsg({ t: 'start', seed: SEED_MAX, driver: 0, boys: [] }), null);
  assert.equal(readMsg({ t: 'start', seed: -1, driver: 0, boys: [] }), null);
  assert.equal(readMsg({ t: 'start', seed: 1.5, driver: 0, boys: [] }), null);
});

test('boys day net: junk is dropped; the wheel is first come; spots are on the bus or out on the map', () => {
  assert.equal(readMsg(null), null);
  assert.equal(readMsg({ t: 'nope' }), null);
  assert.equal(readMsg({ t: 'bus', x: 'a', z: 0, h: 0, v: 0, s: 0, l: 0 }), null);
  assert.equal(readMsg({ t: 'bus', x: 0, z: 0, h: 0, v: 999, s: 0, l: 0 }), null);
  assert.equal(readMsg({ t: 'bus', x: 0, z: 0, h: 0, v: 9, s: 0 }), null, 'which leg?');
  const act = { t: 'act', c: 0, shots: [], hits: new Array(99).fill(1), grabs: [], swing: [], g: 0, boom: [] };
  assert.equal(readMsg(act), null);
  assert.ok(readMsg({ ...act, hits: [3], boom: [4, 5], g: 2 }));
  assert.equal(readMsg({ ...act, hits: [3], g: 0.5 }), null);
  const r = newRun(1);
  assert.equal(readMsg({ t: 'run', run: { ...r, phase: 'party' }, taken: [] }), null);
  assert.equal(readMsg({ t: 'run', run: { ...r, cash: [1, 2] }, taken: [] }), null);
  assert.equal(readMsg({ t: 'run', run: { ...r, up: r.up.map(() => 99) }, taken: [] }), null);
  assert.equal(readMsg({ t: 'run', run: { ...r, wave: 3 }, taken: [] }), null);
  assert.equal(readMsg({ t: 'run', run: { ...r, auto: 'yes' }, taken: [] }), null);
  assert.equal(readMsg({ t: 'z', z: [1, 2, 3], fx: [], said: [] }), null);
  assert.ok(readMsg({ t: 'z', z: [], fx: [{ k: 'bite', x: 1, y: 1, z: 1, n: 12, w: 3 }], said: ['hi'] }));
  assert.equal(readMsg({ t: 'z', z: [], fx: [{ k: 'bite', x: 1, y: 1, z: 1, n: 12, w: 'me' }], said: [] }), null);
  assert.equal(takeWheel(1, 2, true), 1, 'someone’s driving');
  assert.equal(takeWheel(1, 2, false), 1, 'only the driver can get up');
  assert.equal(takeWheel(1, 1, false), -1, 'the driver gets up');
  assert.equal(takeWheel(-1, 3, true), 3, 'and someone else takes the wheel');
  assert.deepEqual(readMsg({ t: 'driver', id: -1 }), { t: 'driver', id: -1 }, 'nobody driving');
  assert.deepEqual(readMsg({ t: 'drive', want: true }), { t: 'drive', want: true });
  assert.equal(readMsg({ t: 'drive', want: 1 }), null);
  const aim = { t: 'aim', yaw: 1, pitch: 0.2, s: 0.5, a: -3, l: 1 };
  assert.deepEqual(readMsg(aim), aim);
  assert.equal(readMsg({ ...aim, l: 3 }), null);
  assert.equal(readMsg({ ...aim, a: 99 }), null, 'off the end of the bus');
  assert.deepEqual(readMsg({ ...aim, l: 2, s: 420.5, a: -1300 }), { ...aim, l: 2, s: 420.5, a: -1300 }, 'on foot: anywhere on the map');
  assert.deepEqual(readMsg({ t: 'do', k: 'auto', id: 0 }), { t: 'do', k: 'auto', id: 0 });
  assert.deepEqual(readMsg({ t: 'do', k: 'manual', id: 0 }), { t: 'do', k: 'manual', id: 0 });
  assert.equal(readMsg({ t: 'do', k: 'steal', id: 3 }), null);
  assert.deepEqual(readMsg({ t: 'buy', k: BUY.bandage }), { t: 'buy', k: BUY.bandage });
  assert.deepEqual(readMsg({ t: 'buy', k: BUY_MAX }), { t: 'buy', k: BUY_MAX });
  assert.equal(readMsg({ t: 'buy', k: BUY_MAX + 1 }), null, 'the store doesn’t sell that');
  assert.deepEqual(readMsg({ t: 'bj', v: -100 }), { t: 'bj', v: -100 });
  assert.equal(readMsg({ t: 'bj', v: 5000 }), null);
  assert.deepEqual(readMsg({ t: 'poker', m: 'raise', n: 0 }), { t: 'poker', m: 'raise', n: 0 });
  assert.equal(readMsg({ t: 'poker', m: 'cheat', n: 0 }), null);
  assert.deepEqual(readMsg({ t: 'hand', cards: [0, 51] }), { t: 'hand', cards: [0, 51] }, 'two hole cards');
  assert.equal(readMsg({ t: 'hand', cards: [0, 52] }), null);
  assert.equal(readMsg({ t: 'hand', cards: [0, 1, 2] }), null, 'nobody holds three');
  assert.deepEqual(readMsg({ t: 'mini', k: 'slots', v: 120 }), { t: 'mini', k: 'slots', v: 120 });
});

test('boys day: the host holds gambling to the table’s limits', () => {
  const d = new Director(1, 2);
  d.run.cash[0] = 30;
  d.blackjack(99999, 0);
  assert.equal(d.run.cash[0], 30 + BLACKJACK.bets.at(-1)! * 2);
  d.blackjack(-99999, 0);
  d.blackjack(-99999, 0);
  assert.equal(d.run.cash[0], 0, 'never below nothing');
  d.blackjack(50, 5);
  assert.equal(d.run.cash[5], 0, 'nobody in that seat');
});

test('boys day: red barrels blow (shot or rammed) and take every zombie round them; barricades only come apart under the bus', () => {
  let d = new Director(2, 2);
  for (let seed = 3; !(d.route.pickups.some((p) => p.kind === 'boom') && d.route.pickups.some((p) => p.kind === 'planks')); seed++) d = new Director(seed, 2);
  const boom = d.route.pickups.find((p) => p.kind === 'boom')!;
  const near = d.add(boom.x + 3, boom.z, 0);
  const far = d.add(boom.x + BOOM.r + 4, boom.z, 0);
  const hp = d.run.busHp;
  const cash = d.run.cash[1];
  d.grab(boom.id, 1);
  assert.equal(near.st, 'fly', 'blown sky high');
  assert.equal(far.st, 'run', 'out of reach');
  assert.equal(d.run.cash[1], cash + RUN.kill, 'the shooter gets the kill');
  assert.equal(d.run.busHp, hp, 'shot from afar, the bus is fine');
  assert.ok(d.fx.some((f) => f.k === 'boom' && f.n === 1));
  d.grab(boom.id, 1);
  assert.equal(d.fx.filter((f) => f.k === 'boom').length, 1, 'it only blows once');
  // Rammed, with zombies hanging on: they go, and the bus feels it.
  const e = new Director(d.seed, 2);
  const b2 = e.route.pickups.find((p) => p.kind === 'boom')!;
  const rider = e.add(b2.x, b2.z, 2);
  rider.st = 'climb';
  e.run.busHp = 1000;
  e.step(DT, bus(b2.x, b2.z, e.route.road[b2.i].h, 18));
  assert.ok(e.taken.has(b2.id));
  assert.equal(rider.st, 'fly', 'blown off the side');
  assert.ok(e.run.busHp <= 1000 - BOOM.bus);
  // A barricade: shooting it does nothing, ploughing through it smashes it (and there's scrap in the wreckage).
  const wall = e.route.pickups.find((p) => p.kind === 'planks')!;
  e.grab(wall.id, 0);
  assert.ok(!e.taken.has(wall.id), 'paintballs bounce off');
  const had = e.run.cash[0];
  const h = e.route.road[wall.i].h;
  e.step(DT, bus(wall.x + Math.cos(h) * 2.5, wall.z - Math.sin(h) * 2.5, h, 20));
  assert.ok(e.taken.has(wall.id), 'smashed by the bus, even in the other lane');
  assert.equal(e.run.cash[0], had + PLANKS.scrap);
  assert.ok(e.fx.some((f) => f.k === 'planks'));
});

test('boys day: driving over a pickup collects it; a repair kit says what it fixed', () => {
  const d = new Director(12);
  d.run.calm = 999;
  // One that isn't sitting in a pothole, so nothing dents the bus on the way past.
  const kit = d.route.pickups.find((p) => p.kind === 'repair')!;
  d.run.busHp = 600;
  d.step(DT, bus(kit.x, kit.z, 0, 10));
  assert.ok(d.taken.has(kit.id), 'collected by driving over it');
  // The kit itself is worth its full patch; a pothole under it may dent the bus on the way past.
  assert.ok(d.run.busHp >= 600 + RUN.repair - HAZARD.potholeDamage && d.run.busHp <= 600 + RUN.repair);
  assert.ok(d.fx.some((f) => f.k === 'heal' && f.n === RUN.repair));
  const pile = d.route.pickups.find((p) => p.kind === 'scrap')!;
  const had = d.run.cash[0];
  d.step(DT, bus(pile.x + BUS.width / 2 + 1.5, pile.z, 0, 10));
  assert.ok(!d.taken.has(pile.id), 'a couple of metres off to the side misses it');
  d.step(DT, bus(pile.x, pile.z, 0, 10));
  assert.equal(d.run.cash[0], had + RUN.scrap);
  // A kit picked up on a full bus fixes nothing, and the popup says so.
  const d2 = new Director(12);
  d2.grab(kit.id);
  assert.ok(d2.fx.some((f) => f.k === 'heal' && f.n === 0));
});

test('boys day: on foot you walk the bus (clear of the walls), climb the hatch to the roof, and take the wheel at the front', () => {
  const p: Spot = startSpot(0);
  assert.equal(p.level, 0);
  // Looking forward (yaw 0), W walks toward the front; looking left (yaw π/2), W walks to the left (−side).
  const a = { ...p };
  walk(a, 1, 0, 0, 0.5);
  assert.ok(a.along > p.along && Math.abs(a.side - p.side) < 1e-9);
  const l = { ...p };
  walk(l, 1, 0, Math.PI / 2, 0.2);
  assert.ok(l.side < p.side);
  const r = { ...p };
  walk(r, 0, 1, 0, 0.2);
  assert.ok(r.side > p.side, 'D strafes right');
  // Never through a wall, never past the driver's seat inside; the roof runs the whole length.
  const w = { ...p };
  for (let k = 0; k < 100; k++) walk(w, 1, 1, 0, 0.1);
  const b0 = walkBounds(0);
  assert.ok(w.side <= b0.side && w.along <= b0.front);
  assert.ok(walkBounds(1).front > b0.front);
  // Walking diagonally is no faster than straight.
  const dgl = { side: 0, along: 0, level: 0 as const };
  walk(dgl, 1, 1, 0, 0.1);
  assert.ok(Math.hypot(dgl.side, dgl.along) <= WALK.speed * 0.1 + 1e-9);
  assert.ok(atHatch({ side: WALK.hatch.side, along: WALK.hatch.along, level: 0 }));
  assert.ok(atHatch({ side: WALK.hatch.side, along: WALK.hatch.along, level: 1 }), 'and back down from the roof');
  assert.ok(!atHatch(startSpot(0)));
  assert.ok(atCab({ side: DRIVER.side, along: DRIVER.along - 0.6, level: 0 }));
  assert.ok(!atCab({ side: DRIVER.side, along: DRIVER.along - 0.6, level: 1 }), 'not from the roof');
  assert.ok(atCab(OFF_CAB), 'getting up leaves you right by the wheel');
  for (let i = 0; i < 8; i++) {
    const s = startSpot(i);
    const b = walkBounds(0);
    assert.ok(Math.abs(s.side) <= b.side && s.along >= b.back && s.along <= b.front, `start spot ${i} on the bus`);
  }
});

test('boys day: paintballs fly out of the windows but splat on the walls, roof and floor', () => {
  const y = (BUS.sill + BUS.lintel) / 2;
  const at = (x: number, yy: number, z: number) => ({ x, y: yy, z });
  assert.equal(wallHit(at(0, y, 0), at(BUS.width, y, 0)), null, 'out of a side window');
  assert.equal(wallHit(at(0, y, 0), at(0, y, BUS.length)), null, 'out of the back window');
  assert.equal(wallHit(at(0, 2, 0), at(0, 2, -BUS.length)), null, 'out of the windscreen');
  const low = wallHit(at(0, 1.2, 0), at(BUS.width, 1.2, 0));
  assert.ok(low && Math.abs(low.x - BUS.width / 2) < 1e-9, 'under the sill: the wall');
  assert.ok(wallHit(at(0, y, 0), at(0, BUS.top + 1, 0)), 'the roof');
  assert.ok(wallHit(at(0, y, 0), at(0, 0, 0)), 'the floor');
  assert.equal(wallHit(at(0, BUS.top + 1, 0), at(9, BUS.top + 1, 0)), null, 'from the roof: nothing in the way');
});

test('boys day terrain: hills you can see, a road a bus can climb, flat where you park, a walkable arena, ground meeting the road', () => {
  let rolling = 0;
  for (const [seed, leg] of [[1, 0], [7, 1], [42, 5], [9001, 12], [3, 20]]) {
    const r = makeRoute(seed, leg);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < r.road.length; i++) {
      const a = r.road[i - 1];
      const b = r.road[i];
      // (The trial's own climbs are steeper: the trestle over its ridge, the canyon's ramp.)
      if (!inTrial(r.trial, i, 16)) assert.ok(Math.abs(b.y - a.y) <= TERRAIN.maxGrade * (b.s - a.s) + 0.01, `seed ${seed}: too steep at ${i}`);
      lo = Math.min(lo, b.y);
      hi = Math.max(hi, b.y);
    }
    if (hi - lo > 5) rolling++;
    for (let k = -TERRAIN.stopFlat; k <= TERRAIN.stopFlat; k++) assert.ok(Math.abs(r.road[r.stop.i + k].y - r.stop.y) < 0.05, `seed ${seed}: the checkpoint isn't flat`);
    for (const [i, p] of r.road.entries()) if (i % 15 === 0 && !inTrial(r.trial, i, 1)) assert.ok(Math.abs(groundAt(r, p.x, p.z) - p.y) < 0.05, 'the ground meets the road');
    // The arena: no step you'd need to climb between any two points a couple of metres apart.
    for (let a = 0; a < 6.28; a += 0.4)
      for (let d = 4; d < ARENA.flat; d += 6) {
        const x = r.stop.x + Math.cos(a) * d;
        const z = r.stop.z + Math.sin(a) * d;
        assert.ok(Math.abs(groundAt(r, x + 2, z) - groundAt(r, x, z)) < 1.2, `seed ${seed} leg ${leg}: a cliff in the arena`);
      }
  }
  assert.ok(rolling >= 3, 'most legs go up and down');
  assert.deepEqual(roadHeights([0, 0, 50, 0, 0], 6, []).every((v, i, a) => i === 0 || Math.abs(v - a[i - 1]) <= TERRAIN.maxGrade * 6 + 1e-9), true);
});

test('boys day fuel: the tank empties as you drive (not when teleported), gas cans fill it, potholes bite once; loot thins out down the road', () => {
  const d = new Director(13, 1);
  const r = d.route;
  d.run.busHp = 1e9;
  d.run.calm = 999;
  const b = bus(0, -40, 0, 0);
  d.step(DT, b);
  const full = d.run.fuel;
  assert.equal(full, RUN.fuel);
  for (let k = 0; k < 100; k++) {
    b.z -= 1;
    d.step(DT, b);
  }
  assert.ok(Math.abs(full - d.run.fuel - 100 * RUN.burn) < 1e-6, `burned ${full - d.run.fuel}`);
  assert.ok(Math.abs(d.run.dist - 100) < 1e-6);
  const left = d.run.fuel;
  b.z -= 300;
  d.step(DT, b);
  assert.equal(d.run.fuel, left, 'a jump is not driving');
  const gas = r.pickups.find((p) => p.kind === 'gas')!;
  d.run.fuel = 10;
  d.grab(gas.id);
  assert.equal(d.run.fuel, 10 + RUN.gas);
  const count = (leg: number) => [1, 2, 3, 4, 5, 6].reduce((n, s) => n + makeRoute(s, leg).pickups.length / (makeRoute(s, leg).road.length * ROAD.step), 0);
  assert.ok(count(20) < count(0) * 0.75, 'fewer pickups a kilometre, twenty legs in');
  for (let seed = 1; seed < 40; seed++) {
    const rr = new Director(seed);
    const h = rr.route.hazards.find((x) => x.kind === 'pothole');
    if (!h) continue;
    rr.run.calm = 999;
    const hp = rr.run.busHp;
    const over = bus(h.x, h.z, 0, 12);
    rr.step(DT, over);
    rr.step(DT, over);
    assert.equal(rr.run.busHp, hp - HAZARD.potholeDamage);
    assert.ok(rr.fx.some((f) => f.k === 'bump'));
    assert.equal(hazardAt(rr.route, h.x, h.z), h);
    return;
  }
  assert.fail('no potholes in 40 maps');
});

test('boys day route: hazards stay on the road, clear of the checkpoint, and leave a lane to get by', () => {
  for (let seed = 1; seed <= 12; seed++)
    for (const leg of [0, 6, 18]) {
      const r = makeRoute(seed, leg);
      for (const h of r.hazards) {
        assert.ok(roadNear(r.road, h.x, h.z).d < ROAD.half + 1, `seed ${seed}: a ${h.kind} off the road`);
        assert.ok(Math.hypot(r.stop.x - h.x, r.stop.z - h.z) > 30, `seed ${seed}: a ${h.kind} at the checkpoint`);
      }
    }
  const n = (leg: number) => [1, 2, 3, 4, 5, 6].reduce((k, s) => k + makeRoute(s, leg).hazards.length / makeRoute(s, leg).road.length, 0);
  assert.ok(n(15) > n(0), 'the road gets meaner');
});

test('everyone gets their pick, and the undecided get somebody nobody picked', () => {
  let k = 0;
  const rand = () => (k++ * 0.37) % 1;
  const cast = castBoys([2, undefined, ANY_BOY, 2, undefined], rand);
  assert.equal(cast.length, 5);
  assert.equal(cast[0], 2);
  assert.equal(cast[3], 2, 'two players may be the same boy');
  const others = [cast[1], cast[2], cast[4]];
  assert.equal(new Set(others).size, 3, 'no doubles among the random ones');
  for (const b of others) assert.ok(b >= 0 && b < BOYS.length && b !== 2);
  // More players than boys: everyone still gets someone.
  for (const b of castBoys(new Array(BOYS.length + 3).fill(undefined), Math.random)) assert.ok(b >= 0 && b < BOYS.length);
  assert.deepEqual(BOYS.map((b) => b.name), ['Shota', 'Garrett', 'Nash', 'Jung', 'Dev', 'Angus', 'Michael']);
});

test('the wire only takes real boys', () => {
  assert.deepEqual(readMsg({ t: 'pick', b: ANY_BOY }), { t: 'pick', b: ANY_BOY });
  assert.deepEqual(readMsg({ t: 'pick', b: BOYS.length - 1 }), { t: 'pick', b: BOYS.length - 1 });
  assert.equal(readMsg({ t: 'pick', b: BOYS.length }), null);
  assert.equal(readMsg({ t: 'start', seed: 1, driver: 0, boys: [ANY_BOY] }), null, 'a run starts with everyone cast');
  assert.equal(readMsg({ t: 'start', seed: 1, driver: 0 }), null);
});

test('pitchforks slow the chewing, the snow plow lowers the speed that yeets', () => {
  const r = newRun(1, 1);
  assert.equal(chewOf(r), 1);
  const yeet = yeetSpeedOf(r);
  r.cash[0] = 9999;
  assert.ok(buy(r, UP.forks, 0, true));
  assert.ok(chewOf(r) < 1);
  assert.equal(yeetSpeedOf(r), yeet, 'forks leave the plow alone');
  while (buy(r, UP.plow, 0, true));
  assert.ok(yeetSpeedOf(r) < yeet && yeetSpeedOf(r) > 0);
  while (buy(r, UP.forks, 0, true));
  assert.ok(chewOf(r) > 0, 'they always chew a bit');
  assert.equal(r.up[UP.forks], UPGRADES[UP.forks].max);
});

test('boys day zombie highway: weight on one side leans the bus, pulls the wheel and finally rolls it', () => {
  const r = newRun(1, 1);
  assert.equal(clingLoad([]), 0, 'nothing hanging on');
  assert.equal(clingLoad([{ side: -1.6, k: 0 }, { side: 1.6, k: 0 }]), 0, 'one each side cancels out');
  assert.ok(clingLoad([{ side: 1.6, k: 2 }]) > clingLoad([{ side: 1.6, k: 1 }]), 'a chonk weighs more than a sprinter');
  assert.ok(clingLoad([{ side: -1.6, k: 0 }]) < 0, 'the left pulls left');

  // The wheel pulls toward the heavy side, and armour steadies it.
  const pull = pullOf(clingLoad([{ side: 1.6, k: 2 }, { side: 1.6, k: 2 }]), r);
  assert.ok(pull > 0 && pull <= 1);
  const armored = { up: r.up.map((v, i) => (i === UP.armor ? UPGRADES[UP.armor].max : v)) };
  assert.ok(pullOf(clingLoad([{ side: 1.6, k: 2 }, { side: 1.6, k: 2 }]), armored) < pull, 'plated, it pulls less');
  assert.ok(Math.abs(pullOf(clingLoad(new Array(20).fill({ side: 1.6, k: 2 })), r)) <= 1, 'the pull is capped');
  assert.ok(tipOf(armored) > tipOf(r), 'armour lets it lean further before it goes');

  // A balanced bus stays upright however long you leave it.
  const b = bus(0, 0, 0, 20);
  let lean = 0;
  for (let i = 0; i < 400; i++) {
    const out = stepLean(lean, 0, b, DT, tipOf(r));
    assert.equal(out.rolled, false);
    lean = out.lean;
  }
  assert.ok(Math.abs(lean) < 0.01, 'and doesn’t lean');
  // Pile them on one side and it goes over.
  let rolled = false;
  const load = clingLoad(new Array(9).fill({ side: 1.6, k: 2 }));
  for (let i = 0; i < 400 && !rolled; i++) {
    const out = stepLean(lean, load, b, DT, tipOf(r));
    lean = out.lean;
    rolled = out.rolled;
  }
  assert.ok(rolled, 'nine chonks on one side roll it');
  assert.equal(lean, 0, 'and it comes back level');
});

test('boys day zombie highway: scraping past something solid, and three rolls end the run', () => {
  const b = bus(0, 0, 0, 18);
  assert.equal(scrapeSide(b, []), 0, 'nothing to scrape along');
  assert.equal(scrapeSide(b, [{ x: 0, z: 40, r: 1.2 }]), 0, 'and nothing within reach');
  const right = scrapeSide({ ...b, h: 0 }, [{ x: BUS.width / 2 + 0.9, z: 0, r: 1.2 }]);
  const left = scrapeSide({ ...b, h: 0 }, [{ x: -(BUS.width / 2 + 0.9), z: 0, r: 1.2 }]);
  assert.equal(right, 1, 'a wreck off the right flank');
  assert.equal(left, -1, 'and off the left');

  // A bus with a crowd on one side rolls, pays for it, and three rolls is the run.
  const d = new Director(7, 1);
  d.run.phase = 'drive';
  const ride = bus(d.route.road[3].x, d.route.road[3].z, d.route.road[3].h, 16);
  for (let i = 0; i < 10; i++) {
    const z = d.add(ride.x, ride.z);
    z.st = 'climb';
    z.k = 2;
    z.side = BUS.width / 2 + 0.8;
  }
  const hp = d.run.busHp;
  for (let i = 0; i < 300 && d.run.rolls < 1; i++) d.step(DT, ride);
  assert.equal(d.run.rolls, 1, 'over it went');
  assert.ok(d.run.busHp < hp, 'which hurt');
  assert.ok(d.run.down > 0, 'and left it lying there');
  assert.ok(d.fx.some((f) => f.k === 'roll'), 'everyone hears about it');
  assert.ok(!d.zs.some((z) => z.st === 'climb'), 'everyone hanging on is thrown clear');
  d.run.rolls = CLING.rolls - 1;
  d.run.down = 0;
  for (let i = 0; i < 10; i++) {
    const z = d.add(ride.x, ride.z);
    z.st = 'climb';
    z.k = 2;
    z.side = BUS.width / 2 + 0.8;
  }
  for (let i = 0; i < 400 && (d.run.phase as string) !== 'lost'; i++) d.step(DT, ride);
  assert.equal(d.run.rolls, CLING.rolls);
  assert.equal(d.run.phase, 'lost', 'three rolls and the run is over');
});

test('boys day zombie highway: leapers jump for the sides from further out than the rest', () => {
  const d = new Director(11, 1);
  const b = bus(0, 0, 0, 30);
  const reach = (k: 0 | 1 | 2 | 3) => {
    // Right alongside the spot it's making for, seven metres off the flank.
    const z = d.add(b.x + BUS.width / 2 + 7, b.z, k);
    z.side = BUS.width / 2 + ZOMBIE[k].r;
    z.along = 0;
    for (let i = 0; i < 2; i++) d.step(DT, b);
    const on: boolean = z.st === 'leap';
    z.hp = 0;
    z.st = 'dead';
    return on;
  };
  assert.equal(reach(3), true, 'a leaper goes for it from there');
  assert.equal(reach(0), false, 'a shambler has to get closer');
  assert.equal(reach(2), false, 'and a chonk closer still');
});

test('boys day on foot: you can jump, and you come back down', () => {
  let { y, vy } = stepJump(0, FOOT.jump, DT);
  assert.ok(y > 0 && vy > 0, 'up you go');
  let top = 0;
  let landed = false;
  for (let i = 0; i < 400 && !landed; i++) {
    const out = stepJump(y, vy, DT);
    y = out.y;
    vy = out.vy;
    top = Math.max(top, y);
    landed = out.landed;
  }
  assert.ok(landed, 'and down you come');
  assert.ok(top > 0.6 && top < 2.5, `a sensible hop (${top.toFixed(2)} m)`);
  assert.equal(y, 0, 'back on the ground');
  assert.equal(stepJump(0, 0, DT).landed, false, 'standing still is not landing');
});

test('boys day pit stop: the range hands out the club, the amusements pay, only once you’ve pulled in; the shop’s shelves only sell there', () => {
  const d = new Director(5, 2);
  assert.equal(d.run.club, false);
  d.mini('golf', 30, 0);
  assert.equal(d.run.cash[0], RUN.startScrap, 'nothing pays out on the road');
  assert.equal(d.buy(UP.engine, 0), false);
  const b = park(d);
  assert.equal(d.run.done, true);
  const cash = d.run.cash[0];
  const hp = (d.run.busHp = 500);
  d.mini('golf', 30, 0);
  assert.equal(d.run.club, true, 'the first ball you hit wins the club');
  assert.equal(d.run.cash[0], cash + 30, 'and pays what it earned');
  assert.equal(d.run.busHp, hp + RUN.teeHeal, 'hitting balls patches the bus');
  d.mini('golf', 99999, 0);
  assert.equal(d.run.cash[0], cash + 30 + GOLF.max, 'held to the most a ball can pay');
  const before = d.run.cash[1];
  d.mini('fish', 20, 1);
  assert.ok(d.run.cash[1] >= before + PIT.fish, 'a fish pays its flat rate and then some');
  assert.ok(d.fx.some((f: { k: string; w?: number }) => f.k === 'fish' && f.w === 1));
  d.mini('slots', 100, 1);
  assert.ok(d.run.cash[1] > before + PIT.fish, 'the machine pays too');
  d.run.cash[0] = 1000;
  assert.equal(d.buy(UP.engine, 0), true, 'Chuck sells parts');
  // The gate's open the whole time: you leave when you feel like it.
  d.step(DT, b);
  assert.equal(d.run.done, true);
});

test('boys day boss stop: the big one comes for the keg, and putting it down clears the stop', () => {
  const d = directorWith('boss', 5, 2);
  const b = park(d);
  assert.equal(d.run.keg, KEG.hp, 'the keg’s standing');
  const boss = d.zs.find((z) => z.k === 4)!;
  assert.ok(boss, 'and something big turned up for it');
  assert.ok(boss.hp >= BOSS.hp(0, 2) - 1, 'with a lot of health');
  const keg = d.route.sites.find((s) => s.kind === 'keg')!;
  const far = Math.hypot(boss.x - keg.x, boss.z - keg.z);
  for (let i = 0; i < 1200 && d.run.keg >= KEG.hp; i++) d.step(DT, b);
  assert.ok(Math.hypot(boss.x - keg.x, boss.z - keg.z) < far, 'it walks to the keg');
  assert.ok(d.run.keg < KEG.hp, 'and starts smashing it');
  assert.equal(d.run.done, false, 'which doesn’t clear anything');
  // The horde comes from all round while it's on.
  for (let t = 0; t < 4; t += 0.1) d.step(0.1, b);
  assert.ok(d.zs.filter((z) => z.k !== 4 && z.st !== 'dead').length > 0, 'it’s a siege');
  // Put it down: everyone gets paid, the horde scatters and the gate opens.
  const cash = d.run.cash[1];
  d.hit(boss.id, 0, boss.hp + 10);
  d.step(DT, b);
  assert.equal(d.run.done, true, 'the stop is cleared');
  assert.equal(d.zs.filter((z) => z.k !== 4 && (z.st === 'run' || z.st === 'climb' || z.st === 'leap')).length, 0, 'and it’s a pit stop now');
  assert.ok(d.run.cash[1] >= cash + BOSS.pay, 'everyone pockets the bounty');
  assert.equal(d.run.keg, 0);
  // It can't be yeeted or clung to, however fast you drive at it.
  const d2 = directorWith('boss', 5, 2);
  const fast = park(d2);
  fast.v = 28;
  d2.run.phase = 'stop';
  const big = d2.zs.find((z) => z.k === 4)!;
  big.x = fast.x;
  big.z = fast.z;
  d2.step(DT, fast);
  assert.equal(big.st, 'run', 'the bus just bounces off it');
});

test('boys day pit shop: guns, gear, costumes and comforts are bought with your own scrap', () => {
  const r = newRun(3, 2);
  r.cash[0] = 2000;
  r.cash[1] = 1000;
  // Guns: the run hands them out as you clear stops, and you can buy the rest early.
  assert.equal(ownsGun(r, 0, 0), true, 'everyone starts with a marker');
  assert.equal(ownsGun(r, 0, 2), false, 'but not the minigun');
  assert.equal(priceOf(r, BUY.gun + 0, 0), Infinity, 'nobody pays for the marker');
  assert.ok(buy(r, BUY.gun + 2, 0, true), 'bought the minigun');
  assert.equal(ownsGun(r, 0, 2), true);
  assert.equal(ownsGun(r, 1, 2), false, 'and it’s his, not the crew’s');
  assert.equal(priceOf(r, BUY.gun + 2, 0), Infinity, 'no buying it twice');
  const left = r.cash[0];
  assert.equal(buy(r, BUY.gun + 2, 0, true), false);
  assert.equal(r.cash[0], left, 'and nothing taken for it');
  // Gear: it's yours, and it does something.
  assert.equal(hasKit(r, 0, KIT.scope), false);
  assert.ok(spreadOf(r, 0, 1) > 0);
  assert.ok(buy(r, BUY.kit + KIT.scope, 0, true));
  assert.ok(spreadOf(r, 0, 1) < spreadOf(r, 1, 1), 'the red dot tightens your shots, not his');
  assert.ok(buy(r, BUY.kit + KIT.barrel, 0, true));
  assert.equal(kitDamage(r, 0), 1);
  assert.equal(kitDamage(r, 1), 0);
  assert.ok(buy(r, BUY.kit + KIT.loader, 0, true));
  assert.ok(reloadKit(r, 0) < reloadKit(r, 1), 'and the loader halves your reload');
  // Costumes: one at a time, and only yours changes.
  assert.ok(buy(r, BUY.fit + 2, 1, true));
  assert.equal(r.fit[1], 2);
  assert.equal(r.fit[0], 0);
  assert.equal(priceOf(r, BUY.fit + 2, 1), Infinity, 'already wearing it');
  assert.equal(dressed(BOYS[0], 2).shirt, FITS[2].shirt, 'he’s in the jersey');
  assert.equal(dressed(BOYS[0], 0), BOYS[0], 'and his own clothes are his own');
  // Comforts are the bus's: one of each, for everyone.
  assert.equal(hasComfort(r, 0), false);
  const regen = regenOf(r);
  assert.ok(buy(r, BUY.comfort + 1, 0, true), 'the boombox');
  assert.ok(regenOf(r) > regen, 'everyone aboard pulls themselves together quicker');
  assert.equal(priceOf(r, BUY.comfort + 1, 1), Infinity, 'and nobody buys a second one');
  assert.ok(buy(r, BUY.comfort + 0, 0, true), 'the couch');
  assert.equal(hangAt({ side: HANG.couch.side, along: HANG.couch.along, level: 1 }, r.comfort), 'couch', 'you can sit on it now');
  assert.equal(hangAt({ side: HANG.couch.side, along: HANG.couch.along, level: 1 }, 0), null, 'and not before you buy it');
  assert.equal(hangAt({ side: HANG.bbq.side, along: HANG.bbq.along, level: 1 }, r.comfort), null, 'the BBQ isn’t bought');
  // Broke is broke.
  const poor = newRun(4, 2);
  poor.cash[0] = 1;
  assert.equal(buy(poor, BUY.gun + 4, 0, true), false);
  assert.equal(poor.guns[0], 0);
});

test('boys day terrain: every world is shaped differently, and all of them stay sane', () => {
  const shapes: Shape[] = ['rolling', 'ridged', 'dunes', 'flat'];
  const sample = (f: (x: number, z: number) => number) => {
    const hs: number[] = [];
    for (let x = -400; x <= 400; x += 25) for (let z = -400; z <= 400; z += 25) hs.push(f(x, z));
    return hs;
  };
  const spread = (hs: number[]) => Math.max(...hs) - Math.min(...hs);
  const made = shapes.map((sh) => sample(shapedFor(4, sh)));
  made.forEach((hs, i) => {
    assert.ok(hs.every((h) => Number.isFinite(h) && Math.abs(h) < TERRAIN.hill * 4), `${shapes[i]} stays in bounds`);
    assert.ok(spread(hs) > 2, `${shapes[i]} isn’t a billiard table`);
  });
  assert.ok(spread(made[1]) > spread(made[3]), 'a gorge is wilder than a plain');
  assert.ok(spread(made[0]) > spread(made[3]), 'and so are rolling hills');
  // Each one really is a different landscape.
  for (let i = 0; i < made.length; i++)
    for (let j = i + 1; j < made.length; j++) assert.ok(made[i].some((h, k) => Math.abs(h - made[j][k]) > 1), `${shapes[i]} and ${shapes[j]} differ`);
  // Every world names a shape, and the same seed builds the same land twice.
  for (const b of BIOME_IDS) assert.ok(BIOMES[b].shape, `${b} has a shape`);
  assert.deepEqual(sample(shapedFor(9, 'ridged')), sample(shapedFor(9, 'ridged')));
});

test('boys day zombies: twenty kinds, each its own; fewer of them, and they unlock as the legs go by', () => {
  assert.equal(Object.keys(ZOMBIE).length, Z_KINDS);
  assert.equal(Z_KINDS, 20);
  assert.equal(new Set(Object.values(ZOMBIE).map((z) => z.name)).size, 20, 'twenty different names');
  for (const z of Object.values(ZOMBIE)) assert.ok(z.hp >= 2 && z.speed > 0 && z.armor > 0 && z.armor <= 1 && z.weight > 0, z.name);
  // A handful at the start, most of them a few legs in, never the big one.
  const first = kindsFor(0).map((q) => q.k);
  const later = kindsFor(6).map((q) => q.k);
  assert.ok(first.length >= 4 && first.length <= 6, `${first.length} kinds on the first leg`);
  assert.equal(later.length, 19);
  assert.ok(!later.includes(4));
  // A long run meets them all.
  const d = new Director(77, 4);
  d.run.stage = 8;
  const seen = new Set<number>();
  for (let i = 0; i < 600; i++) seen.add(d.add(0, 0).k);
  assert.equal(seen.size, 19, `met ${seen.size}`);
  assert.ok(d.said.some((s) => s.startsWith('NEW ZOMBIE')) || d.run.time <= 1);
  // Far fewer than there were: a solo surge is a couple a second at most, a couple of dozen out at once.
  assert.ok(waveRate(2, 0, 0, 1) < 1 && WAVES.alive[2] <= 30 && WAVES.alive[0] <= 5);
});

test('boys day zombies: what the kinds do (scream, burst, spit, ram, heal, lurk, climb the roof)', () => {
  const mk = () => {
    const d = new Director(31, 2);
    d.run.busHp = 1000;
    const b = bus(0, -400, 0, 0);
    d.step(DT, b);
    return { d, b };
  };
  // A screamer spots the bus and everything near it goes wild.
  {
    const { d, b } = mk();
    const s = d.add(SCREAM.spot - 5, -400, 6);
    const pal = d.add(SCREAM.spot - 3, -405, 0);
    const far = d.add(SCREAM.spot + 60, -400, 0);
    d.step(DT, b);
    assert.ok(d.fx.some((f) => f.k === 'scream'));
    assert.ok(pal.rage > 0 && s.rage > 0 && !(far.rage > 0));
    const n = d.fx.filter((f) => f.k === 'scream').length;
    d.step(DT, b);
    assert.equal(d.fx.filter((f) => f.k === 'scream').length, n, 'only the once');
  }
  // A bloater bursts when it dies: the ones round it go flying; hanging on the bus, it hurts.
  {
    const { d } = mk();
    const fat = d.add(1.6, -400, 7);
    fat.st = 'climb';
    const rider = d.add(1.6, -401, 0);
    rider.st = 'climb';
    const hp = d.run.busHp;
    d.hit(fat.id, 0, 999);
    assert.equal(rider.st, 'fly', 'blown off');
    assert.ok(d.run.busHp <= hp - BLOAT.bus);
    assert.ok(d.fx.some((f) => f.k === 'pop'));
  }
  // A spitter hangs back and spits.
  {
    const { d, b } = mk();
    const sp = d.add(12, -400, 10);
    const hp = d.run.busHp;
    for (let t = 0; t < SPIT.every * 2 + 1; t += DT) d.step(DT, b);
    assert.ok(d.run.busHp <= hp - SPIT.damage, 'acid on the bus');
    assert.equal(sp.st, 'run', 'it never climbs on');
    assert.ok(Math.hypot(sp.x - b.x, sp.z - b.z) > 6, 'keeps its distance');
  }
  // A linebacker rams the bus and bounces off.
  {
    const { d, b } = mk();
    const lb = d.add(10, -400, 11);
    const hp = d.run.busHp;
    for (let t = 0; t < 3 && lb.st === 'run'; t += DT) d.step(DT, b);
    assert.ok(d.fx.some((f) => f.k === 'ram'));
    assert.ok(d.run.busHp <= hp - CHARGE.damage);
    assert.ok(lb.hp > 0, 'still up');
  }
  // A medic patches up the wounded round it.
  {
    const { d, b } = mk();
    d.add(40, -400, 15);
    const hurt = d.add(42, -400, 2);
    hurt.hp = 3;
    for (let t = 0; t < MEDIC.every * 2 + 0.2; t += DT) d.step(DT, b);
    assert.ok(hurt.hp >= 3 + MEDIC.hp);
    assert.ok(hurt.hp <= hurt.max);
  }
  // A lurker lies in the road until the bus is nearly on it, then it's on the windscreen.
  {
    const d = new Director(31, 1);
    d.run.busHp = 1000;
    const p = d.route.road[100];
    const b = bus(p.x, p.z, p.h, 14);
    const f = fwdOf(b.h);
    const l = d.add(b.x + f.x * 60, b.z + f.z * 60, 13);
    d.step(DT, b);
    assert.equal(l.st, 'lurk');
    let scared = false;
    for (let t = 0; t < 6 && (l.st as string) !== 'climb'; t += DT) {
      b.x += f.x * b.v * DT;
      b.z += f.z * b.v * DT;
      d.step(DT, b);
      scared ||= d.fx.some((q) => q.k === 'scare');
    }
    assert.ok(scared, 'a jump scare');
    assert.equal(l.st, 'climb');
    assert.equal(l.side, 0, 'on the windscreen');
  }
  // A wall spider goes on up onto the roof.
  {
    const { d, b } = mk();
    const sp = d.add(1.7, -400, 12);
    for (let t = 0; t < 5; t += DT) d.step(DT, b);
    assert.equal(sp.st, 'climb');
    assert.ok(sp.y > BUS.top, `up at ${sp.y.toFixed(1)} m`);
  }
  // Gremlins come in a gang, and scares come in a build or a surge.
  {
    const d = new Director(8, 4);
    d.run.busHp = 1e9;
    const p = d.route.road[80];
    const b = bus(p.x, p.z, p.h, 0);
    let scares = 0;
    for (let t = 0; t < 110; t += 0.1) {
      d.step(0.1, b);
      scares += d.fx.filter((q) => q.k === 'scare').length;
      d.fx = [];
    }
    assert.ok(scares >= 1, 'something jumped out');
  }
});
