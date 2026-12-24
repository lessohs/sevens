// CADETS set pieces: there's one on every track, each different; they land in front of you at any speed; you're always
// shown where; there's always a way through; and they leave the rest of the course as it was.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/games/cadets/core/bot.ts';
import { buildCourse } from '../src/games/cadets/core/course.ts';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { DT, FLY, newInput, Run } from '../src/games/cadets/core/run.ts';
import { roomFor, SCENE, SCENES, type SceneId } from '../src/games/cadets/core/scenes.ts';
import { Track } from '../src/games/cadets/core/track.ts';
import { survivalStage, TRACKS } from '../src/games/cadets/core/tracks.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);

/** Drops you onto the road `back` metres before a set piece with nothing else going on. */
function before(track: number, n: number, back: number, v: number, x: number, fights = false) {
  const def = fights ? TRACKS[track] : { ...TRACKS[track], fights: [], boss: undefined };
  const r = new Run(def, KIT, 'race');
  r.state = 'go';
  r.s = r.scenes[n].s - back;
  r.v = v;
  r.x = x;
  return { r, q: r.scenes[n] };
}
const each = (f: (track: number, n: number, id: SceneId) => void) => TRACKS.forEach((t, i) => t.scenes!.forEach((q, n) => f(i, n, q.id)));

test('every track has a set piece where there is room for it, and no two are the same', () => {
  const seen = new Set<string>();
  each((i, n, id) => {
    const def = TRACKS[i];
    const track = new Track(def.segs);
    assert.ok(!seen.has(id), id);
    seen.add(id);
    assert.equal(SCENES[id].world, def.world);
    assert.ok(roomFor(def, track, def.scenes![n].s, SCENES[id].len), `${def.name}: no room for ${id}`);
  });
  assert.equal(seen.size, Object.keys(SCENES).length);
});

test('the rest of the course is what it always was', () => {
  for (const def of TRACKS) {
    const r = new Run(def, KIT, 'race');
    const was = buildCourse(def, new Track(def.segs)).filter((i) => !r.scenes.some((q) => i.s >= q.s - SCENE.clear[0] && i.s <= q.s + q.def.len + SCENE.clear[1]));
    assert.deepEqual(r.items.filter((i) => i.scene < 0), was);
  }
});

test('they land right in front of you however fast you arrive, and you are shown where first', () => {
  each((i, n, id) => {
    for (const v of [130, 262]) {
      const { r, q } = before(i, n, 1900, v, 0);
      const input = newInput();
      let hit = NaN;
      const shown = new Map<number, number>();
      for (let t = 0; t < 40 && r.s < q.s + q.def.len; t += DT) {
        r.v = v;
        r.grace = 1;
        const was = q.phase;
        r.step(DT, input);
        if (was === 1 && q.phase === 2) hit = q.s - r.s;
        for (let k = q.i0; k < q.i1; k++) if (r.looming(k) && !shown.has(k)) shown.set(k, r.time);
        for (let k = q.i0; k < q.i1; k++) {
          const it = r.items[k];
          if (it.kind === 'ring' || it.kind === 'pad' || Math.abs(it.s - r.s - 4) > 3) continue;
          assert.notEqual(r.gone[k], 2, `${id}: ${it.kind} lands on top of you at ${v}`);
          assert.ok(r.time - shown.get(k)! > 0.95, `${id}: only ${(r.time - shown.get(k)!).toFixed(2)} s of warning at ${v}`);
        }
      }
      assert.ok(Math.abs(hit - SCENE.hit) < 4, `${id} hit ${hit} m ahead`);
    }
  });
});

test('there is always a way through', () => {
  each((i, n, id) => {
    let hurt = 0;
    let runs = 0;
    for (const skill of [1, 0.5, 0.3])
      for (const v of [120, 165, 205, 255])
        for (const x of [-12, 0, 12])
          for (const boost of [false, true]) {
            const { r, q } = before(i, n, 700, v, x);
            const input = newInput();
            let base = 0;
            for (let t = 0; t < 20 && r.s < q.s + q.def.len + 80; t += DT) {
              // Only what the set piece does counts: it drops in beside whatever the course had before it.
              if (r.s < q.s - 60) base = r.stats.crashes;
              bot(r, input, skill);
              input.over = false;
              input.boost = boost;
              if (boost) r.boost = 100;
              r.step(DT, input);
            }
            runs++;
            hurt += r.stats.crashes - base;
          }
    assert.ok(hurt === 0, `${id}: ${hurt} crashes in ${runs}`);
  });
});

test('nothing solid shuts the whole road, and nobody shoots while it comes down', () => {
  each((i, n, id) => {
    const { r, q } = before(i, n, 10, 200, 0);
    const half = r.track.halfAt(q.s) - FLY.rail;
    for (let k = q.i0; k < q.i1; k++) {
      const row = r.items.slice(q.i0, q.i1).filter((o) => Math.abs(o.s - r.items[k].s) < 30 && o.kind === 'pillar');
      let free = 0;
      let best = 0;
      for (let x = -half; x <= half; x += 0.25) {
        free = row.every((o) => Math.abs(o.x - x) > o.w + 1.8) ? free + 0.25 : 0;
        best = Math.max(best, free);
      }
      assert.ok(best >= 5, `${id}: ${best} m of road left`);
    }
  });
  const { r, q } = before(0, 0, 500, 200, 0, true);
  const input = newInput();
  while (q.phase < 2) r.step(DT, input);
  assert.ok(r.busy > r.time);
});

test('the ring: thrown across the gap, whatever you do, and set down on the far side', () => {
  const i = TRACKS.findIndex((t) => t.id === 'halo-break');
  for (const v of [90, 160, 255])
    for (const press of ['none', 'hop', 'dive'] as const) {
      const { r, q } = before(i, 0, 500, v, -4);
      const g = q.def.gap!;
      const input = newInput();
      let top = 0;
      while (r.s < q.s + g[1] + 30) {
        input.hop = press === 'hop';
        input.dive = press === 'dive';
        r.step(DT, input);
        if (r.s > q.s + g[0] + 4 && r.s < q.s + g[1]) assert.ok(r.air && r.y >= FLY.hover - 0.01);
        top = Math.max(top, r.y);
      }
      assert.ok(top > SCENE.leap);
      assert.ok(!r.leaping);
    }
});

test('Survival gets them too, only where there is room', () => {
  let n = 0;
  for (let seed = 1; seed <= 12; seed++)
    for (let stage = 0; stage < 5; stage++) {
      const def = survivalStage(seed * 7919, stage);
      if (!def.scenes) continue;
      n++;
      assert.ok(roomFor(def, new Track(def.segs), def.scenes[0].s, SCENES[def.scenes[0].id].len));
      assert.equal(SCENES[def.scenes[0].id].world, def.world);
    }
  assert.ok(n >= 20, `only ${n} of 60 stages`);
});
