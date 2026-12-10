// Every sound is synthesised (no audio files): paintball pops, splats, the bus horn, the engine's drone, zombie
// groans, YEET whooshes, the slot machine and the golf swing.

export type Sound = 'pop' | 'splat' | 'horn' | 'yeet' | 'fore' | 'groan' | 'cash' | 'fix' | 'reels' | 'win' | 'swing' | 'thunk' | 'bump' | 'jingle' | 'reload' | 'lose' | 'thunder' | 'bell' | 'cough' | 'burp' | 'boom' | 'bite' | 'whoosh' | 'scare' | 'scream' | 'spit' | 'gush' | 'ram' | 'honk' | 'hiss';

/** How loud everything is overall, 0-1, chosen by the player (menu or pause screen) and kept between visits. */
const VOL_KEY = 'boys-day:volume';
/** The old fixed level was too loud: new players start at 40% of it. */
const VOL_DEFAULT = 0.4;
/** The master gain at volume 1 (the level the game was mixed at). */
const MIX = 0.5;

export function getVolume(): number {
  try {
    const v = localStorage.getItem(VOL_KEY);
    if (v !== null && isFinite(+v)) return Math.min(1, Math.max(0, +v));
  } catch {
    /* storage blocked */
  }
  return VOL_DEFAULT;
}

export function saveVolume(v: number) {
  try {
    localStorage.setItem(VOL_KEY, String(Math.min(1, Math.max(0, v))));
  } catch {
    /* storage blocked */
  }
}

