// The computer opponent. It presses the same buttons a player does and sees the fight a few frames late, like a
// person's reactions: the later, the easier. Each fighter has their own temper.

import type { FighterId } from './roster.ts';
import { B, moveOf, type P, type State, SUPER } from './sim.ts';

export const LEVELS = ['Spectator', 'Brawler', 'Contender', 'Champion', 'No mercy'] as const;

interface Skill {
  /** Reaction time in frames; how often it attacks; and how often it answers an attack with a block, a parry or a sidestep. */
  see: number; push: number; block: number; parry: number; dodge: number;
  /** How far it gets through its combos, escapes throws, breaks combos. */
  combo: number; tech: number; brk: number; hurt: number;
}
const SKILL: Skill[] = [
  { see: 26, push: 0.012, block: 0.18, parry: 0, dodge: 0, combo: 0.25, tech: 0, brk: 0, hurt: 0 },
  { see: 20, push: 0.024, block: 0.38, parry: 0.03, dodge: 0.04, combo: 0.5, tech: 0.12, brk: 0.05, hurt: 0 },
  { see: 15, push: 0.040, block: 0.56, parry: 0.09, dodge: 0.08, combo: 0.72, tech: 0.3, brk: 0.2, hurt: 0 },
  { see: 11, push: 0.060, block: 0.66, parry: 0.17, dodge: 0.1, combo: 0.88, tech: 0.5, brk: 0.45, hurt: 0 },
  { see: 8, push: 0.085, block: 0.66, parry: 0.26, dodge: 0.08, combo: 0.98, tech: 0.7, brk: 0.8, hurt: 0 },
];

/** Temper: how eager, how close they like to be, how often they throw, parry and circle; and their favourite strings. */
const STYLE: Record<FighterId, { eager: number; near: number; grab: number; parry: number; circle: number; far: number; strings: string[] }> = {
  cormac: { eager: 0.85, near: 1.5, grab: 0.8, parry: 1.5, circle: 1, far: 0, strings: ['l l h S', 'l l l', 'l l k', 'dl h', 'fh', 'k S', 'l S'] },
  nightjar: { eager: 1.1, near: 1.55, grab: 1.2, parry: 1, circle: 0.8, far: 0.8, strings: ['l l k', 'k S', 'l l h', 'l l l S', 'dk', 'dl k', 'fh', 'bS'] },
  anvil: { eager: 0.8, near: 1.7, grab: 1.7, parry: 0.6, circle: 0.4, far: 1.3, strings: ['l l h', 'l h', 'k', 'h', 'l l k', 'fh', 'dk', 'l bS'] },
  blackout: { eager: 1.25, near: 1.65, grab: 0.6, parry: 0.8, circle: 1.8, far: 1.5, strings: ['l l k', 'k S', 'dk', 'l l l', 'h', 'l l h', 'fh', 'bS', 'l bS'] },
};
const CODE: Record<string, number> = { l: B.light, h: B.heavy, k: B.kick, S: B.special, t: B.throw, U: B.super };
const bitsOf = (w: string) => { let n = 0; for (const c of w) n |= c === 'd' ? B.duck : c === 'f' ? B.F : c === 'b' ? B.B : CODE[c]; return n; };

interface Seen { st: string; mv: string; t: number; dist: number; y: number; gT: number }

export class Brain {
  private seen: Seen[] = [];
  private seed: number;
  private skill: Skill;
  private queue: string[] = [];
  private hold = 0;
  private held = 0;
  private answered = -1;
  private plan: { kind: 'block' | 'parry' | 'step'; at: number; until: number; low: boolean } | null = null;
  private walk = { f: 0, r: 0, until: 0 };
  private last = 0;
  private wake = 0;

  constructor(level: number, private id: FighterId, seed = 1) {
    this.skill = SKILL[Math.min(level, SKILL.length - 1)];
    this.seed = (seed * 7919 + 17) >>> 0;
  }

