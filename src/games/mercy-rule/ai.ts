// The computer opponent. It presses the same buttons a player does and sees the fight a few frames late, like a
// person's reactions: the later, the easier. Each fighter has their own temper.

import { type FighterId, STATS } from './roster.ts';
import { type Power, POWERS } from './powers.ts';
import { type Aim, aimed, B, LANDED, moveLen, type MoveKey, moveOf, type P, type State, SUPER } from './sim.ts';

export const LEVELS = ['Spectator', 'Brawler', 'Contender', 'Champion', 'No mercy'] as const;

interface Skill {
  /** Reaction time in frames; how often it attacks; and how often it answers an attack with a block, a parry or a sidestep. */
  see: number; push: number; block: number; parry: number; dodge: number;
  /** How far it gets through its combos, escapes throws, breaks combos. */
  combo: number; tech: number; brk: number;
  /** How well it learns your habits: covering up when it knows what's coming, and hitting back when you're open. */
  read: number;
}
const SKILL: Skill[] = [
  { see: 26, push: 0.012, block: 0.18, parry: 0, dodge: 0, combo: 0.25, tech: 0, brk: 0, read: 0 },
  { see: 20, push: 0.024, block: 0.38, parry: 0.03, dodge: 0.04, combo: 0.5, tech: 0.12, brk: 0.05, read: 0.12 },
  { see: 14, push: 0.040, block: 0.56, parry: 0.09, dodge: 0.08, combo: 0.72, tech: 0.3, brk: 0.2, read: 0.75 },
  { see: 10, push: 0.060, block: 0.6, parry: 0.14, dodge: 0.1, combo: 0.88, tech: 0.5, brk: 0.45, read: 0.84 },
  { see: 7, push: 0.085, block: 0.66, parry: 0.26, dodge: 0.08, combo: 0.98, tech: 0.7, brk: 0.8, read: 0.97 },
];

/** Temper: how eager on each level (tuned so all four are a fair match), how close they like to be, how often they throw, parry and circle; and their favourite strings. */
const STYLE: Record<FighterId, { eager: number[]; near: number; grab: number; parry: number; circle: number; far: number; strings: string[] }> = {
  cormac: { eager: [1.33, 1.2, 1.46, 1.16, 0.6], near: 1.46, grab: 0.8, parry: 1.2, circle: 1.2, far: 0, strings: ['l l h S', 'l l l k h 2', 'l l k fh S', 'l l dl k 3', 'l k h S 2', 'dl l l h', 'l dl k dh J l l h'] },
  nightjar: { eager: [1.02, 1.03, 0.98, 1.13, 1.05], near: 1.55, grab: 1.2, parry: 1, circle: 0.8, far: 0.8, strings: ['l l k h', 'k l l S', 'l l h 2', 'l l l dk h S', 'dk k 3 l k h', 'dl k dh J l k h', 'fh k 2', 'bS'] },
  anvil: { eager: [0.73, 0.77, 0.88, 0.63, 0.78], near: 1.6, grab: 2.4, parry: 1.3, circle: 0.4, far: 0.7, strings: ['l l h', 'l l k h', 'k h 2', 'fh k', 'l h fh', 'dl l k', 'l bS l k'] },
  blackout: { eager: [0.82, 0.86, 0.71, 0.82, 1.8], near: 1.6, grab: 1, parry: 1.2, circle: 1.4, far: 0.8, strings: ['l l k h', 'k l l S', 'dk l k', 'l l l k dh J l l k', 'h bS', 'l l h 2 l k', 'fh l l k', 'bS l l', 'l bS k h'] },
};
const CODE: Record<string, number> = { l: B.light, h: B.heavy, k: B.kick, S: B.special, t: B.throw, U: B.super, J: B.jump, 1: B.p1, 2: B.p2, 3: B.p3, 4: B.p4 };
const bitsOf = (w: string) => { let n = 0; for (const c of w) n |= c === 'd' ? B.duck : c === 'f' ? B.F : c === 'b' ? B.B : CODE[c]; return n; };

const WAY: Record<Aim, number> = { mid: 0, low: 0, high: B.F, left: B.L, right: B.R };

interface Seen { st: string; mv: string; t: number; dist: number; y: number; gT: number }

