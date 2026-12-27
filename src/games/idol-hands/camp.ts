// Before the run: a camp at the foot of the temple. Walk about, shove your friends, and when everyone's here somebody
// picks up the idol.

import * as THREE from 'three';
import type { Sound } from './audio.ts';
import type { Msg } from './core/net.ts';
import { clamp, damp, mix, rng } from './core/rng.ts';
import type { Hud } from './hud.ts';
import type { Input } from './input.ts';
import { paint } from './render/paint.ts';
import { type Act, Body, idle, type Outfit } from './render/runner.ts';
import type { Stage } from './render/stage.ts';
import { Stock } from './render/stock.ts';
import { LINES, type Pal, pitchOf } from './session.ts';

interface Camper extends Pal {
  body: Body;
  act: Act;
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  tr: number;
  move: number;
}
const FIRE = new THREE.Color('#ff9a3c');
const LAMP = new THREE.Color('#ffc062');
/** Things you can't walk through: x, z, radius. */
const SOLID = [[0, 1.6, 1.0], [0, -4.6, 1.0], [-6.4, -0.6, 1.9], [6.4, -0.8, 1.9], [-3.3, 2.4, 0.5], [3.3, 2.4, 0.5], [6.6, 4.6, 0.9], [-7, 4.8, 0.8]];

export class Camp {
  private group = new THREE.Group();
  private stock: Stock;
  private mats = [paint(), paint({ double: true })];
  private me: Camper;
  private pals = new Map<number, Camper>();
  private vx = 0;
  private vz = 0;
  private sendT = 0;
  private t = 0;
  private flames: number[] = [];
  private idol: THREE.Mesh;
  private own = paint({ own: true });
  private cool = 0;
  private asked = 0;

  constructor(
    private stage: Stage,
    private hud: Hud,
    private sound: Sound,
    private self: Pal,
    pals: Pal[],
    private send: (m: Msg, to?: number) => void,
    private start: () => void,
  ) {
    const leaf = /_top$|^(fern|bush|grass|tent|flags|sign)$/;
    this.stock = new Stock(stage.kit, (n) => ({ mat: this.mats[leaf.test(n) ? 1 : 0] }));
    this.group.add(this.stock.group);
    stage.scene.add(this.group);
    stage.world.clear();
    stage.place(0, 0);
    this.build();
    this.idol = new THREE.Mesh(stage.kit.get('idol'), this.own);
    this.idol.castShadow = true;
    this.idol.position.set(0, 1.75, -4.6);
    this.group.add(this.idol);
    const a = (self.id * 2.4) % 6.28;
    this.me = this.camper(self, Math.cos(a) * 3, 2.6 + Math.sin(a) * 2);
    for (const p of pals) this.join(p);
    stage.extra = (g) => {
      const f = 0.85 + Math.sin(this.t * 9) * Math.sin(this.t * 5.3) * 0.15;
      g.add(0, 1.2, 1.6, FIRE, 3.6 * f, 9);
      for (const x of [-4.6, 4.6]) g.add(x, 2, -6.4, FIRE, 2.6 * f, 8);
      g.add(-8.2, 2.2, 3, LAMP, 1.8, 7);
      g.add(8.2, 2.2, 3, LAMP, 1.8, 7);
    };
    sound.playing = false;
    hud.root.classList.add('camp');
  }

