// What the villains do. Every attack is a function that spawns bodies (things on or over the deck) and zones (marked
// patches of deck), always with a telegraph and always with a way out. One big attack is in play at a time
// (`run.busy`), so two villains together are busier, never unfair.

import { BEAM_Y } from './course.ts';
import { BOSSES, type AttackId, type BossId } from './foes.ts';
import { clamp, damp, pick, range } from './math.ts';
import { DT, HIT, type Body, type Foe, type Run, type Zone } from './run.ts';

export const ATK = {
  /** Seconds of warning for things that appear on the deck in front of you. */
  warn: 1.35,
  iceLen: 300,
  /** How much of the deck the ice covers, from one rail. */
  iceWidth: 0.62,
  hole: { w: 6.2, l: 24 },
  slab: { hp: 95, closing: 62, hold: 0.95 },
  shockEvery: 1.15,
  dashEvery: 0.42,
  dashSpeed: 150,
  flip: 5.2,
  wellPull: 105,
  wellReach: 15,
  strikeR: 5.4,
  meteorR: 6.4,
  gust: 78,
  mirrorGap: 5.2,
  boltClosing: 68,
  beamHalf: 3.4,
  /** Longer than a beam's whole life, so stepping out of one never means stepping into the last. */
  beamEvery: 1.3,
} as const;

/** Where the player will be in t seconds if they carry on like this. */
const ahead = (run: Run, t: number) => run.s + Math.max(110, run.v) * t;

export function stepFoe(run: Run, f: Foe, dt: number) {
  f.t += dt;
  f.hitT = Math.max(0, f.hitT - dt);
  f.guard = Math.max(0, f.guard - dt);
  const half = run.track.halfAt(run.s) - 3;
  const oldX = f.x;
  if (f.state === 'dying') {
    // Knocked out of the sky: toward you, over your head and away behind.
    const long = f.boss ? 3.4 : 1.5;
    if (!f.boss) {
      f.d -= 46 * dt;
      f.y += (18 - f.t * 46) * dt;
      f.x += f.vx * dt * 0.5;
    }
    if (f.t > long) f.alive = false;
    return;
  }
  if (f.state === 'leave') {
    f.d += (60 + f.t * 160) * dt;
    f.y += (14 + f.t * 60) * dt;
    if (f.d > 620) f.alive = false;
    return;
  }
  const breathe = Math.sin(run.time * 0.7 + f.seed) * 7;
  if (f.state === 'enter') {
    f.d = damp(f.d, f.def.hold, f.boss ? 1.5 : 2.1, dt);
    f.y = damp(f.y, f.def.height, 1.8, dt);
    f.x = damp(f.x, f.tx, 1.8, dt);
    if (f.t > (f.boss ? 2.6 : 1.5)) {
      f.state = 'fight';
      f.t = 0;
    }
  } else {
    f.d = damp(f.d, f.def.hold + breathe - (run.v - 140) * 0.16, 2.2, dt);
    // Where they drift to: a new spot now and then, wherever suits the attack they're on.
    const every = f.boss ? 3.2 : f.id === 'sidekick' ? 2.1 : 1.5;
    if (Math.floor((f.t + f.seed) / every) !== Math.floor((f.t + f.seed - dt) / every)) {
      if (f.id === 'highrise') f.tx = (f.tx > 0 ? -1 : 1) * (half + 18);
      else if (f.id === 'sidekick') f.tx = clamp(f.tx + range(run.rand, -7, 7), -half, half);
      else f.tx = range(run.rand, -0.75, 0.75) * half;
      f.ty = f.def.height + range(run.rand, -1.5, 2.5) * (f.boss ? 1.2 : 1);
    }
    const bob = Math.sin(run.time * 2.1 + f.seed * 3) * 0.9;
    f.x = damp(f.x, f.tx, f.id === 'highrise' ? 1.6 : f.id === 'stutterstep' ? 5 : 2.4, dt);
    f.y = damp(f.y, f.ty + bob, 2.6, dt);
    if (f.t > f.def.stay) {
      f.state = 'leave';
      f.t = 0;
    }
  }
  f.vx = (f.x - oldX) / Math.max(dt, 1e-5);
  if (f.atkT > 0) {
    f.atkT -= dt;
    if (f.atkT <= 0) f.atk = '';
  }
  if (f.state !== 'fight' || run.state !== 'go' || run.wreckT > 0) return;
  f.next -= dt;
  if (f.next > 0) return;
  const heat = run.def.heat;
  const quick = 1 / (0.9 + heat * 0.07);
  if (f.id === 'sidekick') {
    f.next = f.def.every * quick * range(run.rand, 0.8, 1.3);
    if (run.s < run.track.length - 150) attack(run, f, 'shot');
    return;
  }
  if (run.time < run.busy || run.s > run.track.length - 330) return;
  const list = f.boss ? BOSSES[f.id as BossId].phases[f.phase].attacks : f.def.attacks;
  const every = f.boss ? BOSSES[f.id as BossId].phases[f.phase].every : f.def.every;
  let id = list[f.step % list.length];
  f.step++;
  // Rows of things across the deck could wall off one side of a fork: throw something instead.
  if (ROWS.has(id) && run.track.within(run.track.forks, ahead(run, 2), 260)) id = 'volley';
  attack(run, f, id);
  f.next = every * quick;
}