export class Brain {
  private seen: Seen[] = [];
  private seed: number;
  private skill: Skill;
  private queue: string[] = [];
  /** Jumping in: when to swing. */
  private leap = 0;
  private hold = 0;
  private held = 0;
  private answered = -1;
  private plan: { kind: 'block' | 'parry' | 'step' | 'jump'; at: number; until: number; low: boolean; way?: number } | null = null;
  private walk = { f: 0, r: 0, until: 0 };
  private last = 0;
  private wake = 0;
  private wakeLow = false;
  private under = 0;
  /** What they've been opening with lately (older ones fade), how often they come straight back in, and how often we've been thrown. */
  private habit = { H: 0, M: 0, L: 0, O: 0, T: 0 };
  private rush = 0.4;
  private thrown = 0;
  /** How many times running they've opened with the same thing. */
  private same = 0;
  private opener = '';
  private free = 99;
  private was = 'free';
  private sawT = 99;
  private sawMv = '';
  private late: number;
  private swingT = 99;

  /** Things in the cage it has already decided about. */
  private minded = new Set<number>();

  private level: number;

  constructor(level: number, private id: FighterId, seed = 1) {
    this.level = Math.min(level, SKILL.length - 1);
    this.skill = SKILL[this.level];
    this.late = this.skill.see;
    this.wantAt = 30 + (seed % 90);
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
    // Nobody reacts at exactly the same speed every time, so no punch is always seen, or never.
    if (o.st === 'atk' && o.t < 2 && o.t < this.swingT) this.late = k.see - 1 + Math.floor(this.rnd() * 5);
    this.swingT = o.st === 'atk' ? o.t : 99;
    // Blinded, it's guessing.
    if (p.dark) this.late = Math.max(this.late, k.see + 8);
    const v = this.seen[Math.max(0, this.seen.length - 1 - this.late)];
    this.learn(p, o, v);
    // A press lasts a couple of frames, then lets go, so the next one counts as new.
    if (this.hold > 0) { this.hold--; return this.held; }
    if (this.held) { this.held = 0; return (this.last = 0); }
    const press = (bits: number, n = 2) => { this.held = bits; this.hold = n - 1; return bits; };
    if (s.stop > 0) return this.last;
    if (s.phase === 'finish' && s.winner === me) return this.finish(s, p, o, dist, press);
    if (s.phase !== 'fight') { this.queue = []; this.plan = null; return 0; }

    if (p.st === 'thrown') return p.t === 6 && this.rnd() < k.tech + (0.95 - k.tech) * k.read * Math.min(1, (this.thrown - 1) / 3) ? press(B.throw) : 0;
    if ((p.st === 'hit' || p.st === 'stagger') && p.combo >= 3 && p.meter >= 50 && p.t === 2 && this.rnd() < k.brk * 0.6) return press(B.guard);
    if (p.st === 'atk') return this.follow(p, o, press);
    if (p.st === 'jump') {
      if (this.leap && p.t >= this.leap) { this.leap = 0; return press(B.heavy); }
      return !this.leap && this.queue.length && o.combo > 0 && p.t > 8 && p.t < LANDED ? press(bitsOf(this.queue.shift()!)) : 0;
    }
    // Just landed from hitting them in the air: carry straight on.
    if (p.st === 'free' && o.combo > 0 && p.str > 0 && this.queue.length && dist < 1.9) return press(bitsOf(this.queue.shift()!));
    this.queue = p.st === 'free' || p.st === 'duck' || p.st === 'blk' ? this.queue : [];

    // Something of theirs is in the cage.
    if (p.st === 'free' || p.st === 'duck' || p.st === 'blk') { const n = this.mind(s, me, press); if (n) return n; }
    // Having the life pulled out of us: hit him or get out.
    if (o.st === 'cast' && p.slow && p.st === 'free' && o.t > k.see) return dist < st.near + 0.2 ? this.begin(st.strings[0], press) : this.rnd() < 0.08 + k.read * 0.1 ? press(B.dash | (dist < 2.1 ? B.F : B.B), 3) : (this.last = dist < 2.1 ? B.F : B.B);

    // Someone's swinging: decide once per swing what to do about it.
    const m = v.st === 'atk' && v.mv ? moveOf(o.id, v.mv) : null, now = v.t + this.late;
    if (m && v.st === 'atk' && o.st === 'atk' && s.f - v.t !== this.answered && Math.abs(s.f - this.late - v.t - this.answered) > 3) {
      this.answered = s.f - this.late - v.t;
      const start = m.hits ? m.hits[0] : m.s, near = dist < m.rch + 0.5, r = this.rnd(), len = (m.hits ? m.hits[m.hits.length - 1] : m.s) + m.a;
      if (near && !m.counter) {
        const pr = k.parry * st.parry * (m.throw ? 0 : 1);
        if (r < pr && start - now > 1) this.plan = { kind: 'parry', at: s.f + Math.max(0, start - now - 2 - Math.floor(this.rnd() * 4)), until: s.f + len - now, low: false };
        else if (r < pr + k.dodge) this.plan = { kind: m.v === 'L' || m.throw ? 'jump' : 'step', at: s.f, until: s.f + 4, low: m.v === 'H' };
        else if (r < pr + k.dodge + k.block + (1 - pr - k.dodge - k.block) * k.read * Math.min(1, this.same / 4) && !m.throw) this.plan = { kind: 'block', at: s.f, until: s.f + len - now + 3, low: m.v === 'L' ? this.rnd() < 0.35 + k.see * -0.01 + k.block * 0.7 : false, way: this.rnd() < k.read * 0.4 ? WAY[aimed(o.id, v.mv as MoveKey)] : 0 };
      }
    }
    if (this.plan) {
      const q = this.plan;
      if (s.f > q.until || (q.kind !== 'step' && q.kind !== 'jump' && o.st !== 'atk' && s.f > q.at + 6)) this.plan = null;
      else if (s.f < q.at) return 0;
      else if (q.kind === 'jump') { this.plan = null; this.leap = dist < 1.8 && this.rnd() < k.combo * 0.6 ? 14 : 0; return press(B.jump, 3); }
      else if (q.kind === 'step') { this.plan = null; return q.low && this.rnd() < 0.5 ? press(B.duck, 14) : press(B.dash | (this.rnd() < 0.5 ? B.L : B.R), 3); }
      else return (this.last = B.guard | (q.low ? B.duck : p.st === 'blk' ? q.way ?? 0 : 0));
    }
    if (p.st !== 'free' && p.st !== 'duck' && p.st !== 'blk') return 0;
    // Just been hit or got up: the better ones cover up for a moment.
    if (this.under > 0) {
      // Waiting under the high punches: once the last one goes over, straight up into them. (After the first two there's another coming.)
      this.under--;
      const om = o.st === 'atk' && o.mv ? moveOf(o.id, o.mv) : null;
      if (om && om.v !== 'H') this.under = 0;
      else if (om && (o.mv === 'l1' || o.mv === 'l2')) this.under = 24;
      else if (om && o.t >= om.s && dist < 1.6) { this.under = 0; return press(B.duck | B.heavy); }
      return (this.last = B.duck);
    }
    if (this.wake > 0) { this.wake--; return (this.last = B.guard | (this.wakeLow ? B.duck : 0)); }
    if (p.st === 'free' && p.safe === 6 && this.rnd() < k.block) return this.cover(14 + Math.floor(this.rnd() * 12));
    if (this.free === 0 && dist < 2 && this.rnd() < k.read) {
      // Blocked it, and they're still finishing the swing: our turn.
      if (this.was === 'bstun' && o.st === 'atk' && o.mv) {
        const om = moveOf(o.id, o.mv), left = moveLen(om) - o.t, spent = om.hits ? o.done === (1 << om.hits.length) - 1 : o.t >= om.s + om.a;
        if (spent && left > 4 && dist < 1.74) return this.begin(left > 16 ? 'h S' : st.strings[Math.floor(this.rnd() * 2)], press);
      }
      const h = this.habit, all = h.H + h.M + h.L + h.O + h.T;
      if (all > 1 && h.T / all > 0.5) return dist < 1.6 ? this.begin('l l h', press) : press(B.dash | B.B, 3);
      if (this.rnd() < 0.3 + 0.7 * this.rush) {
        if (all > 2 && h.H / all > 0.75 && this.rnd() < k.read * 0.4) { this.under = 34; return (this.last = B.duck); }
        return this.cover(16 + Math.floor(this.rnd() * 8 + k.read * 14));
      }
    }
    // Walking into range again, and we know how this goes.
    if (o.st === 'free' && dist > 1.1 && dist < 1.9 && this.seen[0].dist - dist > 0.25 && this.rnd() < k.read * 0.09 * Math.min(1, (this.habit.H + this.habit.M + this.habit.L + this.habit.O) / 3)) return this.cover(12 + Math.floor(this.rnd() * 10));

    // Coming down on us: meet them on the way with an uppercut.
    if (o.st === 'jump' && v.st === 'jump' && v.t < LANDED && o.t < LANDED && o.y > 0.3 && dist < 1.6 && this.rnd() < k.combo * 0.07) return this.begin('dh', press);
    // An opening: they're reeling, airborne, or have just missed.
    const open = (v.st === 'stagger' || v.st === 'crumple') || (m && now > (m.hits ? m.hits[m.hits.length - 1] : m.s) + m.a + 1 && o.st === 'atk');
    if (o.st === 'air' && v.st === 'air' && dist < 1.7 && o.y < 1.25 && o.vy < 1.4 && o.jug < 4 && this.rnd() < k.combo * 0.5) return this.begin(o.y > 0.5 ? 'l l k' : 'l l l', press);
    if (open && dist < 1.75 && this.rnd() < 0.12 + k.combo * 0.4) {
      if (p.meter >= SUPER && this.rnd() < 0.5) return press(B.super);
      return this.begin(v.st === 'crumple' || v.st === 'stagger' ? (this.rnd() < 0.5 ? 'dh' : 'l l h S') : st.strings[Math.floor(this.rnd() * 3)], press);
    }
    if (s.f >= this.wantAt) { const n = this.want(s, p, o, dist); if (n) return press(B.p1 << (n - 1)); }
    if (o.st === 'down' || o.st === 'getup') return this.roam(s, dist, 1.9, 1);
    // Pick a fight.
    if (this.rnd() < k.push * st.eager[this.level] * (o.hp < p.hp ? 0.9 : 1.15)) {
      if (dist < st.near + 0.1) {
        if (v.st === 'blk' || v.st === 'bstun') return this.rnd() < 0.55 * st.grab ? press(B.throw) : this.begin(['dk', 'fh', 'dl'][Math.floor(this.rnd() * 3)], press);
        if (dist < 1.25 && this.rnd() < 0.16 * st.grab) return press(B.throw);
        if (p.meter >= SUPER && this.rnd() < 0.12) return press(B.super);
        return this.begin(st.strings[Math.floor(this.rnd() * st.strings.length)], press);
      }
      if (dist > 2.1 && dist < 4.2 && this.rnd() < 0.3 * st.far) return press(this.id === 'anvil' && this.rnd() < 0.6 ? B.special | B.B : this.id === 'blackout' && this.rnd() < 0.35 ? B.special | B.B : B.special);
      if (dist > 1.9 && dist < 3 && this.rnd() < 0.12) { this.leap = 12; return press(B.jump | B.F, 3); }
      if (dist > 2.2 && this.rnd() < 0.35) return press(B.dash | B.F, 3);
    }
    return this.roam(s, dist, st.near, st.circle);
  }

