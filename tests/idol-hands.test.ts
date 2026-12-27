import assert from 'node:assert/strict';
import { test } from 'node:test';
import { botKeys } from '../src/games/idol-hands/core/bot.ts';
import { solid } from '../src/games/idol-hands/core/course.ts';
import { noKeys, REACH, RULE, Runner } from '../src/games/idol-hands/core/run.ts';
import { floorAt, FX, FZ, HALF, type Seg, SHRINE_EVERY, speedAt, Track } from '../src/games/idol-hands/core/track.ts';

const DT = 1 / 60;
const seeds = [1, 2, 3, 7, 42, 99, 1234, 98765, 5551212, 777];

test('the path is the same for everyone with the same seed', () => {
  const a = new Track(42);
  const b = new Track(42);
  for (let i = 0; i < 60; i++) b.seg(i); // built in one go, or as you run
  for (let i = 0; i < 60; i++) assert.deepEqual(a.seg(i), b.seg(i));
  assert.notDeepEqual(new Track(1).seg(9), new Track(2).seg(9));
});

test('pieces join up, and nothing crosses anything near it', () => {
  for (const seed of seeds) {
    const t = new Track(seed);
    const end = (g: Seg) => [g.x + FX[g.h] * g.len, g.z + FZ[g.h] * g.len] as const;
    t.seg(120);
    for (let i = 0; i < 110; i++) {
      for (const g of t.segs[i]) {
        const next = t.segs[i + 1].find((n) => n.alt === g.alt || n.leg === 0) ?? t.segs[i + 1][0];
        const [x, z] = end(g);
        assert.ok(Math.hypot(next.x - x, next.z - z) < 0.01, `seed ${seed}: piece ${i} meets ${i + 1}`);
        assert.ok(Math.abs(next.y0 - g.y1) < 0.01, `seed ${seed}: heights meet at ${i}`);
        assert.ok(Math.abs(next.s0 - (g.s0 + g.len)) < 0.01);
        // Clear of every other piece within ten either way (what you could ever see at once).
        for (let j = Math.max(0, i - 9); j < i - 1; j++) {
          for (const o of t.segs[j]) {
            if (g.leg && o.leg && Math.abs(g.leg - o.leg) + (i - j) <= 4 && i - j < 3) continue;
            const [ox, oz] = end(o);
            const pad = HALF + 2;
            const apart = Math.min(g.x, x) - pad > Math.max(o.x, ox) + pad || Math.max(g.x, x) + pad < Math.min(o.x, ox) - pad || Math.min(g.z, z) - pad > Math.max(o.z, oz) + pad || Math.max(g.z, z) + pad < Math.min(o.z, oz) - pad;
            assert.ok(apart, `seed ${seed}: piece ${i} runs into ${j}`);
          }
        }
      }
    }
  }
});

test('forks happen, and both ways are the same length and meet again', () => {
  let forks = 0;
  for (const seed of seeds) {
    const t = new Track(seed);
    for (let i = 1; i < 100; i++) {
      t.seg(i);
      if (t.segs[i][0].leg !== 1) continue;
      forks++;
      assert.equal(t.segs[i].length, 2);
      assert.equal(t.segs[i - 1][0].turn, 0);
      const [a, b] = t.segs[i + 2];
      assert.ok(Math.abs(a.s0 + a.len - b.s0 - b.len) < 1e-6);
      assert.ok(Math.hypot(a.x + FX[a.h] * a.len - b.x - FX[b.h] * b.len, a.z + FZ[a.h] * a.len - b.z - FZ[b.h] * b.len) < 0.01);
    }
  }
  assert.ok(forks > 30, `only ${forks} forks`);
});

test('shrines come round regularly, each opening a new place', () => {
  const t = new Track(5);
  let last = 0;
  let n = 0;
  for (let i = 0; i < 90; i++) {
    const g = t.seg(i);
    if (!g.shrine) continue;
    n++;
    assert.equal(g.shrine, n);
    assert.equal(g.biome, n % 5);
    assert.equal(g.course.obs.length, 0, 'a shrine is a breather');
    assert.ok(g.s0 - last < SHRINE_EVERY * 1.6);
    last = g.s0;
  }
  assert.ok(n > 5);
});

