// BOYS DAY's trials: the lake (floaties), the trestle (and its train), the canyon (wings or the winch).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/games/boys-day/director.ts';
import { readMsg } from '../src/games/boys-day/net.ts';
import { PARTS, ROAD, TRIAL, groundAt, inTrial, makeRoute, roadNear, trialKind } from '../src/games/boys-day/route.ts';
import { ALL_PARTS, BUS, FALL, TRAIN, WINCH, carry, hasWings, newRun, type Bus } from '../src/games/boys-day/rules.ts';

const DT = 1 / 30;
const at = (d: Director, i: number, v = 0): Bus => {
  const p = d.route.road[i];
  return { x: p.x, z: p.z, h: p.h, v, steer: 0 };
};
/** A director on the first leg of the given kind (the lake, the trestle, the canyon), with a quiet horde. */
function on(kind: 'water' | 'rail' | 'gap', crew = 1) {
  const leg = ['water', 'rail', 'gap'].indexOf(kind);
  const d = new Director(7, crew);
  d.run.stage = leg;
  d.route = makeRoute(7, leg);
  d.run.busHp = 1e6;
  d.run.calm = 999;
  return d;
}

/** Drives the director's bus down the road from wherever it is to road point `to` (it tracks the road as it goes). */
function drive(d: Director, to: number, v = 15) {
  for (let i = Math.max(1, (d as unknown as { roadHint: number }).roadHint); i < to; i += 8) d.step(DT, at(d, i, v));
  d.step(DT, at(d, to, v));
}

test('boys day trials: the lake, then the trestle, then the canyon; after that never the same twice running; halfway down the leg', () => {
  for (const seed of [1, 2, 3, 77]) {
    assert.deepEqual([0, 1, 2].map((l) => trialKind(seed, l)), ['water', 'rail', 'gap']);
    for (let leg = 1; leg < 40; leg++) assert.notEqual(trialKind(seed, leg), trialKind(seed, leg - 1), `seed ${seed} leg ${leg}`);
    for (const leg of [0, 1, 2, 5, 9]) {
      const r = makeRoute(seed, leg);
      const t = r.trial;
      assert.equal(t.kind, trialKind(seed, leg));
      assert.deepEqual(makeRoute(seed, leg).trial, t, 'the same on every screen');
      assert.ok(t.i0 > r.road.length * 0.3 && t.i1 < r.stop.i - 200, `seed ${seed} leg ${leg}: ${t.i0}-${t.i1} of ${r.stop.i}`);
      // Nothing in the way on the trial: no wrecks, logs, barrels or barricades.
      assert.ok(!r.hazards.some((h) => inTrial(t, h.i, 20)), 'no hazards on it');
      assert.ok(!r.pickups.some((p) => (p.kind === 'boom' || p.kind === 'planks') && inTrial(t, p.i, 20)), 'no barrels or barricades on it');
    }
  }
});

test('boys day lake: the road runs under the water, the lake spreads either side, floaties wait before it (some off the road)', () => {
  for (const seed of [1, 4, 9]) {
    const r = makeRoute(seed, 0);
    const t = r.trial;
    assert.equal(t.kind, 'water');
    for (let i = t.i0; i <= t.i1; i++) {
      const p = r.road[i];
      assert.ok(p.y < t.y - 0.3, `seed ${seed}: the road's under the water at ${i}`);
    }
    const mid = r.road[Math.round((t.i0 + t.i1) / 2)];
    for (const side of [-1, 1]) {
      const x = mid.x + Math.cos(mid.h) * side * 25;
      const z = mid.z - Math.sin(mid.h) * side * 25;
      assert.ok(groundAt(r, x, z) < t.y - 1, 'a lake either side');
    }
    const floaties = r.pickups.filter((p) => p.kind === 'floatie');
    assert.ok(floaties.length >= TRIAL.water.need + 3, `${floaties.length} floaties`);
    assert.ok(floaties.every((p) => p.i < t.i0), 'all before the lake');
    assert.ok(floaties.filter((p) => roadNear(r.road, p.x, p.z, p.i).d > ROAD.half + 3).length >= 4, 'some are a detour');
    assert.ok(floaties.filter((p) => roadNear(r.road, p.x, p.z, p.i).d < ROAD.half).length < TRIAL.water.need, 'not enough on the road itself: go and look');
  }
});