  /** When it next thinks about using an ability. */
  private wantAt: number;
  /** An ability worth using right now, or 0. */
  private want(s: State, p: P, o: P, dist: number): number {
    const k = this.skill;
    this.wantAt = s.f + 20 + Math.floor(this.rnd() * (40 + k.see * 9));
    const hp = p.hp / STATS[p.id].hp, lying = o.st === 'down' || o.st === 'getup', rushed = o.st === 'atk' && dist < 2;
    const good = (w: Power): boolean => {
      switch (w.kind) {
        case 'arm': return dist > 1.9 || lying;
        case 'drain': return hp < 0.85 && dist < w.size - 0.3 && dist > 1.75 && !lying && !rushed && o.st !== 'dash';
        case 'shot': return dist > (w.home ? 1.9 : 2.2) && !lying;
        case 'ring': return dist > 1.3 && dist < 3 && !lying && !rushed && o.y === 0;
        case 'light': return hp < 0.8 && (dist > 2 || lying);
        case 'drop': return (dist > 1.8 || lying) && o.st !== 'dash';
        case 'fire': return dist > 1.7 && Math.hypot(o.x, o.z) > 1.2 || lying;
        case 'mark': return dist > 1.7;
        case 'dark': return dist > 1.6 || lying;
        case 'steel': return dist < 2.2 && !lying && !rushed;
        case 'fast': return dist > 1.8;
        case 'rise': return false;
      }
    };
    const list = POWERS[p.id].map((w, i) => (!p.cd[i] && !p.dark && good(w) ? i + 1 : 0)).filter(Boolean);
    return list.length && this.rnd() < 0.25 + k.combo * 0.6 ? list[Math.floor(this.rnd() * list.length)] : 0;
  }

