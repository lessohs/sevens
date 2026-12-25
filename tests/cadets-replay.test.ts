// CADETS: replays that are the same race to the last digit, the cameras' plan for them, and the rules that keep the
// frame rate up on machines we've never seen.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/games/cadets/core/bot.ts';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { dailyFor } from '../src/games/cadets/core/daily.ts';
import { direct, rateAt, shotAt, skip } from '../src/games/cadets/core/director.ts';
import { Governor, judge, learn, ORDER, parseLearnt, Q, type Learnt } from '../src/games/cadets/core/quality.ts';
import { Player, Tape, TAPE, trim } from '../src/games/cadets/core/replay.ts';
import { DT, newInput, Run } from '../src/games/cadets/core/run.ts';
import { Track } from '../src/games/cadets/core/track.ts';
import { survivalStage, trackById, type TrackDef } from '../src/games/cadets/core/tracks.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);

/** Flies with frames of uneven length, a shaky hand and a wandering aim, the way the game does, onto a tape. */
function record(def: TrackDef, o: { level?: 0 | 1 | 2 | null; mode?: 'race' | 'survival'; stages?: number; kit?: typeof KIT; intro?: number } = {}) {
  const mode = o.mode ?? 'race';
  const next = (s: number) => survivalStage(77, s);
  const run = new Run(def, o.kit ?? KIT, mode, false, o.level ?? null);
  run.introLen = o.intro ?? 1.5;
  const tape = new Tape({ def, kit: o.kit ?? KIT, mode, tutorial: false, level: o.level ?? null, introLen: run.introLen, next });
  const input = newInput();
  let q = 5;
  const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  let ev = 0;
  for (let f = 0; f < 40000; f++) {
    bot(run, input, 0.55);
    input.steer = input.steer * (0.7 + 0.3 * rnd());
    input.aimX = rnd() * 9 - 4;
    trim(input);
    const steps = 1 + Math.floor(rnd() * 4);
    for (let i = 0; i < steps; i++) {
      tape.push(run, input);
      run.step(DT, input);
      input.hop = input.missile = input.over = input.streak = false;
      input.roll = 0;
    }
    for (ev = Math.max(ev, run.evHead - run.ev.length); ev < run.evHead; ev++) tape.note(run.ev[ev % run.ev.length]);
    if (run.state === 'warp') {
      if (run.stage + 1 >= (o.stages ?? 1)) break;
      tape.stage();
      const d = next(run.stage + 1);
      run.enterStage(d, new Track(d.segs));
    }
    if (run.state === 'finish' && run.endT > 1) break;
    if (run.state === 'dead' && run.endT > 1) break;
  }
  tape.close(run);
  return { run, tape };
}

test('a replay is the same race, to the last digit', () => {
  const day = dailyFor(2);
  for (const [name, r] of [
    ['race', record(trackById('skyline')!, { level: 1 })],
    ['hunt', record(trackById('fathom')!)],
    ['daily', record(day.def, { kit: day.kit })],
    ['survival', record(survivalStage(77, 0), { mode: 'survival', stages: 3 })],
  ] as const) {
    assert.ok(!r.tape.full && r.tape.steps > 5000);
    const p = new Player(r.tape);
    while (p.step());
    assert.equal(p.k, r.tape.steps, name);
    assert.deepEqual({ s: p.run.s, x: p.run.x, clock: p.run.clock, score: p.run.score }, r.tape.end, name);
    assert.deepEqual(p.run.stats, r.run.stats, name);
    assert.equal(p.run.stage, r.run.stage);
    if (r.run.field) assert.deepEqual(p.run.field!.standings(), r.run.field.standings());
    // Again from the top, stopping half way, gives the same again.
    p.rewind();
    assert.equal(p.seek(r.tape.steps >> 1, 1e9, () => 0), true);
    assert.equal(p.k, r.tape.steps >> 1);
    while (p.step());
    assert.equal(p.run.score, r.tape.end!.score);
  }
});

test('a tape is small, and can’t grow for ever', () => {
  const { tape } = record(trackById('lumen')!, { level: 0 });
  assert.ok(tape.bytes < 400_000, `${tape.bytes} bytes for a minute of restless flying`);
  const run = new Run(trackById('skyline')!, KIT, 'race');
  const t = new Tape({ def: run.def, kit: KIT, mode: 'race', tutorial: false, level: null, introLen: 1 });
  const i = newInput();
  for (let n = 0; n < TAPE.max + 5000; n++) {
    i.steer = n % 2 ? 0.5 : -0.5;
    t.push(run, i);
  }
  assert.ok(t.full && t.size === TAPE.max);
  assert.ok(t.bytes < 2_600_000, String(t.bytes));
  for (let n = 0; n < 2000; n++) t.note({ kind: 'near', a: 0, b: 0, s: 0, x: 0, y: 0, id: '' });
  assert.equal(t.notes.length, TAPE.notes);
});

