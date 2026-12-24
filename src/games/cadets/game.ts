// CADETS, put together: the loop, the menus over the live hangar, loading, a run from countdown to results, pausing,
// Survival's warps between worlds, and choosing a graphics level this machine can hold.

import type { GameApi } from '../types.ts';
import { loadout, type CraftId, type Loadout } from './core/craft.ts';
import type { AnyFoe } from './core/foes.ts';
import { clamp, damp, smooth } from './core/math.ts';
import { LEVELS } from './core/roster.ts';
import { DT, Run, type Ev } from './core/run.ts';
import {
  bankField, bankRace, bankSurvival, buy, buyLevel, ghostAt, ghostTime, loadGhost, loadSave, loadSettings, medalFor, storeGhost, storeSave, storeSettings,
  type Ghost, type Save, type Settings,
} from './core/save.ts';
import { Track } from './core/track.ts';
import { survivalStage, type TrackDef } from './core/tracks.ts';
import { Controls } from './input.ts';
import type { Tier } from './render/post.ts';
import type { Stage } from './render/stage.ts';
import { View } from './render/view.ts';
import { Sound } from './audio/sound.ts';
import { el } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { Menus, type Host } from './ui/menus.ts';
import './ui/cadets.css';

const TIER_KEY = 'cadets:tier';
const ORDER: Tier[] = ['low', 'medium', 'high', 'ultra'];
/** Dynamic resolution: the frame times it steers between (ms), and the least of the tier's sharpness it will drop to. */
const RES = { slow: 19.5, fast: 15.2, min: 0.55, down: 0.86, up: 1.07 } as const;

type Mode = 'menu' | 'loading' | 'run' | 'paused' | 'results';

export function mount(root: HTMLElement, api: GameApi): () => void {
  const app = new App(root, api);
  return () => app.destroy();
}

export class App implements Host {
  readonly box = el('div', 'cadets');
  readonly save: Save = loadSave();
  readonly touch = matchMedia('(pointer: coarse)').matches;
  readonly settings: Settings = loadSettings(this.touch);
  readonly view: View;
  readonly hud: Hud;
  readonly menus: Menus;
  readonly controls: Controls;
  readonly sound = new Sound();
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  mode: Mode = 'menu';
  run: Run | null = null;
  private def: TrackDef | null = null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private evAt = 0;
  private offs: (() => void)[] = [];
  private gone = false;
  private ghost: Ghost | null = null;
  private ghostHint = { i: 0 };
  private ghostP = new Float32Array(4);
  private gap = NaN;
  private slow = 1;
  private slowT = 0;
  private seed = 0;
  /** The next Survival stage, being built while you're in the warp. */
  private nextStage: { gen: Generator<number, Stage, void>; def: TrackDef; track: Track; stage: Stage | null; ready: boolean; t: number } | null = null;
  private fade = el('div', 'cx-fade');
  private avg = 16;
  private avgT = 0;
  private calm = 0;
  private lowT = 0;
  private job = 0;
  private hangarDrag = 0;
  private slowmo = 0;
  /** Dev and tests: stops the loop, so frames are drawn one at a time. */
  held = false;