  /** What to do about their fire, anchors and thunderbolts: once each, if it noticed in time. */
  private mind(s: State, me: number, press: (b: number, n?: number) => number): number {
    const p = s.p[me], k = this.skill;
    for (const q of s.props) {
      if (q.who === me || q.done || q.t < k.see) continue;
      const w = POWERS[s.p[q.from].id][q.n - 1], d = Math.hypot(q.x - p.x, q.z - p.z), id = (s.f - q.t) * 4 + q.from * 2 + q.who;
      if (w.kind === 'fire') { if (d < w.size + 0.1 && this.rnd() < 0.02 + k.block * 0.1) return press(B.dash | (this.rnd() < 0.5 ? B.L : this.rnd() < 0.5 ? B.R : B.B), 3); continue; }
      if (this.minded.has(id)) continue;
      const soon = w.kind === 'drop' ? w.n - q.t < 26 && d < w.size + 0.15 : w.kind === 'ring' ? d - (0.4 + (q.t / 60) * w.v!) < 1.1 : w.kind === 'shot' ? d < (w.home ? 1.1 : 1.9) : false;
      if (!soon) continue;
      this.minded.add(id);
      if (this.minded.size > 40) this.minded.clear();
      const r = this.rnd();
      if (w.kind === 'drop') { if (r < k.block + k.dodge) return press(B.dash | (this.rnd() < 0.5 ? B.L : B.R), 3); }
      else if (w.kind === 'ring' && r < k.dodge + k.block * 0.4) return press(B.jump, 3);
      else if (r < k.block + k.dodge) return w.kind === 'shot' && !w.home && this.rnd() < 0.4 ? press(B.duck, 12) : press(B.guard, w.kind === 'shot' ? 10 : 14);
    }
    return 0;
  }

