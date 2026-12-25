// CADETS, put together: the loop, the menus over the live hangar, loading, a run from countdown to results, pausing,
// the Daily's warps between worlds, and choosing a graphics level this machine can hold.

import type { GameApi } from '../types.ts';
import { assist } from './core/assist.ts';
import { loadout, type CraftId, type Loadout } from './core/craft.ts';
import { dailyFor, dailyStage, dayOf, type Daily } from './core/daily.ts';
import type { AnyFoe } from './core/foes.ts';
import { Glide } from './core/glide.ts';
import { clamp, damp, smooth } from './core/math.ts';
import { Governor, judge, learn, ORDER, parseLearnt, Q, type Learnt, type Tier } from './core/quality.ts';
import { LEVELS } from './core/roster.ts';
import { Tape, trim } from './core/replay.ts';
import { DT, Run, TEMPO, type Ev } from './core/run.ts';
import {
  bankDaily, bankField, bankRace, buy, buyLevel, ghostAt, ghostTime, loadGhost, loadSave, loadSettings, medalFor, storeGhost, storeSave, storeSettings,
  type Ghost, type Save, type Settings,
} from './core/save.ts';
import { Track } from './core/track.ts';
import { TRACKS, type TrackDef } from './core/tracks.ts';
import { Crew } from './crew.ts';
import { Controls } from './input.ts';
import type { Stage } from './render/stage.ts';
import { View } from './render/view.ts';
import { Photo } from './photo.ts';
import { faithful, Replayer } from './replayer.ts';
import { Sound } from './audio/sound.ts';
import { btn, el } from './ui/dom.ts';
import { GHOSTS, Hud, type Chaser } from './ui/hud.ts';
import { Menus, type Host } from './ui/menus.ts';
import { ReplayBar } from './ui/studio.ts';
import './ui/cadets.css';

const TIER_KEY = 'cadets:tier';

type Mode = 'menu' | 'loading' | 'run' | 'paused' | 'results' | 'replay' | 'photo';

/** `claim` takes the function that gets every key first (see channel.ts). */
export function mount(root: HTMLElement, api: GameApi, claim: (keys: (e: KeyboardEvent) => void) => void): () => void {
  const probe = document.createElement('canvas').getContext('webgl2');
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  if (probe)
    try {
      const app = new App(root, api, claim);
      return () => app.destroy();
    } catch (e) {
      console.error('[cadets] could not start', e);
      root.replaceChildren();
    }
  // No 3D to be had: say so in words, with a way out, rather than leaving a black screen.
  const box = el('div', 'cadets', '', sorry('CADETS NEEDS 3D GRAPHICS', 'This browser can’t draw it. Updating the browser usually fixes that, or turning on “hardware acceleration” in its settings, or trying another browser.', btn('cx-nb', 'BACK', () => api.exit())));
  root.append(box);
  return () => box.remove();
}

function sorry(title: string, text: string, ...acts: HTMLElement[]): HTMLElement {
  return el('div', 'cx-lost', '', el('div', '', '', el('h2', '', title), el('p', '', text), ...acts));
}

