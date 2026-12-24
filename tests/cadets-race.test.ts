// CADETS against the class: the field flies the same race twice for the same hands, never shuts the road, never pushes
// you into a wall, lets good flying win and bad flying lose, and keeps its own book. And the streaks: what earns
// them, what they do, and that a wreck takes the chain but not the reward.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/games/cadets/core/bot.ts';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { RACE } from '../src/games/cadets/core/rivals.ts';
import { LEVELS, RIVALS, type Level } from '../src/games/cadets/core/roster.ts';
import { DT, newInput, Run } from '../src/games/cadets/core/run.ts';
import { bankField, bankRace, freshSave, parseSave, parseSettings, unlocked } from '../src/games/cadets/core/save.ts';
import { earned, nextUp, STREAK, STREAKS } from '../src/games/cadets/core/streak.ts';
import { Track } from '../src/games/cadets/core/track.ts';
import { trackById, TRACKS } from '../src/games/cadets/core/tracks.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);
const SPRINTS = TRACKS.filter((t) => t.kind === 'sprint');

interface Pilot { skill: number; boost: number; sloppy: number }
const GOOD: Pilot = { skill: 0.7, boost: 1, sloppy: 0 };
/** Never boosts, and for half the race the stick is somewhere it shouldn't be. */
const BAD: Pilot = { skill: 0.3, boost: 0, sloppy: 0.6 };

function race(id: string, level: Level, p: Pilot, each?: (r: Run) => void): Run {
  const r = new Run(trackById(id)!, KIT, 'race', false, level);
  const i = newInput();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let wrong = 0;
  let left = 0;
  for (let t = 0; t < 240 && !(r.state === 'finish' && r.endT > 1); t += DT) {
    bot(r, i, p.skill);
    if (!p.boost) i.boost = i.over = false;
    if (p.sloppy) {
      left -= DT;
      if (left <= 0) {
        left = 0.35;
        wrong = rnd() < p.sloppy ? (rnd() < 0.5 ? -1 : 1) : 0;
      }
      if (wrong) {
        i.steer = wrong;
        i.hop = i.dive = false;
      }
    }
    r.step(DT, i);
    each?.(r);
  }
  return r;
}
const placeOf = (r: Run) => r.field!.standings().findIndex((o) => o.i < 0) + 1;

/** A straight with nothing on it but one rival, wherever you want them. */
function duel(who: number, at: number, x = 0) {
  const def = { ...SPRINTS[0], fights: [], boss: undefined, segs: [{ len: 9000 }] };
  const r = new Run(def, KIT, 'race', false, 1);
  r.load(def, new Track(def.segs), []);
  r.state = 'go';
  r.v = 180;
  const f = r.field!;
  f.release();
  for (const q of f.rivals) q.s = q.true = -4000;
  const q = f.rivals[who];
  q.s = q.true = r.s + at;
  q.x = q.goal = x;
  q.v = 180;
  return { r, q, f, i: newInput() };
}

test('the class: seven of them, all different, and nobody lost for words', () => {
  assert.equal(RIVALS.length, 7);
  for (const k of ['id', 'name', 'a', 'tag'] as const) assert.equal(new Set(RIVALS.map((r) => r[k])).size, 7, k);
  for (const r of RIVALS) for (const [what, lines] of Object.entries(r.lines)) {
    assert.ok(lines.length > 0, `${r.id} ${what}`);
    for (const l of lines) assert.ok(l.length <= 52, `too long to read at speed: ${l}`);
  }
});

test('the same hands race the same race', () => {
  const a = race('skyline', 1, GOOD);
  const b = race('skyline', 1, GOOD);
  assert.equal(a.finalTime, b.finalTime);
  assert.deepEqual(a.field!.standings(), b.field!.standings());
});

test('you start last, and everybody lines up in front without overlapping', () => {
  const r = new Run(SPRINTS[0], KIT, 'race', false, 0);
  r.step(DT, newInput());
  const qs = [...r.field!.rivals].sort((a, b) => a.s - b.s);
  assert.ok(qs[0].s - r.s >= RACE.gridGap - 0.01);
  for (let i = 1; i < qs.length; i++) assert.ok(qs[i].s - qs[i - 1].s >= RACE.gridGap - 0.01);
});

