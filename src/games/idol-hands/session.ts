// One run on this screen: your runner, your friends' runners, the hands, the idol, and everything that happens between
// them. Your runner is real here (core/run.ts); friends' are drawn from what they send.

import * as THREE from 'three';
import type { Sound } from './audio.ts';
import { botKeys } from './core/bot.ts';
import type { Relic } from './core/course.ts';
import { through } from './core/course.ts';
import { current, finished, multFor, type Tally } from './core/goals.ts';
import { CREW, type Fix, type Msg, paceFor, Remote, reviveCost, safeSpot, stateOf, type Sum } from './core/net.ts';
import { clamp, damp, lerp, mix, smooth } from './core/rng.ts';
import { brokenKey, cornerSoon, noKeys, REACH, RULE, Runner, type Why } from './core/run.ts';
import { BIOMES, floorAt, FX, FZ, place, Track, turnDir, yawOf } from './core/track.ts';
import { type Hud, RELIC_NAMES } from './hud.ts';
import type { Input } from './input.ts';
import { LOOKS } from './render/looks.ts';
import { type Act, Body, idle, type Outfit } from './render/runner.ts';
import type { Stage } from './render/stage.ts';
import type { Save } from './save.ts';

export const LINES = [
  'LEFT!', 'RIGHT!', 'JUMP!', 'DUCK!', 'SMASH IT!', 'LEFT OR RIGHT?!', 'BEHIND YOU!',
  'I’M AN INTERN!', 'PUT IT BACK!', 'NOT MY DEPARTMENT', 'IS THIS PAID?!', 'WAIT FOR ME', 'HANDS OFF!', 'WHOSE IDEA WAS THIS', 'TELL HR!', 'I REGRET THIS', 'HIGH FIVE!', 'MUUUM',
  'BOO!', 'SAVE ME!', 'GOT YOU!', 'YOINK!', 'CATCH!',
];
const CHAT = 7;
const CHATS = 11;

export interface Pal {
  id: number;
  name: string;
  outfit: Outfit;
}
export interface Row {
  id: number;
  name: string;
  me: boolean;
  sum: Sum;
  outfit: Outfit;
}
export interface Result {
  rows: Row[];
  why: Why | null;
  metres: number;
  best: boolean;
  goals: string[];
  earned: number;
}

interface Friend extends Pal {
  body: Body;
  r: Remote;
  act: Act;
  at: THREE.Vector3;
  /** The leftover from the last correction, melting away. */
  err: THREE.Vector3;
  yaw: number;
  pitch: number;
  sum: Sum | null;
  gone: boolean;
}

export const pitchOf = (o: Outfit, id: number) => 0.8 + ((o.skin * 7 + o.shirt * 3 + o.face * 5 + id) % 9) * 0.085;
const right = (h: number) => turnDir(h as 0, 1);
const PLACES = LOOKS.map((l) => l.name);

export class Session {
  readonly track: Track;
  readonly me: Runner;
  private body: Body;
  private act = idle();
  private friends = new Map<number, Friend>();
  private broken = new Set<number>();
  private yaw = 0;
  private at = new THREE.Vector3();
  private camAt = new THREE.Vector3();
  private camYaw = 0;
  private back = 0;
  private lookBack = 0;
  private t = 0;
  private sendT = 0;
  private lastFlags = -1;
  private trail: { p: THREE.Vector3; yaw: number }[] = [];
  private trailOf = 0;
  private shoutT = 0;
  private emote = 0;
  private shoutCool = 0;
  /** The idol. */
  private holder: number;
  private passes = 0;
  private bonus = 0;
  private heat = 0;
  private saves = 0;
  private savedAt = -99;
  private shoves = 0;
  private boos = 0;
  private gave = 0;
  private revived = 0;
  private follow = 0;
  private ghostX = 0;
  private booCool = 0;
  private noOne = 0;
  private ended = false;
  private goalsNow: string[] = [];
  private goalT = 0;
  private clean = 0;
  private poor = 0;
  private everTripped = false;
  private peels: { m: THREE.Object3D; at: Fix; by: number }[] = [];
  private lostSound = false;
  private spark = 0;
  private bestDone = false;
  private quake = 0;
  private life: Save['life'];
  /** It plays itself (title screen, tests). */
  auto = false;
  /** It's the title screen: no numbers, no words, no end. */
  demo = false;
  private paid = { coins: 0 };
  waiting: { cost: number; left: number } | null = null;

  constructor(
    private stage: Stage,
    private hud: Hud,
    private sound: Sound,
    private save: Save,
    readonly seed: number,
    private self: Pal,
    pals: Pal[],
    private send: ((m: Msg, to?: number) => void) | null,
    private host: () => boolean,
    private done: (r: Result) => void,
    late = false,
  ) {
    this.track = new Track(seed);
    this.me = new Runner(this.track, this.broken);
    this.me.mult = multFor(save.done.length);
    this.life = { ...save.life };
    this.body = new Body(stage.kit, self.outfit);
    stage.scene.add(this.body.group);
    this.body.onStep = () => this.step(this.at, 1);
    for (const p of pals) this.join(p);
    const crew = [self.id, ...pals.map((p) => p.id)].sort((a, b) => a - b);
    this.holder = crew[mix(seed, 5) % crew.length];
    const place0 = crew.indexOf(self.id);
    this.me.x = this.me.tx = crew.length === 1 ? 0 : lerp(-2.4, 2.4, place0 / (crew.length - 1));
    this.me.s = 6 + (place0 % 2) * 1.6;
    if (late) {
      this.me.mode = 'ghost';
      this.holder = -1;
    }
    stage.world.clear();
    stage.place(0, 0);
    stage.world.stream(this.track, 0, 99);
    stage.hands.onThump = (h) => {
      const near = clamp(1 - h.pos.distanceTo(this.at) / 17, 0, 1);
      if (near < 0.05) return;
      sound.thump(near * 0.8);
      if (near > 0.5) stage.jolt(0.12 * near);
      stage.puffs.burst(h.pos.clone().setY(h.pos.y + 0.2), 3, new THREE.Color(LOOKS[stage.biome].stoneB), { speed: 2.4, up: 1.2, size: 0.6, life: 0.6, grow: 1.4, alpha: 0.6, spread: 0.9 });
    };
    this.camYaw = 0;
    this.track.seg(3);
    sound.playing = true;
    if (!late) {
      sound.rumble();
      stage.jolt(0.9);
      hud.say('RUN!', 'run', 1.6);
    } else hud.say('YOU’RE A GHOST', 'ghost', 2.4);
    this.showGoals();
    this.trackTrail();
    this.pose(0.016);
    this.camera(0.016, true);
  }

  /** Is anyone else in this run? */
  private get alone() {
    return ![...this.friends.values()].some((f) => !f.gone);
  }
  private get living() {
    return [...this.friends.values()].filter((f) => !f.gone && f.r.alive);
  }

