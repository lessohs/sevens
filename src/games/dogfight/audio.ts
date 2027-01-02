// Every sound in Dogfight, made from scratch when the game loads: engines, guns, wind, explosions, a small band, and a
// lot of screaming.

import * as THREE from 'three';
import type { Core, News, Plane } from './core.ts';
import { rng } from './rules.ts';

type Shape = (t: number, r: () => number) => number;
const TAU = Math.PI * 2;
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();

/** A one-pole low-pass that remembers. */
const dull = (k: number) => {
  let y = 0;
  return (x: number) => (y += (x - y) * k);
};

const SOUNDS = {
  shot: [0.16, () => {
    const lp = dull(0.34), low = dull(0.06);
    return (t, r) => {
      const n = r() * 2 - 1;
      return lp(n) * Math.exp(-t * 52) * 1.5 + Math.sin(TAU * (150 * t - 320 * t * t)) * Math.exp(-t * 30) * 0.9 + low(n) * Math.exp(-t * 20) * 1.2;
    };
  }],
  hit: [0.18, () => {
    const lp = dull(0.5);
    return (t, r) => (lp(r() * 2 - 1) * Math.exp(-t * 60) + Math.sin(TAU * 640 * t) * Math.exp(-t * 34) * 0.4 + Math.sin(TAU * 1730 * t) * Math.exp(-t * 50) * 0.25) * 1.1;
  }],
  ping: [0.5, () => (t) => (Math.sin(TAU * 2350 * t) + Math.sin(TAU * 3170 * t) * 0.6 + Math.sin(TAU * (4900 - t * 2000) * t) * 0.35) * Math.exp(-t * 13) * 0.42],
  tick: [0.07, () => (t) => (Math.sin(TAU * 1500 * t) + Math.sin(TAU * 2250 * t) * 0.6) * Math.exp(-t * 75) * 0.8],
  boom: [2.4, () => {
    const a = dull(0.16), b = dull(0.022), c = dull(0.5);
    return (t, r) => {
      const n = r() * 2 - 1, crackle = r() < 0.004 ? (r() - 0.5) * 3 : 0;
      return Math.tanh((a(n) * Math.exp(-t * 5) * 2.6 + b(n) * Math.exp(-t * 1.7) * 8 + Math.sin(TAU * (62 * t - 11 * t * t)) * Math.exp(-t * 3.3) * 1.1 + c(crackle) * Math.exp(-t * 1.8)) * 1.3);
    };
  }],
  splash: [1.5, () => {
    const a = dull(0.3), b = dull(0.05);
    return (t, r) => {
      const n = r() * 2 - 1;
      return (a(n) - b(n) * 0.5) * Math.min(1, t * 26) * Math.exp(-t * 3.6) * 1.35;
    };
  }],
  pop: [0.22, () => {
    const a = dull(0.7);
    return (t, r) => a(r() * 2 - 1) * Math.exp(-t * 110) * 1.7 + Math.sin(TAU * (900 * t - 2400 * t * t)) * Math.exp(-t * 26) * 0.55;
  }],
  bell: [1.3, () => (t) => (Math.sin(TAU * 880 * t) * Math.exp(-t * 4.4) + Math.sin(TAU * 1760 * t) * Math.exp(-t * 6) * 0.45 + Math.sin(TAU * 2637 * t) * Math.exp(-t * 9) * 0.3) * 0.5],
  gate: [0.5, () => (t) => {
    const f = t < 0.07 ? 659 : 988, u = t < 0.07 ? t : t - 0.07;
    return (Math.sin(TAU * f * t) + Math.sin(TAU * f * 2 * t) * 0.3) * Math.exp(-u * 9) * 0.42;
  }],
  whoosh: [0.55, () => {
    const a = dull(0.24), b = dull(0.03);
    return (t, r) => {
      const n = r() * 2 - 1;
      return (a(n) - b(n)) * Math.sin(Math.min(1, t / 0.55) * Math.PI) ** 2 * 1.5;
    };
  }],
  thunk: [0.4, () => {
    const a = dull(0.4);
    return (t, r) => a(r() * 2 - 1) * Math.exp(-t * 80) + Math.sin(TAU * (210 * t - 190 * t * t)) * Math.exp(-t * 13) * 0.9;
  }],
  twang: [0.6, () => (t) => Math.sin(TAU * (330 * t - 170 * t * t) + Math.sin(TAU * 31 * t) * 1.4) * Math.exp(-t * 7) * 0.7],
  squelch: [0.32, () => {
    const a = dull(0.2);
    return (t, r) => (a(r() * 2 - 1) * 1.2 + Math.sin(TAU * (190 + 420 * t) * t)) * Math.sin(Math.min(1, t / 0.32) * Math.PI) * 0.8;
  }],
  scrape: [0.6, () => {
    const a = dull(0.55), b = dull(0.12);
    return (t, r) => {
      const n = r() * 2 - 1;
      return (a(n) - b(n)) * (0.6 + 0.4 * Math.sin(t * 190)) * Math.exp(-t * 6.5) * 1.5;
    };
  }],
  sputter: [0.5, () => {
    const a = dull(0.2);
    return (t, r) => a(r() * 2 - 1) * (Math.sin(TAU * 17 * t) > 0.2 ? 1 : 0) * Math.exp(-t * 6) * 1.6;
  }],
  boost: [0.9, () => {
    const a = dull(0.12), b = dull(0.014);
    return (t, r) => {
      const n = r() * 2 - 1;
      return Math.tanh((a(n) * 2.2 - b(n)) * Math.min(1, t * 30) * Math.exp(-t * 3.8) * 1.7);
    };
  }],
  honk: [0.45, () => (t) => Math.tanh(Math.sin(TAU * (310 + 40 * Math.sin(t * 22)) * t) * 3) * Math.sin(Math.min(1, t / 0.45) * Math.PI) * 0.42 * (t % 0.24 < 0.19 ? 1 : 0.1)],
  thunder: [3.4, () => {
    const a = dull(0.02), b = dull(0.004);
    return (t, r) => {
      const n = r() * 2 - 1;
      return Math.tanh((a(n) * 5 + b(n) * 18) * (Math.exp(-t * 1.5) + 0.5 * Math.exp(-((t - 0.9) ** 2) * 7)) * Math.min(1, t * 14));
    };
  }],
  cheer: [2.6, () => {
    const a = dull(0.32), b = dull(0.09);
    return (t, r) => {
      const n = r() * 2 - 1;
      return (a(n) - b(n)) * Math.min(1, t * 3) * Math.exp(-Math.max(0, t - 0.8) * 1.6) * (0.75 + 0.25 * Math.sin(t * 43) * Math.sin(t * 29)) * 0.8;
    };
  }],
  rocket: [1.6, () => {
    const a = dull(0.3), b = dull(0.03);
    return (t, r) => {
      const n = r() * 2 - 1;
      return Math.tanh((a(n) * 1.6 + b(n) * 2.5) * Math.min(1, t * 40) * (Math.exp(-t * 2.4) + 0.25 * Math.exp(-t)) * 1.6 + Math.sin(TAU * (240 * t + 420 * t * t)) * Math.exp(-t * 4) * 0.22);
    };
  }],
  flare: [0.9, () => {
    const a = dull(0.6), b = dull(0.2);
    return (t, r) => {
      const n = r() * 2 - 1, k = t % 0.075;
      return (t < 0.45 ? a(n) * Math.exp(-k * 90) * 1.3 : 0) + (a(n) - b(n)) * Math.min(1, t * 9) * Math.exp(-t * 3.4) * 0.5;
    };
  }],
  alarm: [0.1, () => (t) => Math.tanh(Math.sin(TAU * 1180 * t) * 2.5) * Math.min(1, t * 200) * 0.3],
} satisfies Record<string, [number, () => Shape]>;
type SoundId = keyof typeof SOUNDS;

