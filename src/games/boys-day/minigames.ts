// The slot machine by the pit stop shop's door, drawn over the game on a 2D canvas: the Reel Stopper (pull the lever,
// then stop each reel yourself). The results go to the host. (Golf and fishing are played for real, in the world:
// pitstop.ts.)

import type { Audio } from './audio.ts';
import type { Frame } from './input.ts';
import { REEL_SPEED, SLOTS, SLOT_PAY, reelAt, slotPay } from './rules.ts';

export interface Minigame {
  el: HTMLElement;
  /** A menu of real buttons (the card table): the session frees the pointer and turns the pad's menu moves on. */
  readonly menu?: boolean;
  /** Played in the world: you keep looking about (golf, fishing), you just can't walk off. */
  readonly look?: boolean;
  update(dt: number, f: Frame): void;
  /** Takes away anything it put in the world. */
  dispose?(): void;
}

function frame(title: string, how: string, w: number, h: number) {
  const el = document.createElement('div');
  el.className = 'bd-mini';
  const t = document.createElement('h2');
  t.textContent = title;
  const p = document.createElement('p');
  p.className = 'bd-mini-how';
  p.textContent = how;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const note = document.createElement('p');
  note.className = 'bd-mini-note';
  const out = document.createElement('p');
  out.className = 'bd-mini-out';
  out.textContent = 'E / Ⓑ: step away';
  el.append(t, p, c, note, out);
  return { el, c, g: c.getContext('2d')!, note };
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
  text?: string;
}