  join(p: Pal) {
    const had = this.friends.get(p.id);
    if (had) {
      had.name = p.name;
      had.outfit = p.outfit;
      had.body.dress(p.outfit);
      return;
    }
    const body = new Body(this.stage.kit, p.outfit);
    this.stage.scene.add(body.group);
    const f: Friend = { ...p, body, r: new Remote(this.track), act: idle(), at: new THREE.Vector3(), err: new THREE.Vector3(), yaw: 0, pitch: pitchOf(p.outfit, p.id), sum: null, gone: false };
    body.group.visible = false;
    body.onStep = () => this.step(f.at, 0.5);
    this.friends.set(p.id, f);
  }

  leave(id: number) {
    const f = this.friends.get(id);
    if (!f) return;
    f.gone = true;
    f.body.group.visible = false;
    this.hud.drop(id);
    if (this.holder === id && this.host()) this.giveIdol(this.nextHolder());
  }

  /** Somebody's walked in on the run: remind everyone who has the idol. */
  tell() {
    if (this.t > 3 && this.holder === this.self.id && this.me.alive) this.giveIdol(this.self.id);
  }

  private step(at: THREE.Vector3, vol: number) {
    const near = clamp(1 - at.distanceTo(this.at) / 16, 0, 1) * vol;
    if (near < 0.1) return;
    this.sound.step(near * 0.7);
    if (Math.random() < 0.5) this.stage.puffs.one(at.x, at.y + 0.08, at.z, 0, 0.6, 0, new THREE.Color(LOOKS[this.stage.biome].stoneA), { size: 0.3, life: 0.45, grow: 1.6, alpha: 0.45 });
  }

  // ------------------------------------------------------------------------------------------------ messages

  hear(from: number, m: Msg) {
    const f = this.friends.get(from);
    if (!f) return;
    f.gone = false;
    const me = this.me;
    switch (m.t) {
      case 's': {
        const first = !f.r.known;
        const wasLost = f.r.lost;
        const before = f.at.clone();
        f.r.hear(m);
        const p = this.spot(f.r);
        if (first || before.distanceTo(p) > 14) f.err.set(0, 0, 0);
        else f.err.copy(before.sub(p));
        if (f.r.lost && !wasLost) {
          this.sound.voice('scream', f.pitch, clamp(p.distanceTo(this.at) / 60, 0, 1));
          this.hud.bubble(from, f.name, 'SAVE ME!', 2.4);
        }
        break;
      }
      case 'shove':
        if (m.to !== this.self.id) return;
        if (me.mode !== 'run') return;
        me.shoved(m.d, CREW.shove);
        this.body.bounce(2.5);
        this.stage.jolt(0.35);
        this.sound.voice('oof', pitchOf(this.self.outfit, this.self.id));
        this.hud.say(`${f.name} SHOVED YOU`, 'small', 1);
        break;
      case 'boo':
        if (m.to !== this.self.id || me.mode !== 'run') return;
        this.sound.voice('boo', f.pitch);
        this.hud.bubble(from, f.name, 'BOO!');
        this.stage.jolt(0.4);
        this.shoutT = 0.8;
        this.emote = 0;
        me.shoved(me.x > 0 ? -1 : 1, 2.5);
        break;
      case 'save':
        if (m.to === this.self.id) {
          if (me.mode === 'run') return;
          const at = safeSpot(this.track, m, me);
          me.revive({ ...at, alt: at.a }, 2.2);
          this.snap();
          this.sound.save();
          this.hud.say(`${f.name} SAVED YOU!`, 'good', 1.6);
        } else this.hud.bubble(from, f.name, 'GOT YOU!');
        break;
      case 'idol':
        if (m.n <= this.passes) return;
        this.passes = m.n;
        this.bonus = m.b;
        this.takeIdol(m.to, from);
        break;
      case 'smash': {
        const key = brokenKey(m.i, m.a, m.id);
        if (this.broken.has(key)) return;
        this.broken.add(key);
        this.burst(m.i, m.a, m.id);
        break;
      }
      case 'peel':
        this.dropPeel(m, from);
        break;
      case 'e':
        this.hud.bubble(from, f.name, LINES[m.m] ?? '?!');
        f.act.shout = 1.1;
        f.act.emote = m.w;
        this.sound.voice('talk', f.pitch, clamp(f.at.distanceTo(this.at) / 50, 0, 1));
        break;
      case 'gate':
        this.hearGate(f);
        break;
      case 'look':
        this.join({ id: from, name: f.name, outfit: { skin: m.o[0], shirt: m.o[1], face: m.o[2], hat: m.o[3] } });
        break;
      case 'sum':
        f.sum = m.v;
        break;
      case 'over':
        this.finish();
        break;
    }
  }

  private hearGate(f: Friend) {
    if (this.me.mode !== 'ghost' || !f.r.known) return;
    const g = this.track.seg(f.r.i, f.r.alt);
    this.me.revive({ i: f.r.i, alt: f.r.alt, s: clamp(f.r.s - 1.5, 1, g.len - 1), x: f.r.x > 0 ? f.r.x - 1.6 : f.r.x + 1.6 }, 2.6);
    this.snap();
    this.sound.save();
    this.hud.say('YOU’RE BACK!', 'good', 1.8);
  }

  private snap() {
    this.at.copy(this.spotMe());
    this.camAt.copy(this.at);
    this.trail = [];
    this.lostSound = false;
    this.waiting = null;
  }

  // ------------------------------------------------------------------------------------------------ the idol

  private nextHolder(): number {
    const ids = this.living.map((f) => f.id);
    if (this.me.alive) ids.push(this.self.id);
    ids.sort((a, b) => a - b);
    return ids.length ? ids[(this.passes + 1) % ids.length] : this.self.id;
  }

  private giveIdol(to: number, counts = false) {
    this.passes++;
    if (counts) {
      this.gave++;
      this.bonus = Math.min(CREW.maxPass, this.bonus + 1);
    }
    this.send?.({ t: 'idol', to, n: this.passes, b: this.bonus });
    this.takeIdol(to, this.self.id);
  }

  private takeIdol(to: number, from: number) {
    if (this.holder !== to) this.sound.pass();
    this.holder = to;
    this.heat = 0;
    if (to === this.self.id && from !== to) this.hud.say('YOU’VE GOT THE IDOL', 'gold', 1.3);
  }

  private pals(reach: number) {
    return this.living.map((f) => ({ f, d: Math.abs(f.r.S - this.me.S) })).filter((q) => q.d < reach).sort((a, b) => a.d - b.d);
  }

