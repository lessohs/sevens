// One leg of the endless road, generated from the run's seed and the leg's number: a long highway (five minutes and
// more at the wheel) that snakes over the hills to the leg's pit stop and on to the gate into the next leg, with the
// biome's scenery beside it and the apocalypse's mess on it (wrecks, fallen trees, boulders, potholes, mud,
// barricades to smash, barrels that blow). Halfway along, the leg's **trial**: a flooded lake to float across (if
// you found enough floaties), a rickety trestle over a gorge with a train behind you, or a canyon where the bridge is
// out (fly it, if you've built the wings, or crank the old bridge down by hand). At the pit stop: a shop you walk
// into, a driving range, a pond with a dock. The same seed and leg build the same map on every screen, so only the seed goes over the wire. Pure: no
// three.js.

import { BIOMES, checkpointOf, type Biome, type Checkpoint } from './checkpoints.ts';
import { BUS, RUN, fwdOf, rng, type Bus, type Drive, type Obstacle } from './rules.ts';
import { roadHeights, shapedFor, wildness } from './terrain.ts';

export interface RoadPoint {
  x: number;
  z: number;
  /** Heading of the road here (yaw, 0 faces -Z). */
  h: number;
  /** Distance along the road from the start (m). */
  s: number;
  /** The road's height here (m). */
  y: number;
  /** Town stretch (lamp posts, houses) rather than country. */
  town: boolean;
}

export interface Stop {
  /** Road index the checkpoint sits at, and where to park (on the road). */
  i: number;
  x: number;
  z: number;
  /** -1: the building's on the left of the road, 1: on the right. */
  side: number;
  /** The ground's height at the stop (it's flat there). */
  y: number;
  /** The building: centre, facing the road (yaw), size. */
  bx: number;
  bz: number;
  bh: number;
  w: number;
  d: number;
}

export type PropKind = 'tree' | 'pine' | 'dead' | 'house' | 'wreck' | 'barrel' | 'lamp' | 'hay' | 'fence' | 'grave' | 'pumpkin' | 'cactus' | 'shroom' | 'crystal' | 'rock' | 'reed';
export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  h: number;
  /** Size and colour variety, 0-1 (a wreck with `c` under `FIRE` is burning). */
  s: number;
  c: number;
  /** The road point it's beside (the world is built in stretches of road). */
  i: number;
}
/** Wrecks with `c` under this are on fire. */
export const FIRE = 0.4;

/**
 * Things on the road to drive through or shoot: scrap, a repair kit, a gas can, a stack of red barrels (shoot it or
 * ram it and it blows, taking every zombie round it), a barricade across the road (smash straight through it).
 */
export interface Pickup {
  id: number;
  /** ...and for the trials: a floatie (strap enough on and the bus floats) or a plane part (`n`: which one). */
  kind: 'scrap' | 'repair' | 'gas' | 'boom' | 'planks' | 'floatie' | 'part';
  x: number;
  z: number;
  /** The road point it's at, and which way it lies (a barricade spans the road). */
  i: number;
  h: number;
  /** A plane part's number (PARTS). */
  n?: number;
}

/** The plane parts you collect, one a leg, to bolt onto the bus: all three and it flies. */
export const PARTS = ['propeller', 'wings', 'tail'] as const;

/**
 * A leg's trial, the stretch of road from `i0` to `i1` that the autopilot won't touch:
 * - `water`: the road runs under a lake for a while; strap on `TRIAL.water.need` floaties and the bus floats (you can
 *   go anywhere on the lake); without them it won't go in. `y` is the water's surface.
 * - `rail`: a trestle over a gorge, barely wider than the bus, up and over the ridge. Drive off the edge and you
 *   fall (the boys winch the bus back up); a train comes up behind you once you're on it. `y` is unused.
 * - `gap`: the bridge over a canyon is out. A ramp at `i0`; with all the plane parts the bus flies over, without
 *   them it falls short. Or crank the old bridge down at the winch (`winch`). `y` is the lip's height.
 */
export type TrialKind = 'water' | 'rail' | 'gap';
export interface Trial {
  kind: TrialKind;
  i0: number;
  i1: number;
  y: number;
  /** The gap's winch (where you crank the bridge down). */
  winch: { x: number; z: number } | null;
}

export const TRIAL = {
  /** The lake: how long (road points), how deep the road runs under it, and how far it spreads each side (m). */
  water: { len: 34, under: 0.55, spread: 75, need: 6 },
  /** The trestle: how long (road points), how high it climbs over the ridge (m), how wide its deck is each side of
   *  the centre line (m), how deep the gorge is under it. */
  rail: { len: 76, hump: 36, half: 2.6, gorge: 26 },
  /** The canyon: the ramp's run-up (road points) and kick (m), the gap (road points), how much lower the far side
   *  is, and how deep the canyon. */
  gap: { ramp: 5, kick: 3.4, len: 11, drop: 3, deep: 60 },
  /** The autopilot hands back the wheel this many road points before a trial. */
  warn: 30,
} as const;

/** Which trial leg `leg` has: the lake, then the trestle, then the canyon; after that any, never twice running. */
export function trialKind(seed: number, leg: number): TrialKind {
  const order: TrialKind[] = ['water', 'rail', 'gap'];
  if (leg < 3) return order[leg];
  const prev = trialKind(seed, leg - 1);
  const r = rng(legSeed(seed, leg) ^ 0x7a1a1);
  const pick = order.filter((k) => k !== prev);
  return pick[Math.floor(r() * pick.length)];
}

