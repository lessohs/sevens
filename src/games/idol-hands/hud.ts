// Everything drawn over the picture while you run: score, the ZOOMIES bar, the relic in your pocket, names and speech
// bubbles over friends, and the big words in the middle. Names only ever go in as text.

import type { Goal } from './core/goals.ts';
import type { Relic } from './core/course.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export const RELIC_NAMES: Record<Relic, [string, string]> = {
  magnet: ['MAGNET', 'coins come to you'],
  sheet: ['BEDSHEET', 'you’re a ghost: nothing touches you'],
  chicken: ['CHICKEN', 'it can carry you, somehow'],
  shroom: ['BIG SHROOM', 'smash through everything'],
  banana: ['BANANA', 'the hands (or a friend) will slip'],
  jackpot: ['JACKPOT', '+50 coins'],
};

export interface Tag {
  x: number;
  y: number;
  far: number;
  /** 0..1 for the idol's heat; -1 if they aren't holding it. */
  heat: number;
  state: 'run' | 'lost' | 'ghost';
}
interface Label {
  box: HTMLElement;
  name: HTMLElement;
  talk: HTMLElement;
  heat: HTMLElement;
  until: number;
}

export class Hud {
  readonly root = el('div', 'ih-hud');
  private score = el('b', 'ih-score', '0');
  private mult = el('span', 'ih-mult', '×10');
  private coins = el('b', '', '0');
  private metres = el('span', 'ih-metres', '0 m');
  private bar = el('i');
  private zoom = el('div', 'ih-zoom');
  private relic = el('div', 'ih-relic');
  private relicName = el('b');
  private relicWhat = el('small');
  private relicBar = el('i');
  private big = el('div', 'ih-big');
  private hint = el('div', 'ih-hint');
  private act = el('div', 'ih-act');
  private goals = el('div', 'ih-goals');
  private crew = el('div', 'ih-crew');
  private tags = el('div', 'ih-tags');
  private labels = new Map<number, Label>();
  private bigUntil = 0;
  private now = 0;
  private text = new Map<HTMLElement, string>();

  constructor() {
    const top = el('div', 'ih-top');
    const line = el('div', 'ih-line');
    line.append(this.score, this.mult);
    const under = el('div', 'ih-under');
    const c = el('span', 'ih-coins');
    c.append(el('i', 'ih-coin'), this.coins);
    under.append(c, this.metres);
    top.append(line, under);
    const z = el('div', 'ih-bar');
    z.append(this.bar);
    this.zoom.append(z, el('span', '', 'ZOOMIES'), el('kbd', '', 'Shift'));
    const rt = el('div');
    rt.append(this.relicName, this.relicWhat);
    const rb = el('div', 'ih-bar');
    rb.append(this.relicBar);
    this.relic.append(el('kbd', '', 'Q'), rt, rb);
    this.big.setAttribute('role', 'status');
    this.root.append(this.tags, top, this.goals, this.crew, this.zoom, this.relic, this.big, this.hint, this.act);
  }

  private set(e: HTMLElement, s: string) {
    if (this.text.get(e) === s) return;
    this.text.set(e, s);
    e.textContent = s;
  }

  numbers(score: number, mult: number, coins: number, metres: number, meter: number, boosting: number) {
    this.set(this.score, Math.floor(score).toLocaleString('en'));
    this.set(this.mult, '×' + mult);
    this.set(this.coins, String(coins));
    this.set(this.metres, Math.floor(metres).toLocaleString('en') + ' m');
    this.bar.style.transform = `scaleX(${(boosting > 0 ? boosting : meter).toFixed(3)})`;
    this.zoom.classList.toggle('full', meter >= 1 && boosting <= 0);
    this.zoom.classList.toggle('on', boosting > 0);
  }