/** An engine you can hear: the sound of a plane, near or far, going past. */
class Engine {
  private low: OscillatorNode;
  private high: OscillatorNode;
  private chug: OscillatorNode;
  private chugGain: GainNode;
  private gain: GainNode;
  private tone: BiquadFilterNode;
  private hiss: GainNode;
  private pan: StereoPannerNode;

  constructor(private ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
    const c = ctx;
    this.gain = c.createGain();
    this.gain.gain.value = 0;
    this.pan = c.createStereoPanner();
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 700;
    this.tone.Q.value = 1.4;
    this.low = c.createOscillator();
    this.low.type = 'sawtooth';
    this.high = c.createOscillator();
    this.high.type = 'square';
    this.chug = c.createOscillator();
    this.chug.type = 'triangle';
    // The putt-putt: one oscillator opening and closing the other two.
    this.chugGain = c.createGain();
    this.chugGain.gain.value = 0.42;
    const body = c.createGain(), hg = c.createGain(), src = c.createBufferSource();
    body.gain.value = 0.62;
    hg.gain.value = 0.26;
    this.chug.connect(this.chugGain).connect(body.gain);
    this.low.connect(body);
    this.high.connect(hg).connect(body);
    src.buffer = noise;
    src.loop = true;
    this.hiss = c.createGain();
    this.hiss.gain.value = 0.2;
    src.connect(this.hiss).connect(body);
    body.connect(this.tone).connect(this.gain).connect(this.pan).connect(out);
    this.low.start();
    this.high.start();
    this.chug.start();
    src.start(0, Math.random() * 2);
  }