/** Where on the road leg `leg`'s trial goes (a bit before halfway, never near the start or the stop). */
function trialSpan(seed: number, leg: number, steps: number) {
  const kind = trialKind(seed, leg);
  const r = rng(legSeed(seed, leg) ^ 0x3c3c3);
  const len = kind === 'water' ? TRIAL.water.len : kind === 'rail' ? TRIAL.rail.len : TRIAL.gap.len;
  const i0 = Math.round(steps * (0.38 + r() * 0.14));
  return { kind, i0, i1: i0 + len };
}

/** Is road point `i` in (or `pad` points either side of) the trial? */
export const inTrial = (t: Trial | null, i: number, pad = 0) => !!t && i >= t.i0 - pad && i <= t.i1 + pad;

/** The pit stop's things: walk up to one and use it. */
export interface Site {
  id: number;
  kind: 'shop' | 'tee' | 'slot' | 'rod' | 'keg';
  x: number;
  z: number;
}

/**
 * The road's hazards: a fallen tree across a lane (solid), a pile of boulders (solid), a pothole (a jolt that
 * hurts the bus and kills speed), a mud patch (drags and steals the steering's grip).
 */
export interface Hazard {
  kind: 'log' | 'rocks' | 'pothole' | 'mud';
  x: number;
  z: number;
  /** Which way it lies (yaw), and its size (m: the log's length, the rocks' spread, the hole's or mud's radius). */
  h: number;
  r: number;
  i: number;
}

export const HAZARD = {
  /** Chance per road point (past the start, clear of the stops). */
  chance: 0.07,
  /** Bus over a pothole: the speed it keeps, and the damage. */
  potholeKeep: 0.7,
  potholeDamage: 14,
} as const;

export interface Route {
  seed: number;
  leg: number;
  cp: Checkpoint;
  road: RoadPoint[];
  /** The leg's one stop: its checkpoint. */
  stop: Stop;
  /** The gate into the next leg, past the checkpoint (shut until the job's done). */
  gate: { i: number; x: number; z: number; h: number; y: number };
  sites: Site[];
  /** The pit stop's pond, to fish in. */
  pond: { x: number; z: number; r: number };
  /** The driving range: the mat (where you stand) and the way down the range (yaw). */
  range: { x: number; z: number; h: number };
  props: Prop[];
  obstacles: Obstacle[];
  /** What blocks the road at the gate while it's shut. */
  gateBars: Obstacle[];
  pickups: Pickup[];
  hazards: Hazard[];
  /** The leg's trial (see `Trial`). */
  trial: Trial;
  /** Box round everything (for the ground). */
  min: { x: number; z: number };
  max: { x: number; z: number };
}

export const ROAD = {
  /** Half the road's width (two lanes and a shoulder). */
  half: 5,
  step: 6,
  /** A leg's length to its pit stop (m): `legMin` plus `legPer` a leg (up to `legGrow` legs) plus up to `legVar`.
   *  Five minutes and more at the wheel. */
  legMin: 7000,
  legPer: 60,
  legGrow: 10,
  legVar: 1200,
  /** Tightest bend (m radius): a bus has to make it. */
  minRadius: 34,
  /** The road never turns further than this from straight down -Z, so it never crosses itself. */
  maxHeading: 1.2,
  /** Straight run-in before the checkpoint and after the start. */
  straight: 54,
  /** Keep scenery this far from the road's centre line. */
  clear: 9,
  /** The checkpoint's building: its distance from the road's centre, and the clear lot round it. */
  lot: 26,
  lotClear: 30,
  /** The gate is this far past the checkpoint, and the road runs on this far past the gate (m). */
  gate: 96,
  after: 48,
} as const;

/** The lot round the parking spot: flattened out to `flat` m (blending to the hills by `blend`). */
export const ARENA = { flat: 52, blend: 95, lumps: 0.22 } as const;

/** The pit stop's shop: you walk in through the door in its front (`door` m wide); its walls are `wall` m thick. */
export const SHOP = { w: 20, d: 13, door: 4.6, wall: 0.5 } as const;
/** The driving range runs this far from the mat, this wide each side, clear of scenery. */
export const RANGE = { long: 250, half: 24 } as const;

/** Each leg's own seed. */
export const legSeed = (seed: number, leg: number) => (seed ^ Math.imul(leg + 1, 0x85ebca6b)) >>> 0;

const hillsOf = (seed: number, biome: Biome) => {
  const hills = shapedFor(seed, BIOMES[biome].shape ?? 'rolling');
  const k = BIOMES[biome].hill;
  return (x: number, z: number) => hills(x, z) * k;
};

