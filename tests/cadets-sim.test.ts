// CADETS in the air, with nobody watching: the flight model's limits, that every attack can be beaten, that the
// autopilot can finish every track, and that the medal times sit where they should against it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/games/cadets/core/bot.ts';
import { loadout, NO_LEVELS, type Loadout } from '../src/games/cadets/core/craft.ts';
import { BOSSES, FOES, foeDef, type AnyFoe, type AttackId } from '../src/games/cadets/core/foes.ts';
import { rng } from '../src/games/cadets/core/math.ts';
import { attack } from '../src/games/cadets/core/attacks.ts';
import { COMBO, DT, FLY, newInput, Run } from '../src/games/cadets/core/run.ts';
import { Track } from '../src/games/cadets/core/track.ts';
import { survivalStage, trackById, TRACKS } from '../src/games/cadets/core/tracks.ts';

const KIT: Loadout = loadout('kestrel', 'pulse', 'none', NO_LEVELS);
const OPEN = trackById('skyline')!;
const airborne = (def = OPEN, kit = KIT) => {
  const r = new Run(def, kit, 'race');
  r.state = 'go';
  r.v = 140;
  return r;
};
/** An empty straight to test things on. */
const empty = () => {
  const def = { ...OPEN, fights: [], boss: undefined, segs: [{ len: 9000 }] };
  const r = new Run(def, KIT, 'race');
  r.load(def, new Track(def.segs), []);
  r.state = 'go';
  r.v = 140;
  return r;
};
const fly = (r: Run, skill: number, until = 400) => {
  const i = newInput();
  for (let t = 0; t < until && !(r.state === 'finish' && r.endT > 0.1); t += DT) {
    bot(r, i, skill);
    r.step(DT, i);
  }
  return r;
};

test('the start rolls up to the line exactly on GO', () => {
  const r = new Run(OPEN, KIT, 'race');
  const i = newInput();
  let last = -Infinity;
  while (r.state === 'intro') {
    r.step(DT, i);
    assert.ok(r.s >= last - 1e-6 && r.s <= 0.001);
    last = r.s;
  }
  assert.equal(r.state, 'go');
  assert.equal(r.clock, 0);
});

test('whatever you press, it stays on the road and in the numbers', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const q = rng(seed);
    const def = TRACKS[seed % TRACKS.length];
    const r = new Run(def, loadout('sovereign', (['pulse', 'scatter', 'lance'] as const)[seed % 3], 'magnet', NO_LEVELS), 'race');
    const i = newInput();
    for (let n = 0; n < 120 * 70; n++) {
      if (n % 9 === 0) {
        i.steer = q() * 2 - 1;
        i.up = q() < 0.3;
        i.dive = q() < 0.2;
        i.fire = q() < 0.7;
        i.boost = q() < 0.5;
        i.brake = q() < 0.2;
        i.aimX = q() < 0.5 ? 0 : q() * 60 - 30;
      }
      i.hop = q() < 0.02;
      i.missile = q() < 0.01;
      i.over = q() < 0.05;
      i.roll = q() < 0.01 ? (q() < 0.5 ? -1 : 1) : 0;
      r.step(DT, i);
      for (const v of [r.s, r.x, r.y, r.v, r.vx, r.vy, r.score, r.shield, r.boost, r.over, r.bank]) assert.ok(Number.isFinite(v));
      assert.ok(Math.abs(r.x) <= r.track.halfAt(r.s) - FLY.rail + 0.5, 'inside the rails');
      assert.ok(r.y >= FLY.duck - 0.3 && r.y < 40, `height ${r.y}`);
      assert.ok(r.v <= FLY.over * 1.06 * 1.05 * 1.04 && r.v >= 0, `speed ${r.v}`);
      assert.ok(r.shield <= r.kit.shield && r.shield >= 0 && r.boost >= 0 && r.boost <= 100);
      assert.ok(r.mult >= 1 && r.mult <= COMBO.max);
    }
  }
});

