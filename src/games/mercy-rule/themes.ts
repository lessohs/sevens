// Every fighter brings their own music, and it plays for whoever is winning. It's written over the same eight bars as the drums and
// bass in `audio.ts` (D, D, F, C sharp, D, D, G, F sharp; all minor), so any theme can come and go on top of them at any moment.
// Like every sound here it's made from scratch: tunes written down below, played on instruments that are a few lines of maths.

import type { FighterId } from './roster.ts';

export const BPM = 142, BARS = 8;
const TAU = Math.PI * 2, STEP = 60 / BPM / 4;
/** How many samples the loop is. Everything that plays together is exactly this long. */
export const loopLength = (sr: number) => Math.floor((BARS * 4 * 60 / BPM) * sr);
const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (n: string) => NOTE[n[0]] + (n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0) + 12 * (+n.at(-1)! + 1);
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** 'D5 4 - 2 F5 2 | …': a note (or a rest) and how many sixteenths it lasts; a bar is sixteen. */
export function tune(s: string): { at: number; len: number; m: number }[] {
  const out: { at: number; len: number; m: number }[] = [];
  s.split('|').forEach((bar, b) => {
    const w = bar.trim().split(/\s+/);
    let at = b * 16;
    for (let i = 0; i < w.length; i += 2) { if (w[i] !== '-') out.push({ at, len: +w[i + 1], m: midi(w[i]) }); at += +w[i + 1]; }
    if (at !== (b + 1) * 16) throw new Error(`Bar ${b + 1} is ${at - b * 16} long: ${bar}`);
  });
  if (s.split('|').length !== BARS) throw new Error('A tune is eight bars');
  return out;
}

/** Root of each bar, and the third above it (always minor). */
const ROOTS = ['D3', 'D3', 'F3', 'C#3', 'D3', 'D3', 'G3', 'F#3'].map(midi);

// Last Rites. The plainchant for the dead, eight hundred years old, on an organ that's far too loud; a bell tolls under it, and the
// second half runs like a toccata.
const CHANT = tune('F4 4 E4 4 F4 4 D4 4 | E4 4 C4 4 D4 8 | F4 4 G4 4 F4 4 E4 4 | D4 4 C#4 4 E4 4 C#4 4 | A4 4 G4 4 A4 4 F4 4 | G4 4 E4 4 F4 8 | Bb4 4 A4 4 Bb4 4 G4 4 | A4 4 F#4 4 C#5 8');
const UNDER = tune('D4 4 C#4 4 D4 4 A3 4 | C4 4 A3 4 A3 8 | C4 8 C4 8 | G#3 8 G#3 8 | D4 8 D4 8 | D4 4 C4 4 D4 8 | D4 8 D4 8 | C#4 8 F#4 8');
// Nightjar. The music played beside the ring at every Thai fight: a reed pipe that never seems to breathe, two drums, finger cymbals.
const REED = tune('D5 2 F5 2 G5 1 F5 1 G5 2 A5 4 G5 2 F5 2 | G5 1 A5 1 G5 2 F5 2 D5 2 F5 2 D5 2 C5 4 | C5 2 F5 2 G#5 2 G5 1 G#5 1 C6 4 G#5 2 G5 2 | G#5 2 E5 2 C#5 2 E5 2 G#5 1 A5 1 G#5 2 E5 4 | A5 2 C6 2 D6 4 C6 1 D6 1 C6 2 A5 4 | G5 2 A5 2 C6 2 A5 2 G5 1 A5 1 G5 2 F5 2 D5 2 | G5 2 Bb5 2 D6 4 C6 2 Bb5 2 A5 2 G5 2 | A5 1 F#5 1 A5 1 C#6 1 A5 2 F#5 2 C#6 1 D6 1 C#6 1 A5 1 C#6 4');
// The Anvil. Low horns, the long war trumpets of Kano, a drum that talks, and a shipyard keeping time.
const HORNS = tune('D3 3 D3 3 F3 2 D3 8 | D3 3 D3 3 G3 2 F3 4 D3 4 | F3 3 F3 3 G#3 2 F3 8 | C#3 3 C#3 3 E3 2 C#3 4 C#3 4 | D3 3 D3 3 F3 2 A3 8 | D3 3 F3 3 G3 2 A3 4 F3 4 | G3 3 G3 3 Bb3 2 G3 8 | F#3 3 F#3 3 A3 2 C#4 8');
const TRUMPET = tune('- 16 | - 4 A4 12 | - 16 | - 4 G#4 12 | - 16 | - 4 D5 12 | - 8 D5 8 | C#5 16');
// Blackout. A signal that keeps dropping out.
const HOOK = tune('- 8 A5 3 F5 3 D5 2 | - 16 | - 8 C6 3 G#5 3 F5 2 | - 16 | D6 3 C6 3 A5 2 C6 3 A5 3 F5 2 | D6 3 F6 3 D6 2 C6 4 A5 4 | Bb5 3 D6 3 G6 2 F6 4 D6 4 | C#6 3 A5 3 F#5 2 C#6 8');