/** Builds leg `leg` of the run. */
export function makeRoute(seed: number, leg = 0): Route {
  const cp = checkpointOf(seed, leg);
  const ls = legSeed(seed, leg);
  const biome = BIOMES[cp.biome];
  const r = rng(ls);
  const road: RoadPoint[] = [{ x: 0, z: 0, h: 0, s: 0, y: 0, town: false }];
  let h = 0;
  let curve = 0;
  const maxTurn = ROAD.step / ROAD.minRadius;
  const len = ROAD.legMin + Math.min(leg, ROAD.legGrow) * ROAD.legPer + r() * ROAD.legVar;
  // The leg leans one way, then another.
  let lean = (r() - 0.5) * 1.5;
  const steps = Math.round(len / ROAD.step);
  const tail = Math.round((ROAD.gate + ROAD.after) / ROAD.step);
  const span = trialSpan(seed, leg, steps);
  for (let k = 1; k <= steps + tail; k++) {
    const s = k * ROAD.step;
    // Straight at the start, the stop and the canyon (you take off dead ahead); gentle over the trestle.
    const straight = s < ROAD.straight || s > len - ROAD.straight || (span.kind === 'gap' && k > span.i0 - 24 && k < span.i1 + 10);
    if (span.kind === 'rail' && k > span.i0 - 6 && k < span.i1 + 6) curve *= 0.9;
    if (k % 40 === 0) lean = Math.max(-0.8, Math.min(0.8, lean + (r() - 0.5) * 1.3));
    if (straight) curve *= 0.5;
    else {
      curve += (r() - 0.5) * 0.05 + (lean - h) * 0.012;
      curve = Math.max(-maxTurn, Math.min(maxTurn, curve));
    }
    h = Math.max(-ROAD.maxHeading, Math.min(ROAD.maxHeading, h + curve));
    const p = road[road.length - 1];
    road.push({ x: p.x - Math.sin(h) * ROAD.step, z: p.z - Math.cos(h) * ROAD.step, h, s, y: 0, town: r() < 0 || len - s < 150 * biome.town || (biome.town > 1.5 && s > 60) });
  }
  const stopI = steps;
  const gateI = steps + Math.round(ROAD.gate / ROAD.step);
  // Over the hills: the road follows them, smoothed and climbable, flat where you park.
  const hills = hillsOf(ls, cp.biome);
  const heights = roadHeights(road.map((p) => hills(p.x, p.z)), ROAD.step, [stopI]);
  const trial = shapeTrial(span, heights, road);
  road.forEach((p, i) => (p.y = heights[i]));

  const sp = road[stopI];
  const side = r() < 0.5 ? -1 : 1;
  const sr = { x: Math.cos(sp.h), z: -Math.sin(sp.h) };
  const stop: Stop = {
    i: stopI,
    x: sp.x,
    z: sp.z,
    side,
    y: sp.y,
    bx: sp.x + sr.x * side * ROAD.lot,
    bz: sp.z + sr.z * side * ROAD.lot,
    // Facing the road: the building's front (its -Z) points back at the road.
    bh: sp.h + (side > 0 ? Math.PI / 2 : -Math.PI / 2),
    w: 20,
    d: 13,
  };
  const gp = road[gateI];
  const gate = { i: gateI, x: gp.x, z: gp.z, h: gp.h, y: gp.y };
  const gr = { x: Math.cos(gp.h), z: -Math.sin(gp.h) };
  const gateBars: Obstacle[] = [-2, -1, 0, 1, 2].map((k) => ({ x: gp.x + gr.x * k * 2.6, z: gp.z + gr.z * k * 2.6, r: 1.5 }));

  const nearRoad = (x: number, z: number, from: number) => roadNear(road, x, z, from).d;
  const nearLot = (x: number, z: number) => Math.hypot(x - stop.bx, z - stop.bz) < ROAD.lotClear || Math.hypot(x - stop.x, z - stop.z) < ROAD.lotClear * 0.7;

  const obstacles: Obstacle[] = [];
  // The shop: four walls you can walk inside, with a door facing the road. `out` points away from the road, `along`
  // down it; the building's centre is `lot` m out.
  const out = { x: sr.x * side, z: sr.z * side };
  const along = { x: -Math.sin(sp.h), z: -Math.cos(sp.h) };
  const at = (o: number, a: number) => ({ x: stop.bx + out.x * o + along.x * a, z: stop.bz + out.z * o + along.z * a });
  const wall = (o0: number, a0: number, o1: number, a1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(o1 - o0, a1 - a0) / 0.8));
    for (let k = 0; k <= n; k++) obstacles.push({ ...at(o0 + ((o1 - o0) * k) / n, a0 + ((a1 - a0) * k) / n), r: 0.45 });
  };
  {
    const hd = SHOP.d / 2;
    const hw = SHOP.w / 2;
    wall(hd, -hw, hd, hw);
    wall(-hd, -hw, hd, -hw);
    wall(-hd, hw, hd, hw);
    wall(-hd, -hw, -hd, -SHOP.door / 2);
    wall(-hd, SHOP.door / 2, -hd, hw);
    // The counter across the back, and the shelves down the sides.
    wall(hd - 2.6, -4, hd - 2.6, 4);
    wall(-hd + 3, -hw + 1.4, hd - 4, -hw + 1.4);
    wall(-hd + 3, hw - 1.4, hd - 4, hw - 1.4);
    // The gate's posts.
    for (const k of [-1, 1]) obstacles.push({ x: gp.x + gr.x * k * (ROAD.half + 1.6), z: gp.z + gr.z * k * (ROAD.half + 1.6), r: 1.2 });
  }

  // The pit stop's things: the counter inside the shop, the slot machine by its door, the driving range's mat off
  // one end of it, the pond off the other with a dock to fish from, and (when it's under siege) the keg out front.
  const sites: Site[] = [];
  const site = (kind: Site['kind'], p: { x: number; z: number }) => sites.push({ id: sites.length, kind, ...p });
  site('shop', at(SHOP.d / 2 - 4.2, 0));
  site('slot', at(-SHOP.d / 2 + 1.6, -SHOP.w / 2 + 2.6));
  const mat = at(-SHOP.d / 2 + 2, SHOP.w / 2 + 9);
  const range = { ...mat, h: Math.atan2(-out.x, -out.z) };
  site('tee', mat);
  const pc = at(2, -SHOP.w / 2 - 21);
  const pond = { x: pc.x, z: pc.z, r: 11 + r() * 4 };
  site('rod', { x: pond.x - out.x * (pond.r - 1.2), z: pond.z - out.z * (pond.r - 1.2) });
  if (cp.job === 'boss') site('keg', at(-SHOP.d / 2 - 6, 0));
  for (const q of sites) if (q.kind === 'keg' || q.kind === 'tee') obstacles.push({ x: q.x, z: q.z, r: q.kind === 'keg' ? 1 : 0.4 });
  const nearSite = (x: number, z: number) => sites.some((q) => Math.hypot(q.x - x, q.z - z) < 4) || Math.hypot(x - pond.x, z - pond.z) < pond.r + 3;
  const onRange = (x: number, z: number) => {
    const dx = x - mat.x;
    const dz = z - mat.z;
    const t = dx * out.x + dz * out.z;
    return t > -6 && t < RANGE.long && Math.abs(dx * along.x + dz * along.z) < RANGE.half;
  };

  const props: Prop[] = [];
  // Nothing grows in the lake, the gorge or the canyon.
  const inSet = (x: number, z: number, i: number) => inTrial(trial, roadNear(road, x, z, i).i, trial.kind === 'water' ? 8 : 2);
  const place = (kind: PropKind, x: number, z: number, hh: number, i: number, clear: number) => {
    if (nearRoad(x, z, i) < clear || nearLot(x, z) || nearSite(x, z) || onRange(x, z) || (Math.abs(i - trial.i0) < trial.i1 - trial.i0 + 40 && inSet(x, z, i))) return false;
    props.push({ kind, x, z, h: hh, s: r(), c: r(), i });
    return true;
  };
  // What grows here.
  const flora: Record<Biome, readonly [PropKind, number][]> = {
    pines: [['pine', 0.35], ['dead', 0.35], ['tree', 0.3]],
    swamp: [['dead', 0.45], ['reed', 0.4], ['tree', 0.15]],
    desert: [['cactus', 0.55], ['rock', 0.35], ['dead', 0.1]],
    snow: [['pine', 0.75], ['rock', 0.15], ['dead', 0.1]],
    shroom: [['shroom', 0.6], ['tree', 0.2], ['dead', 0.2]],
    ember: [['dead', 0.8], ['rock', 0.2]],
    neon: [['dead', 0.5], ['tree', 0.5]],
    grave: [['dead', 0.55], ['pine', 0.25], ['rock', 0.2]],
    crystal: [['crystal', 0.5], ['rock', 0.4], ['dead', 0.1]],
    coast: [['reed', 0.4], ['dead', 0.25], ['rock', 0.2], ['tree', 0.15]],
    farm: [['hay', 0.4], ['fence', 0.3], ['tree', 0.2], ['dead', 0.1]],
    canyon: [['rock', 0.7], ['cactus', 0.2], ['dead', 0.1]],
    patch: [['pumpkin', 0.5], ['dead', 0.25], ['tree', 0.25]],
  };
  const grow = (): PropKind => {
    let roll = r();
    for (const [k, w] of flora[cp.biome]) if ((roll -= w) < 0) return k;
    return flora[cp.biome][0][0];
  };
  const solid: Partial<Record<PropKind, number>> = { tree: 0.55, pine: 0.55, dead: 0.5, cactus: 0.5, shroom: 0.6, crystal: 0.9, rock: 1.1, wreck: 1.2 };
  for (let i = 3; i < road.length; i += 2) {
    const p = road[i];
    const right = { x: Math.cos(p.h), z: -Math.sin(p.h) };
    const at = (sd: number, off: number, along = 0) => ({
      x: p.x + right.x * sd * off - Math.sin(p.h) * along,
      z: p.z + right.z * sd * off - Math.cos(p.h) * along,
    });
    for (const sd of [-1, 1]) {
      if (p.town) {
        if (r() < 0.22) {
          const q = at(sd, 17 + r() * 8);
          if (place('house', q.x, q.z, p.h + (sd > 0 ? Math.PI / 2 : -Math.PI / 2), i, 13)) {
            const f = props[props.length - 1];
            // Houses are two circles along their width.
            const a = { x: Math.cos(f.h), z: -Math.sin(f.h) };
            obstacles.push({ x: f.x + a.x * 2.4, z: f.z + a.z * 2.4, r: 3.4 }, { x: f.x - a.x * 2.4, z: f.z - a.z * 2.4, r: 3.4 });
          }
        }
        if (i % 6 === 3 && r() < 0.7) {
          const q = at(sd, ROAD.half + 1.4);
          if (place('lamp', q.x, q.z, p.h, i, ROAD.half + 1)) obstacles.push({ x: q.x, z: q.z, r: 0.25 });
        }
        // Jack-o'-lanterns on the verges: it's homecoming, it's nearly Halloween, the world has ended.
        if (r() < 0.12) {
          const q = at(sd, ROAD.half + 2 + r() * 4, (r() - 0.5) * 6);
          place('pumpkin', q.x, q.z, r() * 6.28, i, ROAD.half + 1.5);
        }
      }
      if (!p.town || biome.town < 1.5) {
        // Country: the biome's woods in clumps, the odd hay bale, fence run and graveyard.
        const roll = r();
        const n = roll < 0.35 * biome.woods ? 3 : roll < 0.6 * biome.woods ? 1 : 0;
        for (let k = 0; k < n; k++) {
          const q = at(sd, ROAD.clear + 2 + r() * 44, (r() - 0.5) * 10);
          const kind = grow();
          if (place(kind, q.x, q.z, r() * 6.28, i, ROAD.clear) && solid[kind]) obstacles.push({ x: q.x, z: q.z, r: solid[kind]! });
        }
        if (r() < (cp.biome === 'grave' ? 0.12 : 0.02)) {
          // A little graveyard: rows of headstones set back from the road.
          const base = ROAD.clear + 4 + r() * 10;
          for (let row = 0; row < 3; row++)
            for (let col = 0; col < 4; col++) {
              const q = at(sd, base + row * 2.6, (col - 1.5) * 2.2);
              if (place('grave', q.x, q.z, p.h + (r() - 0.5) * 0.3, i, ROAD.clear)) obstacles.push({ x: q.x, z: q.z, r: 0.45 });
            }
        }
        if (cp.biome === 'pines' && r() < 0.05) {
          const q = at(sd, ROAD.clear + 4 + r() * 20);
          if (place('hay', q.x, q.z, r() * 6.28, i, ROAD.clear)) obstacles.push({ x: q.x, z: q.z, r: 1 });
        }
        if (r() < 0.05) {
          const q = at(sd, ROAD.half + 3);
          place('fence', q.x, q.z, p.h, i, ROAD.half + 2);
        }
      }
    }
    // The apocalypse's litter: wrecked cars on the shoulder (or right in the lane), burning barrels.
    const clearOfStop = Math.abs(sp.s - p.s) > 40 && Math.abs(gp.s - p.s) > 14 && !inTrial(trial, i, 24);
    if (p.s > 80 && clearOfStop && r() < (cp.biome === 'neon' ? 0.09 : 0.045)) {
      const sd = r() < 0.5 ? -1 : 1;
      const q = at(sd, 1.5 + r() * 4);
      if (!nearLot(q.x, q.z)) {
        props.push({ kind: 'wreck', x: q.x, z: q.z, h: p.h + (r() - 0.5) * 1.6, s: r(), c: r(), i });
        obstacles.push({ x: q.x, z: q.z, r: 1.7 });
      }
    }
    if (r() < 0.03) {
      const sd = r() < 0.5 ? -1 : 1;
      const q = at(sd, ROAD.half + 1.5 + r() * 3);
      if (place('barrel', q.x, q.z, 0, i, ROAD.half + 1)) obstacles.push({ x: q.x, z: q.z, r: 0.45 });
    }
  }
  // The lot's own scenery: a ring of the biome's growth round its edge.
  for (let k = 0; k < 46; k++) {
    const a = r() * Math.PI * 2;
    const d = 56 + r() * 30;
    const x = stop.x + Math.cos(a) * d;
    const z = stop.z + Math.sin(a) * d;
    const kind = grow();
    if (place(kind, x, z, r() * 6.28, stopI, ROAD.clear) && (solid[kind] || kind === 'barrel')) obstacles.push({ x, z, r: solid[kind] ?? 0.45 });
  }

  const pickups: Pickup[] = [];
  const hazards: Hazard[] = [];
  const wrecks = props.filter((q) => q.kind === 'wreck');
  // The road gets meaner and the pickings thinner the further you go.
  const loot = Math.max(0.25, 0.6 - leg * 0.025);
  const mess = HAZARD.chance * 3 * Math.min(1.8, 1 + leg * 0.06);
  for (let i = 12; i < road.length - 6; i++) {
    const p = road[i];
    if (Math.abs(sp.s - p.s) < 30 || Math.abs(gp.s - p.s) < 20 || inTrial(trial, i, 24)) continue;
    const right = { x: Math.cos(p.h), z: -Math.sin(p.h) };
    if (i % 9 === 0 && r() < loot) {
      const off = (r() - 0.5) * 2 * (ROAD.half - 0.5);
      const roll = r();
      const kind = roll < 0.3 ? 'gas' : roll < 0.74 ? 'scrap' : 'repair';
      pickups.push({ id: pickups.length, kind, x: p.x + right.x * off, z: p.z + right.z * off, i, h: p.h });
    } else if (i % 9 === 4 && p.s > 150 && r() < 0.16) {
      // A stack of red barrels in a lane: shoot it as the horde runs past, or plough into it with them hanging on.
      const off = (r() < 0.5 ? -1 : 1) * (1.2 + r() * 2.4);
      pickups.push({ id: pickups.length, kind: 'boom', x: p.x + right.x * off, z: p.z + right.z * off, i, h: p.h });
    } else if (i % 9 === 7 && p.s > 300 && r() < 0.07) {
      // Somebody's last stand: a barricade right across the road. Floor it.
      pickups.push({ id: pickups.length, kind: 'planks', x: p.x, z: p.z, i, h: p.h });
    }
    // The mess on the road: never two in a row, never by the checkpoint or the start.
    if (p.s < 90 || i % 3 !== 0 || hazards.slice(-3).some((hz) => Math.hypot(hz.x - p.x, hz.z - p.z) < 40) || Math.abs(sp.s - p.s) < 50) continue;
    // Never beside a wreck: there's always a lane to get by.
    if (wrecks.some((w) => Math.abs(w.x - p.x) < 25 && Math.abs(w.z - p.z) < 25)) continue;
    if (r() > mess) continue;
    const roll = r();
    const lane = r() < 0.5 ? -1 : 1;
    if (roll < 0.25) {
      // A fallen tree across one lane, root end off the shoulder: go round it on the other side.
      const l = 5.5;
      const cx = p.x + right.x * lane * (ROAD.half - l / 2 + 1.2);
      const cz = p.z + right.z * lane * (ROAD.half - l / 2 + 1.2);
      hazards.push({ kind: 'log', x: cx, z: cz, h: p.h + Math.PI / 2 + (r() - 0.5) * 0.3, r: l, i });
      for (let k = -2; k <= 2; k++) obstacles.push({ x: cx + right.x * k * 1.1, z: cz + right.z * k * 1.1, r: 0.55 });
    } else if (roll < 0.45) {
      const cx = p.x + right.x * lane * 2.6;
      const cz = p.z + right.z * lane * 2.6;
      hazards.push({ kind: 'rocks', x: cx, z: cz, h: r() * 6.28, r: 1.6, i });
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        obstacles.push({ x: cx + Math.cos(a) * 1.1, z: cz + Math.sin(a) * 1.1, r: 0.9 });
      }
    } else if (roll < 0.75) {
      const off = (r() - 0.5) * 2 * (ROAD.half - 1.5);
      hazards.push({ kind: 'pothole', x: p.x + right.x * off, z: p.z + right.z * off, h: r() * 6.28, r: 1.1 + r() * 0.5, i });
    } else hazards.push({ kind: 'mud', x: p.x, z: p.z, h: p.h, r: 6 + r() * 4, i });
  }

  trialThings(trial, road, pickups, obstacles, leg, r);

  const xs = road.map((p) => p.x);
  const zs = road.map((p) => p.z);
  const pad = 170;
  return {
    seed,
    leg,
    cp,
    road,
    stop,
    gate,
    pond,
    range,
    sites,
    props,
    obstacles,
    gateBars,
    pickups,
    hazards,
    trial,
    min: { x: Math.min(...xs) - pad, z: Math.min(...zs) - pad },
    max: { x: Math.max(...xs) + pad, z: Math.max(...zs) + pad },
  };
}