/** A labelled 0-100% sound slider (keyboard, mouse, touch and the pad's left/right all move it). */
export function volumeSlider(onChange: (v: number) => void): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = 'bd-volume';
  const text = document.createElement('span');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '100';
  input.step = '5';
  input.value = String(Math.round(getVolume() * 100));
  const show = () => (text.textContent = +input.value === 0 ? 'Sound: off' : `Sound: ${input.value}%`);
  show();
  input.addEventListener('input', () => {
    show();
    saveVolume(+input.value / 100);
    onChange(+input.value / 100);
  });
  wrap.append(text, input);
  return wrap;
}

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engine: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private hornOn: { a: OscillatorNode; b: OscillatorNode; gain: GainNode } | null = null;

  /** 0-1: the player's volume (the slider). */
  setVolume(v: number) {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(MIX * Math.min(1, Math.max(0, v)), this.ctx.currentTime, 0.03);
  }

  /** Browsers only start audio after a click or key press. */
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
    this.master = this.ctx.createGain();
    this.master.gain.value = MIX * getVolume();
    this.master.connect(this.ctx.destination);
    this.wind();
  }

  /** A low, moaning night wind under everything (a looped noise, slowly swept). */
  private wind() {
    const c = this.ctx!;
    const len = c.sampleRate * 4;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = last * 0.985 + (Math.random() * 2 - 1) * 0.015;
      d[i] = last * 6;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 320;
    f.Q.value = 2;
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(f.frequency);
    const g = c.createGain();
    g.gain.value = 0.12;
    src.connect(f).connect(g).connect(this.master!);
    src.start();
    lfo.start();
  }

  private tone(t: number, dur: number, type: OscillatorType, f0: number, f1: number, vol: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(t: number, dur: number, freq: number, q: number, vol: number) {
    const c = this.ctx!;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
  }

  /** `vol` 0-1 scales it (distance). */
  play(s: Sound, vol = 1) {
    if (!this.ctx || !this.master || vol <= 0.01) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, vol);
    switch (s) {
      case 'pop':
        this.noise(t, 0.06, 1800, 1.5, 0.35 * v);
        this.tone(t, 0.05, 'square', 220, 90, 0.08 * v);
        break;
      case 'splat':
        this.noise(t, 0.12, 600, 0.8, 0.4 * v);
        break;
      case 'yeet':
        this.tone(t, 0.45, 'sawtooth', 300, 1400, 0.12 * v);
        this.noise(t, 0.3, 2500, 0.6, 0.2 * v);
        break;
      case 'fore':
        this.noise(t, 0.05, 3000, 2, 0.5 * v);
        this.tone(t, 0.08, 'square', 900, 300, 0.2 * v);
        break;
      case 'groan':
        this.tone(t, 0.9, 'sawtooth', 110 + Math.random() * 40, 70, 0.07 * v);
        break;
      case 'cash':
        this.tone(t, 0.12, 'square', 1320, 1320, 0.08 * v);
        this.tone(t + 0.1, 0.25, 'square', 1760, 1760, 0.08 * v);
        break;
      case 'fix':
        this.tone(t, 0.3, 'triangle', 400, 900, 0.15 * v);
        break;
      case 'reels':
        for (let k = 0; k < 8; k++) this.tone(t + k * 0.07, 0.04, 'square', 600 + k * 40, 600 + k * 40, 0.05 * v);
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, k) => this.tone(t + k * 0.1, 0.25, 'triangle', f, f, 0.15 * v));
        break;
      case 'jingle':
        [392, 523, 659, 784, 659, 1047].forEach((f, k) => this.tone(t + k * 0.13, 0.3, 'triangle', f, f, 0.16 * v));
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, k) => this.tone(t + k * 0.22, 0.4, 'sawtooth', f, f * 0.97, 0.1 * v));
        break;
      case 'swing':
        this.noise(t, 0.25, 1200, 0.7, 0.3 * v);
        break;
      case 'thunk':
        this.tone(t, 0.15, 'sine', 160, 60, 0.4 * v);
        break;
      case 'bump':
        this.noise(t, 0.2, 200, 0.7, 0.6 * v);
        this.tone(t, 0.2, 'sine', 90, 40, 0.4 * v);
        break;
      case 'reload':
        this.noise(t, 0.05, 2400, 3, 0.25 * v);
        this.noise(t + 0.25, 0.05, 1800, 3, 0.25 * v);
        break;
      case 'cough':
        for (let k = 0; k < 3; k++) this.noise(t + 0.5 + k * 0.22, 0.12, 700 + k * 120, 1.2, 0.35 * v);
        this.noise(t, 0.5, 300, 0.6, 0.18 * v);
        break;
      case 'burp':
        this.tone(t, 0.5, 'sawtooth', 95, 60, 0.3 * v);
        this.noise(t, 0.4, 180, 2, 0.25 * v);
        break;
      case 'boom':
        this.noise(t, 0.5, 120, 0.5, 0.9 * v);
        this.tone(t, 0.4, 'sine', 80, 30, 0.6 * v);
        this.noise(t, 0.2, 900, 0.8, 0.4 * v);
        break;
      case 'bite':
        this.noise(t, 0.08, 1400, 2, 0.5 * v);
        this.tone(t, 0.15, 'square', 180, 90, 0.2 * v);
        break;
      case 'whoosh':
        this.noise(t, 1.2, 500, 0.5, 0.5 * v);
        this.tone(t, 1.2, 'sine', 120, 700, 0.2 * v);
        break;
      case 'bell':
        // A new round: a low, doomy two-note bell.
        this.tone(t, 1.6, 'triangle', 196, 190, 0.3 * v);
        this.tone(t + 0.5, 2.0, 'triangle', 147, 140, 0.3 * v);
        this.tone(t, 2.2, 'sine', 98, 92, 0.25 * v);
        break;
      case 'thunder':
        this.noise(t, 2.4, 90, 0.5, 0.9 * v);
        this.noise(t + 0.15, 1.6, 180, 0.6, 0.45 * v);
        this.tone(t, 1.8, 'sine', 55, 30, 0.3 * v);
        break;
      case 'scare':
        // The jump scare: a screeching dissonant stab and a thump.
        this.tone(t, 0.7, 'sawtooth', 880, 830, 0.16 * v);
        this.tone(t, 0.7, 'sawtooth', 932, 900, 0.16 * v);
        this.tone(t, 0.6, 'square', 1245, 1180, 0.08 * v);
        this.noise(t, 0.12, 200, 0.6, 0.9 * v);
        this.tone(t, 0.25, 'sine', 70, 35, 0.6 * v);
        break;
      case 'scream':
        // A screamer spotting you: a long rising shriek.
        this.tone(t, 1.2, 'sawtooth', 500, 1500, 0.12 * v);
        this.tone(t + 0.05, 1.1, 'sawtooth', 530, 1580, 0.08 * v);
        this.noise(t, 1.1, 2400, 1.2, 0.18 * v);
        break;
      case 'spit':
        this.noise(t, 0.18, 900, 1.2, 0.4 * v);
        this.tone(t, 0.12, 'square', 260, 120, 0.1 * v);
        break;
      case 'gush':
        // A bloater going pop.
        this.noise(t, 0.5, 300, 0.6, 0.8 * v);
        this.tone(t, 0.3, 'sine', 140, 40, 0.4 * v);
        break;
      case 'ram':
        this.noise(t, 0.35, 160, 0.5, 1 * v);
        this.tone(t, 0.3, 'square', 90, 40, 0.4 * v);
        break;
      case 'honk':
        // A clown's horn.
        this.tone(t, 0.12, 'square', 520, 480, 0.15 * v);
        this.tone(t + 0.15, 0.18, 'square', 400, 360, 0.15 * v);
        break;
      case 'hiss':
        // A wraith showing itself.
        this.noise(t, 0.9, 3500, 0.8, 0.3 * v);
        this.tone(t, 0.9, 'sine', 220, 110, 0.12 * v);
        break;
      case 'horn':
        this.horn(true);
        setTimeout(() => this.horn(false), 350);
        break;
    }
  }

  /** The bus horn: held while the button is (a two-note honk, like a real one). */
  horn(on: boolean) {
    if (!this.ctx || !this.master) return;
    if (on && !this.hornOn) {
      const c = this.ctx;
      const gain = c.createGain();
      gain.gain.value = 0.12;
      const a = c.createOscillator();
      const b = c.createOscillator();
      a.type = b.type = 'square';
      a.frequency.value = 311;
      b.frequency.value = 392;
      a.connect(gain);
      b.connect(gain);
      gain.connect(this.master);
      a.start();
      b.start();
      this.hornOn = { a, b, gain };
    } else if (!on && this.hornOn) {
      const h = this.hornOn;
      h.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      h.a.stop(this.ctx.currentTime + 0.2);
      h.b.stop(this.ctx.currentTime + 0.2);
      this.hornOn = null;
    }
  }

  /** The engine's drone follows the bus's speed. */
  engineAt(speed: number) {
    if (!this.ctx || !this.master) return;
    if (!this.engine) {
      const c = this.ctx;
      const gain = c.createGain();
      gain.gain.value = 0;
      const osc = c.createOscillator();
      const osc2 = c.createOscillator();
      osc.type = 'sawtooth';
      osc2.type = 'square';
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      osc.connect(lp);
      osc2.connect(lp);
      lp.connect(gain).connect(this.master);
      osc.start();
      osc2.start();
      this.engine = { osc, osc2, gain };
    }
    const k = Math.min(1, Math.abs(speed) / 24);
    const t = this.ctx.currentTime;
    this.engine.osc.frequency.setTargetAtTime(38 + k * 70, t, 0.1);
    this.engine.osc2.frequency.setTargetAtTime(19 + k * 35, t, 0.1);
    this.engine.gain.gain.setTargetAtTime(0.05 + k * 0.06, t, 0.2);
  }

  dispose() {
    this.horn(false);
    void this.ctx?.close();
    this.ctx = null;
  }
}
