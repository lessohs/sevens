// What's drawn over the fight, and no more than you need to play it: health, rounds won, the clock, rage, and your own four abilities.
// Everything sits at the edges. The only words are the round calls, small, up under the clock.

import type { Device } from './input.ts';
import { PAINT } from './ink.ts';
import { POWERS } from './powers.ts';
import { BIOS, type FighterId, STATS } from './roster.ts';
import { type Ev, type State, SUPER } from './sim.ts';
import { WINNER } from './world.ts';

/** Makes an element. Text always goes in as text, never as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
export function button(text: string, on: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', `mr-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', on);
  return b;
}

/** What each action is called on what you're holding. */
export const LABEL: Record<Device, Record<string, string>> = {
  keys: { light: 'M1', heavy: 'M2', kick: 'F', throw: 'E', guard: 'Shift', special: 'R', super: 'X', dash: 'Q', duck: 'C', jump: 'Space', look: 'the mouse', F: 'W', B: 'S', L: 'A', R: 'D', fwd: 'W', back: 'S', p1: '1', p2: '2', p3: '3', p4: '4' },
  pad: { light: 'X', heavy: 'Y', kick: 'B', throw: 'RB', guard: 'LT', special: 'RT', super: 'R3', dash: 'L3', duck: 'LB', jump: 'A', look: 'the right stick', F: 'Stick up', B: 'Stick down', L: 'Stick left', R: 'Stick right', fwd: 'the left stick', back: 'the stick down', p1: '▲', p2: '▶', p3: '▼', p4: '◀' },
};

const art = import.meta.glob<string>('./assets/art/*.webp', { query: '?url', import: 'default', eager: true });
/** A cut-out picture of a fighter: their face, or all of them mid-move, seen from the left or right side of the screen. */
export const picture = (id: FighterId, kind: 'face' | 'full', side: 'l' | 'r'): string => art[`./assets/art/${id}_${kind}_${side}.webp`] ?? '';
/** Gives an element a fighter's colours to paint with. */
export function paint<T extends HTMLElement>(e: T, id: FighterId): T {
  ['--c', '--d', '--k'].forEach((k, i) => e.style.setProperty(k, `#${PAINT[id][i].toString(16).padStart(6, '0')}`));
  return e;
}

/** One ability's picture. */
export function icon(id: FighterId, n: number): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', POWERS[id][n].icon);
  s.append(p);
  return s;
}

interface Slot { root: HTMLElement; fill: HTMLElement; left: HTMLElement; was: string; ready: boolean }
interface Side { root: HTMLElement; bar: HTMLElement; ghost: HTMLElement; meter: HTMLElement; meterBox: HTMLElement; pips: HTMLElement; name: HTMLElement; shown: number; ghostAt: number; wait: number }

export class Hud {
  readonly root = h('div', 'mr-hud');
  private sides: [Side, Side];
  private powers = h('div', 'mr-pow');
  private slots: Slot[] = [];
  private clock = h('div', 'mr-clock', '90');
  private big = h('div', 'mr-big');
  private sub = h('div', 'mr-sub');
  private prompt = h('div', 'mr-prompt');
  private net = h('div', 'mr-net');
  private words = h('div', 'mr-center', this.big, this.sub);
  private closeup = 0;
  private koed = 0;
  private bigT = 0;
  private device: Device = 'keys';
  /** The mouse hasn't been handed over yet, so looking around stops at the edge of the screen. */
  loose = false;

  constructor() {
    const side = (k: string): Side => {
      const bar = h('i', 'mr-hp'), ghost = h('i', 'mr-ghost'), meter = h('i'), meterBox = h('div', `mr-meter ${k}`, meter), pips = h('div', 'mr-pips'), name = h('div', 'mr-name');
      const root = h('div', `mr-side ${k}`, h('div', 'mr-bar', ghost, bar), h('div', 'mr-row', name, pips));
      return { root, bar, ghost, meter, meterBox, pips, name, shown: 1, ghostAt: 1, wait: 0 };
    };
    this.sides = [side('left'), side('right')];
    this.big.setAttribute('aria-live', 'polite');
    this.root.append(h('div', 'mr-top', this.sides[0].root, this.clock, this.sides[1].root), this.sides[0].meterBox, this.sides[1].meterBox, this.powers, this.words, this.prompt, this.net);
  }

  setDevice(d: Device) { this.device = d; this.slots.forEach((s, n) => { s.root.dataset.key = LABEL[d][`p${n + 1}`]; }); }
  /** Asked for an ability that isn't ready. */
  deny(n: number) { const r = this.slots[n]?.root; if (!r) return; r.classList.remove('no'); void r.offsetWidth; r.classList.add('no'); }

  begin(ids: [FighterId, FighterId], names: [string, string], me: number) {
    // You're always on the left.
    const order = me === 1 ? [1, 0] : [0, 1];
    order.forEach((p, i) => { const s = this.sides[i]; s.name.textContent = names[p]; for (const e of [s.root, s.meterBox]) paint(e, ids[p]); s.shown = s.ghostAt = 1; });
    const id = ids[order[0]];
    this.slots = POWERS[id].map((_, n) => { const fill = h('i'), left = h('b'), root = h('div', 'mr-slot', fill, icon(id, n), left); return { root, fill, left, was: '', ready: true }; });
    paint(this.powers, id).replaceChildren(...this.slots.map((x) => x.root));
    this.setDevice(this.device);
    this.say(''); this.prompt.textContent = '';
  }