  constructor(
    root: HTMLElement,
    private api: GameApi,
  ) {
    root.append(this.box);
    const q = new URLSearchParams(location.search);
    const forced = import.meta.env.DEV ? (q.get('tier') as Tier | null) : null;
    this.view = new View(this.box, forced ?? this.tier(), this.reduced);
    this.view.pinned = !!forced;
    this.view.rig.scale = this.settings.shake * (this.reduced ? 0.25 : 1);
    this.view.rig.scale0 = this.reduced ? 0 : 1;
    this.controls = new Controls(this.box, api, this.settings, this.touch);
    this.hud = new Hud(this.controls, () => this.pause());
    this.menus = new Menus(this);
    this.box.append(this.hud.root, this.menus.root, this.fade);
    this.box.classList.toggle('touch', this.touch);
    this.controls.onPause = () => this.pause();
    this.controls.onRestart = () => this.mode === 'run' && this.restart();
    this.controls.onDevice = (d) => this.hud.device(d);
    this.sound.setVolumes(this.settings.music, this.settings.sfx);
    const on = (t: EventTarget, k: string, f: (e: Event) => void, o?: AddEventListenerOptions | boolean) => {
      t.addEventListener(k, f, o);
      this.offs.push(() => t.removeEventListener(k, f, o));
    };
    on(window, 'keydown', (e) => this.esc(e as KeyboardEvent), true);
    on(window, 'resize', () => this.size());
    on(document, 'visibilitychange', () => {
      if (document.hidden) {
        if (this.mode === 'run') this.pause();
        this.sound.suspend(true);
      } else this.sound.suspend(false);
    });
    for (const k of ['pointerdown', 'keydown']) on(window, k, () => this.wake(), true);
    on(this.view.renderer.domElement, 'webglcontextlost', (e) => {
      e.preventDefault();
      this.held = true;
      this.box.append(el('p', 'cx-lost', 'The graphics driver restarted. Reload the page to fly again.'));
    });
    // Drag the craft round in the hangar.
    let dragX = NaN;
    on(this.box, 'pointerdown', (e) => {
      if (this.mode === 'menu' && !(e.target as Element).closest('button, input, .cx-list, .cx-cards')) dragX = (e as PointerEvent).clientX;
    });
    on(window, 'pointermove', (e) => {
      if (Number.isNaN(dragX)) return;
      this.hangarDrag = (e as PointerEvent).clientX - dragX;
      dragX = (e as PointerEvent).clientX;
    });
    on(window, 'pointerup', () => (dragX = NaN));
    this.size();
    this.view.openHangar(this.save.craft, this.save.paint);
    this.menus.open('home');
    api.setMenuNav(true);
    if (import.meta.env.DEV) void import('./dev.ts').then((m) => !this.gone && m.install(this, q));
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.gone) return;
      this.raf = requestAnimationFrame(loop);
      // The browser's frame clock can be behind ours after a long load: time never runs backwards here.
      const dt = clamp((now - this.last) / 1000, 0, 0.1);
      this.last = now;
      if (!this.held) this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------------------------- housekeeping

