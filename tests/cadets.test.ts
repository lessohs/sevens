// CADETS, the parts that are just sums: track shapes, what's laid on them, scoring, medals, saves, ghosts, money.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEAM_Y, buildCourse, FIGHT_CLEAR, LOW_H } from '../src/games/cadets/core/course.ts';
import { CRAFT, loadout, NO_LEVELS, rankOf, RANKS } from '../src/games/cadets/core/craft.ts';
import { fmtDelta, fmtTime } from '../src/games/cadets/core/math.ts';
import {
  bankRace, bankSurvival, buy, buyLevel, freshSave, ghostAt, ghostTime, medalFor, packGhost, parseSave, parseSettings, unlocked, unpackGhost,
} from '../src/games/cadets/core/save.ts';
import { LEAD_IN, newFrame, STEP, Track } from '../src/games/cadets/core/track.ts';
import { survivalStage, TRACKS, type TrackDef } from '../src/games/cadets/core/tracks.ts';

const all: TrackDef[] = [...TRACKS, ...Array.from({ length: 16 }, (_, i) => survivalStage(100 + i * 37, i))];

test('every track is smooth, square and the same every time', () => {
  for (const def of all) {
    const t = new Track(def.segs);
    const u = new Track(def.segs);
    assert.deepEqual(t.pos, u.pos, `${def.name}: same segments, same road`);
    const f = newFrame();
    const g = newFrame();
    for (let s = -LEAD_IN + 8; s < t.length + 400; s += 3) {
      t.frame(s, f);
      t.frame(s + 1, g);
      for (const v of [f.px, f.py, f.pz, f.tx, f.ux, f.rx, f.half]) assert.ok(Number.isFinite(v), `${def.name} at ${s}`);
      // Unit axes, at right angles.
      assert.ok(Math.abs(Math.hypot(f.tx, f.ty, f.tz) - 1) < 1e-3);
      assert.ok(Math.abs(Math.hypot(f.ux, f.uy, f.uz) - 1) < 1e-3);
      assert.ok(Math.abs(f.tx * f.ux + f.ty * f.uy + f.tz * f.uz) < 1e-3);
      // No jumps, and no kinks: a metre on is about a metre away (a corkscrew's outside is a bit more).
      const d = Math.hypot(g.px - f.px, g.py - f.py, g.pz - f.pz);
      assert.ok(d > 0.5 && d < 1.45, `${def.name} at ${s}: ${d.toFixed(2)} m in a metre`);
      assert.ok(f.tx * g.tx + f.ty * g.ty + f.tz * g.tz > 0.995, `${def.name} kinks at ${s}`);
      assert.ok(f.half >= 15 && f.half <= 25);
    }
  }
});

test('a track never runs through itself', () => {
  const f = newFrame();
  for (const def of all) {
    const t = new Track(def.segs);
    const pts: [number, number, number, number][] = [];
    for (let s = -200; s < t.length + 300; s += 16) {
      t.frame(s, f);
      pts.push([f.px, f.py, f.pz, s]);
    }
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) {
        if (pts[j][3] - pts[i][3] < 200) continue;
        const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1], pts[i][2] - pts[j][2]);
        assert.ok(d > 34, `${def.name}: ${pts[i][3]} and ${pts[j][3]} are ${d.toFixed(0)} m apart`);
      }
  }
});

test('the course is laid the same way each time, and always leaves a way through', () => {
  for (const def of all) {
    const t = new Track(def.segs);
    const a = buildCourse(def, t);
    assert.deepEqual(a, buildCourse(def, t));
    assert.ok(a.length > 60, `${def.name} has something on it`);
    const solid = a.filter((i) => ['pillar', 'laser', 'low', 'beam'].includes(i.kind));
    const rows = new Map<number, typeof solid>();
    for (const i of solid) rows.set(i.s, [...(rows.get(i.s) ?? []), i]);
    for (const [s, row] of rows) {
      const half = t.halfAt(s) - 2.1;
      let best = 0;
      let run = 0;
      for (let x = -half; x <= half; x += 0.25) {
        const blocked = row.some((i) => (i.kind === 'pillar' || i.kind === 'laser') && Math.abs(i.x - x) < i.w + 1.8) || Math.abs(x) < t.island(s) + 2.1 * Math.sign(t.island(s));
        run = blocked ? 0 : run + 0.25;
        best = Math.max(best, run);
      }
      assert.ok(best >= 3, `${def.name} at ${s.toFixed(0)}: only ${best} m to fly through`);
    }
    // Loops, corkscrews and the start of fights are kept clear of anything solid.
    for (const i of solid) {
      assert.ok(!t.within(t.loops, i.s) && !t.within(t.corks, i.s), `${def.name}: ${i.kind} in a showpiece`);
      if (t.within(t.forks, i.s, 130)) continue;
      for (const f of def.fights) {
        const at = f.at * t.length;
        assert.ok(i.s < at - FIGHT_CLEAR.before || i.s > at + 420, `${def.name}: ${i.kind} at ${i.s.toFixed(0)} in the fight at ${at.toFixed(0)}`);
      }
    }
  }
  assert.ok(LOW_H > BEAM_Y - 1, 'a hop and a dive are different answers');
});