  pocket(item: Relic | null, running: Relic | null, left: number) {
    const k = running ?? item;
    this.relic.classList.toggle('show', !!k);
    this.relic.classList.toggle('on', !!running);
    if (!k) return;
    this.set(this.relicName, RELIC_NAMES[k][0]);
    this.set(this.relicWhat, RELIC_NAMES[k][1]);
    this.relicBar.style.transform = `scaleX(${running ? left.toFixed(3) : 0})`;
  }

  say(text: string, cls = '', secs = 1.4) {
    this.big.className = 'ih-big ' + cls;
    this.big.textContent = text;
    void this.big.offsetWidth;
    this.big.classList.add('pop');
    this.bigUntil = this.now + secs;
  }

  /** A key and what it does, near the bottom. Null clears it. */
  tip(key: string | null, text = '') {
    this.hint.classList.toggle('show', key !== null);
    if (key === null) return;
    const s = key + '|' + text;
    if (this.text.get(this.hint) === s) return;
    this.text.set(this.hint, s);
    this.hint.replaceChildren(...key.split('+').map((k) => el('kbd', '', k)), el('span', '', text));
  }

  /** The E prompt (save someone, pass the idol). */
  offer(text: string | null, hot = false) {
    this.act.classList.toggle('show', !!text);
    this.act.classList.toggle('hot', hot);
    if (!text || this.text.get(this.act) === text) return;
    this.text.set(this.act, text);
    this.act.replaceChildren(el('kbd', '', 'E'), el('span', '', text));
  }

  showGoals(list: { goal: Goal; at: number }[]) {
    this.goals.replaceChildren(
      ...list.map(({ goal, at }) => {
        const d = el('div', at >= 1 ? 'done' : '');
        const b = el('i');
        b.style.transform = `scaleX(${at.toFixed(2)})`;
        d.append(el('span', '', goal.text), b);
        return d;
      }),
    );
  }

  showCrew(list: { name: string; score: number; state: 'run' | 'lost' | 'ghost'; me: boolean; idol: boolean }[]) {
    const s = JSON.stringify(list);
    if (this.text.get(this.crew) === s) return;
    this.text.set(this.crew, s);
    this.crew.replaceChildren(
      ...list.map((p) => {
        const d = el('div', `${p.state}${p.me ? ' me' : ''}`);
        d.append(el('i', p.idol ? 'idol' : p.state), el('span', '', p.name), el('b', '', p.score.toLocaleString('en')));
        return d;
      }),
    );
  }

  private label(id: number, name: string): Label {
    let l = this.labels.get(id);
    if (!l) {
      l = { box: el('div', 'ih-tag'), name: el('span', 'ih-name'), talk: el('div', 'ih-talk'), heat: el('i', 'ih-heat'), until: 0 };
      l.box.append(l.talk, l.heat, l.name);
      this.tags.append(l.box);
      this.labels.set(id, l);
    }
    this.set(l.name, name);
    return l;
  }

  /** A friend's name over their head (yours is blank: only bubbles show). */
  tag(id: number, name: string, t: Tag | null) {
    const l = this.label(id, name);
    if (!t) {
      l.box.style.display = 'none';
      return;
    }
    const k = Math.max(0.55, Math.min(1.1, 11 / Math.max(6, t.far)));
    l.box.style.display = '';
    l.box.className = 'ih-tag ' + t.state;
    l.box.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(2)})`;
    l.heat.style.display = t.heat < 0 ? 'none' : '';
    if (t.heat >= 0) l.heat.style.setProperty('--h', t.heat.toFixed(2));
    l.talk.classList.toggle('show', this.now < l.until);
  }

  bubble(id: number, name: string, text: string, secs = 1.6) {
    const l = this.label(id, name);
    l.talk.textContent = text;
    l.until = this.now + secs;
  }

  drop(id: number) {
    this.labels.get(id)?.box.remove();
    this.labels.delete(id);
  }

  update(dt: number) {
    this.now += dt;
    if (this.bigUntil && this.now > this.bigUntil) {
      this.big.classList.remove('pop');
      this.bigUntil = 0;
    }
  }
}