  private rnd() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** The buttons to hold this frame. */
  think(s: State, me: number): number {
    const p = s.p[me], o = s.p[1 - me], dist = Math.hypot(o.x - p.x, o.z - p.z), k = this.skill, st = STYLE[this.id];
    this.seen.push({ st: o.st, mv: o.mv, t: o.t, dist, y: o.y, gT: o.gT });
    if (this.seen.length > 40) this.seen.shift();
    const v = this.seen[Math.max(0, this.seen.length - 1 - k.see)];
    // A press lasts a couple of frames, then lets go, so the next one counts as new.
    if (this.hold > 0) { this.hold--; return this.held; }
    if (this.held) { this.held = 0; return (this.last = 0); }
    const press = (bits: number, n = 2) => { this.held = bits; this.hold = n - 1; return bits; };
    if (s.stop > 0) return this.last;
    if (s.phase === 'finish' && s.winner === me) return this.finish(s, p, o, dist, press);
    if (s.phase !== 'fight') { this.queue = []; this.plan = null; return 0; }

    if (p.st === 'thrown') return p.t === 6 && this.rnd() < k.tech ? press(B.throw) : 0;
    if ((p.st === 'hit' || p.st === 'stagger') && p.combo >= 3 && p.meter >= 50 && p.t === 2 && this.rnd() < k.brk * 0.6) return press(B.guard);
    if (p.st === 'atk') return this.follow(p, o, press);
    this.queue = p.st === 'free' || p.st === 'duck' || p.st === 'blk' ? this.queue : [];

    // Someone's swinging: decide once per swing what to do about it.
    const m = v.st === 'atk' && v.mv ? moveOf(o.id, v.mv) : null, now = v.t + k.see;
    if (m && v.st === 'atk' && o.st === 'atk' && s.f - v.t !== this.answered && Math.abs(s.f - k.see - v.t - this.answered) > 3) {
      this.answered = s.f - k.see - v.t;
      const start = m.hits ? m.hits[0] : m.s, near = dist < m.rch + 0.5, r = this.rnd(), len = (m.hits ? m.hits[m.hits.length - 1] : m.s) + m.a;
      if (near && !m.counter) {
        const pr = k.parry * st.parry * (m.throw ? 0 : 1);
        if (r < pr && start - now > 1) this.plan = { kind: 'parry', at: s.f + Math.max(0, start - now - 2 - Math.floor(this.rnd() * 4)), until: s.f + len - now, low: false };
        else if (r < pr + k.dodge) this.plan = { kind: 'step', at: s.f, until: s.f + 4, low: m.v === 'H' || !!m.throw };
        else if (r < pr + k.dodge + k.block && !m.throw) this.plan = { kind: 'block', at: s.f, until: s.f + len - now + 3, low: m.v === 'L' ? this.rnd() < 0.35 + k.see * -0.01 + k.block * 0.7 : false };
      }
    }
    if (this.plan) {
      const q = this.plan;
      if (s.f > q.until || (q.kind !== 'step' && o.st !== 'atk' && s.f > q.at + 6)) this.plan = null;
      else if (s.f < q.at) return 0;
      else if (q.kind === 'step') { this.plan = null; return q.low && this.rnd() < 0.5 ? press(B.duck, 14) : press(B.dash | (this.rnd() < 0.5 ? B.L : B.R), 3); }
      else return (this.last = B.guard | (q.low ? B.duck : 0));
    }
    if (p.st !== 'free' && p.st !== 'duck' && p.st !== 'blk') return 0;
    // Just been hit or got up: the better ones cover up for a moment.
    if (this.wake > 0) { this.wake--; return (this.last = B.guard); }
    if (p.st === 'free' && p.safe === 6 && this.rnd() < k.block) this.wake = 14 + Math.floor(this.rnd() * 12);

    // An opening: they're reeling, airborne, or have just missed.
    const open = (v.st === 'stagger' || v.st === 'crumple') || (m && now > (m.hits ? m.hits[m.hits.length - 1] : m.s) + m.a + 1 && o.st === 'atk');
    if (o.st === 'air' && v.st === 'air' && dist < 1.7 && o.y < 1.25 && o.vy < 1.4 && o.jug < 4 && this.rnd() < k.combo * 0.5) return this.begin(o.y > 0.5 ? 'l l k' : 'l l l', press);
    if (open && dist < 1.75 && this.rnd() < 0.12 + k.combo * 0.4) {
      if (p.meter >= SUPER && this.rnd() < 0.5) return press(B.super);
      return this.begin(v.st === 'crumple' || v.st === 'stagger' ? (this.rnd() < 0.5 ? 'dh' : 'l l h S') : st.strings[Math.floor(this.rnd() * 3)], press);
    }
    if (o.st === 'down' || o.st === 'getup') return this.roam(s, dist, 1.9, 1);
    // Pick a fight.
    if (this.rnd() < k.push * st.eager * (o.hp < p.hp ? 0.9 : 1.15)) {
      if (dist < st.near + 0.1) {
        if (v.st === 'blk' || v.st === 'bstun') return this.rnd() < 0.55 * st.grab ? press(B.throw) : this.begin(['dk', 'fh', 'dl'][Math.floor(this.rnd() * 3)], press);
        if (dist < 1.25 && this.rnd() < 0.16 * st.grab) return press(B.throw);
        if (p.meter >= SUPER && this.rnd() < 0.12) return press(B.super);
        return this.begin(st.strings[Math.floor(this.rnd() * st.strings.length)], press);
      }
      if (dist > 2.1 && dist < 4.2 && this.rnd() < 0.3 * st.far) return press(this.id === 'anvil' && this.rnd() < 0.6 ? B.special | B.B : this.id === 'blackout' && this.rnd() < 0.35 ? B.special | B.B : B.special);
      if (dist > 2.2 && this.rnd() < 0.35) return press(B.dash | B.F, 3);
    }
    return this.roam(s, dist, st.near, st.circle);
  }

