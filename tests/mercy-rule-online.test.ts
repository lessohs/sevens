// Mercy Rule online: two computers, a slow and uneven connection, and they must still agree on the whole fight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Brain } from '../src/games/mercy-rule/ai.ts';
import { Rollback, type Wire } from '../src/games/mercy-rule/rollback.ts';
import { clone, hash, newMatch, RULES, type State } from '../src/games/mercy-rule/sim.ts';

/** Plays both sides with computer brains over a pretend connection; `lag` gives each message's delay in ticks. */
function play(ticks: number, lag: () => number, drift = 0, spoil = false) {
  const rules = { ...RULES, intro: false };
  const start = newMatch('nightjar', 'blackout', rules);
  const mail: { at: number; to: number; m: Wire }[] = [];
  let now = 0;
  const sent = [0, 0], last = [0, 0], sides: Rollback[] = [];
  for (const me of [0, 1] as const) sides.push(new Rollback(start, me, rules, (m) => { sent[me]++; last[1 - me] = Math.max(last[1 - me], now + lag()); mail.push({ at: last[1 - me], to: 1 - me, m: JSON.parse(JSON.stringify(m)) as Wire }); }));
  const brains = [new Brain(3, 'nightjar', 5), new Brain(3, 'blackout', 9)];
  const seen: Map<number, number>[] = [new Map(), new Map()];
  const log: State[] = [];
  let events = [0, 0];
  for (; now < ticks; now++) {
    for (const x of mail.filter((q) => q.at <= now)) sides[x.to].receive(x.m);
    for (let i = mail.length - 1; i >= 0; i--) if (mail[i].at <= now) mail.splice(i, 1);
    for (const me of [0, 1]) {
      if (me === 1 && drift && now % drift === 0) continue;
      const r = sides[me];
      if (spoil && me === 1 && now === 400) r.state.p[0].hp -= 40;
      events = events.map((n, i) => (i === me ? n + r.tick(brains[me].think(r.state, me)).filter((e) => e.k === 'round' || e.k === 'fight').length : n));
      seen[me].set(r.frame, hash(r.state));
    }
    log.push(clone(sides[0].state));
  }
  // Let everything arrive, with nobody pressing anything.
  for (let k = 0; k < 60; k++, now++) {
    for (const x of mail.splice(0)) sides[x.to].receive(x.m);
    for (const r of sides) r.tick(0);
  }
  return { sides, sent, log, events };
}
const agree = (sides: Rollback[]) => {
  const saved = (r: Rollback) => (r as unknown as { saved: Map<number, State> }).saved;
  const f = Math.min(sides[0].frame, sides[1].frame) - 20;
  return hash(saved(sides[0]).get(f)!) === hash(saved(sides[1]).get(f)!);
};

test('both computers end up with the same fight over a bumpy connection', () => {
  let n = 7;
  const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const { sides, sent, log } = play(2400, () => 3 + Math.floor(rnd() * 6));
  assert.ok(agree(sides), 'the two fights differ');
  assert.equal(sides[0].desyncs + sides[1].desyncs, 0);
  assert.ok(log.some((s) => s.p[0].landed + s.p[1].landed > 5), 'nobody fought');
  assert.ok(Math.max(...sent) < 2400 / 60 * 40, 'too many messages a second');
});

test('a slower computer does not leave the other one waiting forever', () => {
  const { sides } = play(1500, () => 4, 30);
  assert.ok(agree(sides));
  assert.ok(Math.abs(sides[0].frame - sides[1].frame) <= 14);
  assert.ok(sides[0].frame > 1300);
});

test('if the two ever disagree, the host puts it right', () => {
  const { sides } = play(1500, () => 4, 0, true);
  assert.ok(agree(sides));
});

test('nothing is announced twice when frames are replayed', () => {
  const { events, sides } = play(900, () => 7);
  assert.ok(sides[0].state.f > 0);
  assert.deepEqual(events[0], events[1]);
});

test('on an ordinary connection the fight runs at full speed for both', () => {
  // Each side hears about the other late, so each looks behind to the other. Neither should slow down for that.
  const { sides } = play(1800, () => 3);
  for (const r of sides) assert.ok(r.frame > 1840, `only ${r.frame} of 1860 frames were played`);
});
