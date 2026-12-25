// What's drawn over the fight: health, rage, the clock, combo counts and big words.

import type { Device } from './input.ts';
import { POWERS } from './powers.ts';
import { BIOS, type FighterId, STATS } from './roster.ts';
import { type Ev, guarding, moveOf, type State, SUPER } from './sim.ts';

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

/** One ability's picture. */
export function icon(id: FighterId, n: number): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', POWERS[id][n].icon);
  s.append(p);
  return s;
}

interface Slot { root: HTMLElement; fill: HTMLElement; left: HTMLElement; was: string; ready: boolean }
interface Side { root: HTMLElement; bar: HTMLElement; ghost: HTMLElement; meter: HTMLElement; meterBox: HTMLElement; pips: HTMLElement; name: HTMLElement; powers: HTMLElement; slots: Slot[]; shown: number; ghostAt: number; wait: number }

export class Hud {
  readonly root = h('div', 'mr-hud');
  private sides: [Side, Side];
  private clock = h('div', 'mr-clock', '90');
  private round = h('div', 'mr-roundn');
  private big = h('div', 'mr-big');
  private sub = h('div', 'mr-sub');
  private combo = h('div', 'mr-combo');
  private comboN = h('b');
  private comboT = h('span');
  private calls = h('div', 'mr-calls');
  private prompt = h('div', 'mr-prompt');
  private net = h('div', 'mr-net');
  /** Where your guard is aimed. */
  private aim = h('div', 'mr-aim', h('i', 'high'), h('i', 'left'), h('i', 'right'), h('i', 'low'));
  private bigT = 0;
  private comboT0 = 0;
  private device: Device = 'keys';
  /** The mouse hasn't been handed over yet, so looking around stops at the edge of the screen. */
  loose = false;

  constructor() {
    const side = (k: string): Side => {
      const bar = h('i', 'mr-hp'), ghost = h('i', 'mr-ghost'), meter = h('i'), meterBox = h('div', 'mr-meter', meter, h('span', '', 'RAGE')), pips = h('div', 'mr-pips'), name = h('div', 'mr-name'), powers = h('div', `mr-pow ${k}`);
      const root = h('div', `mr-side ${k}`, h('div', 'mr-row', name, pips), h('div', 'mr-bar', ghost, bar));
      return { root, bar, ghost, meter, meterBox, pips, name, powers, slots: [], shown: 1, ghostAt: 1, wait: 0 };
    };
    this.sides = [side('left'), side('right')];
    this.combo.append(this.comboN, this.comboT);
    this.big.setAttribute('aria-live', 'polite');
    this.root.append(h('div', 'mr-top', this.sides[0].root, h('div', 'mr-mid', this.clock, this.round), this.sides[1].root), this.sides[0].meterBox, this.sides[1].meterBox, this.combo, this.calls, h('div', 'mr-center', this.big, this.sub), this.prompt, this.net, this.aim);
    this.root.append(this.sides[0].powers); this.sides[1].root.append(this.sides[1].powers);
    this.sides[0].meterBox.classList.add('left'); this.sides[1].meterBox.classList.add('right');
  }

  setDevice(d: Device) { this.device = d; this.sides[0].slots.forEach((s, n) => { s.root.dataset.key = LABEL[d][`p${n + 1}`]; }); }
  /** Asked for an ability that isn't ready. */
  deny(n: number) { const r = this.sides[0].slots[n]?.root; if (!r) return; r.classList.remove('no'); void r.offsetWidth; r.classList.add('no'); }

  begin(ids: [FighterId, FighterId], names: [string, string], me: number) {
    // You're always on the left.
    const order = me === 1 ? [1, 0] : [0, 1];
    order.forEach((p, i) => { const s = this.sides[i]; s.name.textContent = names[p]; s.root.style.setProperty('--c', BIOS[ids[p]].color); s.meterBox.style.setProperty('--c', BIOS[ids[p]].color); s.shown = s.ghostAt = 1; s.powers.style.setProperty('--c', BIOS[ids[p]].color);
      s.slots = POWERS[ids[p]].map((_, n) => { const fill = h('i'), left = h('b'), root = h('div', 'mr-slot', fill, icon(ids[p], n), left); return { root, fill, left, was: '', ready: true }; });
      s.powers.replaceChildren(...s.slots.map((x) => x.root)); });
    this.setDevice(this.device);
    this.calls.replaceChildren(); this.say(''); this.prompt.textContent = ''; this.combo.classList.remove('on');
  }