/** Bends the road's heights to the trial: down to the lake, up and over the ridge, a ramp at the canyon. */
function shapeTrial(span: { kind: TrialKind; i0: number; i1: number }, y: number[], road: readonly RoadPoint[]): Trial {
  const { kind, i0, i1 } = span;
  const n = y.length;
  const at = (i: number) => y[Math.max(0, Math.min(n - 1, i))];
  if (kind === 'water') {
    // Down to the lake's level (a little under the lowest point round it) and back up the far side.
    let low = Infinity;
    for (let i = i0 - 8; i <= i1 + 8; i++) low = Math.min(low, at(i));
    const level = low - 1.2;
    const blend = 14;
    for (let i = i0 - blend; i <= i1 + blend; i++) {
      if (i < 0 || i >= n) continue;
      const t = i < i0 ? (i0 - i) / blend : i > i1 ? (i - i1) / blend : 0;
      y[i] = level + (y[i] - level) * smooth(t);
    }
    return { kind, i0, i1, y: level + TRIAL.water.under, winch: null };
  }
  if (kind === 'rail') {
    // Up and over the ridge on the trestle.
    const a = at(i0);
    const b = at(i1);
    for (let i = i0; i <= i1; i++) {
      const u = (i - i0) / (i1 - i0);
      y[i] = a + (b - a) * u + TRIAL.rail.hump * Math.sin(Math.PI * u);
    }
    return { kind, i0, i1, y: 0, winch: null };
  }
  // The canyon: a ramp up to the lip, the far side a little lower.
  const g = TRIAL.gap;
  const lip = at(i0 - g.ramp);
  for (let i = i0 - g.ramp; i <= i0; i++) y[i] = lip + g.kick * smooth((i - (i0 - g.ramp)) / g.ramp);
  const far = lip - g.drop;
  for (let i = i0 + 1; i <= Math.min(n - 1, i1 + 12); i++) {
    const t = Math.min(1, (i - i1) / 12);
    y[i] = i <= i1 ? lip + g.kick + (far - lip - g.kick) * ((i - i0) / (i1 - i0)) : far + (y[i] - far) * smooth(t);
  }
  const p = road[i0 - 7];
  const right = { x: Math.cos(p.h), z: -Math.sin(p.h) };
  return { kind, i0, i1, y: lip + g.kick, winch: { x: p.x + right.x * (ROAD.half + 7), z: p.z + right.z * (ROAD.half + 7) } };
}

