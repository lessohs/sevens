// The picture of a fight: the arena, both bodies, the effects, and above all the camera. In the fight you look out of
// your own fighter's eyes; intros, supers and endings cut away to see both.

import * as THREE from 'three';
import { Arcs } from './arcs.ts';
import { textureLimit } from './model.ts';
import { Actor, damp } from './actor.ts';
import { Fx } from './fx.ts';
import { Ink, PAINT } from './ink.ts';
import { KEY } from './looks.ts';
import { Post } from './post.ts';
import type { Quality } from './quality.ts';
import { POWERS } from './powers.ts';
import { Relics } from './relics.ts';
import { BIOS, type FighterId, STATS } from './roster.ts';
import { armed, type Ev, moveOf, type State, TECH } from './sim.ts';
import { only, sign } from './sign.ts';
import { loadStage, type Stage } from './stage.ts';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const TINT = new THREE.Color(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0), FLIP = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);

/** How much the eyes ride along with the recorded head (position, then turning) in each state. */
/** While these last, your eyes go back to your opponent. */
/** The name of their super, broken into lines for the big letters. */
const shout = (id: FighterId) => { const w = moveOf(id, 'sup').name.toUpperCase().split(' '); return w.length > 2 ? `${w.slice(0, -1).join(' ')}|${w[w.length - 1]}` : w.join('|'); };
/** Whose throws are seen from the side: chest to chest, there's nothing to see through your own eyes but a shoulder. */
const CLOSE = new Set<FighterId>(['nightjar', 'cormac']);
const REELING = new Set(['hit', 'stagger', 'crumple', 'air']);
const DRAWN = new Set(['atk', 'cast', 'thr', 'thrown', 'hit', 'stagger', 'crumple', 'air', 'parry', 'ko', 'dizzy', 'win']);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const RIDE: Record<string, [number, number]> = { free: [0.35, 0], jump: [0.5, 0], dash: [0.4, 0], duck: [0.9, 0], blk: [0.45, 0], bstun: [0.55, 0.06], parry: [0.45, 0.04], atk: [0.42, 0.05], cast: [0.4, 0.03], thr: [0.6, 0.12], hit: [0.75, 0.2], stagger: [0.8, 0.24], crumple: [0.95, 0.3], air: [1, 0.55], down: [1, 0.6], getup: [1, 0.35], thrown: [1, 0.6], ko: [1, 0.8], tech: [0.6, 0.05], dizzy: [0.9, 0.35], win: [0.6, 0.1], intro: [0.5, 0] };

export interface Look { fov: number; shake: number; blur: boolean; gore: boolean; bright: number }
/** How far into a knockout the picture turns to the winner, in steps. */
export const WINNER = 80;
/** While these last, words can be painted across the cage. */
const LIVE = new Set<State['phase']>(['ready', 'fight', 'finish']);
const called = (id: FighterId) => BIOS[id].alias.replace(' ', '|');
type Shot = { kind: 'face' | 'side' | 'grab' | 'fall' | 'win' | 'show' | 'orbit' | 'pose'; who: number; t: number; side?: number };

