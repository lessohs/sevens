// CADETS, the Daily Run: the same event for everyone from nothing but the date, medals that can be had every single day,
// and a book that copes with midnight, new years, clocks changing and clocks that are plain wrong.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/games/cadets/core/bot.ts';
import { dailyFor, dateOf, dayOf, fmtDay, fmtLeft, freshDaily, KEEP, logDay, shareText, streakOf, TWISTS, untilNext, weekOf } from '../src/games/cadets/core/daily.ts';
import { DT, newInput, Run } from '../src/games/cadets/core/run.ts';
import { bankDaily, freshSave, parseSave } from '../src/games/cadets/core/save.ts';
import { roomFor } from '../src/games/cadets/core/scenes.ts';
import { Track } from '../src/games/cadets/core/track.ts';
import { TRACKS } from '../src/games/cadets/core/tracks.ts';

test('day numbers follow the calendar on the wall', () => {
  assert.equal(dayOf(new Date(2026, 11, 24, 0, 0, 0)), 1);
  assert.equal(dayOf(new Date(2026, 11, 24, 23, 59, 59, 999)), 1);
  assert.equal(dayOf(new Date(2026, 11, 25)), 2);
  // Over a year end and a leap day.
  assert.equal(dayOf(new Date(2027, 0, 1)) - dayOf(new Date(2026, 11, 31)), 1);
  assert.equal(dayOf(new Date(2028, 2, 1)) - dayOf(new Date(2028, 1, 28)), 2);
  assert.equal(dayOf(new Date(2027, 2, 1)) - dayOf(new Date(2027, 1, 28)), 1);
  // Every day for five years is one more than the day before, whatever the hour.
  for (let i = 0; i < 1830; i++) assert.equal(dayOf(new Date(2026, 11, 24 + i, (i * 7) % 24, 30)), 1 + i);
  assert.deepEqual(dateOf(1), { y: 2026, m: 12, d: 24, wd: 3 });
  assert.equal(fmtDay(9), '1 JAN');
});

