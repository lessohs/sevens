// Every sound in the game, made from oscillators and noise: the engine that follows your speed, guns, explosions,
// whooshes, stings. The music is music.ts. Both run through their own volume and a shared limiter, and the default is
// on the quiet side.

import { clamp } from '../core/math.ts';
import type { Ev, Run } from '../core/run.ts';
import { FLY, TEMPO } from '../core/run.ts';
import { Music } from './music.ts';

/** Sliders are 0..1; this curve makes halfway sound like half as loud. */
const curve = (v: number) => v * v * 1.7;

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private room!: ConvolverNode;
  private eng: { o1: OscillatorNode; o2: OscillatorNode; sub: OscillatorNode; f: BiquadFilterNode; g: GainNode; nf: BiquadFilterNode; ng: GainNode; wf: BiquadFilterNode; wg: GainNode; src: AudioBufferSourceNode[] } | null = null;
  music: Music | null = null;
  private vols = { sfx: 0.5, music: 0.45 };
  private voices = 0;
  private last = new Map<string, number>();
  private scrapeT = 0;
  private cellN = 0;
  private cellT = 0;

  /** Browsers only allow sound after a tap or key: call from one. Safe to call again. */
  wake() {
    if (this.ctx) {
      // Not just 'suspended': after a phone call or the lock screen, iPhones say 'interrupted'.
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return; // no audio on this machine: a silent game
    }
    this.ctx = ctx;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -14;
    lim.knee.value = 10;
    lim.ratio.value = 8;
    lim.attack.value = 0.003;
    lim.release.value = 0.18;
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(lim).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicBus.connect(this.master);
    // Two seconds of noise everything borrows from, and a hall built out of it.
    const n = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const q = ir.getChannelData(c);
      for (let i = 0; i < len; i++) q[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.room = ctx.createConvolver();
    this.room.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    this.room.connect(wet).connect(this.sfx);
    this.setVolumes(this.vols.music, this.vols.sfx);
    this.music = new Music(ctx, this.musicBus, this.noise);
  }
  setVolumes(music: number, sfx: number) {
    this.vols = { music, sfx };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(curve(sfx), t, 0.03);
    this.musicBus.gain.setTargetAtTime(curve(music), t, 0.03);
  }
  suspend(on: boolean) {
    if (!this.ctx) return;
    (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }
  /** Ducks everything but the menu ticks while paused. */
  duck(on: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(curve(this.vols.music) * (on ? 0.35 : 1), t, 0.08);
    if (this.eng) this.eng.g.gain.setTargetAtTime(0, t, 0.05);
    if (this.eng && on) {
      this.eng.ng.gain.setTargetAtTime(0, t, 0.05);
      this.eng.wg.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  // ------------------------------------------------------------------------------------------ building blocks

  private tone(type: OscillatorType, from: number, to: number, dur: number, vol: number, o: { at?: number; attack?: number; pan?: number; wet?: boolean; filter?: number } = {}) {
    const c = this.ctx;
    if (!c || this.voices > 36) return;
    const t = c.currentTime + (o.at ?? 0);
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(10, from), t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(10, to), t + dur);
    this.out(osc, t, dur, vol, o);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
  private hiss(type: BiquadFilterType, from: number, to: number, q: number, dur: number, vol: number, o: { at?: number; attack?: number; pan?: number; wet?: boolean } = {}) {
    const c = this.ctx;
    if (!c || this.voices > 36) return;
    const t = c.currentTime + (o.at ?? 0);
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(20, from), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    s.connect(f);
    this.out(f, t, dur, vol, o, s);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }
  private out(node: AudioNode, t: number, dur: number, vol: number, o: { attack?: number; pan?: number; wet?: boolean; filter?: number }, src?: AudioScheduledSourceNode) {
    const c = this.ctx!;
    const g = c.createGain();
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
    let n: AudioNode = node;
    if (o.filter) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.filter;
      n.connect(f);
      n = f;
    }
    n.connect(g);
    let end: AudioNode = g;
    if (o.pan) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      g.connect(p);
      end = p;
    }
    end.connect(this.sfx);
    if (o.wet) end.connect(this.room);
    this.voices++;
    const s = src ?? (node as AudioScheduledSourceNode);
    s.onended = () => {
      this.voices--;
      end.disconnect();
      g.disconnect();
    };
  }
  /** True at most once every `gap` seconds for each name. */
  private once(name: string, gap: number): boolean {
    const t = this.ctx?.currentTime ?? 0;
    if (t - (this.last.get(name) ?? -9) < gap) return false;
    this.last.set(name, t);
    return true;
  }
  private boom(k: number, pan = 0) {
    this.tone('sine', 150 * (1.2 - k * 0.3), 30, 0.35 + k * 0.6, 0.55 * k, { pan });
    this.hiss('lowpass', 1800 + 1600 * k, 90, 0.8, 0.35 + k * 0.8, 0.5 * k, { pan, wet: k > 0.6 });
    this.hiss('bandpass', 3200, 700, 1.2, 0.12, 0.22 * k, { pan });
  }
  private chord(notes: number[], dur: number, vol: number, type: OscillatorType = 'sawtooth', gap = 0) {
    notes.forEach((n, i) => this.tone(type, 440 * Math.pow(2, (n - 69) / 12), 440 * Math.pow(2, (n - 69) / 12), dur, vol, { at: i * gap, attack: 0.012, wet: true, filter: 3200 }));
  }

  // ------------------------------------------------------------------------------------------ menus

  tick() {
    this.tone('square', 1500, 1900, 0.035, 0.05, { filter: 5000 });
  }
  press() {
    this.tone('square', 640, 1280, 0.07, 0.08, { filter: 4000 });
    this.hiss('highpass', 5000, 8000, 0.7, 0.05, 0.05);
  }
  deny() {
    this.tone('square', 190, 130, 0.14, 0.09, { filter: 1200 });
  }
  buy() {
    this.chord([72, 76, 79, 84], 0.4, 0.07, 'triangle', 0.05);
    this.hiss('highpass', 6000, 9000, 1, 0.25, 0.05, { at: 0.1 });
  }
  medal(n: number) {
    this.chord([[60, 64, 67], [62, 66, 69], [64, 68, 71, 76]][clamp(n - 1, 0, 2)], 0.9, 0.09, 'sawtooth', 0.09);
    this.boom(0.35);
  }
  record() {
    this.chord([67, 71, 74, 79, 83, 86], 1.3, 0.08, 'sawtooth', 0.08);
  }

  // ------------------------------------------------------------------------------------------ the run

  engine(on: boolean) {
    const c = this.ctx;
    if (!c) return;
    if (!on) {
      const e = this.eng;
      if (!e) return;
      this.eng = null;
      const t = c.currentTime;
      for (const g of [e.g, e.ng, e.wg]) g.gain.setTargetAtTime(0, t, 0.08);
      for (const s of [e.o1, e.o2, e.sub, ...e.src]) s.stop(t + 0.6);
      return;
    }
    if (this.eng) return;
    const osc = (type: OscillatorType, f: number) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.start();
      return o;
    };
    const wind = () => {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.start();
      return s;
    };
    const flt = (type: BiquadFilterType, f: number, q: number) => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const vol = () => {
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(this.sfx);
      return g;
    };
    const o1 = osc('sawtooth', 70);
    const o2 = osc('sawtooth', 70.8);
    const sub = osc('sine', 35);
    const f = flt('lowpass', 500, 4);
    const g = vol();
    o1.connect(f);
    o2.connect(f);
    sub.connect(f);
    f.connect(g);
    const n1 = wind();
    const nf = flt('bandpass', 900, 0.8);
    const ng = vol();
    n1.connect(nf).connect(ng);
    const n2 = wind();
    const wf = flt('highpass', 2400, 0.5);
    const wg = vol();
    n2.connect(wf).connect(wg);
    this.eng = { o1, o2, sub, f, g, nf, ng, wf, wg, src: [n1, n2] };
  }

  /** Every frame: the engine and wind follow the craft. */
  fly(run: Run, dt: number) {
    const c = this.ctx;
    const e = this.eng;
    if (!c || !e) return;
    const t = c.currentTime;
    const v = clamp(run.v / FLY.boost, 0, 1.25);
    const push = run.boosting || run.padT > 0 || run.overT > 0 ? 1 : 0;
    const dead = run.wreckT > 0 || run.state === 'dead' ? 0 : 1;
    const f = 46 + v * 92 + push * 26 + Math.abs(run.vx) * 0.35;
    e.o1.frequency.setTargetAtTime(f, t, 0.05);
    e.o2.frequency.setTargetAtTime(f * 1.507 + (run.overT > 0 ? 8 : 0), t, 0.05);
    e.sub.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    e.f.frequency.setTargetAtTime(260 + v * 900 + push * 1300, t, 0.07);
    e.g.gain.setTargetAtTime(dead * (0.055 + v * 0.05 + push * 0.035), t, 0.06);
    e.nf.frequency.setTargetAtTime(420 + v * 1300 + push * 900, t, 0.08);
    e.ng.gain.setTargetAtTime(dead * (0.03 + v * 0.06 + push * 0.07), t, 0.07);
    e.wg.gain.setTargetAtTime(dead * clamp(v - 0.45, 0, 1) * 0.06, t, 0.1);
    this.scrapeT -= dt;
    if (run.scraping && this.scrapeT <= 0) {
      this.scrapeT = 0.07;
      this.hiss('bandpass', 3000 + Math.random() * 2600, 2200, 5, 0.1, 0.16, { pan: Math.sign(run.x) * 0.5 });
    }
    if (run.shield < run.kit.shield * 0.28 && run.state === 'go' && this.once('low', 0.62)) this.tone('square', 880, 880, 0.08, 0.035, { filter: 2500 });
    if (run.gustT > 0 && this.once('gust', 0.5)) this.hiss('bandpass', 300, 1200, 1.4, 0.8, 0.3, { attack: 0.3, pan: -Math.sign(run.gust) * 0.6 });
    this.cellT -= dt;
    if (this.cellT <= 0) this.cellN = 0;
  }

  /** Set pieces: something groans, it comes, it hits. Each has its own voice over the same three beats. */
  private scene(id: string, what: number) {
    const wet = { wet: true };
    if (what === 1) {
      // The sirens and the ground both start at once. The rumbles last until it hits, however fast the game runs.
      const k = 1 / TEMPO;
      this.tone('sine', 34, 58, 5.5 * k, 0.42, { attack: 3.6 * k });
      this.hiss('lowpass', 120, 700, 1, 5.8 * k, 0.42, { attack: 4.4 * k });
      if (id === 'leviathan') {
        this.tone('sine', 130, 72, 2.6, 0.3, { attack: 0.7, ...wet });
        this.tone('triangle', 196, 98, 3, 0.12, { at: 0.5, attack: 0.9, ...wet });
      } else if (id === 'colossus') {
        this.tone('sawtooth', 62, 38, 2.8, 0.26, { attack: 0.8, filter: 420, ...wet });
        this.tone('sawtooth', 94, 55, 2.4, 0.14, { at: 0.4, attack: 0.7, filter: 640, ...wet });
      } else if (id === 'barrel') this.hiss('bandpass', 260, 900, 0.8, 5 * k, 0.34, { attack: 3.4 * k, ...wet });
      else if (id === 'dreadnought' || id === 'moonstrike') this.tone('sawtooth', 300, 70, 6 * k, 0.12, { attack: 2.4 * k, filter: 900, ...wet });
      else
        for (let i = 0; i < 3; i++) {
          // Steel under more load than it was ever meant to take.
          this.tone('sawtooth', 210 + i * 37, 120 + i * 20, 1.5, 0.1, { at: i * 1.1, attack: 0.5, filter: 900, ...wet });
          this.tone('triangle', 720 - i * 90, 380, 1.1, 0.05, { at: 0.3 + i * 1.2, attack: 0.3, ...wet });
        }
      for (let i = 0; i < 4; i++) this.tone('square', i % 2 ? 466 : 587, i % 2 ? 466 : 587, 0.34, 0.045, { at: 0.2 + i * 0.42, filter: 1800, wet: true });
      return;
    }
    if (what !== 2) return;
    this.boom(1.4);
    this.tone('sine', 88, 24, 2.6, 0.55);
    this.hiss('lowpass', 2600, 90, 0.7, 3.2, 0.55, wet);
    for (let i = 1; i < 5; i++) this.tone('sine', 90 - i * 9, 32, 0.5, 0.26, { at: 0.18 * i + Math.random() * 0.1 });
    if (id === 'flood' || id === 'barrel' || id === 'leviathan') this.hiss('bandpass', 1500, 420, 0.6, 4, 0.36, { attack: 0.1, ...wet });
    else if (id === 'topple' || id === 'derail') for (let i = 0; i < 12; i++) this.tone('sine', 1900 + Math.random() * 3400, 900, 0.3, 0.04, { at: 0.1 + Math.random() * 1.1, wet: true });
    else if (id === 'tether') for (let i = 0; i < 4; i++) this.tone('sawtooth', 1500 - i * 220, 160, 0.5, 0.09, { at: i * 0.2, filter: 4200, wet: true });
    else this.chord([33, 40, 45, 52], 2.6, 0.09, 'sawtooth', 0.02);
  }

  event(run: Run, e: Ev) {
    if (!this.ctx) return;
    const pan = clamp((e.x - run.x) / 26, -0.8, 0.8);
    switch (e.kind) {
      case 'count':
        this.tone('square', 392, 392, 0.16, 0.12, { filter: 2400, wet: true });
        this.tone('sine', 98, 60, 0.3, 0.3);
        break;
      case 'go':
        this.chord([62, 69, 74, 78], 0.8, 0.1, 'sawtooth');
        this.boom(0.8);
        this.hiss('bandpass', 400, 4200, 1, 0.9, 0.25, { attack: 0.05 });
        break;
      case 'missile': {
        // The sound you'll hear most: a soft thump and a short rush, never quite the same twice.
        const p = 1 + (Math.random() - 0.5) * 0.14;
        this.hiss('bandpass', 700 * p, 2300 * p, 1.2, 0.3, 0.13, { attack: 0.012 });
        this.tone('sine', 190 * p, 70, 0.12, 0.17);
        this.tone('sawtooth', 150 * p, 380 * p, 0.22, 0.035, { filter: 1600 });
        break;
      }
      case 'bubble':
        this.tone('sine', 240, 720, 0.16, 0.16, { attack: 0.01, wet: true });
        this.hiss('bandpass', 900, 3400, 2, 0.22, 0.1, { attack: 0.02 });
        break;
      case 'parry':
        // Glass that held. A perfect one rings.
        this.tone('triangle', 1300, 2100, 0.18, 0.18, { wet: true });
        this.hiss('highpass', 5200, 2600, 0.8, 0.12, 0.16);
        this.tone('sine', 150, 55, 0.2, 0.26);
        if (e.b) this.chord([84, 91, 96], 0.5, 0.055, 'triangle', 0.03);
        break;
      case 'empty':
        this.tone('square', 260, 220, 0.05, 0.07, { filter: 2000 });
        break;
      case 'hit':
        if (e.id === 'guard') {
          if (this.once('guard', 0.05)) this.tone('triangle', 2600, 1900, 0.09, 0.07);
        } else if (this.once('hit', 0.028)) {
          // The tick you play for.
          this.tone('square', 2100, 1500, 0.035, 0.075, { filter: 6500 });
          this.tone('sine', 320, 160, 0.05, 0.12);
        }
        break;
      case 'kill':
      case 'bosskill': {
        const big = e.id !== 'sidekick';
        this.boom(e.kind === 'bosskill' ? 1.35 : big ? 1 : 0.55, pan);
        this.tone('square', 1200, 2400, 0.09, 0.09, { filter: 7000, at: 0.02 });
        this.tone('square', 1800, 3600, 0.12, 0.08, { filter: 8000, at: 0.08 });
        if (big) this.chord([57, 64, 69, 76], 1.1, 0.075, 'sawtooth', 0.05);
        if (e.kind === 'bosskill') {
          this.chord([45, 57, 64, 69, 73, 76, 81], 2.4, 0.085, 'sawtooth', 0.12);
          for (let i = 0; i < 6; i++) setTimeout(() => this.boom(0.9), 160 + i * 230);
        }
        break;
      }
      case 'pop':
        this.boom(e.id === 'clone' ? 0.35 : 0.55, pan);
        if (e.id === 'shard' || e.id === 'mirror') for (let i = 0; i < 5; i++) this.tone('sine', 2400 + Math.random() * 3000, 1500, 0.22, 0.05, { at: i * 0.028, pan, wet: true });
        break;
      case 'boom':
        if (this.once('boom', 0.05)) this.boom(0.25 + e.a * 0.5, pan);
        break;
      case 'reflect':
        if (this.once('reflect', 0.06)) this.tone('sine', 3400, 2100, 0.2, 0.07, { pan, wet: true });
        break;
      case 'crash':
        this.boom(0.95);
        this.hiss('bandpass', 2400, 300, 2, 0.5, 0.4);
        this.tone('sawtooth', 220, 40, 0.45, 0.2, { filter: 900 });
        break;
      case 'hurt':
        // Shield taking it: glassy, with a buzz under.
        this.tone('triangle', 900, 260, 0.22, 0.16, { wet: true });
        this.hiss('highpass', 3800, 1800, 1.5, 0.18, 0.14);
        break;
      case 'wreck':
      case 'dead':
        this.boom(1.4);
        for (let i = 0; i < 7; i++) this.tone('sine', 1500 + Math.random() * 2500, 500, 0.5, 0.06, { at: i * 0.05, wet: true });
        this.tone('sawtooth', 320, 28, 1.3, 0.2, { filter: 1100 });
        break;
      case 'respawn':
        this.tone('sine', 180, 900, 0.5, 0.14, { attack: 0.1 });
        break;
      case 'near':
        this.hiss('bandpass', 3800, 500, 1.1, 0.26, 0.34, { attack: 0.015, pan: e.b * 0.85 });
        this.tone('triangle', 1250, 1700, 0.08, 0.06, { at: 0.03 });
        break;
      case 'cell': {
        // A run of cells climbs a scale.
        const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
        const n = 74 + scale[Math.min(this.cellN, scale.length - 1)];
        this.cellN++;
        this.cellT = 0.7;
        const f = 440 * Math.pow(2, (n - 69) / 12);
        this.tone('triangle', f, f, 0.13, 0.075);
        this.tone('sine', f * 2, f * 2, 0.08, 0.03, { at: 0.02 });
        break;
      }
      case 'ring':
        this.chord([74, 81, 86], 0.35, 0.05, 'triangle', 0.03);
        this.hiss('bandpass', 700, 3800, 1.2, 0.35, 0.2, { attack: 0.03 });
        break;
      case 'pad':
        this.hiss('bandpass', 500, 3400, 1.1, 0.5, 0.3, { attack: 0.02 });
        this.tone('sawtooth', 160, 640, 0.35, 0.1, { filter: 2600 });
        break;
      case 'repair':
        this.chord([72, 76, 79, 84], 0.4, 0.06, 'sine', 0.05);
        break;
      case 'ammo':
        for (let i = 0; i < 3; i++) this.tone('square', 480 + i * 120, 480 + i * 120, 0.06, 0.07, { at: i * 0.07, filter: 3000 });
        break;
      case 'hop':
        this.tone('sine', 190, 460, 0.18, 0.13);
        this.hiss('lowpass', 1100, 300, 0.7, 0.2, 0.14);
        break;
      case 'land':
        if (e.a > 0.4) this.tone('sine', 120, 45, 0.18, 0.2 * e.a);
        break;
      case 'slam':
        this.boom(0.75);
        this.tone('square', 90, 34, 0.35, 0.2, { filter: 500 });
        break;
      case 'roll':
        this.hiss('bandpass', 900, 2700, 1.6, 0.4, 0.26, { attack: 0.09, pan: e.a * 0.4 });
        break;
      case 'deflect':
        this.tone('triangle', 1700, 3100, 0.16, 0.16, { wet: true });
        this.tone('square', 850, 1550, 0.1, 0.07, { filter: 5000 });
        break;
      case 'boost':
        this.hiss('bandpass', 300, 2600, 0.9, 0.55, 0.3, { attack: 0.03 });
        this.tone('sine', 80, 180, 0.3, 0.22);
        break;
      case 'drift':
      case 'launch':
        this.hiss('bandpass', 600, 4200, 1, 0.5, 0.3, { attack: 0.02 });
        this.tone('sawtooth', 220, 880, 0.25, 0.09, { filter: 3400 });
        break;
      case 'over':
        this.boom(1);
        this.chord([50, 57, 62, 66, 69, 74], 1.5, 0.085, 'sawtooth', 0.035);
        this.hiss('bandpass', 200, 6000, 0.8, 1.2, 0.3, { attack: 0.2 });
        break;
      case 'overend':
        this.tone('sawtooth', 700, 90, 0.7, 0.12, { filter: 1800 });
        break;
      case 'corner':
        this.chord([69, 73, 76, 81], 0.4, 0.05, 'triangle', 0.045);
        break;
      case 'mult':
        this.tone('square', 520 + e.a * 90, 780 + e.a * 130, 0.1, 0.07, { filter: 5000 });
        break;
      case 'sector':
        this.chord([76, 83], 0.4, 0.06, 'square', 0.08);
        break;
      case 'finish':
        this.chord([57, 64, 69, 73, 76, 81], 2, 0.09, 'sawtooth', 0.06);
        this.boom(0.8);
        break;
      case 'meet':
        if (e.id === 'sidekick') {
          this.tone('square', 520, 660, 0.09, 0.05, { filter: 3000 });
          break;
        }
        // Villain on deck: a low brass stab and a sub drop.
        this.chord(e.a ? [33, 45, 48, 51] : [41, 48, 53, 56], e.a ? 1.9 : 1.0, 0.11, 'sawtooth');
        this.tone('sine', 130, 32, e.a ? 1.6 : 0.9, 0.5);
        break;
      case 'phase':
        this.boom(1.1);
        this.chord([34, 46, 49, 52, 58], 1.6, 0.11, 'sawtooth', 0.03);
        break;
      case 'attack': {
        // Each kind of trouble announces itself the same way every time.
        const id = e.id;
        if (id === 'flip') {
          this.tone('sine', 900, 60, 0.9, 0.22, { wet: true });
          this.tone('triangle', 60, 700, 0.9, 0.1);
        } else if (id === 'strikes' || id === 'meteors') this.hiss('highpass', 1200, 6500, 2, 0.9, 0.13, { attack: 0.5 });
        else if (id === 'ice') for (let i = 0; i < 6; i++) this.tone('sine', 1800 + Math.random() * 2400, 1200, 0.35, 0.045, { at: i * 0.07, wet: true });
        else if (id === 'beams') this.tone('sawtooth', 220, 880, 0.9, 0.09, { filter: 2400, attack: 0.6 });
        else if (id === 'shock' || id === 'sweep' || id === 'slam') this.tone('sawtooth', 70, 150, 0.75, 0.2, { filter: 700, attack: 0.5 });
        else if (id === 'dash') this.tone('square', 1100, 2400, 0.35, 0.06, { filter: 5000 });
        else if (id === 'wells') this.tone('sine', 70, 40, 1.4, 0.3, { attack: 0.4 });
        else this.tone('triangle', 420, 300, 0.2, 0.08, { wet: true });
        break;
      }
      case 'foebolt':
        if (this.once('fb', 0.05)) this.tone('sawtooth', 520, 150, 0.2, 0.075, { filter: 2200, pan });
        break;
      case 'strike':
        this.hiss('highpass', 900, 300, 0.6, 0.5, 0.42, { pan, wet: true });
        this.boom(0.8, pan);
        break;
      case 'quake':
        this.boom(1.05, pan);
        break;
      case 'rip':
        this.hiss('bandpass', 160, 900, 2, 0.8, 0.42, { attack: 0.2, pan });
        break;
      case 'spike':
        if (this.once('spike', 0.04)) this.hiss('bandpass', 1800, 500, 2, 0.16, 0.22, { pan });
        break;
      case 'blink':
        this.tone('sine', 700, 2600, 0.14, 0.09, { pan, wet: true });
        break;
      case 'warp':
        this.hiss('bandpass', 200, 5000, 0.8, 2.4, 0.4, { attack: 1.2 });
        this.chord([50, 57, 64, 69, 76], 2.6, 0.08, 'sawtooth', 0.12);
        break;
      case 'scene':
        this.scene(e.id, e.a);
        break;
      case 'thud':
        this.boom(0.85, pan);
        this.hiss('bandpass', 700, 180, 1.4, 0.5, 0.3, { pan });
        break;
      case 'leap':
        this.hiss('bandpass', 300, 3800, 0.9, 1.4, 0.34, { attack: 0.08 });
        this.tone('sine', 70, 210, 1.1, 0.3, { attack: 0.05 });
        this.chord([50, 57, 62, 69], 1.3, 0.06, 'sawtooth', 0.05);
        break;
      case 'radio':
        // Squelch: somebody has pressed the button.
        this.hiss('bandpass', 2600, 2200, 3, 0.09, 0.09);
        this.tone('square', 1180, 1180, 0.05, 0.035, { filter: 3200, at: 0.07 });
        break;
      case 'pass':
        // Going by: their engine drops past your ear.
        this.hiss('bandpass', 2600, 420, 1, 0.42, 0.36, { attack: 0.03, pan: e.b * 0.9 });
        this.tone('sawtooth', 430, 150, 0.42, 0.1, { filter: 1700, attack: 0.05, pan: e.b * 0.9 });
        if (e.a > 0) this.chord([74, 81], 0.24, 0.05, 'triangle', 0.05);
        break;
      case 'passed':
        this.hiss('bandpass', 500, 2400, 1, 0.45, 0.3, { attack: 0.12, pan: e.b * 0.9 });
        this.tone('sawtooth', 170, 420, 0.45, 0.1, { filter: 1500, attack: 0.1, pan: e.b * 0.9 });
        break;
      case 'draft':
        this.hiss('bandpass', 900, 2100, 2.2, 0.7, 0.13, { attack: 0.35 });
        break;
      case 'sling':
        this.hiss('bandpass', 700, 5200, 1, 0.45, 0.34 * e.b, { attack: 0.02 });
        this.tone('sawtooth', 200, 980, 0.28, 0.1 * e.b, { filter: 3600 });
        break;
      case 'swipe':
        this.tone('square', 210, 90, 0.14, 0.2, { filter: 1300, pan });
        this.hiss('bandpass', 3400, 1500, 4, 0.24, 0.26, { pan });
        this.tone('triangle', 1700, 1250, 0.18, 0.06, { pan, wet: true });
        break;
      case 'spin':
        this.boom(e.b ? 0.6 : 0.3, pan);
        this.tone('sawtooth', 700, 160, 0.6, 0.09, { filter: 2000, pan });
        if (e.b) this.tone('square', 1200, 2400, 0.1, 0.08, { filter: 7000, at: 0.03 });
        break;
      case 'earn':
        // Three steps up, each streak a rung higher: you've got something.
        this.chord([[64, 71, 76], [66, 73, 78, 85], [62, 69, 74, 78, 86]][e.a] ?? [64], 0.7, 0.075, 'square', 0.07);
        break;
      case 'streak':
        if (e.a === 0) {
          // Two little engines arriving, one after the other.
          for (const at of [0, 0.14]) this.tone('sawtooth', 380, 1250, 0.38, 0.08, { filter: 3600, at, pan: at ? 0.6 : -0.6 });
          this.chord([76, 83, 88], 0.35, 0.05, 'triangle', 0.06);
        } else if (e.a === 1) {
          // The loudest silence there is: everything sucked out, then a long soft fall.
          this.tone('sine', 1400, 40, 1.5, 0.32, { wet: true });
          this.hiss('lowpass', 5200, 120, 0.8, 1.6, 0.4, { attack: 0.02, wet: true });
          this.boom(0.9);
        } else {
          // A held breath...
          this.tone('sawtooth', 60, 480, 1.15, 0.13, { filter: 1500, attack: 0.9 });
          this.hiss('bandpass', 300, 6000, 1.4, 1.15, 0.24, { attack: 1.0 });
          this.chord([50, 57, 62, 66], 1.2, 0.05, 'sawtooth', 0);
          // ...and morning.
          for (const n of [38, 50, 57, 62, 66, 69, 74]) this.tone('sawtooth', 440 * Math.pow(2, (n - 69) / 12), 440 * Math.pow(2, (n - 69) / 12), 3.6, 0.06, { at: 1.15, attack: 0.04, wet: true, filter: 2600 });
          this.tone('sine', 72, 27, 4.4, 0.5, { at: 1.15 });
          this.hiss('lowpass', 1500, 240, 0.8, 4.4, 0.34, { at: 1.15, attack: 0.05 });
        }
        break;
      case 'streakend':
        if (e.a === 0) this.tone('sawtooth', 1100, 420, 0.4, 0.05, { filter: 2600 });
        break;
      case 'dayhit':
        if (this.once('day', 0.3)) this.boom(0.8, Math.random() - 0.5);
        break;
      case 'escape':
        this.chord([57, 56, 52], 0.5, 0.08, 'sawtooth', 0.16);
        break;
      default:
    }
  }

  destroy() {
    this.music?.stop();
    this.eng = null;
    const c = this.ctx;
    this.ctx = null;
    if (c) void c.close();
  }
}