  say(text: string, sub = '', secs = 1.2, cls = '') {
    this.big.textContent = text; this.sub.textContent = sub;
    this.big.className = `mr-big ${cls}`;
    // Results go low on the screen, so they don't cover a face.
    this.big.parentElement!.classList.toggle('low', cls === 'blood' || cls === 'calm' || cls === 'super');
    void this.big.offsetWidth;
    if (text) this.big.classList.add('on');
    this.bigT = secs;
  }
  call(text: string, cls = '') {
    // The same call twice running just starts again.
    const was = this.calls.lastElementChild;
    if (was?.textContent === text) was.remove();
    const e = h('div', `mr-call ${cls}`, text);
    this.calls.append(e);
    while (this.calls.children.length > 3) this.calls.firstChild!.remove();
    e.addEventListener('animationend', () => e.remove());
  }
  notice(t: string) { if (this.net.textContent !== t) this.net.textContent = t; }

  event(e: Ev, s: State, me: number) {
    if (s.need > 5 && (e.k === 'round' || e.k === 'fight')) return; // training
    const mine = e.who === me || me < 0;
    if (e.k === 'round') { const last = s.p[0].wins === s.need - 1 && s.p[1].wins === s.need - 1; this.say(last ? 'Final round' : `Round ${e.n}`, '', 1.1); }
    if (e.k === 'fight') this.say('Fight', '', 0.5, 'hot');
    if (e.k === 'parry') this.call(e.n ? 'Turned' : 'Parry', mine ? 'good' : 'bad');
    if (e.k === 'counter') this.call('Counter hit', mine ? 'good' : 'bad');
    if (e.k === 'tech') this.call('Throw escaped', mine ? 'good' : 'bad');
    if (e.k === 'block' && e.n) this.call('Solid block', e.who === me ? 'bad' : 'good');
    if (e.k === 'break') this.call('Breaker', mine ? 'good' : 'bad');
    if (e.k === 'armor') this.call(mine ? 'They shrug it off' : 'You shrug it off', mine ? 'bad' : 'good');
    if ((e.k === 'hit' || e.k === 'counter' || e.k === 'slam') && (e.n ?? 0) >= 2) {
      this.combo.className = `mr-combo on ${mine ? 'good' : 'bad'}`;
      this.comboN.textContent = String(e.n);
      this.comboT.textContent = `hits  ${s.p[1 - e.who].cdmg} damage`;
      this.comboN.style.animation = 'none'; void this.comboN.offsetWidth; this.comboN.style.animation = '';
      this.comboT0 = 1.3;
    }
    if (e.k === 'cast') this.call(POWERS[s.p[e.who].id][+e.mv![1] - 1].name, mine ? '' : 'bad');
    if (e.k === 'burst') this.call(`${e.n} ${e.n === 1 ? 'name' : 'names'} called`, mine ? 'good' : 'bad');
    if (e.k === 'super') this.say(moveOf(s.p[e.who].id, 'sup').name, '', 1, 'super');
    if (e.k === 'finish') { const loser = BIOS[s.p[1 - e.who].id].alias; if (mine) this.say('Finish it', 'or show mercy: hold still', 1.5, 'blood'); else this.say('Out on your feet', `${loser} can’t lift a hand`, 1.5, 'blood'); }
    if (e.k === 'ko') this.say('Knockout', '', 1.05, 'blood');
    if (e.k === 'finished') this.say('No mercy', '', 2.2, 'blood');
    if (e.k === 'mercy') this.say('Mercy', '', 2.2, 'calm');
    if (e.k === 'time') this.say('Time', e.who < 0 ? 'Dead even' : `${BIOS[s.p[e.who].id].alias} takes it`, 1.8);
  }

