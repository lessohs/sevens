// CADETS drawn between ticks: every frame moves you by as much as the time it took, on any screen and in slow motion, and
// the race itself never notices.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/games/cadets/core/bot.ts';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { Glide } from '../src/games/cadets/core/glide.ts';
import { DT, newInput, Run } from '../src/games/cadets/core/run.ts';
import { trackById } from '../src/games/cadets/core/tracks.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);
const race = () => new Run(trackById('skyline')!, KIT, 'race', false, 1);

/** Flies for `sec` at `hz` frames a second, and gives the worst frame's movement against what it should have been. */
function worst(hz: number, slow: number, glide: Glide | null): number {
  const r = race();
  const o = newInput();
  let acc = 0;
  let last = NaN;
  let bad = 0;
  let v = 0;
  for (let t = 0; t < 14; t += slow / hz) {
    acc += slow / hz;
    while (acc >= DT) {
      bot(r, o, 1);
      glide?.before(r);
      r.step(DT, o);
      acc -= DT;
    }
    let at = r.s;
    if (glide) glide.draw(r, acc / DT, () => (at = r.s));
    // (Being knocked back or put back on the road is a jump, and should look like one.)
    if (t > 6 && r.state === 'go' && r.wreckT <= 0 && Math.abs(r.v - v) < 4) bad = Math.max(bad, Math.abs((at - last) / (r.v * (slow / hz)) - 1));
    last = at;
    v = r.v;
  }
  return bad;
}

test('every frame moves you as far as it should, whatever the screen', () => {
  for (const [hz, slow] of [[60, 1], [75, 1], [90, 1], [144, 1], [240, 1], [60, 0.16], [60, 0.4]]) {
    const was = worst(hz, slow, null);
    const now = worst(hz, slow, new Glide());
    if (process.env.SHOW) console.log(hz, slow, was.toFixed(2), now.toFixed(3));
    assert.ok(now < 0.08, `${hz} Hz at ${slow}: out by ${(now * 100).toFixed(1)}% (was ${(was * 100).toFixed(0)}%)`);
  }
});

test('drawing between ticks never changes the race', () => {
  const [a, b] = [race(), race()];
  const [ia, ib] = [newInput(), newInput()];
  const g = new Glide();
  for (let k = 0; k < 120 * 50; k++) {
    bot(a, ia, 0.6);
    bot(b, ib, 0.6);
    a.step(DT, ia);
    g.before(b);
    b.step(DT, ib);
    if (k % 2) g.draw(b, (k % 7) / 7, () => {});
  }
  const all = (r: Run) => JSON.stringify([r.s, r.x, r.y, r.time, r.clock, r.score, r.shield, r.foes, r.bodies, r.bolts, r.field!.rivals.map((q) => [q.s, q.x, q.y, q.bank, q.spinT])]);
  assert.ok(a.stats.shots > 0);
  assert.equal(all(a), all(b));
});