  private crewTurn(dt: number, input: Input) {
    const me = this.me;
    const holding = this.holder === this.self.id;
    me.coinWorth = holding && !this.alone ? 2 : 1;
    me.mult = multFor(this.save.done.length + this.goalsNow.length) + this.bonus;
    let offer: string | null = null;
    const pressed = input.hit('e');
    if (me.alive) {
      const down = [...this.friends.values()].filter((f) => !f.gone && f.r.lost && f.r.lostT < CREW.window && Math.abs(f.r.S - me.S) < CREW.reach).sort((a, b) => a.r.lostT - b.r.lostT)[0];
      if (down) {
        const wait = CREW.cool - (this.t - this.savedAt);
        offer = wait > 0 ? null : `SAVE ${down.name}!`;
        if (offer && pressed) {
          this.savedAt = this.t;
          this.saves++;
          this.life.saves++;
          const at = { i: me.i, a: me.alt, s: Math.max(0.5, me.s - 0.6), x: clamp(me.x + (me.x > 0 ? -1.5 : 1.5), -REACH, REACH) };
          this.send?.({ t: 'save', to: down.id, ...at });
          this.sound.save();
          this.hud.say(`YOU SAVED ${down.name}!`, 'good', 1.4);
          this.shout(20, 3);
          down.r.lostT = 99;
        }
      } else if (holding && !this.alone) {
        const near = this.pals(CREW.toss)[0];
        if (near) {
          offer = `PASS THE IDOL TO ${near.f.name}`;
          if (pressed) this.giveIdol(near.f.id, this.heat >= CREW.warm);
        }
      }
      this.hud.offer(offer, !!down || this.heat > 0.7);
    } else this.hud.offer(null);
    if (holding && !this.alone && me.alive && this.living.length) {
      this.heat = Math.min(1, this.heat + dt / CREW.heat);
      if (this.heat > 0.6 && (this.spark -= dt) < 0) {
        this.spark = lerp(0.3, 0.09, (this.heat - 0.6) / 0.4);
        this.sound.sizzle();
        const p = this.body.idolAt;
        this.stage.puffs.burst(p, 2, new THREE.Color(3, 1.4, 0.4), { speed: 2, up: 2, size: 0.09, life: 0.5, grav: 6, spread: 0.2 });
      }
      if (this.heat >= 1) {
        this.heat = 0.45;
        this.hud.say('OW! HOT!', 'bad', 1);
        me.trip('idol');
      }
    } else if (holding && !me.alive && this.living.length) this.giveIdol(this.nextHolder());
    else this.heat = holding ? 0 : Math.min(1, this.heat + dt / CREW.heat);
  }

  // ------------------------------------------------------------------------------------------------ a frame

  frame(dt: number, input: Input) {
    this.t += dt;
    const me = this.me;
    const S = me.S;
    this.shoutT = Math.max(0, this.shoutT - dt);
    this.shoutCool -= dt;
    this.booCool -= dt;
    let k = noKeys();
    if (this.auto) k = botKeys(me);
    else {
      k.left = input.is('a');
      k.right = input.is('d');
      k.lean = clamp(input.move() * 0.0105 * this.save.sens * (this.save.invert ? -1 : 1), -2, 2);
      k.turn = input.hit('a') ? -1 : input.hit('d') ? 1 : 0;
      k.jump = input.hit('w');
      k.slide = input.hit('s');
      k.boost = input.hit('shift');
      k.use = input.hit('q');
      k.hit = input.hit('m1');
      if (input.hit('f')) this.shout();
    }
    input.hit('m2');
    this.lookBack = damp(this.lookBack, !this.demo && input.is('m2') && me.mode !== 'lost' ? 1 : 0, 12, dt);
    this.crewTurn(dt, input);
    const pace = this.alone ? 1 : paceFor(S, this.living.map((f) => f.r.S));
    const n = Math.max(1, Math.min(5, Math.ceil(dt / (1 / 75))));
    if (me.mode === 'ghost') this.haunt(dt, k);
    else
      for (let i = 0; i < n; i++) {
        me.step(dt / n, k, pace);
        k = { ...k, lean: 0, turn: 0, jump: false, slide: false, boost: false, use: false, hit: false };
      }
    this.events();
    this.others(dt);
    this.trackTrail();
    this.stage.world.stream(this.track, me.i, 1);
    const i = me.seg;
    if (i.biome !== this.stage.biome && (!i.shrine || me.s > i.gate - 2)) this.stage.enter(i.biome);
    this.pose(dt);
    this.hands(dt);
    this.camera(dt);
    this.trailFx(dt);
    this.paint(dt);
    this.gone(dt);
    this.talk(dt);
    if (!this.demo) this.coach();
  }

  private talk(dt: number) {
    if (!this.send) return;
    this.sendT -= dt;
    const st = stateOf(this.me);
    if (this.sendT > 0 && st.f === this.lastFlags) return;
    this.sendT = 1 / 13;
    this.lastFlags = st.f;
    this.send(st);
  }

  private spot(r: { i: number; alt: 0 | 1; s: number; x: number; y: number }) {
    const p = place(this.track.seg(r.i, r.alt), r.s, r.x, r.y);
    return new THREE.Vector3(p.x, p.y, p.z);
  }
  private spotMe() {
    const m = this.me;
    if (m.mode === 'ghost') return this.at;
    return this.spot({ i: m.i, alt: m.alt, s: m.s, x: m.x, y: m.y });
  }

  /** A ghost drifts along with whoever's still going, making a nuisance of itself. */
  private haunt(dt: number, k: ReturnType<typeof noKeys>) {
    const alive = this.living;
    if (!alive.length) return;
    if (k.jump) this.follow++;
    const f = alive[this.follow % alive.length];
    this.ghostX = clamp(this.ghostX + k.lean + (+k.right - +k.left) * 7 * dt, -4.5, 4.5);
    const g = this.track.seg(f.r.i, f.r.alt);
    const p = place(g, f.r.s - 2.2, this.ghostX);
    const to = new THREE.Vector3(p.x, p.y + 1.1, p.z);
    if (this.at.distanceTo(to) > 40) this.at.copy(to);
    else this.at.lerp(to, 1 - Math.exp(-5 * dt));
    Object.assign(this.me, { i: f.r.i, alt: f.r.alt, s: clamp(f.r.s - 2.2, 0, g.len), x: clamp(this.ghostX, -3, 3), y: 0, v: f.r.st?.v ?? 10 });
    if (k.hit && this.booCool <= 0) {
      this.booCool = 2.5;
      this.boos++;
      this.sound.voice('boo', pitchOf(this.self.outfit, this.self.id));
      this.shout(18, 2);
      if (Math.abs(f.r.x - this.ghostX) < 3.4) this.send?.({ t: 'boo', to: f.id });
    }
  }

