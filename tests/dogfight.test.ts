// Dogfight without the graphics: how planes fly, who loses one, whether every island can be flown, and whole matches,
// alone and with friends over a slow connection.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { Brain } from '../src/games/dogfight/bots.ts';
import { Core, type Link, type News, type Plane } from '../src/games/dogfight/core.ts';
import { FLY, fly, idle, launch, Look, newBody } from '../src/games/dogfight/flight.ts';
import { CARRIER, Island } from '../src/games/dogfight/map.ts';
import { styleOf } from '../src/games/dogfight/looks.ts';
import { EVENTS, HP, LIVES, MAPS, newPilot, PLANES, ranking, safeSpots, stormRadius, takePlanes } from '../src/games/dogfight/rules.ts';
import { courseTargets } from '../src/games/dogfight/targets.ts';
import { Bests, Run, stopwatch } from '../src/games/dogfight/trial.ts';

const DT = 1 / 60;
const solo: Link = { id: 1, host: true, hostId: 1, members: [{ id: 1, name: 'Me' }], send() {} };

function flyFor(seconds: number, set: (c: ReturnType<typeof idle>, t: number) => void, speed = 84) {
  const b = newBody(), c = idle();
  launch(b, new Vector3(0, 200, 0), new Vector3(0, 0, -1), speed);
  for (let t = 0; t < seconds; t += DT) {
    c.dodge = 0;
    set(c, t);
    fly(b, c, PLANES[2], null, DT);
  }
  return b;
}

test('a plane goes where you point it', () => {
  const to = new Vector3(1, 0.2, 0).normalize(), b = flyFor(3, (c) => c.aim.copy(to));
  assert.ok(new Vector3(0, 0, -1).applyQuaternion(b.q).angleTo(to) < 0.05, 'nose on the aim');
  assert.ok(b.v.clone().normalize().angleTo(to) < 0.12, 'and flying that way');
});

test('hands off, it cruises level; W is faster, S slower, boost fastest', () => {
  const off = flyFor(6, () => {}), fast = flyFor(6, (c) => (c.thr = 1)), slow = flyFor(6, (c) => (c.thr = -1)), boost = flyFor(1.4, (c) => (c.boost = true));
  assert.ok(Math.abs(off.v.length() - FLY.cruise) < 4);
  assert.ok(Math.abs(off.p.y - 200) < 3);
  assert.ok(slow.v.length() < off.v.length() - 20 && off.v.length() < fast.v.length() - 12 && fast.v.length() < boost.v.length());
});

test('diving gains speed and climbing costs it', () => {
  const dive = flyFor(2, (c) => c.aim.set(0, -0.8, -0.6)), climb = flyFor(2, (c) => c.aim.set(0, 0.8, -0.6));
  assert.ok(dive.v.length() > climb.v.length() + 25);
});

test('a barrel roll goes sideways and ends the right way up', () => {
  const b = flyFor(1.6, (c, t) => (c.dodge = t < DT ? 1 : 0));
  assert.ok(b.p.x > 8, `moved ${b.p.x}`);
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(b.q).y > 0.97);
});

test('A and D tip the plane onto a wing without turning it', () => {
  const b = flyFor(1.2, (c) => (c.tip = 1));
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(b.q).x > 0.95);
  assert.ok(Math.abs(b.p.x) < 2);
});

test('the view can loop, and rights itself afterwards', () => {
  const l = new Look();
  for (let i = 0; i < 60; i++) l.move(0, -Math.PI / 60);
  assert.ok(l.aim.z > 0.99, 'pulled half a loop');
  assert.ok(l.up.y < -0.9, 'and is upside down');
  for (let i = 0; i < 240; i++) l.settle(DT);
  assert.ok(l.up.y > 0.99);
});

test('the bottom half lose a plane, but never the last one', () => {
  const ps = [5, 4, 3, 2, 1].map((s, i) => Object.assign(newPilot(i + 1, `P${i}`, false, 0, i), { score: s, lives: i === 4 ? 1 : 3 }));
  takePlanes(ps, 'range');
  assert.deepEqual(ps.map((p) => p.lives), [3, 3, 3, 2, 1]);
  assert.equal(safeSpots(2), 1);
});

test('finishers beat non-finishers, and the last one flying beats everyone', () => {
  const [a, b, c] = [1, 2, 3].map((i) => newPilot(i, `P${i}`, false, 0, i));
  Object.assign(a, { score: 43, done: 90 });
  Object.assign(b, { score: 43, done: 80 });
  c.score = 42;
  assert.deepEqual(ranking([a, b, c], 'course').map((p) => p.id), [2, 1, 3]);
  Object.assign(a, { lives: 0, out: 50 });
  Object.assign(b, { lives: 0, out: 70 });
  assert.deepEqual(ranking([a, b, c], 'fight').map((p) => p.id), [3, 2, 1]);
});