test('the cameras cover every moment once, big moments get their own, and time always comes back', () => {
  const { tape } = record(trackById('emberglass')!, { level: 0 });
  const c = direct(tape, 3);
  assert.deepEqual(c, direct(tape, 3));
  let at = 0;
  let last = '';
  for (const s of c.shots) {
    assert.equal(s.a, at);
    assert.ok(s.b > s.a);
    assert.ok((s.b - s.a) * DT < 6.5, `${s.kind} holds for ${((s.b - s.a) * DT).toFixed(1)} s`);
    if (!s.note) assert.notEqual(s.kind, last, 'the same camera twice running');
    last = s.kind;
    at = s.b;
  }
  assert.equal(at, tape.steps);
  assert.equal(c.shots.filter((s) => s.note?.kind === 'scene').length, 2, 'both set pieces get the wide');
  assert.equal(c.shots.at(-1)!.note?.kind, 'finish');
  for (let k = 0; k < tape.steps; k += 7) {
    const r = rateAt(c, k);
    assert.ok(r >= 0.2 && r <= 1);
    const s = shotAt(c, k)!;
    assert.ok(s.a <= k && k < s.b);
  }
  assert.ok(c.slows.length >= 2 && rateAt(c, (c.slows[0].a + c.slows[0].b) >> 1) < 0.7);
  // Skipping walks the moments forwards and back without sticking.
  let k = 0;
  let n = 0;
  for (let to = skip(c, k, 1); to >= 0; to = skip(c, k, 1)) {
    assert.ok(to > k);
    k = to;
    assert.ok(++n <= c.marks.length);
  }
  assert.ok(n >= 3);
  while (k > 0) {
    const to = skip(c, k, -1);
    assert.ok(to < k);
    k = to;
  }
  // The reel is the best of it, in order, not all of it.
  c.reel.forEach(([a, b], i) => assert.ok(a < b && (i === 0 || a > c.reel[i - 1][1])));
  assert.ok(c.reel.reduce((q, [a, b]) => q + b - a, 0) < tape.steps * 0.75);
  // A run with nothing in it still has something to show.
  const dull = direct({ notes: [], steps: 5000, from: 0 }, 1);
  assert.equal(dull.reel.length, 1);
  assert.equal(skip(dull, 100, 1), -1);
});

// ------------------------------------------------------------------------------------------------- frame rates

/** A made-up machine: `fixed` ms a frame whatever you do, `px` ms for the pixels at full sharpness, a screen that shows a picture every `hz`. */
function machine(o: { fixed: number; px: number; hz?: number; cap?: number; strict?: boolean }, res = 1, secs = 90) {
  const g = new Governor(res);
  const p = 1000 / (o.hz ?? 60);
  let t = 0;
  let q = 9;
  const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const log: { t: number; res: number }[] = [];
  let okAt = 0;
  while (t < secs) {
    const work = (o.fixed + o.px * g.res * g.res) * (0.96 + 0.08 * rnd()) * (rnd() < 0.004 ? 2.5 : 1);
    let ms = Math.max(work, p, o.cap ?? 0);
    if (o.strict !== false) ms = Math.ceil(ms / p - 0.02) * p;
    t += ms / 1000;
    if (g.frame(ms)) log.push({ t, res: g.res });
    if (o.fixed + o.px * g.res * g.res > Q.slow) okAt = t;
  }
  return { g, log, okAt };
}

test('a machine that can’t keep up is dealt with inside two seconds or so, and then left alone', () => {
  for (const [name, m] of Object.entries({
    'a bit slow': { fixed: 4, px: 20 },
    'much too slow': { fixed: 5, px: 38 },
    'slow, on a loose screen': { fixed: 4, px: 24, strict: false },
    'slow at 144 Hz': { fixed: 3, px: 26, hz: 144 },
  })) {
    const r = machine(m);
    assert.ok(r.log.length >= 1 && r.log[0].t < 1.2, `${name}: first acts at ${r.log[0]?.t.toFixed(2)} s`);
    assert.ok(r.okAt < 2.2, `${name}: in hand after ${r.okAt.toFixed(2)} s`);
    const settled = r.log.filter((q) => q.t > 3);
    assert.ok(settled.length <= 3, `${name}: ${r.log.map((q) => `${q.t.toFixed(1)}:${q.res.toFixed(2)}`).join(' ')}`);
    assert.ok(r.g.res >= Q.min && r.g.res < 1);
    assert.ok((m.fixed + m.px * r.g.res ** 2) < 19.6, `${name} ends at ${(m.fixed + m.px * r.g.res ** 2).toFixed(1)} ms`);
  }
});