type Chase = Chaser & { ghost: Ghost; v: number; pose: Float32Array; hint: { i: number } };
const CHASE_COLOURS = ['#4fe0ff', '#ff8adf', '#c9f24b'];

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
  private glide = new Glide();
  private evAt = 0;
  private offs: (() => void)[] = [];
  private gone = false;
  readonly crew: Crew;
  /** Who's flying along: your own best, and friends'. */
  private chasers: Chase[] = [];
  /** The one you're measured against. */
  private target: Chase | null = null;
  private poses: (Float32Array | null)[] = [];
  private gap = NaN;
  private slow = 1;
  private slowT = 0;
  /** The Daily being flown. */
  private day: Daily | null = null;
  /** The next stretch of its road, being built while you're in the warp. */
  private nextStage: { gen: Generator<number, Stage, void>; def: TrackDef; track: Track; stage: Stage | null; ready: boolean; t: number } | null = null;
  private fade = el('div', 'cx-fade');
  /** What's known about this machine, and the one keeping it smooth. */
  private learnt: Learnt;
  private known = false;
  private gov = new Governor();
  private better = false;
  private lost = false;
  /** This run's inputs; what's playing it back, if anything; and the bar when that has the whole screen. */
  private tape: Tape | null = null;
  private show: Replayer | null = null;
  private bar: ReplayBar | null = null;
  private take = 0;
  private snap: Photo | null = null;
  private photoFrom: 'paused' | 'replay' = 'paused';
  private job = 0;
  private hangarDrag = 0;
  private slowmo = 0;
  /** Dev and tests: stops the loop, so frames are drawn one at a time. */
  held = false;

  constructor(
    root: HTMLElement,
    private api: GameApi,
    claim: (keys: (e: KeyboardEvent) => void) => void,
  ) {
    root.append(this.box);
    const q = new URLSearchParams(location.search);
    const forced = import.meta.env.DEV ? (q.get('tier') as Tier | null) : null;
    let was: string | null = null;
    try {
      was = localStorage.getItem(TIER_KEY);
    } catch {
      /* guess instead */
    }
    const l = parseLearnt(was);
    this.known = !!l;
    this.learnt = l ?? { tier: guess(this.touch), res: 1, top: 'ultra' };
    this.view = new View(this.box, forced ?? this.tier(), this.reduced);
    this.view.pinned = !!forced;
    this.view.rig.scale = this.settings.shake * (this.reduced ? 0.25 : 1);
    this.view.rig.scale0 = this.reduced ? 0 : 1;
    this.controls = new Controls(this.box, api, this.settings, this.touch);
    this.hud = new Hud(this.controls, () => this.pause());
    this.view.signs = this.hud.signs = this.settings.signs;
    this.crew = new Crew(api.name);
    this.crew.onChange = () => this.menus.crewChanged();
    this.menus = new Menus(this);
    this.box.append(this.hud.root, this.menus.root, this.fade);
    this.box.classList.toggle('touch', this.touch);
    this.box.classList.toggle('nofire', !this.settings.autofire);
    this.hud.onTold = (k) => this.tell(k);
    this.controls.onPause = () => this.pause();
    this.controls.onRestart = () => this.mode === 'run' && this.restart();
    this.controls.onDevice = (d) => this.hud.device(d);
    this.sound.setVolumes(this.settings.music, this.settings.sfx);
    const on = (t: EventTarget, k: string, f: (e: Event) => void, o?: AddEventListenerOptions | boolean) => {
      t.addEventListener(k, f, o);
      this.offs.push(() => t.removeEventListener(k, f, o));
    };
    claim((e) => this.esc(e));
    // A controller's shoulder buttons jump between a replay's highlights.
    on(window, 'padtab', (e) => {
      if (this.mode !== 'replay') return;
      this.show?.skip((e as CustomEvent<number>).detail > 0 ? 1 : -1);
      this.bar?.wake();
    });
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
      // The graphics card has let go of everything we gave it. Stop cleanly; whatever was finished is already saved.
      this.held = this.lost = true;
      this.job++;
      this.controls.on = false;
      this.api.setMenuNav(true);
      this.sound.suspend(true);
      this.box.classList.remove('flying');
      const again = btn('cx-go small', '', () => location.reload(), el('b', '', 'RELOAD'));
      this.box.append(sorry('THE PICTURE STOPPED', 'Your computer’s graphics restarted. Nothing you’d finished is lost. Reload to carry on.', again, btn('cx-nb', 'LEAVE', () => this.api.exit())));
      again.focus();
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
    const code = (q.get('crew') ?? '').toUpperCase();
    if (code && code !== this.crew.code) this.menus.invited(code);
    else this.menus.open('home');
    void this.crew.refresh().then(() => this.share(), () => {});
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
    if (this.lost) return;
    if (this.mode === 'photo' ? this.snap?.key(e) : this.mode === 'replay' && this.replayKey(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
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
    // Resizing wipes the picture, and nothing draws it again while you're paused.
    if (this.mode === 'paused') this.view.render(0);
  }

  /** The graphics level to use: what you chose, or what we've learnt about this machine. */
  private tier(): Tier {
    return this.settings.quality === 'auto' ? this.learnt.tier : this.settings.quality;
  }
  quality(): string {
    return this.view.tier;
  }
  /** Watches frame times and turns the sharpness (core/quality.ts). Before drawing, never after: resizing wipes the picture. */
  private tune(dt: number) {
    if (this.view.pinned) return;
    if (this.gov.frame(dt * 1000)) this.view.setRes(this.gov.res);
  }
  /** After the loading card's trial frames: how sharp to begin. True if this level is hopeless and should be built again lower. */
  private trial(): boolean {
    if (this.view.pinned) return false;
    const auto = this.settings.quality === 'auto';
    const j = judge(this.view.probe() * 1.15, this.view.res);
    const i = ORDER.indexOf(this.view.tier);
    this.better = auto && j.tier > 0;
    if (auto && j.tier < 0 && i > 0) {
      this.learnt = { tier: ORDER[i - 1], res: 1, top: ORDER[i - 1] };
      this.remember();
      return true;
    }
    this.gov = new Governor(this.known && auto ? Math.min(j.res, Math.max(Q.min, this.learnt.res)) : j.res);
    this.view.setRes(this.gov.res);
    return false;
  }
  /** An event is over: keep what it taught us for next time. */
  private lesson() {
    if (this.view.pinned || this.settings.quality !== 'auto' || this.gov.flown < 15) return;
    this.learnt = learn(this.learnt, this.gov, this.touch);
    const i = ORDER.indexOf(this.learnt.tier);
    // Lots to spare from start to finish: one level up from the next event, if it's never let us down before.
    if (this.better && this.gov.res >= 0.99 && i < Math.min(ORDER.indexOf(this.learnt.top), this.touch ? 1 : 3)) this.learnt = { ...this.learnt, tier: ORDER[i + 1] };
    this.remember();
  }
  private remember() {
    this.known = true;
    try {
      localStorage.setItem(TIER_KEY, JSON.stringify(this.learnt));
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
    this.box.classList.toggle('nofire', !this.settings.autofire);
    this.view.signs = this.hud.signs = this.settings.signs;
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
  /**
   * A time trial: the road, the clock, and the ghosts of you and your friends. `solo` false puts the seven computer cadets
   * back on it (nothing in the menus asks for that now; see AGENTS.md).
   */
  fly(def: TrackDef, solo = true) {
    this.day = null;
    const level = solo || def.kind === 'hunt' ? null : this.settings.level;
    void this.begin(def, new Run(def, this.kit(), 'race', def.id === 'skyline' && !this.save.taught, level));
  }
  /** Today's endless road, in the loaner. A go belongs to the day it's started on, however late it ends. */
  flyDaily(n = dayOf(new Date())) {
    const D = (this.day = dailyFor(n));
    void this.begin(D.def, new Run(D.def, D.kit, 'survival'));
  }
  /** What you're sitting in: yours, or the day's. */
  private ride(): { craft: CraftId; paint: string } {
    return this.day ?? this.save;
  }

  /** Your best and up to three friends' on this track. Friends come off the server, but never hold the race up for long. */
  private async gather(def: TrackDef): Promise<Chase[]> {
    const chase = (name: string, color: string, mine: boolean, ghost: Ghost, v: number): Chase => ({ name, color, mine, ghost, v, at: null, ahead: false, pose: new Float32Array(4), hint: { i: 0 } });
    const best = this.save.best[def.id]?.time ?? 0;
    const own = loadGhost(def.id);
    const out = own && best ? [chase('YOU', '#ffcf4d', true, own, best)] : [];
    const mates = await Promise.race([this.crew.rivals(def.id, best || Infinity, GHOSTS - 1), rest(4500).then(() => [])]);
    return [...out, ...mates.map((m, i) => chase(m.name, CHASE_COLOURS[i], false, m.ghost, m.v))];
  }
  private setChasers(list: Chase[]) {
    this.chasers = list;
    this.poses = list.map(() => null);
    this.view.setGhosts(list.map((c) => ({ craft: c.ghost.craft, paint: c.ghost.paint, color: c.color })));
    // Measured against whoever is next to beat: the slowest friend who's quicker than you, or your own best.
    const best = list.find((c) => c.mine)?.v ?? Infinity;
    const quicker = list.filter((c) => !c.mine && c.v < best).sort((a, b) => b.v - a.v);
    this.target = quicker[0] ?? list[0] ?? null;
  }
  /** Sends the crew any best of yours they haven't got: a new one, or old ones when you've just joined. */
  async share(): Promise<void> {
    if (!this.crew.code) return;
    const mine: Parameters<Crew['post']>[0] = [];
    for (const t of TRACKS) {
      const b = this.save.best[t.id];
      if (b) mine.push({ board: t.id, v: b.time, ghost: loadGhost(t.id) });
    }
    const n = dayOf(new Date());
    for (const k of [n - 1, n]) if (this.save.daily.log[k]?.d) mine.push({ board: `day-${k}`, v: this.save.daily.log[k].d, ghost: null });
    await this.crew.post(mine.filter((m) => m.board !== 'day-0'));
  }

  /** Builds the world a slice at a time behind the loading card, warms its shaders, then rolls. */
  async begin(def: TrackDef, run: Run): Promise<void> {
    if (this.mode === 'loading') return;
    const job = ++this.job;
    this.mode = 'loading';
    this.def = def;
    this.controls.on = false;
    this.menus.open('loading', { def, title: this.day ? `THE DAILY #${this.day.n}` : def.name, sub: this.day ? `THE ROAD DOESN’T END  //  ${this.day.twists.map((t) => t.name).join(' + ')}` : run.field ? `${def.place}  //  ${LEVELS[run.field.level]} CLASS` : `${def.place}  //  TIME TRIAL` });
    const chasers = run.mode === 'race' && !run.field ? this.gather(def) : Promise.resolve([]);
    this.wake();
    this.sound.music?.mood(0, false, 1);
    const stale = () => this.gone || job !== this.job;
    await rest(60);
    if (stale()) return;
    this.view.closeHangar();
    if (!this.view.pinned && this.tier() !== this.view.tier) this.view.setTier(this.tier());
    const gen = this.view.build(def, run.track);
    let step = gen.next();
    for (let from = performance.now(); !step.done; step = gen.next()) {
      if (performance.now() - from < 14) continue;
      this.menus.progress(step.value * 0.7);
      await rest(0);
      if (stale()) {
        gen.return(undefined as never);
        return;
      }
      from = performance.now();
    }
    this.view.show(step.value);
    const ride = this.ride();
    this.view.setCraft(ride.craft, ride.paint);
    const along = await chasers;
    if (stale()) return;
    this.setChasers(along);
    await rest(0);
    if (stale()) return;
    this.menus.progress(0.8);
    await this.view.warm(run);
    if (stale()) return;
    // Far too much for this machine? Put up a lighter version now, behind the loading card, rather than stutter later.
    if (this.trial()) {
      this.view.clearStage();
      this.mode = 'menu';
      return this.begin(def, run);
    }
    this.menus.progress(1);
    this.start(run, 3.4);
  }

  private start(run: Run, intro: number) {
    const def = run.def;
    this.dropShow();
    this.run = run;
    const day = this.day;
    this.tape = new Tape({ def, kit: run.kit, mode: run.mode, tutorial: run.tutorial, level: run.field?.level ?? null, introLen: intro, next: day ? (k) => dailyStage(day, k) : undefined });
    run.introLen = intro;
    this.evAt = 0;
    this.acc = 0;
    this.glide.reset();
    this.slow = 1;
    this.slowmo = 0;
    this.nextStage = null;
    for (const c of this.chasers) {
      c.hint.i = 0;
      c.ahead = false;
      c.at = null;
    }
    this.gap = NaN;
    this.view.post.feel.white = 0;
    this.view.reset(run);
    const best = run.field ? undefined : this.save.best[def.id];
    const marks = day ? this.crew.board(`day-${day.n}`).filter((m) => !m.you).reverse() : [];
    this.hud.start(run, def, day ? this.save.daily.log[day.n]?.d ?? 0 : best?.time ?? 0, day ? [] : best?.splits ?? [], this.save.told, marks);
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
    // Over the line already: that result counts, so show it rather than throw it away.
    if (this.mode === 'run' && (r.state === 'finish' || r.state === 'dead')) return this.finish(r);
    if (this.day) {
      // Gone midnight? Yesterday's is over once you've had a go at it; if you hadn't, you still can.
      const now = dayOf(new Date());
      const n = now !== this.day.n && this.save.daily.log[this.day.n] ? now : this.day.n;
      if (r.stage > 0 || this.nextStage || n !== this.day.n) {
        this.sound.engine(false);
        this.box.classList.remove('flying');
        this.dropNext();
        this.mode = 'menu';
        return this.flyDaily(n);
      }
      return this.start(new Run(this.day.def, this.day.kit, 'survival'), 1.5);
    }
    const next = new Run(r.def, this.kit(), 'race', r.def.id === 'skyline' && !this.save.taught, r.field ? this.settings.level : null);
    // Just beaten your best? That's the one to race now.
    const own = r.field ? null : loadGhost(r.def.id);
    const best = this.save.best[r.def.id]?.time ?? 0;
    if (own && best && best !== this.chasers.find((c) => c.mine)?.v) {
      this.setChasers([{ name: 'YOU', color: '#ffcf4d', mine: true, ghost: own, v: best, at: null, ahead: false, pose: new Float32Array(4), hint: { i: 0 } }, ...this.chasers.filter((c) => !c.mine)]);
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
    this.menus.open('pause', { title: 'PAUSED', sub: this.day ? `THE DAILY #${this.day.n}` : this.run.def.name });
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
    this.dropPhoto();
    this.dropShow();
    this.tape = null;
    this.run = null;
    this.controls.on = false;
    this.api.setMenuNav(true);
    this.box.classList.remove('flying');
    this.view.clearStage();
    this.view.openHangar(this.save.craft, this.save.paint);
    this.mode = 'menu';
    this.def = null;
    this.day = null;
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
      }
      return;
    }
    const run = this.run;
    if (!run || this.mode === 'loading') return;
    if (this.mode === 'paused') return;
    if (this.mode === 'photo') return this.snap?.frame(dt);
    if (this.show && (this.mode === 'results' || this.mode === 'replay')) {
      this.show?.frame(dt);
      this.bar?.tick(dt);
      return;
    }
    if (this.mode === 'run') this.tune(dt);
    this.advance(run, dt);
    if (run !== this.run) return;
    this.draw(run, dt);
    this.hud.rate(this.settings.fps ? dt : 0, this.view.tier, this.view.res);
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
    this.acc += dt * this.slow * TEMPO;
    const held = this.controls.read(run, dt);
    // A controller's restart button has just swapped the run for a new one: this one's events aren't the new one's.
    if (run !== this.run) return;
    const input = trim(assist(run, held, this.settings.assist));
    const tape = this.mode === 'run' ? this.tape : null;
    let n = 0;
    while (this.acc >= DT && n < 14) {
      tape?.push(run, input);
      if (this.acc < DT * 2) this.glide.before(run);
      run.step(DT, input);
      this.controls.spent();
      this.acc -= DT;
      n++;
    }
    if (n === 14) this.acc = 0;
    const len = run.ev.length;
    this.evAt = Math.max(this.evAt, run.evHead - len);
    for (; this.evAt < run.evHead; this.evAt++) {
      tape?.note(run.ev[this.evAt % len]);
      this.event(run, run.ev[this.evAt % len]);
    }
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
      case 'parry':
        buzz(e.b ? 0.9 : 0.5, 0.9, e.b ? 220 : 140);
        navigator.vibrate?.(this.touch ? 30 : 0);
        // Time to see it.
        if (e.b) this.dip(0.3, 0.13);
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
    this.glide.draw(run, Math.min(1, this.acc / DT), () => this.paint(run, dt));
    this.view.render(dt);
  }
  private paint(run: Run, dt: number) {
    const go = run.mode === 'race' && run.state !== 'intro';
    this.chasers.forEach((c, i) => {
      c.at = this.poses[i] = go && ghostAt(c.ghost, run.clock, c.pose) ? c.pose : null;
    });
    const t = this.target;
    if (t && run.state === 'go') this.gap = run.clock - ghostTime(t.ghost, run.s, t.hint);
    this.view.sync(run, dt * this.slow * TEMPO, this.poses);
    const v = this.view;
    this.hud.frame(run, dt, v.rig.cam, (s, x, y, o) => v.spot(s, x, y, o), this.gap, t && !t.mine ? t.name : '', this.chasers, run.tutorial);
  }

  // ---------------------------------------------------------------------------------------------- the Daily's warp

  private warp(run: Run, dt: number) {
    if (!this.nextStage) {
      const def = dailyStage(this.day!, run.stage + 1);
      const track = new Track(def.segs);
      this.nextStage = { gen: this.view.build(def, track), def, track, stage: null, ready: false, t: 0 };
    }
    const n = this.nextStage;
    const at = n.t;
    n.t += dt;
    const w = this.view.post.feel;
    // Fly into white, a tunnel of light while the next world goes up, and out through white again.
    if (n.t < 0.3) w.white = Math.max(w.white, smooth(Math.min(1, n.t / 0.13)));
    else if (!n.ready || n.t < 2.6) w.white = damp(w.white, 0, 4, dt);
    // The tunnel takes the old world's place only once nobody can see it happen.
    if (at < 0.15 && n.t >= 0.15) this.view.setWarp(true);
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
        this.tape?.stage();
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
    this.view.drop();
    this.nextStage = null;
    this.view.setWarp(false);
  }

  // ---------------------------------------------------------------------------------------------- the end of a run

  private finish(run: Run) {
    if (this.mode !== 'run') return;
    this.tape?.close(run);
    this.mode = 'results';
    this.controls.on = false;
    this.api.setMenuNav(true);
    this.sound.engine(false);
    this.lesson();
    this.box.classList.remove('flying');
    const race = run.mode === 'race';
    const def = race ? run.def : null;
    const field = run.field;
    const order = field?.standings() ?? null;
    const place = order ? order.findIndex((o) => o.i < 0) + 1 : 0;
    const prev = def && !field ? this.save.best[def.id]?.splits.slice() ?? [] : [];
    const day = this.day;
    const out = day
      ? bankDaily(this.save, day.n, { dist: run.dist, score: Math.round(run.score), stage: run.stage, kills: run.stats.kills })
      : field
      ? bankField(this.save, run.def, { time: run.finalTime, place, level: field.level, score: Math.round(run.score), kills: run.stats.kills })
      : bankRace(this.save, run.def, { time: run.finalTime, score: Math.round(run.score), splits: run.splits, kills: run.stats.kills });
    if (race && !day) this.save.taught = true;
    storeSave(this.save);
    if (def && !field && out.record) storeGhost(def.id, { craft: this.save.craft, paint: this.save.paint, n: run.trailN, data: run.trail });
    this.menus.open('results', {
      def, day, title: run.def.place.toUpperCase(), time: run.finalTime, penalty: run.penalty, splits: run.splits.slice(), prevSplits: prev,
      order, level: field?.level ?? 0, score: Math.round(run.score), dist: run.dist, stage: run.stage, stats: run.stats, out,
    });
    void this.offer();
    if (!field) void this.share();
    const m = field ? Math.max(0, 4 - place) : def ? medalFor(def, run.finalTime) : out.newMedal ? out.medal : 0;
    setTimeout(() => {
      if (this.gone || this.mode !== 'results') return;
      if (out.record && out.prev) this.sound.record();
      else if (m) this.sound.medal(m);
    }, 950);
  }

  // ---------------------------------------------------------------------------------------------- the replay

  /** Checks the tape really is this run before offering it, then plays the best of it behind the results if that's cheap here. */
  private async offer() {
    const tape = this.tape;
    const mine = ++this.take;
    const stale = () => this.gone || this.lost || mine !== this.take || this.mode !== 'results';
    // Let the results land first.
    await rest(1300);
    if (!tape || stale()) return;
    const ok = await faithful(tape, stale);
    if (stale()) return;
    if (!ok) return void (this.tape = null);
    this.menus.canReplay();
    this.attract();
  }
  private attract() {
    const smooth = this.view.pinned || (this.gov.stuck < 1 && this.gov.res > Q.min + 0.01);
    if (this.tape && this.settings.replay && !this.reduced && smooth) this.show = new Replayer(this.view, this.sound, this.tape, true, false);
  }
  replay() {
    if (this.mode !== 'results' || !this.tape) return;
    this.dropShow();
    this.mode = 'replay';
    this.menus.open('');
    this.sound.duck(false);
    this.show = new Replayer(this.view, this.sound, this.tape, false, this.reduced);
    this.show.play(true);
    this.bar = new ReplayBar(this.show, { back: () => this.leaveReplay(), photo: () => this.photo() });
    this.box.insertBefore(this.bar.root, this.fade);
    this.bar.root.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
  }
  private leaveReplay() {
    if (this.mode !== 'replay') return;
    this.dropShow();
    this.mode = 'results';
    this.menus.again();
    this.attract();
  }
  private dropShow() {
    this.take++;
    this.show?.stop();
    this.show = null;
    this.bar?.root.remove();
    this.bar = null;
  }
  private replayKey(e: KeyboardEvent): boolean {
    const r = this.show;
    if (!r || !this.bar || e.metaKey || e.ctrlKey || e.altKey) return false;
    this.bar.wake();
    const onRange = (document.activeElement as HTMLElement | null)?.tagName === 'INPUT';
    if (e.key === 'Escape') this.leaveReplay();
    else if (e.code === 'Space' || e.code === 'KeyK') return !e.repeat && r.play(!r.playing), true;
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !onRange) r.skip(e.key === 'ArrowRight' ? 1 : -1);
    else if (e.code === 'KeyC') this.bar.view();
    else return false;
    return true;
  }
  /** Stops time and hands over the camera, from the pause menu or a replay. */
  photo() {
    const from = this.mode;
    const run = from === 'replay' ? this.show?.run : this.run;
    if ((from !== 'paused' && from !== 'replay') || !run || this.show?.busy) return;
    if (from === 'replay') this.show!.play(false);
    this.mode = 'photo';
    this.photoFrom = from;
    this.menus.open('');
    this.bar?.root.classList.add('away');
    this.box.classList.remove('flying');
    this.snap = new Photo(this.view, this.api, this.touch, run, run.def.id, () => this.leavePhoto());
    this.box.insertBefore(this.snap.root, this.fade);
  }
  private leavePhoto() {
    if (this.mode !== 'photo') return;
    this.dropPhoto();
    if (this.photoFrom === 'replay') {
      this.mode = 'replay';
      this.bar?.root.classList.remove('away');
      this.bar?.root.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
      // Lay the scene out again for the director.
      this.show?.seek(this.show.at);
    } else {
      this.mode = 'run';
      this.box.classList.add('flying');
      this.view.sync(this.run!, 1e-4);
      this.view.render(1 / 60);
      this.pause();
    }
  }
  private dropPhoto() {
    this.snap?.close();
    this.snap = null;
  }

  destroy() {
    this.gone = true;
    this.job++;
    this.dropPhoto();
    this.dropShow();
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
  if (touch) return 'low';
  // Everything else starts modestly and is moved up a level at a time if flying it was easy.
  if (/RTX|Radeon RX|RX \d{4}|GTX 1[06-9]|Apple M\d (Pro|Max|Ultra)|Apple M[3-9]/i.test(name)) return 'high';
  return (navigator.hardwareConcurrency ?? 4) >= 6 ? 'medium' : 'low';
}