  /** Keeps track of what they do. */
  private learn(p: P, o: P, v: Seen) {
    if (v.st === 'atk' && v.mv && (v.mv !== this.sawMv || v.t < this.sawT - 5)) {
      const m = moveOf(o.id, v.mv as MoveKey), h = this.habit;
      if (v.mv !== 'l2' && v.mv !== 'l3' && v.mv !== 'e1' && v.mv !== 'e2') {
        for (const k of Object.keys(h) as (keyof typeof h)[]) h[k] *= 0.8;
        h[m.throw ? 'T' : m.v]++;
        this.same = v.mv === this.opener ? this.same + 1 : 0;
        this.opener = v.mv;
        if (this.free < 32) this.rush += (1 - this.rush) * 0.35;
      }
    }
    this.sawMv = v.st === 'atk' ? v.mv : ''; this.sawT = v.t;
    if (p.st === 'thrown' && this.was !== 'thrown') this.thrown++;
    // Just got our feet back?
    const stuck = p.st === 'hit' || p.st === 'bstun' || p.st === 'stagger' || p.st === 'crumple';
    if (stuck || p.st === 'thrown' || p.st === 'parry') this.wake = this.under = 0;
    if (stuck || p.st === 'thrown') { this.was = p.st; this.free = -1; }
    else if (this.free++ === 40) this.rush *= 0.75;
    else if (this.free > 1) this.was = 'free';
  }

  /** Guard up, high or low depending on what they usually throw. */
  private cover(n: number): number {
    const h = this.habit, all = h.H + h.M + h.L + h.O;
    this.wakeLow = this.rnd() < (all ? (h.L / all) * (0.4 + 0.6 * this.skill.read) : 0);
    this.wake = n;
    return (this.last = B.guard | (this.wakeLow ? B.duck : 0));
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
    let w = this.queue.shift()!;
    // Not ready yet? On to the next thing.
    while (w && '1234'.includes(w) && (p.cd[+w - 1] || p.dark || !landed)) w = this.queue.shift()!;
    if (!w) return 0;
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