/** What a trial puts by the road: floaties before the lake, a plane part somewhere on every leg, the winch's post. */
function trialThings(t: Trial, road: readonly RoadPoint[], pickups: Pickup[], obstacles: Obstacle[], leg: number, r: () => number) {
  const put = (kind: Pickup['kind'], i: number, off: number, n?: number) => {
    const p = road[Math.max(1, Math.min(road.length - 1, i))];
    pickups.push({ id: pickups.length, kind, x: p.x + Math.cos(p.h) * off, z: p.z - Math.sin(p.h) * off, i, h: p.h, ...(n === undefined ? {} : { n }) });
  };
  const side = () => (r() < 0.5 ? -1 : 1);
  if (t.kind === 'water') {
    // Some on the road, some off it in the scenery (worth the detour), and a few spares round the shore.
    for (let k = 0; k < 4; k++) put('floatie', t.i0 - 30 - k * 28 - Math.floor(r() * 8), (r() - 0.5) * 2 * (ROAD.half - 1.2));
    for (let k = 0; k < 4; k++) put('floatie', t.i0 - 40 - k * 31, side() * (16 + r() * 18));
    for (let k = 0; k < 3; k++) put('floatie', t.i0 - 6 - k * 4, side() * (14 + r() * 12));
  }
  // One plane part on every leg (its number comes round in turn), off the road in the scenery: before the canyon.
  const before = t.kind === 'gap' ? t.i0 - 50 - Math.floor(r() * 120) : Math.round(road.length * (0.2 + r() * 0.15));
  put('part', before, side() * (22 + r() * 16), leg % PARTS.length);
  if (t.winch) obstacles.push({ x: t.winch.x, z: t.winch.z, r: 0.7 });
}