  private put(n: string, x: number, y: number, z: number, ry = 0, s = 1, grow = 0.8) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s));
    this.stock.put(n, m, 0, grow, mix(x * 97, z * 89) % 1000 / 1000);
    if (this.stage.kit.names.includes(n + '_top')) this.stock.put(n + '_top', m, 0, grow, 0.4);
  }

  private build() {
    const r = rng(11);
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) this.put(Math.abs(i) === 2 || (i + j) % 2 ? 'corner0' : 'corner1', i * 7, 0, j * 7 - 0.5, (Math.floor(r() * 4) * Math.PI) / 2, 1, 0.75);
    for (const x of [-14, -7, 0, 7, 14]) for (const z of [-7, 0, 6]) this.put('pier', x, 0, z, 0, 1.2);
    this.put('temple', 0, -0.2, -24, 0, 1.15);
    for (let i = 0; i < 3; i++) this.put('row' + i, 0, 0, -11.7 - i * 1.4);
    this.put('campfire', 0, 0, 1.6);
    this.flames.push(this.stage.flames.add(0, 0.2, 1.6, 0, 1, 0, 1.7, 0.95));
    this.put('tent', -6.4, 0, -0.6, 0.75, 1.15, 0);
    this.put('tent', 6.4, 0, -0.8, -0.8, 1.15, 0);
    this.put('seat', -3.3, 0, 2.4, 1.2, 1, 0.3);
    this.put('seat', 3.3, 0, 2.4, -1.2, 1, 0.3);
    this.put('crate', 6.6, 0, 4.6, 0.4, 1, 0);
    this.put('crate', -7, 0, 4.8, 0.9, 1, 0);
    this.put('crate', 6.9, 1, 4.4, 0.8, 0.7, 0);
    this.put('plinth', 0, 0, -4.6);
    for (const x of [-4.6, 4.6]) {
      this.put('brazier', x, 0, -6.4, 0, 1.15);
      this.flames.push(this.stage.flames.add(x, 1.7, -6.4, 0, 1, 0, 1.5, 0.85));
      this.put('pillar' + (x > 0 ? 0 : 1), x * 1.75, 0, -8.4);
    }
    this.put('flags', -4.2, 4.5, -8.3, 0, 1);
    this.put('flags', 4.2, 4.5, -8.3, 0, 1);
    this.put('lantern', -8.6, 0, 3, 0, 1);
    this.put('lantern', 8.6, 0, 3, Math.PI, 1);
    for (const [x, z] of [[-11, -3], [11.5, -4], [-14, 3], [14.5, 2], [-9.5, -9.5], [10, -10], [-17, -10], [18, -9]]) this.put(r() < 0.5 ? 'giant0' : 'giant1', x, -0.3, z, r() * 6, 0.85 + r() * 0.4);
    for (let i = 0; i < 26; i++) {
      const x = (r() - 0.5) * 30;
      const z = (r() - 0.6) * 18;
      if (Math.abs(x) < 8.5 && z > -6) continue;
      this.put(['bush', 'fern', 'rock1', 'grass', 'palm'][Math.floor(r() * 5)], x, 0, z, r() * 6, 0.7 + r() * 0.5);
    }
    for (let i = 0; i < 30; i++) this.put('grass', (r() - 0.5) * 24, -0.02, (r() - 0.5) * 16, r() * 6, 0.4 + r() * 0.4);
    for (const [x, z, k] of [[-30, -30, 2.2], [34, -34, 2.6], [-46, -10, 2], [50, -14, 2.4]]) this.put('spire1', x, 6, z, 1, k);
  }

  private camper(p: Pal, x: number, z: number): Camper {
    const body = new Body(this.stage.kit, p.outfit);
    this.stage.scene.add(body.group);
    body.onStep = () => this.sound.step(0.3);
    return { ...p, body, act: idle(), x, z, yaw: Math.PI, tx: x, tz: z, tr: Math.PI, move: 0 };
  }

  join(p: Pal) {
    const had = this.pals.get(p.id);
    if (had) {
      had.name = p.name;
      had.outfit = p.outfit;
      had.body.dress(p.outfit);
      return;
    }
    const a = (p.id * 2.4) % 6.28;
    this.pals.set(p.id, this.camper(p, Math.cos(a) * 3, 2.6 + Math.sin(a) * 2));
    this.sound.relic();
  }
  leave(id: number) {
    this.pals.get(id)?.body.dispose();
    this.pals.delete(id);
    this.hud.drop(id);
  }
  dress(o: Outfit) {
    this.self.outfit = o;
    this.me.body.dress(o);
    this.me.body.bounce(3);
  }

  hear(from: number, m: Msg) {
    const p = this.pals.get(from);
    if (!p) return;
    if (m.t === 'c') Object.assign(p, { tx: m.x, tz: m.z, tr: m.r, move: m.m });
    else if (m.t === 'e') {
      this.hud.bubble(from, p.name, LINES[m.m] ?? '?!');
      p.act.shout = 1.1;
      p.act.emote = m.w;
      this.sound.voice('talk', pitchOf(p.outfit, p.id));
    } else if (m.t === 'shove' && m.to === this.self.id) {
      const d = Math.hypot(this.me.x - p.x, this.me.z - p.z) || 1;
      this.vx += ((this.me.x - p.x) / d) * 11;
      this.vz += ((this.me.z - p.z) / d) * 11;
      this.me.act.trip = 0.8;
      this.me.body.bounce(4);
      this.sound.trip(pitchOf(this.self.outfit, this.self.id));
    }
  }

  frame(dt: number, input: Input) {
    this.t += dt;
    this.cool -= dt;
    this.asked -= dt;
    const me = this.me;
    const st = this.stage;
    const gx = +input.is('d') - +input.is('a');
    const gz = +input.is('s') - +input.is('w');
    const k = gx || gz ? (input.is('shift') ? 7.6 : 4.6) / Math.hypot(gx, gz) : 0;
    const slip = me.act.trip > 0 ? 3 : 11;
    this.vx = damp(this.vx, gx * k, slip, dt);
    this.vz = damp(this.vz, gz * k, slip, dt);
    me.x = clamp(me.x + this.vx * dt, -9.6, 9.6);
    me.z = clamp(me.z + this.vz * dt, -6.2, 6.6);
    for (const [x, z, rad] of [...SOLID, ...[...this.pals.values()].map((p) => [p.x, p.z, 0.4])]) {
      const d = Math.hypot(me.x - x, me.z - z);
      if (d < rad + 0.34 && d > 0.001) {
        me.x = x + ((me.x - x) / d) * (rad + 0.34);
        me.z = z + ((me.z - z) / d) * (rad + 0.34);
      }
    }
    me.move = Math.hypot(this.vx, this.vz);
    if (k) me.tr = Math.atan2(-gx, -gz);
    if (input.hit('m1') && this.cool <= 0) {
      this.cool = 0.5;
      me.act.hit = 0.3;
      this.sound.swing();
      const near = [...this.pals.values()].map((p) => ({ p, d: Math.hypot(p.x - me.x, p.z - me.z) })).filter((q) => q.d < 1.9).sort((a, b) => a.d - b.d)[0];
      if (near) {
        this.send({ t: 'shove', to: near.p.id, d: 1 });
        near.p.body.bounce(4);
        near.p.act.trip = 0.8;
        this.sound.land(true);
      }
    }
    if (input.hit('f') && me.act.shout <= 0) {
      const l = 7 + Math.floor(Math.random() * 11);
      me.act.shout = 1.1;
      me.act.emote = 1 + Math.floor(Math.random() * 2);
      this.hud.bubble(this.self.id, '', LINES[l]);
      this.sound.voice('talk', pitchOf(this.self.outfit, this.self.id));
      this.send({ t: 'e', m: l, w: me.act.emote });
    }
    const close = Math.hypot(me.x, me.z + 4.6) < 2.6;
    this.hud.offer(close ? (this.asked > 0 ? 'HERE WE GO…' : 'STEAL THE IDOL (everybody runs)') : null, true);
    if (input.hit('e') && close && this.asked <= 0) {
      this.asked = 3;
      this.start();
    }
    for (const q of ['w', 'a', 's', 'd', 'q', 'shift', 'm2']) input.hit(q);
    input.move();
    this.hud.tip(this.t < 9 && !close ? 'WASD' : null, 'walk over to the idol  ·  click to shove  ·  F to shout');

    for (const p of [me, ...this.pals.values()]) {
      if (p !== me) {
        p.x = damp(p.x, p.tx, 10, dt);
        p.z = damp(p.z, p.tz, 10, dt);
      }
      const d = Math.atan2(Math.sin(p.tr - p.yaw), Math.cos(p.tr - p.yaw));
      p.yaw += d * (1 - Math.exp(-12 * dt));
      p.body.group.position.set(p.x, 0, p.z);
      p.body.group.rotation.y = p.yaw;
      const a = p.act;
      a.trip = Math.max(0, a.trip - dt);
      a.hit = Math.max(0, a.hit - dt);
      a.shout = Math.max(0, a.shout - dt);
      a.speed = p.move;
      a.mode = p.move > 0.4 || a.trip > 0 ? 'run' : 'idle';
      p.body.pose(dt, a);
    }
    this.idol.rotation.y = this.t * 0.9;
    this.idol.position.y = 1.75 + Math.sin(this.t * 1.7) * 0.07;
    if (Math.random() < dt * 8) st.puffs.one((Math.random() - 0.5) * 0.7, 1, 1.6, (Math.random() - 0.5) * 0.6, 1.6, 0, new THREE.Color(3, 1.3, 0.3), { size: 0.07, life: 1.6 });
    const wide = st.cam.aspect;
    st.cam.fov = damp(st.cam.fov, wide < 1 ? 66 : 44, 5, dt);
    st.cam.position.set(me.x * 0.22 + Math.sin(this.t * 0.2) * 0.4, 5.6, 14.6 + me.z * 0.12);
    st.look(new THREE.Vector3(me.x * 0.3, 1.5, -2.2));
    st.focus.set(0, 0, -1);
    for (const p of [me, ...this.pals.values()]) {
      const at = st.onScreen(new THREE.Vector3(p.x, 2.1, p.z));
      this.hud.tag(p.id, p === me ? '' : p.name, at && { ...at, far: 10, heat: -1, state: 'run' });
    }
    this.hud.update(dt);
    this.sound.heat = 0;
    this.sound.update(0);
    this.sendT -= dt;
    if (this.sendT < 0) {
      this.sendT = 0.1;
      this.send({ t: 'c', x: +me.x.toFixed(2), z: +me.z.toFixed(2), r: +me.tr.toFixed(2), m: +me.move.toFixed(1) });
    }
  }

  dispose() {
    this.me.body.dispose();
    for (const p of this.pals.values()) p.body.dispose();
    for (const f of this.flames) this.stage.flames.remove(f);
    this.stage.extra = null;
    this.stock.dispose();
    this.group.removeFromParent();
    [...this.mats, this.own].forEach((m) => m.dispose());
    this.hud.offer(null);
    this.hud.tip(null);
  }
}