/** The work of making one fighter's theme, in pieces small enough to do between frames. The last piece leaves it in `out`. */
export function theme(id: FighterId, sr: number, out: Float32Array): (() => void)[] {
  const n = out.length, jobs: (() => void)[] = [];
  const nz = () => Math.random() * 2 - 1;
  /** Adds a sound at a sixteenth. Whatever rings past the end comes round to the beginning, so the loop has no seam. */
  const put = (at: number, sec: number, f: (t: number) => number) => {
    const s = Math.floor(at * STEP * sr), m = Math.floor(sec * sr);
    for (let i = 0; i < m; i++) out[(s + i) % n] += f(i / sr) * Math.min(1, (m - i) / 200);
  };
  const each = (notes: { at: number; len: number; m: number }[], f: (x: { at: number; len: number; m: number }) => void) => { for (const x of notes) jobs.push(() => f(x)); };
  const band = (f: number, q: number) => { let a = 0, b = 0; return (x: number, k = 1) => { const w = 2 * Math.sin(Math.PI * Math.min(0.22, (f * k) / sr)); a += w * b; b += w * (x - a - b / q); return b; }; };
  /** Swells in over `up`, holds for `len`, dies away at `off`. */
  const env = (t: number, len: number, up: number, off: number) => Math.min(1, t / up) * (t < len ? 1 : Math.exp(-(t - len) * off));
  const saw = (p: number) => (p % 1) * 2 - 1;

  if (id === 'cormac') {
    const pipes: [number, number][] = [[0.5, 0.5], [1, 1], [2, 0.7], [3, 0.42], [4, 0.5], [6, 0.2], [8, 0.24]];
    const organ = (a: number, off: number) => ({ at, len, m }: { at: number; len: number; m: number }) => {
      const f = hz(m), L = len * STEP * 0.94, puff = band(f * 4, 2);
      put(at, L + 0.3, (t) => { let s = 0; for (const [k, v] of pipes) s += Math.sin(TAU * f * k * t + k) * v; return (Math.tanh(s * (0.72 + 0.05 * Math.sin(TAU * 6.1 * t))) + puff(nz()) * Math.exp(-t * 60) * 0.8) * env(t, L, 0.012, off) * a; });
    };
    each(CHANT, organ(0.34, 16)); each(UNDER, organ(0.18, 16));
    // Men's voices, an octave down.
    each(CHANT, ({ at, len, m }) => {
      const f = hz(m - 12), L = len * STEP, ps = [0, 1, 2, 3].map((i) => ({ p: i * 0.27, d: 1 + (i - 1.5) * 0.004, v: 4.6 + i * 0.5 })), a = band(430, 5), b = band(820, 6), c = band(2500, 7);
      put(at, L + 0.25, (t) => { let s = 0; for (const v of ps) { v.p += (f * v.d * (1 + 0.005 * Math.sin(TAU * v.v * t))) / sr; s += saw(v.p); } return (a(s) + b(s) * 0.7 + c(s) * 0.16) * env(t, L, 0.06, 13) * 0.17; });
    });
    ([[0, 74], [32, 77], [64, 74], [96, 74]] as const).forEach(([at, m]) => jobs.push(() => put(at, 4, (t) => [[0.5, 0.6, 0.9], [1, 1, 1.2], [1.19, 0.6, 1.8], [1.5, 0.4, 2.2], [2, 0.6, 2.4], [2.74, 0.35, 4], [3.76, 0.2, 6]].reduce((s, [k, v, d]) => s + Math.sin(TAU * hz(m - 12) * k * t) * v * Math.exp(-t * d), 0) * 0.17 + nz() * Math.exp(-t * 300) * 0.12)));
    for (let b = 4; b < 8; b++) for (let q = 0; q < 16; q++) jobs.push(() => organ(0.085, 40)({ at: b * 16 + q, len: 0.8, m: ROOTS[b] + 12 + [12, 7, 3, 7, 15, 7, 3, 7][q % 8] }));
  }

  if (id === 'nightjar') {
    each(REED, ({ at, len, m }) => {
      const f = hz(m), L = len * STEP * 0.97, a = band(1150, 3), b = band(2650, 4), slow = len > 2 ? 0.011 : 0.004;
      let p = 0, q = 0;
      put(at, L + 0.05, (t) => {
        // Every note is slid up to, and the long ones shake.
        const w = f * 2 ** ((-1.6 * Math.exp(-t * 55)) / 12) * (1 + slow * Math.min(1, t * 6) * Math.sin(TAU * 6.8 * t));
        p += w / sr; q += (w * 1.0035) / sr;
        const s = (p % 1 < 0.16 ? 1 : -0.19) + (q % 1 < 0.22 ? 0.6 : -0.17);
        return (a(s) + b(s) * 0.42 + s * 0.05) * env(t, L, 0.008, 70) * 0.27;
      });
    });
    for (let q = 0; q < BARS * 16; q += 4) jobs.push(() => { const open = q % 8 === 0; put(q, open ? 0.9 : 0.12, (t) => [3140, 4710, 4760, 7350, 9900].reduce((s, f, i) => s + Math.sin(TAU * f * t + i) * Math.exp(-t * (open ? 4 + i * 1.6 : 42)), 0) * 0.055); });
    const drum = (at: number, f: number, a: number) => jobs.push(() => { let p = 0; const s = band(1500, 1.2); put(at, 0.26, (t) => { p += (f * (1 + 0.5 * Math.exp(-t * 60))) / sr; return (Math.sin(TAU * p) * Math.exp(-t * 15) + Math.sin(TAU * p * 1.59) * Math.exp(-t * 26) * 0.4 + s(nz()) * Math.exp(-t * 80) * 0.9) * a; }); });
    for (let b = 0; b < BARS; b++) {
      for (const q of [0, 3, 6, 8, 11, 14]) drum(b * 16 + q, 262, 0.24);
      for (const q of b % 4 === 3 ? [2, 5, 9, 10, 12, 13, 15] : [2, 5, 10, 13]) drum(b * 16 + q, 174, 0.27);
    }
  }

  if (id === 'anvil') {
    const brass = (a: number, up: number, bright: number) => ({ at, len, m }: { at: number; len: number; m: number }) => {
      const f = hz(m), L = len * STEP * 0.86, ps = [0, 0.3, 0.6].map((p, i) => ({ p, d: 1 + (i - 1) * 0.005 }));
      let y = 0, z = 0;
      put(at, L + 0.12, (t) => { let s = 0; for (const v of ps) { v.p += (f * v.d * (1 - 0.03 * Math.exp(-t * 40))) / sr; s += saw(v.p); } const e = env(t, L, up, 26), k = Math.min(0.6, (bright * f * (0.6 + 3.4 * e * Math.exp(-t * 2.2) + 1.2 * e)) / sr); y += (s - y) * k; z += (y - z) * k; return Math.tanh(z * 1.5) * e * a; });
    };
    each(HORNS, brass(0.36, 0.018, 5)); each(HORNS.map((x) => ({ ...x, m: x.m + 7 })), brass(0.2, 0.022, 5)); each(HORNS.map((x) => ({ ...x, m: x.m - 12 })), brass(0.26, 0.014, 7));
    // Long, straight and as tall as he is: they blow one note and lean on it.
    each(TRUMPET, brass(0.24, 0.16, 7)); each(TRUMPET.map((x) => ({ ...x, m: x.m - 5 })), brass(0.13, 0.2, 7));
    const steel = (at: number, a: number, k: number) => jobs.push(() => put(at, 0.7, (t) => [617, 1409, 2233, 3187, 4471].reduce((s, f, i) => s + Math.sin(TAU * f * k * t + i) * Math.exp(-t * (7 + i * 5)) * (1 - i * 0.14), 0) * 0.11 * a + nz() * Math.exp(-t * 240) * 0.24 * a));
    const talk = (at: number, a: number, from: number, to: number) => jobs.push(() => { let p = 0; const s = band(900, 1.4); put(at, 0.34, (t) => { p += hz(from + (to - from) * Math.min(1, t * 9)) / sr; return (Math.sin(TAU * p) + Math.sin(TAU * p * 2.02) * 0.35) * Math.exp(-t * 10) * 0.3 * a + s(nz()) * Math.exp(-t * 70) * 0.3 * a; }); });
    for (let b = 0; b < BARS; b++) {
      for (const [q, a, k] of [[0, 1, 1], [3, 0.55, 1.26], [6, 0.8, 1], [9, 0.55, 1.26], [12, 0.9, 1], [14, 0.4, 1.26]]) steel(b * 16 + q, a, k);
      for (const [q, x, y] of b % 2 ? [[8, 50, 57], [10, 57, 52], [11, 50, 59], [13, 59, 50], [14, 50, 57], [15, 57, 50]] : [[4, 50, 55], [7, 55, 50], [12, 50, 57]]) talk(b * 16 + q, 1, x, y);
    }
  }

  if (id === 'blackout') {
    const chip = (at: number, len: number, m: number, a: number, bits: number, hold: number) => { const f = hz(m), L = len * STEP * 0.9; let p = 0, i = 0, y = 0; put(at, L + 0.03, (t) => { p += f / sr; if (i++ % hold === 0) y = Math.round(((p % 1 < 0.28 + 0.2 * Math.sin(TAU * 0.7 * (t + at)) ? 1 : -0.6) * 0.7 + Math.sin(TAU * p * 2) * 0.3) * env(t, L, 0.002, 120) * Math.exp(-t * 2.2) * bits) / bits; return y * a; }); };
    each(HOOK, ({ at, len, m }) => { chip(at, len, m, 0.27, 7, 3); chip(at, len, m - 12, 0.16, 5, 6); });
    for (let b = 0; b < BARS; b++) {
      for (let q = 0; q < 16; q++) jobs.push(() => chip(b * 16 + q, 0.9, ROOTS[b] + 12 + [0, 7, 12, 15, 19, 15, 12, 7, 0, 7, 12, 15, 24, 19, 15, 12][q], q % 4 ? 0.1 : 0.15, 9, 2));
      // A wall of saws that ducks out of the way of every kick drum.
      jobs.push(() => {
        const ps = [0, 7, 12, 15, 19].flatMap((k, i) => [-1, 0, 1].map((d) => ({ p: Math.random(), f: hz(ROOTS[b] + k) * (1 + d * 0.0062), a: i > 2 ? 0.7 : 1 }))), L = 16 * STEP;
        let y = 0;
        put(b * 16, L, (t) => { let s = 0; for (const v of ps) { v.p += v.f / sr; s += saw(v.p) * v.a; } const beat = (t / (STEP * 4)) % 1, wob = b > 5 ? 0.5 + 0.5 * Math.cos(TAU * (t / (STEP * (b === 6 ? 2 : 1.3333)))) : 1; y += (s - y) * (0.05 + 0.3 * wob); return Math.tanh(y * 0.3) * (1 - Math.exp(-beat * 6)) * Math.min(1, t * 90) * 0.32; });
      });
    }
    // The signal sticks: the last beat of every fourth bar is one sliver of sound, over and over, faster and faster.
    for (const b of [3, 7]) jobs.push(() => {
      const from = Math.floor((b * 16 + 12) * STEP * sr), all = Math.floor(4 * STEP * sr), first = out.slice(from, from + Math.floor(STEP * sr));
      let at = 0;
      for (let size = first.length; at < all; size = Math.max(Math.floor(sr * 0.012), Math.floor(size * 0.72))) { for (let i = 0; i < size && at + i < all; i++) out[(from + at + i) % n] = first[i] * Math.min(1, i / 60, (size - i) / 60) * 0.95; at += size; }
    });
  }

  // All four as loud as each other, and no peak loud enough to crackle.
  jobs.push(() => { let s = 0; for (let i = 0; i < n; i++) s += out[i] * out[i]; const k = 0.17 / Math.sqrt(s / n || 1); for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * k * 1.15) / 1.15; });
  return jobs;
}
