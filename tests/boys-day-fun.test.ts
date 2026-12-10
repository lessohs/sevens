import assert from 'node:assert/strict';
import test from 'node:test';
import { Director } from '../src/games/boys-day/director.ts';
import { CHAOS, COMBO, NITRO, chaosOf, comboTier } from '../src/games/boys-day/rules.ts';

test('combo tiers are found only at their exact counts, in order', () => {
  assert.equal(comboTier(1), -1);
  assert.equal(comboTier(2), 0);
  assert.equal(comboTier(4), -1);
  assert.equal(comboTier(50), COMBO.tiers.length - 1);
  for (let i = 1; i < COMBO.tiers.length; i++) assert.ok(COMBO.tiers[i][0] > COMBO.tiers[i - 1][0]);
});

test('chaos: none on a leg’s first wave, every rule turns up, and every screen agrees', () => {
  assert.equal(chaosOf(123, 0, 0), -1);
  assert.equal(chaosOf(123, 5, 0), -1);
  const seen = new Set<number>();
  for (let stage = 0; stage < 20; stage++)
    for (let round = 1; round < 12; round++) {
      const c = chaosOf(98765, stage, round);
      assert.ok(c >= 0 && c < CHAOS.length);
      assert.equal(c, chaosOf(98765, stage, round));
      seen.add(c);
    }
  assert.equal(seen.size, CHAOS.length);
});

test('nitro fills in a sensible number of kills', () => {
  assert.ok(1 / NITRO.kill >= 8 && 1 / NITRO.kill <= 25);
  assert.ok(NITRO.power > 1 && NITRO.time > 1);
});

test('the director pays and announces a chain of quick kills, and the chain breaks after a pause', () => {
  const d = new Director(4242, 2);
  const bus = { x: 0, z: 0, h: 0, v: 0, steer: 0 };
  const kill = () => (d as unknown as { killed(): void }).killed();
  const cash0 = d.run.cash[0];
  kill();
  d.step(0.5, bus);
  kill();
  const combos = () => d.fx.filter((f) => f.k === 'combo');
  assert.equal(combos().length, 1, 'a double kill');
  assert.equal(combos()[0].n, 2);
  assert.equal(d.run.cash[0] - cash0, COMBO.pay, 'the double kill pays its tier');
  d.fx = []; // the session takes the effects every tick
  d.step(COMBO.window + 1, bus);
  kill();
  assert.equal(combos().length, 0, 'after a pause the chain starts again (no combo on its first kill)');
});