test('medals and times', () => {
  const t = TRACKS[0];
  for (const d of TRACKS) assert.ok(d.medals.gold < d.medals.silver && d.medals.silver < d.medals.bronze, d.id);
  assert.equal(medalFor(t, t.medals.gold), 3);
  assert.equal(medalFor(t, t.medals.gold + 0.001), 2);
  assert.equal(medalFor(t, t.medals.bronze + 0.001), 0);
  assert.equal(medalFor(t, 0), 0);
  assert.equal(fmtTime(74.0005), '1:14.001');
  assert.equal(fmtTime(59.9996), '1:00.000');
  assert.equal(fmtTime(Infinity), '--:--.---');
  assert.equal(fmtDelta(-0.416), '−0.42');
  assert.equal(fmtDelta(12.34), '+12.3');
});

test('a finished race is banked once, properly', () => {
  const s = freshSave();
  const t = TRACKS[0];
  const run = { time: t.medals.silver - 0.1, score: 45000, splits: [1, 2, 3, 4], kills: 9 };
  const a = bankRace(s, t, run);
  assert.equal(a.medal, 2);
  assert.ok(a.record && a.newMedal && a.credits > 0 && a.xp > 0);
  assert.equal(s.best[t.id].time, run.time);
  // Slower: pays less, changes nothing.
  const b = bankRace(s, t, { ...run, time: run.time + 5, splits: [9, 9, 9, 9] });
  assert.ok(!b.record && !b.newMedal && b.credits < a.credits);
  assert.equal(s.best[t.id].time, run.time);
  assert.deepEqual(s.best[t.id].splits, [1, 2, 3, 4]);
  // Faster: a gold, paid as the difference.
  const c = bankRace(s, t, { ...run, time: t.medals.gold - 1 });
  assert.ok(c.record && c.newMedal && c.medal === 3);
  assert.equal(c.prev, run.time);
  assert.equal(s.runs, 3);
  const v = bankSurvival(s, { dist: 5000, score: 9000, stage: 1, kills: 3 });
  assert.ok(v.record);
  assert.ok(!bankSurvival(s, { dist: 4000, score: 100, stage: 0, kills: 0 }).record);
  assert.equal(s.survival.dist, 5000);
});

test('events open in order', () => {
  const s = freshSave();
  const open = () => TRACKS.filter((t) => unlocked(s, t)).map((t) => t.id);
  assert.deepEqual(open(), ['skyline']);
  const done = (id: string) => (s.best[id] = { time: 1, score: 1, medal: 0, splits: [] });
  done('skyline');
  assert.deepEqual(open(), ['skyline', 'undercity', 'halo-break']);
  done('halo-break');
  assert.ok(open().includes('terminator') && open().includes('lumen') && !open().includes('fathom'));
  for (const t of TRACKS) done(t.id);
  assert.equal(open().length, TRACKS.length);
});