const ROWS = new Set<AttackId>(['mirrors', 'tentacles', 'ice', 'rip', 'wells', 'slam']);

export function attack(run: Run, f: Foe, id: AttackId) {
  f.atk = id;
  f.atkT = 1.1;
  const r = run.rand;
  const half = run.track.halfAt(run.s) - 1.5;
  const heat = run.def.heat;
  const late = f.boss ? f.phase : 0;
  const color = f.def.color;
  if (id !== 'shot') run.emit('attack', 0, 0, run.s + f.d, f.x, f.y, id);
  const busy = (t: number) => {
    run.busy = Math.max(run.busy, run.time + t);
  };
  switch (id) {
    case 'shot':
      bolt(run, f, run.x + run.vx * 0.25, 0);
      return;
    case 'volley': {
      // A fan with you in the middle: slip between two of them, or roll.
      const n = heat >= 3 || late ? 3 : 2;
      for (let i = -n; i <= n; i++) bolt(run, f, run.x + i * 7.4, Math.abs(i) * 0.05);
      busy(0.8);
      return;
    }
    case 'ice': {
      const side = run.x >= 0 ? 1 : -1;
      const s0 = ahead(run, 1.15);
      const z = run.spawnZone('ice');
      const w = half * 2 * ATK.iceWidth;
      if (z) {
        z.s0 = s0;
        z.s1 = s0 + ATK.iceLen;
        z.x0 = side > 0 ? half - w : -half;
        z.x1 = side > 0 ? half : -half + w;
        z.warn = 0.75;
        z.live = 4.5;
        z.dmg = 0;
        z.color = color;
      }
      const n = 4 + Math.floor(heat / 2);
      for (let i = 0; i < n; i++) {
        const b = run.spawnBody('shard');
        if (!b) break;
        b.s = s0 + 40 + (i * (ATK.iceLen - 50)) / n;
        b.x = side * (half - range(r, 2, w - 2.5));
        b.w = 2;
        b.h = 6;
        b.y = 4;
        b.l = 1.8;
        b.hp = 44;
        b.dmg = 20;
        b.arm = 0.85 + i * 0.07;
        b.life = 6;
      }
      busy(1.5);
      return;
    }
    case 'rip': {
      const x = clamp(run.x + range(r, -3, 3), -half + ATK.hole.w, half - ATK.hole.w);
      const s = ahead(run, ATK.warn);
      const z = run.spawnZone('hole');
      if (z) {
        z.s0 = s - ATK.hole.l;
        z.s1 = s + ATK.hole.l;
        z.x0 = x - ATK.hole.w;
        z.x1 = x + ATK.hole.w;
        z.warn = 0.85;
        z.live = 5;
        z.dmg = 18;
        z.color = color;
      }
      const b = run.spawnBody('slab');
      if (b) {
        b.s = s;
        b.x = x;
        b.y = 0;
        b.w = 4.6;
        b.h = 2.4;
        b.l = 3;
        b.hp = ATK.slab.hp;
        b.dmg = 26;
        b.arm = ATK.slab.hold;
        b.rel = true;
        b.vx = 0;
        b.life = 5;
        // Where it's pulled up to before he throws it (stepAttacks reads these until it's armed).
        b.vy = f.y + 7;
        b.vs = f.d;
      }
      run.emit('rip', 0, 0, s, x, 0);
      busy(1.7);
      return;
    }
    case 'dash': {
      const lanes = [-0.75, -0.25, 0.25, 0.75];
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        const t = lanes[i];
        lanes[i] = lanes[j];
        lanes[j] = t;
      }
      const n = late > 1 || heat >= 3 ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const x = lanes[i] * half;
        const when = 0.8 + i * ATK.dashEvery;
        const z = run.spawnZone('lane');
        if (z) {
          z.s0 = 0;
          z.s1 = 0;
          z.x0 = x - 3;
          z.x1 = x + 3;
          z.warn = when;
          z.live = 0.45;
          z.dmg = 0;
          z.color = color;
        }
        const b = run.spawnBody('clone');
        if (!b) break;
        b.s = run.s + f.d + 6;
        b.x = x;
        b.y = 2.2;
        b.w = 2;
        b.h = 2.6;
        b.l = 2;
        b.hp = 22;
        b.dmg = 20;
        b.arm = when;
        b.rel = true;
        b.vs = -ATK.dashSpeed;
        b.life = when + 2;
      }
      busy(0.8 + n * ATK.dashEvery);
      return;
    }
    case 'flip':
      run.flipT = ATK.flip + heat * 0.25;
      run.emit('flip');
      busy(1.1);
      return;
    case 'wells':
      for (let i = 0; i < (late ? 3 : 2); i++) {
        const b = run.spawnBody('well');
        if (!b) break;
        b.s = ahead(run, 1.65 + i * 0.85);
        b.x = (i % 2 ? -1 : 1) * Math.sign(run.x || 1) * range(r, 0.1, 0.62) * half;
        b.y = 3;
        b.w = 2.2;
        b.h = 2.8;
        b.l = 2.2;
        b.hp = 120;
        b.dmg = 18;
        b.arm = 0.9;
        b.life = 7;
      }
      busy(1.8);
      return;
    case 'strikes': {
      const n = 3 + Math.floor(heat / 2) + late;
      for (let i = 0; i < n; i++) {
        const z = run.spawnZone('strike');
        if (!z) break;
        const T = 1.05 + i * 0.42;
        const x = clamp(i % 2 ? range(r, -half, half) : run.x + run.vx * 0.2, -half + 3, half - 3);
        z.s0 = ahead(run, T) - 24;
        z.s1 = z.s0 + 48;
        z.x0 = x - ATK.strikeR;
        z.x1 = x + ATK.strikeR;
        z.warn = T;
        z.live = 0.3;
        z.dmg = 20;
        z.color = color;
      }
      busy(1.0 + n * 0.42);
      return;
    }
    case 'gust':
      run.gust = ATK.gust * pick(r, [-1, 1]);
      run.gustT = 2.6;
      busy(1.2);
      return;
    case 'mirrors': {
      const rows = heat >= 3 ? 3 : 2;
      let gx = clamp(run.x + pick(r, [-1, 1]) * range(r, 5, 9), -half * 0.7, half * 0.7);
      for (let k = 0; k < rows; k++) {
        const s = ahead(run, 1.75 + k * 1.15);
        row(half, gx, ATK.mirrorGap, 3.3, (x, w) => {
          const b = run.spawnBody('mirror');
          if (!b) return;
          b.s = s;
          b.x = x;
          b.y = 4;
          b.w = w;
          b.h = 4.2;
          b.l = 0.7;
          b.hp = 170;
          b.dmg = 20;
          b.arm = 0.7;
          b.life = 8;
        });
        gx = clamp(gx + pick(r, [-1, 1]) * range(r, 6, 10), -half * 0.7, half * 0.7);
      }
      busy(2.6);
      return;
    }
    case 'blink':
      run.emit('blink', 0, 0, run.s + f.d, f.x, f.y);
      f.x = f.tx = -Math.sign(f.x || 1) * range(r, 0.3, 0.8) * half;
      f.y = f.def.height + range(r, -3, 4);
      run.emit('blink', 1, 0, run.s + f.d, f.x, f.y);
      for (let i = -1; i <= 1; i++) bolt(run, f, run.x + i * 7.4, 0.25);
      busy(0.6);
      return;
    case 'slam': {
      const first = run.x >= 0 ? 1 : -1;
      const n = 1 + Math.min(1, late) + (heat >= 4 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const z = run.spawnZone('half');
        if (!z) break;
        const T = 1.4 + i * 0.95;
        const side = i % 2 ? -first : first;
        z.s0 = ahead(run, T) - 55;
        z.s1 = z.s0 + 110;
        z.x0 = side > 0 ? 1 : -half - 1.5;
        z.x1 = side > 0 ? half + 1.5 : -1;
        z.warn = T;
        z.live = 0.35;
        z.dmg = 26;
        z.color = color;
      }
      f.tx = first * (half + 14);
      busy(1.1 + n * 0.95);
      return;
    }
    case 'sweep': {
      const b = run.spawnBody('sweep');
      if (b) {
        b.s = run.s + f.d;
        b.x = 0;
        b.y = BEAM_Y + 4;
        b.w = half + 6;
        b.h = 4;
        b.l = 2;
        b.dmg = 26;
        b.arm = 1.0;
        b.rel = true;
        b.vs = -(56 + f.d * 0.35);
        b.life = 5;
      }
      busy(2.1);
      return;
    }
    case 'shock': {
      const n = late > 0 || heat >= 4 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const b = run.spawnBody('shock');
        if (!b) break;
        b.s = run.s + f.d;
        b.x = 0;
        b.y = 0;
        b.w = half + 4;
        b.h = 1.7;
        b.l = 1.6;
        b.dmg = 22;
        b.arm = 0.7 + i * ATK.shockEvery;
        b.rel = true;
        b.vs = -(56 + f.d * 0.35);
        b.life = 6;
      }
      busy(1.3 + n * ATK.shockEvery);
      return;
    }
    case 'cars':
    case 'moons': {
      const n = id === 'moons' ? 3 : 3 + late;
      for (let i = 0; i < n; i++) {
        const b = run.spawnBody(id === 'cars' ? 'car' : 'moon');
        if (!b) break;
        b.w = id === 'cars' ? 2.2 : 3.4;
        b.h = id === 'cars' ? 1.5 : 3.4;
        b.l = 3;
        b.hp = id === 'cars' ? 40 : 105;
        b.dmg = 22;
        b.arm = 0.75 + i * 0.55;
        b.rel = true;
        b.s = run.s + f.d;
        b.x = f.x;
        b.y = f.y;
        // Before the throw: which slot it hangs in round them.
        b.vs = f.d;
        b.vy = f.y + (id === 'moons' ? 4 : -2) + (i % 2) * 5;
        b.vx = f.x + (i - (n - 1) / 2) * 8;
        b.life = b.arm + 4;
      }
      busy(1.0 + n * 0.55);
      return;
    }
    case 'tentacles': {
      const rows = 2 + Math.min(1, late);
      let gx = clamp(run.x + pick(r, [-1, 1]) * range(r, 5, 9), -half * 0.7, half * 0.7);
      for (let k = 0; k < rows; k++) {
        const s = ahead(run, 1.6 + k * 1.1);
        row(half, gx, 5.6, 2.4, (x, w) => {
          const b = run.spawnBody('tentacle');
          if (!b) return;
          b.s = s + range(r, -5, 5);
          b.x = x;
          b.y = 6;
          b.w = w;
          b.h = 8;
          b.l = 2;
          b.hp = 0;
          b.dmg = 22;
          b.arm = 0.95 + k * 0.5;
          b.life = 7;
        });
        gx = clamp(gx + pick(r, [-1, 1]) * range(r, 6, 11), -half * 0.7, half * 0.7);
      }
      busy(2.6);
      return;
    }
    case 'beams': {
      // Columns of light down the road, one after another, each where you are when it's called.
      const n = 3 + late;
      for (let i = 0; i < n; i++) {
        const z = run.spawnZone('lane');
        if (!z) break;
        z.s0 = z.s1 = 0;
        // Placed when its turn comes (stepAttacks), so it always aims at where you are now.
        z.x0 = z.x1 = NaN;
        z.t = -i * ATK.beamEvery;
        z.warn = 0.95;
        z.live = 0.32;
        z.dmg = 24;
        z.color = color;
      }
      busy(1.2 + n * ATK.beamEvery);
      return;
    }
    case 'meteors': {
      const n = 5 + late;
      for (let i = 0; i < n; i++) {
        const z = run.spawnZone('strike');
        if (!z) break;
        const T = 1.3 + i * 0.52;
        const x = clamp(i % 2 === 0 ? run.x + run.vx * 0.1 : range(r, -half, half), -half + 3, half - 3);
        z.s0 = ahead(run, T) - 26;
        z.s1 = z.s0 + 52;
        z.x0 = x - ATK.meteorR + 1;
        z.x1 = x + ATK.meteorR - 1;
        z.warn = T;
        z.live = 0.35;
        z.dmg = 24;
        z.color = '#ff7a2a';
        const b = run.spawnBody('meteor');
        if (!b) continue;
        b.s = (z.s0 + z.s1) / 2;
        b.x = x;
        b.y = 90;
        b.arm = T;
        b.life = T + 0.05;
        b.dmg = 0;
        b.w = b.h = 0;
      }
      busy(1.2 + n * 0.52);
      return;
    }
  }
}

