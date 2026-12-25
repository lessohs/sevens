import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Brain } from '../src/games/mercy-rule/ai.ts';
import { FIGHTERS, type FighterId, STATS } from '../src/games/mercy-rule/roster.ts';
import { B, CAGE, clone, type Ev, hash, MOVES, moveLen, moveOf, newMatch, type State, step } from '../src/games/mercy-rule/sim.ts';

const NOINTRO = { rounds: 2, seconds: 90, intro: false };
/** A fight that's already started, the two of them `gap` metres apart. */
function ready(a: FighterId, b: FighterId, gap = 1.1): State {
  const s = newMatch(a, b, NOINTRO);
  while (s.phase !== 'fight') step(s, [0, 0], NOINTRO);
  s.p[0].z = gap / 2; s.p[1].z = -gap / 2;
  return s;
}
/** Runs a script: at frame n, player 0 holds a[n] and player 1 b[n] (or what a function says). */
function run(s: State, n: number, a: (f: number, s: State) => number, b: (f: number, s: State) => number = () => 0): Ev[] {
  const ev: Ev[] = [];
  for (let f = 0; f < n; f++) ev.push(...step(s, [a(f, s), b(f, s)], NOINTRO));
  return ev;
}
const tap = (bits: number, at = 0) => (f: number) => (f >= at && f < at + 3 ? bits : 0);
const kinds = (ev: Ev[], who?: number) => ev.filter((e) => who === undefined || e.who === who).map((e) => e.k);