test('the same hands fly the same run', () => {
  const a = fly(airborne(), 0.8);
  const b = fly(airborne(), 0.8);
  assert.equal(a.clock, b.clock);
  assert.equal(a.score, b.score);
  assert.deepEqual(a.stats, b.stats);
});

test('a hop clears a barrier, a dive clears a beam, and neither works by accident', () => {
  const at = (kind: 'low' | 'beam', act: 'hop' | 'dive' | 'none') => {
    const r = empty();
    r.items = [{ kind, s: 400, x: 0, y: kind === 'low' ? 1.15 : 7.15, w: 18, h: kind === 'low' ? 1.15 : 5, swing: 0, rate: 0, phase: 0, scene: -1, live: 0 }];
    r.gone = new Uint8Array(1);
    const i = newInput();
    while (r.s < 460) {
      const t = (400 - r.s) / r.v;
      i.hop = act === 'hop' && t < 0.3 && t > 0.28;
      i.dive = act === 'dive' && t < 0.4 && t > -0.1;
      r.step(DT, i);
    }
    return r.stats.crashes;
  };
  assert.equal(at('low', 'hop'), 0);
  assert.equal(at('beam', 'dive'), 0);
  assert.equal(at('low', 'none'), 1);
  assert.equal(at('beam', 'none'), 1);
  assert.equal(at('low', 'dive'), 1);
  assert.equal(at('beam', 'hop'), 1);
});

test('rolling sends fire back; overdrive goes through walls', () => {
  const r = empty();
  const f = r.spawnFoe('sidekick', 0, 1)!;
  Object.assign(f, { state: 'fight', d: 60, x: 0, next: 99 });
  const b = r.spawnBolt(1)!;
  Object.assign(b, { d: 12, x: 0, y: 1.6, vd: 70, vx: 0, vy: 0, dmg: 9 });
  const i = newInput();
  i.roll = 1;
  r.step(DT, i);
  i.roll = 0;
  for (let n = 0; n < 120; n++) r.step(DT, i);
  assert.equal(r.stats.deflects, 1);
  assert.equal(r.shield, r.kit.shield);
  assert.ok(f.hp < f.max || !f.alive || f.state === 'dying');

  const o = empty();
  o.items = [{ kind: 'pillar', s: o.s + 120, x: 0, y: 7, w: 18, h: 7, swing: 0, rate: 0, phase: 0, scene: -1, live: 0 }];
  o.gone = new Uint8Array(1);
  o.overdrive();
  for (let n = 0; n < 200; n++) o.step(DT, i);
  assert.equal(o.stats.crashes, 0);
  assert.equal(o.gone[0], 1);
});

test('chains build, pay, and slip away a step at a time', () => {
  const r = empty();
  assert.equal(r.points(100), 100);
  for (let n = 0; n < COMBO.step; n++) r.points(0);
  assert.equal(r.mult, 2);
  assert.equal(r.points(100), 200);
  const i = newInput();
  const was = r.combo;
  for (let t = 0; t < COMBO.hold + 0.1; t += DT) r.step(DT, i);
  assert.equal(r.combo, Math.max(0, was - COMBO.step));
  for (let t = 0; t < 30; t += DT) r.step(DT, i);
  assert.equal(r.mult, 1);
});

test('running out of shield costs time in a race and ends a Survival run', () => {
  const r = empty();
  r.damage(1e6, true);
  assert.ok(r.wreckT > 0);
  const i = newInput();
  for (let t = 0; t < 2.5; t += DT) r.step(DT, i);
  assert.equal(r.state, 'go');
  assert.equal(r.shield, r.kit.shield);
  assert.ok(r.clock > 2.4, 'the clock keeps running');
  const s = new Run(survivalStage(1, 0), KIT, 'survival');
  s.state = 'go';
  s.damage(1e6, true);
  assert.equal(s.state, 'dead');
});