/** Fills a row across the deck with blocks no wider than `max`, leaving a gap of half width `gap` at gx. */
function row(half: number, gx: number, gap: number, max: number, put: (x: number, w: number) => void) {
  for (const side of [-1, 1]) {
    const from = gx + side * gap;
    const room = side > 0 ? half + 1 - from : from + half + 1;
    if (room < 1.6) continue;
    const n = Math.max(1, Math.min(3, Math.round(room / (max * 2.5))));
    for (let i = 0; i < n; i++) put(from + side * (room * (i + 0.5)) / n, Math.min(max, room / n / 2));
  }
}

function bolt(run: Run, f: Foe, x: number, late: number) {
  const b = run.spawnBolt(1);
  if (!b) return;
  const closing = ATK.boltClosing + run.def.heat * 5;
  b.d = f.d - 2;
  b.x = f.x;
  b.y = f.y - 0.5;
  b.vd = closing;
  const tof = b.d / closing;
  b.vx = (x - b.x) / tof;
  b.vy = (1.6 - b.y) / tof;
  b.dmg = HIT.bolt;
  b.color = f.def.color;
  b.t = -late;
  run.emit('foebolt', 0, 0, run.s + f.d, f.x, f.y, f.id);
}

export function stepAttacks(run: Run, dt: number) {
  for (const z of run.zones) if (z.alive) stepZone(run, z, dt);
  for (const b of run.bodies) if (b.alive) stepBody(run, b, dt);
}