test('money: nothing for free, nothing twice', () => {
  const s = freshSave();
  assert.ok(!buy(s, 'manta', 6000, 1));
  s.credits = 7000;
  assert.ok(!buy(s, 'manta', 6000, 1), 'not until you have the rank');
  s.xp = RANKS[1].xp;
  assert.ok(buy(s, 'manta', 6000, 1));
  assert.equal(s.credits, 1000);
  assert.ok(!buy(s, 'manta', 0));
  assert.ok(!buyLevel(s, 'engine'));
  s.credits = 1e6;
  let n = 0;
  while (buyLevel(s, 'engine')) n++;
  assert.equal(n, 4);
  assert.equal(rankOf(0).name, 'CADET');
  assert.equal(rankOf(1e9).into, 1);
  for (const c of CRAFT) {
    const base = loadout(c.id, 'pulse', 'none', NO_LEVELS);
    const max = loadout(c.id, 'pulse', 'none', { engine: 4, shield: 4, weapons: 4, missiles: 4, overdrive: 4 });
    assert.ok(max.speed > base.speed && max.shield > base.shield && max.power > base.power && max.rack > base.rack && max.reload < base.reload);
    assert.ok(max.speed < 1.13, 'upgrades never make the medals meaningless');
  }
});

test('a broken save loses only what is broken', () => {
  for (const junk of [null, '', '{', '[]', '"hi"', '42', 'null', '{"best":[],"levels":null,"owned":7}']) {
    const s = parseSave(junk);
    assert.equal(s.craft, 'kestrel');
    assert.equal(s.credits, 0);
  }
  const s = parseSave(JSON.stringify({
    xp: 5000.7, credits: -50, craft: 'sovereign', gun: 'lance', owned: ['lance', 5, null], levels: { engine: 99, shield: 'x', weapons: 2 },
    best: { skyline: { time: TRACKS[0].medals.gold - 1, score: 10, medal: 0, splits: [1, 'x', 3] }, nope: { time: 3 }, lumen: { time: NaN } }, taught: 'yes', met: ['volta'],
  }));
  assert.equal(s.xp, 5000);
  assert.equal(s.credits, 0);
  assert.equal(s.craft, 'kestrel', 'never bought it');
  assert.equal(s.gun, 'lance');
  assert.deepEqual([s.levels.engine, s.levels.shield, s.levels.weapons], [4, 0, 2]);
  assert.equal(s.best.skyline.medal, 3, 'medals come from the time, not from what the file claims');
  assert.deepEqual(s.best.skyline.splits, [1, 0, 3]);
  assert.ok(!s.best.lumen && !('nope' in s.best));
  assert.equal(s.taught, false);
  assert.deepEqual(parseSave(JSON.stringify(s)), s, 'survives a round trip');
  const q = parseSettings('{"music":9,"sfx":"loud","quality":"silly","mouse":true}');
  assert.deepEqual([q.music, q.sfx, q.quality, q.mouse], [1, 0.5, 'auto', true]);
});

test('ghosts pack small and come back true', () => {
  const n = 900;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([i * 15.37, Math.sin(i * 0.1) * 13, 1.6 + (i % 7), Math.cos(i * 0.2)], i * 4);
  const text = packGhost({ craft: 'manta', paint: 'reef', n, data });
  assert.ok(text.length < 12000, `${text.length} characters for a minute and a half`);
  const g = unpackGhost(text)!;
  assert.equal(g.craft, 'manta');
  assert.equal(g.n, n);
  for (let i = 0; i < n * 4; i++) assert.ok(Math.abs(g.data[i] - data[i]) < 0.26, `${i}: ${g.data[i]} vs ${data[i]}`);
  const o = new Float32Array(4);
  assert.ok(ghostAt(g, 10.05, o));
  assert.ok(Math.abs(o[0] - 100.5 * 15.37) < 0.5);
  assert.ok(!ghostAt(g, 1000, o));
  const hint = { i: 0 };
  assert.ok(Math.abs(ghostTime(g, 500 * 15.37, hint) - 50) < 0.05);
  assert.ok(Math.abs(ghostTime(g, 20 * 15.37, hint) - 2) < 0.05, 'and back again');
  for (const bad of [null, '', '1|a|b|', '2|a|b|AAAA', '1|a|b|!!!!', '1|a|b|AAAA']) assert.equal(unpackGhost(bad), null);
  assert.equal(unpackGhost(text.replace('manta', '<img>'))!.craft, 'kestrel');
});

test('samples line up with metres', () => {
  const t = new Track(TRACKS[0].segs);
  const f = newFrame();
  t.frame(0, f);
  const i = (LEAD_IN / STEP) * 3;
  assert.ok(Math.abs(t.pos[i] - f.px) < 1e-3 && Math.abs(t.pos[i + 2] - f.pz) < 1e-3);
});