  private begin(str: string, press: (b: number, n?: number) => number) {
    const w = str.split(' ');
    this.queue = w.slice(1);
    return press(bitsOf(w[0]));
  }

  /** Mid-combo: carry on while it's landing. */
  private follow(p: P, o: P, press: (b: number, n?: number) => number): number {
    const m = moveOf(p.id, p.mv), first = m.hits ? m.hits[0] : m.s;
    if (!this.queue.length || p.t !== first + 3) return 0;
    const landed = p.touch === 1;
    if (this.rnd() > this.skill.combo * (landed ? 1 : 0.55)) { this.queue = []; return 0; }
    const w = this.queue.shift()!;
    if (w.includes('S') && !landed && this.rnd() < 0.7) return 0;
    if (landed && p.meter >= SUPER && (p.mv === 'l2' || p.mv === 'l3') && o.hp < 520 && this.rnd() < 0.6) return press(B.super);
    return press(bitsOf(w));
  }

  private roam(s: State, dist: number, near: number, circle: number): number {
    if (s.f >= this.walk.until) {
      const r = this.rnd();
      this.walk.until = s.f + 16 + Math.floor(this.rnd() * 34);
      this.walk.r = this.rnd() < 0.42 * circle ? (this.rnd() < 0.5 ? 1 : -1) : 0;
      this.walk.f = dist > near + 0.15 ? 1 : r < 0.22 ? -1 : r < 0.5 ? 1 : 0;
    }
    let f = this.walk.f;
    if (dist > near + 1) f = 1;
    if (dist < near - 0.35 && f > 0) f = 0;
    return (this.last = (f > 0 ? B.F : f < 0 ? B.B : 0) | (this.walk.r > 0 ? B.R : this.walk.r < 0 ? B.L : 0));
  }

  private finish(s: State, p: P, o: P, dist: number, press: (b: number, n?: number) => number): number {
    if (p.st !== 'free' || s.t < 50 || o.st !== 'dizzy') return 0;
    if (dist > 1.3) return B.F;
    return press(this.rnd() < 0.5 ? B.throw : p.meter >= SUPER ? B.super : B.heavy);
  }
}