function stepZone(run: Run, z: Zone, dt: number) {
  z.t += dt;
  if (z.kind === 'lane') {
    // Lanes travel with you.
    if (Number.isNaN(z.x0)) {
      if (z.t < 0) return;
      const half = run.track.halfAt(run.s) - 2;
      const x = clamp(run.x + run.vx * 0.12, -half + 2, half - 2);
      z.x0 = x - ATK.beamHalf;
      z.x1 = x + ATK.beamHalf;
    }
    z.s0 = run.s - 20;
    z.s1 = run.s + 420;
  }
  if (z.t > z.warn + z.live || z.s1 < run.s - 60) {
    z.alive = false;
    return;
  }
  if (z.t < z.warn) return;
  if (z.t - dt < z.warn && (z.kind === 'strike' || z.kind === 'half' || (z.kind === 'lane' && z.dmg > 0))) {
    run.emit(z.kind === 'half' ? 'quake' : 'strike', z.kind === 'lane' ? 1 : 0, 0, (z.s0 + z.s1) / 2, (z.x0 + z.x1) / 2, 0, z.color);
  }
  const on = run.s > z.s0 && run.s < z.s1 && run.x > z.x0 - 0.8 && run.x < z.x1 + 0.8;
  if (z.kind === 'ice') return;
  if (!on || z.hit || z.dmg <= 0) return;
  if (z.kind === 'hole') {
    if (run.y > 2.6 || run.x < z.x0 + 1.2 || run.x > z.x1 - 1.2) return;
    z.hit = true;
    if (run.overT > 0 || run.grace > 0) return;
    run.crash(z.dmg, 'hole', run.s, run.x);
    // The repulsors kick you back out.
    run.air = true;
    run.airT = 0;
    run.vy = 24;
    run.slamming = false;
    return;
  }
  z.hit = true;
  if (run.rollT > 0 && z.kind === 'strike') return;
  if (run.grace > 0) return;
  run.crash(z.dmg, z.kind, run.s, (z.x0 + z.x1) / 2);
}