test('a quick machine is never touched, and one that starts too soft sharpens up without hunting', () => {
  for (const m of [{ fixed: 2, px: 4 }, { fixed: 3, px: 9 }, { fixed: 2, px: 3, hz: 120 }, { fixed: 5, px: 9.5 }]) assert.equal(machine(m).log.length, 0);
  const up = machine({ fixed: 3, px: 6 }, 0.6, 150);
  assert.equal(up.g.res, 1);
  assert.ok(up.log.every((q, i) => i === 0 || q.res > up.log[i - 1].res), 'only ever up');
  // Right on the edge: full sharpness is a shade too much. It may find that out once, not over and over.
  const edge = machine({ fixed: 4, px: 16.5 }, 0.7, 400);
  assert.ok(edge.log.length <= 6, edge.log.map((q) => `${q.t.toFixed(0)}:${q.res.toFixed(2)}`).join(' '));
  assert.equal(edge.log.filter((q) => q.t > 200).length, 0, 'still fiddling after three minutes');
});

test('if sharpness isn’t the trouble it’s given back', () => {
  for (const m of [{ fixed: 3, px: 4, cap: 33.4, strict: false }, { fixed: 30, px: 2, strict: false }]) {
    const r = machine(m, 1, 60);
    assert.ok(r.g.capped);
    assert.equal(r.g.res, 1);
    assert.ok(r.log.length <= 3 && r.log.at(-1)!.t < 4, JSON.stringify(r.log));
    assert.equal(r.g.stuck, 0);
  }
  // One long freeze (a tab coming back) isn't a slow machine.
  const g = new Governor(1);
  for (let i = 0; i < 400; i++) assert.equal(g.frame(i % 90 === 0 ? 900 : 16.7), false);
});

test('timed while loading: begins where it can hold, and says when the level itself is wrong', () => {
  assert.deepEqual(judge(8, 1), { res: 1, tier: 0 });
  assert.deepEqual(judge(2, 1), { res: 1, tier: 1 });
  const slow = judge(20, 1);
  assert.ok(slow.res > 0.6 && slow.res < 0.75 && slow.tier === 0);
  assert.equal(judge(90, 1).tier, -1);
  assert.equal(judge(90, 1).res, Q.min);
  // Measured soft, it still knows what sharp would cost.
  assert.ok(judge(9, 0.6).res < 0.9);
  // And having started there, there's nothing left to correct.
  for (const m of [{ fixed: 5, px: 15 }, { fixed: 5, px: 22 }, { fixed: 2, px: 28 }]) {
    const at = judge(m.fixed + m.px, 1).res;
    assert.ok(machine(m, at, 11).log.length <= 1, `${JSON.stringify(m)} from ${at.toFixed(2)}`);
  }
});

test('what’s learnt lasts: a level that was too much is never tried again', () => {
  let l: Learnt = { tier: 'high', res: 1, top: 'ultra' };
  const bad = machine({ fixed: 14, px: 60, strict: false }, 1, 60).g;
  assert.ok(bad.stuck > 4);
  l = learn(l, bad, false);
  assert.deepEqual([l.tier, l.top], ['medium', 'medium']);
  const good = machine({ fixed: 3, px: 6 }).g;
  assert.equal(learn(l, good, false).tier, 'medium');
  assert.equal(learn({ tier: 'low', res: 1, top: 'low' }, bad, false).tier, 'low', 'nowhere lower to go');
  assert.equal(learn({ tier: 'high', res: 1, top: 'ultra' }, good, true).tier, 'medium', 'phones stop at medium');
  assert.deepEqual(parseLearnt(JSON.stringify(l)), l);
  assert.deepEqual(parseLearnt('high'), { tier: 'high', res: 1, top: 'ultra' }, 'the old way of writing it');
  for (const t of [null, '', '{', '{"tier":"best"}', '7']) assert.equal(parseLearnt(t), null);
  assert.equal(parseLearnt('{"tier":"low","res":77}')!.res, 1);
  assert.equal(ORDER.length, 4);
});
