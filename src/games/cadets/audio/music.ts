// The soundtrack: a small sequencer playing synths and drums, one score per world and one for the hangar. It writes a
// bar at a time a moment ahead of the clock, and what it writes depends on how hot things are: calm is bass and pulse,
// a good chain brings the drums and arpeggio in, and a boss gets everything at once.

import { clamp, clamp01, damp, rng } from '../core/math.ts';
import type { WorldId } from '../core/tracks.ts';

export type Score = WorldId | 'hangar';

interface Song {
  bpm: number;
  root: number;
  /** Semitones of the scale. */
  scale: readonly number[];
  /** Chord roots by scale degree, one a bar. */
  chords: readonly number[];
  /** Sixteenth patterns: x hits, . rests, o is softer. */
  kick: string;
  snare: string;
  hat: string;
  /** Scale steps over the chord, by eighth or sixteenth; - rests. */
  bass: readonly (number | null)[];
  arp: readonly (number | null)[];
  lead: readonly (number | null)[];
  bassWave: OscillatorType;
  arpWave: OscillatorType;
  bright: number;
  swing: number;
}
const _ = null;
const SONGS: Record<Score, Song> = {
  halcyon: { bpm: 124, root: 45, scale: [0, 2, 3, 5, 7, 8, 10], chords: [0, 5, 2, 6], kick: 'x...x...x...x...', snare: '....x.......x..o', hat: '..x...x...x...x.', bass: [0, 0, _, 0, 0, _, 0, 4, 0, 0, _, 0, 7, _, 4, 2], arp: [0, 2, 4, 7, 4, 2, 7, 9, 0, 2, 4, 7, 9, 7, 4, 2], lead: [7, _, _, _, 9, _, 8, _, 7, _, _, 4, _, _, 5, _], bassWave: 'sawtooth', arpWave: 'square', bright: 1, swing: 0 },
  halo: { bpm: 134, root: 38, scale: [0, 2, 3, 5, 7, 9, 10], chords: [0, 0, 3, 4], kick: 'x..x..x...x.x...', snare: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx', bass: [0, _, 0, 7, _, 0, _, 0, 0, _, 3, _, 0, _, 7, 4], arp: [0, 4, 7, 11, 7, 4, 0, 4, 7, 11, 14, 11, 7, 4, 7, 4], lead: [11, _, _, _, _, _, 10, _, 9, _, _, _, 7, _, _, _], bassWave: 'sawtooth', arpWave: 'triangle', bright: 1.2, swing: 0 },
  abyss: { bpm: 112, root: 41, scale: [0, 2, 3, 5, 7, 8, 11], chords: [0, 3, 5, 4], kick: 'x.....x.x.......', snare: '....x..o....x...', hat: 'x.x.x.x.x.x.x.xx', bass: [0, _, _, 0, _, _, 4, _, 0, _, _, 7, _, 4, _, 2], arp: [0, _, 4, _, 7, _, 9, 7, _, 4, _, 7, _, 11, _, 9], lead: [4, _, _, 7, _, _, 9, _, _, _, 8, _, 7, _, _, _], bassWave: 'triangle', arpWave: 'sine', bright: 0.8, swing: 0.12 },
  ember: { bpm: 128, root: 40, scale: [0, 1, 4, 5, 7, 8, 10], chords: [0, 1, 0, 6], kick: 'x..x..x.x..x..x.', snare: '....x.......x.xx', hat: 'x.xox.xox.xox.xo', bass: [0, _, 0, 0, _, 0, 1, _, 0, _, 0, 0, _, 4, 1, _], arp: [0, 1, 4, 7, 4, 1, 0, 4, 7, 8, 7, 4, 1, 4, 1, 0], lead: [7, _, 8, 7, _, _, 4, _, 5, _, 4, _, 1, _, 0, _], bassWave: 'square', arpWave: 'sawtooth', bright: 1.1, swing: 0 },
  hangar: { bpm: 96, root: 45, scale: [0, 2, 3, 5, 7, 9, 10], chords: [0, 3, 5, 4], kick: 'x.......x.......', snare: '........o.......', hat: '....o.......o...', bass: [0, _, _, _, _, _, 0, _, _, _, 4, _, _, _, _, _], arp: [0, _, 4, _, 7, _, 9, _, 11, _, 9, _, 7, _, 4, _], lead: [_, _, _, _, 11, _, _, _, _, _, 9, _, _, _, _, _], bassWave: 'triangle', arpWave: 'triangle', bright: 0.6, swing: 0 },
};
const AHEAD = 0.18;

export class Music {
  private timer = 0;
  private song: Song | null = null;
  private name: Score | '' = '';
  private step = 0;
  private next = 0;
  private heat = 0;
  private want = 0;
  private boss = false;
  private bus: GainNode;
  private lp: BiquadFilterNode;
  private pump: GainNode;
  private echo: DelayNode;
  private r = rng(9);
  /** Time of the last kick, for lights that move with it. */
  kickAt = 0;

  constructor(private ctx: AudioContext, out: AudioNode, private noise: AudioBuffer) {
    this.bus = ctx.createGain();
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 9000;
    // Everything but the drums breathes with the kick.
    this.pump = ctx.createGain();
    this.pump.connect(this.lp).connect(this.bus);
    this.bus.connect(out);
    this.echo = ctx.createDelay(1);
    const fb = ctx.createGain();
    fb.gain.value = 0.36;
    const eg = ctx.createGain();
    eg.gain.value = 0.3;
    this.echo.connect(fb).connect(this.echo);
    this.echo.connect(eg).connect(this.lp);
  }

  play(name: Score) {
    if (this.name === name && this.timer) return;
    this.name = name;
    this.song = SONGS[name];
    this.step = 0;
    this.next = this.ctx.currentTime + 0.08;
    this.echo.delayTime.value = (60 / this.song.bpm) * 0.75;
    this.bus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.bus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.2);
    if (!this.timer) this.timer = window.setInterval(() => this.fill(), 45);
  }
  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    this.name = '';
  }
  fade(to: number, t = 0.5) {
    this.bus.gain.setTargetAtTime(to, this.ctx.currentTime, t);
  }
  /** 0 calm .. 1 flat out; a boss is always everything. */
  mood(heat: number, boss: boolean, dt: number) {
    this.want = clamp01(heat);
    this.boss = boss;
    this.heat = damp(this.heat, boss ? 1 : this.want, 1.1, dt);
    this.lp.frequency.setTargetAtTime(2600 + this.heat * 11000, this.ctx.currentTime, 0.2);
  }
  /** 1 on the beat, falling to 0. */
  beat(): number {
    return clamp(1 - (this.ctx.currentTime - this.kickAt) * 5, 0, 1);
  }

  private fill() {
    const s = this.song;
    if (!s || this.ctx.state !== 'running') return;
    const six = 60 / s.bpm / 4;
    // Come back in time after the tab was away, not all at once.
    if (this.next < this.ctx.currentTime - 0.5) this.next = this.ctx.currentTime + 0.05;
    while (this.next < this.ctx.currentTime + AHEAD) {
      this.write(s, this.step, this.next + (this.step % 2 ? s.swing * six : 0), six);
      this.step++;
      this.next += six;
    }
  }
  private hz(s: Song, deg: number, oct = 0): number {
    const n = s.scale.length;
    const o = Math.floor(deg / n);
    return 440 * Math.pow(2, (s.root + s.scale[((deg % n) + n) % n] + 12 * (o + oct) - 69) / 12);
  }

  private write(s: Song, step: number, t: number, six: number) {
    const h = this.heat;
    const i = step % 16;
    const bar = Math.floor(step / 16);
    const chord = s.chords[bar % s.chords.length];
    const calm = this.name === 'hangar';
    const fillBar = bar % 8 === 7 && i >= 12;
    const k = s.kick[i];
    if (k === 'x' || (this.boss && i % 4 === 0)) this.kick(t, calm ? 0.5 : 0.85);
    if (!calm && (h > 0.12 || bar % 16 > 3)) {
      const q = s.snare[i];
      if (q !== '.') this.snare(t, q === 'x' ? 0.4 : 0.16);
      if (fillBar && h > 0.3) this.snare(t, 0.16 + (i - 12) * 0.07);
    }
    if (h > 0.22 || calm) {
      const q = s.hat[i];
      if (q !== '.') this.hat(t, (q === 'x' ? 0.13 : 0.07) * (calm ? 0.6 : 1), i % 8 === 6 && h > 0.6);
    } else if (i % 4 === 2) this.hat(t, 0.07, false);
    const b = s.bass[i];
    if (b !== null) this.synth(s.bassWave, this.hz(s, chord + b, -1), t, six * (calm ? 3 : 1.15), calm ? 0.16 : 0.23, (300 + 1500 * h) * s.bright, true, 0);
    if (h > 0.3 || calm || bar % 8 > 5) {
      const a = s.arp[(i + (bar % 2) * 3) % 16];
      if (a !== null) this.synth(s.arpWave, this.hz(s, chord + a, 1), t, six * 1.5, (calm ? 0.05 : 0.035 + 0.035 * h), (1300 + 4200 * h) * s.bright, false, (i % 2 ? 0.4 : -0.4));
    }
    // A pad under each bar, thicker as it heats up.
    if (i === 0) for (const [n, d] of [[0, -0.5], [2, 0], [4, 0.5]] as const) this.pad(this.hz(s, chord + n, 0), t, six * 16, 0.03 + 0.012 * h, 500 + 1500 * h * s.bright, d);
    if ((h > 0.55 && bar % 4 > 1) || (this.boss && bar % 2) || (calm && bar % 4 === 3)) {
      const l = s.lead[i];
      if (l !== null) this.synth('sawtooth', this.hz(s, chord + l, 1), t, six * 2.6, calm ? 0.03 : 0.055, 2600 * s.bright + 1600 * h, false, 0.1, true);
    }
    if (this.boss && i % 8 === 0) this.synth('sawtooth', this.hz(s, chord, -1), t, six * 5, 0.1, 900, false, 0);
    // A crash at the top of every eighth bar once it's going.
    if (i === 0 && bar % 8 === 0 && h > 0.35) this.crash(t);
    void this.r;
  }

  private env(t: number, a: number, dur: number, v: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }
  private synth(w: OscillatorType, f: number, t: number, dur: number, v: number, cut: number, bass: boolean, pan: number, echo = !bass) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = w;
    o.frequency.value = f;
    const fl = c.createBiquadFilter();
    fl.type = 'lowpass';
    fl.Q.value = bass ? 7 : 3;
    fl.frequency.setValueAtTime(cut * 2.4, t);
    fl.frequency.exponentialRampToValueAtTime(Math.max(80, cut * 0.6), t + dur);
    const g = this.env(t, 0.006, dur, v);
    o.connect(fl).connect(g);
    let end: AudioNode = g;
    if (pan) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      end = p;
    }
    end.connect(this.pump);
    if (echo) end.connect(this.echo);
    if (bass) {
      const s = c.createOscillator();
      s.type = 'sine';
      s.frequency.value = f;
      const sg = this.env(t, 0.006, dur, v * 0.9);
      s.connect(sg).connect(this.pump);
      s.start(t);
      s.stop(t + dur + 0.02);
      s.onended = () => sg.disconnect();
    }
    o.start(t);
    o.stop(t + dur + 0.02);
    o.onended = () => {
      end.disconnect();
      g.disconnect();
    };
  }
  private pad(f: number, t: number, dur: number, v: number, cut: number, pan: number) {
    const c = this.ctx;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    const fl = c.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = cut;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.1);
    for (const d of [-6, 6]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      o.connect(fl);
      o.start(t);
      o.stop(t + dur * 1.12);
      o.onended = () => p.disconnect();
    }
    fl.connect(g).connect(p).connect(this.pump);
  }
  private kick(t: number, v: number) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(43, t + 0.11);
    const g = this.env(t, 0.002, 0.3, v);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 0.32);
    o.onended = () => g.disconnect();
    this.burst(t, 0.012, 0.2 * v, 'highpass', 2500);
    this.kickAt = t;
    const p = this.pump.gain;
    p.setValueAtTime(0.42, t);
    p.linearRampToValueAtTime(1, t + 0.2);
  }
  private burst(t: number, dur: number, v: number, type: BiquadFilterType, f: number) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const fl = this.ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    const g = this.env(t, 0.001, Math.max(0.01, dur), v);
    s.connect(fl).connect(g).connect(this.bus);
    s.start(t, Math.random() * 1.5, dur + 0.05);
    s.onended = () => g.disconnect();
  }
  private snare(t: number, v: number) {
    this.burst(t, 0.17, v, 'highpass', 1500);
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(230, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.09);
    const g = this.env(t, 0.001, 0.12, v * 0.8);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 0.14);
    o.onended = () => g.disconnect();
  }
  private hat(t: number, v: number, open: boolean) {
    this.burst(t, open ? 0.2 : 0.04, v, 'highpass', 8000);
  }
  private crash(t: number) {
    this.burst(t, 1.1, 0.14, 'highpass', 5200);
  }
}