/** On frozen deck? (Checked by the flight model once a step.) */
export function onIce(run: Run): boolean {
  if (run.air || run.overT > 0) return false;
  for (const z of run.zones) {
    if (z.alive && z.kind === 'ice' && z.t > z.warn && run.s > z.s0 && run.s < z.s1 && run.x > z.x0 && run.x < z.x1) return true;
  }
  return false;
}

function stepBody(run: Run, b: Body, dt: number) {
  const was = b.t;
  b.t += dt;
  const live = b.t >= b.arm;
  if (b.t > b.life || b.s < run.s - 40) {
    b.alive = false;
    return;
  }
  if (b.rel) {
    if (!live) {
      if (b.kind === 'slab' || b.kind === 'car' || b.kind === 'moon') {
        // Lifted up to hang by whoever is about to throw it (its v* fields hold that spot until then).
        const k = Math.min(1, b.t / Math.max(0.3, b.arm * 0.8));
        b.s = damp(b.s, run.s + b.vs, 3 + k * 6, dt);
        b.y = damp(b.y, b.vy, 5, dt);
        if (b.kind !== 'slab') b.x = damp(b.x, b.vx, 5, dt);
      } else b.s += run.v * dt;
      return;
    }
    if (was < b.arm) {
      // The throw: at where you are now.
      const d = Math.max(20, b.s - run.s);
      if (b.kind === 'slab' || b.kind === 'car' || b.kind === 'moon') {
        const closing = (b.kind === 'car' ? 20 : 0) + ATK.slab.closing + Math.max(0, d - 70) * 0.6;
        const tof = d / closing;
        const half = run.track.halfAt(run.s) - 3;
        const isle = run.track.island(run.s + run.v * tof);
        let x = clamp(run.x + run.vx * 0.2, -half, half);
        if (isle > 0 && Math.abs(x) < isle + 3) x = Math.sign(x || 1) * (isle + 5);
        b.vs = -closing;
        b.vx = (x - b.x) / tof;
        b.vy = ((b.kind === 'car' ? 1.6 : 2.2) - b.y) / tof;
        run.emit('boom', 0.25, 0, b.s, b.x, b.y, 'throw');
      } else if (b.kind === 'clone') run.emit('blink', 2, 0, b.s, b.x, b.y);
      else run.emit('quake', 1, 0, b.s, 0, 0, b.kind);
    }
    b.s += (run.v + b.vs) * dt;
    b.x += b.vx * dt;
    b.y = b.kind === 'slab' || b.kind === 'car' || b.kind === 'moon' ? Math.max(b.h * 0.6, b.y + b.vy * dt) : b.y;
  } else if (was < b.arm && live && (b.kind === 'shard' || b.kind === 'tentacle')) run.emit('spike', 0, 0, b.s, b.x, 0, b.kind);
  if (b.kind === 'meteor') {
    b.y = 90 * Math.max(0, 1 - b.t / b.arm);
    return;
  }
  if (!live) return;
  const ds = b.s - run.s;
  if (b.kind === 'well' && run.wreckT <= 0 && run.overT <= 0) {
    // Everything near it falls in.
    const dx = b.x - run.x;
    if (ds > -12 && ds < 90 && Math.abs(dx) < ATK.wellReach + 6) {
      const k = (1 - Math.abs(ds) / 90) * (1 - Math.abs(dx) / (ATK.wellReach + 6));
      run.vx += Math.sign(dx) * ATK.wellPull * k * dt;
    }
  }
  if (b.passed) return;
  const step = Math.abs(b.rel ? b.vs : run.v) * DT;
  if (ds > b.l + 2.6) return;
  const gapX = Math.abs(b.x - run.x) - b.w - 1.8;
  let gapY: number;
  if (b.kind === 'sweep') gapY = b.y - b.h - (run.y + (run.diving ? 0.4 : 0.7));
  else if (b.kind === 'shock') gapY = run.y - 0.7 - b.h;
  else gapY = Math.abs(b.y - run.y) - b.h - 0.6;
  if (gapX < 0 && gapY < 0) {
    b.passed = true;
    if (run.overT > 0) {
      b.hp = Math.max(b.hp, 1);
      run.hitBody(b, 1e6);
      return;
    }
    if (run.grace > 0) return;
    if (b.hp > 0 || b.kind === 'shard' || b.kind === 'mirror') {
      b.alive = false;
      run.emit('pop', 0, 0, b.s, b.x, b.y, b.kind);
    }
    run.crash(b.dmg, b.kind, b.s, b.x);
    return;
  }
  if (ds < -b.l - 2 - step) {
    b.passed = true;
    const near = Math.max(gapX, gapY);
    if (near < 2.4 && run.state === 'go') run.nearMiss(b.s, b.x);
  }
}