  update(s: State, me: number, dt: number) {
    const order = me === 1 ? [1, 0] : [0, 1];
    order.forEach((p, i) => {
      const P = s.p[p], S = this.sides[i], v = P.hp / STATS[P.id].hp;
      if (v < S.shown - 0.0005) S.wait = 0.45;
      S.shown = v;
      S.wait -= dt;
      // The pale bar shows what the last combo cost.
      if (S.ghostAt < v) S.ghostAt = v; else if (S.wait <= 0 && (P.combo === 0 || s.phase !== 'fight')) S.ghostAt = Math.max(v, S.ghostAt - dt * 0.7);
      S.bar.style.transform = `scaleX(${v})`; S.ghost.style.transform = `scaleX(${S.ghostAt})`;
      S.root.classList.toggle('low', v < 0.25 && v > 0);
      S.meter.style.transform = `scaleX(${P.meter / SUPER})`;
      S.meterBox.classList.toggle('half', P.meter >= 50); S.meterBox.classList.toggle('full', P.meter >= SUPER);
      S.slots.forEach((x, n) => {
        const w = POWERS[P.id][n], cd = P.cd[n], on = w.kind === 'arm' ? P.arm : w.kind === 'steel' ? P.steel : w.kind === 'fast' ? P.fast : w.kind === 'mark' ? s.p[1 - p].mark : 0, ready = !cd && !P.dark;
        x.fill.style.transform = `scaleY(${on ? on / w.n : cd / w.cd})`;
        const t = on ? (w.kind === 'mark' && s.p[1 - p].cuts ? String(s.p[1 - p].cuts) : '') : !cd ? '' : String(Math.ceil(cd / 60));
        if (x.was !== t) { x.was = t; x.left.textContent = t; }
        x.root.classList.toggle('on', on > 0); x.root.classList.toggle('cut', P.dark > 0);
        if (ready !== x.ready) { x.ready = ready; x.root.classList.toggle('wait', !ready); }
      });
      const pips = s.need > 5 ? '' : '●'.repeat(P.wins) + '○'.repeat(Math.max(0, s.need - P.wins));
      if (S.pips.textContent !== pips) S.pips.textContent = pips;
    });
    const c = s.need > 5 ? '∞' : String(Math.max(0, Math.ceil(s.clock / 60)));
    if (this.clock.textContent !== c) { this.clock.textContent = c; this.clock.classList.toggle('late', s.clock < 600 && s.phase === 'fight'); }
    const r = s.need > 5 ? '' : `Round ${s.round}`;
    if (this.round.textContent !== r) this.round.textContent = r;
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) { this.big.classList.remove('on'); this.sub.textContent = ''; }
    if (this.comboT0 > 0 && (this.comboT0 -= dt) <= 0) this.combo.classList.remove('on');
    // One hint at a time, only when it matters.
    const p = me >= 0 ? s.p[me] : null, L = LABEL[this.device];
    let hint = this.loose && this.device === 'keys' ? 'Click to look around' : '';
    if (p && s.phase === 'fight') {
      if (p.st === 'thrown' && p.t < 11) hint = `${L.throw}: break free`;
      else if ((p.st === 'hit' || p.st === 'stagger') && p.combo >= 2 && p.meter >= 50) hint = `${L.guard}: breaker`;
      else if (p.dark) hint = 'No picture. Listen, and keep your guard up';
      else if (s.p[1 - me].st === 'cast' && p.slow) hint = `${L.dash}: break away`;
      else if (p.meter >= SUPER && p.st === 'free') hint = `${L.super}: ${moveOf(p.id, 'sup').name}`;
    }
    if (this.prompt.textContent !== hint) this.prompt.textContent = hint;
    const way = p && (p.st === 'blk' || p.st === 'bstun') ? guarding(p, p.prev) : '';
    if (this.aim.dataset.at !== way) this.aim.dataset.at = way;
    this.root.classList.toggle('film', s.phase === 'intro' || s.phase === 'over');
  }
}