test('good flying wins, bad flying loses, and each level is harder', () => {
  const avg = (level: Level, p: Pilot) => SPRINTS.reduce((n, t) => n + placeOf(race(t.id, level, p)), 0) / SPRINTS.length;
  const good = ([0, 1, 2] as Level[]).map((l) => avg(l, GOOD));
  const bad = ([0, 1, 2] as Level[]).map((l) => avg(l, BAD));
  assert.ok(good[0] <= 1.01 && good[1] <= 1.5 && good[2] <= 2.6, `good: ${good}`);
  assert.ok(bad[1] >= 4.5 && bad[2] >= 7, `bad: ${bad}`);
  assert.ok(bad[0] < bad[1] && bad[1] <= bad[2] && bad[0] > 1, `bad: ${bad}`);
});

test('the road is never shut, and every race ends with everyone home', () => {
  for (const t of SPRINTS) {
    let n = 0;
    const r = race(t.id, 2, GOOD, (run) => {
      if (run.state !== 'go' || n++ % 30) return;
      // Any stretch of road ahead you'd have to fit through has a way through.
      const half = run.track.halfAt(run.s) - 2;
      for (let d = 5; d < 120; d += 12) {
        const near = run.field!.rivals.filter((q) => Math.abs(q.s - run.s - d) < 9);
        let free = false;
        for (let x = -half; x <= half && !free; x += 0.5) free = near.every((q) => Math.abs(q.x - x) > RACE.w);
        assert.ok(free, `${t.id} shut at ${run.s | 0}`);
      }
    });
    const st = r.field!.standings();
    assert.equal(st.length, 8);
    for (const o of st) assert.ok(o.time > 40 && o.time < 200);
    for (const q of r.field!.rivals) assert.ok(Number.isFinite(q.s + q.x + q.y + q.v) && Math.abs(q.x) < 30);
  }
});

test('nobody is shoved when there is a wall coming', () => {
  const push = (wall: boolean) => {
    const { r, q, i } = duel(6, 0, 3);
    if (wall) r.items = [{ kind: 'pillar', s: r.s + 150, x: -8, y: 0, w: 3 } as Run['items'][number]];
    q.vx = -26;
    r.x = 0;
    const was = r.vx;
    r.step(DT, i);
    return Math.abs(r.vx - was);
  };
  assert.ok(push(false) > 4, 'a clear road: they lean on you');
  assert.ok(push(true) < 0.5, 'a wall ahead: they do not');
});

test('a tow charges behind them and throws you when you pull out', () => {
  const { r, q, f, i } = duel(1, 22);
  for (let t = 0; t < 1.8; t += DT) {
    q.s = q.true = r.s + 22;
    q.x = q.goal = r.x;
    r.step(DT, i);
  }
  assert.ok(f.draft > 0.95 && f.drafting === 1);
  q.x = q.goal = 14;
  q.s = r.s + 22;
  r.padT = 0;
  r.step(DT, i);
  assert.ok(r.padT > 0.8, 'the slingshot');
  assert.equal(f.drafting, -1);
});

test('rivals can be shot round, get up again, and are not a villain kill', () => {
  const { r, q, i } = duel(2, 60);
  i.fire = true;
  let spun = 0;
  for (let t = 0; t < 7; t += DT) {
    if (q.state === 'race') q.s = q.true = r.s + 60;
    r.x = q.x;
    r.step(DT, i);
    if (q.state === 'spin' && !spun) spun = t;
  }
  assert.ok(spun > 1.5 && spun < 6, `took ${spun}`);
  assert.equal(q.state, 'race');
  assert.equal(r.stats.kills, 0);
  assert.ok(r.stats.spins >= 1 && r.chain >= 1);
});

test('streaks: 5, 11 and 20, then round again; the slot keeps the better one', () => {
  assert.deepEqual(STREAKS.map((s) => s.at), [5, 11, 20]);
  assert.equal(earned(0, 4), -1);
  assert.equal(earned(4, 5), 0);
  assert.equal(earned(5, 6), -1);
  assert.equal(earned(8, 11), 1);
  assert.equal(earned(18, 21), 2);
  assert.equal(earned(20, 25), 0);
  assert.equal(earned(39, 40), 2);
  for (let c = 0; c < 40; c++) {
    const n = nextUp(c);
    assert.ok(n.need > 0 && earned(c, c + n.need) === n.i, `after ${c}`);
  }
});