test('boys day trestle and canyon: a narrow deck over a deep gorge; the canyon drops away between its lips', () => {
  const r = makeRoute(1, 1);
  const t = r.trial;
  assert.equal(t.kind, 'rail');
  const mid = r.road[Math.round((t.i0 + t.i1) / 2)];
  assert.ok(mid.y > Math.max(r.road[t.i0].y, r.road[t.i1].y) + TRIAL.rail.hump * 0.8, 'up and over the ridge');
  const off = (d: number, deck = true) => groundAt(r, mid.x + Math.cos(mid.h) * d, mid.z - Math.sin(mid.h) * d, -1, deck);
  assert.ok(Math.abs(off(0) - mid.y) < 0.01 && Math.abs(off(TRIAL.rail.half - 0.2) - mid.y) < 0.01, 'the deck carries the bus');
  assert.ok(off(TRIAL.rail.half + 1.5) < mid.y - 20, 'and just off it is a long way down');
  assert.ok(off(0, false) < mid.y - 20, 'the land under the deck is the gorge');
  assert.ok(TRIAL.rail.half - BUS.width / 2 < 1.4, 'barely wider than the bus');
  const g = makeRoute(1, 2);
  const c = g.trial;
  assert.equal(c.kind, 'gap');
  assert.ok(c.winch, 'a winch by the ramp');
  const across = g.road[Math.round((c.i0 + c.i1) / 2)];
  assert.ok(groundAt(g, across.x, across.z) < c.y - TRIAL.gap.deep * 0.8, 'nothing to drive on across the canyon');
  assert.ok(g.road[c.i0].y > g.road[c.i0 - TRIAL.gap.ramp].y + TRIAL.gap.kick * 0.9, 'a ramp up to the lip');
  // Road straight into the ramp: you take off dead ahead.
  for (let i = c.i0 - 20; i < c.i0; i++) assert.ok(Math.abs(g.road[i + 1].h - g.road[i].h) < 0.02);
});

test('boys day canyon: with the wings, a fast run carries the gap; slow, or without them, it falls short', () => {
  const gap = TRIAL.gap.len * ROAD.step;
  const drop = TRIAL.gap.kick + TRIAL.gap.drop;
  assert.ok(carry(BUS.maxSpeed, true, drop) > gap * 1.5, 'flat out it soars');
  assert.ok(carry(16, true, drop) > gap, 'a good run makes it');
  assert.ok(carry(8, true, drop) < gap, 'a crawl off the lip does not');
  assert.ok(carry(BUS.maxSpeed * 1.2, false, drop) < gap, 'and without wings nothing makes it');
});

test('boys day floaties and plane parts: driven over or picked up on foot (paintballs bounce off); spares pay; all three parts is wings', () => {
  const d = on('water');
  const floaties = d.route.pickups.filter((p) => p.kind === 'floatie');
  d.grab(floaties[0].id, 0);
  assert.equal(d.run.floaties, 0, 'shooting it does nothing');
  d.grab(floaties[0].id, -1, true);
  assert.equal(d.run.floaties, 1, 'driving over it straps it on');
  // On foot: walk into one.
  const f = floaties[1];
  drive(d, Math.max(2, f.i - 30));
  d.step(DT, at(d, Math.max(2, f.i - 30)), [{ id: 1, x: f.x, z: f.z }]);
  assert.equal(d.run.floaties, 2, 'grabbed on foot');
  for (const p of floaties.slice(2, TRIAL.water.need)) d.grab(p.id, -1, true);
  assert.equal(d.run.floaties, TRIAL.water.need);
  const cash = d.run.cash[0];
  d.grab(floaties[TRIAL.water.need].id, -1, true);
  assert.ok(d.run.cash[0] > cash, 'one too many pays scrap');
  const r = newRun(1, 1);
  assert.equal(hasWings(r), false);
  const part = d.route.pickups.find((p) => p.kind === 'part')!;
  assert.equal(part.n, d.route.leg % PARTS.length);
  d.grab(part.id, 0);
  assert.equal(d.run.parts, 0, 'shooting a part does nothing');
  d.grab(part.id, -1, true);
  assert.equal(d.run.parts, 1 << part.n!);
  d.run.parts = ALL_PARTS;
  assert.equal(hasWings(d.run), true);
  // Every leg has one, off the road, before the trial.
  for (let leg = 0; leg < 9; leg++) {
    const route = makeRoute(5, leg);
    const ps = route.pickups.filter((p) => p.kind === 'part');
    assert.equal(ps.length, 1);
    assert.equal(ps[0].n, leg % PARTS.length);
    assert.ok(roadNear(route.road, ps[0].x, ps[0].z, ps[0].i).d > ROAD.half + 10, 'off the road: go and get it');
    if (route.trial.kind === 'gap') assert.ok(ps[0].i < route.trial.i0, 'before the canyon');
  }
});

