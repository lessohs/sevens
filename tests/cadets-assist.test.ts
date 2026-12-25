// CADETS' help with obstacles: that it does help, that it leaves you alone when you don't need it, that "off" is off,
// and that the lit lane on the road always leads somewhere you can really go.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assist, gapAt, type Assist, type Gap } from '../src/games/cadets/core/assist.ts';
import { bot } from '../src/games/cadets/core/bot.ts';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { DT, FLY, newInput, Run, type Input } from '../src/games/cadets/core/run.ts';
import { parseSettings } from '../src/games/cadets/core/save.ts';
import { survivalStage, TRACKS } from '../src/games/cadets/core/tracks.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);

/** Somebody with slow hands who misses a quarter of the hops and dives. */
function slowHands(level: Assist): number {
  let crashes = 0;
  for (const def of TRACKS.filter((t) => t.kind === 'sprint')) {
    const r = new Run(def, KIT, 'race', false, 0);
    const raw = newInput();
    const o = newInput();
    const late: Input[] = [];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let skip = false;
    let was = false;
    for (let t = 0; t < 200 && r.state !== 'finish'; t += DT) {
      bot(r, raw, 0.35);
      late.push({ ...raw });
      if (late.length > 26) Object.assign(o, late.shift());
      const act = o.hop || o.dive;
      if (act && !was) skip = rnd() < 0.25;
      was = act;
      if (skip) o.hop = o.up = o.dive = false;
      assist(r, o, level);
      r.step(DT, o);
      assert.ok(Number.isFinite(r.x) && Number.isFinite(r.y) && Math.abs(o.steer) <= 1);
    }
    crashes += r.stats.crashes;
  }
  return crashes;
}

test('the more help, the fewer crashes', () => {
  const [off, some, full] = [slowHands(0), slowHands(1), slowHands(2)];
  assert.ok(some < off * 0.8, `some ${some} against ${off}`);
  assert.ok(full < some && full < off * 0.5, `full ${full} against ${off}`);
});

test('off changes nothing, and nothing is done on a clear road', () => {
  const r = new Run(TRACKS[0], KIT, 'race');
  r.state = 'go';
  r.v = 180;
  r.s = 500;
  const o = { ...newInput(), steer: 0.4, boost: true };
  const was = { ...o };
  assist(r, o, 0);
  assert.deepEqual(o, was);
  r.items = [];
  r.gone = new Uint8Array(0);
  r.cursor = 0;
  for (const level of [1, 2] as const) assert.deepEqual(assist(r, { ...was }, level), was);
});

test('it never hops or dives for you unless you asked for all of it', () => {
  for (const kind of ['low', 'beam'] as const) {
    const r = new Run(TRACKS[0], KIT, 'race');
    const i = r.items.findIndex((q) => q.kind === kind && q.scene < 0 && q.w > 14);
    r.state = 'go';
    r.v = 180;
    r.s = r.items[i].s - 180 * 0.1;
    r.cursor = i;
    const some = assist(r, newInput(), 1);
    assert.ok(!some.hop && !some.dive);
    const full = assist(r, newInput(), 2);
    assert.equal(full.hop, kind === 'low');
    assert.equal(full.dive, kind === 'beam');
  }
});

test('the lit lane through every wall on every track is clear, and wide enough', () => {
  const g: Gap = { x: 0, w: 0 };
  let walls = 0;
  for (const def of [...TRACKS, survivalStage(3, 2), survivalStage(8, 7)]) {
    const r = new Run(def, KIT, 'race');
    r.items.forEach((it, i) => {
      if ((it.kind !== 'pillar' && it.kind !== 'laser') || it.scene >= 0) return;
      walls++;
      for (const from of [-12, 0, 12]) {
        assert.ok(gapAt(r, i, 0, from, 0, g), `${def.id} at ${it.s.toFixed(0)}: no way through`);
        const x = Math.min(g.x + g.w, Math.max(g.x - g.w, from));
        assert.ok(Math.abs(x) <= r.track.halfAt(it.s) - FLY.rail + 1e-6);
        for (const q of r.items) if (Math.abs(q.s - it.s) < 4 && (q.kind === 'pillar' || q.kind === 'laser')) assert.ok(Math.abs(q.x - x) - q.w > 1.8, `${def.id} at ${it.s.toFixed(0)}: lane runs into a wall`);
      }
    });
  }
  assert.ok(walls >= 15, `${walls} walls`);
});

test('settings from before this existed get the usual help, and a choice is kept', () => {
  const old = parseSettings('{"music":0.2,"level":1}');
  assert.deepEqual([old.assist, old.signs, old.music, old.level], [1, true, 0.2, 1]);
  const mine = parseSettings('{"assist":0,"signs":false}');
  assert.deepEqual([mine.assist, mine.signs], [0, false]);
  assert.equal(parseSettings('{"assist":9}').assist, 1);
});