test('a wreck empties the chain but not the slot', () => {
  const { r } = duel(0, -300);
  for (let k = 0; k < 5; k++) r.takedown();
  assert.equal(r.held, 0);
  r.takedown();
  r.damage(9999, true);
  assert.equal(r.chain, 0);
  assert.equal(r.held, 0);
});

test('HUSH clears what can be switched off; DAYBREAK clears everything and hurts a boss without ending it', () => {
  const use = (held: number, sec: number) => {
    const { r, i } = duel(0, 90);
    const it = (kind: string, d: number) => ({ kind, s: r.s + d, x: 12, y: 2, w: 3 }) as Run['items'][number];
    r.load(r.def, r.track, [it('mine', 260), it('laser', 300), it('pillar', 420)]);
    r.held = held;
    i.streak = true;
    r.step(DT, i);
    i.streak = false;
    for (let t = 0; t < sec; t += DT) r.step(DT, i);
    return r;
  };
  const hush = use(1, 1);
  assert.deepEqual([...hush.gone].slice(0, 3), [1, 1, 0]);
  assert.equal(hush.held, -1);
  const day = use(2, STREAK.dayWait + 2);
  assert.equal(day.gone[2], 1);
  assert.ok(day.stats.spins >= 1);
  assert.equal(day.chain, 0, 'a streak does not pay for the next one');
  const { r, i } = duel(0, -300);
  const boss = r.spawnFoe('aureon', 0, 1)!;
  boss.guard = 0;
  r.held = 2;
  i.streak = true;
  r.step(DT, i);
  i.streak = false;
  for (let t = 0; t < 7; t += DT) r.step(DT, i);
  assert.ok(boss.hp < boss.max * 0.85 && boss.hp > 0, `boss at ${boss.hp / boss.max}`);
});

test('the race keeps its own book and the solo one stays as it was', () => {
  const s = freshSave();
  const t = SPRINTS[0];
  bankRace(s, t, { time: 70, score: 100, splits: [20, 40, 70], kills: 0 });
  const solo = JSON.stringify(s.best);
  const a = bankField(s, t, { time: 60, place: 3, level: 1, score: 500, kills: 0 });
  assert.equal(JSON.stringify(s.best), solo);
  assert.ok(!a.firstWin && a.medal === 0 && a.prevPlace === 0);
  const b = bankField(s, t, { time: 61, place: 1, level: 1, score: 500, kills: 0 });
  assert.ok(b.firstWin && b.credits > a.credits);
  assert.ok(!bankField(s, t, { time: 61, place: 1, level: 0, score: 500, kills: 0 }).firstWin, 'an easier win is not a first');
  assert.deepEqual(s.race[t.id], { place: 1, won: 2, time: 60, score: 500 });
  // Racing alone opens the next events.
  const f = freshSave();
  assert.ok(!unlocked(f, TRACKS[1]));
  bankField(f, t, { time: 90, place: 8, level: 0, score: 1, kills: 0 });
  assert.ok(unlocked(f, TRACKS[1]) && unlocked(f, TRACKS[2]));
});

test('saves from before there was a class load whole', () => {
  const old = { xp: 900, credits: 1234, craft: 'manta', gun: 'pulse', perk: 'none', paint: 'signal', owned: ['manta', 'signal'], levels: { engine: 2 }, best: { skyline: { time: 64, score: 5, medal: 3, splits: [1, 2, 3] } }, survival: { dist: 5000, score: 1, stage: 1 }, runs: 9, kills: 40, taught: true, met: ['volta'] };
  const s = parseSave(JSON.stringify(old));
  assert.equal(s.credits, 1234);
  assert.equal(s.craft, 'manta');
  assert.equal(s.levels.engine, 2);
  assert.equal(s.best.skyline.time, 64);
  assert.equal(s.best.skyline.medal, 3);
  assert.equal(s.survival.dist, 5000);
  assert.deepEqual([s.race, s.told], [{}, []]);
  assert.equal(parseSettings('{"music":0.2}').level, 0);
  assert.equal(parseSettings('{"level":2}').level, 2);
  assert.equal(parseSettings('{"level":9}').level, 0);
  assert.deepEqual(parseSave('{"race":{"skyline":{"place":0,"time":5},"lumen":{"place":2,"time":61,"won":7}}}').race, { lumen: { place: 2, time: 61, won: 3, score: 0 } });
  assert.equal(LEVELS.length, 3);
});