  /** `low`: down by the abilities, for when there may be a face right in front of you. */
  say(text: string, sub = '', secs = 1.2, low = false) {
    this.big.textContent = text; this.sub.textContent = sub;
    this.words.classList.toggle('on', !!text); if (text) this.words.classList.toggle('low', low);
    this.bigT = secs;
  }
  notice(t: string) { if (this.net.textContent !== t) this.net.textContent = t; }

  event(e: Ev, s: State, me: number) {
    if (s.need > 5 && (e.k === 'round' || e.k === 'fight')) return; // training
    const mine = e.who === me || me < 0;
    if (e.k === 'round') this.say(s.p.every((p) => p.wins === s.need - 1) ? 'Final round' : `Round ${e.n}`, '', 1.1);
    if (e.k === 'fight') this.say('Fight', '', 0.6);
    if (e.k === 'super') this.closeup = 0.8;
    if (e.k === 'finish' && mine) this.say('Finish it', 'or show mercy: hold still', 2, true);
    if (e.k === 'ko' || e.k === 'finished') { this.say(''); this.koed = 1; }
    if (e.k === 'mercy') this.say('Mercy', '', 2, true);
    if (e.k === 'time') this.say('Time', e.who < 0 ? 'Dead even' : `${BIOS[s.p[e.who].id].alias} takes it`, 1.8);
  }

  update(s: State, me: number, dt: number) {
    // The blow gets a moment to itself before the word comes up.
    if (s.phase !== 'ko') this.koed = 0;
    else if (this.koed === 1 && !s.stop) { this.koed = 2; this.say('K.O.', '', 1.1); }
    else if (this.koed === 2 && s.t > WINNER + 8 && s.winner >= 0) { this.koed = 3; const w = s.p[s.winner]; this.say(BIOS[w.id].alias, w.wins >= s.need ? 'wins the fight' : `takes round ${s.round}`, 1.5, true); }
    const order = me === 1 ? [1, 0] : [0, 1];
    order.forEach((p, i) => {
      const P = s.p[p], S = this.sides[i], v = P.hp / STATS[P.id].hp;
      if (v < S.shown - 0.0005) {
        S.wait = 0.45;
      }
      S.shown = v;
      S.wait -= dt;
      // The pale bar shows what the last combo cost.
      if (S.ghostAt < v) S.ghostAt = v; else if (S.wait <= 0 && (P.combo === 0 || s.phase !== 'fight')) S.ghostAt = Math.max(v, S.ghostAt - dt * 0.7);
      S.bar.style.transform = `scaleX(${v})`; S.ghost.style.transform = `scaleX(${S.ghostAt})`;
      S.root.classList.toggle('low', v < 0.25 && v > 0);
      S.meter.style.transform = `scaleX(${P.meter / SUPER})`;
      S.meterBox.classList.toggle('half', P.meter >= 50); S.meterBox.classList.toggle('full', P.meter >= SUPER);
      const pips = s.need > 5 ? '' : '●'.repeat(P.wins) + '○'.repeat(Math.max(0, s.need - P.wins));
      if (S.pips.textContent !== pips) S.pips.textContent = pips;
      if (!i) this.slots.forEach((x, n) => {
        const w = POWERS[P.id][n], cd = P.cd[n], on = w.kind === 'arm' ? P.arm : w.kind === 'steel' ? P.steel : w.kind === 'fast' ? P.fast : w.kind === 'mark' ? s.p[1 - p].mark : 0, ready = !cd && !P.dark;
        x.fill.style.transform = `scaleY(${on ? on / w.n : cd / w.cd})`;
        const t = on ? (w.kind === 'mark' && s.p[1 - p].cuts ? String(s.p[1 - p].cuts) : '') : !cd ? '' : String(Math.ceil(cd / 60));
        if (x.was !== t) { x.was = t; x.left.textContent = t; }
        x.root.classList.toggle('on', on > 0); x.root.classList.toggle('cut', P.dark > 0);
        if (ready !== x.ready) { x.ready = ready; x.root.classList.toggle('wait', !ready); }
      });
    });
    const c = s.need > 5 ? '∞' : String(Math.max(0, Math.ceil(s.clock / 60)));
    if (this.clock.textContent !== c) { this.clock.textContent = c; this.clock.classList.toggle('late', s.clock < 600 && s.phase === 'fight'); }
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.words.classList.remove('on');
    // Browsers only hand over the mouse after a click: nobody could guess that.
    const hint = this.loose && this.device === 'keys' ? 'Click to look around' : '';
    if (this.prompt.textContent !== hint) this.prompt.textContent = hint;
    this.closeup = Math.max(0, this.closeup - dt);
    this.root.classList.toggle('film', this.closeup > 0 || s.phase === 'intro' || s.phase === 'over' || (s.phase === 'ko' && (s.how === 'ko' || s.how === 'finish')));
  }
}