/** Sparks, coins and words that fly and fade. */
class Bits {
  list: Bit[] = [];
  add(b: Bit) {
    if (this.list.length < 260) this.list.push(b);
  }
  burst(x: number, y: number, n: number, colors: string[], speed = 260, size = 5) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.4, life: 0.6 + Math.random() * 0.6, color: colors[k % colors.length], size: size * (0.5 + Math.random()) });
    }
  }
  word(x: number, y: number, text: string, color: string, size = 34) {
    this.add({ x, y, vx: 0, vy: -70, life: 1.1, color, size, text });
  }
  update(dt: number, g: CanvasRenderingContext2D, gravity = 600) {
    this.list = this.list.filter((b) => (b.life -= dt) > 0);
    for (const b of this.list) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (!b.text) b.vy += gravity * dt;
      g.globalAlpha = Math.min(1, b.life * 2);
      g.fillStyle = b.color;
      if (b.text) {
        g.font = `900 ${b.size}px system-ui, sans-serif`;
        g.textAlign = 'center';
        g.lineWidth = 6;
        g.strokeStyle = '#1b1530';
        g.strokeText(b.text, b.x, b.y);
        g.fillText(b.text, b.x, b.y);
      } else {
        g.beginPath();
        g.arc(b.x, b.y, b.size, 0, 7);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------------------------
// The Reel Stopper

export class Slots implements Minigame {
  el: HTMLElement;
  private c: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private note: HTMLElement;
  /** idle → pull (the lever) → spin (stopping reels one by one) → paid (the celebration). */
  private state: 'idle' | 'pull' | 'spin' | 'paid' = 'idle';
  private t = 0;
  private clock = 0;
  private starts = [0, 0, 0];
  private stopped: (number | null)[] = [null, null, null];
  private bounce = [0, 0, 0];
  private win = 0;
  private bits = new Bits();

  constructor(
    private onPay: (v: number) => void,
    private audio: Audio,
    private bank: () => number,
    private goal: number,
  ) {
    const f = frame('REEL STOPPER', 'Space / click / Ⓐ pulls the lever, then stops each reel in turn. Pairs pay 50 scrap, three of a kind 120, 💰💰💰 250, 777 400.', 560, 380);
    this.el = f.el;
    this.c = f.c;
    this.g = f.g;
    this.note = f.note;
  }

  update(dt: number, f: Frame) {
    this.clock += dt;
    this.t += dt;
    for (let k = 0; k < 3; k++) this.bounce[k] = Math.max(0, this.bounce[k] - dt * 4);
    if (this.state === 'idle' && f.confirm) {
      this.state = 'pull';
      this.t = 0;
      this.audio.play('reels');
    } else if (this.state === 'pull' && this.t > 0.35) {
      this.state = 'spin';
      this.t = 0;
      this.starts = [0, 1, 2].map(() => Math.random() * SLOTS.length);
      this.stopped = [null, null, null];
    } else if (this.state === 'spin') {
      const next = this.stopped.indexOf(null);
      // Stop the next reel on a press (or by itself if you wait too long).
      if (next >= 0 && (f.confirm || this.t > 2.6 + next * 1.4)) {
        this.stopped[next] = reelAt(this.t, next, this.starts[next]);
        this.bounce[next] = 1;
        this.audio.play('thunk', 0.6);
      }
      if (this.stopped.every((s) => s !== null)) {
        const reels = this.stopped as number[];
        this.win = slotPay(reels);
        this.state = 'paid';
        this.t = 0;
        if (this.win > 0) {
          this.onPay(this.win);
          this.audio.play(this.win >= SLOT_PAY.tripleCash ? 'jingle' : 'cash');
          this.bits.burst(this.c.width / 2, this.c.height * 0.45, Math.min(80, this.win / 4), ['#ffd23f', '#ffe98a', '#f2a516'], 380, 6);
          this.bits.word(this.c.width / 2, this.c.height * 0.3, this.win >= SLOT_PAY.triple7 ? 'JACKPOT!' : `+$${this.win}`, '#ffd23f', this.win >= SLOT_PAY.tripleCash ? 54 : 40);
        } else this.bits.word(this.c.width / 2, this.c.height * 0.3, 'NOTHING', '#c8c8d8', 30);
      }
    } else if (this.state === 'paid' && (this.t > 1.6 || (this.t > 0.4 && f.confirm))) this.state = 'idle';
    this.note.textContent =
      this.state === 'idle' ? `Pull! · Bail fund $${this.bank()} / $${this.goal}` : this.state === 'spin' ? `STOP reel ${this.stopped.indexOf(null) + 1}!` : `Bail fund $${this.bank()} / $${this.goal}`;
    this.draw();
  }

  private draw() {
    const g = this.g;
    const W = this.c.width;
    const H = this.c.height;
    g.clearRect(0, 0, W, H);
    // The cabinet.
    const body = g.createLinearGradient(0, 0, 0, H);
    body.addColorStop(0, '#5a1a4a');
    body.addColorStop(1, '#260a20');
    g.fillStyle = body;
    g.beginPath();
    g.roundRect(30, 10, W - 110, H - 20, 26);
    g.fill();
    g.strokeStyle = '#d8b46a';
    g.lineWidth = 6;
    g.stroke();
    // Marquee bulbs round the edge: they chase, and go wild on a win.
    const bulbs = 34;
    const wild = this.state === 'paid' && this.win > 0;
    for (let k = 0; k < bulbs; k++) {
      const u = k / bulbs;
      const per = 2 * (W - 110 + H - 20);
      let d = u * per;
      let x = 30;
      let y = 10;
      const w = W - 110;
      const h = H - 20;
      if (d < w) x += d;
      else if ((d -= w) < h) (x += w), (y += d);
      else if ((d -= h) < w) (x += w - d), (y += h);
      else (d -= w), (y += h - d);
      const on = wild ? Math.floor(this.clock * 14 + k) % 2 === 0 : Math.floor(this.clock * 6 - k) % 4 === 0;
      g.fillStyle = on ? '#fff6b0' : '#6a4a3a';
      if (on) {
        g.shadowColor = '#ffd23f';
        g.shadowBlur = 12;
      }
      g.beginPath();
      g.arc(x, y, 5, 0, 7);
      g.fill();
      g.shadowBlur = 0;
    }
    // The neon title.
    g.font = '900 30px system-ui, sans-serif';
    g.textAlign = 'center';
    g.shadowColor = '#ff60e0';
    g.shadowBlur = 16;
    g.fillStyle = '#ffd6fb';
    g.fillText('LUCKY LIMESTONE', 30 + (W - 110) / 2, 62);
    g.shadowBlur = 0;
    // The reels.
    const rw = 110;
    const rh = 170;
    const top = 90;
    const left = 30 + ((W - 110) - (rw * 3 + 24)) / 2;
    for (let k = 0; k < 3; k++) {
      const x = left + k * (rw + 12);
      g.save();
      g.beginPath();
      g.roundRect(x, top, rw, rh, 14);
      g.clip();
      g.fillStyle = '#fff4e0';
      g.fillRect(x, top, rw, rh);
      const spinning = this.state === 'spin' && this.stopped[k] === null;
      const pos = spinning ? this.starts[k] + this.t * REEL_SPEED[k] : this.stopped[k] ?? k;
      const frac = spinning ? pos % 1 : -Math.sin(this.bounce[k] * Math.PI) * 0.15;
      const idx = Math.floor(pos);
      g.font = '64px system-ui, sans-serif';
      g.textBaseline = 'middle';
      for (let j = -1; j <= 1; j++) {
        const sym = SLOTS[(((idx + j) % SLOTS.length) + SLOTS.length) % SLOTS.length];
        const y = top + rh / 2 + (j - frac) * 78;
        g.globalAlpha = spinning ? 0.55 : j === 0 ? 1 : 0.35;
        g.fillStyle = sym === '7' ? '#e0242c' : '#1b1530';
        g.font = sym === '7' ? '900 70px system-ui, sans-serif' : '60px system-ui, sans-serif';
        g.fillText(sym, x + rw / 2, y);
        if (spinning) g.fillText(sym, x + rw / 2, y - 22);
      }
      g.globalAlpha = 1;
      // Shading top and bottom, like a drum.
      const shade = g.createLinearGradient(0, top, 0, top + rh);
      shade.addColorStop(0, 'rgba(0,0,0,0.45)');
      shade.addColorStop(0.3, 'rgba(0,0,0,0)');
      shade.addColorStop(0.7, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = shade;
      g.fillRect(x, top, rw, rh);
      g.restore();
      g.strokeStyle = this.state === 'spin' && this.stopped.indexOf(null) === k ? '#7cff5b' : '#d8b46a';
      g.lineWidth = 4;
      g.beginPath();
      g.roundRect(x, top, rw, rh, 14);
      g.stroke();
    }
    // The pay line.
    g.strokeStyle = wild ? '#7cff5b' : 'rgba(255,61,127,0.8)';
    g.lineWidth = wild ? 5 : 3;
    g.beginPath();
    g.moveTo(left - 10, top + rh / 2);
    g.lineTo(left + rw * 3 + 34, top + rh / 2);
    g.stroke();
    // The lever: down while it's pulled.
    const pulled = this.state === 'pull' ? Math.sin((this.t / 0.35) * Math.PI) : 0;
    const lx = W - 50;
    const ly = 120 + pulled * 110;
    g.strokeStyle = '#c8ccd4';
    g.lineWidth = 10;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(lx, 230);
    g.lineTo(lx, ly);
    g.stroke();
    g.fillStyle = '#e0242c';
    g.beginPath();
    g.arc(lx, ly, 18, 0, 7);
    g.fill();
    g.fillStyle = '#d8b46a';
    g.fillRect(lx - 16, 222, 32, 26);
    this.bits.update(1 / 60, g);
  }
}
