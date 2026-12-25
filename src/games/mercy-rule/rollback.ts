// Online fights without waiting for the other player: each computer runs the whole fight itself, guesses that the other
// player keeps holding what they last held, and when the guess was wrong goes back to that moment and replays from it.
// Because the rules (sim.ts) are exact, both sides always end up with the same fight. Knows nothing about the network:
// give it a `send`, and hand it what arrives.

import { clone, type Ev, hash, type Rules, type State, step } from './sim.ts';

/** Your own buttons take effect this many frames later, which hides most of the trip. */
export const DELAY = 2;
/** How far it dares to run ahead of what it knows. */
export const AHEAD = 12;
const KEEP = 240;

export type Wire =
  /** Buttons: changes as [frame, buttons], known up to frame `n`; `f` is where the sender's fight is now, `g` how far ahead of us it looks from there. */
  | { k: 'i'; c: [number, number][]; n: number; f: number; g?: number }
  /** A fingerprint of frame `f`, to notice if the two ever disagree. */
  | { k: 'h'; f: number; h: number }
  /** The host's whole fight at frame `f`, to agree again. */
  | { k: 's'; f: number; s: State };

export class Rollback {
  /** The fight as we show it, and one step before (for smooth drawing). */
  state: State;
  prev: State;
  /** How often it had to replay, and how far, lately. */
  rolled = 0;
  desyncs = 0;
  private f: number;
  private mine = new Map<number, number>();
  private theirs = new Map<number, number>();
  /** Their buttons are known up to here. */
  private known: number;
  private lastTheirs = 0;
  private saved = new Map<number, State>();
  private dirty = Infinity;
  private lastSentVal = 0;
  private changes: [number, number][] = [];
  private sentAt = -99;
  private through: number;
  private gap = 0;
  private theirF = 0;
  /** How far ahead each side thinks it is. News takes time to arrive, so both always feel ahead: only the difference counts. */
  private lead = 0;
  private theirLead = 0;
  private skip = 0;
  private played = new Map<string, number>();
  private hashes = new Map<number, number>();
  private checked: number;

  constructor(start: State, private me: 0 | 1, private rules: Rules, private send: (m: Wire) => void) {
    this.state = clone(start);
    this.prev = clone(start);
    this.f = start.f;
    this.known = this.through = this.checked = start.f + DELAY;
    this.saved.set(start.f, clone(start));
  }

  get frame() { return this.f; }
  /** Frames of the other side we're still guessing. */
  get guessing() { return Math.max(0, this.f - this.known); }

  /** One tick of the clock with the buttons held now. Returns what happened, each thing once. */
  tick(buttons: number): Ev[] {
    const out: Ev[] = [];
    if (this.dirty < Infinity) this.replay(out);
    // Too far ahead of them: wait a tick now and then, so neither side does all the guessing.
    this.gap += ((this.lead - this.theirLead) / 2 - this.gap) * 0.05;
    if (this.f - this.known >= AHEAD) { this.flush(true); return out; }
    if (this.gap > 1 && ++this.skip >= 12) { this.skip = 0; this.flush(); return out; }
    const at = this.f + DELAY + 1;
    if (!this.mine.has(at)) {
      this.mine.set(at, buttons);
      if (buttons !== this.lastSentVal) { this.changes.push([at, buttons]); this.lastSentVal = buttons; }
      this.through = at;
    }
    this.flush();
    this.advance(out);
    this.compare();
    return out;
  }

  receive(m: Wire) {
    if (m.k === 'i') {
      if (!Array.isArray(m.c) || typeof m.n !== 'number') return;
      let from = this.known + 1;
      const c = [...m.c].sort((a, b) => a[0] - b[0]);
      for (; from <= m.n && from < this.known + 600; from++) {
        while (c.length && c[0][0] <= from) this.lastTheirs = c.shift()![1] | 0;
        const guess = this.theirs.get(from);
        this.theirs.set(from, this.lastTheirs);
        if (from <= this.f && guess !== this.lastTheirs) this.dirty = Math.min(this.dirty, from);
      }
      this.known = Math.max(this.known, m.n);
      this.theirF = m.f;
      this.lead += (this.f - this.theirF - this.lead) * 0.2;
      if (typeof m.g === 'number' && Number.isFinite(m.g)) this.theirLead = m.g;
      return;
    }
    if (m.k === 'h') { this.hashes.set(m.f, m.h); return; }
    if (m.k === 's' && this.me === 1 && m.s && m.s.p) {
      // The host's word is final.
      if (m.f > this.f) return;
      this.saved.set(m.f, m.s);
      this.dirty = Math.min(this.dirty, m.f + 1);
    }
  }

  private flush(force = false) {
    if (this.changes.length ? this.f - this.sentAt >= 2 || force : this.f - this.sentAt >= 5 || (force && this.through > this.f)) {
      this.send({ k: 'i', c: this.changes, n: this.through, f: this.f, g: Math.round(this.lead * 10) / 10 });
      this.changes = [];
      this.sentAt = this.f;
      if (force) this.sentAt = this.f;
    }
  }

  private inputs(f: number): [number, number] {
    const a = this.mine.get(f) ?? 0;
    let b = this.theirs.get(f);
    if (b === undefined) { b = this.lastTheirs; this.theirs.set(f, b); }
    return this.me === 0 ? [a, b] : [b, a];
  }

  private advance(out: Ev[]) {
    this.prev = clone(this.state);
    const n = this.f + 1, ev = step(this.state, this.inputs(n), this.rules);
    this.f = n;
    this.saved.set(n, clone(this.state));
    for (const e of ev) {
      // A replayed frame says the same things again: only pass on what's new.
      const key = `${e.k}:${e.who}:${e.mv ?? ''}:${e.n ?? ''}`, last = this.played.get(key) ?? -99;
      if (n - last > 5 || (n === last ? false : e.k === 'step')) { this.played.set(key, n); out.push(e); }
    }
    const old = n - KEEP;
    this.saved.delete(old); this.mine.delete(old); this.theirs.delete(old); this.hashes.delete(old);
  }

  private replay(out: Ev[]) {
    const to = this.f, from = this.dirty;
    this.dirty = Infinity;
    const base = this.saved.get(from - 1);
    if (!base) return;
    this.rolled = to - from + 1;
    this.state = clone(base);
    this.f = from - 1;
    while (this.f < to) this.advance(out);
  }

  /** Every second, compare fingerprints of a frame both sides are sure of. */
  private compare() {
    const sure = Math.min(this.known, this.f), at = sure - (sure % 60);
    if (at > this.checked && this.saved.has(at)) { this.checked = at; this.send({ k: 'h', f: at, h: hash(this.saved.get(at)!) }); }
    for (const [f, h] of this.hashes) {
      if (f > sure) continue;
      this.hashes.delete(f);
      const s = this.saved.get(f);
      if (s && hash(s) !== h) { this.desyncs++; if (this.me === 0) this.send({ k: 's', f, s }); }
    }
  }
}