  private wake() {
    this.sound.wake();
    this.sound.music?.play(this.mode === 'menu' || this.mode === 'loading' || !this.def ? 'hangar' : this.def.world);
  }
  private esc(e: KeyboardEvent) {
    if (this.mode !== 'run' && this.menus.key(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.key !== 'Escape') return;
    if (this.mode === 'run') {
      this.pause();
    } else if (!this.menus.goBack()) return; // the top menu: let the site take us out
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  private size() {
    const w = this.box.clientWidth || innerWidth;
    const h = this.box.clientHeight || innerHeight;
    this.view.resize(w, h);
    this.hud.resize(w, h);
    this.box.classList.toggle('tall', h > w);
  }

  /** The graphics level to start on: what you chose, what we learned last time, or a guess from the hardware. */
  private tier(): Tier {
    const s = this.settings.quality;
    if (s !== 'auto') return s;
    try {
      const t = localStorage.getItem(TIER_KEY) as Tier | null;
      if (t && ORDER.includes(t)) return t;
    } catch {
      /* guess instead */
    }
    return guess(this.touch);
  }
  quality(): string {
    return this.view.tier;
  }
  /** Watches frame times: sharpness first, then a lower level from the next event if that isn't enough. */
  private tune(dt: number) {
    if (this.view.pinned || dt > 0.09) return;
    const ms = dt * 1000;
    this.avg += (ms - this.avg) * 0.06;
    this.avgT += dt;
    if (this.avgT < 0.8) return;
    const v = this.view;
    if (this.avg > RES.slow) {
      this.avgT = 0;
      this.calm = 0;
      if (v.res > RES.min + 0.01) v.setRes(Math.max(RES.min, v.res * RES.down));
      else {
        this.lowT += 0.8;
        if (this.lowT > 4 && this.settings.quality === 'auto') {
          this.lowT = 0;
          this.learn(-1);
        }
      }
    } else if (this.avg < RES.fast + 2.2) {
      this.calm += this.avgT;
      this.avgT = 0;
      this.lowT = 0;
      // Only try more after a good long smooth stretch, or it would hunt up and down.
      if (this.calm > 7 && v.res < 1) {
        this.calm = 0;
        v.setRes(Math.min(1, v.res * RES.up));
      } else if (this.calm > 40 && v.res >= 1 && this.avg < 12 && this.settings.quality === 'auto') {
        this.calm = 0;
        this.learn(1);
      }
    } else this.avgT = 0;
  }
  private learn(step: number) {
    const i = clamp(ORDER.indexOf(this.view.tier) + step, 0, this.touch ? 1 : 3);
    try {
      localStorage.setItem(TIER_KEY, ORDER[i]);
    } catch {
      /* next visit guesses again */
    }
  }

  // ---------------------------------------------------------------------------------------------- the menus' host

  exit() {
    this.api.exit();
  }
  changed() {
    storeSave(this.save);
    this.view.hangar?.setCraft(this.save.craft, this.save.paint);
  }
  setsChanged() {
    storeSettings(this.settings);
    this.sound.setVolumes(this.settings.music, this.settings.sfx);
    if (this.mode === 'paused') this.sound.duck(true);
    this.view.rig.scale = this.settings.shake * (this.reduced ? 0.25 : 1);
  }
  preview(craft: CraftId, paint: string) {
    this.view.hangar?.setCraft(craft, paint);
  }
  showFoe(id: AnyFoe | '') {
    this.view.hangar?.setHero(id);
  }
  viewAt(v: 'home' | 'craft' | 'back' | 'hero' | 'wide', x: number, y: number) {
    const h = this.view.hangar;
    if (!h) return;
    h.frame(v);
    h.shift.x = x;
    h.shift.y = y;
  }
  owns(id: string) {
    return this.save.owned.includes(id);
  }
  buy(id: string, cost: number, rank = 0) {
    return buy(this.save, id, cost, rank);
  }
  level(id: 'engine' | 'shield' | 'weapons' | 'missiles' | 'overdrive') {
    return buyLevel(this.save, id);
  }
  soundOf(k: 'tick' | 'press' | 'deny' | 'buy') {
    this.sound[k]();
  }

  // ---------------------------------------------------------------------------------------------- starting a run

  private kit(): Loadout {
    const s = this.save;
    return loadout(s.craft, s.gun, s.perk, s.levels);
  }
  /** Sprints are races against the class; a hunt is you and the boss (see AGENTS.md). `solo` is time attack. */
  fly(def: TrackDef, solo = false) {
    const level = solo || def.kind === 'hunt' ? null : this.settings.level;
    void this.begin(def, new Run(def, this.kit(), 'race', def.id === 'skyline' && !this.save.taught, level));
  }
  survive() {
    this.seed = (Math.random() * 0x7fffffff) | 0;
    const def = survivalStage(this.seed, 0);
    void this.begin(def, new Run(def, this.kit(), 'survival'));
  }

  /** Builds the world a slice at a time behind the loading card, warms its shaders, then rolls. */
  async begin(def: TrackDef, run: Run) {
    if (this.mode === 'loading') return;
    const job = ++this.job;
    this.mode = 'loading';
    this.def = def;
    this.controls.on = false;
    this.menus.open('loading', { def, title: run.mode === 'survival' ? 'SURVIVAL' : def.name, sub: run.mode === 'survival' ? 'THE ROAD DOESN’T END' : run.field ? `${def.place}  //  ${LEVELS[run.field.level]} CLASS` : def.kind === 'sprint' ? `${def.place}  //  TIME ATTACK` : def.place });
    this.wake();
    this.sound.music?.mood(0, false, 1);
    const stale = () => this.gone || job !== this.job;
    await rest(60);
    if (stale()) return;
    this.view.closeHangar();
    const want = this.settings.quality === 'auto' ? this.tier() : this.settings.quality;
    if (!this.view.pinned && want !== this.view.tier) this.view.setTier(want);
    const gen = this.view.build(def, run.track);
    let step = gen.next();
    while (!step.done) {
      this.menus.progress(step.value * 0.7);
      await rest(0);
      if (stale()) {
        gen.return(undefined as never);
        return;
      }
      step = gen.next();
    }
    this.view.show(step.value);
    this.view.setCraft(this.save.craft, this.save.paint);
    this.ghost = run.mode === 'race' && !run.field ? loadGhost(def.id) : null;
    this.view.setGhost(this.ghost);
    await rest(0);
    if (stale()) return;
    this.menus.progress(0.8);
    await this.view.warm(run);
    if (stale()) return;
    this.menus.progress(1);
    this.start(run, 3.4);
  }

  private start(run: Run, intro: number) {
    const def = run.def;
    this.run = run;
    run.introLen = intro;
    this.evAt = 0;
    this.acc = 0;
    this.slow = 1;
    this.slowmo = 0;
    this.nextStage = null;
    this.ghostHint.i = 0;
    this.gap = NaN;
    this.view.post.feel.white = 0;
    this.view.reset(run);
    const best = run.field ? undefined : this.save.best[def.id];
    this.hud.start(run, def, run.mode === 'survival' ? this.save.survival.dist : best?.time ?? 0, run.mode === 'survival' ? [] : best?.splits ?? [], this.save.told);
    this.controls.release();
    this.mode = 'run';
    this.menus.open('');
    this.box.classList.add('flying');
    this.controls.on = true;
    this.api.setMenuNav(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.sound.duck(false);
    this.sound.engine(true);
    this.sound.music?.play(def.world);
    this.last = performance.now();
  }

  /** Straight back to the line: same world, nothing rebuilt. */
  restart() {
    const r = this.run;
    if (!r) return;
    if (r.mode === 'survival') {
      if (r.stage > 0 || this.nextStage) {
        this.sound.engine(false);
        this.box.classList.remove('flying');
        this.dropNext();
        this.mode = 'menu';
        return this.survive();
      }
      const next = new Run(r.def, this.kit(), 'survival');
      return this.start(next, 1.5);
    }
    const next = new Run(r.def, this.kit(), 'race', r.def.id === 'skyline' && !this.save.taught, r.field ? this.settings.level : null);
    if (!r.field && this.save.best[r.def.id]) {
      this.ghost = loadGhost(r.def.id);
      this.view.setGhost(this.ghost);
    }
    this.start(next, 1.5);
  }

  pause() {
    if (this.mode !== 'run' || !this.run) return;
    if (this.run.state === 'finish' || this.run.state === 'dead') return;
    this.mode = 'paused';
    this.controls.on = false;
    this.controls.release();
    this.api.setMenuNav(true);
    this.sound.duck(true);
    this.menus.open('pause', { title: 'PAUSED', sub: this.run.mode === 'survival' ? `SURVIVAL  //  STAGE ${this.run.stage + 1}` : this.run.def.name });
  }
  resume() {
    if (this.mode !== 'paused') return;
    this.mode = 'run';
    this.menus.open('');
    this.controls.release();
    this.controls.on = true;
    this.api.setMenuNav(false);
    this.sound.duck(false);
    this.sound.engine(true);
    this.last = performance.now();
  }
  quit() {
    this.job++;
    this.sound.engine(false);
    this.sound.duck(false);
    this.dropNext();
    this.run = null;
    this.controls.on = false;
    this.api.setMenuNav(true);
    this.box.classList.remove('flying');
    this.view.clearStage();
    this.view.openHangar(this.save.craft, this.save.paint);
    this.mode = 'menu';
    this.def = null;
    this.sound.music?.play('hangar');
    this.sound.music?.mood(0.2, false, 1);
    this.menus.open('home');
  }

  // ---------------------------------------------------------------------------------------------- every frame

  frame(dt: number) {
    const sizeW = this.box.clientWidth;
    const sizeH = this.box.clientHeight;
    this.sound.music?.mood(this.heat(), !!this.run?.boss, dt);
    const beat = this.sound.music?.beat() ?? 0;
    this.view.shared.uBeat.value = this.reduced ? beat * 0.3 : beat;
    if (this.mode === 'menu') {
      const h = this.view.hangar;
      if (h) {
        if (this.hangarDrag) h.drag(this.hangarDrag);
        this.hangarDrag = 0;
        this.view.drawHangar(dt, sizeW, sizeH);
        this.tune(dt);
      }
      return;
    }
    const run = this.run;
    if (!run || this.mode === 'loading') return;
    if (this.mode === 'paused') return;
    this.advance(run, dt);
    this.draw(run, dt);
    this.tune(dt);
  }

  /** How worked up the music should be: the chain, the fight, the danger. */
  private heat(): number {
    const r = this.run;
    if (!r || this.mode === 'menu') return 0.2;
    if (this.mode === 'results' || r.state === 'dead') return 0.15;
    let h = 0.22 + (r.mult - 1) * 0.08 + (r.overT > 0 ? 0.4 : 0) + (r.boosting ? 0.08 : 0);
    for (const f of r.foes) if (f.alive && f.id !== 'sidekick') h += 0.28;
    // A close race is a fight too.
    if (r.scene) h += r.scene.phase === 1 ? 0.25 : 0.4;
    if (r.field) h += (r.field.place === 1 ? 0.08 : 0) + (r.day >= 0 ? 0.4 : 0) + (r.field.draft > 0.3 ? 0.1 : 0) + 0.08;
    return Math.min(1, h);
  }

  /** The simulation, in fixed steps, with everything that happened handed to the speakers and the display. */
  advance(run: Run, dt: number) {
    this.slowT = Math.max(0, this.slowT - dt);
    this.slow = damp(this.slow, this.slowT > 0 ? this.slowmo : 1, this.slowT > 0 ? 18 : 5, dt);
    this.acc += dt * this.slow;
    const input = this.controls.read(run, dt);
    let n = 0;
    while (this.acc >= DT && n < 14) {
      run.step(DT, input);
      this.controls.spent();
      this.acc -= DT;
      n++;
    }
    if (n === 14) this.acc = 0;
    const len = run.ev.length;
    this.evAt = Math.max(this.evAt, run.evHead - len);
    for (; this.evAt < run.evHead; this.evAt++) this.event(run, run.ev[this.evAt % len]);
    this.sound.fly(run, dt);
    if (run.state === 'warp') this.warp(run, dt);
    else this.view.post.feel.white = damp(this.view.post.feel.white, 0, 3, dt);
    if (run.state === 'finish' && run.endT > 2.9) this.finish(run);
    if (run.state === 'dead' && run.endT > 2.3) this.finish(run);
  }

  private event(run: Run, e: Ev) {
    this.sound.event(run, e);
    this.hud.event(run, e);
    const buzz = (a: number, b: number, ms: number) => this.api.rumble(a, b, ms);
    switch (e.kind) {
      case 'crash':
        buzz(1, 0.7, 260);
        navigator.vibrate?.(this.touch ? 60 : 0);
        break;
      case 'wreck':
      case 'dead':
        buzz(1, 1, 600);
        navigator.vibrate?.(this.touch ? [80, 40, 120] : 0);
        this.sound.engine(true);
        break;
      case 'hurt':
        buzz(0.5, 0.5, 120);
        break;
      case 'near':
        buzz(0, 0.35, 60);
        break;
      case 'kill':
        buzz(e.id === 'sidekick' ? 0.25 : 0.8, 0.4, e.id === 'sidekick' ? 90 : 260);
        // A villain going down is worth a beat of slow motion.
        if (e.id !== 'sidekick') this.dip(0.32, 0.28);
        break;
      case 'bosskill':
        buzz(1, 1, 900);
        this.dip(0.16, 1.25);
        break;
      case 'phase':
        this.dip(0.35, 0.4);
        buzz(0.8, 0.8, 300);
        break;
      case 'over':
        buzz(0.7, 1, 320);
        this.dip(0.4, 0.16);
        break;
      case 'spin':
        if (e.b) {
          buzz(0.6, 0.4, 160);
          this.dip(0.5, 0.12);
        }
        break;
      case 'swipe':
        buzz(0.5, 0.6, 120);
        break;
      case 'pass':
        buzz(0.1, 0.5, 90);
        break;
      case 'streak':
        buzz(e.a ? 1 : 0.4, 0.8, e.a === 2 ? 900 : 320);
        if (e.a === 1) this.dip(0.3, 0.2);
        this.tell(`streak${e.a}`);
        break;
      case 'dayhit':
        buzz(0.8, 0.5, 130);
        break;
      case 'sling':
        this.tell('draft');
        break;
      case 'scene':
        if (e.a === 1) buzz(0.25, 0.1, 900);
        if (e.a === 2) {
          buzz(1, 1, 700);
          navigator.vibrate?.(this.touch ? [60, 30, 140] : 0);
          // The hit gets a breath of slow motion: long enough to see it.
          this.dip(0.42, 0.34);
        }
        break;
      case 'thud':
        buzz(0.6, 0.2, 110);
        break;
      case 'leap':
        buzz(0.8, 0.8, 260);
        this.dip(0.55, 0.3);
        break;
      case 'slam':
      case 'quake':
        buzz(0.7, 0.3, 140);
        break;
      case 'meet':
        if (e.id && !this.save.met.includes(e.id)) {
          this.save.met.push(e.id);
          storeSave(this.save);
        }
        break;
      default:
    }
  }
  /** Used it once: it never needs explaining again. */
  private tell(what: string) {
    if (this.save.told.includes(what)) return;
    this.save.told.push(what);
    storeSave(this.save);
  }
  private dip(to: number, t: number) {
    this.slowmo = to;
    this.slowT = t;
  }

  draw(run: Run, dt: number) {
    let gs = -1;
    if (this.ghost && run.mode === 'race' && run.state !== 'intro') {
      if (ghostAt(this.ghost, run.clock, this.ghostP)) gs = this.ghostP[0];
      if (run.state === 'go') this.gap = run.clock - ghostTime(this.ghost, run.s, this.ghostHint);
    }
    this.view.sync(run, dt * this.slow, gs >= 0 ? this.ghostP : null);
    const v = this.view;
    this.hud.frame(run, dt, v.rig.cam, (s, x, y, o) => v.spot(s, x, y, o), this.gap, gs, run.tutorial);
    v.render(dt);
  }

  // ---------------------------------------------------------------------------------------------- Survival's warp

  private warp(run: Run, dt: number) {
    if (!this.nextStage) {
      const def = survivalStage(this.seed, run.stage + 1);
      const track = new Track(def.segs);
      this.nextStage = { gen: this.view.build(def, track), def, track, stage: null, ready: false, t: 0 };
      this.view.setWarp(true);
    }
    const n = this.nextStage;
    n.t += dt;
    const w = this.view.post.feel;
    // Fly into white, a tunnel of light while the next world goes up, and out through white again.
    if (n.t < 0.35) w.white = smooth(n.t / 0.35);
    else if (!n.ready || n.t < 2.6) w.white = damp(w.white, 0, 4, dt);
    if (n.t > 0.35 && !n.stage) {
      const until = performance.now() + 7;
      let s = n.gen.next();
      while (!s.done && performance.now() < until) s = n.gen.next();
      if (s.done) {
        n.stage = s.value;
        void this.view.prepare(n.stage).finally(() => (n.ready = true));
      }
    }
    if (n.stage && n.ready && n.t > 2.6) {
      w.white = Math.min(1, w.white + dt * 4.5);
      if (w.white >= 1) {
        this.view.setWarp(false);
        this.view.show(n.stage);
        this.view.craft?.resetTrail();
        run.enterStage(n.def, n.track);
        this.def = n.def;
        this.hud.track(n.def);
        this.sound.music?.play(n.def.world);
        this.nextStage = null;
        this.view.sync(run, 0.001);
        this.view.prime(dt);
      }
    }
  }
  private dropNext() {
    if (!this.nextStage) return;
    this.nextStage.gen.return(undefined as never);
    this.nextStage.stage?.dispose();
    this.nextStage = null;
    this.view.setWarp(false);
  }

  // ---------------------------------------------------------------------------------------------- the end of a run

  private finish(run: Run) {
    if (this.mode !== 'run') return;
    this.mode = 'results';
    this.controls.on = false;
    this.api.setMenuNav(true);
    this.sound.engine(false);
    this.box.classList.remove('flying');
    const race = run.mode === 'race';
    const def = race ? run.def : null;
    const field = run.field;
    const order = field?.standings() ?? null;
    const place = order ? order.findIndex((o) => o.i < 0) + 1 : 0;
    const prev = def && !field ? this.save.best[def.id]?.splits.slice() ?? [] : [];
    const out = field
      ? bankField(this.save, run.def, { time: run.finalTime, place, level: field.level, score: Math.round(run.score), kills: run.stats.kills })
      : race
      ? bankRace(this.save, run.def, { time: run.finalTime, score: Math.round(run.score), splits: run.splits, kills: run.stats.kills })
      : bankSurvival(this.save, { dist: run.dist, score: Math.round(run.score), stage: run.stage, kills: run.stats.kills });
    if (race) this.save.taught = true;
    storeSave(this.save);
    if (def && !field && out.record) storeGhost(def.id, { craft: this.save.craft, paint: this.save.paint, n: run.trailN, data: run.trail });
    this.menus.open('results', {
      def, title: race ? run.def.place.toUpperCase() : `REACHED STAGE ${run.stage + 1}`, time: run.finalTime, penalty: run.penalty, splits: run.splits.slice(), prevSplits: prev,
      order, level: field?.level ?? 0, score: Math.round(run.score), dist: run.dist, stage: run.stage, stats: run.stats, out,
    });
    const m = field ? Math.max(0, 4 - place) : def ? medalFor(def, run.finalTime) : 0;
    setTimeout(() => {
      if (this.gone || this.mode !== 'results') return;
      if (out.record && out.prev) this.sound.record();
      else if (m) this.sound.medal(m);
    }, 950);
  }

  destroy() {
    this.gone = true;
    this.job++;
    cancelAnimationFrame(this.raf);
    for (const f of this.offs) f();
    this.controls.destroy();
    this.menus.destroy();
    this.dropNext();
    this.sound.destroy();
    this.view.dispose();
    this.box.remove();
    this.api.setMenuNav(true);
  }
}

const rest = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A first guess at a graphics level from what the browser says about the machine. */
export function guess(touch: boolean): Tier {
  let name = '';
  try {
    const c = document.createElement('canvas').getContext('webgl2');
    const x = c?.getExtension('WEBGL_debug_renderer_info');
    name = c && x ? String(c.getParameter(x.UNMASKED_RENDERER_WEBGL)) : '';
    c?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* no hint */
  }
  if (/swiftshader|llvmpipe|basic render|software/i.test(name)) return 'low';
  if (touch) return (navigator.hardwareConcurrency ?? 4) >= 6 ? 'medium' : 'low';
  if (/RTX|Radeon RX|RX \d{4}|GTX 1[06-9]|Apple M\d (Pro|Max|Ultra)|Apple M[3-9]/i.test(name)) return 'high';
  return (navigator.hardwareConcurrency ?? 4) >= 4 ? 'medium' : 'low';
}