test('days that are 23 or 25 hours long are still one day, and the countdown knows', () => {
  const was = process.env.TZ;
  try {
    for (const [tz, y, m, d, hours] of [['America/New_York', 2027, 2, 14, 23], ['America/New_York', 2027, 10, 7, 25], ['Europe/London', 2027, 2, 28, 23], ['Australia/Lord_Howe', 2027, 3, 4, 24.5], ['Asia/Kolkata', 2027, 5, 1, 24]] as const) {
      process.env.TZ = tz;
      const start = new Date(y, m, d);
      assert.equal(untilNext(start) / 3600000, hours, `${tz} ${start.toString()}`);
      const n = dayOf(start);
      for (let t = 0; t < hours * 3600000; t += 600000) assert.equal(dayOf(new Date(start.getTime() + t)), n);
      assert.equal(dayOf(new Date(start.getTime() + hours * 3600000)), n + 1);
      assert.ok(untilNext(new Date(start.getTime() + hours * 3600000 - 1)) === 1);
    }
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
  assert.equal(fmtLeft(3600000 * 13 + 4 * 60000 + 9000), '13:04:09');
  assert.equal(fmtLeft(0), '0:00:00');
});

test('a day is the same for everyone, and no two are the same', () => {
  const seen = new Set<string>();
  for (let n = -40; n < 800; n++) {
    const a = dailyFor(n);
    assert.deepEqual(a, dailyFor(n));
    assert.notEqual(a.base.id, dailyFor(n + 1).base.id, `day ${n}: the same road two days running`);
    assert.ok(a.twists.length >= 1 && a.twists.length <= 2 && new Set(a.twists).size === a.twists.length);
    seen.add([a.base.id, a.craft, a.kit.gun, a.kit.perk, ...a.twists.map((t) => t.id)].join());
    assert.ok(a.def.seed > 0 && Number.isInteger(a.def.seed));
    // Set pieces still stand where there's room for them, whichever way the road bends.
    if (n < 40) for (const q of a.def.scenes ?? []) assert.ok(roomFor({ ...a.def, fights: a.base.fights }, new Track(a.def.segs), q.s));
  }
  assert.ok(seen.size > 780, `${seen.size} different days in 840`);
  // Eight roads in eight days, near enough, and every twist and craft turns up.
  const month = Array.from({ length: 60 }, (_, i) => dailyFor(i + 1));
  assert.equal(new Set(month.map((d) => d.base.id)).size, TRACKS.length);
  assert.equal(new Set(month.flatMap((d) => d.twists.map((t) => t.id))).size, Object.keys(TWISTS).length);
  assert.equal(new Set(month.map((d) => d.craft)).size, 5);
});

test('gold can be had on every one of the first ninety days, and turning up and cruising gets bronze', () => {
  const fly = (n: number, skill: number, boost: boolean) => {
    const D = dailyFor(n);
    const r = new Run(D.def, D.kit, 'race');
    const i = newInput();
    for (let t = 0; t < 300 && r.state !== 'finish'; t += DT) {
      bot(r, i, skill);
      if (!boost) i.boost = i.over = false;
      r.step(DT, i);
    }
    assert.equal(r.state, 'finish', `day ${n} never finished`);
    return r.finalTime;
  };
  for (let n = 1; n <= 90; n++) {
    const { gold, silver, bronze } = dailyFor(n).def.medals;
    assert.ok(gold < silver && silver < bronze);
    let best = Infinity;
    for (const k of [0.7, 0.5, 1]) if (best > gold) best = Math.min(best, fly(n, k, true));
    assert.ok(best <= gold, `day ${n} (${dailyFor(n).base.id}): best ${best.toFixed(2)}, gold ${gold}`);
    if (n % 3 === 0) assert.ok(fly(n, 0.3, false) <= bronze, `day ${n}: cruising misses bronze`);
  }
});

test('streaks: every day adds one, a missed day ends it, and a clock that jumps about takes nothing away', () => {
  const b = freshDaily();
  assert.equal(streakOf(b, 5), 0);
  assert.deepEqual(logDay(b, 5, 70, 2), { first: true, best: true, prev: 0, prevMedal: 0 });
  assert.deepEqual(logDay(b, 5, 66, 3), { first: false, best: true, prev: 70, prevMedal: 2 });
  assert.deepEqual(logDay(b, 5, 69, 2), { first: false, best: false, prev: 66, prevMedal: 3 });
  assert.deepEqual(b.log[5], { t: 66, m: 3, first: 70, goes: 3 });
  logDay(b, 6, 80, 0);
  logDay(b, 7, 80, 1);
  assert.equal(streakOf(b, 7), 3);
  assert.equal(streakOf(b, 8), 3, 'today isn’t over');
  assert.equal(streakOf(b, 9), 0, 'yesterday was missed');
  assert.equal(streakOf(b, 6), 3, 'flew west: the calendar went back a day');
  logDay(b, 9, 80, 1);
  assert.equal(streakOf(b, 9), 1);
  assert.equal(b.best, 3);
  // The clock was a decade out for one go, then put right.
  logDay(b, 4000, 80, 1);
  assert.equal(streakOf(b, 9), 1);
  logDay(b, 10, 80, 1);
  assert.equal(streakOf(b, 10), 2);
  assert.equal(b.total, 6);
  for (let n = 100; n < 100 + KEEP + 50; n++) logDay(b, n, 80, 1);
  assert.ok(Object.keys(b.log).length <= KEEP);
  assert.deepEqual(weekOf(1).map((n) => dateOf(n).wd), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(weekOf(1).includes(1) && weekOf(4).includes(1) && !weekOf(5).includes(1));
});

test('the text to share says how you did and nothing about the road', () => {
  const b = freshDaily();
  logDay(b, 12, 71.234, 2);
  assert.equal(shareText(b, 12, 12), 'CADETS Daily Run #12\n1:11.234, silver\nFirst go');
  logDay(b, 12, 65.5, 3);
  logDay(b, 13, 65.5, 0);
  assert.equal(shareText(b, 12, 13, 'https://x.y/z'), 'CADETS Daily Run #12\n1:05.500, gold\n2 goes (first go 1:11.234)\n2 days in a row\nhttps://x.y/z');
  assert.equal(shareText(b, 99, 99), '');
  const D = dailyFor(12);
  for (const secret of [D.base.name, D.base.place, D.craft, ...D.twists.map((t) => t.name)]) assert.ok(!shareText(b, 12, 13).toUpperCase().includes(secret.toUpperCase()));
});

test('the daily pays once for turning up, once for each medal, and keeps out of every other book', () => {
  const s = freshSave();
  const D = dailyFor(3);
  const a = bankDaily(s, 3, D.def, { time: D.def.medals.silver, score: 9000, kills: 4 });
  assert.equal(a.medal, 2);
  assert.ok(a.record && a.newMedal);
  const again = bankDaily(s, 3, D.def, { time: D.def.medals.silver, score: 9000, kills: 4 });
  assert.equal(a.credits - again.credits, 1000);
  assert.ok(!again.record && !again.newMedal);
  assert.equal(bankDaily(s, 3, D.def, { time: D.def.medals.gold, score: 9000, kills: 4 }).credits - again.credits, 500);
  assert.deepEqual([s.best, s.race], [{}, {}]);
  const back = parseSave(JSON.stringify(s));
  assert.deepEqual(back, s);
  // Rubbish in the book costs only the rubbish.
  const bent = parseSave(JSON.stringify({ ...s, daily: { log: { 3: s.daily.log[3], 4: { t: -1 }, x: { t: 9 }, 5: 'no', 6: { t: 60, m: 99, goes: 0 } }, best: 'lots' } }));
  assert.deepEqual(Object.keys(bent.daily.log), ['3', '6']);
  assert.deepEqual(bent.daily.log[6], { t: 60, m: 3, first: 60, goes: 1 });
});

test('saves from every earlier version load whole, and gain an empty daily book', () => {
  const first = { xp: 5200, credits: 910, craft: 'manta', gun: 'lance', perk: 'magnet', paint: 'reef', owned: ['kestrel', 'manta', 'pulse', 'lance', 'none', 'magnet', 'academy', 'reef'], levels: { engine: 2, shield: 1, weapons: 0, missiles: 0, overdrive: 3 }, best: { skyline: { time: 64.2, score: 41000, medal: 3, splits: [16, 32, 48, 64.2] }, emberglass: { time: 65.1, score: 39000, medal: 2, splits: [16, 32, 48, 65.1] } }, survival: { dist: 21000, score: 90000, stage: 2 }, runs: 14, kills: 230, taught: true, met: ['kelvane', 'highrise'] };
  const raced = { ...first, race: { skyline: { place: 1, won: 2, time: 58.4, score: 60000 } }, told: ['draft', 'streak0'] };
  for (const [name, old] of [['first', first], ['raced', raced]] as const) {
    const s = parseSave(JSON.stringify(old));
    for (const k of Object.keys(old) as (keyof typeof first)[]) if (k !== 'best' && k !== 'owned') assert.deepEqual(s[k], old[k], `${name}: ${k}`);
    assert.deepEqual([...s.owned].sort(), [...old.owned].sort());
    assert.deepEqual([s.best.skyline.time, s.best.skyline.splits, s.best.emberglass.time], [64.2, [16, 32, 48, 64.2], 65.1]);
    assert.equal(s.best.emberglass.medal, 3, 'the easier gold is given, not taken');
    assert.deepEqual(s.daily, freshDaily());
  }
});
