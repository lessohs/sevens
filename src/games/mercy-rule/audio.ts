// All the sound is made here, from noise and sine waves: no recordings. Each hit is a stack: a deep thump, the slap of
// skin, a crack. Under it: rain, a crowd that follows the fight, and drums.

import { FIGHTERS, type FighterId } from './roster.ts';
import { BARS, BPM, loopLength } from './themes.ts';

/** Sounds are made before the browser lets us open an audio device, so this stands in for one. */
interface Ctx { sampleRate: number; createBuffer(ch: number, n: number, sr: number): AudioBuffer }
const desk: Ctx = { sampleRate: 44100, createBuffer: (numberOfChannels, length, sampleRate) => new AudioBuffer({ numberOfChannels, length, sampleRate }) };
const TAU = Math.PI * 2;

export type Sound = 'light' | 'heavy' | 'body' | 'block' | 'blockH' | 'parry' | 'whoosh' | 'whooshH' | 'step' | 'splash' | 'slam' | 'cage' | 'zap' | 'blink' | 'super' | 'bell' | 'horn' | 'break' | 'tick' | 'select' | 'chain' | 'finish' | 'cheer' | 'gasp' | 'tech' | 'heart' | 'thunder' | 'summon' | 'drain' | 'fire' | 'flock' | 'slash' | 'clang' | 'crunch' | 'shock';

export class Audio {
  private ctx: AudioContext | null = null;
  private made: { room: AudioBuffer; beds: AudioBuffer[] } | null = null;
  private jobs: (() => void)[] = [];
  private wanted = false;
  private gone = false;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private crowd!: GainNode;
  private crowdHi!: GainNode;
  private rain!: GainNode;
  private verb!: ConvolverNode;
  private bank = new Map<string, AudioBuffer[]>();
  private vol = { master: 0.8, sfx: 1, music: 0.55 };
  private energy = 0;
  private stems: AudioBuffer[] = [];
  private stemGain: GainNode[] = [];
  /** Each fighter's own tune, as it gets made, and how loud it is now. */
  private tunes = new Map<FighterId, AudioBuffer>();
  private tuneGain = new Map<FighterId, GainNode>();
  private band: Worker | null = null;
  private players: AudioBufferSourceNode[] = [];
  /** When the band started, or 0 if it isn't playing. */
  private began = 0;
  /** Everything that's playing music, on its way out: it dips under a blow (`bus`), and can be shut behind a door (`lid`). */
  private bus!: GainNode;
  private lid!: BiquadFilterNode;
  private lead!: GainNode;
  private on: FighterId | null = null;
  private much = 0;
  private shutTill = 0;
  private dim = false;

  /** Makes every sound, a little at a time so the page keeps breathing. Done once, behind the loading screen. */
  async prepare() {
    try {
      const beds: AudioBuffer[] = [];
      let room: AudioBuffer | null = null;
      this.make(desk);
      this.jobs.push(() => { room = this.room(desk); }, () => { beds.push(this.crowdBed(desk, 0)); }, () => { beds.push(this.crowdBed(desk, 1)); }, () => { beds.push(this.rainBed(desk)); }, () => { this.stems = this.score(desk); });
      let t = performance.now();
      for (const j of this.jobs.splice(0)) {
        j();
        if (this.gone) return;
        if (performance.now() - t > 12) { await new Promise((r) => setTimeout(r)); t = performance.now(); }
      }
      this.made = { room: room!, beds };
      this.learn();
      if (this.wanted) this.start();
    } catch (e) { console.warn('No sound here:', e); }
  }