  private shout(line?: number, wave?: number) {
    if (line === undefined && (this.shoutCool > 0 || (this.me.mode === 'lost' && this.alone))) return;
    this.shoutCool = 0.7;
    let l = line;
    let w = wave ?? 1 + Math.floor(Math.random() * 3);
    if (l === undefined) {
      const c = cornerSoon(this.me, 1.8);
      const g = this.me.seg;
      const o = g.course.obs.find((q) => q.s > this.me.s && q.s < this.me.s + this.me.v * 1.6 && !this.broken.has(brokenKey(g.i, g.alt, q.id)));
      if (this.me.mode === 'ghost') l = 18;
      else if (o) {
        const x = through(o);
        l = o.kind === 'gap' || o.kind === 'root' ? 2 : o.kind === 'log' || o.kind === 'fire' ? 3 : o.kind === 'door' ? 4 : x !== null && x < -0.3 ? 0 : x !== null && x > 0.3 ? 1 : 2;
        w = 3;
      } else if (c) {
        l = c.turn < 0 ? 0 : c.turn > 0 ? 1 : 5;
        w = 3;
      } else if (this.me.nearT > 0) l = Math.random() < 0.5 ? 6 : CHAT + 6;
      else l = CHAT + Math.floor(Math.random() * CHATS);
    }
    this.shoutT = 1.1;
    this.emote = w;
    this.hud.bubble(this.self.id, '', LINES[l]);
    this.sound.voice('talk', pitchOf(this.self.outfit, this.self.id));
    this.send?.({ t: 'e', m: l, w });
  }

  private events() {
    const me = this.me;
    const st = this.stage;
    const so = this.sound;
    const pitch = pitchOf(this.self.outfit, this.self.id);
    const evs = me.events.splice(0);
    for (const e of evs) {
      switch (e.t) {
        case 'jump':
          so.jump(pitch);
          this.body.bounce(-2.4);
          break;
        case 'land':
          so.land(e.hard);
          st.puffs.burst(this.at.clone(), e.hard ? 9 : 5, new THREE.Color(LOOKS[st.biome].stoneA), { speed: 2.4, up: 0.6, size: 0.4, life: 0.5, grow: 1.8, alpha: 0.6, spread: 0.3 });
          break;
        case 'slide':
          so.slide();
          break;
        case 'turn':
          so.turn();
          break;
        case 'trip':
          this.everTripped = true;
          so.trip(pitch);
          st.jolt(0.55);
          this.body.bounce(4);
          st.post.u.uFlash.value = 0.12;
          if (me.mode === 'run') this.hud.say(e.why === 'idol' ? 'OW! HOT!' : 'THEY’RE RIGHT BEHIND YOU', 'bad', 1.3);
          break;
        case 'coin': {
          if (!this.everCoin) this.everCoin = true;
          const p = st.world.takeCoin(e.i, e.alt, e.id);
          so.coin(e.v);
          if (p) st.puffs.burst(p, 4, new THREE.Color(...([[3, 2, 0.6], [3, 0.7, 0.6], [0.7, 1.3, 3]] as const)[e.v - 1]), { speed: 2.6, up: 1, size: 0.13, life: 0.35, spread: 0.2 });
          break;
        }
        case 'relic': {
          st.world.takeRelic(e.i, e.alt);
          so.relic();
          st.puffs.burst(this.at.clone().setY(this.at.y + 1.2), 16, new THREE.Color(1, 2.6, 2.4), { speed: 5, size: 0.16, life: 0.6 });
          this.hud.say(e.kept ? RELIC_NAMES[e.kind][0] + '!' : e.kind === 'jackpot' ? '+50 COINS' : 'POCKETS FULL: +15', 'gold', 1.2);
          break;
        }
        case 'use':
          so.use(e.kind);
          st.puffs.burst(this.at.clone().setY(this.at.y + 0.8), 14, new THREE.Color('#fff4d8'), { speed: 4, size: 0.5, life: 0.5, grow: 1.4, alpha: 0.7 });
          if (e.kind === 'banana') {
            const at: Fix = { i: me.i, a: me.alt, s: me.s - 1, x: me.x };
            this.dropPeel(at, this.self.id);
            this.send?.({ t: 'peel', ...at });
            this.hud.say('SLIPPED ’EM', 'gold', 1);
            this.quake = 1.2;
          }
          break;
        case 'over':
          so.over();
          break;
        case 'boost':
          so.boost();
          so.voice('yay', pitch);
          this.hud.say('ZOOMIES!', 'zoom', 1.2);
          st.jolt(0.3);
          break;
        case 'full':
          so.full();
          break;
        case 'swing':
          so.swing();
          this.shoveSomeone();
          break;
        case 'smash':
          this.burst(e.i, e.alt, e.id);
          this.send?.({ t: 'smash', i: e.i, a: e.alt, id: e.id });
          break;
        case 'gate':
          so.gate();
          this.hud.say(PLACES[this.track.seg(me.i).biome] ?? '', 'place', 2.6);
          this.send?.({ t: 'gate', n: e.n });
          st.puffs.burst(this.at.clone().setY(this.at.y + 1.5), 30, new THREE.Color(2.6, 1.9, 0.6), { speed: 8, up: 2, size: 0.18, life: 1.2, grav: 3 });
          break;
        case 'lost':
          this.fell(e.why, pitch);
          break;
      }
    }
  }
  private everCoin = false;

  private fell(why: Why, pitch: number) {
    const st = this.stage;
    this.noOne = 0;
    if (why === 'fall' || why === 'edge') this.sound.voice('scream', pitch);
    else {
      this.sound.splat();
      st.jolt(1);
      this.body.bounce(why === 'caught' ? 2 : 7);
      this.sound.voice(why === 'caught' ? 'scream' : 'oof', pitch);
      st.post.u.uFlash.value = 0.25;
      st.puffs.burst(this.at.clone().setY(this.at.y + 0.9), 14, new THREE.Color(why === 'fire' ? '#3a2a26' : LOOKS[st.biome].stoneA), { speed: 4, up: 1.5, size: 0.6, life: 0.9, grow: 1.5, alpha: 0.7 });
    }
    if (this.holder === this.self.id && this.living.length) this.giveIdol(this.nextHolder());
    if (!this.demo) this.hud.say({ fall: 'MIND THE GAP', edge: 'WRONG WAY', wall: 'WALL', block: 'BONK', log: 'DUCK!', fire: 'WELL DONE', caught: 'CAUGHT RED-HANDED' }[why], 'bad', 1.7);
  }

  private shoveSomeone() {
    const me = this.me;
    const near = this.living.map((f) => ({ f, ds: Math.abs(f.r.S - me.S), dx: f.r.x - me.x })).filter((q) => q.ds < CREW.shoveS && Math.abs(q.dx) < CREW.shoveX).sort((a, b) => a.ds + Math.abs(a.dx) - b.ds - Math.abs(b.dx))[0];
    if (!near) return;
    this.shoves++;
    this.life.shoves++;
    this.send?.({ t: 'shove', to: near.f.id, d: near.dx >= 0 ? 1 : -1 });
    near.f.body.bounce(3);
    this.sound.land(true);
    this.sound.voice('oof', near.f.pitch);
    this.stage.puffs.burst(near.f.at.clone().setY(near.f.at.y + 0.9), 7, new THREE.Color('#fff4d8'), { speed: 4, size: 0.32, life: 0.4 });
  }