/**
 * The nearest point on the road to (x, z): the segment index, the distance, how far along the road it is, and the
 * road's height there. Without a hint it starts from the road point level with z (the road always heads on down -Z).
 */
export function roadNear(road: readonly RoadPoint[], x: number, z: number, hint = -1, span = 40) {
  if (hint < 0) {
    let a = 0;
    let b = road.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (road[m].z > z) a = m;
      else b = m;
    }
    hint = a;
  }
  const lo = Math.max(0, hint - span);
  const hi = Math.min(road.length - 1, hint + span);
  let best = { i: 0, d: Infinity, s: 0, y: 0 };
  for (let i = lo; i < hi; i++) {
    const a = road[i];
    const b = road[i + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const l2 = ex * ex + ez * ez;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
    const d = Math.hypot(x - (a.x + ex * t), z - (a.z + ez * t));
    if (d < best.d) best = { i, d, s: a.s + (b.s - a.s) * t, y: a.y + (b.y - a.y) * t };
  }
  return best;
}

const hillCache = new WeakMap<Route, (x: number, z: number) => number>();

/**
 * The ground's height at (x, z): the road's height on and by the road, the wild hills further out, and round the
 * checkpoint an arena flattened most of the way to the parking spot's height (you walk about there).
 */
export function groundAt(route: Route, x: number, z: number, hint = -1, deck = true) {
  return groundNear(route, x, z, roadNear(route.road, x, z, hint), deck);
}

