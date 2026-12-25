// The heads-up display. Numbers sit in the corners where your eyes can find them without leaving the road; anything
// about a target is drawn on the target; anything you did well arrives in the middle for half a second and goes.

import { gapAt, type Gap } from '../core/assist.ts';
import { TUTORIAL } from '../core/course.ts';
import * as THREE from 'three';
import { BOSSES, foeDef, type BossId } from '../core/foes.ts';
import { fmtKm } from '../core/daily.ts';
import { clamp, damp, fmtDelta, fmtTime } from '../core/math.ts';
import { BOOST, BUBBLE, OVER, type Ev, type Run } from '../core/run.ts';
import type { TrackDef } from '../core/tracks.ts';
import { GLYPH, type Act, type Controls, type Device } from '../input.ts';
import { RIVALS, rivalIndex, type RivalId, type Say } from '../core/roster.ts';
import { SCENES, type SceneId } from '../core/scenes.ts';
import { nextUp, STREAKS } from '../core/streak.ts';
import { btn, el, icon, say, show, svg } from './dom.ts';
import { face } from './faces.ts';

/** Sim metres a second to the number on the dial. */
export const KPH = 8;
/** Name tags over the nearest rivals. */
const TAGS = 3;
/** Which callout wins when two want the same half second. */
const RANK: Record<string, number> = { bad: 3, streak: 3, hot: 2, good: 1 };
const ORD = ['', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH'];

/** Pinned `d` metres ahead of you, so it keeps up with whatever was hit. */

interface Lesson { at: number; until: number; act: Act; text: string; done: (r: Run) => boolean }

/** The first run's lessons: shown when the road needs them, gone the moment you've done it. */
const LESSONS: Lesson[] = [
  { at: 30, until: 600, act: 'steer', text: 'STEER', done: (r) => r.stats.cells >= 9 },
  { at: 610, until: 800, act: 'hop', text: 'HOP', done: (r) => r.air },
  { at: 860, until: 1150, act: 'dive', text: 'DIVE UNDER', done: (r) => r.diving && r.s > 930 },
  { at: 1170, until: 1640, act: 'boost', text: 'BOOST', done: (r) => r.boosting },
  { at: 1880, until: 2700, act: 'fire', text: 'MISSILES', done: (r) => r.stats.kills > 0 },
  { at: 2700, until: 3700, act: 'parry', text: 'BUBBLE: ANYTHING BREAKS ON IT', done: (r) => r.bubT > 0 },
  { at: 4500, until: 5600, act: 'roll', text: 'BARREL ROLL', done: (r) => r.rollT > 0 },
];

/** Seconds of warning for an ordinary obstacle. */
const SAY = { ahead: 0.95 } as const;

/** The most ghosts on the road at once: yours and three friends'. */
export const GHOSTS = 4;
/** Somebody's earlier run, flying along with this one. */
export interface Chaser {
  name: string;
  color: string;
  mine: boolean;
  /** Along, across, up and roll, or null once it's home. */
  at: Float32Array | null;
  /** Were they in front a moment ago? */
  ahead: boolean;
}

export class Hud {
  readonly root = el('div', 'cx-hud');
  private time = el('b', 'cx-clock', '0:00.000');
  private delta = el('i', 'cx-delta');
  private line = el('div', 'cx-line');
  private you = el('i', 'cx-you');
  /** Dots on the line for the ghosts. */
  private them = Array.from({ length: GHOSTS }, () => el('i', 'cx-them'));
  private bar = el('i', 'cx-linebar');
  private speed = el('b', 'cx-kph', '0');
  private boost: SVGElement;
  private boostBox: HTMLElement;
  private shield = el('i', 'cx-fill');
  private shieldLag = el('i', 'cx-lag');
  private shieldBox: HTMLElement;
  private overFill = el('i', 'cx-fill');
  private overBox: HTMLElement;
  private bubFill = el('i', 'cx-fill');
  private bubBox: HTMLElement;
  private rack = el('div', 'cx-rack');
  private rackEls: HTMLElement[] = [];
  private marks = el('div', 'cx-marks');
  private ret: SVGSVGElement;
  private hitX: SVGSVGElement;
  private tag = el('div', 'cx-tag');
  private tagName = el('span');
  private tagBar = el('i');
  private call = el('div', 'cx-call');
  private callT = 0;
  private callRank = 0;
  /** Something that matters more is using the middle of the screen: small talk waits. */
  private hush = false;
  /** Half the lock brackets' width on screen, px. */
  private lock = 0;
  private banner = el('div', 'cx-banner');
  private bannerT = 0;
  private card = el('div', 'cx-card');
  private cardT = 0;
  private bossBox = el('div', 'cx-boss');
  private bossFill = el('i', 'cx-fill');
  private bossLag = el('i', 'cx-lag');
  private bossName = el('b');
  private bossPips = el('div', 'cx-pips');
  private bossHp = 1;
  private bossId = '';
  private warn = el('div', 'cx-warn');
  private teach = el('div', 'cx-teach');
  private lesson = -1;
  private learned = new Set<number>();
  private touch = el('div', 'cx-touch');
  private overBtn: HTMLElement | null = null;
  private bubBtn: HTMLElement | null = null;
  // Racing the class.
  private place = el('div', 'cx-place');
  private placeN = el('b', '', '8');
  private placeT = el('i');
  private gapF = el('div', 'cx-gap f');
  private gapB = el('div', 'cx-gap b');
  private gapEls = [this.gapF, this.gapB].map((g) => {
    const name = el('b');
    const t = el('span');
    g.append(el('i'), name, t);
    return { name, t };
  });
  private gapT = 0;
  private shownPlace = 0;
  private dots: HTMLElement[] = [];
  private names: { e: HTMLElement; t: HTMLElement; i: number }[] = [];
  private order: number[] = [];
  private radio = el('div', 'cx-radio');
  private radioFace = el('div', 'cx-rface');
  private radioName = el('b');
  private radioText = el('span');
  private radioT = 0;
  private faces = new Map<string, HTMLCanvasElement>();
  // The streak.
  private slot = el('div', 'cx-slot');
  private slotIcon = el('div', 'cx-sicon');
  private slotName = el('b');
  private slotSub = el('small');
  private slotPips = el('div', 'cx-spips');
  private slotKey = '';
  private streakBtn: HTMLElement | null = null;
  private told: string[] = [];
  /** Lines heard: how often since the game was opened, and in this race. */
  private heard = new Map<string, number>();
  private said = new Set<string>();
  /** Tips shown in this run. */
  private tips = new Set<string>();
  /** A one-time tip has been shown for good. */
  onTold: (key: string) => void = () => {};
  private tipT = 0;
  private draftBar = el('div', 'cx-draft', '', el('i'), el('b', '', 'SLIPSTREAM'));
  private fps = el('div', 'cx-fps');
  private fpsT = 0;
  private fpsN = 0;
  private fpsMax = 0;
  private shLag = 1;
  private bLag = 1;
  private hitT = 0;
  private v = new THREE.Vector3();
  private rx = 0;
  private ry = 0;
  private best = 0;
  private splits: number[] = [];
  private splitT = 0;
  private survival = false;
  private placed = new Float32Array(TAGS * 2);
  /** How far friends got on today's road, nearest first, and which is next. */
  private marksAt: { name: string; v: number }[] = [];
  private markI = 0;
  /** How long the line at the top is, in pixels (0: measure it again). */
  private lineW = 0;
  w = 1;
  h = 1;

  constructor(private controls: Controls, private onPause: () => void) {
    const r = this.root;
    // Clock and split, top left.
    this.place.append(el('span', '', 'P'), this.placeN, this.placeT);
    const tl = el('div', 'cx-tl', '', this.place, this.time, this.delta, this.gapF, this.gapB);
    this.radio.append(this.radioFace, el('div', '', '', this.radioName, this.radioText));
    this.slot.append(this.slotIcon, el('div', '', '', this.slotName, this.slotSub, this.slotPips));
    // The road as a line, top middle.
    this.line.append(this.bar, ...this.them);
    for (const q of RIVALS) {
      const d = el('i', 'r');
      d.style.background = q.tag;
      this.dots.push(d);
      this.line.append(d);
    }
    this.line.append(this.you);
    // Dial, bottom right.
    const arc = 'M 14 86 A 50 50 0 1 1 86 86';
    const d = svg('0 0 100 100', 'cx-dial', [['path', { d: arc, class: 'b', pathLength: 1 }], ['path', { d: arc, class: 'k', pathLength: 1 }]]);
    this.boost = d.children[1] as SVGElement;
    this.boostBox = el('div', 'cx-br', '', d as unknown as Node, el('div', 'cx-sp', '', this.speed, el('small', '', 'KPH')), el('small', 'cx-bl2', 'BOOST'));
    // Shield, overdrive and missiles, bottom left.
    this.shieldBox = el('div', 'cx-bar cx-shield', '', this.shieldLag, this.shield, el('small', '', 'SHIELD'));
    this.overBox = el('div', 'cx-bar cx-over', '', this.overFill, el('small', '', 'OVERDRIVE'));
    this.bubBox = el('div', 'cx-bar cx-bub', '', this.bubFill, el('small', '', 'BUBBLE'));
    const bl = el('div', 'cx-bl', '', this.slot, this.rack, this.bubBox, this.overBox, this.shieldBox);
    // On the target.
    this.ret = svg('-50 -50 100 100', 'cx-ret', [['path', { d: 'M -30 -14 L -30 -30 L -14 -30 M 14 -30 L 30 -30 L 30 -14 M 30 14 L 30 30 L 14 30 M -14 30 L -30 30 L -30 14', class: 'c' }], ['path', { d: 'M -5 0 L 5 0 M 0 -5 L 0 5', class: 'p' }]]);
    this.hitX = svg('-20 -20 40 40', 'cx-hit', [['path', { d: 'M -13 -13 L -5 -5 M 13 -13 L 5 -5 M 13 13 L 5 5 M -13 13 L -5 5' }]]);
    this.tag.append(this.tagName, el('div', 'cx-tb', '', this.tagBar));
    this.marks.append(this.ret, this.hitX, this.tag);
    for (let i = 0; i < TAGS; i++) {
      const t = el('b');
      const e = el('div', 'cx-nm', '', t, el('i'));
      this.marks.append(e);
      this.names.push({ e, t, i: -1 });
    }
    this.bossBox.append(el('div', 'cx-bn', '', this.bossName), el('div', 'cx-bb', '', this.bossLag, this.bossFill, this.bossPips));
    const pause = btn('cx-pause', '', () => this.onPause(), icon('pause') as unknown as Node);
    pause.setAttribute('aria-label', 'Pause');
    r.append(this.marks, tl, this.line, this.bossBox, bl, this.boostBox, this.draftBar, this.radio, this.warn, this.call, this.banner, this.card, this.teach, this.touch, this.fps, pause);
    this.buildTouch();
    this.device(controls.device);
  }

  private buildTouch() {
    const mk = (a: Act, name: string, ic: string, cls: string) => {
      const b = btn(`cx-tbtn ${cls}`, '', () => {}, icon(ic) as unknown as Node, el('small', '', name));
      b.tabIndex = -1;
      const d = (e: Event) => {
        e.preventDefault();
        this.controls.press(a, true);
        b.classList.add('dn');
      };
      const u = () => {
        this.controls.press(a, false);
        b.classList.remove('dn');
      };
      b.addEventListener('pointerdown', d);
      for (const k of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(k, u);
      return b;
    };
    this.bubBtn = mk('parry', 'BUBBLE', 'bubble', 't-miss');
    this.overBtn = mk('over', 'OVERDRIVE', 'over', 't-over');
    this.streakBtn = mk('streak', 'STREAK', 'sparrows', 't-streak');
    this.touch.append(this.streakBtn, mk('roll', 'ROLL', 'roll', 't-roll'), this.bubBtn, this.overBtn, mk('fire', 'MISSILE', 'missile', 't-fire'), mk('boost', 'BOOST', 'boost', 't-boost'));
  }

  device(d: Device) {
    this.root.dataset.dev = d;
    this.warn.dataset.k = '';
    this.lesson = -1;
    show(this.teach, false);
  }
  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.lineW = 0;
  }

  /** A fresh run: wipes everything and lays out this track's line. */
  start(run: Run, def: TrackDef, best: number, splits: number[], told: string[] = [], marks: { name: string; v: number }[] = []) {
    this.marksAt = marks;
    this.markI = 0;
    this.told = told;
    const field = run.field;
    this.root.classList.toggle('race', !!field);
    this.shownPlace = 0;
    this.said.clear();
    this.tips.clear();
    this.radioT = this.tipT = this.gapT = 0;
    this.slotKey = '';
    this.order = field ? field.rivals.map((_, i) => i) : [];
    // Faces are painted here, before the lights go green, so a radio call never costs a frame.
    if (field) for (const q of RIVALS) if (!this.faces.has(q.id)) this.faces.set(q.id, face(q.id, 128));
    show(this.radio, false);
    for (const n of this.names) {
      show(n.e, false);
      n.e.style.opacity = '0';
    }
    show(this.draftBar, false);
    this.survival = run.mode === 'survival';
    this.root.classList.toggle('surv', this.survival);
    this.best = best;
    this.splits = splits;
    this.delta.textContent = '';
    this.delta.className = 'cx-delta';
    for (const e of [this.call, this.banner, this.card, this.bossBox, this.warn, this.teach]) show(e, false);
    this.callT = this.bannerT = 0;
    this.cardT = -1;
    this.bossId = '';
    this.shLag = 1;
    this.lineW = 0;
    this.lesson = -1;
    this.learned.clear();
    this.rackEls = Array.from({ length: run.kit.rack }, () => el('i', '', '', icon('missile') as unknown as Node));
    this.rack.replaceChildren(...this.rackEls);
    this.track(def);
  }
  /** Marks on the line for who's waiting where. */
  track(def: TrackDef) {
    for (const m of [...this.line.querySelectorAll('.m')]) m.remove();
    for (const f of def.fights) {
      if (f.foes.every((x) => x === 'sidekick')) continue;
      const m = el('i', 'm');
      m.style.left = `${f.at * 100}%`;
      this.line.append(m);
    }
    if (def.boss) {
      const m = el('i', 'm b', '', icon('skull') as unknown as Node);
      m.style.left = `${def.boss.at * 100}%`;
      this.line.append(m);
    }
  }

  // ------------------------------------------------------------------------------------------ events

  private say(text: string, cls = '') {
    const rank = RANK[cls] ?? 0;
    if (this.callT > 0.4 && rank < this.callRank) return;
    this.callRank = rank;
    this.call.className = `cx-call ${cls}`;
    this.call.replaceChildren(el('b', '', text));
    void this.call.offsetWidth;
    show(this.call, true);
    this.callT = 0.95;
  }
  announce(text: string, sub = '', cls = '', t = 1.9) {
    this.banner.className = `cx-banner ${cls}`;
    this.banner.replaceChildren(el('b', '', text), el('span', '', sub));
    void this.banner.offsetWidth;
    show(this.banner, true);
    this.bannerT = t;
  }
  /** Somebody on the radio. */
  private hear(id: RivalId, what: Say, n: number) {
    // Never over a villain's card: that one matters more.
    if (this.cardT > 0) return;
    const who = RIVALS[rivalIndex(id)];
    // The race picks who speaks and about what; which of their lines is whichever you've heard least, in any race since
    // you sat down. Nobody says the same thing twice in one race: they'd rather say nothing.
    const all = who.lines[what];
    let line = '';
    for (let i = 0; i < all.length; i++) {
      const q = all[(i + n) % all.length];
      if (!this.said.has(q) && (!line || (this.heard.get(q) ?? 0) < (this.heard.get(line) ?? 0))) line = q;
    }
    if (!line) return;
    this.said.add(line);
    this.heard.set(line, (this.heard.get(line) ?? 0) + 1);
    const f = this.faces.get(id);
    if (f) this.radioFace.replaceChildren(f);
    this.radio.style.setProperty('--c', who.tag);
    say(this.radioName, who.name);
    say(this.radioText, line);
    this.radio.classList.remove('on');
    void this.radio.offsetWidth;
    show(this.radio, true);
    this.radioT = 1.7 + line.length * 0.045;
  }
  /** One line of help, once ever, for something new. */
  private tip(key: string, act: Act | '', title: string, text: string, color: string, t: number) {
    if (this.told.includes(key) || this.tips.has(key)) return;
    this.tips.add(key);
    const keys = el('div', 'cx-keys');
    if (act) for (const k of GLYPH[this.controls.device][act].split('  ')) keys.append(el('kbd', '', k));
    const box = el('div', '', '', el('b', '', title), el('span', '', text));
    this.teach.style.setProperty('--c', color);
    this.teach.classList.add('tip');
    this.teach.replaceChildren(...(act ? [keys, box] : [box]));
    void this.teach.offsetWidth;
    show(this.teach, true);
    this.tipT = t;
  }

  event(run: Run, e: Ev) {
    switch (e.kind) {
      case 'count':
        this.announce(String(e.a), '', 'count', 0.85);
        break;
      case 'go':
        this.announce('GO', '', 'go', 0.8);
        break;
      case 'launch':
        if (e.b) this.say('PERFECT LAUNCH', 'good');
        else if (e.a) this.announce(`STAGE ${e.a + 1}`, run.def.boss ? 'SOMETHING BIG AHEAD' : 'FASTER NOW', '', 1.8);
        break;
      case 'hit':
        this.hitT = 0.14;
        break;
      case 'kill':
      case 'bosskill':
        this.hitT = 0.3;
        if (e.id !== 'sidekick') this.announce(`${foeDef(e.id as 'volta').name} DOWN`, '', 'win', e.kind === 'bosskill' ? 2.4 : 1.2);
        break;
      case 'scene':
        if (e.a === 1) {
          const d = SCENES[e.id as SceneId];
          this.announce(d.call, d.tell, 'scene', 2.6);
        }
        break;
      case 'radio': {
        const [id, what] = e.id.split(':');
        this.hear(id as RivalId, what as Say, e.a);
        break;
      }
      case 'pass':
        if (e.a > 0) this.say(`PAST ${RIVALS[rivalIndex(e.id)].name}`, 'good');
        break;
      case 'spin':
        if (e.b) this.hitT = 0.3;
        break;
      case 'earn': {
        const st = STREAKS[e.a];
        this.slot.classList.remove('pop');
        void this.slot.offsetWidth;
        this.slot.classList.add('pop');
        if (this.told.includes(`streak${e.a}`)) this.say(`${st.name} READY`, 'streak');
        else this.tip(`streak${e.a}`, 'streak', st.name, st.does, st.color, 7);
        break;
      }
      case 'streak': {
        const st = STREAKS[e.a];
        if (this.teach.classList.contains('tip')) this.tipT = 0;
        this.announce(st.name, '', `st${e.a}`, 0.85);
        break;
      }
      case 'parry':
        if (e.b) this.say('PERFECT PARRY', 'good');
        break;
      case 'crash': {
        const what: Record<string, string> = { low: 'HOP THAT', beam: 'DIVE UNDER', sweep: 'DIVE UNDER', shock: 'HOP THE WAVE', hole: 'MIND THE GAP', lane: 'OFF THE RED', strike: 'OFF THE RED', half: 'OTHER SIDE' };
        if (what[e.id]) this.say(what[e.id], 'bad');
        break;
      }
      case 'wreck':
        this.announce('WRECKED', 'BACK IN A SECOND', 'bad', 1.6);
        break;
      case 'over':
        this.announce('OVERDRIVE', '', 'over', 0.9);
        break;
      case 'sector': {
        // Against your best, beside the clock: nothing to read in the middle of the road.
        const was = this.splits[e.a];
        if (!was) break;
        const d = e.b - was;
        this.delta.textContent = fmtDelta(d);
        this.delta.className = `cx-delta big ${d <= 0 ? 'good' : 'bad'}`;
        this.splitT = 1.6;
        break;
      }
      case 'finish':
        this.announce('FINISH', fmtTime(e.a), 'win', 3);
        break;
      case 'escape':
        this.announce(`${foeDef(e.id as 'aureon').name} GOT AWAY`, `+${e.a}s`, 'bad', 1.6);
        break;
      case 'meet': {
        if (e.id === 'sidekick') break;
        const d = foeDef(e.id as 'volta');
        const boss = e.a === 1;
        this.card.className = `cx-card ${boss ? 'boss' : ''}`;
        this.card.style.setProperty('--c', d.color);
        this.card.replaceChildren(el('b', '', d.name), el('span', '', d.tip));
        void this.card.offsetWidth;
        show(this.card, true);
        this.radioT = 0;
        this.cardT = boss ? 3 : 2.4;
        if (boss) this.openBoss(e.id as BossId);
        break;
      }
      case 'phase': {
        const b = BOSSES[e.id as BossId];
        this.announce(b.phases[e.a].line, b.name, 'phase', 2);
        [...this.bossPips.children].forEach((p, i) => p.classList.toggle('gone', i < e.a));
        break;
      }
      case 'empty':
        this.rack.classList.remove('no');
        void this.rack.offsetWidth;
        this.rack.classList.add('no');
        break;
      case 'warp':
        this.announce(`WORLD ${e.a} CLEAR`, 'WARP OPENING', 'win', 2.6);
        break;
      case 'dead':
        for (const x of [this.card, this.call, this.bossBox]) show(x, false);
        break;
      default:
    }
  }

  private openBoss(id: BossId) {
    const d = BOSSES[id];
    this.bossId = id;
    this.bossHp = this.bLag = 1;
    this.bossBox.style.setProperty('--c', d.color);
    say(this.bossName, d.name);
    this.bossPips.replaceChildren(...d.phases.slice(1).map((p) => {
      const i = el('i');
      i.style.left = `${p.from * 100}%`;
      return i;
    }));
  }

  // ------------------------------------------------------------------------------------------ every frame

  /** The frame rate, for anyone who asked for it: twice a second, with the longest frame in it. `dt` 0 hides it. */
  rate(dt: number, tier: string, res: number) {
    show(this.fps, dt > 0);
    if (dt <= 0) return;
    this.fpsT += dt;
    this.fpsN++;
    this.fpsMax = Math.max(this.fpsMax, dt);
    if (this.fpsT < 0.5) return;
    say(this.fps, `${Math.round(this.fpsN / this.fpsT)} FPS   SLOWEST ${Math.round(this.fpsMax * 1000)} MS   ${tier.toUpperCase()} ${Math.round(res * 100)}%`);
    this.fpsT = this.fpsN = this.fpsMax = 0;
  }

  private put(e: HTMLElement | SVGElement, x: number, y: number, s = 1, r = 0) {
    e.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(3)})${r ? ` rotate(${r.toFixed(1)}deg)` : ''}`;
  }

  /** `gap` is seconds behind (+) or ahead (-) of the ghost you're measured against, NaN without one. */
  frame(run: Run, dt: number, cam: THREE.Camera, at: (s: number, x: number, y: number, o: THREE.Vector3) => THREE.Vector3, gap: number, against: string, chasers: readonly Chaser[], teach: boolean) {
    const { w, h } = this;
    const project = (p: THREE.Vector3): boolean => {
      p.project(cam);
      const ok = p.z < 1 && p.z > -1;
      p.x = (p.x * 0.5 + 0.5) * w;
      p.y = (0.5 - p.y * 0.5) * h;
      return ok;
    };
    // Corners.
    say(this.time, this.survival ? `${(run.dist / 1000).toFixed(2)} km` : fmtTime(run.clock));
    if (!this.survival) {
      if (!Number.isNaN(gap) && run.state === 'go' && !this.delta.classList.contains('big')) {
        say(this.delta, against ? `${fmtDelta(gap)}  ${against}` : fmtDelta(gap));
        this.delta.className = `cx-delta ${gap <= 0 ? 'good' : 'bad'}`;
      } else if ((this.splitT -= dt) <= 0) this.delta.classList.remove('big');
    } else {
      const m = this.marksAt[this.markI];
      if (m && run.dist > m.v) {
        this.markI++;
        if (run.state === 'go') this.announce(`PAST ${m.name}`, `THEY GOT ${fmtKm(m.v)}`, 'win', 1.6);
      }
      const next = this.marksAt[this.markI];
      say(this.delta, next && (this.best <= run.dist || next.v < this.best) ? `${next.name} ${fmtKm(next.v)}` : this.best > 0 ? (run.dist > this.best ? 'NEW BEST' : `BEST ${fmtKm(this.best)}`) : `WORLD ${run.stage + 1}`);
      this.delta.className = `cx-delta ${run.dist > this.best && this.best > 0 ? 'good' : ''}`;
    }
    const L = run.track.length;
    // Moved, not laid out: changing `left` makes the browser measure the page again every frame.
    this.lineW ||= this.line.clientWidth;
    const along = (e: HTMLElement, s: number) => (e.style.translate = `${(clamp(s / L, 0, 1) * this.lineW).toFixed(1)}px`);
    along(this.you, run.s);
    this.bar.style.transform = `scaleX(${clamp(run.s / L, 0, 1).toFixed(4)})`;
    for (let i = 0; i < GHOSTS; i++) {
      const c = chasers[i];
      show(this.them[i], !!c?.at);
      if (c?.at) along(this.them[i], c.at[0]);
    }
    if (run.field) for (const q of run.field.rivals) along(this.dots[q.i], q.s);
    this.race(run, dt, project, at);
    if (!run.field) this.company(run, chasers, project, at);
    say(this.speed, String(Math.round(run.v * KPH)));
    this.boost.style.strokeDashoffset = String(1 - clamp(run.boost / BOOST.max, 0.001, 1));
    this.boostBox.classList.toggle('hot', run.boosting);
    this.boostBox.classList.toggle('odr', run.overT > 0);
    const sh = clamp(run.shield / run.kit.shield, 0, 1);
    this.shLag = sh > this.shLag ? sh : damp(this.shLag, sh, 2.6, dt);
    this.shield.style.transform = `scaleX(${sh.toFixed(3)})`;
    this.shieldLag.style.transform = `scaleX(${this.shLag.toFixed(3)})`;
    this.shieldBox.classList.toggle('low', sh < 0.28);
    const ov = clamp(run.over / OVER.max, 0, 1);
    this.overFill.style.transform = `scaleX(${ov.toFixed(3)})`;
    const ready = ov >= 1 && run.overT <= 0;
    if (ready !== this.overBox.classList.contains('ready')) {
      this.overBox.classList.toggle('ready', ready);
      say(this.overBox.querySelector('small')!, ready ? `OVERDRIVE READY  ${GLYPH[this.controls.device].over}` : 'OVERDRIVE');
      this.overBtn?.classList.toggle('ready', ready);
    }
    this.overBox.classList.toggle('live', run.overT > 0);
    this.overBox.classList.toggle('off', !ready && run.overT <= 0);
    this.rackEls.forEach((e, i) => e.classList.toggle('on', i < run.rack));
    // The bubble: full and named when it's there to be used.
    const full = BUBBLE.time + BUBBLE.cool;
    this.bubFill.style.transform = `scaleX(${(run.bubT > 0 ? run.bubT / BUBBLE.time : 1 - run.bubCool / full).toFixed(3)})`;
    const up = run.bubCool <= 0;
    if (up !== this.bubBox.classList.contains('ready')) {
      this.bubBox.classList.toggle('ready', up);
      say(this.bubBox.querySelector('small')!, up ? (this.controls.device === 'touch' ? 'BUBBLE READY' : `BUBBLE  ${GLYPH[this.controls.device].parry}`) : 'BUBBLE');
      this.bubBtn?.classList.toggle('no', !up);
    }
    this.bubBox.classList.toggle('live', run.bubT > 0);

    // On the target.
    const has = run.target !== 0 && run.state === 'go' && run.wreckT <= 0;
    const v = this.v;
    at(run.s + Math.max(20, run.aimD), run.aimX, run.aimY, v);
    if (project(v) && run.state === 'go') {
      const k = has ? 26 : 14;
      this.rx = damp(this.rx, v.x, k, dt);
      this.ry = damp(this.ry, v.y, k, dt);
      const f = run.target > 0 && run.target < 100 ? run.foes[run.target - 1] : null;
      const rival = run.target > 100 && run.target < 1000 ? run.field?.rivals[run.target - 101] ?? null : null;
      const size = has ? clamp((f ? f.def.h * 9 : 34) * (90 / Math.max(30, run.aimD)) * (h / 900), 20, 150) / 30 : 0.6;
      const snap = has ? 1 + Math.max(0, 0.22 - run.lockT) * 3 : 1;
      this.put(this.ret, this.rx - 50, this.ry - 50, size * snap, has ? Math.max(0, 0.25 - run.lockT) * 160 : 0);
      this.ret.classList.toggle('lock', has);
      this.lock = has ? 30 * size : 0;
      this.ret.style.opacity = '1';
      this.put(this.hitX, this.rx - 20, this.ry - 20, 1 + this.hitT * 5);
      if (f && !f.boss && f.id !== 'sidekick' && f.state !== 'enter') {
        show(this.tag, true);
        this.tag.style.setProperty('--c', f.def.color);
        say(this.tagName, f.def.name);
        this.tagBar.style.transform = `scaleX(${clamp(f.hp / f.max, 0, 1).toFixed(3)})`;
        this.put(this.tag, clamp(this.rx + 34 * size, 0, w - 190), this.ry - 30 * size);
      } else if (rival && rival.hp < run.field!.tough * 0.98) {
        // Their name is already over them: this is only how close they are to going round.
        show(this.tag, true);
        this.tag.style.setProperty('--c', rival.who.tag);
        say(this.tagName, '');
        this.tagBar.style.transform = `scaleX(${clamp(rival.hp / run.field!.tough, 0, 1).toFixed(3)})`;
        this.put(this.tag, clamp(this.rx + 34 * size, 0, w - 190), this.ry + 10);
      } else show(this.tag, false);
    } else {
      this.lock = 0;
      this.ret.style.opacity = '0';
      show(this.tag, false);
    }
    this.hitT = Math.max(0, this.hitT - dt);
    this.hitX.style.opacity = this.hitT > 0 ? '1' : '0';
    // Boss.
    const b = run.boss;
    show(this.bossBox, !!b && b.id === this.bossId);
    if (b) {
      this.bossHp = clamp(b.hp / b.max, 0, 1);
      this.bLag = damp(this.bLag, this.bossHp, 2.2, dt);
      this.bossFill.style.transform = `scaleX(${this.bossHp.toFixed(4)})`;
      this.bossLag.style.transform = `scaleX(${this.bLag.toFixed(4)})`;
      this.bossBox.classList.toggle('guard', b.guard > 0);
    }

    // Edge-of-screen warnings for what the moment needs.
    const need = this.hazard(run);
    if (need) {
      if (this.warn.dataset.k !== need[0]) {
        this.warn.dataset.k = need[0];
        this.warn.replaceChildren(el('b', '', need[1]), el('span', '', need[2]));
      }
      show(this.warn, true);
    } else {
      // It keeps its colour while it fades.
      show(this.warn, false);
    }

    // One thing at a time in the middle: a prompt beats an announcement, an announcement beats a pat on the back.
    this.hush = !!need || this.bannerT > 0.3 || this.cardT > 0.3;
    this.callT -= dt;
    show(this.call, this.callT > 0 && !need && (this.bannerT <= 0.2 || this.callRank >= 3));
    this.root.classList.toggle('prompt', !!need);
    this.bannerT -= dt;
    if (this.bannerT <= 0) show(this.banner, false);
    this.cardT -= dt;
    if (this.cardT <= 0) show(this.card, false);
    // The card slides across where the streak sits: that waits its turn.
    this.root.classList.toggle('carded', this.cardT > -0.35 && this.card.childElementCount > 0);
    this.radioT -= dt;
    if (this.radioT <= 0) show(this.radio, false);
    if (this.tipT > 0) {
      this.tipT -= dt;
      if (this.tipT <= 0) {
        show(this.teach, false);
        this.lesson = -1;
      }
    } else if (teach) this.lessons(run);
  }

  /** Place, gaps, the dots on the line, the names over the nearest few, the slipstream and the streak slot. */
  private race(run: Run, dt: number, project: (p: THREE.Vector3) => boolean, at: (s: number, x: number, y: number, o: THREE.Vector3) => THREE.Vector3) {
    // The slot, whatever kind of run it is.
    const st = run.held >= 0 ? STREAKS[run.held] : null;
    const nx = nextUp(run.chain);
    const key = `${run.held}|${run.chain}|${this.controls.device}`;
    if (key !== this.slotKey) {
      this.slotKey = key;
      const to = st ?? STREAKS[nx.i];
      this.slot.classList.toggle('ready', !!st);
      this.slot.classList.toggle('idle', !st && run.chain === 0);
      this.slot.style.setProperty('--c', to.color);
      this.slotIcon.replaceChildren(icon(to.id) as unknown as Node);
      say(this.slotName, to.name);
      say(this.slotSub, st ? (this.controls.device === 'touch' ? 'READY' : `PRESS ${GLYPH[this.controls.device].streak}`) : `${nx.need} MORE`);
      const total = nx.need + (run.chain - nx.from);
      this.slotPips.replaceChildren(...Array.from({ length: total }, (_, i) => el('i', i < run.chain - nx.from ? 'on' : '')));
      if (this.streakBtn) {
        show(this.streakBtn, !!st);
        if (st) {
          this.streakBtn.style.setProperty('--c', st.color);
          this.streakBtn.replaceChildren(icon(st.id) as unknown as Node, el('small', '', st.name));
        }
      }
    }
    const field = run.field;
    if (!field) return;
    if (field.place !== this.shownPlace) {
      const was = this.shownPlace;
      this.shownPlace = field.place;
      say(this.placeN, String(field.place));
      say(this.placeT, `${ORD[field.place]} / ${field.size}`);
      this.place.dataset.p = String(field.place);
      if (was) {
        this.place.classList.remove('up', 'down');
        void this.place.offsetWidth;
        this.place.classList.add(field.place < was ? 'up' : 'down');
      }
    }
    // Gaps as time, a few times a second so they can be read.
    this.gapT -= dt;
    if (this.gapT <= 0) {
      this.gapT = 0.2;
      const v = Math.max(90, run.v);
      [field.front, field.back].forEach((i, k) => {
        const g = k ? this.gapB : this.gapF;
        show(g, i >= 0);
        if (i < 0) return;
        const q = field.rivals[i];
        g.style.setProperty('--c', q.who.tag);
        say(this.gapEls[k].name, q.who.name);
        say(this.gapEls[k].t, `${k ? '+' : '−'}${(Math.abs(q.s - run.s) / v).toFixed(1)}`);
      });
    }
    // Explained once, ever: when you're really in one, there's somebody to pass, and nothing else is talking.
    if (field.draft > 0.3 && field.drafting >= 0 && field.place > 1 && run.s > 500 && !this.hush && !this.told.includes('draft') && !this.teach.classList.contains('on')) {
      this.tip('draft', '', 'SLIPSTREAM', 'Stay behind them to fill the bar, then pull out and go', '#9fe8ff', 4);
      this.onTold('draft');
    }
    show(this.draftBar, !this.root.classList.contains('prompt') && !this.teach.classList.contains('on') && field.draft > 0.08 && run.state === 'go' && run.wreckT <= 0);
    (this.draftBar.firstElementChild as HTMLElement).style.transform = `scaleX(${field.draft.toFixed(3)})`;
    this.draftBar.classList.toggle('full', field.draft > 0.95);
    // Names over whoever is nearest in front.
    this.order.sort((a, b) => field.rivals[a].s - field.rivals[b].s);
    let n = 0;
    let lx = -999;
    let ly = -999;
    const v = this.v;
    if (run.state === 'go' || run.state === 'intro')
      for (const i of this.order) {
        const q = field.rivals[i];
        const d = q.s - run.s;
        if (d < 14 || n >= (this.hush || this.w < this.h ? 1 : 2)) continue;
        if (d > 230) break;
        at(q.s, q.x, q.y + 2.4 + d * 0.012, v);
        if (!project(v)) continue;
        // Clear of the lock and its label, and never behind an announcement.
        const mine = run.target === 101 + i;
        if (this.lock > 0 && !mine && Math.abs(v.x - this.rx) < this.lock + 60 && Math.abs(v.y - this.ry) < this.lock + 22) continue;
        if (mine) v.y = Math.min(v.y, this.ry - this.lock - 4);
        if (this.bannerT > 0.2 && v.y < this.h * 0.36) continue;
        const tag = this.names[n++];
        if (tag.i !== i) {
          tag.i = i;
          say(tag.t, q.who.name);
          tag.e.style.setProperty('--c', q.who.tag);
        }
        const k = clamp(1.05 - d / 300, 0.6, 1);
        // Two in a line would print over each other: the further one steps up.
        if (Math.abs(v.x - lx) < 92 && v.y > ly - 27) v.y = ly - 27;
        lx = v.x;
        ly = v.y;
        this.put(tag.e, v.x, v.y, k);
        tag.e.style.opacity = String(clamp((230 - d) / 60, 0, 1) * clamp((d - 14) / 10, 0, 1) * (q.state === 'spin' ? 0.4 : 0.92));
        show(tag.e, true);
      }
    for (; n < TAGS; n++) {
      show(this.names[n].e, false);
      this.names[n].e.style.opacity = '0';
    }
  }

  /** Names over the ghosts in front, and a word when you go by one. */
  private company(run: Run, chasers: readonly Chaser[], project: (p: THREE.Vector3) => boolean, at: (s: number, x: number, y: number, o: THREE.Vector3) => THREE.Vector3) {
    let n = 0;
    const put = this.placed;
    for (const c of chasers) {
      if (!c.at) continue;
      const d = c.at[0] - run.s;
      if (c.ahead && d < -4) {
        c.ahead = false;
        if (run.state === 'go' && run.clock > 2) this.say(c.mine ? 'PAST YOUR BEST' : `PAST ${c.name}`, 'good');
      } else if (!c.ahead && d > 8) c.ahead = true;
      if (d < 14 || d > 420 || n >= TAGS || run.state === 'finish') continue;
      const v = at(c.at[0], c.at[1], c.at[2] + 2.6 + d * 0.012, this.v);
      if (!project(v)) continue;
      const tag = this.names[n++];
      tag.i = -2;
      say(tag.t, c.name);
      tag.e.style.setProperty('--c', c.color);
      // Names never print over each other: this one steps up until it's clear.
      for (let i = 0; i < n - 1; i++) if (Math.abs(v.x - put[i * 2]) < 96 && Math.abs(v.y - put[i * 2 + 1]) < 26) {
        v.y = put[i * 2 + 1] - 26;
        i = -1;
      }
      put[n * 2 - 2] = v.x;
      put[n * 2 - 1] = v.y;
      this.put(tag.e, v.x, v.y, clamp(1.05 - d / 500, 0.6, 1));
      // Whoever you're aiming at comes first.
      const aim = this.lock > 0 && Math.abs(v.x - this.rx) < this.lock + 40 && Math.abs(v.y - this.ry) < this.lock + 16 ? 0.25 : 0.92;
      tag.e.style.opacity = String(clamp((420 - d) / 80, 0, 1) * clamp((d - 14) / 10, 0, 1) * aim);
      show(tag.e, true);
    }
    for (; n < TAGS; n++) {
      show(this.names[n].e, false);
      this.names[n].e.style.opacity = '0';
    }
  }

  /** "HOP", "DIVE" and the like, when a villain's attack needs it. */
  /** Say what's coming (the road signs' setting). */
  signs = true;
  private gap: Gap = { x: 0, w: 0 };
  private hazard(run: Run): [string, string, string] | null {
    const g = GLYPH[this.controls.device];
    if (run.state !== 'go' || run.overT > 0) return null;
    if (run.flipT > 0.3) return ['flip', 'GRAVITY INVERTED', 'STEER BY THE SCREEN'];
    // A set piece tells you which way out, when you need it.
    const q = run.scene;
    if (q && q.t > -0.4)
      for (let i = run.cursor; i < q.i1; i++) {
        const it = run.items[i];
        const d = it.s - run.s;
        if (d < 5 || run.gone[i] === 1) continue;
        if (d > run.v * 1.15) break;
        if (it.kind === 'low') return ['hop', 'HOP', g.hop];
        if (it.kind === 'beam') return ['dive', 'DIVE', g.dive];
        if (it.kind === 'pillar' && Math.abs(it.x) > 3) {
          if (run.items[i + 1]?.s === it.s) return ['gap', 'THE GAP', '▶ ◀'];
          return it.x > 0 ? ['l', 'GO LEFT', '◀◀'] : ['r', 'GO RIGHT', '▶▶'];
        }
      }
    // Everything else on the road, with about a second to do it in: which move, and which way round a wall. (Set pieces,
    // above, and villains, below, always say; this goes with the road signs, once a first run's own lessons are over.)
    if (this.signs && !(run.tutorial && run.s < TUTORIAL.end))
      for (let i = run.cursor; i < run.items.length; i++) {
        const it = run.items[i];
        const d = it.s - run.s;
        if (d < 5 || run.gone[i]) continue;
        if (d > run.v * SAY.ahead) break;
        const over = Math.abs(it.x - run.x) < it.w + 1.8;
        // Already doing it: nothing to say.
        if (it.kind === 'low' && over && !run.air) return ['hop', 'HOP', g.hop];
        if (it.kind === 'beam' && over && !run.diving) return ['dive', 'DIVE', g.dive];
        if ((it.kind === 'pillar' || it.kind === 'laser') && over && gapAt(run, i, 0, run.x, 0, this.gap)) {
          const to = Math.min(this.gap.x + this.gap.w, Math.max(this.gap.x - this.gap.w, run.x));
          if (Math.abs(to - run.x) > 1) return to < run.x ? ['l', 'GO LEFT', '◀◀'] : ['r', 'GO RIGHT', '▶▶'];
        }
      }
    for (const b of run.bodies) {
      if (!b.alive || b.passed) continue;
      const near = b.s - run.s;
      if (near < 4) continue;
      if (b.kind === 'shock') return ['hop', 'HOP', g.hop];
      if (b.kind === 'sweep') return ['dive', 'DIVE', g.dive];
    }
    for (const z of run.zones) {
      if (!z.alive || z.t > z.warn) continue;
      if (z.kind === 'half') return z.x0 < 0 ? ['r', 'GO RIGHT', '▶▶'] : ['l', 'GO LEFT', '◀◀'];
    }
    return null;
  }

  private lessons(run: Run) {
    let on = -1;
    for (let i = 0; i < LESSONS.length; i++) {
      const l = LESSONS[i];
      if (this.learned.has(i)) continue;
      if (run.s > l.until) {
        this.learned.add(i);
        continue;
      }
      if (run.s >= l.at) {
        if (l.done(run)) this.learned.add(i);
        else on = i;
        break;
      }
    }
    if (on === this.lesson) return;
    this.lesson = on;
    if (on >= 0) {
      const l = LESSONS[on];
      const keys = el('div', 'cx-keys');
      for (const k of GLYPH[this.controls.device][l.act].split('  ')) keys.append(el('kbd', '', k));
      this.teach.classList.remove('tip');
      this.teach.replaceChildren(keys, el('b', '', l.act === 'fire' && this.controls.device === 'touch' ? 'LINE THEM UP' : l.text));
      void this.teach.offsetWidth;
    }
    show(this.teach, on >= 0);
  }
}