  private burst(i: number, alt: number, id: number) {
    const b = this.stage.world.smash(i, alt, id);
    if (!b) return;
    this.sound.smash();
    this.stage.jolt(0.5);
    this.stage.burst(b.at, b.o.kind === 'door' || b.o.kind === 'root' || (b.o.kind === 'log' && b.g.biome < 3) ? 'wood' : 'stone', { x: FX[b.g.h], z: FZ[b.g.h] }, floorAt(b.g, b.o.s));
  }

  private dropPeel(at: Fix, by: number) {
    const m = this.stage.world.relic('banana', false);
    const p = place(this.track.seg(at.i, at.a), at.s, at.x, 0.2);
    m.position.set(p.x, p.y, p.z);
    m.rotation.set(0.3, Math.random() * 6, 1.4);
    this.stage.scene.add(m);
    this.peels.push({ m, at, by });
    if (this.peels.length > 12) this.peels.shift()!.m.removeFromParent();
  }

  // ------------------------------------------------------------------------------------------------ everyone's bodies

  private others(dt: number) {
    const me = this.me;
    for (const f of this.friends.values()) {
      if (f.gone || !f.r.known) continue;
      const r = f.r;
      r.step(dt);
      f.err.multiplyScalar(Math.exp(-9 * dt));
      const p = this.spot(r);
      if (r.ghost) p.y += 1.1;
      f.at.copy(p.add(f.err));
      const g = this.track.seg(r.i, r.alt);
      let d = yawOf(g.h) - f.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      f.yaw += d * (1 - Math.exp(-13 * dt));
      f.body.group.visible = f.at.distanceTo(this.camAt) < 130;
      f.body.group.position.copy(f.at);
      f.body.group.rotation.y = f.yaw;
      const st = r.st!;
      const a = f.act;
      a.lean = damp(a.lean, clamp((st.x - r.x) * 2 - d, -1, 1), 8, dt);
      a.shout = Math.max(0, a.shout - dt);
      Object.assign(a, {
        mode: r.ghost ? 'ghost' : r.lost ? 'lost' : 'run', why: r.why, lostT: r.lostT, speed: st.v, up: r.has('up'), vy: r.vy, y: r.y, sliding: r.has('slide'), trip: r.has('trip') ? 0.5 : 0,
        hit: r.has('hit') ? 0.18 : 0, boost: r.has('boost'), chicken: r.has('chicken'), sheet: r.has('sheet'), shroom: r.has('shroom'), idol: this.holder === f.id && !r.lost && !r.ghost, scared: r.has('near'),
        look: this.lookAt(f.at, f.yaw, this.at),
      });
      f.body.pose(dt, a);
      // Soft elbows: you can't stand in the same spot.
      if (r.alive && me.alive && Math.abs(r.S - me.S) < 0.8 && Math.abs(r.x - me.x) < 0.75 && Math.abs(r.y - me.y) < 1.2) me.shoved(me.x === r.x ? (f.id > this.self.id ? 1 : -1) : Math.sign(me.x - r.x), 14 * dt);
    }
    // Banana skins get whoever comes along next, except whoever dropped it.
    this.peels = this.peels.filter((p) => {
      if (p.at.i < me.i - 2) {
        p.m.removeFromParent();
        return false;
      }
      if (p.by === this.self.id || !me.alive || me.y > 0.4 || p.at.i !== me.i || p.at.a !== me.alt || Math.abs(p.at.s - me.s) > 0.7 || Math.abs(p.at.x - me.x) > 0.7) return true;
      me.trip('peel');
      p.m.removeFromParent();
      return false;
    });
  }

  private lookAt(from: THREE.Vector3, yaw: number, to: THREE.Vector3): [number, number] {
    const d = to.clone().sub(from);
    const far = d.length();
    if (far > 12 || far < 0.3) return [0, 0];
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const side = (d.x * -fz + d.z * fx) / far;
    return [clamp(side * 1.3, -1, 1), clamp(d.y / far, -1, 1)];
  }