test('every attack can be dodged', () => {
  // Each one on its own, from a dozen different spots, against a good pilot with its guns off: no attack may land
  // more than now and then, and none may land every time.
  const who = new Map<AttackId, AnyFoe>();
  for (const d of Object.values(FOES)) for (const a of d.attacks) if (!who.has(a)) who.set(a, d.id);
  for (const b of Object.values(BOSSES)) for (const p of b.phases) for (const a of p.attacks) if (!who.has(a)) who.set(a, b.id);
  assert.ok(who.size >= 18, `${who.size} different attacks`);
  for (const [a, id] of who) {
    let hits = 0;
    const N = 14;
    for (let k = 0; k < N; k++) {
      const r = empty();
      r.def = { ...r.def, heat: 1 + (k % 4) };
      r.rand = rng(k * 31 + 7);
      r.x = ((k % 7) - 3) * 4;
      const f = r.spawnFoe(id, 0, 1)!;
      Object.assign(f, { state: 'fight', d: foeDef(id).hold, x: 0, y: foeDef(id).height, next: 99, guard: 0, phase: f.boss ? k % 3 : 0 });
      const i = newInput();
      attack(r, f, a);
      for (let t = 0; t < 7; t += DT) {
        f.next = 99;
        bot(r, i, 1);
        i.fire = i.missile = i.over = false;
        i.boost = false;
        r.step(DT, i);
      }
      if (r.stats.crashes > 0 || r.shield < r.kit.shield - 12) hits++;
    }
    assert.ok(hits <= N * 0.36, `${a} (${id}) landed ${hits} times in ${N}`);
  }
});

test('the autopilot finishes every track, and the medals are fair', () => {
  for (const def of TRACKS) {
    let best = Infinity;
    for (const skill of [0.5, 1]) {
      const r = fly(new Run(def, KIT, 'race'), skill);
      assert.equal(r.state, 'finish', `${def.name} at skill ${skill}`);
      assert.equal(r.stats.wrecks, 0, `${def.name}: a careful pilot is never wrecked`);
      assert.ok(r.stats.crashes <= 9, `${def.name}: ${r.stats.crashes} crashes`);
      assert.equal(r.splits.length, def.sectors.length + 1);
      if (def.boss) assert.ok(r.bossDown && r.penalty === 0, `${def.name}: the boss can be beaten in time`);
      best = Math.min(best, r.finalTime);
    }
    // Gold is a little slower than a machine that never blinks, in the first craft with no upgrades.
    assert.ok(def.medals.gold > best * 1.02, `${def.name}: gold ${def.medals.gold} against ${best.toFixed(1)}`);
    assert.ok(def.medals.gold < best * 1.11, `${def.name}: gold ${def.medals.gold} is a gift (${best.toFixed(1)})`);
    // And cruising round without ever boosting is worth a bronze, nowhere near a gold.
    const slow = new Run(def, KIT, 'race');
    const i = newInput();
    for (let t = 0; t < 400 && slow.state !== 'finish'; t += DT) {
      bot(slow, i, 0.3);
      i.boost = i.over = false;
      slow.step(DT, i);
    }
    assert.ok(slow.finalTime > def.medals.gold * 1.04, `${def.name}: cruising takes ${slow.finalTime.toFixed(1)}, gold is ${def.medals.gold}`);
    assert.ok(slow.finalTime < def.medals.bronze, `${def.name}: cruising takes ${slow.finalTime.toFixed(1)}, bronze is ${def.medals.bronze}`);
  }
});

test('Survival gets harder until it wins', () => {
  for (const seed of [4, 9]) {
    const r = new Run(survivalStage(seed, 0), KIT, 'survival');
    const i = newInput();
    let warp = 0;
    let t = 0;
    for (; t < 1800 && r.state !== 'dead'; t += DT) {
      bot(r, i, 0.8);
      r.step(DT, i);
      if (r.state !== 'warp') continue;
      warp += DT;
      if (warp < 2) continue;
      warp = 0;
      const d = survivalStage(seed, r.stage + 1);
      const before = r.dist;
      r.enterStage(d, new Track(d.segs));
      assert.ok(Math.abs(r.dist - before) < 12, 'the distance carries over');
    }
    assert.equal(r.state, 'dead', 'even the autopilot goes down in the end');
    assert.ok(r.stage >= 1, 'but not straight away');
  }
});
