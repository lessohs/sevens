// CADETS drawn between ticks: every frame moves you by as much as the time it took, on any screen and in slow motion, and
// the race itself never notices.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { bot } from '../src/games/cadets/core/bot.ts';
import { loadout, NO_LEVELS } from '../src/games/cadets/core/craft.ts';
import { Glide } from '../src/games/cadets/core/glide.ts';
import { DT, newInput, Run } from '../src/games/cadets/core/run.ts';
import { newFrame } from '../src/games/cadets/core/track.ts';
import { trackById } from '../src/games/cadets/core/tracks.ts';
import { Rig } from '../src/games/cadets/render/camera.ts';

const KIT = loadout('kestrel', 'pulse', 'none', NO_LEVELS);
const race = () => new Run(trackById('skyline')!, KIT, 'race', false, 1);

/** Flies for `sec` at `hz` frames a second, and gives the worst frame's movement against what it should have been. */
function worst(hz: number, slow: number, glide: Glide | null): number {
  const r = race();
  const o = newInput();
  let acc = 0;
  let last = NaN;
  let bad = 0;
  let v = 0;
  for (let t = 0; t < 14; t += slow / hz) {
    acc += slow / hz;
    while (acc >= DT) {
      bot(r, o, 1);
      glide?.before(r);
      r.step(DT, o);
      acc -= DT;
    }
    let at = r.s;
    if (glide) glide.draw(r, acc / DT, () => (at = r.s));
    // (Being knocked back or put back on the road is a jump, and should look like one.)
    if (t > 6 && r.state === 'go' && r.wreckT <= 0 && Math.abs(r.v - v) < 4) bad = Math.max(bad, Math.abs((at - last) / (r.v * (slow / hz)) - 1));
    last = at;
    v = r.v;
  }
  return bad;
}

test('every frame moves you as far as it should, whatever the screen', () => {
  for (const [hz, slow] of [[60, 1], [75, 1], [90, 1], [144, 1], [240, 1], [60, 0.16], [60, 0.4]]) {
    const was = worst(hz, slow, null);
    const now = worst(hz, slow, new Glide());
    if (process.env.SHOW) console.log(hz, slow, was.toFixed(2), now.toFixed(3));
    assert.ok(now < 0.08, `${hz} Hz at ${slow}: out by ${(now * 100).toFixed(1)}% (was ${(was * 100).toFixed(0)}%)`);
  }
});

test('drawing between ticks never changes the race', () => {
  const [a, b] = [race(), race()];
  const [ia, ib] = [newInput(), newInput()];
  const g = new Glide();
  for (let k = 0; k < 120 * 50; k++) {
    bot(a, ia, 0.6);
    bot(b, ib, 0.6);
    a.step(DT, ia);
    g.before(b);
    b.step(DT, ib);
    if (k % 2) g.draw(b, (k % 7) / 7, () => {});
  }
  const all = (r: Run) => JSON.stringify([r.s, r.x, r.y, r.time, r.clock, r.score, r.shield, r.foes, r.bodies, r.bolts, r.field!.rivals.map((q) => [q.s, q.x, q.y, q.bank, q.spinT])]);
  assert.ok(a.stats.shots > 0);
  assert.equal(all(a), all(b));
});

test('diving from high up never snaps the camera, or loses the craft', () => {
  const r = race();
  const o = newInput();
  while (r.state === 'intro') r.step(DT, o);
  const rig = new Rig();
  rig.scale = 0;
  rig.cam.aspect = 16 / 9;
  rig.reset(r);
  const last = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const was = new THREE.Quaternion();
  const at = new THREE.Vector3();
  let worst = 0;
  r.s = 200;
  for (let i = 0; i < 150; i++) {
    // Up to twenty metres, then slammed down.
    r.y = i < 60 ? 1.6 + i * 0.33 : Math.max(1.6, 21.4 - (i - 60) * 1.25);
    r.air = r.y > 1.6;
    rig.follow(r, 1 / 60);
    turn.copy(last).invert().multiply(rig.cam.quaternion);
    if (i > 12) worst = Math.max(worst, turn.angleTo(was));
    was.copy(turn);
    last.copy(rig.cam.quaternion);
    const f = r.track.frame(r.s, newFrame());
    at.set(f.px + f.rx * r.x + f.ux * r.y, f.py + f.ry * r.x + f.uy * r.y, f.pz + f.rz * r.x + f.uz * r.y).project(rig.cam);
    assert.ok(Math.abs(at.y) < 0.82, `in the picture at frame ${i}: ${at.y}`);
  }
  assert.ok(worst < 0.035, `the turn changed by ${((worst * 180) / Math.PI).toFixed(2)} degrees in a frame`);
});