test('boys day trials: the autopilot hands back the wheel before a trial and won’t switch on in one', () => {
  const d = on('rail');
  const t = d.route.trial;
  d.run.auto = true;
  drive(d, t.i0 - 200);
  assert.equal(d.run.auto, true, 'fine on the open road');
  d.said = [];
  drive(d, t.i0 - TRIAL.warn + 2);
  assert.equal(d.run.auto, false, 'it hands back the wheel');
  assert.ok(d.said.some((s) => s.includes('AUTOPILOT')));
  d.setAuto(true);
  assert.equal(d.run.auto, false, 'and won’t take it back on the trestle');
  drive(d, t.i1 + 10);
  d.setAuto(true);
  assert.equal(d.run.auto, true, 'past it, it will');
});

test('boys day trestle: a train comes up behind once you’re on it, hits a bus that dawdles, and leaves once you’re over', () => {
  const d = on('rail');
  const t = d.route.trial;
  const road = d.route.road;
  drive(d, t.i0 - 5);
  assert.equal(d.run.train, -1, 'no train before the trestle');
  drive(d, t.i0 + 2);
  assert.ok(d.run.train >= 0 && d.run.train < road[t.i0 + 2].s - 100, 'it starts well back');
  const hp = d.run.busHp;
  d.said = [];
  // Sit still: it catches up.
  for (let k = 0; k < (TRAIN.start / TRAIN.speed + 3) / DT && d.run.busHp === hp; k++) d.step(DT, at(d, t.i0 + 2));
  assert.ok(d.run.busHp <= hp - TRAIN.damage, 'hit');
  assert.ok(d.said.some((s) => s.includes('TRAIN HIT')));
  assert.ok(d.run.train < road[t.i0 + 2].s - BUS.length, 'and knocked back');
  // A fall winches the bus back, and the train backs off too.
  const before = d.run.busHp;
  d.fall();
  assert.equal(d.run.busHp, before - FALL.damage);
  // Over the far end: the train goes.
  for (let i = t.i0 + 2; i <= t.i1 + 14; i += 2) d.step(DT, at(d, i, 20));
  assert.equal(d.run.train, -2);
});

test('boys day canyon: standing at the winch cranks the old bridge down (quicker with friends); crossing a trial pays', () => {
  const d = on('gap', 2);
  const w = d.route.trial.winch!;
  drive(d, d.route.trial.i0 - 12);
  const bus = at(d, d.route.trial.i0 - 12);
  for (let k = 0; k < (WINCH.time / 2) / DT; k++) d.step(DT, bus, [{ id: 1, x: w.x, z: w.z }]);
  assert.ok(Math.abs(d.run.bridge - 0.5) < 0.02, `alone: ${d.run.bridge}`);
  for (let k = 0; k < (WINCH.time / 4) / DT; k++) d.step(DT, bus, [{ id: 1, x: w.x, z: w.z }, { id: 2, x: w.x + 1, z: w.z }]);
  assert.ok(d.run.bridge > 0.85, `two of you: ${d.run.bridge}`);
  for (let k = 0; k < (WINCH.time / 2) / DT && d.run.bridge < 1; k++) d.step(DT, bus, [{ id: 1, x: w.x, z: w.z }]);
  assert.equal(d.run.bridge, 1);
  const cash = d.run.cash[0];
  for (let i = d.route.trial.i0 - 10; i <= d.route.trial.i1 + 8; i += 2) d.step(DT, at(d, i, 15));
  assert.ok(d.run.cash[0] > cash, 'over the canyon pays');
});

test('boys day trials: the new state and the bus’s height go over the wire, and so does a fall', () => {
  const r = { ...newRun(3, 2), floaties: 4, bridge: 0.5, train: 812.5, parts: 5 };
  assert.deepEqual(readMsg(JSON.parse(JSON.stringify({ t: 'run', run: r, taken: [] }))), { t: 'run', run: r, taken: [] });
  assert.equal(readMsg({ t: 'run', run: { ...r, parts: 8 }, taken: [] }), null);
  assert.equal(readMsg({ t: 'run', run: { ...r, bridge: 2 }, taken: [] }), null);
  const bus = { t: 'bus', x: 1, z: 2, h: 0.5, v: 12, s: 0.1, l: 2 };
  assert.deepEqual(readMsg({ ...bus, y: 14.5 }), { ...bus, y: 14.5 });
  assert.deepEqual(readMsg(bus), bus);
  assert.deepEqual(readMsg({ t: 'do', k: 'fall', id: 0 }), { t: 'do', k: 'fall', id: 0 });
  // Every effect the director makes gets through (an unknown one would drop the whole message).
  const d = new Director(1, 1);
  const fx = ['scare', 'scream', 'train', 'part', 'bridge', 'crossed'].map((k) => ({ k, x: 0, y: 0, z: 0, n: 1 }));
  assert.ok(readMsg({ t: 'z', z: [], fx, said: [] }), 'all effect kinds are known to the wire');
  void d;
});
