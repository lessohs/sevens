// Every sound, made from scratch: no files. Voices are little babbles pitched per intern; the drums are a loop that fills
// in as the hands get closer.

import { clamp } from './core/rng.ts';

export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private wind!: { g: GainNode; f: BiquadFilterNode };
  private vol: number;
  private beat = 0;
  private next = 0;
  /** 0 calm (a menu), 0.4 running, 1 a hand on your collar. */
  heat = 0;
  playing = false;
  private run = 0;
  private lastCoin = 0;

  constructor(vol: number) {
    this.vol = vol;
  }

  /** Browsers only allow sound after a click or a key. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 5;
    this.out = c.createGain();
    this.out.gain.value = this.vol * 0.62;
    this.out.connect(squash).connect(c.destination);
    this.music = c.createGain();
    this.music.gain.value = 0.5;
    this.music.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 420;
    f.Q.value = 0.6;
    const g = c.createGain();
    g.gain.value = 0.02;
    src.connect(f).connect(g).connect(this.out);
    src.start();
    this.wind = { g, f };
    this.next = c.currentTime + 0.1;
  }

  set volume(v: number) {
    this.vol = v;
    if (this.ctx) this.out.gain.setTargetAtTime(v * 0.62, this.ctx.currentTime, 0.05);
  }

  private tone(f0: number, f1: number, dur: number, vol: number, o: { type?: OscillatorType; at?: number; attack?: number; to?: AudioNode; vib?: number } = {}) {
    const c = this.ctx;
    if (!c) return;
    const t = (o.at ?? 0) + c.currentTime;
    const osc = c.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (o.vib) {
      const l = c.createOscillator();
      const lg = c.createGain();
      l.frequency.value = 13;
      lg.gain.value = o.vib;
      l.connect(lg).connect(osc.frequency);
      l.start(t);
      l.stop(t + dur);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + (o.attack ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(o.to ?? this.out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private hiss(f0: number, f1: number, dur: number, vol: number, o: { q?: number; at?: number; type?: BiquadFilterType; to?: AudioNode; attack?: number } = {}) {
    const c = this.ctx;
    if (!c) return;
    const t = (o.at ?? 0) + c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(o.to ?? this.out);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }

  step(vol = 1) {
    this.hiss(260 + Math.random() * 120, 120, 0.07, 0.16 * vol, { q: 1.4 });
    this.hiss(2200, 900, 0.03, 0.03 * vol);
  }
  /** Coins climb a scale while you keep picking them up. */
  coin(v: number) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.run = now - this.lastCoin < 0.7 ? Math.min(this.run + 1, 14) : 0;
    this.lastCoin = now;
    const scale = [0, 2, 4, 7, 9];
    const f = 660 * 2 ** ((scale[this.run % 5] + 12 * Math.floor(this.run / 5) + (v - 1) * 4) / 12);
    this.tone(f, f, 0.1, 0.085, { type: 'triangle' });
    this.tone(f * 1.5, f * 1.5, 0.22, 0.07, { type: 'triangle', at: 0.05 });
  }
  jump(pitch: number, vol = 1) {
    this.hiss(500, 1500, 0.16, 0.1 * vol);
    this.tone(230 * pitch, 420 * pitch, 0.13, 0.11 * vol, { type: 'triangle' });
  }
  land(hard: boolean) {
    this.tone(150, 55, 0.12, hard ? 0.4 : 0.22);
    this.hiss(700, 200, 0.1, 0.14);
  }
  slide() {
    this.hiss(1500, 380, 0.5, 0.2, { q: 0.8 });
  }
  turn() {
    this.hiss(900, 2100, 0.14, 0.1);
  }
  swing() {
    this.hiss(600, 2400, 0.13, 0.16);
  }
  trip(pitch: number) {
    this.tone(190, 70, 0.18, 0.36, { type: 'square' });
    this.hiss(900, 200, 0.22, 0.25);
    this.voice('oof', pitch);
  }
  smash() {
    this.hiss(1800, 160, 0.4, 0.42, { q: 0.5 });
    this.tone(120, 42, 0.3, 0.45);
    for (let i = 0; i < 5; i++) this.tone(280 + Math.random() * 500, 160, 0.07, 0.1, { type: 'square', at: 0.05 + Math.random() * 0.25 });
  }
  thump(near: number) {
    this.tone(74, 34, 0.16, 0.42 * near);
    this.hiss(320, 90, 0.1, 0.22 * near);
  }
  relic() {
    [0, 4, 7, 12].forEach((n, i) => this.tone(520 * 2 ** (n / 12), 520 * 2 ** (n / 12), 0.26, 0.12, { type: 'triangle', at: i * 0.06 }));
  }
  use(kind: string) {
    if (kind === 'chicken') {
      for (let i = 0; i < 4; i++) this.tone(900 + Math.random() * 300, 500, 0.09, 0.14, { type: 'sawtooth', at: i * 0.12 });
    } else if (kind === 'sheet') this.tone(300, 620, 0.7, 0.14, { vib: 30 });
    else if (kind === 'shroom') this.tone(90, 360, 0.5, 0.26, { type: 'square' });
    else if (kind === 'banana') this.tone(900, 240, 0.4, 0.18, { type: 'triangle' });
    else this.tone(140, 900, 0.5, 0.18, { type: 'sawtooth' });
  }
  over() {
    this.tone(620, 300, 0.25, 0.12, { type: 'triangle' });
  }
  boost() {
    this.hiss(300, 4000, 0.8, 0.3, { q: 0.6 });
    [0, 5, 9, 12, 17].forEach((n, i) => this.tone(330 * 2 ** (n / 12), 340 * 2 ** (n / 12), 0.2, 0.12, { type: 'square', at: i * 0.055 }));
  }
  full() {
    this.tone(700, 700, 0.12, 0.12, { type: 'triangle' });
    this.tone(1050, 1050, 0.3, 0.12, { type: 'triangle', at: 0.1 });
  }
  gate() {
    this.tone(130, 128, 2.6, 0.3);
    [0, 7, 12, 16, 19].forEach((n, i) => this.tone(262 * 2 ** (n / 12), 262 * 2 ** (n / 12), 1.6, 0.075, { type: 'triangle', at: i * 0.08 }));
  }
  goal() {
    [0, 4, 7, 12, 16].forEach((n, i) => this.tone(392 * 2 ** (n / 12), 392 * 2 ** (n / 12), 0.3, 0.1, { type: 'square', at: i * 0.075 }));
  }
  pass() {
    this.tone(500, 1300, 0.18, 0.16, { type: 'triangle' });
  }
  sizzle() {
    this.hiss(5200, 3800, 0.16, 0.1, { q: 2 });
  }
  save() {
    this.hiss(400, 2600, 0.3, 0.22);
    [0, 7, 12].forEach((n, i) => this.tone(440 * 2 ** (n / 12), 440 * 2 ** (n / 12), 0.35, 0.13, { type: 'triangle', at: 0.08 + i * 0.07 }));
  }
  click() {
    this.tone(520, 700, 0.06, 0.1, { type: 'triangle' });
  }
  rumble() {
    this.hiss(140, 60, 2.4, 0.7, { type: 'lowpass', attack: 0.4 });
    this.tone(48, 32, 2.2, 0.4, { attack: 0.3 });
  }
  splat() {
    this.tone(210, 46, 0.25, 0.55, { type: 'square' });
    this.hiss(1200, 120, 0.3, 0.45);
  }
  lost() {
    [7, 5, 3, 0].forEach((n, i) => this.tone(196 * 2 ** (n / 12), 190 * 2 ** (n / 12), i === 3 ? 0.9 : 0.26, 0.14, { type: 'triangle', at: 0.4 + i * 0.24, vib: i === 3 ? 6 : 0 }));
  }

  /** Not words, but you know what they mean. `far` 0..1 fades someone who's a way off. */
  voice(kind: 'oof' | 'scream' | 'talk' | 'yay' | 'boo', pitch: number, far = 0) {
    const c = this.ctx;
    if (!c) return;
    const v = 0.2 * (1 - far * 0.85);
    const say = (f0: number, f1: number, dur: number, at: number, form: number, vib = 0) => {
      const t = c.currentTime + at;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0 * pitch, t);
      o.frequency.linearRampToValueAtTime(f1 * pitch, t + dur);
      if (vib) {
        const l = c.createOscillator();
        const lg = c.createGain();
        l.frequency.value = 9;
        lg.gain.value = vib;
        l.connect(lg).connect(o.frequency);
        l.start(t);
        l.stop(t + dur);
      }
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + 0.02);
      g.gain.setValueAtTime(v, t + dur * 0.7);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      for (const [f, k] of [[form, 1], [form * 2.3, 0.5]]) {
        const b = c.createBiquadFilter();
        b.type = 'bandpass';
        b.frequency.value = f * (0.8 + pitch * 0.2);
        b.Q.value = 5;
        const bg = c.createGain();
        bg.gain.value = k * 2;
        o.connect(b).connect(bg).connect(g);
      }
      g.connect(this.out);
      o.start(t);
      o.stop(t + dur + 0.02);
    };
    if (kind === 'oof') say(260, 130, 0.2, 0, 520);
    else if (kind === 'scream') say(420, 640, 0.85, 0, 1050, 40);
    else if (kind === 'yay') say(300, 520, 0.4, 0, 900, 12);
    else if (kind === 'boo') say(200, 150, 0.9, 0, 420, 18);
    else for (let i = 0; i < 4; i++) say(220 + Math.random() * 120, 200 + Math.random() * 160, 0.09 + Math.random() * 0.06, i * 0.12, 500 + Math.random() * 900);
  }

  /** Wind with speed, and the drums. */
  update(speed: number) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    this.wind.g.gain.setTargetAtTime(0.014 + clamp(speed / 34, 0, 1) * 0.09, t, 0.2);
    this.wind.f.frequency.setTargetAtTime(320 + speed * 34, t, 0.3);
    if (t - this.next > 0.5) this.next = t + 0.05;
    while (this.next < t + 0.12) {
      const at = this.next - t;
      const n = this.beat++ % 16;
      const bar = Math.floor(this.beat / 16) % 4;
      const h = this.playing ? this.heat : 0;
      const M = this.music;
      const drum = (f: number, v: number, d = 0.16) => this.tone(f, f * 0.55, d, v, { at, to: M });
      if (this.playing) {
        if (n % 8 === 0 || (h > 0.3 && n === 6) || (h > 0.7 && n % 4 === 2)) drum(92, 0.5, 0.24);
        if ([3, 6, 11, 14].includes(n)) drum(190, 0.2);
        if (h > 0.25 && [2, 5, 10, 13].includes(n)) drum(260, 0.15, 0.1);
        if (n % 2 === (h > 0.6 ? 0 : 1)) this.hiss(6500, 6000, 0.035, 0.05 + h * 0.05, { at, to: M });
        if (h > 0.6 && (n === 4 || n === 12)) this.hiss(1700, 900, 0.12, 0.22, { at, to: M });
      } else if (n % 8 === 0) drum(92, 0.2, 0.3);
      // A bone marimba noodling over a drone.
      const scale = [0, 3, 5, 7, 10];
      const root = 147 * 2 ** ([0, 0, -4, -2][bar] / 12);
      const pat = [0, -1, 2, -1, 3, -1, 2, 1, -1, 4, -1, 2, 3, -1, 1, -1][n];
      if (pat >= 0 && (this.playing || n % 4 === 0)) {
        const f = root * 2 * 2 ** (scale[(pat + bar) % 5] / 12);
        this.tone(f, f, 0.24, 0.12, { type: 'triangle', at, to: M });
        this.tone(f * 4, f * 4, 0.05, 0.03, { at, to: M });
      }
      if (n === 0) this.tone(root / 2, root / 2, 1.9, 0.16, { type: 'triangle', at, attack: 0.15, to: M });
      this.next += this.playing ? 0.125 - h * 0.018 : 0.19;
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