  private pose(dt: number) {
    const me = this.me;
    const g = me.seg;
    if (me.mode !== 'ghost') this.at.copy(this.spotMe());
    let d = yawOf(g.h) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-15 * dt));
    const a = this.act;
    a.lean = damp(a.lean, clamp((me.tx - me.x) * 1.1 - d * 1.2, -1, 1), 10, dt);
    const near = [...this.friends.values()].filter((f) => !f.gone && f.r.known).sort((p, q) => p.at.distanceTo(this.at) - q.at.distanceTo(this.at))[0];
    Object.assign(a, {
      mode: me.mode, why: me.why, lostT: me.lostT, speed: me.v, up: me.up, vy: me.vy, y: me.y, sliding: me.sliding, trip: me.tripT, hit: me.hitT, boost: me.boostT > 0, chicken: me.chickenT > 0, sheet: me.sheetT > 0,
      shroom: me.shroomT > 0, idol: this.holder === this.self.id && me.mode === 'run', scared: me.nearT > 0 && !me.opening, shout: this.shoutT, emote: this.emote, look: near ? this.lookAt(this.at, this.yaw, near.at) : [clamp(me.tx - me.x, -1, 1), 0],
    });
    const b = this.body;
    b.group.position.copy(this.at);
    b.group.rotation.y = this.yaw;
    if (me.mode === 'lost' && me.why === 'caught' && me.lostT > 0.35) {
      const up = smooth(clamp((me.lostT - 0.35) * 2.2, 0, 1));
      b.group.position.y += up * 0.95 + Math.sin(me.lostT * 13) * 0.12 * up;
      b.group.rotation.y += Math.sin(me.lostT * 17) * 0.2 * up;
    }
    // Blinking while nothing can hurt you.
    b.fade = me.mode === 'run' && me.graceT > 0 && !me.boostT ? 0.55 + 0.45 * Math.sin(this.t * 28) : me.mode === 'ghost' ? 0.72 : me.sheetT > 0 ? 0.8 : 1;
    b.pose(dt, a);
  }

  // ------------------------------------------------------------------------------------------------ the hands

  /** Where the one they're after has been: the hands follow the same way round. */
  private trackTrail() {
    const who = this.prey();
    if (who.id !== this.trailOf) {
      this.trail = [];
      this.trailOf = who.id;
    }
    if (who.lost) return;
    const g = this.track.seg(who.i, who.alt);
    const p = place(g, who.s, 0);
    const v = new THREE.Vector3(p.x, p.y, p.z);
    const yaw = yawOf(g.h);
    if (!this.trail.length) for (let k = 60; k > 0; k--) this.trail.push({ p: new THREE.Vector3(p.x - FX[g.h] * k * 0.5, p.y, p.z - FZ[g.h] * k * 0.5), yaw });
    if (this.trail[this.trail.length - 1].p.distanceTo(v) > 0.45) this.trail.push({ p: v, yaw });
    if (this.trail.length > 90) this.trail.splice(0, this.trail.length - 90);
  }

  private prey() {
    const me = this.me;
    const mine = { id: this.self.id, i: me.i, alt: me.alt, s: me.s, x: me.x, near: me.nearT > 0, lost: me.mode === 'lost', at: this.at, v: me.v };
    if (me.mode === 'run' ? me.nearT > 0 || this.alone : me.mode === 'lost') return mine;
    const f = this.living.filter((q) => q.r.has('near') && q.at.distanceTo(this.at) < 45)[0] ?? (me.mode === 'ghost' ? this.living[this.follow % Math.max(1, this.living.length)] : undefined);
    if (f) return { id: f.id, i: f.r.i, alt: f.r.alt, s: f.r.s, x: f.r.x, near: f.r.has('near'), lost: false, at: f.at, v: f.r.st!.v };
    return mine;
  }

  private gap = 5;
  private hands(dt: number) {
    const who = this.prey();
    const me = this.me;
    const lost = who.lost;
    this.quake = Math.max(0, this.quake - dt);
    const want = lost ? 2.6 : who.near ? 3 : 19;
    this.gap = damp(this.gap, want, lost ? 7 : who.near ? 3.2 : this.quake > 0 ? 4 : 1.1, dt);
    const back = (m: number) => this.trail[Math.max(0, this.trail.length - 1 - Math.round(m / 0.45))];
    for (const h of this.stage.hands.all) {
      const spot = back(this.gap + h.n * (lost ? 0.5 : 0.75));
      if (!spot) continue;
      const first = !h.shown;
      h.shown = true;
      h.biome = this.stage.biome;
      h.speed = Math.max(6, who.v);
      const side = clamp([1.95, -2.0, 0.1][h.n] + who.x * 0.35, -2.7, 2.7);
      const c = Math.cos(spot.yaw);
      const s = -Math.sin(spot.yaw);
      h.to.set(spot.p.x + c * side, spot.p.y, spot.p.z + s * side);
      h.toYaw = spot.yaw + (this.quake > 0 ? Math.sin(this.t * 14 + h.n * 2) * 1.4 : 0);
      h.mood = 'chase';
      if (lost) {
        const fallen = me.why === 'fall' || me.why === 'edge';
        if (!fallen && h.n === 0 && me.lostT > 0.3) {
          h.to.set(this.at.x, this.at.y + (me.why === 'caught' ? 0.3 : -0.9), this.at.z);
          if (me.why === 'caught') h.mood = 'grab';
          else {
            const g = me.seg;
            const o = right(g.h);
            h.to.set(this.at.x - FX[g.h] * 2.4 - FX[o] * 1.7, floorAt(g, me.s), this.at.z - FZ[g.h] * 2.4 - FZ[o] * 1.7);
            h.mood = me.lostT > 0.8 ? 'tap' : 'chase';
          }
        } else if (me.lostT > 0.35 + h.n * 0.2) h.mood = fallen || h.n === 1 ? 'wave' : 'tap';
      }
      if (first) {
        h.pos.copy(h.to);
        h.yaw = h.toYaw;
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ the camera

  private camera(dt: number, now = false) {
    const me = this.me;
    const st = this.stage;
    const g = me.seg;
    const danger = me.mode === 'run' && me.nearT > 0 ? 1 : 0;
    this.back = damp(this.back, danger, 3, dt);
    let d = yawOf(g.h) - this.camYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.camYaw += d * (now ? 1 : 1 - Math.exp(-8.5 * dt));
    // Follows the path's own height, and only some of your side to side and hops, so the road stays steady.
    const fx = FX[right(g.h)];
    const fz = FZ[right(g.h)];
    const p = this.at.clone();
    if (me.mode !== 'ghost') {
      p.x -= fx * me.x * 0.42;
      p.z -= fz * me.x * 0.42;
      const floor = floorAt(g, me.s);
      p.y = me.mode === 'lost' && (me.why === 'fall' || me.why === 'edge') ? floor : floor + Math.max(0, me.y) * (me.chickenT > 0 ? 0.7 : 0.22);
    }
    if (now) this.camAt.copy(p);
    else {
      const k = 1 - Math.exp(-26 * dt);
      this.camAt.x += (p.x - this.camAt.x) * k;
      this.camAt.z += (p.z - this.camAt.z) * k;
      this.camAt.y = damp(this.camAt.y, p.y, 9, dt);
    }
    // The first seconds: looking back at what's coming, then swinging round behind you.
    const intro = this.t < 2.6 ? 1 - smooth(clamp((this.t - 0.75) / 1.45, 0, 1)) : 0;
    const spin = this.demo ? 0 : this.lookBack * Math.PI + intro * Math.PI * 0.88;
    const fell = me.why === 'fall' || me.why === 'edge';
    const lostSpin = me.mode === 'lost' ? smooth(clamp((me.lostT - 0.2) / 2.2, 0, 1)) * (fell ? 2.55 : me.why === 'caught' ? 2.2 : 0.85) : 0;
    const yaw = this.camYaw + spin + lostSpin + this.tour;
    const big = me.shroomT > 0 ? 1.25 : 1;
    const dist = (lerp(6.6, 8, this.back) - intro * 1.4 + (me.mode === 'ghost' ? 1.5 : 0)) * big - (me.mode === 'lost' && !fell ? 0.8 : 0);
    const high = (lerp(4.45, 4.95, this.back) - intro * 2.7 - this.lookBack * 0.9 + (me.mode === 'lost' ? 0.7 : 0)) * big;
    st.cam.position.set(this.camAt.x + Math.sin(yaw) * dist, this.camAt.y + high, this.camAt.z + Math.cos(yaw) * dist);
    const ahead = lerp(5.8, 0.5, Math.max(intro, this.lookBack, clamp(lostSpin, 0, 1), Math.min(1, Math.abs(this.tour))));
    st.look(new THREE.Vector3(this.camAt.x - Math.sin(this.camYaw + spin) * ahead, this.camAt.y + lerp(1.05, 1.0, intro), this.camAt.z - Math.cos(this.camYaw + spin) * ahead));
    const fov = 61 + clamp((me.v - 10) / 11, 0, 1) * 7 + (me.boostT > 0 ? 12 : 0);
    st.cam.fov = damp(st.cam.fov, st.cam.aspect < 1 ? fov + 12 : fov, 4, dt || 0.016);
    st.focus.set(this.at.x + FX[g.h] * 13, this.at.y, this.at.z + FZ[g.h] * 13);
    const u = st.post.u;
    u.uRush.value = damp(u.uRush.value, me.boostT > 0 ? 1 : clamp((me.v - 17) / 14, 0, 0.22), 6, dt);
    u.uDanger.value = damp(u.uDanger.value, danger && !me.opening ? 0.85 : 0, 5, dt);
    u.uGrey.value = damp(u.uGrey.value, me.mode === 'ghost' ? 0.42 : me.mode === 'lost' ? 0.25 : 0, 3, dt);
    u.uFlash.value = damp(u.uFlash.value, 0, 9, dt);
    this.sound.heat = damp(this.sound.heat, me.mode === 'run' ? (danger ? 1 : 0.35 + clamp(me.dist / 6000, 0, 0.25)) : 0.1, 2, dt);
    this.sound.update(me.mode === 'run' ? me.v : 2);
  }
  /** The title screen walks the camera round. */
  tour = 0;

  private trailFx(dt: number) {
    const me = this.me;
    const p = this.stage.puffs;
    const y = this.at.y;
    if (me.boostT > 0) for (let i = 0; i < 2; i++) p.one(this.at.x + (Math.random() - 0.5) * 0.7, y + Math.random() * 1.2, this.at.z + (Math.random() - 0.5) * 0.7, 0, 0.5, 0, new THREE.Color().setHSL(Math.random(), 1, 0.6).multiplyScalar(2.4), { size: 0.22, life: 0.5 });
    if (me.sliding && Math.random() < dt * 40) p.one(this.at.x, y + 0.1, this.at.z, (Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2, new THREE.Color(LOOKS[this.stage.biome].stoneA), { size: 0.45, life: 0.5, grow: 1.5, alpha: 0.6 });
    if (me.chickenT > 0 && Math.random() < dt * 14) p.one(this.at.x, y + 2, this.at.z, (Math.random() - 0.5) * 3, 0.4, (Math.random() - 0.5) * 3, new THREE.Color('#ffffff'), { size: 0.2, life: 1.2, grav: 1.5 });
    if (me.magnetT > 0 && Math.random() < dt * 20) p.one(this.at.x + (Math.random() - 0.5) * 3, y + Math.random() * 2, this.at.z + (Math.random() - 0.5) * 3, 0, 1, 0, new THREE.Color(3, 0.6, 0.6), { size: 0.12, life: 0.4 });
  }

  // ------------------------------------------------------------------------------------------------ the numbers

  private paint(dt: number) {
    const me = this.me;
    const h = this.hud;
    h.update(dt);
    if (this.demo) return;
    h.numbers(me.score, me.mult, me.coins, me.dist, me.meter, me.boostT / RULE.boost);
    const on = (['chicken', 'sheet', 'shroom', 'magnet'] as const).find((k) => me[`${k}T`] > 0) as Relic | undefined;
    h.pocket(me.item, on ?? null, on ? me[`${on as 'magnet'}T`] / RULE[on as 'magnet'] : 0);
    if (!this.everTripped) this.clean = me.dist;
    if (!this.everCoin && !me.coins) this.poor = me.dist;
    this.goalT -= dt;
    if (this.goalT < 0) {
      this.goalT = 0.5;
      const t = this.tally();
      for (const q of finished([...this.save.done, ...this.goalsNow], t, this.lifeNow())) {
        this.goalsNow.push(q.id);
        this.sound.goal();
        h.say(`${q.text} ✓  ×${multFor(this.save.done.length + this.goalsNow.length)}`, 'goal', 2.2);
      }
      this.showGoals();
      if (!this.bestDone && this.save.best > 500 && me.score > this.save.best) {
        this.bestDone = true;
        this.sound.goal();
        h.say('NEW BEST!', 'gold', 1.8);
      }
      const rows = [
        { name: this.self.name, score: Math.floor(me.score), state: me.mode, me: true, idol: this.holder === this.self.id && me.alive },
        ...[...this.friends.values()].filter((f) => !f.gone && f.r.known).map((f) => ({ name: f.name, score: f.r.st!.d, state: (f.r.ghost ? 'ghost' : f.r.lost ? 'lost' : 'run') as 'run', me: false, idol: this.holder === f.id && f.r.alive })),
      ].sort((a, b) => b.score - a.score);
      h.showCrew(rows.length > 1 ? rows : []);
    }
    const over = (p: THREE.Vector3, up: number) => this.stage.onScreen(p.clone().setY(p.y + up));
    const mine = over(this.at, me.shroomT > 0 ? 4 : 2.15);
    h.tag(this.self.id, '', mine && { ...mine, heat: this.holder === this.self.id && !this.alone && me.alive ? this.heat : -1, state: 'run' });
    for (const f of this.friends.values()) {
      if (f.gone) continue;
      const q = f.r.known && f.at.distanceTo(this.camAt) < 70 ? over(f.at, f.act.shroom ? 4 : 2.1) : null;
      h.tag(f.id, f.name, q && { ...q, heat: this.holder === f.id && f.r.alive ? this.heat : -1, state: f.r.ghost ? 'ghost' : f.r.lost ? 'lost' : 'run' });
    }
  }

  private showGoals() {
    if (this.demo) return;
    const t = this.tally();
    const l = this.lifeNow();
    this.hud.showGoals(current([...this.save.done, ...this.goalsNow]).map((goal) => ({ goal, at: goal.at(t, l) })));
  }

  private tally(): Tally {
    const m = this.me;
    return { coins: m.coins, metres: m.dist, score: m.score, jumps: m.tally.jumps, slides: m.tally.slides, trips: m.tally.trips, smashes: m.tally.smashes, relics: m.tally.relics, boosts: m.tally.boosts, gates: m.tally.gates, poor: this.poor, clean: this.clean, saves: this.saves, shoves: this.shoves, passes: this.gave };
  }
  private lifeNow() {
    const l = { ...this.life };
    const t = this.me.tally;
    l.coins += this.me.coins;
    l.metres += this.me.dist;
    l.jumps += t.jumps;
    l.slides += t.slides;
    l.smashes += t.smashes;
    l.relics += t.relics;
    return l;
  }

  /** The keys, as you need them, for your first few runs. */
  private coach() {
    const me = this.me;
    const h = this.hud;
    if (!me.alive) {
      if (me.mode === 'ghost') h.tip('MOUSE+A+D', 'float about  ·  click to BOO  ·  the next shrine brings you back');
      else h.tip(null);
      return;
    }
    if (this.save.life.runs >= 4) return h.tip(me.item && me.nearT > 0 ? 'Q' : null, me.item ? 'use your ' + RELIC_NAMES[me.item][0] : '');
    const g = me.seg;
    const o = g.course.obs.find((q) => q.s + q.len > me.s && q.s < me.s + me.v * 1.5 && !this.broken.has(brokenKey(g.i, g.alt, q.id)));
    const c = cornerSoon(me, 1.15);
    if (this.t > 2.4 && this.t < 6.2) h.tip('MOUSE', 'move it to lean side to side (or hold A / D)');
    else if (o) {
      const x = through(o);
      if (o.kind === 'gap' || o.kind === 'root' || o.kind === 'rubble') h.tip('W', 'jump');
      else if (o.kind === 'log' || o.kind === 'fire') h.tip('S', 'slide under it');
      else if (o.kind === 'door') h.tip('CLICK', 'smash it');
      else h.tip('MOUSE', x !== null && x < 0 ? 'lean left' : 'lean right');
    } else if (c) h.tip(c.turn < 0 ? 'A' : c.turn > 0 ? 'D' : 'A+D', c.turn < 0 ? 'turn left' : c.turn > 0 ? 'turn right' : 'left or right, your call');
    else if (me.meter >= 1) h.tip('SHIFT', 'your bar is full: ZOOMIES');
    else if (me.item) h.tip('Q', 'use your ' + RELIC_NAMES[me.item][0]);
    else h.tip(null);
  }

  // ------------------------------------------------------------------------------------------------ going down

  private gone(dt: number) {
    const me = this.me;
    if (this.ended || this.demo) return;
    const alone = this.alone;
    if (me.mode === 'lost') {
      if (!this.lostSound && me.lostT > 1 && !this.living.length) {
        this.lostSound = true;
        this.sound.lost();
      }
      if (alone) {
        if (me.lostT > 1.5 && !this.waiting) this.waiting = { cost: reviveCost(this.revived), left: 6 };
        if (this.waiting) {
          this.waiting.left -= dt;
          if (this.waiting.left <= 0) this.finish();
        }
      } else if (me.lostT > CREW.window + 0.3 && this.living.length) {
        this.haunted('YOU’RE A GHOST');
      }
    } else if (me.mode === 'run' && this.living.some((f) => f.r.S - me.S > CREW.behind)) this.haunted('LEFT BEHIND');
    if (alone && me.mode !== 'ghost') return;
    // The host calls it when there's nobody left to run.
    if (me.alive || this.living.length) this.noOne = 0;
    else {
      this.noOne += dt;
      if (this.noOne > 2 && this.host()) {
        this.send?.({ t: 'over' });
        this.finish();
      } else if (this.noOne > 6) this.finish();
    }
  }

  private haunted(why: string) {
    const me = this.me;
    this.at.copy(this.spot({ i: me.i, alt: me.alt, s: me.s, x: me.x, y: 1 }));
    this.ghostX = me.x;
    me.mode = 'ghost';
    me.graceT = 0;
    if (this.holder === this.self.id) this.giveIdol(this.nextHolder());
    this.hud.say(why, 'ghost', 2.2);
  }

  /** On your own: pay to get back up. */
  payUp(): boolean {
    const w = this.waiting;
    const me = this.me;
    if (!w || this.save.bank + me.coins < w.cost) return false;
    const bank = Math.min(this.save.bank, w.cost);
    this.save.bank -= bank;
    this.paid.coins += w.cost - bank;
    me.coins -= w.cost - bank;
    this.revived++;
    const fell = me.why === 'fall' || me.why === 'edge' || me.why === 'wall';
    const g = me.seg;
    const spot = fell && me.s > g.len - 5 ? this.after() : safeSpot(this.track, { i: me.i, a: me.alt, s: me.s, x: me.x }, me);
    me.revive({ i: spot.i, s: spot.s, alt: spot.a, x: clamp(spot.x, -2, 2) }, 2.4);
    this.snap();
    this.sound.save();
    this.hud.say('BACK TO WORK', 'good', 1.4);
    return true;
  }
  /** Round the corner you missed. */
  private after(): Fix {
    const n = this.track.seg(this.me.i + 1);
    return { i: n.i, a: n.alt, s: 2, x: 0 };
  }

  private sumUp(): Sum {
    const m = this.me;
    return [Math.floor(m.score), m.coins, Math.floor(m.dist), m.tally.trips, this.saves, this.shoves, this.boos, this.gave];
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    this.hud.root.classList.add('ended');
    this.waiting = null;
    const me = this.me;
    const s = this.save;
    s.life = { ...this.lifeNow(), runs: s.life.runs + 1 };
    const best = me.score > s.best;
    s.best = Math.max(s.best, Math.floor(me.score));
    s.far = Math.max(s.far, Math.floor(me.dist));
    s.bank += me.coins;
    s.done.push(...this.goalsNow);
    this.send?.({ t: 'sum', v: this.sumUp() });
    this.sound.playing = false;
    this.hud.tip(null);
    this.hud.offer(null);
    this.done({ rows: this.rows(), why: me.why, metres: me.dist, best, goals: this.goalsNow, earned: me.coins });
  }

  /** The final table (friends' own counts arrive a moment after the end). */
  rows(): Row[] {
    const st = (f: Friend): Sum => f.sum ?? [f.r.st?.d ?? 0, f.r.st?.c ?? 0, Math.floor(f.r.known ? f.r.S : 0), 0, 0, 0, 0, 0];
    return [
      { id: this.self.id, name: this.self.name, me: true, sum: this.sumUp(), outfit: this.self.outfit },
      ...[...this.friends.values()].filter((f) => f.r.known).map((f) => ({ id: f.id, name: f.name, me: false, sum: st(f), outfit: f.outfit })),
    ].sort((a, b) => b.sum[0] - a.sum[0]);
  }
  dress(o: Outfit) {
    this.self.outfit = o;
    this.body.dress(o);
  }
  get over() {
    return this.ended;
  }
  /** After it's over the picture keeps moving. */
  idleFrame(dt: number) {
    this.t += dt;
    this.others(dt);
    if (this.me.mode === 'lost') this.me.step(dt, noKeys());
    this.pose(dt);
    this.hands(dt);
    this.camera(dt);
    this.hud.update(dt);
  }
  /** For tests in the browser. */
  peek() {
    const m = this.me;
    return { S: m.S, i: m.i, mode: m.mode, why: m.why, score: m.score, coins: m.coins, biome: BIOMES[m.seg.biome], holder: this.holder, heat: this.heat, friends: [...this.friends.values()].map((f) => ({ id: f.id, name: f.name, alive: f.r.alive, ghost: f.r.ghost, S: f.r.known ? f.r.S : -1 })) };
  }

  dispose() {
    this.body.dispose();
    for (const f of this.friends.values()) f.body.dispose();
    for (const p of this.peels) p.m.removeFromParent();
    this.stage.hands.all.forEach((h) => (h.shown = false));
    this.stage.hands.onThump = null;
    this.stage.world.clear();
    this.stage.clearBits();
    this.sound.playing = false;
    this.hud.root.querySelectorAll('.ih-tag').forEach((e) => e.remove());
  }
}