test('every fighter has every move, with timings that make sense', () => {
  for (const id of FIGHTERS) {
    for (const k of ['l1', 'l2', 'l3', 'h', 'e1', 'k', 'e2', 'low', 'up', 'ov', 's1', 's2', 'sup', 'thr'] as const) {
      const m = MOVES[id][k];
      assert.ok(m, `${id} ${k}`);
      assert.ok(m.s >= 4 && m.d > 0 && moveLen(m) > m.s, `${id} ${k}`);
      if (m.hits) assert.ok(m.hits.at(-1)! < moveLen(m), `${id} ${k} last hit is inside the move`);
      if (m.split) assert.ok(Math.abs(m.split.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    }
    assert.equal(MOVES[id].low.v, 'L');
    assert.equal(MOVES[id].ov.v, 'O');
  }
});

test('every basic attack lands on someone standing in range and hurts them', () => {
  for (const id of FIGHTERS)
    for (const [bits, k] of [[B.light, 'l1'], [B.heavy, 'h'], [B.kick, 'k'], [B.light | B.duck, 'low'], [B.heavy | B.duck, 'up'], [B.heavy | B.F, 'ov'], [B.special, 's1'], [B.throw, 'thr']] as const) {
      const s = ready(id, 'cormac', 1.1), hp = s.p[1].hp;
      const ev = run(s, 130, tap(bits));
      assert.equal(ev.find((e) => e.k === 'move')?.mv, k);
      assert.ok(s.p[1].hp < hp, `${id} ${k}`);
    }
});

test('blocking stops high, mid and overhead; ducking under it stops lows', () => {
  const s = ready('cormac', 'nightjar');
  let ev = run(s, 60, tap(B.heavy), () => B.guard);
  assert.ok(kinds(ev).includes('block'));
  // Low kick beats a standing block, and is blocked low.
  ev = run(ready('nightjar', 'cormac'), 60, tap(B.kick | B.duck, 20), () => B.guard);
  assert.ok(kinds(ev).includes('hit'));
  ev = run(ready('nightjar', 'cormac'), 60, tap(B.kick | B.duck, 20), () => B.guard | B.duck);
  assert.ok(kinds(ev).includes('block') && !kinds(ev).includes('hit'));
  // An overhead goes over a low block.
  ev = run(ready('nightjar', 'cormac'), 70, tap(B.heavy | B.F, 20), () => B.guard | B.duck);
  assert.ok(kinds(ev).includes('hit'));
  // Ducking goes under a jab.
  ev = run(ready('cormac', 'nightjar'), 40, tap(B.light), () => B.duck);
  assert.ok(!kinds(ev).includes('hit'));
});

test('a well-timed guard parries, and leaves the attacker open for a free hit', () => {
  for (const id of FIGHTERS) {
    const s = ready('cormac', id), start = moveOf('cormac', 'h').s;
    const ev = run(s, start + 30, tap(B.heavy), (f) => (f >= start - 3 && f < start + 2 ? B.guard : 0));
    assert.deepEqual(kinds(ev, 1).filter((k) => k === 'parry'), ['parry'], id);
    assert.equal(s.p[1].hp, STATS[id].hp);
    assert.equal(s.p[0].st, 'stagger');
    const hit = run(s, 40, () => 0, tap(B.light));
    assert.ok(kinds(hit, 1).includes('hit'), `${id} gets a punish`);
  }
});

test('holding guard is a block, not a parry, and mashing guard does not keep parrying', () => {
  const s = ready('cormac', 'nightjar'), start = moveOf('cormac', 'h').s;
  let ev = run(s, 50, tap(B.heavy, 12), () => B.guard);
  assert.ok(kinds(ev).includes('block') && !kinds(ev).includes('parry'));
  ev = run(ready('cormac', 'nightjar'), 50, tap(B.heavy), (f) => (f % 6 < 3 && f < start + 1 ? B.guard : 0));
  assert.ok(!kinds(ev).includes('parry'));
});

test('throws beat blocking, and can be escaped by throwing back at once', () => {
  for (const id of FIGHTERS) {
    const s = ready(id, 'blackout', 1), hp = s.p[1].hp;
    const ev = run(s, 150, tap(B.throw), () => B.guard);
    assert.ok(kinds(ev).includes('throw') && kinds(ev).includes('slam'), id);
    const m = MOVES[id].thr;
    assert.ok(Math.abs(hp - s.p[1].hp - m.d * STATS.blackout.soft) <= 2, id);
    assert.ok(['down', 'getup'].includes(s.p[1].st));
    const t = ready(id, 'blackout', 1);
    const te = run(t, 60, tap(B.throw), (_, q) => (q.p[1].st === 'thrown' && q.p[1].t >= 5 ? B.throw : 0));
    assert.ok(kinds(te).includes('tech'), id);
    assert.equal(t.p[1].hp, hp);
  }
});

test('a punch beats a throw', () => {
  const s = ready('blackout', 'anvil', 1);
  const ev = run(s, 40, tap(B.light), tap(B.throw));
  assert.ok(kinds(ev, 0).includes('counter') || kinds(ev, 0).includes('hit'));
  assert.ok(!kinds(ev).includes('throw'));
});

test('light, light, heavy is a true combo for everyone, and launchers can be followed up', () => {
  for (const id of FIGHTERS) {
    const s = ready(id, 'cormac', 1.05);
    const want = [B.light, B.light, B.heavy];
    let n = 0, up = 0;
    const ev = run(s, 90, (_, q) => {
      if (up) { up--; return 0; }
      const p = q.p[0], m = p.mv ? moveOf(p.id, p.mv) : null;
      if (n === 0 || (m && n < 3 && p.t > m.s && p.touch)) { up = 3; return want[n++]; }
      return 0;
    }, () => 0);
    const hits = ev.filter((e) => e.who === 0 && (e.k === 'hit' || e.k === 'counter'));
    assert.deepEqual(hits.map((e) => e.mv), ['l1', 'l2', 'e1'], id);
    assert.equal(hits.at(-1)!.n, 3, `${id}: no gap to block in`);
  }
});

test('combos do less and less, so nobody dies from one opening', () => {
  for (const id of FIGHTERS)
    for (let seed = 0; seed < 4; seed++) {
      // Someone good against someone who never defends.
      const s = ready(id, 'blackout'), ai = new Brain(4, id, seed);
      let worst = 0;
      for (let f = 0; f < 3000 && s.phase === 'fight'; f++) { step(s, [ai.think(s, 0), 0], NOINTRO); worst = Math.max(worst, s.p[1].cdmg); }
      assert.ok(worst < STATS.blackout.hp * 0.62, `${id} did ${worst} in one combo`);
    }
});

test('the breaker costs half the bar and gets you out', () => {
  const s = ready('cormac', 'nightjar');
  s.p[1].meter = 60;
  let n = 0;
  const ev = run(s, 60, (f) => (f % 6 < 3 ? B.light : 0), (_, q) => (q.p[1].combo >= 2 && n++ < 3 ? B.guard : 0));
  assert.ok(kinds(ev, 1).includes('break'));
  assert.ok(s.p[1].meter < 25);
  assert.equal(s.p[1].combo, 0);
});

test('specials do what they say', () => {
  // Blackout's bolt reaches across the cage; the blink ends up behind.
  let s = ready('blackout', 'cormac', 4);
  assert.ok(kinds(run(s, 40, tap(B.special))).includes('hit'));
  s = ready('blackout', 'cormac', 2.5);
  const before = s.p[0].z > s.p[1].z;
  run(s, 12, tap(B.special | B.B));
  assert.notEqual(s.p[0].z > s.p[1].z, before);
  // Anvil's chain drags them in.
  s = ready('anvil', 'cormac', 3.6);
  run(s, 55, tap(B.special | B.B));
  assert.ok(Math.hypot(s.p[0].x - s.p[1].x, s.p[0].z - s.p[1].z) < 1.6);
  // Cormac's bait answers a punch.
  s = ready('cormac', 'anvil', 1.2);
  const ev = run(s, 70, tap(B.special | B.B), tap(B.light, 3));
  assert.ok(ev.some((e) => e.mv === 'ctr' && e.k === 'hit' && e.who === 0));
  // Armour: Anvil's wrecking ball goes through a jab.
  s = ready('anvil', 'blackout', 1.1);
  const ar = run(s, 60, tap(B.heavy), tap(B.light, 6));
  assert.ok(kinds(ar, 1).includes('armor') && ar.some((e) => e.who === 0 && e.mv === 'h' && (e.k === 'hit' || e.k === 'counter')));
});

test('a whole super lands and leaves them on the floor', () => {
  for (const id of FIGHTERS) {
    const s = ready(id, 'cormac', 1.1);
    s.p[0].meter = 100;
    const ev = run(s, 260, tap(B.super));
    assert.equal(ev.filter((e) => e.who === 0 && (e.k === 'hit' || e.k === 'counter')).length, MOVES[id].sup.hits!.length, id);
    assert.ok(s.p[0].meter < 40);
    const lost = STATS.cormac.hp - s.p[1].hp;
    assert.ok(lost > 150 && lost < 380, `${id} super did ${lost}`);
  }
});

test('at match point the loser is left standing: finish them, or let them fall', () => {
  const s = ready('nightjar', 'cormac');
  s.p[0].wins = 1; s.p[1].hp = 5;
  run(s, 40, tap(B.light));
  assert.equal(s.phase, 'finish');
  const mercy = clone(s);
  assert.ok(kinds(run(mercy, 500, () => 0)).includes('mercy'));
  const ev = run(s, 600, (f) => (f > 40 && f < 44 ? B.heavy : 0));
  assert.ok(kinds(ev).includes('finished'));
  assert.equal(s.phase, 'over');
  assert.equal(s.p[0].wins, 2);
});

test('computer fights always end, stay in the cage, and use the whole game', () => {
  const seen = new Set<string>(), wins: Record<string, number> = {};
  let n = 0;
  for (const a of FIGHTERS) for (const b of FIGHTERS) {
    if (a === b) continue;
    for (let seed = 0; seed < 3; seed++) {
      const s = newMatch(a, b, NOINTRO), ai = [new Brain(3, a, seed * 2 + 1), new Brain(3, b, seed * 2 + 2)];
      let f = 0;
      for (; f < 60 * 60 * 9 && s.phase !== 'over'; f++) {
        for (const e of step(s, [ai[0].think(s, 0), ai[1].think(s, 1)], NOINTRO)) { seen.add(e.k); if (e.mv) seen.add(e.mv); }
        for (const p of s.p) {
          assert.ok(Number.isFinite(p.x + p.z + p.y + p.fx + p.fz + p.hp));
          assert.ok(Math.hypot(p.x, p.z) < CAGE * 1.1, `${p.id} left the cage in ${p.st}`);
          assert.ok(Math.abs(Math.hypot(p.fx, p.fz) - 1) < 1e-6);
          assert.ok(p.hp >= 0 && p.meter >= 0 && p.meter <= 100);
        }
      }
      assert.equal(s.phase, 'over', `${a} v ${b}`);
      n++;
      const w = s.p[0].wins > s.p[1].wins ? a : b;
      wins[w] = (wins[w] ?? 0) + 1;
    }
  }
  for (const k of ['hit', 'block', 'parry', 'counter', 'throw', 'tech', 'slam', 'wall', 'land', 'launch', 'break', 'super', 'zap', 'blink', 'armor', 'finish', 'finished', 'l3', 'e1', 'e2', 'low', 'up', 'ov', 's1', 's2', 'sup']) assert.ok(seen.has(k), `never saw ${k}`);
  for (const id of FIGHTERS) assert.ok((wins[id] ?? 0) >= 3, `${id} wins sometimes: ${JSON.stringify(wins)} of ${n}`);
});

test('harder opponents beat easier ones', () => {
  let hard = 0, all = 0;
  for (const id of FIGHTERS) for (let seed = 1; seed < 4; seed++) {
    const s = newMatch(id, id, NOINTRO), ai = [new Brain(4, id, seed), new Brain(1, id, seed + 50)];
    for (let f = 0; f < 40000 && s.phase !== 'over'; f++) step(s, [ai[0].think(s, 0), ai[1].think(s, 1)], NOINTRO);
    all++;
    if (s.p[0].wins > s.p[1].wins) hard++;
  }
  assert.ok(hard >= all - 2, `${hard} of ${all}`);
});

test('the same buttons always give the same fight, even replayed from the middle (needed online)', () => {
  const s = newMatch('nightjar', 'blackout', NOINTRO), ai = [new Brain(3, 'nightjar', 5), new Brain(3, 'blackout', 6)];
  const log: [number, number][] = [];
  let mid: State | null = null;
  for (let f = 0; f < 2400; f++) {
    if (f === 900) mid = clone(s);
    const i: [number, number] = [ai[0].think(s, 0), ai[1].think(s, 1)];
    log.push(i);
    step(s, i, NOINTRO);
  }
  const again = newMatch('nightjar', 'blackout', NOINTRO);
  for (const i of log) step(again, i, NOINTRO);
  assert.equal(hash(again), hash(s));
  for (const i of log.slice(900)) step(mid!, i, NOINTRO);
  assert.deepEqual(mid, s);
});

test('tapping guard parries even though the button is already up when the punch lands', () => {
  for (const id of FIGHTERS) for (const early of [2, 5, 8]) {
    const s = ready(id, id === 'cormac' ? 'anvil' : 'cormac'), land = moveOf(s.p[1].id, 'h').s;
    const ev = run(s, 60, (_f, q) => (q.p[1].st === 'atk' && q.p[1].t >= land - early - 1 && q.p[1].t < land - early + 1 ? B.guard : 0), tap(B.heavy));
    assert.ok(kinds(ev, 0).includes('parry'), `${id} tapping ${early} frames early`);
  }
});

test('three fast taps are three punches, however quick the fingers', () => {
  for (const id of FIGHTERS) for (const gap of [6, 8, 10, 14]) {
    const s = ready(id, id === 'cormac' ? 'anvil' : 'cormac');
    const ev = run(s, 90, (f) => (f < gap * 3 && f % gap < 2 ? B.light : 0));
    assert.deepEqual(ev.filter((e) => e.k === 'hit' && e.who === 0).map((e) => e.mv), ['l1', 'l2', 'l3'], `${id} every ${gap}`);
  }
});

test('you turn round to face someone who is directly behind you', () => {
  for (const id of FIGHTERS) {
    const s = newMatch(id, 'blackout', { rounds: 2, seconds: 90, intro: false });
    for (let i = 0; i < 400 && s.phase !== 'fight'; i++) step(s, [0, 0], { rounds: 2, seconds: 90, intro: false });
    const [a, b] = s.p;
    a.x = 0; a.z = 0; a.fx = 0; a.fz = 1; b.x = 0; b.z = -1.2; b.fx = 0; b.fz = 1;
    for (let i = 0; i < 24; i++) step(s, [0, 0], { rounds: 2, seconds: 90, intro: false });
    assert.ok(a.fz < -0.9, `${id} is still looking the wrong way (${a.fz.toFixed(2)})`);
  }
});

test('mashing light punches beats a beginner, not the hardest computer', () => {
  const won = (level: number) => {
    let n = 0;
    for (const me of FIGHTERS) for (const foe of FIGHTERS) {
      const s = newMatch(me, foe, NOINTRO), ai = new Brain(level, foe, 5);
      for (let f = 0; f < 40000 && s.phase !== 'over'; f++) {
        const far = Math.hypot(s.p[0].x - s.p[1].x, s.p[0].z - s.p[1].z) > 1.5;
        step(s, [far ? B.F : f % 9 < 2 ? B.light : 0, ai.think(s, 1)], NOINTRO);
      }
      if (s.p[0].wins > s.p[1].wins) n++;
    }
    return n;
  };
  const easy = won(0), hard = won(4);
  assert.ok(easy >= 14, `won only ${easy} of 16 on the easiest level`);
  assert.ok(hard <= 4, `won ${hard} of 16 on the hardest level`);
});
