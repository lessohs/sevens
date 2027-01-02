// What's drawn over the flying: a canvas for things that live in the world (aim, names, arrows, where to shoot) and a
// few bits of page for words (the event, the standings, who shot whom). Names only ever go in as plain text.

import * as THREE from 'three';
import type { Core, How, News, Plane } from './core.ts';
import type { Look } from './flight.ts';
import { BOARD, DODGE, EVENTS, FLARE, GUN, HOOK, HP, LAPS, LIVES, mapOf, MODES, ranking, RESPAWN, ROCKET, safeSpots, stormRadius, type Pilot } from './rules.ts';
import { colourOf, inkOf, type Stage } from './stage.ts';
import { alive, targetAt } from './targets.ts';
import { stopwatch, type Run } from './trial.ts';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
const INK = '#1c1d24', CREAM = '#fff4dc', RED = '#ff4b36', GOLD = '#ffc21a', GREEN = '#46d17c';
const at = { x: 0, y: 0, z: 0 };

export function el(tag: string, cls = '', text = '', to?: Element): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  to?.append(e);
  return e;
}
/** 'W S' is two keys, 'Left click' is one thing, and 'Right click + F' is both at once. */
export const keysOf = (k: string) => (k.includes(' + ') ? k.split(' + ') : k.includes('click') ? [k] : k.split(' '));
/** A little plane, seen from above. */
export function planeIcon(colour: string, gone = false): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', gone ? 'df-life gone' : 'df-life');
  p.setAttribute('d', 'M12 1.5c1.1 0 1.8 1.6 1.9 4.2l.1 2.500 8.200 2.400c.8.200 1.100.8 1.100 1.700v1.400l-9.300-.5-.6 5.200 3 1.500v1.800L12 21l-4.400.7v-1.800l3-1.500-.6-5.200-9.300.5v-1.400c0-.9.300-1.500 1.100-1.700l8.200-2.400.1-2.500C10.200 3.100 10.900 1.500 12 1.500z');
  p.setAttribute('fill', gone ? 'none' : colour);
  p.setAttribute('stroke', gone ? colour : INK);
  p.setAttribute('stroke-width', '1.3');
  s.append(p);
  return s;
}
const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'));
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

const DOWN: Record<How, [string, string]> = {
  shot: ['shot down', 'You were shot down'],
  crash: ['flew into the scenery', 'You flew into the scenery'],
  splash: ['went for a swim', 'You went for a swim'],
  ram: ['got flattened', 'You got flattened'],
  storm: ['was eaten by the storm', 'The storm ate you'],
  rocket: ['caught a rocket', 'You caught a rocket'],
};

export class Hud {
  readonly root = el('div', 'df-hud');
  private canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private top = el('div', 'df-top');
  private title = el('div', 'df-event', '', this.top);
  private big = el('div', 'df-big', '', this.top);
  private sub = el('div', 'df-sub', '', this.top);
  private list = el('ol', 'df-list');
  private feed = el('div', 'df-feed');
  private mid = el('div', 'df-mid');
  private keys = el('div', 'df-keys');
  private board = el('div', 'df-board');
  private w = 1;
  private h = 1;
  private px = 1;
  private shown = '';
  private listKey = '';
  private boardKey = '';
  private keyKey = '';
  private count = 99;
  private hitAt = -9;
  private killAt = -9;
  private note: { text: string; sub: string; till: number; bad: boolean } | null = null;
  private score: { x: number; y: number; t: number; text: string }[] = [];
  private t = 0;

  constructor(parent: HTMLElement, private run: Run, private beep: (high: boolean) => void) {
    this.canvas.className = 'df-canvas';
    this.root.append(this.canvas, this.top, this.list, this.feed, this.mid, this.keys, this.board);
    parent.append(this.root);
  }