test('the storm always finishes the fight', () => {
  assert.ok(stormRadius(0) > 800);
  assert.equal(stormRadius(EVENTS[2].cap), 0);
});

test('every island can be flown: the way round is clear and the deck has room', () => {
  for (const seed of [1, 3, 4, 77, 90210, ...MAPS.map((m) => m.seed)]) {
    const isle = new Island(seed), n = { d: 0, n: new Vector3() }, p = new Vector3();
    assert.ok(isle.gates.length >= 15);
    for (const s of [0.25, 0.5, 0.75]) assert.ok(Number.isFinite(isle.along(s * isle.length, p).x));
    for (let s = 0; s < isle.length; s += 6) {
      isle.near(isle.along(s, p), 0, n);
      assert.ok(n.d > 0.5, `island ${seed} is blocked ${Math.round(s)} m round (${n.d.toFixed(1)})`);
    }
    const spots = Array.from({ length: 12 }, (_, i) => isle.deckSpot(i).p);
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => assert.ok(a.distanceTo(b) > 9)));
    assert.ok(spots[0].y > CARRIER.deck);
  }
});

test('the same seed makes the same island', () => {
  const a = new Island(42), b = new Island(42);
  assert.deepEqual(a.gates[7].p.toArray(), b.gates[7].p.toArray());
  assert.equal(a.ground(120, -340), b.ground(120, -340));
});

test('a whole match alone ends with one winner', () => {
  let t = 0;
  const core = new Core(solo, () => t, 5, 6);
  assert.equal(core.match.pilots.length, 6);
  core.start();
  const seen = new Set<string>();
  while (core.match.phase !== 'podium' && t < 700) {
    t += DT;
    core.advance();
    for (const n of core.news.splice(0)) seen.add(n.k);
    for (const p of core.planes.values()) assert.ok(Number.isFinite(p.body.p.length()));
  }
  assert.equal(core.match.phase, 'podium');
  assert.ok(core.pilot(core.match.winner));
  assert.ok(core.match.pilots.filter((p) => !p.out).length <= 1);
  for (const k of ['shot', 'hit', 'down', 'pop', 'gate', 'finish', 'spawn'] satisfies News['k'][]) assert.ok(seen.has(k), `never saw ${k}`);
  assert.ok(core.match.pilots.every((p) => p.lives >= 0 && p.lives <= LIVES));
  // And round again on a new island.
  const old = core.match.seed;
  while ((core.match.phase as string) !== 'lobby') {
    t += DT;
    core.advance();
  }
  assert.notEqual(core.match.seed, old);
});

test('the first ring counts straight off the deck', () => {
  for (const seed of [1, 2, 5, 9]) {
    let t = 0;
    const core = new Core(solo, () => t, seed, 12), through = new Set<number>();
    core.start();
    while (core.eventTime < 3) {
      t += DT;
      core.advance();
      for (const n of core.news.splice(0)) {
        if (n.k === 'gate') through.add(n.id);
      }
    }
    assert.ok(through.size >= 11, `${through.size} of 12 got the first ring on island ${seed}`);
  }
});

test('dozing off at GO still gets you launched', () => {
  let t = 0;
  const core = new Core(solo, () => t, 5, 2);
  core.start();
  for (; t < 6; t += DT) core.advance();
  t += 6;
  for (let i = 0; i < 60; i++, t += DT) core.advance();
  assert.ok(core.me!.body.v.length() > 40);
});