/**
 * `groundAt`, with the nearest point on the road already found (the world's ground tiles find it cheaply). With
 * `deck` false it's the land itself, under the trestle and across the canyon (for drawing the ground).
 */
export function groundNear(route: Route, x: number, z: number, near: { d: number; y: number; i: number }, deck = true) {
  let hills = hillCache.get(route);
  if (!hills) {
    hills = hillsOf(legSeed(route.seed, route.leg), route.cp.biome);
    hillCache.set(route, hills);
  }
  const s = route.stop;
  const d = Math.hypot(x - s.x, z - s.z);
  const t = Math.max(0, Math.min(1, (d - ARENA.flat) / (ARENA.blend - ARENA.flat)));
  const lumps = ARENA.lumps + (1 - ARENA.lumps) * t * t * (3 - 2 * t);
  let y = near.y + (hills(x, z) - near.y) * wildness(near.d) * lumps;
  const t0 = route.trial;
  if (t0 && near.i >= t0.i0 - 24 && near.i <= t0.i1 + 24) return trialGround(route, x, z, near, y, hills, deck);
  if (d > ARENA.blend + 60) return y;
  // The shop stands on a level pad.
  const dx = x - s.bx;
  const dz = z - s.bz;
  const u = Math.abs(dx * Math.cos(s.bh) - dz * Math.sin(s.bh)) - SHOP.w / 2 - 2;
  const v = Math.abs(-dx * Math.sin(s.bh) - dz * Math.cos(s.bh)) - SHOP.d / 2 - 2;
  const pad = 1 - smooth(Math.max(u, v) / 14);
  y += (s.y - y) * pad;
  // The pond: a basin under the water, its banks easing out to the lot.
  const p = route.pond;
  const dp = Math.hypot(x - p.x, z - p.z);
  const water = s.y - 0.3;
  if (dp < p.r) return water - 0.15 - 1.6 * (1 - (dp / p.r) ** 2);
  if (dp < p.r + 12) y += (water + 0.12 - y) * (1 - smooth((dp - p.r) / 12));
  return y;
}

/** The land round a trial: the lake's bed, the gorge under the trestle with peaks either side, the canyon. */
function trialGround(route: Route, x: number, z: number, near: { d: number; y: number; i: number }, y: number, hills: (x: number, z: number) => number, deck: boolean) {
  const t = route.trial;
  const road = route.road;
  const u = (near.i - t.i0) / (t.i1 - t.i0);
  if (t.kind === 'water') {
    // The lake spreads widest in the middle, and its bed shelves down from the banks.
    const reach = TRIAL.water.spread * Math.sin(Math.PI * Math.max(0, Math.min(1, (u + 0.18) / 1.36))) ** 0.7;
    if (reach <= 0) return y;
    if (near.d < ROAD.half) return y;
    const bed = t.y - 1.2 - 4 * smooth((near.d - ROAD.half) / 25);
    const k = 1 - smooth((near.d - reach) / 26);
    return Math.min(y, y + (bed - y) * k);
  }
  if (t.kind === 'rail') {
    // A ridge with the trestle along its crest: the gorge drops away either side, peaks rise behind it.
    if (deck && near.d <= TRIAL.rail.half && u >= 0 && u <= 1) return near.y;
    const w = smooth(u / 0.08) * smooth((1 - u) / 0.08);
    if (w <= 0) return y;
    const a = road[t.i0].y;
    const b = road[t.i1].y;
    const line = a + (b - a) * Math.max(0, Math.min(1, u));
    const floor = line - TRIAL.rail.gorge - 10 * Math.sin(Math.PI * Math.max(0, Math.min(1, u)));
    const peaks = hills(x, z) + 60 * Math.sin(Math.PI * Math.max(0, Math.min(1, u))) * (0.65 + 0.35 * Math.sin(x * 0.011 + z * 0.013));
    const land = floor + (peaks - floor) * smooth((near.d - 40) / 120);
    return y + (land - y) * w;
  }
  // The canyon: sheer walls across the road between the lip and the far side.
  if (near.i < t.i0 || near.i >= t.i1 || near.d > 260) return y;
  const p = road[near.i];
  const q = road[near.i + 1];
  // How far into the gap (m) along the road, from either wall.
  const along = (x - p.x) * -Math.sin(p.h) + (z - p.z) * -Math.cos(p.h) + p.s - road[t.i0].s;
  const span = road[t.i1].s - road[t.i0].s;
  void q;
  const edge = Math.min(along, span - along);
  if (edge < 0) return y;
  const floor = t.y - TRIAL.gap.deep - 6 * Math.sin(x * 0.05) * Math.cos(z * 0.04);
  return y + (floor - y) * smooth(edge / 3);
}

const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** Which hazard (if any) a point is in: potholes and mud only (logs and rocks are solid obstacles). */
export function hazardAt(route: Route, x: number, z: number) {
  for (const h of route.hazards) {
    if (h.kind !== 'pothole' && h.kind !== 'mud') continue;
    if (Math.abs(h.x - x) < h.r && Math.abs(h.z - z) < h.r && Math.hypot(h.x - x, h.z - z) < h.r) return h;
  }
  return null;
}