  size(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.px = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.px);
    this.canvas.height = Math.round(h * this.px);
  }

  // --- News -----------------------------------------------------------------------------------------------------

  heard(n: News, core: Core, stage: Stage) {
    const me = core.link.id;
    switch (n.k) {
      case 'match':
        this.feed.replaceChildren();
        this.note = null;
        this.listKey = this.boardKey = this.keyKey = '';
        this.count = 99;
        break;
      case 'hit':
        if (n.by === me && n.id !== me) this.hitAt = this.t;
        break;
      case 'down': {
        const p = core.pilot(n.id), by = core.pilot(n.by), last = core.event === 'fight' && (p?.lives ?? 1) <= (core.link.host ? 0 : 1);
        if (!p) break;
        const row = el('div', 'df-news');
        if (by) this.name(row, by);
        if (by) el('span', '', n.how === 'shot' ? ' shot down ' : n.how === 'rocket' ? ' blew up ' : n.how === 'ram' ? ' flattened ' : ' finished off ', row);
        this.name(row, p);
        if (!by) el('span', '', ` ${DOWN[n.how][0]}`, row);
        if (last) el('b', 'df-out', 'OUT', row);
        if (core.match.pilots.length > 1) this.feed.prepend(row);
        while (this.feed.childElementCount > 5) this.feed.lastElementChild!.remove();
        setTimeout(() => row.remove(), 6000);
        if (n.by === me) {
          this.killAt = this.t;
          this.say(`${p.name} is down`, core.event === 'fight' && last ? 'Out for good' : 'Free boost', 1.7, false);
        }
        if (n.id === me) {
          // The host has already taken the plane off; everyone else hears about it in a moment.
          const left = core.event === 'fight' && !core.link.host ? p.lives - 1 : p.lives;
          this.say(by ? `${by.name} got you` : DOWN[n.how][1], core.event !== 'fight' ? 'Back in a moment' : left > 0 ? `${left} plane${left > 1 ? 's' : ''} left` : 'That was your last plane', RESPAWN[core.event] - 0.2, true);
        }
        break;
      }
      case 'pop':
        if (n.by === me) {
          stage.project(n.p, at);
          if (at.z > 0) this.score.push({ x: at.x, y: at.y, t: this.t, text: core.trial ? { balloon: '−1 s', bullseye: '−2 s', goose: '' }[n.target.kind] : { balloon: '+1', bullseye: '+2', goose: '+5' }[n.target.kind] });
        }
        break;
      case 'missed':
        if (n.id === me) this.say('Missed a gate', 'Go through the rings in order', 1.8, true);
        break;
      case 'finish':
        if (n.id === me) this.say('Finished!', this.run.result ? stopwatch(this.run.result.time) : '', 2.4, false);
        break;
      case 'hook':
        if (n.to === me) this.say('Plunged!', 'Q or E to roll free', 1.6, true);
        break;
    }
  }

  private name(to: Element, p: Pilot) {
    const s = el('b', '', p.name, to);
    s.style.color = inkOf(p);
  }

  private say(text: string, sub: string, secs: number, bad: boolean) {
    this.note = { text, sub, till: this.t + secs, bad };
  }

  // --- Every frame ----------------------------------------------------------------------------------------------

  frame(dt: number, core: Core, stage: Stage, look: Look, view: { back: boolean; zoom: boolean }) {
    this.t += dt;
    const m = core.match, flying = m.phase === 'live' || m.phase === 'board', me = core.me, t = core.eventTime;
    const g = this.g;
    g.setTransform(this.px, 0, 0, this.px, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    this.root.classList.toggle('calm', m.phase === 'live' && t < 0);
    if (flying && t > -0.3) {
      this.world(core, stage, me && !me.dead ? me : null);
      if (me && !me.dead && m.phase === 'live') this.sight(core, stage, me, look, view.back, view.zoom);
    }
    if (m.phase === 'lobby' || (m.phase === 'live' && t < -4)) this.names(core, stage);
    this.header(core, me);
    this.standings(core);
    this.centre(core, me);
    this.results(core);
    this.hints(core, me);
  }

  private text(s: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign = 'center', font = 'Barlow') {
    const g = this.g;
    g.font = `700 ${size}px "${font}", system-ui, sans-serif`;
    g.textAlign = align;
    g.lineWidth = size * 0.26;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,20,28,.72)';
    g.strokeText(s, x, y);
    g.fillStyle = colour;
    g.fillText(s, x, y);
  }

  /** Who's who, over their heads, while everyone's standing about. */
  private names(core: Core, stage: Stage) {
    for (const p of core.match.pilots) {
      const o = stage.head(p.id, v1);
      if (!o) continue;
      const d = o.distanceTo(stage.camera.position);
      stage.project(o, at);
      if (at.z < 2 || d > 75) continue;
      this.g.globalAlpha = Math.min(1, (75 - d) / 20);
      this.text(p.name, at.x, at.y - 10, Math.max(12, Math.min(22, 330 / d)), p.id === core.link.id ? GOLD : CREAM);
      this.g.globalAlpha = 1;
    }
  }

  /** An arrow at the edge of the view, for something you can't see. */
  private arrow(p: THREE.Vector3, stage: Stage, colour: string, label = '', size = 1): boolean {
    stage.project(p, at);
    const m = 70;
    if (at.z > 0 && at.x > m && at.x < this.w - m && at.y > m && at.y < this.h - m) return false;
    let dx = at.x - this.w / 2, dy = at.y - this.h / 2;
    if (at.z <= 0) {
      dx = -dx;
      dy = -dy;
    }
    const a = Math.atan2(dy, dx), rx = Math.min(this.w * 0.36, 420), ry = Math.min(this.h * 0.36, 300), g = this.g;
    const x = this.w / 2 + Math.cos(a) * rx, y = this.h / 2 + Math.sin(a) * ry;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(size, size);
    g.beginPath();
    g.moveTo(17, 0);
    g.lineTo(-9, 12);
    g.lineTo(-3, 0);
    g.lineTo(-9, -12);
    g.closePath();
    g.fillStyle = colour;
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.stroke();
    g.fill();
    g.restore();
    if (label) this.text(label, x - Math.cos(a) * 34, y - Math.sin(a) * 30 + 5, 14, CREAM);
    return true;
  }

  private world(core: Core, stage: Stage, me: Plane | null) {
    const g = this.g, ev = core.event, eye = stage.camera.position, t = core.eventTime + core.ahead;
    const others = [...core.planes.values()].filter((p) => p !== me && !p.dead && p.id !== stage.watch).map((p) => ({ p, at: stage.where(p), d: 0 }));
    for (const o of others) o.d = o.at.distanceTo(eye);
    others.sort((a, b) => b.d - a.d);
    for (const o of others) {
      const pilot = core.pilot(o.p.id);
      stage.project(v1.copy(o.at).setY(o.at.y + 3.4), at);
      if (!pilot || at.z < 6 || o.d > 900) continue;
      const far = o.d > 420, c = colourOf(pilot), y = at.y - 8;
      g.globalAlpha = far ? 0.6 : 1;
      g.beginPath();
      g.moveTo(at.x, y + 7);
      g.lineTo(at.x - 6, y - 2);
      g.lineTo(at.x + 6, y - 2);
      g.closePath();
      g.fillStyle = c;
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.stroke();
      g.fill();
      if (!far) {
        this.text(pilot.name, at.x, y - 9, 14, CREAM);
        if (o.p.hp < HP.max - 1) {
          g.fillStyle = 'rgba(20,20,28,.7)';
          g.fillRect(at.x - 22, y - 31, 44, 6);
          g.fillStyle = o.p.hp > HP.max * 0.4 ? GREEN : RED;
          g.fillRect(at.x - 21, y - 30, 42 * Math.max(0, o.p.hp / HP.max), 4);
        }
      }
      g.globalAlpha = 1;
    }
    for (const s of this.score) {
      const k = (this.t - s.t) / 0.9;
      g.globalAlpha = Math.max(0, 1 - k);
      this.text(s.text, s.x, s.y - k * 44, 28, GOLD, 'center', 'Bowlby One');
      g.globalAlpha = 1;
    }
    this.score = this.score.filter((s) => this.t - s.t < 0.9);
    if (core.match.phase !== 'live') return;

    if (ev === 'course' && me && !core.pilot(me.id)?.done) {
      const next = core.isle.gates[me.gate % core.isle.gates.length];
      if (!this.arrow(next.p, stage, GOLD, 'Next gate')) {
        stage.project(next.p, at);
        const d = next.p.distanceTo(me.body.p);
        if (d > 60) this.text(`${Math.round(d)} m`, at.x, at.y + 5, 15, GOLD);
      }
    }
    if (ev === 'range' && me) for (const k of core.targets) if (k.kind === 'goose' && alive(k, t) && !core.popped.has(k.id)) {
      targetAt(k, t, v2);
      if (!this.arrow(v2, stage, GOLD, 'Goose')) {
        stage.project(v2, at);
        this.text('5', at.x, at.y - 26, 18, GOLD, 'center', 'Bowlby One');
      }
    }
    // Any rocket in the air is worth knowing about; one that's after you, doubly so.
    for (const k of core.rockets) {
      const mine = !!me && k.to === me.id;
      if (mine && this.arrow(k.p, stage, RED, '', 1.5)) continue;
      stage.project(k.p, at);
      if (at.z < 4 || at.z > 900) continue;
      g.beginPath();
      g.arc(at.x, at.y, mine ? 15 : 9, 0, 7);
      g.strokeStyle = mine ? RED : 'rgba(255,244,220,.7)';
      g.lineWidth = mine ? 3.5 : 2;
      g.stroke();
    }
    if (ev === 'fight' && me) {
      // Arrows to the nearest two, and to anyone who's shooting at you from where you can't see.
      others.reverse().forEach((o, i) => {
        const nose = v2.set(0, 0, -1).applyQuaternion(o.p.body.q), onMe = o.d < 420 && nose.angleTo(v1.copy(me.body.p).sub(o.p.body.p)) < 0.22;
        if (i < 2 || onMe) this.arrow(o.at, stage, onMe ? RED : colourOf(core.pilot(o.p.id)), onMe && o.p.firing ? 'Behind you' : '', onMe ? 1.35 : 0.85);
      });
    }
  }

  private arc(x: number, y: number, r: number, a0: number, a1: number, k: number, colour: string, w = 7) {
    const g = this.g;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(x, y, r, Math.min(a0, a1), Math.max(a0, a1));
    g.strokeStyle = 'rgba(20,20,28,.5)';
    g.lineWidth = w + 4;
    g.stroke();
    if (k <= 0.005) return;
    const e = a0 + (a1 - a0) * Math.min(1, k);
    g.beginPath();
    g.arc(x, y, r, Math.min(a0, e), Math.max(a0, e));
    g.strokeStyle = colour;
    g.lineWidth = w;
    g.stroke();
  }

  /** Everything you need while flying sits round the aim: health on the left, boost on the right. */
  private sight(core: Core, stage: Stage, me: Plane, look: Look, back: boolean, zoom: boolean) {
    const g = this.g, x = this.w / 2, y = this.h / 2, b = me.body, small = Math.min(this.w, this.h) < 560 ? 0.72 : 1, R = 118 * small;
    const cold = !core.gunsOn, hot = me.jam || me.heat > 0.72;

    const hp = me.hp / HP.max;
    this.arc(x, y, R, Math.PI * 0.8, Math.PI * 1.2, hp, hp > 0.55 ? GREEN : hp > 0.3 ? GOLD : this.t % 0.3 < 0.15 ? RED : CREAM);
    this.arc(x, y, R, Math.PI * 0.2, -Math.PI * 0.2, b.boost, b.boosting ? CREAM : b.skim > 0.1 ? '#8ff0ff' : GOLD);
    this.text(String(Math.round(b.v.length() * 3.6)), x - R - 14, y + 6, 17 * small, b.stalled ? RED : CREAM, 'right');
    if (b.stalled) this.text('TOO SLOW', x, y + R + 20, 18, RED, 'center', 'Bowlby One');
    if (b.skim > 0.25 && !b.boosting && b.boost < 1) this.text('SKIM', x + R + 14, y + 6, 15 * small, '#8ff0ff', 'left');
    // Ready or not: what Q, E and F can do for you.
    const W = 62 * small, pip = (label: string, k: number, i: number) => {
      const px = x + R * 0.9 + (i % 2) * (W + 5), py = y + R * 0.9 + (i >> 1) * 28 * small;
      g.beginPath();
      g.roundRect(px - W / 2, py - 12 * small, W, 24 * small, 6);
      g.fillStyle = 'rgba(20,20,28,.55)';
      g.fill();
      if (k < 1) {
        g.save();
        g.clip();
        g.fillStyle = 'rgba(255,244,220,.28)';
        g.fillRect(px - W / 2, py - 12 * small, W * k, 24 * small);
        g.restore();
      }
      this.text(label, px, py + 5 * small, 14 * small, k >= 1 ? CREAM : 'rgba(255,244,220,.45)');
    };
    pip('Roll', 1 - b.dodgeWait / (DODGE.wait + DODGE.time), 0);
    if (!core.trial) {
      pip('Flares', 1 - me.flareWait / FLARE.wait, 1);
      pip('Plunger', cold ? 0 : 1 - me.hookWait / HOOK.wait, 2);
      pip('Rocket', cold ? 0 : 1 - me.rocketWait / ROCKET.wait, 3);
      const k = core.chasing(me);
      if (k) {
        if (this.t % 0.24 < 0.17) this.text('ROCKET', x, y - R - 26, 26 * small, RED, 'center', 'Bowlby One');
        this.text(me.flareWait ? 'Roll when it’s close' : 'Hold Q or E for flares', x, y - R - 6, 16 * small, CREAM);
      }
    }

    if (back) return;
    // Where the nose really points; it chases the dot.
    v1.set(0, 0, -1).applyQuaternion(b.q).multiplyScalar(320).add(b.p);
    stage.project(v1, at);
    if (at.z > 0) {
      const nx = at.x, ny = at.y;
      g.lineCap = 'round';
      for (const [c, w] of [['rgba(20,20,28,.6)', 5], [CREAM, 2.4]] as const) {
        g.strokeStyle = c;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(nx - 20, ny);
        g.lineTo(nx - 8, ny);
        g.lineTo(nx, ny + 7);
        g.lineTo(nx + 8, ny);
        g.lineTo(nx + 20, ny);
        g.stroke();
      }
    }
    // The aim itself. The ring round it is how hot the guns are.
    g.beginPath();
    g.arc(x, y, 3.4, 0, 7);
    g.fillStyle = cold && !core.trial ? 'rgba(255,244,220,.5)' : me.jam ? RED : CREAM;
    g.strokeStyle = 'rgba(20,20,28,.7)';
    g.lineWidth = 3;
    g.stroke();
    g.fill();
    if (me.heat > 0.02) this.arc(x, y, 17, -Math.PI / 2, Math.PI * 1.499, me.heat, hot ? RED : GOLD, 3.5);
    if (me.jam) this.text('TOO HOT', x, y + 42, 15, RED, 'center', 'Bowlby One');

    // Shoot here to hit them.
    const o = core.inSights(me, GUN.speed * GUN.life, 0.5, look.aim);
    if (o && core.event !== 'course') {
      core.lead(me, o, v1);
      stage.project(v1, at);
      const lx = at.x, ly = at.y, c = colourOf(core.pilot(o.id));
      stage.project(stage.where(o), at);
      if (at.z > 0) {
        g.beginPath();
        g.moveTo(at.x, at.y);
        g.lineTo(lx, ly);
        g.strokeStyle = 'rgba(255,244,220,.35)';
        g.lineWidth = 1.5;
        g.stroke();
        for (const [k, w] of [['rgba(20,20,28,.7)', 5], [c, 2.6]] as const) {
          g.beginPath();
          g.arc(lx, ly, 10, 0, 7);
          g.strokeStyle = k;
          g.lineWidth = w;
          g.stroke();
        }
      }
    }
    // Aiming, F is the rocket; otherwise it's the plunger.
    const f = cold || core.trial ? null : zoom ? (me.rocketWait ? null : core.lock(me, look.aim)) : me.hookWait ? null : core.inSights(me, HOOK.range, HOOK.cone, look.aim);
    if (f) {
      stage.project(stage.where(f), at);
      const s = zoom ? 30 : 24, tone = zoom ? RED : GOLD;
      g.strokeStyle = tone;
      g.lineWidth = 3;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.beginPath();
        g.moveTo(at.x + sx * s, at.y + sy * (s - 9));
        g.lineTo(at.x + sx * s, at.y + sy * s);
        g.lineTo(at.x + sx * (s - 9), at.y + sy * s);
        g.stroke();
      }
      this.text(zoom ? 'F  rocket' : 'F', at.x + s + 7, at.y + s + 4, 16, tone, 'left', 'Bowlby One');
    }
    // You hit something.
    const h = this.t - this.hitAt, k = this.t - this.killAt;
    if (h < 0.16 || k < 0.5) {
      const kill = k < 0.5, r0 = kill ? 10 : 8, r1 = kill ? 24 : 16;
      g.strokeStyle = kill ? RED : CREAM;
      g.lineWidth = kill ? 4 : 3;
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        g.stroke();
      }
    }
  }

  private set(e: HTMLElement, s: string) {
    if (e.textContent !== s) e.textContent = s;
  }

  /** The strip across the top: which event, how you're doing, how long is left. */
  private header(core: Core, me: Plane | undefined) {
    const m = core.match, t = core.eventTime, ev = EVENTS[m.ev];
    this.top.hidden = m.phase !== 'live' || t < 0;
    if (this.top.hidden) return;
    const pilot = core.myPilot, order = ranking(m.pilots, ev.id), pos = order.findIndex((p) => p.id === core.link.id) + 1;
    let big = '', sub = '', cls = '', title = `${ev.title} · ${clock(ev.cap - t)}`;
    if (core.trial) {
      const { result, gap } = this.run, lap = Math.min(LAPS, Math.floor(Math.max(0, (me?.gate ?? 0) - 1) / core.isle.gates.length) + 1);
      title = mapOf(m.seed)?.name ?? '';
      big = result ? stopwatch(result.time) : stopwatch(t - core.bonus, 1);
      sub = result ? (m.pilots.length > 1 ? 'Waiting for the others' : 'Finished') : `Lap ${lap} of ${LAPS}`;
      if (!result && core.bonus) sub += ` · ${core.bonus} s off`;
      if (!result && gap !== null) {
        sub += gap <= 0 ? ` · ${(-gap).toFixed(2)} ahead` : ` · ${gap.toFixed(2)} behind`;
        cls = gap <= 0 ? 'good' : 'bad';
      }
    } else if (ev.id === 'fight') {
      const up = m.pilots.filter((p) => !p.out).length;
      big = `${up} left`;
      const r = stormRadius(t), out = me && !me.dead && Math.hypot(me.body.p.x, me.body.p.z) > r;
      sub = out ? 'Get out of the storm!' : t < 15 ? 'The storm is coming' : 'Keep clear of the storm';
      cls = out ? 'bad' : '';
    } else if (pilot) {
      const safe = pos <= safeSpots(order.length);
      big = ordinal(pos);
      cls = t < 8 ? '' : safe ? 'good' : 'bad';
      const n = core.isle.gates.length;
      const lap = ev.id === 'course' ? (pilot.done ? 'Finished' : `Lap ${Math.min(LAPS, Math.floor(Math.max(0, (me?.gate ?? 0) - 1) / n) + 1)} of ${LAPS}`) : `${pilot.score} point${pilot.score === 1 ? '' : 's'}`;
      sub = t < 8 ? lap : `${lap} · ${safe ? 'safe' : 'losing a plane'}`;
    }
    this.set(this.title, title);
    this.set(this.big, big);
    this.set(this.sub, sub);
    this.top.dataset.mood = cls;
  }

  private row(p: Pilot, i: number, core: Core, cls = ''): HTMLElement {
    const li = el('li', `df-row ${p.id === core.link.id ? 'me' : ''} ${p.out ? 'out' : ''} ${cls}`);
    el('span', 'df-place', String(i + 1), li);
    const dot = el('i', 'df-dot', '', li);
    dot.style.background = colourOf(p);
    el('span', 'df-name', p.name, li);
    return li;
  }

  private lives(p: Pilot, to: Element) {
    const box = el('span', 'df-lives', '', to);
    for (let k = 0; k < LIVES; k++) box.append(planeIcon(colourOf(p), k >= p.lives));
  }

  private standings(core: Core) {
    const m = core.match, ev = EVENTS[m.ev].id;
    this.list.hidden = m.phase !== 'live' || core.eventTime < 0 || (core.trial && m.pilots.length < 2);
    if (this.list.hidden) return;
    const order = ranking(m.pilots, ev), key = ev + order.map((p) => `${p.id}:${p.lives}:${ev === 'range' ? p.score : ''}:${p.done}:${p.bonus}:${p.out}`).join();
    if (key === this.listKey) return;
    this.listKey = key;
    const cut = ev === 'fight' || core.trial ? 99 : safeSpots(order.length);
    this.list.replaceChildren(...order.map((p, i) => {
      const li = this.row(p, i, core, i === cut ? 'cut' : '');
      if (ev === 'range') el('span', 'df-num', String(p.score), li);
      if (!core.trial) this.lives(p, li);
      else if (p.done) el('span', 'df-num', stopwatch(p.done - p.bonus, 1), li);
      return li;
    }));
  }

  /** The middle of the screen: the event's name, the countdown, and things you should know. */
  private centre(core: Core, me: Plane | undefined) {
    const m = core.match, t = core.eventTime, ev = EVENTS[m.ev];
    let key = '', a = '', b = '', c = '', cls = '';
    if (m.phase === 'live' && t < -3) {
      const mode = MODES.find((x) => x.id === m.mode), old = this.run.bests.get(m.mode, m.seed);
      if (core.trial) [key, a, b, c, cls] = [`tr${m.n}`, mapOf(m.seed)?.name ?? '', mode!.title, old ? `Your best: ${stopwatch(old.time)}` : 'Two laps. Set a time.', 'intro'];
      else if (t > -core.intro + 0.5) [key, a, b, c, cls] = [`ev${m.ev}`, m.mode === 'arena' ? (mapOf(m.seed)?.name ?? 'Somewhere new') : `Event ${m.ev + 1}`, m.mode === 'arena' ? 'Arena' : ev.title, ev.line, 'intro'];
    } else if (m.phase === 'live' && t < 0) {
      const n = Math.ceil(-t);
      [key, b, cls] = [`c${n}`, String(n), 'count'];
      if (n !== this.count) this.beep(false);
      this.count = n;
    } else if (m.phase === 'live' && t < 1.1) {
      [key, b, cls] = ['go', core.event === 'fight' ? 'Fight!' : 'Go!', 'count go'];
      if (this.count) this.beep(true);
      this.count = 0;
    } else if (this.note && this.t < this.note.till && m.phase === 'live') [key, b, c, cls] = [this.note.text + this.note.till, this.note.text, this.note.sub, this.note.bad ? 'note bad' : 'note'];
    else if (m.phase === 'live' && (!me || (me.dead && core.myPilot?.out))) {
      const w = core.pilot(core.planes.size ? this.watching : 0);
      [key, b, c, cls] = [`w${w?.id}`, w ? `Watching ${w.name}` : 'Watching', 'Click for the next pilot', 'watch'];
    }
    if (key === this.shown) return;
    this.shown = key;
    this.mid.className = `df-mid ${cls}`;
    this.mid.replaceChildren();
    if (a) el('div', 'df-kicker', a, this.mid);
    if (b) el('div', 'df-word', b, this.mid);
    if (c) el('div', 'df-line', c, this.mid);
  }
  watching = 0;

  /** After an event: who's safe, and whose plane just went in the sea. */
  private results(core: Core) {
    const m = core.match, podium = m.phase === 'podium';
    this.board.hidden = m.phase !== 'board' && !podium;
    if (this.board.hidden) return;
    if (core.trial) return this.times(core);
    const ev = EVENTS[m.ev], key = `${m.n}${m.phase}${m.ev}${m.pilots.length}`;
    if (key !== this.boardKey) {
      this.boardKey = key;
      this.board.className = `df-board ${podium ? 'podium' : ''}`;
      this.board.replaceChildren();
      const order = ranking(m.pilots, ev.id), w = core.pilot(m.winner), mine = core.myPilot;
      if (podium) {
        el('div', 'df-kicker', 'Last one flying', this.board);
        const h = el('div', 'df-word', w ? w.name : 'Nobody', this.board);
        if (w) h.style.color = inkOf(w);
      } else {
        el('div', 'df-kicker', ev.title, this.board);
        el('div', 'df-word', mine?.lost ? 'You lose a plane' : order.indexOf(mine!) < safeSpots(order.length) ? 'You’re safe' : 'Down to your last plane', this.board);
      }
      const ol = el('ol', 'df-results', '', this.board);
      order.forEach((p, i) => {
        const li = this.row(p, i, core, !podium && i === safeSpots(order.length) ? 'cut' : '');
        li.style.animationDelay = `${0.15 + i * 0.07}s`;
        el('span', 'df-num', podium ? `${p.kills} shot down` : ev.id === 'course' ? (p.done ? `${p.done.toFixed(1)} s` : `gate ${p.score}`) : `${p.score} pts`, li);
        if (!podium) {
          const box = el('span', 'df-lives', '', li);
          for (let k = 0; k < LIVES; k++) {
            const icon = planeIcon(colourOf(p), k >= p.lives + (p.lost ? 1 : 0));
            if (p.lost && k === p.lives) icon.classList.add('falls');
            box.append(icon);
          }
        }
        ol.append(li);
      });
      if (!podium) el('div', 'df-line', `Next: ${EVENTS[m.ev + 1]?.title ?? ''}`, this.board);
    }
    this.board.style.setProperty('--left', String(Math.max(0, 1 - core.eventTime / BOARD)));
  }

  /** After a trial: your time, what it was made of, and how everyone else did. */
  private times(core: Core) {
    const m = core.match, r = this.run.result, mine = core.myPilot, key = `t${m.n}${m.pilots.map((p) => `${p.id}:${p.done}:${p.bonus}`).join()}${core.link.host}`;
    if (key === this.boardKey) return;
    this.boardKey = key;
    this.board.className = 'df-board trial';
    this.board.replaceChildren();
    el('div', 'df-kicker', `${mapOf(m.seed)?.name ?? ''} · ${MODES.find((x) => x.id === m.mode)?.title ?? ''}`, this.board);
    el('div', 'df-clock', r ? stopwatch(r.time) : 'No time', this.board);
    if (r) {
      const gap = r.old === null ? 0 : r.time - r.old;
      const line = el('div', `df-verdict ${r.best ? 'best' : ''}`, r.best ? (r.old === null ? 'Your first time here' : `New best, by ${(-gap).toFixed(2)} s`) : r.old === null ? '' : `${gap.toFixed(2)} s behind your best, ${stopwatch(r.old)}`, this.board);
      line.hidden = !line.textContent;
      if (m.mode === 'shoot') el('div', 'df-line', `${stopwatch(r.time + core.bonus)} flying, ${core.bonus} s off for shooting`, this.board);
    } else if (!mine?.out) el('div', 'df-line', 'You ran out of time', this.board);
    if (m.pilots.length > 1) {
      const ol = el('ol', 'df-results', '', this.board);
      ranking(m.pilots, 'course').forEach((p, i) => {
        const li = this.row(p, i, core);
        el('span', 'df-num', p.done ? stopwatch(p.done - p.bonus) : 'no time', li);
        ol.append(li);
      });
    }
    el('div', 'df-again', core.link.host ? 'Click to fly it again. Esc for more.' : 'Waiting for the host to go again', this.board);
  }

  /** The keys that matter for this event, before it starts and for its first few seconds. */
  private hints(core: Core, me: Plane | undefined) {
    const m = core.match, t = core.eventTime, on = m.phase === 'live' && t < 9 && !!me && !me.dead;
    this.keys.classList.toggle('on', on);
    if (!on) return;
    const key = `${m.mode}${m.ev}`;
    if (key === this.keyKey) return;
    this.keyKey = key;
    const list: [string, string][] = core.trial ? [['Mouse', 'steer'], ['W S', 'faster, slower'], ['A D', 'tip on your side'], ['Shift', 'boost'], ...(m.mode === 'shoot' ? [['Left click', 'guns'] as [string, string]] : [])]
      : core.event === 'course' ? [['Mouse', 'steer'], ['W S', 'faster, slower'], ['A D', 'tip on your side'], ['Shift', 'boost'], ['F', 'plunger']]
      : core.event === 'range' ? [['Left click', 'guns'], ['Right click', 'aim'], ['S', 'slow down to turn tighter'], ['Shift', 'boost']]
        : [['Left click', 'guns'], ['Q E', 'roll, hold for flares'], ['Right click + F', 'rocket'], ['F', 'plunger'], ['V', 'hold to look back']];
    this.keys.replaceChildren(...list.map(([k, what]) => {
      const d = el('div', 'df-hint');
      for (const x of keysOf(k)) el('kbd', '', x, d);
      el('span', '', what, d);
      return d;
    }));
  }
}