  /** `rev` about 0.5 idle .. 1 cruising .. 1.5 boosting; `shift` is the Doppler effect. */
  set(vol: number, rev: number, shift: number, pan: number, jet: boolean, bright: number) {
    const t = this.ctx.currentTime, f = (jet ? 128 : 58) * rev * shift;
    this.low.frequency.setTargetAtTime(f, t, 0.05);
    this.high.frequency.setTargetAtTime(f * (jet ? 3.02 : 1.503), t, 0.05);
    this.chug.frequency.setTargetAtTime(f * (jet ? 0.11 : 0.25), t, 0.05);
    this.chugGain.gain.setTargetAtTime(jet ? 0.06 : 0.42, t, 0.1);
    this.hiss.gain.setTargetAtTime(jet ? 0.95 : 0.2, t, 0.1);
    this.tone.frequency.setTargetAtTime((jet ? 1200 : 520) * rev * bright, t, 0.06);
    this.gain.gain.setTargetAtTime(vol, t, 0.06);
    this.pan.pan.setTargetAtTime(pan, t, 0.05);
  }
}

/** The band. Three tunes, all the same four players. */
const TUNES = {
  // A lazy swing for the deck.
  deck: { bpm: 126, swing: 0.62, bass: [0, 4, 7, 9, 5, 9, 12, 9, 2, 5, 9, 5, 7, 11, 14, 11], root: 43, lead: [12, -1, 16, 19, -1, 21, 19, -1, 17, -1, 14, -1, 16, 12, -1, -1, -1, 21, -1, 24, 21, -1, 19, 17, 14, -1, 17, 19, -1, -1, -1, -1], march: 0.25, vol: 0.5 },
  // Off we go.
  chase: { bpm: 164, swing: 0.5, bass: [0, 0, 7, 0, 5, 5, 12, 5, 0, 0, 7, 0, 7, 7, 14, 11], root: 41, lead: [24, 24, -1, 19, 24, -1, 28, -1, 29, 28, -1, 24, 21, -1, -1, -1, 24, 24, -1, 19, 24, -1, 28, 31, 29, -1, 26, 23, 24, -1, -1, -1], march: 0.9, vol: 0.34 },
  // Everyone's out to get you.
  fight: { bpm: 150, swing: 0.5, bass: [0, 0, 0, 1, 0, 0, 3, 1, 0, 0, 0, 1, 6, 6, 5, 3], root: 38, lead: [24, -1, -1, 25, -1, -1, 27, -1, 25, -1, -1, 24, -1, -1, -1, -1, 24, -1, -1, 25, -1, -1, 30, -1, 29, -1, 27, -1, 25, -1, -1, -1], march: 1, vol: 0.36 },
} as const;
export type Tune = keyof typeof TUNES;