test('there is always time to see things, and the steps are clear', () => {
  for (const seed of seeds) {
    const t = new Track(seed);
    for (let i = 1; i < 90; i++) {
      t.seg(i);
      for (const g of t.segs[i]) {
        const v = speedAt(g.s0);
        for (const o of g.course.obs) {
          assert.ok(o.s >= HALF + v * 0.85, `seed ${seed} piece ${i}: ${o.kind} too soon after the corner`);
          assert.ok(o.s + o.len <= g.len - HALF - v * 0.7, `seed ${seed} piece ${i}: ${o.kind} too near the next corner`);
        }
        for (let s = 0; s < g.len; s += 0.5) assert.ok(Number.isFinite(floorAt(g, s)));
        for (const c of g.course.coins) assert.ok(c.s > 0 && c.s < g.len && Math.abs(c.x) < HALF);
      }
    }
  }
});

function go(seed: number, metres: number, fork: -1 | 1, each?: (r: Runner) => void) {
  const r = new Runner(new Track(seed));
  for (let n = 0; n < 60 * 600 && r.mode === 'run' && r.S < metres; n++) {
    const k = botKeys(r, { fork, sway: 0 });
    k.boost = false; // prove it on foot
    k.use = false;
    r.step(DT, k);
    each?.(r);
  }
  return r;
}

test('every path can be run: a careful runner gets 5 km down it without a scratch', () => {
  for (const seed of seeds)
    for (const fork of [-1, 1] as const) {
      const r = go(seed, 5000, fork);
      assert.equal(r.mode, 'run', `seed ${seed} fork ${fork}: ${r.why} at ${Math.round(r.S)} m, piece ${r.i}, ${r.s.toFixed(1)}/${r.seg.len}, x ${r.x.toFixed(2)}, ${JSON.stringify(r.seg.course.obs)}`);
      assert.ok(r.tally.trips <= 1, `seed ${seed} fork ${fork}: ${r.tally.trips} trips`);
      assert.ok(r.coins > 300, `seed ${seed}: only ${r.coins} coins`);
    }
});

test('all nine things turn up, and all six relics', () => {
  const kinds = new Set<string>();
  const relics = new Set<string>();
  for (const seed of seeds) {
    const t = new Track(seed);
    for (let i = 0; i < 80; i++) {
      const c = t.seg(i).course;
      c.obs.forEach((o) => kinds.add(o.kind));
      if (c.relic) relics.add(c.relic.kind);
      if (c.relic) assert.ok(solid(t.seg(i), c.relic.s, c.relic.x));
    }
  }
  assert.equal(kinds.size, 9);
  assert.equal(relics.size, 6);
});

/** A runner standing just before the first `kind`, with the hands far behind. */
function before(kind: string, back = 3) {
  for (let seed = 1; seed < 400; seed++) {
    const t = new Track(seed);
    for (let i = 1; i < 40; i++) {
      const g = t.seg(i);
      const o = g.course.obs[0];
      if (o?.kind !== kind) continue;
      const r = new Runner(t);
      r.revive({ i, alt: 0, s: o.s - back, x: o.kind === 'block' ? o.x : 0 }, 0);
      return { r, o };
    }
  }
  throw new Error('no ' + kind);
}
const run = (r: Runner, secs: number, k = noKeys()) => {
  for (let t = 0; t < secs && r.mode === 'run'; t += DT) r.step(DT, k);
};

test('trip once and the hands close in; trip again while they are near and you are caught', () => {
  const { r } = before('root');
  assert.equal(r.nearT, 0);
  run(r, 0.6);
  assert.equal(r.mode, 'run');
  assert.ok(r.nearT > RULE.near - 1);
  r.trip('root');
  assert.equal(r.mode, 'lost');
  assert.equal(r.why, 'caught');
});

test('trip, get away for long enough, and you are safe to trip again', () => {
  const { r } = before('root');
  r.trip('root');
  r.nearT = 0;
  r.trip('root');
  assert.equal(r.mode, 'run');
});

test('a trip in the opening seconds never catches you', () => {
  const r = new Runner(new Track(3));
  r.step(DT, noKeys());
  r.trip('root');
  assert.equal(r.mode, 'run');
});

test('solid things finish you: fallen trunks, fire, stone, holes and walls', () => {
  for (const [kind, why] of [['log', 'log'], ['fire', 'fire'], ['block', 'block'], ['gap', 'fall']] as const) {
    const { r } = before(kind);
    run(r, 1.5);
    assert.equal(r.why, why, kind);
  }
});

