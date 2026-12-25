// What's drawn over the fight: health, rage, the clock, combo counts, big words, and the phone's buttons.

import type { Device } from './input.ts';
import { BIOS, type FighterId, STATS } from './roster.ts';
import { B, type Ev, moveOf, type State, SUPER } from './sim.ts';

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
  keys: { light: 'J', heavy: 'K', kick: 'F', throw: 'E', guard: 'Q', special: 'R', super: 'X', dash: 'Space', duck: 'C', F: 'W', B: 'S', L: 'A', R: 'D', fwd: 'W', back: 'S' },
  pad: { light: 'X', heavy: 'Y', kick: 'A', throw: 'B', guard: 'LT', special: 'RB', super: 'RT', dash: 'L3', duck: 'LB', F: 'Up', B: 'Down', L: 'Left', R: 'Right', fwd: 'the left stick', back: 'the stick down' },
  touch: { light: 'Jab', heavy: 'Heavy', kick: 'Kick', throw: 'Throw', guard: 'Guard', special: 'Special', super: 'Rage', dash: 'Flick the stick twice', duck: 'Duck', F: 'Up', B: 'Down', L: 'Left', R: 'Right', fwd: 'the stick', back: 'the stick down' },
};

interface Side { root: HTMLElement; bar: HTMLElement; ghost: HTMLElement; meter: HTMLElement; meterBox: HTMLElement; pips: HTMLElement; name: HTMLElement; shown: number; ghostAt: number; wait: number }

export class Hud {
  readonly root = h('div', 'mr-hud');
  readonly touch: HTMLElement;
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
  private bigT = 0;
  private comboT0 = 0;
  private device: Device = 'keys';

  constructor() {
    const side = (k: string): Side => {
      const bar = h('i', 'mr-hp'), ghost = h('i', 'mr-ghost'), meter = h('i'), meterBox = h('div', 'mr-meter', meter, h('span', '', 'RAGE')), pips = h('div', 'mr-pips'), name = h('div', 'mr-name');
      const root = h('div', `mr-side ${k}`, h('div', 'mr-row', name, pips), h('div', 'mr-bar', ghost, bar));
      return { root, bar, ghost, meter, meterBox, pips, name, shown: 1, ghostAt: 1, wait: 0 };
    };
    this.sides = [side('left'), side('right')];
    this.combo.append(this.comboN, this.comboT);
    this.big.setAttribute('aria-live', 'polite');
    this.touch = this.makeTouch();
    this.root.append(h('div', 'mr-top', this.sides[0].root, h('div', 'mr-mid', this.clock, this.round), this.sides[1].root), this.sides[0].meterBox, this.sides[1].meterBox, this.combo, this.calls, h('div', 'mr-center', this.big, this.sub), this.prompt, this.net, this.touch);
    this.sides[0].meterBox.classList.add('left'); this.sides[1].meterBox.classList.add('right');
  }

  private makeTouch() {
    const b = (k: 'light' | 'heavy' | 'kick' | 'throw' | 'guard' | 'special' | 'super' | 'duck') => { const e = h('div', `mr-tb ${k}`, LABEL.touch[k]); e.dataset.b = String(B[k]); e.setAttribute('role', 'button'); return e; };
    return h('div', 'mr-touch', h('div', 'mr-stick', h('div', 'mr-knob')), h('div', 'mr-tbs', b('guard'), b('light'), b('heavy'), b('kick'), b('throw'), b('special'), b('super'), b('duck')));
  }

  setDevice(d: Device) { this.device = d; this.root.classList.toggle('touching', d === 'touch'); }

  begin(ids: [FighterId, FighterId], names: [string, string], me: number) {
    // You're always on the left.
    const order = me === 1 ? [1, 0] : [0, 1];
    order.forEach((p, i) => { const s = this.sides[i]; s.name.textContent = names[p]; s.root.style.setProperty('--c', BIOS[ids[p]].color); s.meterBox.style.setProperty('--c', BIOS[ids[p]].color); s.shown = s.ghostAt = 1; });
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
    if (e.k === 'break') this.call('Breaker', mine ? 'good' : 'bad');
    if (e.k === 'armor') this.call(mine ? 'They shrug it off' : 'You shrug it off', mine ? 'bad' : 'good');
    if ((e.k === 'hit' || e.k === 'counter' || e.k === 'slam') && (e.n ?? 0) >= 2) {
      this.combo.className = `mr-combo on ${mine ? 'good' : 'bad'}`;
      this.comboN.textContent = String(e.n);
      this.comboT.textContent = `hits  ${s.p[1 - e.who].cdmg} damage`;
      this.comboN.style.animation = 'none'; void this.comboN.offsetWidth; this.comboN.style.animation = '';
      this.comboT0 = 1.3;
    }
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
    let hint = '';
    if (p && s.phase === 'fight') {
      if (p.st === 'thrown' && p.t < 11) hint = `${L.throw}: break free`;
      else if ((p.st === 'hit' || p.st === 'stagger') && p.combo >= 2 && p.meter >= 50) hint = `${L.guard}: breaker`;
      else if (p.meter >= SUPER && p.st === 'free') hint = `${L.super}: ${moveOf(p.id, 'sup').name}`;
    }
    if (this.prompt.textContent !== hint) this.prompt.textContent = hint;
    this.root.classList.toggle('film', s.phase === 'intro' || s.phase === 'over');
  }
}