export class Sound {
  private ctx: AudioContext;
  private out: GainNode;
  private band: GainNode;
  private bufs = {} as Record<SoundId, AudioBuffer>;
  private noise: AudioBuffer;
  private mine: Engine;
  private others: { e: Engine; id: number }[] = [];
  private wind: GainNode;
  private windTone: BiquadFilterNode;
  private rush: GainNode;
  private falling: { id: number; stop: (t: number) => void; pan: StereoPannerNode; gain: GainNode; f: ConstantSourceNode; until: number }[] = [];
  private lastYell = 0;
  private tune: Tune | null = null;
  private beat = 0;
  private beatAt = 0;
  private wasBoost = false;
  private stormAt = 5;
  private vol = 0.7;

  private alarm = 0;

  constructor() {
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.out = c.createGain();
    this.out.gain.value = this.vol;
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 5;
    this.out.connect(squash).connect(c.destination);
    this.band = c.createGain();
    this.band.gain.value = 0;
    this.band.connect(this.out);
    const rate = c.sampleRate, r = rng(5);
    for (const [id, [len, make]] of Object.entries(SOUNDS) as [SoundId, [number, () => Shape]][]) {
      const b = c.createBuffer(1, Math.ceil(len * rate), rate), d = b.getChannelData(0), f = make();
      for (let i = 0; i < d.length; i++) d[i] = f(i / rate, r) * Math.min(1, (d.length - i) / 300);
      this.bufs[id] = b;
    }
    this.noise = c.createBuffer(1, rate * 3, rate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = r() * 2 - 1;
    this.mine = new Engine(c, this.out, this.noise);
    for (let i = 0; i < 3; i++) this.others.push({ e: new Engine(c, this.out, this.noise), id: 0 });
    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise;
      s.loop = true;
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      g.gain.value = 0;
      s.connect(b).connect(g).connect(this.out);
      s.start(0, Math.random() * 2);
      return [g, b] as const;
    };
    [this.wind, this.windTone] = loop('bandpass', 500, 0.6);
    [this.rush] = loop('bandpass', 1900, 1.1);
  }

