import assert from 'node:assert/strict';
import { test } from 'node:test';
import { botKeys } from '../src/games/idol-hands/core/bot.ts';
import { current, finished, GOALS, multFor } from '../src/games/idol-hands/core/goals.ts';
import { CREW, paceFor, readMsg, Remote, reviveCost, safeSpot, stateOf } from '../src/games/idol-hands/core/net.ts';
import { Runner } from '../src/games/idol-hands/core/run.ts';
import { place, Track } from '../src/games/idol-hands/core/track.ts';

const runner = (seed: number) => {
  const t = new Track(seed);
  return { t, r: new Runner(t, new Set()) };
};

test('messages: good ones come through, junk does not', () => {
  const { r } = runner(4);
  assert.ok(readMsg(JSON.parse(JSON.stringify(stateOf(r)))));
  for (const m of [{ t: 'ask' }, { t: 'over' }, { t: 'go', seed: 5 }, { t: 'shove', to: 2, d: -1 }, { t: 'idol', to: 2, n: 3, b: 1 }, { t: 'gate', n: 1 }, { t: 'look', o: [1, 2, 3, 4] }, { t: 'save', to: 1, i: 3, a: 0, s: 4, x: 1 }]) assert.deepEqual(readMsg(m), m);
  for (const m of [null, 7, 'go', [], {}, { t: 'nope' }, { t: 'go', seed: 0 }, { t: 'go', seed: '5' }, { t: 'shove', to: 2, d: 9 }, { t: 'idol', to: 2, n: 3, b: 999 }, { t: 's', i: NaN }, { t: 'look', o: [1, 2, 3] }, { t: 'save', to: 1, i: 3, a: 0, s: Infinity, x: 1 }, { t: 'sum', v: [1, 2] }]) assert.equal(readMsg(m), null, JSON.stringify(m));
});

test('a state message is small enough to send thirteen times a second', () => {
  const { r } = runner(4);
  for (let i = 0; i < 4000; i++) r.step(1 / 60, botKeys(r));
  assert.ok(JSON.stringify(stateOf(r)).length < 200);
});

test('a friend is drawn close to where they really are between messages', () => {
  const { t, r } = runner(9);
  const f = new Remote(t);
  let worst = 0;
  for (let i = 0; i < 60 * 40; i++) {
    r.step(1 / 60, botKeys(r));
    if (!r.alive) break;
    if (i % 6 === 0) f.hear(readMsg(stateOf(r)) as ReturnType<typeof stateOf>);
    else f.step(1 / 60);
    // In the world, not in metres run: the metres jump about as you cut a corner.
    const a = place(t.seg(f.i, f.alt), f.s, f.x);
    const b = place(t.seg(r.i, r.alt), r.s, r.x);
    if (i > 60) worst = Math.max(worst, Math.hypot(a.x - b.x, a.z - b.z));
  }
  assert.ok(worst < 2.5, `off by ${worst}`);
});

test('nobody waits for a friend whose tab has gone to sleep', () => {
  const { t, r } = runner(9);
  const f = new Remote(t);
  assert.equal(f.alive, false);
  f.hear(stateOf(r));
  assert.equal(f.alive, true);
  for (let i = 0; i < CREW.silent * 10 + 2; i++) f.step(0.1);
  assert.equal(f.alive, false);
  f.hear(stateOf(r));
  assert.equal(f.alive, true);
});

test('whoever is behind catches up, gently', () => {
  assert.equal(paceFor(100, []), 1);
  assert.ok(paceFor(80, [100]) > 1 && paceFor(120, [100]) < 1);
  assert.ok(paceFor(0, [9999]) <= 1.2 && paceFor(9999, [0]) >= 0.8);
});

test('getting back up puts you on solid ground', () => {
  for (let seed = 1; seed < 25; seed++) {
    const { t, r } = runner(seed);
    for (let i = 0; i < 40; i++) {
      const g = t.seg(i);
      for (const s of [2, g.len * 0.3, g.len * 0.6, g.len - 3]) {
        const at = safeSpot(t, { i, a: g.alt, s, x: 0 }, r);
        const h = t.seg(at.i, at.a);
        const hole = h.course.obs.find((o) => o.kind === 'gap' && at.s > o.s && at.s < o.s + o.len);
        assert.ok(!hole && at.s >= 0 && at.s <= h.len, `seed ${seed} piece ${i} at ${at.s}`);
      }
    }
  }
  assert.ok(reviveCost(1) > reviveCost(0));
});

test('goals: three at a time, each once, and the multiplier follows', () => {
  assert.equal(new Set(GOALS.map((g) => g.id)).size, GOALS.length);
  assert.equal(current([]).length, 3);
  const zero = { coins: 0, metres: 0, score: 0, jumps: 0, slides: 0, trips: 0, smashes: 0, relics: 0, boosts: 0, gates: 0, poor: 0, clean: 0, saves: 0, shoves: 0, passes: 0 };
  const life = { runs: 0, coins: 0, metres: 0, jumps: 0, slides: 0, smashes: 0, relics: 0, saves: 0, shoves: 0 };
  assert.equal(finished([], zero, life).length, 0);
  const done = finished([], { ...zero, metres: 300 }, life);
  assert.ok(done.length >= 1);
  assert.ok(!current(done.map((g) => g.id)).some((g) => done.includes(g)));
  assert.ok(multFor(3) > multFor(0));
  assert.equal(current(GOALS.map((g) => g.id)).length, 0);
});