/** Rough metres left to the checkpoint from road distance `s`. */
export const toGo = (route: Route, s: number) => Math.max(0, route.road[route.stop.i].s - s);

/** Is a point close enough to the checkpoint to count as parked there? */
export const atStop = (stop: Stop, x: number, z: number) => Math.hypot(x - stop.x, z - stop.z) < RUN.parkRadius;

/** What the bus can run into right now: the scenery, and the gate's bars while it's shut. */
export const solids = (route: Route, open: boolean) => (open ? route.obstacles : [...route.obstacles, ...route.gateBars]);

/** Obstacles in buckets this big (m), so the bus and everyone on foot only test what's round them on a long leg. */
const BUCKET = 32;
const buckets = new WeakMap<readonly Obstacle[], Map<number, Obstacle[]>>();
const keyOf = (ix: number, iz: number) => (ix + 40000) * 80000 + (iz + 40000);

/** The obstacles in `list` within about `reach` m of (x, z) (a superset: callers still test the distance). */
export function nearby(list: readonly Obstacle[], x: number, z: number, reach = 16): Obstacle[] {
  let map = buckets.get(list);
  if (!map) {
    map = new Map();
    for (const o of list) {
      const k = keyOf(Math.floor(o.x / BUCKET), Math.floor(o.z / BUCKET));
      const b = map.get(k);
      if (b) b.push(o);
      else map.set(k, [o]);
    }
    buckets.set(list, map);
  }
  const out: Obstacle[] = [];
  const x0 = Math.floor((x - reach) / BUCKET);
  const x1 = Math.floor((x + reach) / BUCKET);
  const z0 = Math.floor((z - reach) / BUCKET);
  const z1 = Math.floor((z + reach) / BUCKET);
  for (let ix = x0; ix <= x1; ix++)
    for (let iz = z0; iz <= z1; iz++) {
      const b = map.get(keyOf(ix, iz));
      if (b) for (const o of b) out.push(o);
    }
  return out;
}

/**
 * The autopilot: follows the road at a cruise, eases off for the bends, picks a lane round whatever's blocking the
 * road ahead (wrecks, trees, boulders), and with `park` set, pulls up at the pit stop. It drives the bus while
 * everyone aboard shoots. Pure: the same pose gives the same pedals on every screen.
 */
export const AUTO = { cruise: 23, look: 4, hold: 0.22, bend: 0.8, ease: 2.6, lanes: [0, -2.7, 2.7], scan: 46 } as const;

export function autopilot(b: Bus, route: Pick<Route, 'road' | 'stop'>, hint: number, obstacles: readonly Obstacle[] = [], park = false, cruise: number = AUTO.cruise): Drive {
  const road = route.road;
  const near = roadNear(road, b.x, b.z, hint);
  const here = road[near.i];
  // What's in the road ahead, as (metres ahead, metres right of the centre line).
  const blocks: { a: number; l: number; r: number }[] = [];
  const mid = road[Math.min(road.length - 1, near.i + 4)];
  for (const o of nearby(obstacles, mid.x, mid.z, AUTO.scan)) {
    const q = roadNear(road, o.x, o.z, near.i);
    const ahead = road[q.i].s - near.s;
    if (ahead < -BUS.length / 2 - 1 || ahead > AUTO.scan || q.d > ROAD.half + 2.5) continue;
    const p = road[q.i];
    blocks.push({ a: ahead, l: (o.x - p.x) * Math.cos(p.h) - (o.z - p.z) * Math.sin(p.h), r: o.r });
  }
  // The lane with the most room (the middle, when they're all clear).
  let lane = 0;
  let best = -Infinity;
  for (const off of AUTO.lanes) {
    let room = 99;
    // The nearer it is, the more it matters (what's far off gets dodged when it's nearer).
    for (const k of blocks) room = Math.min(room, Math.abs(k.l - off) - k.r - BUS.hullR + Math.max(0, k.a) * 0.1);
    const score = Math.min(room, 3) - Math.abs(off) * 0.05;
    if (score > best) {
      best = score;
      lane = off;
    }
  }
  const ahead = road[Math.min(road.length - 1, near.i + AUTO.look)];
  const tx = ahead.x + Math.cos(ahead.h) * lane;
  const tz = ahead.z - Math.sin(ahead.h) * lane;
  const f = fwdOf(b.h);
  const dx = tx - b.x;
  const dz = tz - b.z;
  const cross = f.x * dz - f.z * dx;
  // Chase the point ahead, and pull across to the lane (pursuit alone cuts the corners).
  const off = (b.x - here.x) * Math.cos(here.h) - (b.z - here.z) * Math.sin(here.h);
  const steer = Math.max(-1, Math.min(1, (cross / Math.max(4, Math.hypot(dx, dz))) * 4 + (lane - off) * AUTO.hold));
  // Slower into a bend, and to a stop at the pit stop.
  const far = road[Math.min(road.length - 1, near.i + 9)];
  let bend = Math.abs(far.h - here.h);
  if (best < 0.4) bend += 0.25;
  let want = cruise * (1 - Math.min(0.5, bend * AUTO.bend));
  if (park) {
    const left = road[route.stop.i].s - near.s;
    want = Math.min(want, left < 0.5 ? 0 : Math.sqrt(2 * AUTO.ease * left));
  }
  return { throttle: b.v < want ? 1 : 0, brake: b.v > want + 1.5 ? (want < 0.5 ? 1 : 0.5) : 0, steer, handbrake: false };
}