/** A room with a slow connection: messages arrive `lag` seconds late, on computers whose clocks disagree. */
function roomOf(n: number, lag: number) {
  let t = 0, host = 1;
  const people = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}` })), post: { at: number; to: number; from: number; data: string }[] = [];
  let most = 0;
  const cores = people.map(({ id }) => {
    const link: Link = {
      id, get host() { return host === id; }, get hostId() { return host; }, members: people,
      send: (data, to) => {
        const s = JSON.stringify(data);
        most = Math.max(most, s.length);
        for (const p of people) if (p.id !== id && (!to || to === p.id)) post.push({ at: t + lag * (0.7 + 0.6 * ((post.length * 7) % 10) / 10), to: p.id, from: id, data: s });
      },
    };
    return new Core(link, () => t + id * 100, 100 + id, 6);
  });
  return {
    cores, get most() { return most; },
    run(seconds: number) {
      for (const end = t + seconds; t < end;) {
        t += DT;
        for (let i = 0; i < post.length; i++) if (post[i].at <= t) {
          const [m] = post.splice(i--, 1);
          cores.find((c) => c.link.id === m.to)?.receive(m.from, JSON.parse(m.data));
        }
        for (const c of cores) c.advance();
      }
    },
    quit(id: number) {
      people.splice(people.findIndex((p) => p.id === id), 1);
      cores.splice(cores.findIndex((c) => c.link.id === id), 1);
      host = people[0].id;
      for (const c of cores) c.members();
    },
  };
}

test('friends see the same match, and it survives the host leaving', () => {
  const r = roomOf(3, 0.08), [a, b, c] = r.cores;
  r.run(3);
  assert.ok(b.ready && c.ready);
  assert.equal(b.match.seed, a.match.seed);
  assert.equal(b.isle.seed, a.isle.seed);
  b.pick(6);
  r.run(1);
  assert.equal(a.pilot(2)!.plane, 6);
  a.start();
  r.run(12);
  assert.equal(b.match.phase, 'live');
  assert.ok(Math.abs(a.now - b.now) < 0.06, `clocks ${a.now - b.now}`);
  for (const id of [1, 2, 3, -1]) {
    const x = a.planes.get(id)!, y = c.planes.get(id)!;
    if (!x.dead && !y.dead) assert.ok(x.body.p.distanceTo(y.body.p) < 14, `plane ${id} is ${x.body.p.distanceTo(y.body.p).toFixed(1)} m out`);
  }
  assert.ok(r.most < 8192, `biggest message ${r.most}`);
  // Someone fires at someone: the one who's hit takes the damage, everyone hears of the crash.
  const bots = a.match.pilots.filter((p) => p.bot).length;
  r.quit(1);
  r.run(4);
  assert.ok(b.link.host);
  assert.equal(b.pilot(1), undefined);
  assert.equal(b.match.pilots.filter((p) => p.bot).length, bots);
  const bot = b.match.pilots.find((p) => p.bot)!.id, was = b.planes.get(bot)!.body.p.clone();
  r.run(2);
  assert.ok(b.planes.get(bot)!.dead || b.planes.get(bot)!.body.p.distanceTo(was) > 30, 'the new host flies the bots');
  assert.equal(c.match.phase, b.match.phase);
});

test('nonsense from the room is ignored', () => {
  const r = roomOf(2, 0.02), [a, b] = r.cores;
  r.run(2);
  a.start();
  r.run(9);
  const hp = a.me!.hp, lives = a.myPilot!.lives;
  for (const junk of [null, 5, 'x', {}, { t: 's' }, { t: 's', c: 1, a: [[1, 2]], e: [['k', 1, 0, 0]] }, { t: 'm', c: 1, m: null }, { t: 's', c: a.now, a: [[2, ...Array(17).fill(NaN)]] }, { t: 'me', plane: 99 }]) {
    a.receive(2, junk);
    b.receive(9, junk);
  }
  assert.ok(!a.me!.dead && a.me!.hp >= hp - 1, 'nobody else can crash your plane');
  assert.equal(a.myPilot!.lives, lives);
  r.run(1);
  assert.equal(a.match.phase, 'live');
});

// --- Arena, trials and maps ---------------------------------------------------------------------------------------

/** Plays until `done` (or too long), with `me` flown by a computer pilot that never misses a beat. */
function play(core: Core, tick: () => void, done: () => boolean, most = 400, heard: (n: News) => void = () => {}) {
  const brain = new Brain(7, 99);
  (brain as { skill: number }).skill = 1;
  for (let i = 0; i < most * 60 && !done(); i++) {
    tick();
    core.advance();
    const me = core.me;
    if (me && !me.dead && core.eventTime > 0) {
      const k = brain.think(core, me, DT);
      core.mine.aim.copy(k.aim);
      Object.assign(core.mine, { thr: k.thr, tip: k.tip, boost: k.boost, fire: k.fire, zoom: k.zoom });
    }
    for (const n of core.news.splice(0)) heard(n);
  }
}

test('five maps, each its own sort of place', () => {
  assert.equal(new Set(MAPS.map((m) => styleOf(m.seed).id)).size, 5);
  assert.equal(new Set(MAPS.map((m) => m.seed)).size, 5);
});

test('the arena goes straight to the dogfight, and the last one flying wins', () => {
  let t = 0;
  const core = new Core(solo, () => t, 5, 6), seen = new Set<string>();
  core.choose('arena', 3);
  assert.equal(core.isle.seed, MAPS[3].seed);
  core.start();
  assert.equal(core.event, 'fight');
  assert.ok(core.match.pilots.every((p) => p.lives === 3));
  for (const p of core.planes.values()) assert.ok(p.body.p.y > core.isle.ground(p.body.p.x, p.body.p.z) + 20, 'nobody starts inside a mountain');
  play(core, () => (t += DT), () => core.match.phase === 'podium', 300, (n) => seen.add(n.k));
  assert.equal(core.match.phase, 'podium');
  assert.ok(core.pilot(core.match.winner));
  for (const k of ['rocket', 'blast', 'flare']) assert.ok(seen.has(k), `the computer pilots never used a ${k}`);
  core.toLobby();
  assert.equal(core.match.seed, MAPS[3].seed, 'a map you picked stays picked');
});

test('a time trial is you, the clock, and the same island every time', () => {
  const times = [0, 1].map((k) => {
    let t = k * 37.3;
    const core = new Core(solo, () => t, 5, 6), run = new Run(new Bests(null));
    core.choose('race', 1);
    core.start();
    assert.equal(core.match.pilots.length, 1);
    play(core, () => (t += DT), () => core.match.phase === 'board', 320, (n) => run.heard(n, core));
    assert.equal(core.match.pilots[0].lives, LIVES);
    assert.ok(run.result && run.result.best, 'finished, and a first time is a best time');
    assert.equal(run.result.time, core.match.pilots[0].done);
    // It waits for you, and then you can go straight again.
    for (let i = 0; i < 60 * 20; i++, t += DT) core.advance();
    assert.equal(core.match.phase, 'board');
    core.start();
    assert.equal(core.match.phase, 'live');
    assert.equal(core.match.pilots[0].done, 0);
    return run.result.time;
  });
  assert.ok(Math.abs(times[0] - times[1]) < 1.5, `same flying, ${times} s`);
});

test('in the target trial what you shoot comes off your time', () => {
  let t = 0;
  const core = new Core(solo, () => t, 5, 6), bests = new Bests(null), run = new Run(bests);
  core.choose('shoot', 0);
  core.start();
  let hit = 0;
  play(core, () => {
    t += DT;
    // Shoot three of them on the way.
    if (core.eventTime > 20 && hit < 3) (core as unknown as { tell(e: unknown[]): void }).tell(['p', 1, hit++]);
  }, () => core.match.phase === 'board', 320, (n) => run.heard(n, core));
  const me = core.match.pilots[0];
  assert.ok(me.bonus >= 3 && me.bonus === core.bonus);
  assert.ok(Math.abs(run.result!.time - (me.done - me.bonus)) < 0.01);
  assert.equal(bests.get('shoot', MAPS[0].seed)!.time, run.result!.time);
  assert.equal(bests.get('race', MAPS[0].seed), undefined, 'the two trials keep separate times');
});

test('there is plenty to shoot on every map, and nothing adds up to a free win', () => {
  for (const m of MAPS) {
    const isle = new Island(m.seed), all = courseTargets(isle), n = { d: 0, n: new Vector3() };
    assert.ok(all.length >= 36, `${m.name} has ${all.length}`);
    assert.deepEqual(all.map((g) => g.id), all.map((_, i) => i));
    for (const g of all) assert.ok(isle.near(new Vector3(g.x, g.y, g.z), 0, n).d > g.r, `a target in the scenery on ${m.name}`);
    assert.ok(all.reduce((s, g) => s + (g.kind === 'balloon' ? 1 : 2), 0) < 58);
  }
});

test('only a better time is kept, and it survives a reload', () => {
  const shelf = new Map<string, string>(), store = { getItem: (k: string) => shelf.get(k) ?? null, setItem: (k: string, v: string) => void shelf.set(k, v) };
  const b = new Bests(store);
  assert.ok(b.offer('race', 31, { time: 80, splits: [1, 2] }));
  assert.ok(!b.offer('race', 31, { time: 81, splits: [1, 2] }));
  assert.ok(b.offer('race', 31, { time: 79.5, splits: [1, 2] }));
  assert.equal(new Bests(store).get('race', 31)!.time, 79.5);
  store.setItem('dogfight-best', '{"race-31":{"time":"x"},"race-13":null}');
  assert.equal(new Bests(store).get('race', 31), undefined);
  assert.equal(stopwatch(83.4), '1:23.40');
  assert.equal(stopwatch(59.996), '1:00.00');
  assert.equal(stopwatch(5.04, 1), '0:05.0');
});

// --- Rockets, flares and rolls ------------------------------------------------------------------------------------

/** Me, with a rocket on the way from 300 m behind. `dodge` says what I do about it, given how far off it is. */
function rocketed(dodge: (core: Core, me: Plane, far: number) => void) {
  let t = 0;
  const core = new Core(solo, () => t, 5, 2);
  core.choose('arena', 0);
  core.start();
  while (core.eventTime < 5) {
    t += DT;
    core.advance();
  }
  const me = core.me!, foe = core.planes.get(-1)!;
  launch(me.body, new Vector3(0, 400, 0), new Vector3(0, 0, -1), 84);
  core.mine.aim.set(0, 0, -1);
  launch(foe.body, new Vector3(0, 400, 300), new Vector3(0, 0, -1), 84);
  me.hp = HP.max;
  me.safeTill = 0;
  (core as unknown as { tell(e: unknown[]): void }).tell(['r', -1, 1, 1]);
  foe.dead = true;
  for (let i = 0; i < 60 * 6; i++) {
    t += DT;
    const k = core.chasing(me);
    dodge(core, me, k ? k.p.distanceTo(me.body.p) : 1e9);
    core.advance();
  }
  return { hp: me.hp, core, me };
}

test('a rocket finds you if you fly straight on, and it hurts, but one is not the end', () => {
  const { me, core } = rocketed(() => {});
  assert.ok(me.hurtAt > 0 && !me.dead);
  assert.equal(core.rockets.length, 0);
});

test('flares take the rocket off you, whenever you drop them', () => {
  for (const at of [250, 120, 50]) {
    let out = false;
    const { me } = rocketed((c, _, far) => {
      if (!out && far < at) out = c.mine.flare = true;
    });
    assert.ok(out && me.hurtAt < 0, `flares at ${at} m`);
  }
});

test('a roll beats a rocket too, but only at the last moment', () => {
  const roll = (at: number) => {
    let done = false;
    return rocketed((c, _, far) => {
      if (!done && far < at) {
        done = true;
        c.mine.dodge = 1;
      }
    }).me.hurtAt > 0;
  };
  assert.equal(roll(45), false, 'just in time');
  assert.equal(roll(260), true, 'far too early');
});

test('friends can fly a trial together: each to their own balloons', () => {
  const r = roomOf(2, 0.06), [a, b] = r.cores;
  r.run(2);
  a.choose('shoot', 2);
  b.choose('race', 0);
  r.run(1);
  assert.equal(b.match.mode, 'shoot');
  assert.equal(b.isle.seed, MAPS[2].seed);
  assert.equal(a.match.pilots.length, 2);
  a.start();
  r.run(8);
  (b as unknown as { tell(e: unknown[]): void }).tell(['p', 2, 3]);
  r.run(0.5);
  assert.equal(b.bonus > 0, true);
  assert.equal(a.pilot(2)!.bonus, b.bonus, 'the host counts it');
  assert.equal(a.popped.has(3), false, 'and mine is still there');
  // Nobody can be a nuisance.
  (b as unknown as { tell(e: unknown[]): void }).tell(['r', 2, 1, 1]);
  (b as unknown as { tell(e: unknown[]): void }).tell(['l', 2]);
  r.run(1);
  assert.equal(a.rockets.length + b.rockets.length, 0);
  assert.ok(r.most < 8192);
});

test('a rocket fired online hits once, and both sides agree', () => {
  const r = roomOf(2, 0.06), [a, b] = r.cores;
  r.run(2);
  a.choose('arena', 0);
  r.run(1);
  a.start();
  r.run(13);
  let hits = 0;
  for (let i = 0; i < 40 && !hits; i++) {
    if (!b.me!.dead && !a.me!.dead) {
      launch(a.me!.body, new Vector3(0, 400, 0), new Vector3(0, 0, -1), 84);
      launch(b.me!.body, new Vector3(0, 400, 200), new Vector3(0, 0, -1), 84);
      a.mine.aim.set(0, 0, -1);
      b.mine.aim.set(0, 0, -1);
      a.me!.safeTill = 0;
      a.me!.hp = HP.max;
      b.me!.rocketWait = 0;
      r.run(0.5);
      b.mine.hook = b.mine.zoom = true;
      a.news.length = b.news.length = 0;
      r.run(3);
      assert.ok(b.news.some((n) => n.k === 'rocket' && n.id === 2 && n.to === 1), 'locked on and away');
      hits = a.news.filter((n) => n.k === 'hit' && n.id === 1 && n.by === 2).length;
      assert.ok(b.news.some((n) => n.k === 'hit' && n.id === 1 && n.by === 2), 'whoever fired it hears');
    } else r.run(1);
  }
  assert.equal(hits, 1);
  assert.ok(b.me!.rocketWait > 10);
});