  /** Browsers keep sound off until the first click. */
  wake() {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  volume(v: number) {
    this.vol = v;
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  play(id: SoundId, vol = 1, rate = 1, pan = 0, when = 0) {
    if (this.ctx.state !== 'running' || vol < 0.01) return;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
    s.buffer = this.bufs[id];
    s.playbackRate.value = rate;
    g.gain.value = vol;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(g).connect(p).connect(this.out);
    s.start(c.currentTime + when);
  }

  /** How loud, and which side, something at `p` sounds. */
  private at(p: THREE.Vector3, cam: THREE.Camera, reach = 90): [number, number] {
    v1.copy(p).applyMatrix4(cam.matrixWorldInverse);
    const d = v1.length();
    return [1 / (1 + (d / reach) ** 1.6), d > 1 ? (v1.x / d) * 0.8 : 0];
  }

  /** A bean's voice: a buzz pushed through the shape of a mouth. `pitch` is the pilot's own. */
  private voice(pitch: number, len: number, vol: number, pan: number, bend: [number, number, number], vowel: 'a' | 'o' | 'i' = 'a') {
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(), wob = c.createOscillator(), wg = c.createGain(), base = c.createConstantSource();
    o.type = 'sawtooth';
    o.frequency.value = 0;
    base.offset.setValueAtTime(pitch * bend[0], t);
    base.offset.linearRampToValueAtTime(pitch * bend[1], t + Math.min(0.12, len * 0.3));
    base.offset.linearRampToValueAtTime(pitch * bend[2], t + len);
    base.connect(o.frequency);
    wob.frequency.value = 8.5;
    wg.gain.value = pitch * 0.05;
    wob.connect(wg).connect(o.frequency);
    const F = { a: [820, 1350, 2700], o: [430, 850, 2500], i: [330, 2250, 3000] }[vowel];
    F.forEach((f, i) => {
      const b = c.createBiquadFilter(), bg = c.createGain();
      b.type = 'bandpass';
      b.frequency.value = f * (0.9 + pitch / 2600);
      b.Q.value = 7;
      bg.gain.value = [2.6, 1.7, 0.7][i];
      o.connect(b).connect(bg).connect(g);
    });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.04);
    g.gain.setValueAtTime(vol, t + len * 0.7);
    g.gain.linearRampToValueAtTime(0, t + len);
    p.pan.value = pan;
    g.connect(p).connect(this.out);
    for (const n of [o, wob, base]) {
      n.start(t);
      n.stop(t + len + 0.05);
    }
    return { gain: g, pan: p, f: base, until: t + len, stop: (at: number) => {
      g.gain.cancelScheduledValues(at);
      g.gain.setTargetAtTime(0, at, 0.03);
    } };
  }

  private pitchOf(id: number) {
    return 230 + rng(id * 977 + 5)() * 260;
  }

  private yelp(id: number, vol: number, pan: number) {
    if (this.ctx.state !== 'running' || this.ctx.currentTime - this.lastYell < 0.45 || vol < 0.04) return;
    this.lastYell = this.ctx.currentTime;
    const k = Math.random();
    this.voice(this.pitchOf(id), 0.22 + Math.random() * 0.2, vol * 0.5, pan, k < 0.5 ? [1, 1.7, 1.1] : [1.5, 1.8, 0.8], k < 0.33 ? 'a' : k < 0.66 ? 'o' : 'i');
  }

  heard(n: News, core: Core, cam: THREE.Camera) {
    if (this.ctx.state !== 'running') return;
    const me = core.link.id;
    const of = (id: number) => core.planes.get(id)?.body.p;
    const j = () => 0.94 + Math.random() * 0.12;
    switch (n.k) {
      case 'shot': {
        const p = of(n.id);
        if (n.id === me) this.play('shot', 0.42, j(), (Math.random() - 0.5) * 0.3);
        else if (p) {
          const [v, pan] = this.at(p, cam);
          if (v > 0.06) this.play('shot', v * 0.36, j() * 0.92, pan);
        }
        break;
      }
      case 'hit':
        if (n.id === me) {
          this.play('hit', 0.9, j() * 0.8);
          this.yelp(me, 0.6, 0);
        } else if (n.by === me) this.play('tick', 0.5, j());
        else this.play('hit', this.at(n.p, cam)[0] * 0.3, j(), this.at(n.p, cam)[1]);
        break;
      case 'ping':
        if (n.id === me || n.by === me) this.play('ping', 0.4, j());
        break;
      case 'down': {
        const [v, pan] = this.at(n.p, cam, 210);
        this.play(n.how === 'splash' ? 'splash' : 'boom', Math.max(v, n.id === me ? 1 : 0) * 1.1, j(), pan);
        if (n.how === 'splash') this.play('boom', v * 0.6, 1.3, pan);
        if (n.by === me && n.id !== me) this.play('bell', 0.7, 1.12, 0, 0.05);
        // And out they go.
        const s = this.voice(this.pitchOf(n.id), 2.4, Math.max(0.05, Math.min(1, v * 1.5)) * 0.55, pan, [1.3, 2.1, 0.75]);
        this.falling.push({ id: n.id, ...s });
        break;
      }
      case 'pop': {
        const [v, pan] = this.at(n.p, cam, 160), mine = n.by === me;
        this.play('pop', mine ? 0.8 : v * 0.4, j() * (n.target.kind === 'balloon' ? 1 : 0.7), pan);
        if (mine) this.play('bell', 0.34, { balloon: 1.5, bullseye: 1.9, goose: 2.25 }[n.target.kind]);
        if (n.target.kind === 'goose') this.play('honk', Math.max(v, mine ? 0.8 : 0), 0.9, pan);
        break;
      }
      case 'gate':
        if (n.id === me) this.play('gate', n.ring ? 0.5 : 0.18, n.ring ? 1 : 0.8);
        break;
      case 'finish':
        if (n.id === me) this.play('cheer', 0.9);
        break;
      case 'missed':
        if (n.id === me) this.play('honk', 0.6, 0.7);
        break;
      case 'hook': {
        const p = of(n.id);
        if (n.id === me || n.to === me) {
          this.play('thunk', 0.8, 1.1);
          if (n.to) {
            this.play('squelch', 0.8, 0.9, 0, 0.14);
            this.yelp(n.to, 0.6, 0.2);
          }
        } else if (p) this.play('thunk', this.at(p, cam)[0] * 0.5, 1);
        break;
      }
      case 'unhook':
        if (n.id === me || n.to === me) this.play('twang', 0.6, n.cut ? 1.4 : 1);
        break;
      case 'rocket':
      case 'flare': {
        const p = of(n.id), [v, pan] = p ? this.at(p, cam, 130) : [0, 0];
        this.play(n.k, n.id === me ? 0.8 : v * 0.7, j(), pan);
        break;
      }
      case 'blast': {
        const [v, pan] = this.at(n.p, cam, 170);
        this.play('boom', v * 0.85, j() * 1.35, pan);
        break;
      }
      case 'dodge': {
        const p = of(n.id);
        const [v, pan] = p ? this.at(p, cam) : [0, 0];
        this.play('whoosh', n.id === me ? 0.7 : v * 0.5, j() * 1.1, pan);
        break;
      }
      case 'scrape': {
        const [v, pan] = this.at(n.p, cam);
        this.play(n.water ? 'splash' : 'scrape', Math.max(v, n.id === me ? 0.9 : 0) * 0.8, j(), pan);
        if (n.id === me) this.yelp(me, 0.7, 0);
        break;
      }
      case 'spawn':
        if (n.id === me) this.play('whoosh', 0.6, 0.8);
        break;
    }
  }

  /** Menu clicks and the countdown. */
  beep(high = false) {
    this.play('gate', 0.6, high ? 1.35 : 0.75);
  }
  click() {
    this.play('tick', 0.35, 0.8);
  }
  cheer() {
    this.play('cheer', 1);
  }

  frame(dt: number, core: Core, cam: THREE.Camera, tune: Tune | null, quiet: boolean) {
    const c = this.ctx;
    if (c.state !== 'running') return;
    const t = c.currentTime, me = core.me, live = core.match.phase === 'live' || core.match.phase === 'board';
    const up = live && me && !me.dead && !quiet ? me : null, speed = up ? up.body.v.length() : 0;

    // A rocket on your tail beeps, faster as it gets nearer.
    const k = up && core.chasing(up);
    if (k && (this.alarm -= dt) < 0) {
      this.alarm = Math.min(0.5, Math.max(0.09, k.p.distanceTo(up.body.p) / 700));
      this.play('alarm', 0.8);
    } else if (!k) this.alarm = 0;

    // My engine, and the wind.
    if (up) {
      const b = up.body, idle = core.eventTime < 0 && core.event === 'course', rev = idle ? Math.max(0.25, Math.min(0.85, 0.85 + (core.eventTime + 3) * 0.2)) : (b.boosting ? 1.42 : b.braking ? 0.72 : 0.95) + (speed - 84) * 0.0032 - b.load * 0.05;
      this.mine.set(idle ? 0.09 : 0.13 + (b.boosting ? 0.05 : 0), rev, 1, 0, up.spec.id === 'sabre', b.boosting ? 1.8 : 1.15);
      if (b.boosting && !this.wasBoost) this.play('boost', 0.7);
      this.wasBoost = b.boosting;
      if (b.stalled && Math.random() < dt * 2) this.play('sputter', 0.6);
    } else this.mine.set(0, 0.4, 1, 0, false, 1);
    this.wind.gain.setTargetAtTime(up ? Math.min(0.3, (speed / 160) ** 2 * 0.2 + up.body.load * 0.05) : 0.02, t, 0.1);
    this.windTone.frequency.setTargetAtTime(300 + speed * 7, t, 0.1);
    this.rush.gain.setTargetAtTime(up ? up.body.skim * 0.14 : 0, t, 0.08);

    // The three nearest others: this is where a close pass goes NNNEEEEOOOWWW.
    const eye = cam.position, vel = up ? up.body.v : v2.set(0, 0, 0);
    const close: Plane[] = !live ? [] : [...core.planes.values()].filter((p) => p !== up && !p.dead).sort((a, b) => a.body.p.distanceToSquared(eye) - b.body.p.distanceToSquared(eye)).slice(0, 3);
    for (const o of this.others) if (!close.some((p) => p.id === o.id)) o.id = 0;
    for (const p of close) if (!this.others.some((o) => o.id === p.id)) this.others.find((o) => !o.id)!.id = p.id;
    for (const o of this.others) {
      const p = close.find((x) => x.id === o.id);
      if (!p) {
        o.e.set(0, 0.8, 1, 0, false, 1);
        continue;
      }
      const [v, pan] = this.at(p.body.p, cam, 55);
      v1.copy(p.body.p).sub(eye).normalize();
      const closing = v1.dot(vel) - v1.dot(p.body.v), shift = Math.min(1.9, Math.max(0.5, 1 + closing / 240));
      o.e.set(quiet ? 0 : v * 0.34, p.body.boosting ? 1.35 : 0.95, shift, pan, p.spec.id === 'sabre', 0.8 + v);
    }
    for (const f of this.falling) {
      const p = core.planes.get(f.id);
      if (p && !p.dead) f.stop(t);
    }
    this.falling = this.falling.filter((f) => f.until > t);

    if (live && core.event === 'fight' && (this.stormAt -= dt) < 0) {
      this.stormAt = 5 + Math.random() * 9;
      this.play('thunder', 0.35 + Math.random() * 0.3, 0.8 + Math.random() * 0.4, Math.random() - 0.5);
    }
    this.jam(tune, quiet);
  }

  /** Plays whatever is due in the next fifth of a second. */
  private jam(tune: Tune | null, quiet: boolean) {
    const c = this.ctx, t = c.currentTime;
    if (tune !== this.tune) {
      this.tune = tune;
      this.beat = 0;
      this.beatAt = t + 0.25;
    }
    const s = tune && TUNES[tune];
    this.band.gain.setTargetAtTime(s ? s.vol * (quiet ? 0.45 : 1) : 0, t, 0.25);
    if (!s) return;
    if (this.beatAt < t - 0.4) this.beatAt = t;
    const step = 60 / s.bpm / 2;
    while (this.beatAt < t + 0.2) {
      // Two steps to a beat; the second comes late when the tune swings.
      const i = this.beat++, off = i % 2, at = this.beatAt + (off ? step * (s.swing * 2 - 1) : 0), bar = Math.floor(i / 16);
      const note = (m: number) => 440 * 2 ** ((m - 69) / 12);
      if (!off) this.note(note(s.root + s.bass[(i / 2) % s.bass.length]), at, step * 1.5, 0.5, 'triangle', 460);
      const m = s.lead[i % 32];
      // The tune sits out every third time round.
      if (m >= 0 && Math.floor(bar / 2) % 3 !== 2) {
        this.note(note(s.root + 12 + m), at, step * 0.9, 0.15, 'sawtooth', 1500);
        this.note(note(s.root + 12 + m) * 1.006, at, step * 0.9, 0.1, 'square', 1100);
      }
      this.brush(at, off ? 0.05 : i % 4 === 2 ? 0.16 : 0.07, i % 4 === 2 ? 1800 : 6500);
      if (Math.random() < s.march * 0.8) this.brush(at + step / 2, 0.055 * s.march, 2600);
      if (i % 8 === 0) this.note(62, at, 0.12, 0.6 * (0.5 + s.march * 0.5), 'sine', 400);
      this.beatAt += step;
    }
  }

  private note(f: number, at: number, len: number, vol: number, type: OscillatorType, cut: number) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), b = c.createBiquadFilter();
    o.type = type;
    o.frequency.value = f;
    b.type = 'lowpass';
    b.frequency.setValueAtTime(cut * 1.8, at);
    b.frequency.exponentialRampToValueAtTime(cut * 0.6, at + len);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(b).connect(g).connect(this.band);
    o.start(at);
    o.stop(at + len + 0.02);
  }

  private brush(at: number, vol: number, f: number) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    b.type = 'bandpass';
    b.frequency.value = f;
    b.Q.value = 0.8;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
    s.connect(b).connect(g).connect(this.band);
    s.start(at, Math.random() * 2, 0.1);
  }

  dispose() {
    void this.ctx.close();
  }
}
