// CADETS: missiles are the only weapon, and the bubble breaks whatever is about to hit you if you raise it in time.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { BUBBLE, DT, newInput, Run } from '../src/games/cadets/core/run.ts';
import { TRACKS, trackById } from '../src/games/cadets/core/tracks.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);
/** Flying, with nothing on the road but what the test puts there. */
function clear(): Run {
  const r = new Run(trackById('skyline')!, KIT, 'race');
  r.state = 'go';
  r.s = 500;
  r.v = 140;
  r.gone.fill(1);
  r.fight = 99;
  return r;
}
const events = (r: Run, from = 0) => Array.from({ length: r.evHead - from }, (_, k) => r.ev[(from + k) % r.ev.length]);

/** Raises the bubble `before` seconds ahead of a barrier right across the road (never, if null). */
function wall(before: number | null) {
  const r = clear();
  const i = r.items.findIndex((it) => it.kind === 'low' && it.s > 900 && it.w > 8);
  r.gone[i] = 0;
  r.s = r.items[i].s - 200;
  r.x = r.items[i].x;
  const o = newInput();
  for (let t = 0; t < 2.2; t += DT) {
    o.parry = before !== null && r.items[i].s - r.s < r.v * before && r.items[i].s > r.s && r.bubCool <= 0;
    r.step(DT, o);
  }
  return r;
}

test('a barrier breaks on the bubble, and only while it is up', () => {
  assert.equal(wall(null).stats.crashes, 1);
  const just = wall(0.12);
  assert.deepEqual([just.stats.crashes, just.stats.parries, just.shield], [0, 1, KIT.shield]);
  assert.equal(events(just).find((e) => e.kind === 'parry')?.b, 1, 'last moment: perfect');
  const early = wall(0.5);
  assert.deepEqual([early.stats.crashes, early.stats.parries], [0, 1]);
  assert.equal(events(early).find((e) => e.kind === 'parry')?.b, 0, 'up early: it holds, but it isn’t perfect');
  assert.equal(wall(1.2).stats.crashes, 1, 'far too early: it has gone again');
});

test('a perfect parry is ready again almost at once; a wasted one makes you wait', () => {
  const ready = (r: Run) => {
    const o = newInput();
    let t = 0;
    for (; r.bubCool > 0; t += DT) r.step(DT, o);
    return t;
  };
  const r = clear();
  const o = newInput();
  o.parry = true;
  r.step(DT, o);
  assert.ok(r.bubT > 0);
  const waste = ready(r);
  assert.ok(Math.abs(waste - BUBBLE.time - BUBBLE.cool) < 0.05);
  const p = clear();
  p.step(DT, o);
  p.crash(20, 'pillar');
  assert.equal(p.stats.crashes, 0);
  assert.ok(ready(p) <= BUBBLE.quick + 0.02);
  // Holding the button down is one press, not a wall: the input is an edge, so nothing happens until it's ready.
  p.step(DT, o);
  const n = p.stats.parries;
  for (let t = 0; t < 1; t += DT) p.step(DT, o);
  assert.equal(p.stats.parries, n);
});

test('their shots go back where they came from', () => {
  const r = clear();
  r.spawnFoe('sidekick', 0, 1);
  const f = r.foes.find((q) => q.alive)!;
  Object.assign(f, { d: 60, x: 0, y: 7, state: 'fight', next: 99 });
  const b = r.spawnBolt(1)!;
  Object.assign(b, { d: 6, x: r.x, y: r.y, vd: 60, vx: 0, vy: 0, dmg: 9 });
  const o = newInput();
  o.parry = true;
  r.step(DT, o);
  o.parry = false;
  for (let t = 0; t < 1.5 && f.alive && f.state !== 'dying'; t += DT) r.step(DT, o);
  assert.equal(r.shield, KIT.shield);
  assert.equal(r.stats.parries, 1);
  assert.ok(f.hp < f.max, 'and it hurt');
});

test('Space fires missiles until the rack is empty, and the rack fills itself', () => {
  const r = clear();
  const o = newInput();
  o.fire = true;
  for (let t = 0; t < 1.1; t += DT) r.step(DT, o);
  assert.ok(r.stats.shots >= KIT.rack && r.rack <= 1, `${r.stats.shots} away, ${r.rack} left`);
  assert.ok(events(r).every((e) => (e.kind as string) !== 'shot'), 'no guns');
  assert.ok(r.bolts.every((b) => !b.alive || b.missile));
  o.fire = false;
  for (let t = 0; t < KIT.rack * KIT.reload + 0.1; t += DT) r.step(DT, o);
  assert.equal(r.rack, KIT.rack);
  assert.ok(TRACKS.length === 8);
});