export class World {
  readonly cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.045, 320);
  readonly post: Post;
  readonly fx = new Fx();
  readonly ink = new Ink();
  readonly arcs = new Arcs();
  readonly relics = new Relics(this.fx);
  actors: Actor[] = [];
  look: Look = { fov: 64, shake: 1, blur: true, gore: true, bright: 1 };
  /** Seconds since the start; the arena's clock. */
  time = 0;
  /** Whose eyes: 0 or 1, or -1 to watch from outside. */
  me = 0;
  shot: Shot | null = null;
  /** The select screen: turn the fighter by this much. */
  turn = 0;
  private cache = new Map<string, Promise<Actor>>();
  private kick = new THREE.Vector3();
  private kickV = new THREE.Vector3();
  private shove = new THREE.Vector3();
  private shoveV = new THREE.Vector3();
  private shock = 0;
  private hurt = 0;
  private drama = 0;
  private flash = 0;
  /** Seconds left of a painted-over background, of ink on paper; who's painting; speed lines; the lens punching in. */
  private painting = 0;
  private inking = 0;
  private painter = 0;
  /** What a throw's camera is following, once it has something to follow. */
  private hub = new THREE.Vector4();
  /** How much further the paint behind a combo jumps out, just after a hit. */
  private swell = 0;
  /** Seconds of paint left behind an ability that's just gone off. */
  private surge = 0;
  /** How much of the picture that paint takes, and a word across it, for the moments that deserve one. */
  private loud = 0.62;
  private word = '';
  private said = 9;
  private long = 0.5;
  private cry(word: string, who: number, long = 0.54, ink = 0.09) { this.word = word; this.said = 0; this.long = long; this.painter = who; this.surge = long - 0.08; this.loud = 1; this.inking = ink; }
  /** Are the round calls painted into the cage? (Otherwise the display has to say them.) */
  get calls() { return this.me >= 0 && this.actors.length === 2; }
  private lines = 0;
  private punch = 0;
  private black = 1;
  private blind = 0;
  private dark = 1;
  private aim = new THREE.Vector3(0, 1.4, 0);
  private eyeP = new THREE.Vector3();
  private eyeWas = new THREE.Vector3();
  /** How far the view is being turned down and across to keep them in it. */
  private keep = new THREE.Vector2();
  private rootWas = new THREE.Vector3();
  private lookQ = new THREE.Quaternion();
  /** How far you've turned your eyes from your opponent: up, and to the left. */
  private glance = { x: 0, y: 0 };
  private still = 9;
  private glanced = { x: 0, y: 0 };
  private spin = 0;
  /** Where the eyes were last frame, and how far they moved in a sixtieth of a second. */
  private stood = new THREE.Vector3();
  private pace = new THREE.Vector3();
  private goal = new THREE.Vector3();
  private push = new THREE.Vector3();
  private pushed = new THREE.Vector3();
  private slip = new THREE.Vector3();
  private head = new THREE.Euler(0, 0, 0, 'YXZ');
  private ride = [0.35, 0];
  private fovNow = 64;
  private lastSt = '';
  private castN = true;
  private casting = 0;
  private fp = false;
  private hype = 0.25;

  private constructor(readonly renderer: THREE.WebGLRenderer, readonly stage: Stage, private q: Quality) {
    this.post = new Post(renderer, q);
    stage.scene.add(this.fx.group, this.relics.group, this.arcs.group, this.ink.mesh);
    // Your own head isn't drawn for you, but it should still throw a shadow.
    const sm = renderer.shadowMap as THREE.WebGLRenderer['shadowMap'] & { render(l: THREE.Light[], s: THREE.Scene, c: THREE.Camera): void }, orig = sm.render;
    sm.render = (l, s, c) => { const was = c.layers.mask; c.layers.enable(1); c.layers.enable(2); orig.call(sm, l, s, c); c.layers.mask = was; };
  }

  static async create(canvas: HTMLCanvasElement, q: Quality): Promise<World> {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.info.autoReset = false;
    return new World(r, await loadStage(r, q), q);
  }

  /** Loads a fighter once and keeps them (two copies for a mirror match). */
  fighter(id: FighterId, copy = 0): Promise<Actor> {
    const k = id + copy;
    let a = this.cache.get(k);
    if (a) { this.cache.delete(k); this.cache.set(k, a); } else { textureLimit(this.q.tex); a = Actor.load(id); this.cache.set(k, a); a.catch(() => this.cache.delete(k)); }
    return a;
  }

  /** Puts these fighters in the cage. */
  async cast(ids: FighterId[]): Promise<void> {
    const my = ++this.casting, list = await Promise.all(ids.map((id, i) => this.fighter(id, ids.indexOf(id) !== i ? 1 : 0)));
    if (my !== this.casting) return; // someone else was called for meanwhile
    for (const a of this.actors) if (!list.includes(a)) a.group.removeFromParent();
    this.actors = list;
    this.castN = true;
    // Let go of whoever hasn't been used for longest.
    for (const [k, p] of this.cache) {
      if (this.cache.size <= this.q.keep) break;
      const a = await p.catch(() => null);
      if (my !== this.casting) return;
      if (a && !this.actors.includes(a)) { this.cache.delete(k); this.relics.drop(a); a.dispose(); }
    }
    for (const a of list) a.model.detail(this.q.full);
    for (const a of list) { this.stage.scene.add(a.group); this.relics.equip(a); }
    this.relics.clear();
    this.stage.live.cast(list[0].model.id, (list[1] ?? list[0]).model.id);
    // Every surface is prepared now, so nothing stutters the first time it's seen.
    await this.renderer.compileAsync(this.stage.scene, this.cam).catch(() => {});
    if (my !== this.casting) return;
    // Weapons and shadows are only prepared by being drawn, so draw them all once where nobody sees.
    const words = ['K.O.', 'NO|MERCY', 'PARRY', 'BREAK', 'FIGHT', 'ROUND 1', 'ROUND 2', 'FINAL|ROUND', 'FINISH IT', ...list.flatMap((a) => [shout(a.model.id), called(a.model.id)])];
    only(words);
    for (const t of words) this.renderer.initTexture(sign(t));
    const r = this.renderer, to = new THREE.WebGLRenderTarget(4, 4), put = this.relics.show(list);
    for (const m of this.arcs.meshes) m.visible = true;
    r.setRenderTarget(to); r.shadowMap.autoUpdate = true;
    r.render(this.stage.scene, this.cam);
    r.setRenderTarget(null); to.dispose(); put(); this.arcs.clear();
    list.forEach((a, i) => a.onStep(() => this.onStep?.(i, a)));
  }
  onStep: ((who: number, a: Actor) => void) | null = null;
  /** The knockout letters are up. */
  signing = false;

  resize(w: number, h: number, dpr: number) {
    const q = this.q, k = Math.min(dpr, q.dpr) * q.scale;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), false);
    this.cam.aspect = w / Math.max(1, h);
    this.post.resize(w * k, h * k, q);
  }
  setQuality(q: Quality) { this.q = q; this.stage.setQuality(q); this.fx.amount = q.rain > 1000 ? 1 : 0.5; this.ink.rich = q.rain > 1000; for (const a of this.actors) a.model.detail(q.full); }

  /** Fades from black. */
  /** Starts the next picture afresh, out of black (0: straight in). */
  fade(from = 1) { this.black = from; this.post.cut(); }
  setShot(kind: Shot['kind'] | null, who = 0) { this.shot = kind ? { kind, who, t: 0 } : null; this.hub.w = 0; this.post.cut(); }

  private bump(pitch: number, yaw: number, roll: number) { this.kickV.x += pitch * this.look.shake; this.kickV.y += yaw * this.look.shake; this.kickV.z += roll * this.look.shake; }

  /** The walls light up from behind whoever this lands on. */
  private wave(p: State['p'], who: number, power: number) { this.stage.live.amount = Math.min(1, 0.35 + this.look.shake); this.stage.live.wave(p[who].fx, p[who].fz, power, who); }

  /** What a weapon leaves where it lands: a cut, a burst of fire, a dent in the air, a web of lightning. */
  private bite(id: FighterId, at: THREE.Vector3, heavy: boolean, angle: number) {
    const { ink, fx } = this, r = () => Math.random() - 0.5, k = heavy ? 1 : 0.66;
    if (id === 'nightjar') { const w = angle + 0.35 + r() * 0.7; ink.put('cut', at, 1.05 * k, 0.17 * k, w, 0.24, id); if (heavy) ink.put('cut', at, 0.95, 0.13, w + 1.4 + r() * 0.4, 0.3, id, true); }
    else if (id === 'cormac') { ink.put('splash', at, 0.62 * k, 0.62 * k, r() * 6, 0.26, id); fx.spray(at, UP, heavy ? 34 : 14, 0xffa040); }
    else if (id === 'anvil') { ink.put('ring', at, 1.25 * k, 1.25 * k, r() * 6, 0.34, id); ink.put('star', at, 0.46 * k, 0.46 * k, r() * 6, 0.12, id); this.shock = Math.max(this.shock, 0.8 * k); this.bump(1.4 * k, 0, r() * 2); }
    else { ink.put('bolt', at, 0.8 * k, 0.8 * k, r() * 6, 0.24, id); fx.spray(at, UP, heavy ? 20 : 9, 0x70d8ff); }
  }

  /** What happened in the rules this step: sparks, shakes, cuts. */
  event(e: Ev, s: State) {
    const { fx, me } = this, p = s.p, a = this.actors[e.who], o = this.actors[1 - e.who];
    if (this.calls && s.need <= 5) {
      if (e.k === 'fight') { this.cry('FIGHT', me, 0.6, 0); this.lines = 1; this.shock = 0.6; this.wave(p, me, 1); }
    }
    if (!a || !o) { if (e.k === 'round') { this.said = 9; this.surge = 0; this.fx.clear(); this.ink.clear(); this.arcs.clear(); this.stage.live.clear(); this.fade(); this.shot = null; this.lastSt = ''; if (this.calls && s.need <= 5) this.cry(p.every((q) => q.wins === s.need - 1) ? 'FINAL|ROUND' : `ROUND ${e.n}`, 1 - me, 0.95, 0); } return; }
    const mine = e.who === me, dir = A.set(p[e.who].fx, 0.12, p[e.who].fz).clone();
    const m = e.mv ? moveOf(p[e.who].id, e.mv) : null, at = o.mark(m?.v ?? 'H', a.chest, new THREE.Vector3());
    switch (e.k) {
      case 'hit': case 'counter': {
        const heavy = !!e.heavy, head = (m?.v ?? 'H') === 'H' || m?.v === 'O';
        fx.gore = this.look.gore;
        if (mine || me < 0) fx.strike(at, dir.setY(0.25), heavy, head, 1 - p[1 - e.who].hp / STATS[p[1 - e.who].id].hp + (p[e.who].id === 'nightjar' ? 0.25 : 0));
        o.hitFlash(heavy ? 0.9 : 0.5);
        this.wave(p, e.who, heavy ? 1 : 0.13);
        const kick = mv0(m?.v ?? 'H', p[1 - e.who].re), force = heavy ? (e.k === 'counter' ? 1.35 : 1) : e.k === 'counter' ? 0.85 : 0.42;
        if (mine || me < 0) { this.ink.hit(at, C.copy(at).addScaledVector(D.set(p[e.who].fx, 0, p[e.who].fz), heavy ? 0.5 : 0.36), p[e.who].id, force, kick); if (heavy) { this.punch = 1; this.lines = Math.max(this.lines, 0.55); } }
        else { this.painter = e.who; this.lines = Math.max(this.lines, heavy ? 1 : 0.35); }
        if (m && armed(p[e.who], m)) this.bite(p[e.who].id, mine || me < 0 ? at : D.set(0, -0.06, -0.95).applyQuaternion(this.cam.quaternion).add(this.cam.position), heavy, kick);
        if (m?.zap) { fx.light(at, 0x46c8ff, 15, 0.22); fx.spray(at, UP, 24, 0x70d8ff); }
        if (mine) { this.bump(heavy ? 1.6 : 0.5, 0, (Math.random() - 0.5) * (heavy ? 1.6 : 0.6)); this.shock = Math.max(this.shock, heavy ? 0.42 : 0.12); }
        else if (me >= 0) {
          const re = p[me].re, k = heavy ? 1 : 0.55;
          this.bump(re === 'hf' ? 7 * k : re === 'hb' || re === 'hd' ? -6 * k : 2 * k, re === 'hl' ? 8 * k : re === 'hr' ? -8 * k : 0, re === 'hl' ? 6 * k : re === 'hr' ? -6 * k : (Math.random() - 0.5) * 3);
          this.shock = Math.max(this.shock, heavy ? 1 : 0.6); this.hurt = Math.min(1, this.hurt + (e.d ?? 20) / 130);
          if (heavy) this.flash = 0.02;
        } else this.bump(heavy ? 1.2 : 0.4, 0, 0);
        this.hype = Math.min(1, this.hype + (heavy ? 0.2 : 0.06)); this.swell = heavy ? 0.2 : 0.1;
        // The last blow of a super: everything stops, and it's seen from the side, in front of its own name.
        if (e.mv === 'sup' && s.phase === 'fight' && s.stop > 20) { this.setShot('side', e.who); this.painter = e.who; this.painting = 0.7; this.inking = 0.1; this.flash = 0.3; this.hype = 1; this.wave(p, e.who, 1.3); }
        break;
      }
      case 'armor': fx.guard(at, dir.negate(), true); break;
      case 'block':
        fx.guard(at.lerp(B.copy(a.chest).setY(at.y), 0.28), dir.negate(), !!e.heavy);
        if (e.heavy || mine) this.ink.put('ring', at, e.heavy ? 0.42 : 0.24, e.heavy ? 0.42 : 0.24, 0, 0.26, p[1 - e.who].id);
        if (!mine) { this.bump(-1.6, (Math.random() - 0.5) * 3, 0); this.shoveV.z += e.heavy ? 1.6 : 0.8; this.shock = Math.max(this.shock, e.heavy ? 0.4 : 0.2); } else this.bump(0.5, 0, (Math.random() - 0.5) * 2);
        break;
      case 'parry': {
        const mid = C.copy(a.chest).lerp(o.chest, 0.42).setY((a.eye.y + o.eye.y) / 2 - 0.1);
        fx.parry(mid, dir); this.wave(p, e.who, 0.9);
        // Two hands meeting: one hard star between you, and everything else gives way to it.
        if (!e.n) this.cry('PARRY', e.who);
        this.ink.put('ring', mid, 0.95, 0.95, 0, 0.55, p[e.who].id); this.ink.put('star', mid, 0.3, 0.3, 0, 0.12, p[e.who].id); this.ink.put('rays', mid, 1.7, 1.7, 0, 0.3, p[e.who].id); this.painter = e.who; this.lines = Math.max(this.lines, 0.7); this.punch = 1;
        this.shock = Math.max(this.shock, 0.5); this.hype = Math.min(1, this.hype + 0.3);
        this.bump(1.4, 0, mine ? 3 : -3);
        break;
      }
      case 'break': this.cry('BREAK', e.who); this.wave(p, e.who, 1); this.ink.put('ring', a.chest, 1.9, 1.9, 0, 0.6, p[e.who].id); this.ink.put('splash', a.chest, 1.5, 1.5, 0, 0.7, p[e.who].id, true); this.painter = e.who; this.lines = 1; fx.spray(a.chest, UP, 10, 0xff7040); this.punch = 1; this.shock = 0.9; break;
      case 'tech': fx.guard(C.copy(a.chest).lerp(o.chest, 0.5), UP, true); this.bump(-2, 0, 2); break;
      case 'slam': case 'land': {
        const b = p[e.k === 'slam' ? 1 - e.who : e.who];
        fx.splash(b.x, b.z, 2.4);
        if (e.k === 'slam') { this.wave(p, e.who, 1.1); C.set(b.x, 0.35, b.z); this.ink.put('splash', C, 1.5, 0.8, 0, 0.7, p[e.who].id); this.ink.put('rays', C, 2.2, 2.2, 0, 0.3, p[e.who].id); this.painter = e.who; this.lines = 1; this.punch = 1; }
        const self = (e.k === 'slam' ? 1 - e.who : e.who) === me;
        this.bump(self ? -9 : -2.4, 0, self ? 5 : (Math.random() - 0.5) * 2); this.shock = Math.max(this.shock, self ? 1 : 0.35);
        if (self && e.k === 'slam') { this.hurt = Math.min(1, this.hurt + 0.6); this.flash = 0.02; }
        this.hype = Math.min(1, this.hype + 0.15);
        break;
      }
      case 'wall': {
        this.stage.rattle(e.x!, e.y!, e.z!, clamp((e.d ?? 3) / 4, 0.5, 1.6)); this.stage.live.wave(e.x!, e.z!, clamp((e.d ?? 3) / 5, 0.4, 1.1), 1 - e.who);
        if (e.who === me) { this.bump(6, 0, 3); this.shock = 0.8; }
        break;
      }
      case 'step': fx.splash(p[e.who].x, p[e.who].z, 0.8); if (e.n === 2 && e.who === me) this.shoveV.y -= 1.4; break;
      case 'jump': fx.splash(p[e.who].x, p[e.who].z, 0.6); break;
      case 'cast': this.ink.put('ring', C.copy(a.chest).addScaledVector(D.set(p[e.who].fx, 0, p[e.who].fz), mine && this.fp ? 1.2 : -0.35), 0.8, 0.8, 0, 0.5, p[e.who].id); break;
      case 'power': {
        const w = POWERS[p[e.who].id][+e.mv![1] - 1], c = a.chest;
        this.wave(p, e.who, 0.6);
        this.painter = e.who; this.surge = 0.42; this.loud = 0.62; if (!mine) this.ink.put('splash', C.copy(c).addScaledVector(D.set(p[e.who].fx, 0, p[e.who].fz), -0.4), 1.1, 1.1, 0, 0.45, p[e.who].id, true);
        if (w.kind === 'arm') { fx.light(c, p[e.who].id === 'blackout' ? 0x46c8ff : 0xffa050, 26, 0.3); this.hype = Math.min(1, this.hype + 0.15); }
        else if (w.kind === 'ring') { fx.light(c, 0xffc060, 40, 0.4); fx.ring(c, 1.3, 0.35, 0xffc870); this.shock = Math.max(this.shock, 0.5); this.bump(-1.5, 0, 0); }
        else if (w.kind === 'fast') { fx.light(c, 0x46c8ff, 26, 0.3); fx.spray(c, UP, 30, 0x60d0ff); if (mine) this.flash = 0.1; }
        else if (w.kind === 'dark') { fx.light(o.headAt, 0x9fb4c0, 40, 0.3); if (mine || !this.fp) fx.spray(o.headAt, UP, 40, 0xcfe0ea); else { this.flash = 0.4; this.shock = 1; } }
        else if (w.kind === 'mark') { fx.ring(o.chest, 0.9, 0.35, 0xff3038); fx.light(o.chest, 0xff3038, 20, 0.35); }
        else if (w.kind === 'rise') { { const q = p[e.who], z = p[1 - e.who], f = mine && this.fp ? 0.75 : 0; this.relics.scatter(q.x + (z.x - q.x) * f, q.z + (z.z - q.z) * f); } for (let n = 0; n < 3; n++) fx.burst('dust', C.set(p[e.who].x, 0.2 + n * 0.5, p[e.who].z), UP, 10, 3, 0.7, 0.16, 0.6, 0x15100d, -1, 0); fx.burst('spark', C.set(p[e.who].x, 0.6, p[e.who].z), UP, 30, 3.6, 0.7, 0.008, 0.6, 0xc02830, 2, 0.04); this.bump(mine ? -5 : 0, 0, 0); }
        else if (w.kind === 'steel') this.bump(mine ? -1 : 0, 0, mine ? 2 : 0);
        else if (w.kind === 'light') fx.light(C.set(p[e.who].x, 1, p[e.who].z), 0xffd080, 34, 0.6);
        break;
      }
      case 'drain': if (!mine && this.fp) { this.bump((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 2); this.hurt = Math.min(0.7, this.hurt + 0.14); } fx.light(C.copy(a.tip.rh).lerp(o.chest, 0.5), 0xb8ffd0, 1.6, 0.12); break;
      case 'burst': C.set(e.x!, e.y!, e.z!); this.painter = e.who; this.surge = 0.55; this.loud = 0.8; this.lines = 1; for (let n = 0; n < Math.min(6, 1 + (e.n ?? 1)); n++) this.ink.put('stroke', B.copy(C).add(D.set((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.3)), 0.9, 0.14, 0.7 + n * 1.1 + Math.random() * 0.5, 0.42, p[e.who].id, n % 2 > 0); this.ink.put('rays', C, 2, 2, 0, 0.3, p[e.who].id); fx.ring(C.set(e.x!, e.y!, e.z!), 1.5, 0.4, 0xff3038); fx.light(C, 0xff3038, 60, 0.35); fx.burst('spark', C, UP, 12 * Math.min(8, e.n ?? 1), 4.5, 1.3, 0.008, 0.6, 0xff4048, 4, 0.05); this.shock = Math.max(this.shock, 0.8); this.drama = 0.35; break;
      case 'fizz': {
        const w = POWERS[p[e.who].id][+e.mv![1] - 1];
        if (w.kind === 'drop') {
          C.set(e.x!, 0.1, e.z!); fx.splash(e.x!, e.z!, 3.4); fx.burst('spark', C, UP, 50, 5, 0.9, 0.008, 0.6, 0xffb060, 8, 0.05); fx.light(C.setY(0.7), 0xffc890, 50, 0.2);
          const near = clamp(1.6 - Math.hypot(e.x! - this.cam.position.x, e.z! - this.cam.position.z) * 0.25, 0.4, 1.3);
          this.shock = Math.max(this.shock, near); this.shoveV.y -= 2.4 * near; this.bump(-5 * near, 0, (Math.random() - 0.5) * 6 * near); this.hype = Math.min(1, this.hype + 0.3);
        } else fx.spray(C.set(e.x!, e.y!, e.z!), UP, 24, w.home ? 0x60d0ff : 0xff5048);
        break;
      }
      case 'launch': this.hype = Math.min(1, this.hype + 0.2); break;
      case 'zap': {
        const f = () => a.tip.lh, t = new THREE.Vector3(p[e.who].x + p[e.who].fx * 5, 1.35, p[e.who].z + p[e.who].fz * 5), hit = Math.hypot(p[0].x - p[1].x, p[0].z - p[1].z) < moveOf(p[e.who].id, 's1').rch;
        for (let i = 0; i < 3; i++) fx.bolt(f, () => (hit ? o.chest : t), 0.16 + i * 0.06, i ? 0.007 : 0.016);
        fx.light(a.tip.lh, 0x46c8ff, 20, 0.3);
        break;
      }
      case 'blink': fx.spray(C.set(e.x!, 1.1, e.z!), UP, 40, 0x60d0ff); fx.ring(C, 1.1, 0.25, 0x40b8ff); fx.light(C.clone(), 0x46c8ff, 22, 0.25); if (mine && e.n) { this.shock = 0.9; this.post.cut(); this.lastSt = ''; } break;
      case 'super': this.wave(p, e.who, 1.2); this.painter = e.who; this.painting = 0.4; this.drama = 0.4; this.hype = 1; this.setShot('face', e.who); break;
      case 'finish': if (mine && this.calls) this.cry('FINISH IT', me, 1.15, 0.12); this.drama = 0.55; this.hype = 1; this.shock = 0.8; break;
      case 'finished': case 'ko': this.wave(p, e.who, 1.4); this.hype = 1; this.shock = 1; this.drama = 0.35; this.painter = e.who; this.painting = 1.15; this.inking = 0.85; this.punch = 1; break;
      case 'mercy': this.hype = 0.6; break;
      case 'over': break;
    }
  }

  /** Looking around: turns your view by this much (radians, up and to the left). */
  lookBy(up: number, left: number) {
    if (!this.fp || (!up && !left)) return;
    this.glance.x = clamp(this.glance.x + up, -1.1, 1.3); this.glance.y = wrap(this.glance.y + left);
    this.still = 0;
  }
  /** How far to the left of your opponent you're looking, so walking goes where you look. */
  get away() { return this.fp ? this.glance.y : 0; }

  /** Draws one frame. `a` is how far we are between the last two steps of the rules. */
  frame(prev: State, s: State, a: number, dt: number) {
    this.time += dt;
    const { actors, me } = this, P = s.p;
    const at = [0, 1].map((i) => {
      const p = prev.p[i], c = P[i], far = Math.hypot(p.x - c.x, p.z - c.z) > 0.9 || prev.round !== s.round, k = far ? 1 : a;
      const fx = p.fx + (c.fx - p.fx) * k, fz = p.fz + (c.fz - p.fz) * k, l = Math.hypot(fx, fz) || 1;
      return { x: p.x + (c.x - p.x) * k, y: p.y + (c.y - p.y) * k, z: p.z + (c.z - p.z) * k, fx: fx / l, fz: fz / l, t: p.st === c.st && p.mv === c.mv && p.t <= c.t ? p.t + (c.t - p.t) * a : Math.max(0, c.t - 1 + a) };
    });
    // Close-ups, cuts.
    if (this.shot) { this.shot.t += dt; if ((this.shot.kind === 'face' || this.shot.kind === 'side') && s.stop === 0) this.setShot(null); }
    if (s.phase === 'intro') { const who = s.t < 102 ? 1 - Math.max(0, me) : Math.max(0, me); if (this.shot?.kind !== 'show' || this.shot.who !== who) this.setShot('show', who); }
    else if (this.shot?.kind === 'show') { this.setShot(null); this.fade(); }
    // A throw nobody can get out of any more.
    if (this.shot?.kind === 'grab' && P[this.shot.who].st !== 'thr') this.setShot(null);
    if (!this.shot && me >= 0) { const i = P.findIndex((p) => p.st === 'thr' && p.t > TECH + 1 && CLOSE.has(p.id)); if (i >= 0) { this.setShot('grab', i); this.post.lens.paint = Math.max(this.post.lens.paint, 0.7); } }
    // A knockout: the blow is held as one frame of ink, then seen from the side as they go down, then the one still standing.
    if (s.phase === 'ko' && (s.how === 'ko' || s.how === 'finish') && s.winner >= 0 && s.stop === 0 && s.t < WINNER && !this.shot && P[s.winner].st !== 'thr') { this.setShot('fall', 1 - s.winner); this.inking = 0.05; this.flash = 0.35; }
    if (this.shot?.kind === 'fall' && s.phase !== 'ko') this.setShot(null);
    if (s.phase === 'ko' && s.winner >= 0 && s.t > WINNER && this.shot?.kind !== 'win') { this.setShot('win', s.winner); this.flash = 0.25; }
    if (s.phase === 'over' && this.shot?.kind !== 'win' && this.shot?.kind !== 'pose') this.setShot('win', Math.max(0, s.winner));
    const fp = me >= 0 && !this.shot && actors.length > 1;
    // A close-up is of one person: nobody else's elbow in the picture.
    actors.forEach((ac, i) => { ac.group.visible = this.shot?.kind !== 'face' || i === this.shot.who; });

    // Looking around. Left alone, or in the thick of it, your eyes drift back to your opponent; past a glance to the side, the body turns too.
    const G = this.glance;
    if (fp) {
      this.still += dt;
      const back = Math.exp(-dt * (DRAWN.has(P[me].st) ? 11 : this.still > 1.2 ? 2.4 : 0)), q = at[me];
      G.x *= back; G.y *= back;
      const turned = G.y - clamp(G.y, -0.4, 0.4), c = Math.cos(turned), n = Math.sin(turned), x = q.fx;
      q.fx = x * c + q.fz * n; q.fz = q.fz * c - x * n;
      actors[me].astray = Math.abs(G.y) > 0.25;
    } else { G.x = G.y = 0; for (const ac of actors) ac.astray = false; }

    actors.forEach((ac, i) => {
      ac.mine = fp && i === me; ac.shy = fp && i !== me ? this.eyeP : null;
      if (ac.astray) { ac.update(s, i, at[i], B.set(0, 0, -4).applyQuaternion(this.lookQ).add(this.eyeP), (l) => actors[1 - i].mark(l, ac.chest, D), dt); return; }
      const o = actors[1 - i], see = o ? (this.shot?.kind === 'win' || this.shot?.kind === 'show' || this.shot?.kind === 'pose' ? this.cam.position : 1 - i === me && fp ? this.eyeP : o.eye) : this.cam.position;
      ac.update(s, i, at[i], B.copy(see), o ? (l) => o.mark(l, ac.chest, D) : null, dt);
    });
    this.relics.update(prev, s, a, actors, this.cam, fp ? me : -1, s.stop ? dt * 0.3 : dt);
    for (const [i, ac] of actors.entries()) {
      // The arc a fast hand, foot or weapon leaves. It hangs there while a blow lands.
      const p = P[i], mv = p.st === 'atk' && p.mv ? moveOf(p.id, p.mv) : null, own = fp && i === me;
      for (const side of [0, 1]) {
        const limb = mv?.limb ?? '', on = !!mv && p.t > mv.s - (p.arm > 0 ? 11 : 6) && p.t < (mv.last ?? mv.s + mv.a) + 3 && (limb[0] === (side ? 'r' : 'l') || !!mv.hits), hand = limb[1] !== 'f';
        const held = hand && !!mv && armed(p, mv) && this.relics.tip(ac, ac.model.id === 'anvil' ? (side ? 0 : 9) : side, C, B), at = held ? C : ac.tip[(side ? 'r' : 'l') + (hand ? 'h' : 'f')];
        if (held) B.lerp(C, 0.3);
        this.arcs.follow(i * 2 + side, on, at, held ? B : null, (own ? 0.05 : 0.085) * (mv && mv.d >= 60 ? 1.5 : 1), held ? 0.19 : 0.11, p.id, s.stop ? dt * 0.12 : dt);
      }
    }
    this.arcs.update(fp ? this.eyeP : this.cam.position);

    // ---- camera
    const cam = this.cam;
    for (const [x, v, st, dm] of [[this.kick, this.kickV, 190, 17], [this.shove, this.shoveV, 160, 16]] as const) { const n = Math.ceil(dt / 0.008), h = dt / n; for (let i = 0; i < n; i++) { v.addScaledVector(x, -st * h).multiplyScalar(Math.exp(-dm * h)); x.addScaledVector(v, h); } }
    if (fp !== this.fp || this.castN) { actors.forEach((ac, i) => ac.headless(fp && i === me)); this.fp = fp; this.castN = false; this.post.cut(); this.lastSt = ''; }
    cam.layers.set(0);
    if (!fp) cam.layers.enable(1);
    let fov = this.look.fov;
    this.punch = damp(this.punch, 0, 9, dt); this.lines = Math.max(fp && P[me].fast ? 0.42 : 0, damp(this.lines, 0, 5.5, dt));
    fov -= this.punch * 5 * this.look.shake;
    if (cam.aspect < 1) fov = Math.min(96, fov * 1.12);
    this.post.lens.focus = 0;
    if (fp) {
      const p = P[me], q = at[me], ac = actors[me], op = actors[1 - me], st = STATS[p.id];
      const r = RIDE[p.st] ?? RIDE.free, fast = r[0] > this.ride[0] ? 16 : 6;
      const pr = this.ride[0] = damp(this.ride[0], r[0], fast, dt), rr = this.ride[1] = damp(this.ride[1], r[1], r[1] > this.ride[1] ? 12 : 5, dt);
      // Where the eyes would be if they only glided, and where the body's head really is.
      const up = p.st === 'air' ? 0 : q.y * 0.8, base = A.set(q.x + q.fx * 0.13, st.eye + up, q.z + q.fz * 0.13);
      const eye = this.eyeP.copy(base).lerp(ac.eye, pr);
      eye.addScaledVector(B.set(q.fx, 0, q.fz), -0.09 * (1 - rr));
      eye.y = Math.max(0.14, eye.y + 0.035);
      // Big moves throw the head a long way; the eyes may lag behind it, but never far enough to end up in your own chest.
      const lag = B.copy(eye).sub(ac.eye), far = lag.length();
      if (far > 0.1) eye.copy(ac.eye).addScaledVector(lag, (0.1 + (far - 0.1) * 0.2) / far);
      // A sudden change of pose moves the head in one frame; the eyes catch up over the next few.
      const cut = this.lastSt === '';
      if (cut) this.slip.set(0, 0, 0);
      else {
        const jump = B.copy(eye).sub(this.eyeWas).sub(D.set(q.x - this.rootWas.x, up - this.rootWas.y, q.z - this.rootWas.z)), n = jump.length();
        if (n > 0.07) this.slip.addScaledVector(jump, -(n - 0.07) / n);
        this.slip.multiplyScalar(Math.exp(-13 * dt)).clampLength(0, 0.9);
      }
      this.eyeWas.copy(eye); this.rootWas.set(q.x, up, q.z);
      eye.add(this.slip);
      this.push.copy(eye).negate();
      this.outside(eye, op, q);
      this.push.add(eye);
      const br = Math.sin(this.time * 2.2) * 0.004;
      eye.y += br;
      // Look at them: mostly the face and chest, following a body that goes down.
      const near = Math.max(0, Math.min(1, 1.9 - Math.hypot(op.chest.x - eye.x, op.chest.z - eye.z)));
      const want = C.copy(op.headAt).lerp(op.chest, 0.5 - near * 0.34).lerp(D.set(at[1 - me].x, 1.25 + at[1 - me].y * 0.8, at[1 - me].z), 0.35 - near * 0.2);
      if (this.lastSt === '') this.aim.copy(want);
      this.aim.lerp(want, 1 - Math.exp(-dt * 13));
      this.lastSt = p.st;
      // Turning the head takes a moment, even when they're suddenly behind you.
      const to = B.copy(this.aim).sub(eye), yaw = Math.atan2(-to.x, -to.z), pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)), most = 15 * dt, off = Math.atan2(Math.sin(yaw - this.head.y), Math.cos(yaw - this.head.y));
      this.head.y = cut ? yaw : this.head.y + clamp(off, -most, most);
      // A neck only goes so far: past that you'd be looking at your own back.
      const front = ac.facing + Math.PI, look = front + clamp(wrap(this.head.y + G.y - front), -1.05, 1.05);
      this.head.y = look - G.y;
      this.head.x = cut ? pitch : this.head.x + clamp(pitch - this.head.x, -most, most);
      // Looking down bends the neck: the eyes come forward over the chest, and nobody stares straight at their own collar.
      this.head.x = Math.max(this.head.x, p.st === 'thrown' ? -1.2 : -0.82);
      const nod = clamp(this.head.x + G.x, Math.min(this.head.x, -0.9), 1.25), bow = Math.max(0, -Math.sin(nod) - 0.18);
      eye.x += q.fx * bow * 0.3; eye.z += q.fz * bow * 0.3; eye.y -= bow * 0.05;
      this.push.sub(eye);
      this.outside(eye, op, q);
      this.push.add(eye);
      // Being moved out of someone's way takes a few frames too, or the view jolts whenever they close in.
      const late = B.copy(this.push).sub(this.pushed), gap = late.length(), quick = 0.05 + gap * 0.3;
      if (cut || gap <= quick) this.pushed.copy(this.push); else this.pushed.addScaledVector(late, quick / gap);
      eye.add(this.pushed).sub(this.push);
      Q1.setFromEuler(E2.set(nod, look, 0, 'YXZ'));
      Q2.copy(ac.headQ).multiply(FLIP);
      Q3.copy(Q1);
      Q1.slerp(Q2, rr);
      // Being thrown spins your head about, but whoever is doing it stays in sight.
      const most2 = p.st === 'air' ? 0.1 : p.st === 'thrown' ? 0.24 : p.st === 'down' || p.st === 'getup' ? 0.2 : 0.7, turned = Q1.angleTo(Q3);
      if (turned > most2) Q1.rotateTowards(Q3, turned - most2);
      // Whatever happens to you, they stay in the clear part of the picture: not under the ability buttons, not off the side. Unless you look away.
      {
        const v = C.copy(op.chest).lerp(op.headAt, 0.35).sub(eye).applyQuaternion(Q3.copy(Q1).invert()), mind = 1 - clamp(Math.hypot(G.x, G.y) / 0.5, 0, 1);
        const low = Math.atan2(v.y, Math.hypot(v.x, v.z)), side = Math.atan2(v.x, -v.z), tilt = Math.asin(clamp(D.set(0, 0, -1).applyQuaternion(Q1).y, -1, 1));
        // (Rounded off, so it leans in rather than switching on.)
        const bend = (x: number) => 0.06 * Math.log1p(Math.exp(clamp(x / 0.06, -20, 20)));
        const down = Math.max(-bend(-low - (p.st === 'air' ? 0.08 : 0.24)), Math.min(0, -0.98 - tilt)) * mind, over = Math.sign(side) * Math.min(0.6, bend(Math.abs(side) - 0.42)) * mind, k = cut ? 1 : 1 - Math.exp(-10 * dt);
        this.keep.x += (down - this.keep.x) * k; this.keep.y += (over - this.keep.y) * k;
        Q1.multiply(Q3.setFromAxisAngle(D.set(0, 1, 0), -this.keep.y)).multiply(Q3.setFromAxisAngle(D.set(1, 0, 0), this.keep.x));
      }
      // Your own hand on the mouse turns the view at once. Everything else that turns it builds up and dies away over a few frames, never in one.
      if (cut) { this.lookQ.copy(Q1); this.spin = 0; }
      else {
        this.lookQ.premultiply(Q3.setFromAxisAngle(C.set(0, 1, 0), G.y - this.glanced.y)).multiply(Q3.setFromAxisAngle(C.set(1, 0, 0), G.x - this.glanced.x));
        this.spin = Math.min(this.lookQ.angleTo(Q1) * (1 - Math.exp(-38 * dt)), (this.spin * 60 + 280 * dt) * dt, 20 * dt) / (60 * dt);
        Q1.copy(this.lookQ.rotateTowards(Q1, this.spin * 60 * dt));
      }
      this.glanced.x = G.x; this.glanced.y = G.y;
      // The same goes for being shoved about. (Stepping through the wall is meant to be sudden.)
      const step = cut || this.goal.distanceTo(eye) > 0.9;
      this.goal.copy(eye);
      if (!step) {
        const move = B.copy(eye).sub(this.stood), room = (0.03 + 0.09 * move.length()) * 60 * dt;
        move.multiplyScalar(1 - Math.exp(-48 * dt));
        const more = D.copy(move).sub(C.copy(this.pace).multiplyScalar(60 * dt));
        if (move.length() > C.length() && more.length() > room) move.copy(C).add(more.setLength(room));
        eye.copy(this.stood).add(move);
      }
      if (step) this.pace.set(0, 0, 0); else this.pace.copy(eye).sub(this.stood).divideScalar(60 * dt);
      this.stood.copy(eye);
      const side = (this.velSide(prev, s, me)) * 0.012;
      Q3.setFromEuler(E.set(this.kick.x * 0.32, this.kick.y * 0.32, this.kick.z * 0.32 - side));
      cam.quaternion.copy(Q1).multiply(Q3);
      cam.position.copy(eye).add(B.copy(this.shove).multiplyScalar(0.3).applyQuaternion(cam.quaternion));
      this.fence(cam.position);
      if (p.st === 'dash') fov += 5;
      if (this.drama > 0.3 && p.mv === 'sup') fov += 6;
      if (p.st === 'dizzy') Q3.setFromAxisAngle(B.set(0, 0, 1), Math.sin(this.time * 1.7) * 0.08), cam.quaternion.multiply(Q3);
    } else fov = this.film(at, dt);
    this.fovNow = this.shot || me < 0 ? fov : damp(this.fovNow, fov, 9, dt);
    cam.fov = this.fovNow;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    if (fp) actors[me].sink(cam, P[me], dt), actors[me].clear(cam, ['atk', 'cast', 'thr', 'air', 'thrown', 'jump'].includes(P[me].st));

    // ---- mood
    const own = me >= 0 ? P[me] : null, low = own ? 1 - own.hp / STATS[own.id].hp : 0;
    this.shock = damp(this.shock, 0, 9, dt); this.hurt = damp(this.hurt, fp && low > 0.7 ? 0.28 + (low - 0.7) * 0.9 : 0, 2.6, dt);
    this.drama = damp(this.drama, s.phase === 'finish' ? 0.5 : 0, s.stop ? 0 : 2.2, dt); this.flash = damp(this.flash, 0, 16, dt); this.black = damp(this.black, 0, 7, dt);
    const calm = s.phase === 'fight' ? 0.3 : s.phase === 'finish' || s.phase === 'ko' ? 0.9 : 0.4;
    this.hype = damp(this.hype, calm, 0.7, dt);
    this.stage.hype.value = this.hype;
    this.dark = damp(this.dark, this.shot?.kind === 'face' ? 1.25 : s.phase === 'finish' ? 0.62 : 1, 9, dt);
    this.stage.setLight(this.dark);
    this.strips(s, at, dt);
    const L = this.post.lens;
    // Their picture is cut: not quite black, so a shape coming at you can still be made out.
    const cut = fp && P[me].dark ? 0.9 - 0.1 * Math.sin(this.time * 31) * Math.sin(this.time * 7.3) : 0;
    this.blind = damp(this.blind, cut, cut ? 16 : 5, dt);
    // Paint: close-ups, knockouts, the select screen and the winner stand in front of their own colours instead of the yard.
    const sk = this.shot?.kind, st = this.shot?.t ?? 0, posed = sk === 'pose' || sk === 'face' || (sk === 'show' && st < 1.4) || sk === 'win' || sk === 'fall' || sk === 'side';
    // A super that's landing keeps the paint up until its last blow.
    P.forEach((p, i) => { const o = P[1 - i]; if (o && p.st === 'atk' && p.mv === 'sup' && s.phase === 'fight' && REELING.has(o.st)) { this.painter = i; this.painting = Math.max(this.painting, 0.22); } });
    P.forEach((p, i) => { if (p.st === 'thr' && p.t > TECH && (s.phase === 'fight' || s.phase === 'finish')) { this.painter = i; this.painting = Math.max(this.painting, 0.1); } });
    if (posed && this.shot) this.painter = sk === 'fall' ? 1 - this.shot.who : this.shot.who;
    this.painting = Math.max(0, this.painting - dt); this.inking = Math.max(0, this.inking - dt);
    // A long combo paints the cage by itself: a burst behind whoever's taking it, bigger with every hit.
    const full = posed || this.painting > 0, prey = s.phase === 'fight' && !full && P.length > 1 ? P.findIndex((p) => p.combo > 2 && REELING.has(p.st)) : -1;
    if (prey >= 0) this.painter = 1 - prey;
    this.swell = damp(this.swell, 0, 7, dt);
    const combo = prey < 0 ? 0 : Math.min(0.7, 0.3 + 0.06 * (P[prey].combo - 3)) + this.swell, roar = LIVE.has(s.phase) && this.surge > 0 ? this.loud : 0; this.surge = Math.max(0, this.surge - dt);
    const roused = Math.max(combo, roar);
    L.paint = damp(L.paint, full ? 1 : roused, full ? 9 : roused > L.paint ? 14 : 4.5, dt); if (L.paint < 0.03 && !full && !roused) L.paint = 0;
    L.ink = this.inking > 0 ? 1 : damp(L.ink, 0, 7, dt); if (L.ink < 0.02) L.ink = 0;
    L.lines = this.lines * this.look.shake < 0.03 ? 0 : Math.min(1, this.lines * this.look.shake);
    // The letters come at you, land behind them, and creep closer.
    this.signing = (sk === 'fall' || sk === 'side') && st > 0.05;
    if (this.signing) {
      const t = st - 0.05, wide = Math.min(sk === 'side' ? 0.95 : 1, this.cam.aspect * (sk === 'side' ? 0.54 : 0.6));
      L.sign = sign(sk === 'side' ? shout(P[this.shot!.who].id) : s.how === 'finish' ? 'NO|MERCY' : 'K.O.');
      // The two of them stand to the right of a super's name, so it can be read.
      L.signAt.set(sk === 'side' ? 0.415 : 0.5, 0.575);
      L.signSize = wide * (1 + 0.05 * t + 1.1 * this.look.shake * Math.exp(-20 * t) * Math.cos(16 * t));
      if (t - dt < 0.1 && t >= 0.1) { this.shock = Math.max(this.shock, 0.7); this.bump(0.5, 0, 0.4); }
    } else if (sk === 'show' || sk === 'win') {
      // Who this is, behind them, while they show off.
      const t = Math.max(0, st - (sk === 'win' ? 0.25 : 0.12)), name = called(P[this.shot!.who].id);
      L.sign = sign(name); if (this.cam.aspect > 1.2) L.signAt.set(0.4, 0.575); else L.signAt.set(0.5, 0.86);
      L.signSize = t ? Math.min(0.86, this.cam.aspect * (name.includes('|') ? 0.5 : 0.47)) * (1 + 0.05 * t + 1.1 * this.look.shake * Math.exp(-20 * t) * Math.cos(16 * t)) : 0;
    } else if ((this.said += dt) < this.long && fp && LIVE.has(s.phase)) {
      const t = this.said, wide = Math.min(1, this.cam.aspect * 0.6);
      L.sign = sign(this.word); L.signAt.set(0.5, this.word === 'FINISH IT' ? 0.6 : 0.575);
      L.signSize = wide * (this.word.includes('|') ? 0.8 : this.word === 'FINISH IT' ? 0.86 : 1) * (1.02 + 0.08 * t + 0.9 * this.look.shake * Math.exp(-24 * t) * Math.cos(18 * t));
    } else L.signSize = 0;
    // They can't defend themselves: the yard goes quiet, and they light up in your colour.
    const open = fp && P[1 - me] && (s.phase === 'finish' ? s.winner === me : s.phase === 'fight' && (P[1 - me].st === 'stagger' || P[1 - me].st === 'crumple'));
    L.hush = damp(L.hush, open ? 1 : 0, open ? 9 : 6, dt); if (L.hush < 0.01) L.hush = 0;
    const who = actors[Math.min(this.painter, actors.length - 1)]?.model.id;
    if (who) { const [c1, c2, c3] = PAINT[who]; L.ca.setHex(c1, THREE.LinearSRGBColorSpace); L.cb.setHex(c2, THREE.LinearSRGBColorSpace); L.cd.setHex(c3, THREE.LinearSRGBColorSpace); }
    // "Behind" starts just past whoever's furthest from the eye, if they're in the picture at all.
    let deep = 0; for (const [i, ac] of actors.entries()) if (sk === 'side' || sk === 'grab' || sk === 'orbit' || sk === 'fall' || (sk ? i === this.shot!.who : i !== me)) deep = Math.max(deep, B.copy(ac.chest).sub(this.cam.position).dot(this.cam.getWorldDirection(C)) + (sk === 'face' ? 0.55 : 0.85));
    L.paintAt = deep || 3;
    // Their shadows, brushed on: head, hips and feet.
    L.under.forEach((u, k) => {
      const B0 = actors[k > 2 ? 1 : 0]?.model.bones;
      if (!B0) { u.set(0, 0, 0); return; }
      if (k % 3 === 2) B.setFromMatrixPosition(B0.foot_l.matrixWorld).add(C.setFromMatrixPosition(B0.foot_r.matrixWorld)).multiplyScalar(0.5); else B.setFromMatrixPosition(B0[k % 3 ? 'pelvis' : 'head'].matrixWorld);
      u.set(B.x, B.z, clamp(1.15 - B.y * (k % 3 === 2 ? 0.8 : 0.55), 0, 1));
    });
    const lit = fp || sk === 'side' || sk === 'grab' ? 1 : 0;
    L.pop = lit; KEY.value.set(0.96, 0.97, 1).multiplyScalar(1.05 * lit * (0.25 + 0.75 * this.dark));
    const mid = actors[sk ? Math.min(this.shot!.who, actors.length - 1) : fp ? 1 - me : 0];
    if (mid) { B.copy(mid.chest).lerp(mid.headAt, sk === 'face' ? 1 : 0.35).project(this.cam); L.burst.set(clamp(B.x * 0.5 + 0.5, 0.05, 0.95), clamp(B.y * 0.5 + 0.5, 0.1, 0.95)); }
    const show = sk === 'pose' ? 1.15 : 1;
    actors.forEach((ac, i) => { const rm = ac.model.state.uRim.value.setHex(PAINT[ac.model.id][0]); if (fp && i !== me && L.hush) rm.lerp(TINT.setHex(PAINT[P[me].id][0]).multiplyScalar(1.9), L.hush * 0.8); rm.multiplyScalar((fp ? (i === me ? 0.35 : 1.2) : 1) * show * (0.35 + 0.65 * this.dark)); });
    L.shock = this.shock * this.look.shake + this.blind * 0.5; L.hurt = fp ? this.hurt : 0; L.drama = this.drama; L.flash = this.flash; L.black = Math.max(this.black, this.blind); L.blur = this.look.blur ? 1 : 0;
    this.draw(dt);
  }

  /** The strips round the cage: each end in its fighter's colour, all of it for a super or a winner, red for whoever's nearly done. */
  private strips(s: State, at: { x: number; z: number }[], dt: number) {
    const { lvAxis: { value: ax }, lvLow: { value: low }, lvPower, lvTime } = this.stage.live.uniforms, [a, b] = at, k = this.shot?.kind;
    const all = this.actors.length < 2 ? 0 : k === 'face' || k === 'show' || k === 'win' ? this.shot!.who : (s.phase === 'ko' || s.phase === 'over') && s.winner >= 0 ? s.winner : -1;
    ax.w = damp(ax.w, all < 0 ? 0 : all ? 1 : -1, 7, dt);
    if (b) {
      const x = b.x - a.x, z = b.z - a.z, l = Math.hypot(x, z);
      if (l > 0.05) { ax.x = damp(ax.x, x / l, 5, dt); ax.y = damp(ax.y, z / l, 5, dt); }
      ax.z = damp(ax.z, ((a.x + b.x) * ax.x + (a.z + b.z) * ax.y) / 2, 5, dt);
    }
    const near = (i: number) => (s.p[i] && this.actors.length > 1 && (s.phase === 'fight' || s.phase === 'finish') && s.p[i].hp / STATS[s.p[i].id].hp < 0.28 ? 1 : 0);
    low.set(damp(low.x, near(0), 3, dt), damp(low.y, near(1), 3, dt), 0);
    lvPower.value = 0.25 + 0.75 * this.dark; lvTime.value = this.time;
    this.stage.live.fade(dt);
  }

  private velSide(a: State, b: State, i: number) { const p = a.p[i], q = b.p[i]; return ((q.x - p.x) * -q.fz + (q.z - p.z) * q.fx) * 60; }
  /** Keeps the camera out of their body when the two of you are tangled up. */
  private outside(p: THREE.Vector3, o: Actor, q: { fx: number; fz: number }) {
    const lo = A.setFromMatrixPosition(o.model.bones.pelvis.matrixWorld), ax = D.copy(o.headAt).sub(lo), n = Math.max(ax.lengthSq(), 1e-4), r = 0.36 * o.scale;
    for (let i = 0; i < 4; i++) {
      const away = B.copy(p).sub(lo).addScaledVector(ax, -clamp(B.dot(ax) / n, 0, 1.15)), d = away.length();
      if (d > r - 0.005) return;
      // Never backwards, or you'd be looking at the back of your own neck: up and over instead.
      const back = Math.min(0, away.x * q.fx + away.z * q.fz);
      if (d < 0.02) away.set(0, 1, 0); else away.set(away.x - q.fx * back, Math.max(away.y, 0) - back, away.z - q.fz * back);
      if (away.lengthSq() < 1e-6) away.set(0, 1, 0);
      p.addScaledVector(away.normalize(), r - d);
    }
  }
  /** Keeps the camera inside the fence. */
  private fence(p: THREE.Vector3, r = 4.5) {
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, x = Math.cos(a), z = Math.sin(a), d = p.x * x + p.z * z - r; if (d > 0) { p.x -= x * d; p.z -= z * d; } }
  }

  /** Film cameras, for everything that isn't first person. Returns the lens angle. */
  private film(at: { x: number; y: number; z: number; fx: number; fz: number }[], dt: number): number {
    const cam = this.cam, sh = this.shot ?? { kind: 'orbit', who: 0, t: this.time }, L = this.post.lens, i = Math.min(sh.who, this.actors.length - 1), ac = this.actors[i], q = at[i], t = sh.t;
    L.focus = 0;
    if (!ac) return 50;
    const f = B.set(q.fx, 0, q.fz).clone(), r = new THREE.Vector3(-q.fz, 0, q.fx), h = ac.scale;
    if (sh.kind === 'face') {
      cam.position.copy(ac.headAt).addScaledVector(f, 0.92 - t * 0.35).addScaledVector(r, 0.34).add(D.set(0, -0.16, 0));
      cam.lookAt(D.copy(ac.headAt).addScaledVector(r, -0.03).setY(ac.headAt.y - 0.045)); // the face sits above the name
      L.focus = 1; L.focusAt = cam.position.distanceTo(ac.headAt);
      return 42;
    }
    if (sh.kind === 'show' || sh.kind === 'win') {
      const win = sh.kind === 'win', a = (win ? 0.62 : i ? -0.95 : 0.95) + t * (win ? -0.16 : i ? 0.2 : -0.2), d = (win ? 1.5 + 1.3 * Math.exp(-t * 5) : 1.75 - t * 0.22) * h, y = win ? 0.92 + t * 0.06 : 0.62 + t * 0.36;
      cam.position.set(q.x, 0, q.z).addScaledVector(f, Math.cos(a) * d).addScaledVector(r, Math.sin(a) * d).setY(y * h);
      this.fence(cam.position, 4.42);
      // They stand to the right of their own name, so it can be read (on a tall screen there's no room for that).
      D.copy(ac.chest).lerp(ac.headAt, win ? 0.62 : 0.35);
      if (cam.aspect > 1.2) D.addScaledVector(C.set(cam.position.z - D.z, 0, -(cam.position.x - D.x)).normalize(), -0.31 * d);
      cam.lookAt(D);
      L.focus = 0.85; L.focusAt = cam.position.distanceTo(ac.headAt);
      return win ? 46 : 44;
    }
    if (sh.kind === 'pose') {
      // The select screen: they stand to one side, leaving room for the words.
      const tall = cam.aspect < 1, a = 0.42 + Math.sin(t * 0.25) * 0.12, d = tall ? 3.5 : 2.75;
      cam.position.set(q.x, 0, q.z).addScaledVector(f, Math.cos(a) * d).addScaledVector(r, Math.sin(a) * d).setY(1.28 * h);
      this.fence(cam.position, 4.42);
      D.set(q.x, (tall ? 0.72 : 1.12) * h, q.z);
      if (!tall) D.addScaledVector(C.set(cam.position.z - q.z, 0, -(cam.position.x - q.x)).normalize(), -Math.min(1.15, 0.62 * cam.aspect));
      cam.lookAt(D);
      L.focus = 0.7; L.focusAt = d;
      return 42;
    }
    const mx = (at[0].x + (at[1]?.x ?? at[0].x)) / 2, mz = (at[0].z + (at[1]?.z ?? at[0].z)) / 2;
    if (sh.kind === 'fall') {
      // Low and from whichever side has more room, following the body down.
      const w = at[1 - i] ?? q, x = q.x - w.x, z = q.z - w.z, l = Math.hypot(x, z) || 1, sd = (sh.side ??= -z * q.x + x * q.z > 0 ? -1 : 1), a = 0.32 - t * 0.22, d = 2.25 - t * 0.2;
      C.set((-z / l) * sd, 0, (x / l) * sd); D.set(x / l, 0, z / l);
      cam.position.set(q.x * 0.8 + w.x * 0.2, 0, q.z * 0.8 + w.z * 0.2).addScaledVector(C, Math.cos(a) * d).addScaledVector(D, Math.sin(a) * d).setY(0.42 + t * 0.1);
      this.fence(cam.position, 4.42);
      cam.lookAt(q.x * 0.8 + w.x * 0.2, Math.max(0.55, ac.chest.y * 0.8) + 0.4, q.z * 0.8 + w.z * 0.2);
      return 56;
    }
    if (sh.kind === 'side') {
      // From whichever side has more room, low, and still pushing in.
      const sd = (sh.side ??= r.x * mx + r.z * mz > 0 ? -1 : 1), a = 0.3 + t * 0.3, d = 2.15 - t * 0.25;
      cam.position.set(mx, 0, mz).addScaledVector(r, Math.cos(a) * d * sd).addScaledVector(f, -Math.sin(a) * d).setY(0.72 + t * 0.12);
      this.fence(cam.position, 4.42);
      D.set(mx - cam.position.x, 0, mz - cam.position.z).normalize(); const left = 0.36 * Math.min(1.8, cam.aspect);
      cam.lookAt(mx + D.z * left, 1.08, mz - D.x * left);
      return 58;
    }
    if (sh.kind === 'grab') {
      // Side on and low, swinging round them, going down with whoever goes down.
      const o = this.actors[1 - i] ?? ac, lands = Math.sign(moveOf(ac.model.id, 'thr').end?.[0] || 1);
      // (From the side they'll land on, unless that's the wrong side of the fence.)
      const sd = (sh.side ??= Math.hypot(mx + r.x * lands * 2.3, mz + r.z * lands * 2.3) < 4.6 ? lands : -lands), a = 0.45 - t * 0.5, k = this.hub.w ? 1 - Math.exp(-9 * dt) : 1;
      this.hub.x += (mx - this.hub.x) * k; this.hub.z += (mz - this.hub.z) * k; this.hub.y += (Math.max(0.55, (ac.chest.y + o.chest.y) * 0.46) - this.hub.y) * k; this.hub.w = 1;
      const d = 2.2 + clamp((1.05 - this.hub.y) * 1.7, 0, 0.75);
      cam.position.set(this.hub.x, 0, this.hub.z).addScaledVector(r, Math.cos(a) * d * sd).addScaledVector(f, -Math.sin(a) * d).setY(0.6 + this.hub.y * 0.25);
      this.fence(cam.position, 4.42);
      cam.lookAt(this.hub.x, this.hub.y, this.hub.z);
      cam.quaternion.multiply(Q3.setFromEuler(E.set(this.kick.x * 0.3, this.kick.y * 0.3, this.kick.z * 0.4)));
      return 58;
    }
    const a = t * 0.12;
    cam.position.set(Math.sin(a) * 4, 1.7, Math.cos(a) * 4);
    cam.lookAt(mx, 1.1, mz);
    return 55;
  }

  draw(dt: number) {
    const r = this.renderer;
    r.info.reset();
    this.fx.update(dt, this.cam);
    this.ink.update(dt);
    this.stage.update(this.time, dt, this.cam);
    r.shadowMap.autoUpdate = !this.stage.mirror(r, this.cam, []);
    this.post.render(this.stage.scene, this.cam, this.time, dt);
  }

  dispose() {
    // Pictures shared by every visit (three.js keeps one of its own) remember who drew them, which would keep this whole game in memory.
    this.stage.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) {
        const u = (this.renderer.properties.get(x) as { uniforms?: Record<string, { value: unknown }> }).uniforms;
        for (const v of Object.values(u ?? {})) if (v?.value instanceof THREE.Texture) v.value.dispose();
      }
    });
    for (const a of this.cache.values()) void a.then((x) => { this.relics.drop(x); x.dispose(); }).catch(() => {});
    this.relics.dispose();
    this.fx.dispose();
    this.ink.dispose(); this.arcs.dispose();
    this.post.dispose();
    this.stage.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
const E = new THREE.Euler(), E2 = new THREE.Euler();
/** Which way a blow swings, as an angle on the screen, from how they're knocked: a hook sweeps across, an uppercut goes up. */
const mv0 = (level: string, re: string) => (re === 'hl' ? 0.12 : re === 'hr' ? Math.PI - 0.12 : re === 'hb' ? Math.PI / 2 : re === 'hd' ? -Math.PI / 2 : level === 'L' ? 0.25 : Math.random() < 0.5 ? 0.6 : Math.PI - 0.6);