test('sliding gets you under, jumping gets you over, a kick opens a door', () => {
  const a = before('log');
  a.r.step(DT, { ...noKeys(), slide: true });
  run(a.r, 0.55);
  assert.ok(a.r.s > a.o.s + a.o.len && a.r.mode === 'run');
  const b = before('gap', 2);
  b.r.step(DT, { ...noKeys(), jump: true });
  run(b.r, 0.75);
  assert.ok(b.r.s > b.o.s + b.o.len && b.r.mode === 'run');
  const c = before('door');
  c.r.step(DT, { ...noKeys(), hit: true });
  run(c.r, 0.5);
  assert.equal(c.r.tally.trips, 0);
  assert.equal(c.r.tally.smashes, 1);
});

test('corners: early, late and held presses all turn; the wrong way or nothing does not', () => {
  const at = (back: number) => {
    const r = new Runner(new Track(11));
    r.revive({ i: 1, alt: 0, s: r.track.seg(1).len - back, x: 0 }, 0);
    r.v = 11;
    return r;
  };
  const dir = new Track(11).seg(1).turn as -1 | 1;
  for (const back of [8, 4, 0, -2.5]) {
    const r = at(back);
    r.step(DT, { ...noKeys(), turn: dir });
    run(r, 0.9);
    assert.equal(r.i, 2, `pressed ${back} m before`);
    assert.ok(Math.abs(r.x) <= REACH);
  }
  const held = at(6);
  run(held, 0.8, { ...noKeys(), left: dir < 0, right: dir > 0 });
  assert.equal(held.i, 2);
  const wrong = at(4);
  wrong.step(DT, { ...noKeys(), turn: -dir as -1 | 1 });
  run(wrong, 2);
  assert.equal(wrong.i, 1);
  assert.equal(wrong.mode, 'lost');
});

test('turning keeps you in the same spot in the world', () => {
  const t = new Track(21);
  const r = new Runner(t);
  const pos = () => {
    const g = r.seg;
    const rr = (g.h + 1) % 4;
    return [g.x + FX[g.h] * r.s + FX[rr] * r.x, g.z + FZ[g.h] * r.s + FZ[rr] * r.x];
  };
  let was = pos();
  for (let n = 0; n < 60 * 90 && r.mode === 'run'; n++) {
    r.step(DT, { ...botKeys(r), boost: false });
    const now = pos();
    assert.ok(Math.hypot(now[0] - was[0], now[1] - was[1]) < 0.75, `jumped ${Math.hypot(now[0] - was[0], now[1] - was[1]).toFixed(2)} m on piece ${r.i}`);
    was = now;
  }
  assert.ok(r.i > 12);
});

test('powers: the sheet walks over nothing, the shroom smashes, zoomies does the corners', () => {
  const a = before('gap');
  a.r.item = 'sheet';
  a.r.step(DT, { ...noKeys(), use: true });
  run(a.r, 1);
  assert.equal(a.r.mode, 'run');
  const b = before('block');
  b.r.item = 'shroom';
  b.r.step(DT, { ...noKeys(), use: true });
  run(b.r, 0.8);
  assert.equal(b.r.mode, 'run');
  assert.equal(b.r.tally.smashes, 1);
  const c = new Runner(new Track(4));
  c.meter = 1;
  c.s = 50;
  c.step(DT, { ...noKeys(), boost: true });
  run(c, RULE.boost - 0.2);
  assert.equal(c.mode, 'run');
  assert.ok(c.i >= 1);
  assert.equal(c.meter, 0);
});

test('the chicken carries you, then sets you down somewhere safe', () => {
  const { r } = before('gap');
  r.item = 'chicken';
  r.step(DT, { ...noKeys(), use: true });
  run(r, 1);
  assert.ok(r.y > 2);
});

test('the banana sends the hands sprawling', () => {
  const { r } = before('root');
  r.trip('root');
  r.item = 'banana';
  r.step(DT, { ...noKeys(), use: true });
  assert.equal(r.nearT, 0);
});

test('a shove moves you but never off a whole path', () => {
  const r = new Runner(new Track(8));
  run(r, 1);
  r.shoved(1, 30);
  run(r, 0.5);
  assert.ok(r.x > 1.5 && r.x <= REACH);
  assert.equal(r.mode, 'run');
});

test('score is distance plus five a coin, times your multiplier', () => {
  const r = go(9, 600, 1);
  assert.ok(Math.abs(r.score - 10 * (r.dist + 5 * r.coins)) < 90, `${r.score} vs ${10 * (r.dist + 5 * r.coins)}`);
});