  /** The four tunes are made in the background; each joins in when it's ready. No tunes? The drums and bass carry on without. */
  private learn() {
    try {
      const w = this.band = new Worker(new URL('./themes.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: FighterId; out: Float32Array<ArrayBuffer> }>) => {
        const b = desk.createBuffer(1, e.data.out.length, desk.sampleRate);
        b.copyToChannel(e.data.out, 0);
        this.tunes.set(e.data.id, b);
        if (this.tunes.size === FIGHTERS.length) { w.terminate(); this.band = null; }
        if (this.ctx) { this.seat(e.data.id); if (this.began) this.join(b, this.tuneGain.get(e.data.id)!, this.ctx.currentTime + 0.05); }
      };
      w.onerror = () => { w.terminate(); this.band = null; };
      for (const id of FIGHTERS) w.postMessage({ id, sr: desk.sampleRate });
    } catch { this.band = null; }
  }
  private seat(id: FighterId) { const g = this.ctx!.createGain(); g.gain.value = 0; g.connect(this.lead); this.tuneGain.set(id, g); }
  /** Starts one part of the music in step with the rest. */
  private join(b: AudioBuffer, to: AudioNode, at: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = b; s.loop = true; s.connect(to); s.start(at, Math.max(0, at - this.began) % b.duration);
    this.players.push(s);
  }

  /** The band strikes up, from the top. */
  strike() {
    const c = this.ctx;
    if (!c) return;
    this.still();
    this.began = c.currentTime + 0.06;
    this.stems.forEach((b, i) => this.join(b, this.stemGain[i], this.began));
    for (const [id, b] of this.tunes) this.join(b, this.tuneGain.get(id)!, this.began);
  }
  private still() { for (const s of this.players.splice(0)) { try { s.stop(); } catch { /* never started */ } s.disconnect(); } this.began = 0; }
  /** A knockout: the music runs down like a tape with the power cut. Nothing plays until the next `strike()`. */
  halt() {
    const c = this.ctx;
    if (!c || !this.began) return;
    for (const s of this.players) { s.playbackRate.setValueAtTime(1, c.currentTime); s.playbackRate.exponentialRampToValueAtTime(0.03, c.currentTime + 1.1); s.stop(c.currentTime + 1.1); }
    this.players = []; this.began = 0;
  }
  get playing() { return this.began > 0; }

  /** Whose tune it is, and how much of it (0 to 1). */
  theme(id: FighterId | null, much: number) {
    if (!this.ctx || (id === this.on && Math.abs(much - this.much) < 0.03)) return;
    this.on = id; this.much = id ? much : 0;
    for (const [k, g] of this.tuneGain) g.gain.setTargetAtTime(k === id ? much * 0.95 : 0, this.ctx.currentTime, k === id ? 0.18 : 0.3);
    this.balance();
  }
  /** The music gets out of the way of a blow. */
  duck(to: number, sec: number) {
    const c = this.ctx;
    if (!c) return;
    const g = this.bus.gain, t = c.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(to, t, 0.008); g.setTargetAtTime(1, t + sec, 0.13);
  }
  /** The music as heard through a wall, for `sec`: time has stopped, or you can't see. */
  muffle(sec: number) {
    const c = this.ctx;
    if (!c || c.currentTime + sec < this.shutTill) return;
    const f = this.lid.frequency, t = c.currentTime;
    this.shutTill = t + sec;
    f.cancelScheduledValues(t); f.setTargetAtTime(340, t, 0.02); f.setTargetAtTime(18000, t + sec, 0.09);
  }
  /** Blinded: it stays that way until you can see. */
  blind(on: boolean) { if (on) this.muffle(0.6); else if (this.dim) this.muffle(0); this.dim = on; }

  /** Browsers only allow sound after a click or key press; call this on the first one. */
  start() {
    this.wanted = true;
    if (!this.made || this.gone) return;
    // (iPhones have a third state, 'interrupted', after a call or the lock screen.)
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    let c: AudioContext;
    try { c = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    this.ctx = c;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.16;
    this.master = c.createGain(); this.sfx = c.createGain(); this.music = c.createGain(); this.crowd = c.createGain(); this.crowdHi = c.createGain(); this.rain = c.createGain();
    this.verb = c.createConvolver();
    this.verb.buffer = this.made.room;
    const wet = c.createGain();
    wet.gain.value = 0.34;
    this.sfx.connect(comp); this.sfx.connect(this.verb); this.verb.connect(wet).connect(comp);
    for (const g of [this.music, this.crowd, this.crowdHi, this.rain]) g.connect(comp);
    // The loudest blows bend gently against a ceiling instead of being cut off flat, which crackles. The curve covers up to 4 times full volume.
    const room = c.createGain(), roof = c.createWaveShaper(); room.gain.value = 1 / 4;
    roof.curve = Float32Array.from({ length: 8193 }, (_, i) => { const v = i / 1024 - 4, a = Math.abs(v); return Math.sign(v) * (a < 0.6 ? a : 0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); });
    comp.connect(this.master).connect(room).connect(roof).connect(c.destination);
    this.crowd.gain.value = 0; this.crowdHi.gain.value = 0; this.rain.gain.value = 0;
    this.apply();
    [this.crowd, this.crowdHi, this.rain].forEach((g, i) => this.loop(this.made!.beds[i], g));
    this.rain.gain.setTargetAtTime(0.16, c.currentTime, 1);
    this.crowd.gain.setTargetAtTime(0.12, c.currentTime, 1);
    this.bus = c.createGain(); this.lid = c.createBiquadFilter(); this.lead = c.createGain();
    this.lid.type = 'lowpass'; this.lid.frequency.value = 18000; this.lid.Q.value = 0.8;
    this.bus.connect(this.lid).connect(this.music); this.lead.connect(this.bus);
    // The tunes echo from side to side, three sixteenths apart: in time with everything else.
    const step = 60 / BPM / 4, away = c.createDelay(1), back = c.createDelay(1), left = c.createStereoPanner(), right = c.createStereoPanner(), again = c.createGain(), send = c.createGain();
    away.delayTime.value = back.delayTime.value = step * 3; left.pan.value = -0.7; right.pan.value = 0.7; again.gain.value = 0.34; send.gain.value = 0.26;
    this.lead.connect(send).connect(away); away.connect(left).connect(this.bus); away.connect(back); back.connect(right).connect(this.bus); back.connect(again).connect(away);
    this.stemGain = this.stems.map((_, i) => { const g = c.createGain(); g.gain.value = i ? 0 : 1; g.connect(this.bus); return g; });
    for (const id of this.tunes.keys()) this.seat(id);
    this.strike();
  }

  levels(master: number, sfx: number, music: number) { this.vol = { master, sfx, music }; this.apply(); }
  private apply() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master ** 1.6; this.sfx.gain.value = this.vol.sfx ** 1.6; this.music.gain.value = this.vol.music ** 1.6 * 0.8;
  }
  suspend(on: boolean) { if (this.ctx) (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {}); }

  /** How excited the crowd is and how hard the music pushes, both 0 to 1. */
  mood(hype: number, energy: number) {
    const c = this.ctx;
    if (!c) return;
    this.crowd.gain.setTargetAtTime(0.10 + hype * 0.16, c.currentTime, 0.4);
    this.crowdHi.gain.setTargetAtTime(Math.max(0, hype - 0.35) * 0.42, c.currentTime, 0.25);
    if (Math.abs(energy - this.energy) > 0.02) { this.energy = energy; this.balance(); }
  }
  /** The drums always play, the bass once it's a fight, and the wall of noise when it's nearly over, unless there's a tune to leave room for. */
  private balance() { const e = this.energy; this.stemGain.forEach((g, i) => g.gain.setTargetAtTime([1 - this.much * 0.1, e > 0.3 ? 1 - this.much * 0.3 : 0, e > 0.65 ? 1 - this.much * 0.55 : 0][i], this.ctx!.currentTime, 0.3)); }

  play(s: Sound, vol = 1, pan = 0, rate = 1, delay = 0) {
    const c = this.ctx, b = this.bank.get(s);
    if (!c || !b?.length || c.state !== 'running') return;
    const n = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
    n.buffer = b[Math.floor(Math.random() * b.length)];
    n.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    g.gain.value = vol; p.pan.value = Math.max(-1, Math.min(1, pan));
    n.connect(g).connect(p).connect(this.sfx);
    n.start(c.currentTime + delay);
  }

  /** A short breath or grunt, pitched for each fighter. */
  voice(pitch: number, kind: 'throw' | 'hurt' | 'die', pan = 0) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime, len = kind === 'throw' ? 0.16 : kind === 'hurt' ? 0.24 : 0.9, out = c.createGain(), p = c.createStereoPanner(), noise = c.createBufferSource(), saw = c.createOscillator(), sg = c.createGain(), ng = c.createGain();
    noise.buffer = this.bank.get('whoosh')![0]; noise.loop = true;
    saw.type = 'sawtooth'; saw.frequency.setValueAtTime(pitch * (kind === 'throw' ? 1 : 1.25), t); saw.frequency.exponentialRampToValueAtTime(pitch * 0.62, t + len);
    sg.gain.value = kind === 'throw' ? 0.10 : 0.26; ng.gain.value = 1.1;
    const forms = kind === 'throw' ? [560, 1500, 2600] : [690, 1150, 2500];
    for (const [i, f] of forms.entries()) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (0.8 + pitch / 700); bp.Q.value = 5 + i * 2; const g = c.createGain(); g.gain.value = [1, 0.6, 0.3][i]; saw.connect(sg); sg.connect(bp); ng.connect(bp); bp.connect(g).connect(out); }
    noise.connect(ng);
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(kind === 'throw' ? 0.34 : 0.6, t + 0.018); out.gain.exponentialRampToValueAtTime(0.001, t + len);
    p.pan.value = pan;
    out.connect(p).connect(this.sfx);
    for (const n of [noise, saw]) { n.start(t); n.stop(t + len + 0.02); }
  }

  dispose() {
    this.gone = true;
    this.band?.terminate(); this.band = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  // ------------------------------------------------------------------ making the sounds
  private loop(b: AudioBuffer, to: AudioNode) { const n = this.ctx!.createBufferSource(); n.buffer = b; n.loop = true; n.connect(to); n.start(); }

  private room(c: Ctx) {
    const n = Math.floor(c.sampleRate * 1.7), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) { const t = i / c.sampleRate; lp += ((Math.random() * 2 - 1) - lp) * (0.5 * Math.exp(-t * 2.2) + 0.05); d[i] = lp * Math.exp(-t * 4.2) * 0.7; }
      // Slaps off the concrete walls.
      for (const [t, a] of [[0.031, 0.5], [0.058, 0.4], [0.093, 0.3], [0.141, 0.22]]) d[Math.floor((t + ch * 0.004) * c.sampleRate)] += a;
    }
    return b;
  }

  private make(c: Ctx) {
    const sr = c.sampleRate;
    const buf = (sec: number, f: (t: number, i: number) => number, drive = 0) => {
      const n = Math.floor(sec * sr), b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) { let v = f(i / sr, i); if (drive) v = Math.tanh(v * drive); d[i] = v * Math.min(1, (n - i) / 200); }
      return b;
    };
    const lp = (k: number) => { let y = 0; return (x: number) => (y += (x - y) * k); };
    const bp = (f: number, q: number) => { let a = 0, b = 0; const w = 2 * Math.sin(Math.PI * Math.min(0.24, f / sr)); return (x: number, fm = 1) => { const ww = w * fm; a += ww * b; b += ww * (x - a - b / q); return b; }; };
    const nz = () => Math.random() * 2 - 1, e = (t: number, k: number) => Math.exp(-t * k);
    const thump = (f0: number, f1: number, k: number) => { let ph = 0; return (t: number) => { ph += (TAU * (f1 + (f0 - f1) * e(t, 38))) / sr; return Math.sin(ph) * e(t, k); }; };
    const add = (k: Sound, n: number, f: () => AudioBuffer) => { const list: AudioBuffer[] = []; this.bank.set(k, list); for (let i = 0; i < n; i++) this.jobs.push(() => { list.push(f()); }); };
    const punch = (deep: number, crack: number, len: number) => () => { const th = thump(150 + Math.random() * 30, 48, 15), slap = bp(1100 + Math.random() * 500, 0.9), meat = lp(0.05 + Math.random() * 0.03), cr = bp(2900 + Math.random() * 900, 1.2), j = Math.random() * 0.006; return buf(len, (t) => th(t) * deep + slap(nz()) * e(t, 60) * 1.0 + meat(nz()) * e(t, 26) * 1.9 + (t > j ? cr(nz()) * e(t - j, 90) * crack : 0), 1.8); };
    add('light', 4, punch(0.55, 0.7, 0.3)); add('heavy', 4, punch(1.25, 1.3, 0.5)); add('body', 3, punch(1.1, 0.12, 0.42));
    add('block', 3, () => { const th = thump(210, 95, 32), a = bp(700 + Math.random() * 200, 1.4), m = lp(0.12); return buf(0.24, (t) => th(t) * 0.7 + a(nz()) * e(t, 55) * 0.9 + m(nz()) * e(t, 40) * 0.9, 1.5); });
    add('blockH', 2, () => { const th = thump(170, 62, 18), a = bp(560, 1.2), m = lp(0.08); return buf(0.4, (t) => th(t) + a(nz()) * e(t, 34) * 0.9 + m(nz()) * e(t, 22) * 1.3, 1.7); });
    add('parry', 2, () => { const fs = [1180, 1770, 2490, 3370, 4710, 6240].map((f) => f * (0.97 + Math.random() * 0.06)), th = thump(320, 90, 26); return buf(1.1, (t) => fs.reduce((s, f, i) => s + Math.sin(TAU * f * t) * e(t, 5 + i * 2.6) * 0.15, 0) + th(t) * 0.7 + nz() * e(t, 130) * 0.6, 1.2); });
    const woosh = (f: number, len: number, k: number) => () => { const b = bp(f, 1.6), l = len * (0.9 + Math.random() * 0.2); return buf(l, (t) => { const q = t / l, w = Math.sin(Math.PI * q ** 0.7) ** 2; return b(nz(), 0.6 + w * 0.9) * w * k; }); };
    add('whoosh', 4, woosh(900, 0.2, 0.55)); add('whooshH', 3, woosh(480, 0.34, 0.9));
    add('step', 5, () => { const a = bp(420 + Math.random() * 300, 1), w = bp(2600 + Math.random() * 1400, 1), th = thump(110, 60, 45); return buf(0.16, (t) => th(t) * 0.4 + a(nz()) * e(t, 60) * 0.5 + w(nz()) * e(Math.abs(t - 0.03), 70) * 0.35); });
    add('splash', 3, () => { const a = bp(1700, 0.7), b = lp(0.06); return buf(0.6, (t) => a(nz()) * e(t, 9) * (0.4 + 0.6 * Math.random()) * 0.7 + b(nz()) * e(t, 16) * 0.9); });
    add('slam', 2, () => { const th = thump(120, 34, 8), a = bp(260, 1.4), m = lp(0.05), r = [186, 271, 402, 655]; return buf(1.1, (t) => th(t) * 1.4 + a(nz()) * e(t, 14) + m(nz()) * e(t, 12) * 1.6 + r.reduce((s, f, i) => s + Math.sin(TAU * f * t + i) * e(t, 6 + i * 2) * 0.13, 0), 1.8); });
    const metal = (n: number, lo: number, hi: number, len: number, k: number) => () => { const ps = Array.from({ length: n }, () => [lo * (hi / lo) ** Math.random(), Math.random() ** 2 * len * 0.45, 9 + Math.random() * 18, Math.random() * 0.5 + 0.3]); return buf(len, (t) => ps.reduce((s, [f, at, d, a]) => (t > at ? s + Math.sin(TAU * f * (t - at)) * e(t - at, d) * a : s), 0) * k + nz() * e(t, 30) * 0.15); };
    add('cage', 3, metal(34, 700, 5200, 1.1, 0.22)); add('chain', 2, metal(18, 1800, 7200, 0.6, 0.2));
    add('zap', 2, () => { const a = bp(3200, 0.8); let hold = 0; return buf(0.55, (t, i) => { if (i % 37 === 0) hold = Math.random() < 0.4 ? nz() : 0; return (a(nz()) * 0.5 + hold * 0.7 + Math.sign(Math.sin(TAU * 118 * t)) * 0.24) * e(t, 7); }, 1.6); });
    add('blink', 1, () => { const a = bp(1500, 1); return buf(0.5, (t) => (a(nz(), 0.4 + t * 4) + Math.sin(TAU * (300 + 2400 * t) * t) * 0.35) * Math.min(1, t * 9) * e(t, 6)); });
    add('super', 1, () => { const a = bp(300, 1); let p = 0; return buf(1.4, (t) => { p += (TAU * (58 - 14 * t)) / sr; return Math.sin(p + Math.sin(p * 2) * 1.4) * e(t, 2) * 0.9 + a(nz(), 0.4 + t * 2.4) * Math.min(1, t * 5) * e(t, 2.5) * 0.8 + nz() * e(t, 40) * 0.5; }, 1.7); });
    const bell = (d: number) => (t: number) => t < d ? 0 : [[523, 1, 2.2], [1046.5, 0.5, 3], [1257, 0.6, 3.4], [1569, 0.35, 4.4], [2093, 0.3, 6], [2794, 0.18, 8]].reduce((s, [f, a, k]) => s + Math.sin(TAU * f * 0.82 * (t - d)) * a * e(t - d, k), 0) * 0.3 + nz() * e(t - d, 220) * 0.4;
    add('bell', 1, () => { const a = bell(0), b = bell(0.24); return buf(2.2, (t) => a(t) + b(t)); });
    add('horn', 1, () => { const l = lp(0.10); return buf(3.2, (t) => { const v = (f: number) => { const x = (f * t) % 1; return x * 2 - 1; }; return l((v(73.4) + v(73.9) + v(110.1) * 0.7 + v(146.6) * 0.4) * 0.4) * Math.min(1, t * 5) * Math.min(1, (3.2 - t) * 1.4); }, 1.6); });
    add('break', 1, () => { const th = thump(260, 38, 6), a = bp(900, 0.7); return buf(0.9, (t) => th(t) * 1.3 + a(nz(), 1.6 - t) * e(t, 6) * 1.2, 1.8); });
    add('tick', 1, () => buf(0.05, (t) => Math.sin(TAU * 1900 * t) * e(t, 120) * 0.35 + nz() * e(t, 400) * 0.2));
    add('select', 1, () => { const th = thump(180, 70, 14), m = metal(8, 900, 3600, 0.5, 0.12)(); const d = m.getChannelData(0); return buf(0.5, (t, i) => th(t) * 0.8 + (d[i] ?? 0), 1.3); });
    add('finish', 1, () => { const th = thump(90, 27, 2.6), l = lp(0.03); return buf(2.6, (t) => th(t) * 1.4 + l(nz()) * e(t, 2) * 2.4 + Math.sin(TAU * 1760 * t) * e(t, 3) * 0.05, 1.7); });
    add('tech', 1, () => { const a = bp(1300, 1.2), th = thump(240, 100, 26); return buf(0.3, (t) => a(nz()) * e(t, 34) + th(t) * 0.8, 1.6); });
    add('heart', 1, () => { const a = thump(75, 42, 16), b = thump(66, 38, 18); return buf(0.6, (t) => a(t) + (t > 0.2 ? b(t - 0.2) * 0.75 : 0)); });
    add('thunder', 1, () => { const l = lp(0.012), m = lp(0.05); return buf(5, (t) => (l(nz()) * 6 * (0.5 + 0.5 * Math.sin(t * 7 + Math.sin(t * 3) * 3)) + m(nz()) * e(t, 4) * 1.4) * Math.min(1, t * 6) * e(t, 0.8), 1.3); });
    add('summon', 2, () => { const fs = [1460, 2210, 3140, 4380].map((f) => f * (0.96 + Math.random() * 0.08)), a = bp(1900, 0.9), th = thump(140, 60, 9); return buf(1, (t) => a(nz(), 0.4 + t * 3) * Math.min(1, t * 8) * e(t, 7) * 0.7 + fs.reduce((s, f, i) => s + Math.sin(TAU * f * t * (1 + t * 0.02)) * Math.min(1, t * 22) * e(t, 5 + i * 1.6) * 0.12, 0) + th(t) * 0.5, 1.2); });
    add('drain', 1, () => { const vs = Array.from({ length: 9 }, () => ({ f: 150 + Math.random() * 260, p: 0, a: bp(620 + Math.random() * 500, 6), v: 3 + Math.random() * 3 })), air = bp(1400, 1.1); return buf(1.6, (t) => (vs.reduce((s, v) => { v.p += (v.f * (1 + t * 0.35 + 0.03 * Math.sin(TAU * v.v * t))) / sr; return s + v.a((v.p % 1) * 2 - 1); }, 0) * 0.13 + air(nz(), 0.5 + t) * 0.5) * Math.min(1, t * 5) * Math.min(1, (1.6 - t) * 3)); });
    add('fire', 1, () => { const l = lp(0.03), m = lp(0.2); let c = 0; return buf(1.7, (t) => { c = Math.random() < 0.004 ? nz() : c * 0.96; return (l(nz()) * 5 * e(Math.abs(t - 0.16), 5) + m(nz()) * 0.35 * Math.min(1, t * 4) + c * 0.5) * Math.min(1, (1.7 - t) * 2); }, 1.3); });
    add('flock', 1, () => { const a = bp(1500, 1.1), l = lp(0.1); return buf(0.9, (t) => (a(nz(), 0.7 + t) * 0.8 + l(nz())) * (0.25 + 0.75 * Math.max(0, Math.sin(TAU * (15 + t * 6) * t)) ** 3) * Math.min(1, t * 14) * e(t, 3.4) * 1.5); });
    // What a weapon sounds like when it lands: a blade parts the air and rings; brass bongs and spits fire; the hammer is a building coming down; the batons crack.
    add('slash', 3, () => { const a = bp(5200 + Math.random() * 1200, 1.1), b = bp(1500, 1), fs = [2870, 4310, 6120, 7930].map((f) => f * (0.96 + Math.random() * 0.08)); return buf(0.6, (t) => a(nz(), 1.25 - Math.min(0.75, t * 5)) * Math.min(1, t * 400) * e(t, 26) * 1.7 + (t > 0.03 ? b(nz()) * e(t - 0.03, 44) * 1.1 : 0) + fs.reduce((s, f, i) => s + Math.sin(TAU * f * t + i) * e(t, 8 + i * 3), 0) * 0.075, 1.6); });
    add('clang', 3, () => { const fs = [392, 587, 947, 1361, 1987, 2833].map((f) => f * (0.95 + Math.random() * 0.1)), th = thump(190, 70, 20), l = lp(0.16); return buf(0.9, (t) => fs.reduce((s, f, i) => s + Math.sin(TAU * f * t + i * 2) * e(t, 6 + i * 4), 0) * 0.16 + th(t) * 0.8 + nz() * e(t, 160) * 0.5 + l(nz()) * Math.min(1, t * 12) * e(t, 9) * 0.55, 1.4); });
    add('crunch', 3, () => { const th = thump(105, 31, 6), a = bp(330, 1.2), l = lp(0.05), fs = [238, 521, 803, 1290].map((f) => f * (0.94 + Math.random() * 0.12)); let r = 0; return buf(1.2, (t) => { r = Math.random() < 0.02 * e(t, 3) ? nz() : r * 0.9; return th(t) * 1.7 + a(nz()) * e(t, 18) * 1.3 + l(nz()) * e(t, 10) * 2 + fs.reduce((s, f, i) => s + Math.sin(TAU * f * t + i) * e(t, 9 + i * 3), 0) * 0.13 + r * 0.45 * e(t, 4); }, 2); });
    add('shock', 3, () => { const a = bp(3600, 0.9); let hold = 0; const k = 23 + Math.floor(Math.random() * 14); return buf(0.42, (t, i) => { if (i % k === 0) hold = Math.random() < 0.5 * e(t, 5) ? nz() : 0; return hold * 1.1 * e(t, 6) + a(nz()) * e(t, 48) * 1.3 + Math.sign(Math.sin(TAU * 100 * t + Math.sin(TAU * 31 * t))) * 0.3 * e(t, 12); }, 1.8); });
    const shout = (f0: number, len: number, rise: number) => () => { const vs = Array.from({ length: 26 }, () => ({ f: f0 * (0.6 + Math.random() * 1.3), p: Math.random(), a: bp(560 + Math.random() * 420, 4), b: bp(1000 + Math.random() * 800, 5), at: Math.random() * 0.22, v: 4 + Math.random() * 3 })); return buf(len, (t) => { let s = 0; for (const v of vs) { if (t < v.at) continue; const u = t - v.at; v.p = (v.p + (v.f * (1 + rise * Math.min(1, u * 3) + 0.015 * Math.sin(u * v.v * TAU))) / sr) % 1; const x = (v.p * 2 - 1) * 0.6 + nz() * 0.5; s += (v.a(x) + v.b(x) * 0.6) * Math.min(1, u * 9); } return s * 0.06 * Math.min(1, (len - t) * 1.6) * e(t, 0.7); }); };
    add('cheer', 2, shout(190, 2.3, 0.25)); add('gasp', 2, shout(230, 1.1, -0.18));
  }

  /** Hundreds of people talking (0) or roaring (1), as a loop with no seam. */
  private crowdBed(c: Ctx, hot: number) {
    const sr = c.sampleRate, n = sr * 7, fade = sr, b = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = new Float32Array(n + fade), bands = (hot ? [420, 720, 1150, 1700, 2600] : [240, 380, 560, 900, 1400]).map((f) => ({ w: 2 * Math.sin((Math.PI * f) / sr), a: 0, b: 0, l: Math.random() * 10, s: 0.7 + Math.random() * 2.4 }));
      for (let i = 0; i < d.length; i++) {
        const x = Math.random() * 2 - 1, t = i / sr;
        let s = 0;
        for (const [k, q] of bands.entries()) { q.a += q.w * q.b; q.b += q.w * (x - q.a - q.b / 2.2); s += q.b * (0.55 + 0.45 * Math.sin(t * q.s * (hot ? 1 : 2.6) + q.l) * Math.sin(t * q.s * 1.7 + k)) * (1 - k * 0.13); }
        d[i] = s * (hot ? 0.34 : 0.42);
      }
      const o = b.getChannelData(ch);
      for (let i = 0; i < n; i++) o[i] = i < fade ? d[i] * Math.sqrt(i / fade) + d[n + i] * Math.sqrt(1 - i / fade) : d[i];
    }
    return b;
  }
  private rainBed(c: Ctx) {
    const sr = c.sampleRate, n = sr * 5, b = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const o = b.getChannelData(ch);
      let l = 0, h = 0;
      for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; l += (x - l) * 0.35; h += (l - h) * 0.03; o[i] = (l - h) * 0.32; }
      for (let k = 0; k < 420; k++) { const at = Math.floor(Math.random() * (n - 900)), f = 1400 + Math.random() * 3800, a = Math.random() ** 3 * 0.5; for (let i = 0; i < 800; i++) o[at + i] += Math.sin((TAU * f * i) / sr) * Math.exp(-i / 110) * a; }
      for (let i = 0; i < 1500; i++) { const k = i / 1500; o[i] = o[i] * k + o[n - 1500 + i] * (1 - k); }
    }
    return b;
  }

  /** The music: eight bars in three layers (drums; bass; the wall of noise on top), looped in step. */
  private score(c: Ctx) {
    const sr = c.sampleRate, spb = 60 / BPM, bars = BARS, n = loopLength(sr), step = spb / 4;
    const L = Array.from({ length: 3 }, () => new Float32Array(n));
    const put = (k: number, at: number, len: number, f: (t: number) => number) => { const s = Math.floor(at * sr), m = Math.floor(len * sr); for (let i = 0; i < m; i++) L[k][(s + i) % n] += f(i / sr) * Math.min(1, (m - i) / 120); };
    const kick = (at: number, a = 1) => { let p = 0; put(0, at, 0.34, (t) => { p += (TAU * (44 + 130 * Math.exp(-t * 42))) / sr; return Math.tanh(Math.sin(p) * 1.8) * Math.exp(-t * 9) * 0.8 * a; }); };
    const snare = (at: number, a = 1) => { let y = 0; put(0, at, 0.3, (t) => { y += ((Math.random() * 2 - 1) - y) * 0.6; return (y * Math.exp(-t * 16) * 0.7 + Math.sin(TAU * 185 * t) * Math.exp(-t * 26) * 0.6) * 0.62 * a; }); };
    const hat = (at: number, a: number, o = 60) => { let y = 0; put(0, at, 0.09, (t) => { const x = Math.random() * 2 - 1, h = x - y; y += (x - y) * 0.4; return h * Math.exp(-t * o) * 0.16 * a; }); };
    const clank = (at: number, a: number) => put(2, at, 0.6, (t) => (Math.sin(TAU * 311 * t) + Math.sin(TAU * 467 * t) * 0.7 + Math.sin(TAU * 853 * t) * 0.5) * Math.exp(-t * 9) * 0.1 * a);
    const roots = [36.7, 36.7, 43.65, 34.65, 36.7, 36.7, 48.99, 46.25];
    for (let b = 0; b < bars; b++) {
      const T = b * 4 * spb, f = roots[b];
      for (const q of b % 4 === 3 ? [0, 3, 6, 10, 11, 14] : [0, 3, 6, 10]) kick(T + q * step);
      snare(T + 4 * step); snare(T + 12 * step);
      if (b % 2) snare(T + 15 * step, 0.35);
      if (b === 7) for (let q = 8; q < 16; q++) snare(T + q * step, 0.25 + (q - 8) * 0.08);
      for (let q = 0; q < 16; q++) hat(T + q * step, q % 4 === 2 ? 1 : 0.45, q % 4 === 2 ? 34 : 70);
      for (const q of [0, 2, 3, 6, 8, 10, 11, 14]) { let y = 0; const up = q === 11 || q === 14 ? 1.1892 : 1; put(1, T + q * step, step * 1.7, (t) => { const s = ((f * 2 * up * t) % 1) * 2 - 1, s2 = ((f * 2.012 * up * t) % 1) * 2 - 1; y += (Math.tanh((s + s2) * 1.6) - y) * (0.03 + 0.16 * Math.exp(-t * 14)); return (y * 0.42 + Math.sin(TAU * f * up * t) * 0.34) * Math.exp(-t * 4.5) * Math.min(1, t * 300); }); }
      clank(T + 7 * step, 1); clank(T + 13 * step, 0.6);
      { let y = 0; put(2, T, 4 * spb, (t) => { const c4 = [f * 4, f * 6, f * 8.02].reduce((s, q) => s + ((q * t) % 1) * 2 - 1, 0); y += (Math.tanh(c4 * 1.3) - y) * (0.05 + 0.05 * Math.sin(t * TAU * (1 / (4 * spb)) - 1.57)); const g = 0.55 + 0.45 * (Math.floor(t / step) % 4 === 0 || Math.floor(t / step) % 4 === 3 ? 1 : 0); return y * 0.16 * g; }); }
    }
    return L.map((d) => { const b = c.createBuffer(1, n, sr); b.copyToChannel(d as Float32Array<ArrayBuffer>, 0); return b; });
  }
}
