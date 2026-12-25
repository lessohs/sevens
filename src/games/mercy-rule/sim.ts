// The fight rules. Pure and exact: the same start and the same buttons always give the same fight, on any computer,
// which is what lets two players online each run their own copy (net.ts). So: no Math.random, no sin/cos (browsers
// round them differently), only plain sums and square roots. One step is a sixtieth of a second.

import { MOVE_DATA } from './movedata.ts';
import { EDGE, POWERS } from './powers.ts';
import { type FighterId, STATS } from './roster.ts';

export interface Move {
  /** Startup, active and recovery frames; damage. */
  s: number; a: number; r: number; d: number;
  /** High (ducks under), Mid, Low (block low), Overhead (block standing). */
  v: 'H' | 'M' | 'L' | 'O';
  rch: number; hs: number; bs: number; kb: number; lg: number;
  limb: string; name: string;
  hits?: number[]; last?: number; dur?: number; split?: number[]; end?: number[];
  side?: number; launch?: number; knock?: number; crumple?: number; armor?: number; wall?: number; bounce?: number; trip?: number;
  pull?: number; blink?: number; zap?: number; air?: number; cut?: number; crush?: number; counter?: number; throw?: number;
}
export type MoveKey = 'l1' | 'l2' | 'l3' | 'h' | 'e1' | 'k' | 'e2' | 'low' | 'up' | 'ov' | 's1' | 's2' | 'sup' | 'thr' | 'ctr';
/** What a blow came from: a move, or one of the four abilities. */
export type From = MoveKey | 'a1' | 'a2' | 'a3' | 'a4';
export const MOVES = MOVE_DATA as unknown as Record<FighterId, Record<MoveKey, Move>>;
export const moveOf = (id: FighterId, k: string): Move => MOVES[id][k as MoveKey] ?? POWERS[id][+k[1] - 1]?.hit;
export const moveLen = (m: Move) => m.dur ?? m.last ?? m.s + m.a + m.r;

/** Buttons, as bits. */
export const B = { F: 1, B: 2, L: 4, R: 8, light: 16, heavy: 32, kick: 64, throw: 128, guard: 256, special: 512, super: 1024, dash: 2048, duck: 4096, jump: 8192, p1: 16384, p2: 32768, p3: 65536, p4: 131072 } as const;
export const POWER = B.p1 | B.p2 | B.p3 | B.p4;
const ATTACKS = B.light | B.heavy | B.kick | B.throw | B.special | B.super, ACTS = ATTACKS | B.jump | POWER, WITH = B.F | B.B | B.duck, WAYS = B.F | B.B | B.L | B.R;

export type St =
  | 'free' | 'cast' | 'dash' | 'jump' | 'duck' | 'atk' | 'blk' | 'bstun' | 'parry' | 'hit' | 'stagger' | 'crumple' | 'air' | 'down' | 'getup' | 'thr' | 'thrown' | 'tech' | 'dizzy' | 'ko' | 'win' | 'intro';

export interface P {
  id: FighterId;
  x: number; z: number; y: number;
  /** Which way they face (a unit vector). */
  fx: number; fz: number;
  vx: number; vz: number; vy: number;
  hp: number; meter: number;
  st: St;
  /** Frames in this state. */
  t: number;
  mv: MoveKey | '';
  /** Which of the move's hits have landed or been blocked, as bits; and whether it touched at all (1 hit, 2 blocked). */
  done: number; touch: number; armor: number;
  /** Stun frames left. */
  stun: number;
  /** Which reaction to show. */
  re: string;
  /** Hits taken in a row, and damage in that string. */
  combo: number; cdmg: number; jug: number;
  prev: number; buf: number; bufT: number;
  /** Up to two more presses waiting behind that one, so a string can be tapped out ahead of time. */
  nx: number; ny: number;
  /** This combo so far: which moves it has used (as bits), and how many it has strung together. */
  used: number; str: number;
  /** Frames since guard was pressed (for the parry), and until it can parry again. */
  gT: number; gCd: number;
  /** Guard was pressed during the freeze of an impact: counts as soon as time moves. */
  gb: number;
  /** Which way the guard is aimed: the direction buttons pressed since it went up. */
  gd: number;
  /** The direction last pressed, and how many frames ago: pressed together with guard, whichever finger lands first, it aims it. */
  way: number; wayT: number;
  wins: number; dashX: number; dashZ: number;
  /** Frames during which strikes can't touch them. */
  safe: number;
  /** Total hits landed this match, and parries (for the end screen). */
  landed: number; parries: number; best: number;
  /** Abilities: frames until each is ready again, and which one is being used (1 to 4). */
  cd: [number, number, number, number]; pw: number;
  /** Frames left of: a weapon in hand, being on fire, hull plate, moving fast, being slowed, being blinded, being marked; and hits counted against that mark. */
  arm: number; burn: number; steel: number; fast: number; slow: number; dark: number; mark: number; cuts: number;
}
/** Something an ability put in the cage. */
export interface Prop {
  /** Whose ability and which one; and who it's working for (a parried throw changes sides). */
  from: number; n: number; who: number;
  x: number; z: number; vx: number; vz: number;
  t: number;
  /** It has done what it came to do. */
  done: number;
}

export type Phase = 'intro' | 'ready' | 'fight' | 'finish' | 'ko' | 'over';
export interface State {
  f: number;
  phase: Phase;
  t: number;
  round: number;
  /** Frames left on the clock. */
  clock: number;
  stop: number;
  p: [P, P];
  /** Who won the last round (-1 for a draw) and how. */
  winner: number;
  how: '' | 'ko' | 'time' | 'finish' | 'mercy';
  /** Rounds needed to win. */
  need: number;
  props: Prop[];
}
export interface Ev {
  k: 'hit' | 'block' | 'parry' | 'counter' | 'whiff' | 'throw' | 'tech' | 'wall' | 'land' | 'step' | 'move' | 'break' | 'zap' | 'blink' | 'armor' | 'super' | 'round' | 'fight' | 'ko' | 'finish' | 'finished' | 'mercy' | 'time' | 'over' | 'slam' | 'launch' | 'jump' | 'cast' | 'power' | 'drain' | 'burst' | 'fizz';
  /** Who did it (or whose body, for land and wall). */
  who: number;
  mv?: string; d?: number; n?: number; x?: number; y?: number; z?: number; heavy?: number;
}
export interface Rules { rounds: number; seconds: number; intro: boolean }
export const RULES: Rules = { rounds: 2, seconds: 90, intro: true };

/** The cage: eight flat sides, this far from the middle (less a body's width). */
export const CAGE = 4.62, BODY = 0.34;
const C8 = 0.7071067811865476;
const SIDES = [[1, 0], [C8, C8], [0, 1], [-C8, C8], [-1, 0], [-C8, -C8], [0, -1], [C8, -C8]];
const INTRO = 205, READY = 80, KO = 235, FINISH = 330;
export const SUPER = 100;
/** Jumping: frames to push off, how fast that sends you up, how fast you come down again; the clock once you've used your one attack, and once you've landed; frames to find your feet. */
const PUSH = 4, LEAP = 4.5, FALL = 12.5, SPENT = 60, FEET = 7;
export const LANDED = 200;
/** Which rules a player's copy of the game has. Two different ones can't fight each other online: raise it whenever anything here changes. */
export const RULES_VERSION = 3;

const rootLen = (x: number, z: number) => Math.sqrt(x * x + z * z);

function fresh(id: FighterId, side: number): P {
  return { id, x: 0, z: side ? -1.25 : 1.25, y: 0, fx: 0, fz: side ? 1 : -1, vx: 0, vz: 0, vy: 0, hp: STATS[id].hp, meter: 0, st: 'free', t: 0, mv: '', done: 0, touch: 0, armor: 0, stun: 0, re: '', combo: 0, cdmg: 0, jug: 0, prev: 0, buf: 0, bufT: 0, nx: 0, ny: 0, way: 0, wayT: 99, used: 0, str: 0, gT: 99, gCd: 0, gb: 0, gd: 0, wins: 0, dashX: 0, dashZ: 0, safe: 0, landed: 0, parries: 0, best: 0, cd: [0, 0, 0, 0], pw: 0, arm: 0, burn: 0, steel: 0, fast: 0, slow: 0, dark: 0, mark: 0, cuts: 0 };
}

export function newMatch(a: FighterId, b: FighterId, rules: Rules = RULES): State {
  const s: State = { f: 0, phase: rules.intro ? 'intro' : 'ready', t: 0, round: 1, clock: rules.seconds * 60, stop: 0, p: [fresh(a, 0), fresh(b, 1)], winner: -1, how: '', need: rules.rounds, props: [] };
  if (rules.intro) for (const p of s.p) p.st = 'intro';
  return s;
}
const copy = (p: P): P => ({ ...p, cd: [...p.cd] });
export const clone = (s: State): State => ({ ...s, p: [copy(s.p[0]), copy(s.p[1])], props: s.props.map((q) => ({ ...q })) });

function set(p: P, st: St) {
  p.st = st;
  p.t = 0;
}
const busy = (p: P) => p.st !== 'free' && p.st !== 'duck' && p.st !== 'blk';
export const grounded = (p: P) => p.st !== 'air' && p.st !== 'down' && p.st !== 'thrown';

/** Presses are kept for a moment, so a button hit slightly early still counts. */
function remember(p: P, q: number, held: number) {
  const n = q | (held & WITH);
  if ((p.st !== 'atk' && p.st !== 'cast') || !p.buf) p.buf = n;
  else if (!p.nx) p.nx = n;
  else p.ny = n;
  p.bufT = 14;
}
/** On to the next press waiting. */
function shift(p: P) { p.buf = p.nx; p.nx = p.ny; p.ny = 0; p.bufT = 18; }

function gain(p: P, n: number) {
  p.meter = Math.min(SUPER, p.meter + n * STATS[p.id].meter);
}

/** Which attack a set of buttons means right now, given what's being held. */
function pick(p: P, buf: number, held: number, from: MoveKey | ''): MoveKey | '' {
  if (buf & B.super && p.meter >= SUPER) return 'sup';
  if (buf & B.special) return held & B.B ? 's2' : 's1';
  if (buf & B.throw) return 'thr';
  const low = (held & B.duck) !== 0;
  if (buf & B.heavy) {
    if (from === 'l2') return 'e1';
    if (low) return 'up';
    return held & B.F && from === '' ? 'ov' : 'h';
  }
  if (buf & B.kick) return from === 'l2' ? 'e2' : low ? 'low' : 'k';
  if (buf & B.light) {
    if (low) return 'low';
    // A sledge isn't a jab: he leads with the hand that's holding it.
    if (from === '' && p.arm && p.id === 'anvil') return 'l2';
    return from === 'l1' ? 'l2' : from === 'l2' ? 'l3' : 'l1';
  }
  return '';
}
/** From a jump: quick punches, a kick if theirs isn't aimed at the shins, or an overhead coming down. */
function fromAbove(p: P, o: P, buf: number): MoveKey | '' {
  if (!(buf & (B.light | B.heavy | B.kick))) return '';
  const k: MoveKey | '' = buf & B.kick && moveOf(p.id, 'k').v !== 'L' ? 'k' : buf & B.light ? 'l1' : 'ov';
  return p.str && o.combo && p.used & BIT[k] ? flow(p, buf, '') : k;
}
/** Up after someone you've just hit. Once in a combo, and it makes every move new again. */
function leap(p: P, o: P) {
  set(p, 'jump');
  p.t = PUSH + 1; p.mv = ''; p.y = 0.05; p.vy = LEAP; p.used = JUMPED;
  const d = Math.min(1.6, Math.max(0, rootLen(o.x - p.x, o.z - p.z) - 0.8) * 3);
  p.vx = p.fx * d + o.vx * 0.7; p.vz = p.fz * d + o.vz * 0.7;
}
/** What a move can be cut short into. Bigger number, bigger move: you can only go up. */
const RANK: Record<MoveKey, number> = { l1: 1, l2: 2, low: 2, l3: 3, k: 3, h: 4, ov: 4, up: 4, e1: 5, e2: 5, thr: 9, s1: 6, s2: 6, sup: 8, ctr: 9 };

const ORDER: MoveKey[] = ['l1', 'l2', 'l3', 'low', 'k', 'h', 'ov', 'up', 'e1', 'e2', 's1', 's2', 'sup', 'thr', 'ctr'];
const BIT = Object.fromEntries(ORDER.map((k, i) => [k, 1 << i])) as Record<MoveKey, number>, JUMPED = 1 << 20;
/** Mid-combo, a button means the first of these you haven't used yet: nothing lands twice in one combo, so there's always a new hit to find and never an endless one. */
function flow(p: P, buf: number, from: MoveKey | ''): MoveKey | '' {
  if (buf & B.super) return p.meter >= SUPER ? 'sup' : '';
  const low = buf & B.duck, two = from === 'l2';
  const w: MoveKey[] = buf & B.special ? (buf & B.B ? ['s2', 's1'] : ['s1', 's2'])
    : buf & B.heavy ? (low ? ['up', 'h', 'ov'] : two ? ['e1', 'h', 'ov'] : buf & B.F ? ['ov', 'h', 'e1'] : ['h', 'ov', 'e1'])
    : buf & B.kick ? (low ? ['low', 'k', 'e2'] : two ? ['e2', 'k'] : ['k', 'e2'])
    : buf & B.light ? (low ? ['low', 'l1', 'l2', 'l3'] : p.arm && p.id === 'anvil' ? ['l2', 'l3', 'l1'] : ['l1', 'l2', 'l3']) : [];
  for (const k of w) if (!(p.used & BIT[k]) && !moveOf(p.id, k).counter) return k;
  return '';
}
/** Mid-combo, the wind-up is cut to this many frames, so the next hit arrives before they can breathe. */
const QUICK = 11;

function startMove(s: State, i: number, k: MoveKey, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], m = moveOf(p.id, k), first = m.hits ? m.hits[0] : m.s, going = p.str > 0 && o.combo > 0;
  set(p, 'atk');
  if (!going) p.used = p.str = 0;
  p.used |= BIT[k]; p.str++;
  if (going && k !== 'sup') p.t = Math.min(m.blink ? 6 : 99, Math.max(0, first - QUICK));
  p.mv = k;
  p.done = p.touch = 0;
  p.armor = m.armor ?? 0;
  shift(p);
  if (!p.y) p.vx = p.vz = 0;
  if (k === 'sup') {
    p.meter = 0;
    p.safe = Math.max(p.safe, m.s - 2);
    s.stop = 50;
    ev.push({ k: 'super', who: i });
  }
  ev.push({ k: 'move', who: i, mv: k });
}

function turn(p: P, o: P, rate: number) {
  let dx = o.x - p.x, dz = o.z - p.z;
  const l = rootLen(dx, dz);
  if (l < 1e-6) return;
  dx /= l; dz /= l;
  // Someone right behind you: go round by the nearer shoulder, not straight through the middle (which goes nowhere).
  if (dx * p.fx + dz * p.fz < -0.3) { const w = dx * -p.fz + dz * p.fx < 0 ? -1 : 1, sx = -p.fz * w, sz = p.fx * w; dx = sx; dz = sz; }
  let x = p.fx + (dx - p.fx) * rate, z = p.fz + (dz - p.fz) * rate;
  const n = rootLen(x, z);
  p.fx = x / n; p.fz = z / n;
}

/** Blows that come round the side rather than straight down the middle. */
const SWINGS: Record<FighterId, string> = { cormac: 'l3 h', nightjar: 'l3 h k', anvil: 'l3 h', blackout: 'l3 k e1' };
export type Aim = 'mid' | 'high' | 'low' | 'left' | 'right';
/** Where a guard has to be to meet a move squarely. Their right hand comes in on your left. */
export function aimed(id: FighterId, k: MoveKey): Aim {
  const m = moveOf(id, k);
  return m.v === 'L' ? 'low' : m.v === 'O' ? 'high' : SWINGS[id].split(' ').includes(k) ? (m.limb[0] === 'r' ? 'left' : 'right') : 'mid';
}
/** Where a guard is. */
export const guarding = (p: P, held: number): Aim => (held & B.duck || p.gd & B.B ? 'low' : p.gd & B.F ? 'high' : p.gd & B.L ? 'left' : p.gd & B.R ? 'right' : 'mid');

/** Hits someone can take before they touch the ground again. */
const JUGGLE = 7;
function defend(o: P, m: Move, held: number, from: Aim, up = 0): 'hit' | 'block' | 'parry' | 'miss' {
  if (o.safe > 0 || o.st === 'getup' || o.st === 'down' || o.st === 'thrown' || o.st === 'thr' || o.st === 'tech' || o.st === 'ko' || o.st === 'win') return 'miss';
  const at = guarding(o, held), ducking = o.st === 'duck' || (o.st === 'blk' && at === 'low');
  if (ducking && m.v === 'H') return 'miss';
  // In the air, mid-combo, anything reaches: a low kick finds their legs. Only so high above whoever's hitting, though, and only so often.
  if (o.st === 'air' && ((m.v === 'L' && !o.combo) || o.y - up > 1.35 || o.jug >= JUGGLE)) return 'miss';
  // Jumped over it.
  if (m.v === 'L' && o.y > 0.2 && o.st !== 'air') return 'miss';
  if ((o.st === 'blk' || o.st === 'parry') && o.gT <= STATS[o.id].parry && m.throw === undefined) return 'parry';
  if (o.st === 'blk' || o.st === 'bstun') {
    if (at === 'low') return m.v === 'O' ? 'hit' : 'block';
    // Held up high, the ribs are open; held to one side, the other is.
    if (m.v === 'L' || (at === 'high' && m.v === 'M') || (at === 'left' && from === 'right') || (at === 'right' && from === 'left')) return 'hit';
    return 'block';
  }
  return 'hit';
}

/** What each hit in a combo is worth, next to the first. */
const FADE = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.35, 0.3, 0.26, 0.23, 0.2, 0.18, 0.16, 0.15];

/** Is this blow struck with what's in their hands? */
export const armed = (p: P, m: Move) => p.arm > 0 && (m.limb[1] === 'h' || m.limb[1] === 'e') && m.rch < 3;
/** Standing in your own light. */
const blessed = (s: State, i: number) => s.props.some((q) => q.who === i && POWERS[s.p[q.from].id][q.n - 1].kind === 'light' && rootLen(s.p[i].x - q.x, s.p[i].z - q.z) < POWERS[s.p[q.from].id][q.n - 1].size);

function hurt(s: State, i: number, m: Move, k: From, h: number, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], n = o.combo;
  const isCounter = o.st === 'atk' && o.t < moveOf(o.id, o.mv).s && !n;
  const scale = FADE[Math.min(n, FADE.length - 1)] * (k === 'sup' ? Math.max(1, Math.min(2.2, 0.75 + 0.1 * n)) : 1) * (isCounter ? 1.2 : 1);
  const iron = armed(p, m) && k[0] !== 'a';
  const d = Math.max(1, Math.round(m.d * scale * STATS[o.id].soft * (iron ? EDGE[p.id] : 1) * (o.steel ? 0.58 : 1) * (blessed(s, 1 - i) ? 0.75 : 1)));
  if (o.mark && k !== 'a4' && o.cuts < 15) o.cuts++;
  if (iron && p.id === 'cormac' && m.d >= 75) o.burn = Math.max(o.burn, 90);
  if (iron && p.id === 'blackout') for (const n of [1, 2, 3]) p.cd[n] = Math.max(0, p.cd[n] - 40);
  const last = !m.hits || h === m.hits.length - 1;
  o.hp = Math.max(0, o.hp - d);
  gain(p, d * 0.085); gain(o, d * 0.06);
  // Tough enough to keep swinging through it.
  const om = o.st === 'atk' ? moveOf(o.id, o.mv) : null;
  if (om && (o.armor > 0 || o.steel) && o.t >= 3 && o.t <= om.s + om.a && o.hp > 0 && !m.launch && k !== 'sup') {
    if (!o.steel) o.armor--;
    p.landed++;
    s.stop = 9;
    ev.push({ k: 'armor', who: i, mv: k, d, x: o.x, y: 1.2, z: o.z });
    return;
  }
  o.combo = n + 1;
  o.cdmg = (n ? o.cdmg : 0) + d;
  p.landed++;
  if (o.combo > p.best) p.best = o.combo;
  const big = m.d >= 75 || !!m.knock || !!m.launch;
  // The first blow stops time; the ones after it flow.
  s.stop = k === 'sup' ? (last ? 30 : 7) : big ? (n ? 9 : 12) : n ? 5 : 7;
  // Up there together: the one hitting stays up too.
  if (p.y > 0 && o.y > 0 && p.vy < 1.6) p.vy = 1.6;
  // Head turned by hooks, snapped back by straights, folded by body shots.
  const right = m.limb[0] === 'r';
  o.re = m.v === 'L' ? 'hd' : m.v === 'M' ? 'hb' : m.side ? (right ? 'hl' : 'hr') : m.d >= 60 || m.v === 'O' ? 'hf' : right ? 'hl' : 'hr';
  const wasAir = o.st === 'air';
  const kb = m.kb * (wasAir ? 0.8 : 1);
  o.fx = -p.fx; o.fz = -p.fz;
  o.mv = '';
  o.buf = o.nx = o.ny = o.used = o.str = 0;
  ev.push({ k: isCounter ? 'counter' : 'hit', who: i, mv: k, d, n: o.combo, x: o.x, y: (m.v === 'L' ? 0.4 : m.v === 'M' ? 1.05 : 1.55) + o.y, z: o.z, heavy: big ? 1 : 0 });
  if (o.hp <= 0 && s.phase === 'fight') return knockout(s, i, m, ev);
  if (s.phase === 'finish') return finished(s, i, m, ev);
  const push = (v: number) => { o.vx = p.fx * v; o.vz = p.fz * v; };
  if (m.pull) {
    // Reeled in: slides to arm's length.
    const dist = rootLen(o.x - p.x, o.z - p.z), v = Math.max(0, dist - 0.95) * 8.4;
    push(-v);
    set(o, 'stagger'); o.stun = m.hs; o.re = 'hf';
    return;
  }
  if (wasAir || m.launch) {
    set(o, 'air');
    o.jug++;
    o.vy = (m.launch && !wasAir ? 4.9 : Math.max(1.6, 3.1 - 0.5 * o.jug));
    if (o.y < 0.05) o.y = 0.05;
    push(m.knock && last ? 2.2 : 0.75);
    o.re = 'la';
    if (m.launch) ev.push({ k: 'launch', who: i, x: o.x, y: 1.2, z: o.z });
  } else if ((m.knock && last) || m.trip) {
    set(o, 'air');
    o.jug++;
    o.vy = m.trip ? 1.5 : m.bounce ? 1.2 : 2.5;
    o.y = 0.05;
    o.re = 'kd';
    push(m.trip ? 0.4 : 1.2 + kb * 2.2);
  } else if (o.y > 0.05) {
    // Swatted out of a jump.
    set(o, 'air');
    o.jug++;
    o.vy = 2.2;
    o.re = 'kd';
    push(1 + kb * 2.2);
  } else if (m.crumple) {
    set(o, 'crumple');
    o.stun = 78;
    push(0.3);
  } else {
    set(o, m.wall ? 'stagger' : 'hit');
    o.stun = Math.max(n ? 17 : 0, m.hs + (isCounter ? 7 : 0) - Math.min(6, n >> 1));
    push(kb * 6.4);
  }
}

function knockout(s: State, i: number, m: Move, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i];
  if (p.wins + 1 >= s.need && !m.launch && !m.knock) {
    // Match point: they're out on their feet. Finish it, or don't.
    s.phase = 'finish'; s.t = 0; s.winner = i;
    set(o, 'dizzy');
    o.vx = p.fx * 1.6; o.vz = p.fz * 1.6;
    s.stop = 20;
    ev.push({ k: 'finish', who: i });
    return;
  }
  if (p.wins + 1 >= s.need) {
    s.phase = 'finish'; s.t = 0; s.winner = i;
    ev.push({ k: 'finish', who: i });
    set(o, 'stagger'); o.stun = 40; o.re = 'hf'; o.y = 0; o.vx = p.fx * 1.6; o.vz = p.fz * 1.6;
    s.stop = 20;
    return;
  }
  endRound(s, i, 'ko', ev);
  s.stop = 34;
  if (m.launch || m.knock || o.st === 'air') { set(o, 'air'); o.vy = 3.2; o.y = Math.max(o.y, 0.05); o.vx = p.fx * 2.6; o.vz = p.fz * 2.6; o.re = 'la'; } else { set(o, 'ko'); o.vx = p.fx; o.vz = p.fz; }
}

function finished(s: State, i: number, m: Move, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], last = !m.hits || p.done >= (1 << m.hits.length) - 1;
  if (!last) { set(o, 'stagger'); o.stun = 40; o.vx = o.vz = 0; return; }
  endRound(s, i, 'finish', ev);
  s.stop = 40;
  set(o, 'air');
  o.re = m.knock || m.launch ? 'la' : 'kd';
  o.vy = 3.6; o.y = 0.05; o.vx = p.fx * 3.4; o.vz = p.fz * 3.4;
}

function endRound(s: State, winner: number, how: State['how'], ev: Ev[]) {
  s.phase = 'ko';
  s.t = 0;
  s.winner = winner;
  s.how = how;
  if (winner >= 0) s.p[winner].wins++;
  ev.push({ k: how === 'finish' ? 'finished' : how === 'time' ? 'time' : how === 'mercy' ? 'mercy' : 'ko', who: winner });
}

function strike(s: State, i: number, inputs: readonly number[], ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i];
  if (p.st !== 'atk' || !p.mv) return;
  const k = p.mv, m = moveOf(p.id, k);
  if (m.counter) return;
  let h = -1;
  if (m.hits && !m.throw) h = m.hits.findIndex((f, n) => p.t >= f && p.t < f + m.a && !(p.done & (1 << n)));
  else if (p.t >= m.s && p.t < m.s + m.a && !p.done) h = 0;
  if (h < 0) return;
  const dx = o.x - p.x, dz = o.z - p.z, dist = rootLen(dx, dz);
  const along = dist > 1e-6 ? (dx * p.fx + dz * p.fz) / dist : 1;
  // How far off to the side it still lands: straights are narrow (step around them), swings are wide.
  const arc = m.rch > 3 ? 0.985 : m.side || m.trip ? 0.45 : 0.86;
  if (dist > m.rch + 0.1 + (armed(p, m) ? POWERS[p.id][0].size : 0) || (along < arc && dist > 0.6)) return;
  if (m.throw) return grab(s, i, dist, ev);
  if (o.st === 'atk' && o.mv && moveOf(o.id, o.mv).counter && o.t >= 4 && o.t <= 30 && k !== 'sup') {
    // Turned the other cheek.
    p.done = 1;
    startMove(s, 1 - i, 'ctr', ev);
    o.fx = -p.fx; o.fz = -p.fz; o.safe = 20;
    set(p, 'stagger'); p.stun = 34; p.re = 'hf'; p.mv = '';
    s.stop = 14;
    ev.push({ k: 'parry', who: 1 - i, x: (p.x + o.x) / 2, y: 1.4, z: (p.z + o.z) / 2, n: 1 });
    return;
  }
  meet(s, i, m, k, h, inputs, ev, false);
}

/** A blow arrives: they dodge it, parry it, block it or take it. `far`: it was thrown, so there's no arm to catch. */
function meet(s: State, i: number, m: Move, k: From, h: number, inputs: readonly number[], ev: Ev[], far: boolean): 'hit' | 'block' | 'parry' | 'miss' {
  const p = s.p[i], o = s.p[1 - i], from = far ? 'mid' : aimed(p.id, k as MoveKey), r = defend(o, m, inputs[1 - i], from, p.y);
  if (r === 'miss') return r;
  if (!far) p.done |= 1 << h;
  if (r === 'parry') {
    if (!far) { set(p, 'stagger'); p.stun = m.d >= 75 ? 46 : 38; p.re = 'hf'; p.mv = ''; p.vx = -p.fx * 1.4; p.vz = -p.fz * 1.4; }
    set(o, 'parry');
    o.parries++;
    o.gCd = 0; o.safe = 10;
    gain(o, 14);
    s.stop = 15;
    ev.push({ k: 'parry', who: 1 - i, x: (p.x + o.x) / 2, y: 1.4, z: (p.z + o.z) / 2 });
    return r;
  }
  if (r === 'block') {
    if (!p.touch && !far) p.touch = 2;
    // Met squarely: nothing gets through, and you're ready first.
    const square = from !== 'mid' && guarding(o, inputs[1 - i]) === from;
    const iron = armed(p, m) && !far, crush = iron && p.id === 'anvil' && m.d >= 60;
    const chip = square && !iron ? 0 : Math.round(m.d * (k === 'sup' || k === 's1' ? 0.16 : crush ? 0.2 : iron && p.id === 'nightjar' ? 0.24 : m.d >= 75 || far ? 0.08 : 0.03));
    if (s.phase === 'fight') o.hp = Math.max(1, o.hp - chip);
    set(o, 'bstun');
    o.stun = square ? Math.max(4, m.bs - 9) : m.bs + (crush ? 9 : 0);
    if (square) gain(o, 8);
    const v = square ? 0.4 : m.kb * 4 + 0.9;
    o.vx = p.fx * v; o.vz = p.fz * v;
    gain(p, m.d * 0.03); gain(o, m.d * 0.035);
    s.stop = m.d >= 75 ? 8 : 5;
    ev.push({ k: 'block', who: i, mv: k, x: o.x - p.fx * 0.3, y: m.v === 'L' ? 0.5 : 1.35, z: o.z - p.fz * 0.3, heavy: m.d >= 75 ? 1 : 0, n: square ? 1 : 0 });
    return r;
  }
  if (!far) p.touch = 1;
  hurt(s, i, m, k, h, ev);
  return r;
}

// ------------------------------------------------------------------ abilities
/** Which ability these buttons ask for, if it's ready: 1 to 4, or 0. In the air, only the one that flies. */
function ready(p: P, buf: number): number {
  for (let n = 1; n <= 4; n++) if (buf & (B.p1 << (n - 1))) return !p.cd[n - 1] && !p.dark && (!p.y || POWERS[p.id][n - 1].kind === 'rise') ? n : 0;
  return 0;
}

function startPower(s: State, i: number, n: number, ev: Ev[]) {
  const p = s.p[i], w = POWERS[p.id][n - 1], going = p.str > 0 && s.p[1 - i].combo > 0;
  set(p, 'cast');
  if (!going) p.used = p.str = 0;
  p.str++;
  // Mid-combo there's no time for ceremony.
  if (going) p.t = Math.max(0, w.s - 9);
  p.pw = n; p.mv = ''; p.done = p.touch = p.armor = 0;
  p.cd[n - 1] = w.cd;
  shift(p);
  if (!p.y) p.vx = p.vz = 0;
  ev.push({ k: 'cast', who: i, mv: `a${n}`, x: p.x, z: p.z });
}

/** Everything that runs down by itself. */
function wear(s: State, i: number, ev: Ev[]) {
  const p = s.p[i], on = s.phase === 'fight';
  for (let n = 0; n < 4; n++) if (p.cd[n] > 0) p.cd[n]--;
  if (p.arm > 0) p.arm--;
  if (p.steel > 0) p.steel--;
  if (p.fast > 0) p.fast--;
  if (p.slow > 0) p.slow--;
  if (p.dark > 0) p.dark--;
  if (p.burn > 0) { p.burn--; if (on && s.f % 12 === 0) p.hp = Math.max(1, p.hp - 3); }
  if (p.mark > 0 && --p.mark === 0 && on) {
    // Time's up: all of it, again.
    const q = s.p[1 - i], k = POWERS[q.id].findIndex((x) => x.kind === 'mark'), m = k < 0 ? undefined : POWERS[q.id][k].hit, n = p.cuts;
    p.cuts = 0;
    if (m && n && p.st !== 'thrown' && p.st !== 'thr') {
      ev.push({ k: 'burst', who: 1 - i, n, x: p.x, y: 1.2 + p.y, z: p.z });
      if (p.safe || p.st === 'down' || p.st === 'getup') p.hp = Math.max(1, p.hp - m.d * n);
      else hurt(s, 1 - i, { ...m, d: m.d * n }, 'a4', 0, ev);
    }
  }
}

function cast(s: State, i: number, held: number, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], w = POWERS[p.id][p.pw - 1], can = s.phase === 'fight' || (s.phase === 'finish' && s.winner === i);
  if (p.t <= w.s) turn(p, o, 0.3);
  if (!can) { if (p.t >= w.s) set(p, 'free'); return; }
  if (w.kind === 'drain') { drain(s, i, ev); return; }
  const many = w.many ?? 1, shot = p.t - w.s, prop = (x: number, z: number, v = 0) => { s.props.push({ from: i, n: p.pw, who: i, x, z, vx: p.fx * v, vz: p.fz * v, t: 0, done: 0 }); };
  if (w.kind === 'shot' ? shot >= 0 && shot % (w.gap ?? 1) === 0 && shot < many * (w.gap ?? 1) : shot === 0) {
    ev.push({ k: 'power', who: i, mv: `a${p.pw}`, x: p.x, z: p.z });
    switch (w.kind) {
      case 'arm': p.arm = w.n; break;
      case 'steel': p.steel = w.n; break;
      case 'fast': p.fast = w.n; break;
      case 'mark': o.mark = w.n; o.cuts = 0; break;
      case 'dark': o.dark = w.n; if (o.st === 'cast') { set(o, 'free'); o.pw = 0; } break;
      case 'shot': turn(p, o, 1); prop(p.x + p.fx * 0.45, p.z + p.fz * 0.45, w.v); break;
      case 'ring': case 'light': prop(p.x, p.z); break;
      case 'drop': case 'fire': prop(o.x, o.z); break;
      case 'rise': {
        const near = rootLen(o.x - p.x, o.z - p.z) < w.size;
        if (near && w.hit) meet(s, i, w.hit, `a${p.pw}` as From, 0, [0, 0].map((_, n) => (n === i ? held : o.prev)), ev, true);
        leap(p, o);
        p.vy = near && o.st === 'air' ? 4.9 : 5.6; p.safe = 12;
        ev.push({ k: 'jump', who: i });
        return;
      }
    }
  }
  if (p.t >= w.len) { if (p.y > 0) { set(p, 'jump'); p.t = PUSH + 1; } else set(p, 'free'); }
}

/** Life, a little at a time, for as long as they're in reach and nobody hits him. */
function drain(s: State, i: number, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], w = POWERS[p.id][p.pw - 1], m = w.hit!, at = p.t - w.s, reach = rootLen(o.x - p.x, o.z - p.z);
  if (at < 0) return;
  if (at <= w.n) {
    const held = o.st === 'hit' || o.st === 'stagger' || o.st === 'crumple';
    if (reach > w.size + (at ? 0.5 : 0) || o.safe || !grounded(o) || o.st === 'thr' || o.st === 'getup' || o.st === 'ko') p.t = w.s + w.n + 1;
    else {
      if (!at) {
        p.touch = 1;
        // Caught reeling: they hang there while it's taken.
        if (held && o.combo) { set(o, 'stagger'); o.stun = w.n + 6; o.re = 'hf'; o.vx = o.vz = 0; }
        ev.push({ k: 'power', who: i, mv: `a${p.pw}`, x: o.x, z: o.z });
      }
      turn(p, o, 0.3);
      o.slow = 4;
      if (at % 6 === 5 && s.phase === 'fight') {
        const guard = o.st === 'blk' || o.st === 'bstun', d = Math.max(2, Math.round(m.d * Math.max(0.5, FADE[Math.min(o.combo, FADE.length - 1)]) * STATS[o.id].soft * (guard ? 0.5 : 1) * (o.steel ? 0.58 : 1)));
        o.hp = Math.max(0, o.hp - d); p.hp = Math.min(STATS[p.id].hp, p.hp + Math.ceil(d * 0.6));
        if (o.combo) o.cdmg += d;
        ev.push({ k: 'drain', who: i, d, x: o.x, y: 1.3, z: o.z });
        if (o.hp <= 0) { set(p, 'free'); p.pw = 0; knockout(s, i, m, ev); return; }
      }
      // Out on their feet, there's only one way this goes.
      if (s.phase === 'finish' && at === w.n - 12) { set(p, 'free'); p.pw = 0; finished(s, i, m, ev); return; }
    }
  }
  if (p.t >= w.len) set(p, 'free');
}

/** Everything abilities have left in the cage: moves it on, and sees who it touches. */
function props(s: State, inputs: readonly number[], ev: Ev[]) {
  for (const q of s.props) {
    const p = s.p[q.who], o = s.p[1 - q.who], w = POWERS[s.p[q.from].id][q.n - 1], k = `a${q.n}` as From, on = s.phase === 'fight' || (s.phase === 'finish' && s.winner === q.who);
    q.t++;
    const dx = o.x - q.x, dz = o.z - q.z, d = rootLen(dx, dz);
    if (w.kind === 'shot') {
      if (w.home && d > 0.05) { const v = w.v!; q.vx += ((dx / d) * v - q.vx) * w.home; q.vz += ((dz / d) * v - q.vz) * w.home; }
      q.x += q.vx / 60; q.z += q.vz / 60;
      if (on && !q.done && d < w.size + 0.25 && o.y < 0.9) {
        const was = [p.fx, p.fz], l = rootLen(q.vx, q.vz) || 1;
        // It hits them the way it was flying.
        p.fx = q.vx / l; p.fz = q.vz / l;
        const r = meet(s, q.who, w.hit!, k, 0, inputs, ev, true);
        [p.fx, p.fz] = was;
        if (r === 'parry') { q.who = 1 - q.who; q.vx *= -1.4; q.vz *= -1.4; q.t = 0; } else if (r !== 'miss') q.done = 1;
      }
      if (!q.done && SIDES.some(([x, z]) => q.x * x + q.z * z > CAGE - 0.05)) { q.done = 1; ev.push({ k: 'fizz', who: q.who, mv: k, x: q.x, y: 1.3, z: q.z }); }
    } else if (w.kind === 'ring') {
      const r = 0.4 + (q.t / 60) * w.v!;
      if (on && !q.done && Math.abs(d - r) < 0.3 && o.y < 0.25 && meet(s, q.who, w.hit!, k, 0, inputs, ev, true) !== 'miss') q.done = 1;
    } else if (w.kind === 'drop') {
      if (q.t === w.n) {
        ev.push({ k: 'fizz', who: q.who, mv: k, x: q.x, y: 0, z: q.z });
        if (on && d < w.size + 0.1) meet(s, q.who, w.hit!, k, 0, inputs, ev, true);
      }
    } else if (w.kind === 'fire') {
      if (on && q.t > 10 && d < w.size && o.y < 0.3 && !o.safe) o.burn = Math.max(o.burn, 14);
    } else if (w.kind === 'light') {
      if (on && q.t % 5 === 0 && rootLen(p.x - q.x, p.z - q.z) < w.size) p.hp = Math.min(STATS[p.id].hp, p.hp + 1);
    }
  }
  s.props = s.props.filter((q) => { const w = POWERS[s.p[q.from].id][q.n - 1]; return q.t < w.n + (w.kind === 'drop' ? 50 : 0) && !(w.kind === 'shot' && q.done); });
}

function grab(s: State, i: number, dist: number, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i];
  if (o.safe > 0 || !grounded(o) || o.y > 0 || o.st === 'duck' || (o.st === 'jump' && o.t < LANDED) || o.st === 'getup' || o.st === 'thr' || o.st === 'tech' || o.st === 'ko' || o.st === 'hit' || o.st === 'bstun' || dist > moveOf(p.id, 'thr').rch) return;
  // Strikes beat throws: you can't grab someone whose punch is already landing.
  if (o.st === 'atk' && o.mv && o.t >= moveOf(o.id, o.mv).s - 2 && o.t < moveOf(o.id, o.mv).s + moveOf(o.id, o.mv).a) return;
  p.done = 1;
  set(p, 'thr'); set(o, 'thrown');
  p.mv = 'thr'; o.mv = ''; o.done = 0;
  o.fx = -p.fx; o.fz = -p.fz;
  o.vx = o.vz = p.vx = p.vz = 0;
  o.combo = 0;
  ev.push({ k: 'throw', who: i });
}

function fence(p: P) {
  for (const [nx, nz] of SIDES) {
    const d = p.x * nx + p.z * nz - (CAGE - BODY);
    if (d > 0) { p.x -= nx * d; p.z -= nz * d; }
  }
}

/** How long, once grabbed, you can still press throw back and get out. */
export const TECH = 11;
function runThrow(s: State, i: number, held: readonly number[], ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], m = moveOf(p.id, 'thr');
  // Pressed throw back in time: both let go.
  if (p.t <= TECH && s.phase === 'fight' && held[1 - i] & B.throw && !(o.prev & B.throw)) {
    for (const [a, sgn] of [[p, -1], [o, -1]] as const) { set(a, 'tech'); a.vx = a.fx * sgn * 2.6; a.vz = a.fz * sgn * 2.6; a.mv = ''; }
    ev.push({ k: 'tech', who: 1 - i, x: (p.x + o.x) / 2, y: 1.3, z: (p.z + o.z) / 2 });
    s.stop = 8;
    return;
  }
  const last = m.hits![m.hits!.length - 1], q = Math.min(1, Math.max(0, (p.t - (last - 22)) / 22)), w = q * q * (3 - 2 * q);
  const gap = 0.72 + 0 * w, sx = (m.end![0]) * w, sz = gap + (m.end![1] + 0.35) * w;
  // The body's right is (fz, -fx) turned: side x forward.
  const tx = p.x + p.fx * sz - p.fz * sx, tz = p.z + p.fz * sz + p.fx * sx, e = p.t < 8 ? 0.35 : 1;
  o.x += (tx - o.x) * e; o.z += (tz - o.z) * e;
  // Against the fence, the thrower makes room.
  const bx = o.x, bz = o.z;
  fence(o);
  p.x += o.x - bx; p.z += o.z - bz;
  fence(p);
  const n = m.hits!.indexOf(p.t);
  if (n >= 0) {
    const d = Math.round(m.d * m.split![n] * STATS[o.id].soft), end = n === m.hits!.length - 1;
    if (s.phase === 'fight') o.hp = Math.max(end ? 0 : 1, o.hp - d);
    gain(p, d * 0.06); gain(o, d * 0.05);
    o.combo = n + 1; o.cdmg = (n ? o.cdmg : 0) + d;
    s.stop = end ? 10 : 6;
    ev.push({ k: end ? 'slam' : 'hit', who: i, mv: 'thr', d, n: n + 1, x: o.x, y: end ? 0.15 : 1.2, z: o.z, heavy: 1 });
    if (end && s.phase === 'finish') { endRound(s, i, 'finish', ev); s.stop = 26; }
    else if (end && o.hp <= 0) endRound(s, i, 'ko', ev);
  }
  if (p.t >= moveLen(m)) {
    set(p, s.phase === 'ko' ? 'win' : 'free'); p.mv = '';
    set(o, o.hp <= 0 || s.phase === 'ko' ? 'ko' : 'down');
    if (o.st === 'ko') o.t = 200;
    o.re = 'lie';
    o.combo = 0;
  }
}

/** Where the guard is aimed: at whatever was pressed with it, for as long as both are held, even through being hit. */
function recall(p: P, pressed: number, held: number) {
  const ways = pressed & WAYS;
  if (ways) { p.way = ways | (p.wayT < 9 ? p.way : 0); p.wayT = 0; } else if (p.wayT < 99) p.wayT++;
  p.gd = held & B.guard ? ((p.gd | ways | (pressed & B.guard && p.wayT < 9 ? p.way : 0)) & held) : 0;
}

function control(s: State, i: number, held: number, ev: Ev[]) {
  const p = s.p[i], o = s.p[1 - i], st = STATS[p.id], pressed = (held & ~p.prev) | (p.gb ? B.guard : 0);
  p.gb = 0;
  recall(p, pressed, held);
  if (pressed & ACTS) remember(p, pressed & ACTS, held);
  else if (p.bufT > 0 && --p.bufT === 0) p.buf = p.nx = p.ny = 0;
  if (p.gT < 99) p.gT++;
  if (p.gCd > 0) p.gCd--;
  if (p.safe > 0) p.safe--;
  p.t++;
  wear(s, i, ev);
  if (pressed & B.guard) {
    // Tapping guard again and again doesn't keep the parry open.
    p.gT = p.gCd > 0 ? 99 : 0;
    p.gCd = 26;
  }
  const canAct = s.phase === 'fight' || (s.phase === 'finish' && s.winner === i);
  if (p.st === 'cast') { cast(s, i, held, ev); if ((p.st as St) !== 'free') return; }

  if (p.st === 'atk' && p.mv) {
    const k = p.mv, m = moveOf(p.id, k), len = moveLen(m), first = m.hits ? m.hits[0] : m.s;
    // Overclocked: the way back from a swing goes by half as fast again.
    if (p.fast && p.t > first + m.a && s.f & 1) p.t++;
    if (p.t < m.s - 3) turn(p, o, 0.3);
    if (m.blink && p.t === 8) {
      const d = rootLen(o.x - p.x, o.z - p.z);
      if (d < 4.2) {
        ev.push({ k: 'blink', who: i, x: p.x, y: 1, z: p.z });
        p.x = o.x + (o.x - p.x) / d * 1.0; p.z = o.z + (o.z - p.z) / d * 1.0;
        p.fx = -(p.x - o.x); p.fz = -(p.z - o.z);
        const l = rootLen(p.fx, p.fz); p.fx /= l; p.fz /= l;
        ev.push({ k: 'blink', who: i, x: p.x, y: 1, z: p.z, n: 1 });
      }
      p.safe = 3;
    }
    if (m.zap && k === 's1' && p.t === m.s) ev.push({ k: 'zap', who: i });
    // Stepping in.
    const dist = rootLen(o.x - p.x, o.z - p.z), room = dist > (m.throw ? 0.8 : 0.98) || (o.x - p.x) * p.fx + (o.z - p.z) * p.fz < 0;
    const lunge = m.armor === 2 ? p.t >= m.s - 4 && p.t < m.s + m.a : p.t <= first && !m.throw;
    const home = p.str > 1 && o.combo > 0 && k !== 'sup' && p.t <= first && !m.armor ? Math.min(7, (Math.max(0, dist - 1) / (first - p.t + 1)) * 60) : 0;
    const v = home || (lunge && room && !(m.armor === 2 && p.done) ? (m.lg / (m.armor === 2 ? m.a + 4 : first)) * 60 : k === 'sup' && p.touch && p.t < m.hits![m.hits!.length - 1] && dist > 1.05 ? 3 : 0);
    // Off the ground, whatever speed you jumped with is what you've got.
    if (!p.y || home) { p.vx = p.fx * v; p.vz = p.fz * v; }
    if (k === 'sup' && p.touch === 1 && p.t < m.hits![m.hits!.length - 1]) turn(p, o, 0.3);
    if (p.t === first + m.a && !p.touch) ev.push({ k: 'whiff', who: i, mv: k });
    // A super that didn't touch anyone stops early instead of flailing.
    if (k === 'sup' && !p.touch && p.t === first + m.a + 8) { p.t = 0; p.mv = ''; set(p, 'stagger'); p.stun = 34; p.re = 'hd'; return; }
    if (canAct && p.buf && p.t >= first && k !== 'sup' && k !== 'ctr') {
      if (p.touch === 1 && o.combo > 0) {
        // It landed: into anything you haven't used yet, or up after them.
        if (p.t >= first + 2 && (!m.hits || p.done === (1 << m.hits.length) - 1)) {
          if (p.buf & POWER) {
            const n = ready(p, p.buf);
            if (n) { startPower(s, i, n, ev); return; }
            shift(p);
          } else if (p.buf & B.jump) {
            if (!p.y && !(p.used & JUMPED)) { leap(p, o); shift(p); ev.push({ k: 'jump', who: i }); return; }
            shift(p);
          } else {
            const n = flow(p, p.buf | (held & B.duck), k);
            if (n) { startMove(s, i, n, ev); turn(p, o, 0.6); return; }
            shift(p);
          }
        }
      } else if (!(p.buf & (B.jump | POWER))) {
        const n = pick(p, p.buf, held, k);
        const chain = (k === 'l1' && (n === 'l2')) || (k === 'l2' && (n === 'l3' || n === 'e1' || n === 'e2'));
        if (n && n !== 'thr' && !p.y && ((chain && p.t >= first + (p.touch ? 2 : m.a)) || (p.touch && n !== 'l1' && RANK[n] > RANK[k] && p.t >= first + 2))) {
          startMove(s, i, n, ev);
          turn(p, o, 0.6);
          return;
        }
      }
    }
    if (p.t >= len) {
      p.mv = ''; p.nx = p.ny = 0;
      // One attack to a jump: the rest of the way down is just falling.
      if (p.y > 0) { set(p, 'jump'); p.t = SPENT; return; }
      set(p, 'free');
    } else return;
  }
  if (p.st === 'thr' || p.st === 'thrown' || p.st === 'ko' || p.st === 'win' || p.st === 'intro' || p.st === 'dizzy') return;
  if (p.st === 'hit' || p.st === 'bstun' || p.st === 'stagger' || p.st === 'crumple') {
    // The breaker: half a rage bar to blow them off you mid-combo.
    if (p.st !== 'bstun' && pressed & B.guard && p.meter >= 50 && p.combo >= 2 && s.phase === 'fight') {
      p.meter -= 50; p.safe = 30; p.combo = 0;
      set(p, 'parry');
      if (o.st === 'atk') { set(o, 'stagger'); o.stun = 26; o.re = 'hf'; o.mv = ''; }
      o.vx = -o.fx * 6; o.vz = -o.fz * 6;
      s.stop = 14;
      ev.push({ k: 'break', who: i, x: p.x, y: 1.2, z: p.z });
      return;
    }
    if (p.t >= p.stun) {
      if (s.phase === 'finish' && s.winner !== i) { set(p, 'dizzy'); return; }
      set(p, 'free'); p.combo = 0; p.jug = 0;
    } else return;
  }
  if (p.st === 'air') return;
  if (p.st === 'down') {
    if (p.hp <= 0) { set(p, 'ko'); p.t = 200; return; }
    if (p.t >= 26) { set(p, 'getup'); p.combo = 0; p.jug = 0; }
    return;
  }
  if (p.st === 'getup') { if (p.t >= 58) { set(p, 'free'); p.safe = 6; } else return; }
  if (p.st === 'tech') { if (p.t >= 22) set(p, 'free'); else return; }
  if (p.st === 'parry' && p.t >= 16) set(p, 'free');
  if (p.st === 'dash') {
    const q = p.t / 17;
    const v = st.dash * (1 - q * q) * (p.fast ? 1.2 : 1);
    p.vx = p.dashX * v; p.vz = p.dashZ * v;
    turn(p, o, 0.12);
    if (p.t < 17) { if (!(canAct && p.buf && p.t >= 6)) return; }
    set(p, 'free');
  }
  if (p.st === 'jump') {
    if (p.t === PUSH) { p.vy = LEAP; p.y = 0.01; }
    if (p.t < LANDED) {
      turn(p, o, 0.12);
      if (canAct && p.buf & POWER && p.t > PUSH) { const n = ready(p, p.buf); if (n) { startPower(s, i, n, ev); return; } }
      const n = canAct && p.y > 0 && p.t < SPENT && p.buf ? fromAbove(p, o, p.buf) : '';
      if (n) startMove(s, i, n, ev);
      return;
    }
    p.vx *= 0.6; p.vz *= 0.6;
    if (p.t < LANDED + FEET) return;
    set(p, 'free');
  }
  if (!canAct) { p.vx *= 0.8; p.vz *= 0.8; if (p.st === 'duck' || p.st === 'blk') set(p, 'free'); turn(p, o, 0.2); return; }

  // Free to act.
  turn(p, o, 0.22);
  if (p.buf & POWER) {
    const n = ready(p, p.buf);
    if (n) { startPower(s, i, n, ev); return; }
    p.buf = 0;
  }
  if (p.buf && !(p.buf & B.jump)) {
    // Still reeling from your last hit: it's all one combo.
    const n = (p.str && o.combo && !(p.buf & B.throw) ? flow(p, p.buf | (held & B.duck), '') : '') || pick(p, p.buf, held | (p.buf & B.duck), '');
    if (n) { startMove(s, i, n, ev); return; }
    p.buf = 0;
  }
  const f = (held & B.F ? 1 : 0) - (held & B.B ? 1 : 0), r = (held & B.R ? 1 : 0) - (held & B.L ? 1 : 0);
  if (pressed & B.dash) {
    let dx = p.fx * f - p.fz * r, dz = p.fz * f + p.fx * r;
    if (!f && !r) { dx = -p.fx; dz = -p.fz; }
    const l = rootLen(dx, dz);
    p.dashX = dx / l; p.dashZ = dz / l;
    set(p, 'dash');
    if (r) p.safe = 0;
    ev.push({ k: 'step', who: i, n: 1 });
    return;
  }
  if (p.buf & B.jump) {
    shift(p);
    const l = Math.sqrt(f * f + r * r) || 1, v = st.walk * 1.35;
    p.vx = ((p.fx * f - p.fz * r) / l) * v; p.vz = ((p.fz * f + p.fx * r) / l) * v;
    set(p, 'jump');
    ev.push({ k: 'jump', who: i });
    return;
  }
  // A tap holds the guard up for the whole parry window.
  if (held & B.guard || (p.st === 'blk' && p.gT <= st.parry + 3)) { if (p.st !== 'blk') { set(p, 'blk'); } p.vx = p.vz = 0; return; }
  if (held & B.duck) { if (p.st !== 'duck') set(p, 'duck'); p.vx = p.vz = 0; return; }
  if (p.st !== 'free') set(p, 'free');
  if (f || r) {
    const l = Math.sqrt(f * f + r * r), v = st.walk * (f > 0 ? 1.12 : f < 0 ? 0.8 : 0.92) * (p.fast ? 1.35 : 1) * (p.slow ? 0.55 : 1);
    const tx = ((p.fx * f - p.fz * r) / l) * v, tz = ((p.fz * f + p.fx * r) / l) * v;
    p.vx += (tx - p.vx) * 0.25; p.vz += (tz - p.vz) * 0.25;
  } else { p.vx *= 0.72; p.vz *= 0.72; }
}

function move(s: State, i: number, ev: Ev[]) {
  const p = s.p[i];
  if (p.st === 'thrown' || p.st === 'thr') return;
  p.x += p.vx / 60; p.z += p.vz / 60;
  if (p.st === 'hit' || p.st === 'bstun' || p.st === 'stagger' || p.st === 'crumple' || p.st === 'tech' || p.st === 'ko' || p.st === 'dizzy' || p.st === 'parry' || p.st === 'down') { p.vx *= 0.86; p.vz *= 0.86; }
  if (p.st === 'air') {
    p.y += p.vy / 60;
    p.vy -= (9.2 + p.jug * 1.1) / 60;
    if (p.y <= 0 && p.vy < 0) {
      p.y = 0; p.vy = 0; p.vx *= 0.35; p.vz *= 0.35;
      const out = p.hp <= 0 || s.phase === 'ko';
      set(p, out ? 'ko' : 'down');
      if (out) p.t = 200;
      ev.push({ k: 'land', who: i, x: p.x, y: 0, z: p.z });
    }
  } else if (p.y > 0) {
    p.y += p.vy / 60;
    p.vy -= FALL / 60;
    if (p.y <= 0) {
      p.y = 0; p.vy = 0;
      if (p.st === 'jump') p.t = LANDED;
      // Land a jumping attack and you touch down ready to go on.
      else if (p.st === 'atk' && p.touch === 1 && s.p[1 - i].combo > 0 && !(p.done === 0)) { set(p, 'free'); p.mv = ''; }
      ev.push({ k: 'step', who: i, n: 2 });
    }
  }
  let hitWall = 0;
  const lim = CAGE - BODY;
  for (const [nx, nz] of SIDES) {
    const d = p.x * nx + p.z * nz;
    if (d > lim) {
      p.x -= nx * (d - lim); p.z -= nz * (d - lim);
      const v = p.vx * nx + p.vz * nz;
      if (v > 0) { if (v > hitWall) hitWall = v; p.vx -= nx * v; p.vz -= nz * v; }
    }
  }
  if (hitWall > 2.6 && (p.st === 'hit' || p.st === 'stagger' || p.st === 'air' || p.st === 'bstun')) {
    ev.push({ k: 'wall', who: i, x: p.x, y: 1.2 + p.y, z: p.z, d: hitWall });
    // Bounced off the fence, open for more.
    if (p.st === 'stagger' && p.stun - p.t < 40 && p.combo < 6) { p.t = 0; p.stun = 40; p.re = 'hf'; }
  }
}

function apart(s: State) {
  const [a, b] = s.p;
  // Trading blows in the air: held at arm's length, so you hit them instead of drifting inside them.
  for (const [p, o] of [[a, b], [b, a]]) {
    if (o.st !== 'air' || p.y <= 0 || p.st === 'air') continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = rootLen(dx, dz), k = Math.min(0.03, 1.12 - d);
    if (k <= 0 || d < 1e-5) return;
    // (And carried along together, rather than flying on into them.)
    const nx = dx / d, nz = dz / d, close = (p.vx - o.vx) * nx + (p.vz - o.vz) * nz;
    if (close > 0) { p.vx -= nx * close; p.vz -= nz * close; }
    o.x += nx * k; o.z += nz * k; fence(o);
    // Nowhere left to push them: back off instead.
    const left = Math.min(k, 1.12 - rootLen(o.x - p.x, o.z - p.z));
    if (left > 1e-4 && k - left < 1e-4) { p.x -= nx * left; p.z -= nz * left; fence(p); }
    return;
  }
  if (a.st === 'thr' || b.st === 'thr' || a.st === 'down' || b.st === 'down' || a.st === 'ko' || b.st === 'ko' || a.y > 0.9 || b.y > 0.9) return;
  let dx = b.x - a.x, dz = b.z - a.z, d = rootLen(dx, dz);
  const min = 0.8;
  if (d >= min) return;
  if (d < 1e-5) { dx = 0; dz = 1; d = 1; }
  const k = (min - d) / 2 / (rootLen(dx, dz) || 1);
  a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k;
  fence(a); fence(b);
}

/** One sixtieth of a second. Changes `s`; says what happened (for sounds, sparks and shaking). */
export function step(s: State, inputs: readonly [number, number], rules: Rules = RULES): Ev[] {
  const ev: Ev[] = [];
  s.f++;
  if (s.stop > 0) {
    // Frozen for impact, but buttons still count, so combos don't get eaten.
    s.stop--;
    for (const i of [0, 1]) {
      const p = s.p[i], q = inputs[i] & ~p.prev;
      if (q & ACTS) remember(p, q & ACTS, inputs[i]);
      if (q & B.guard) p.gb = 1;
      recall(p, q, inputs[i]);
      p.prev = inputs[i];
    }
    return ev;
  }
  s.t++;
  if (s.phase === 'intro') {
    if (s.t >= INTRO) { s.phase = 'ready'; s.t = 0; for (const p of s.p) set(p, 'free'); ev.push({ k: 'round', who: -1, n: s.round }); }
    s.p[0].prev = inputs[0]; s.p[1].prev = inputs[1];
    for (const p of s.p) p.t++;
    return ev;
  }
  if (s.phase === 'ready') {
    if (s.t === 1 && s.round === 1 && !rules.intro) ev.push({ k: 'round', who: -1, n: 1 });
    if (s.t >= READY) { s.phase = 'fight'; s.t = 0; ev.push({ k: 'fight', who: -1 }); }
    s.p[0].prev = inputs[0]; s.p[1].prev = inputs[1];
    for (const p of s.p) p.t++;
    return ev;
  }
  if (s.phase === 'over') { for (const p of s.p) p.t++; return ev; }
  for (const i of [0, 1]) control(s, i, inputs[i], ev);
  // Both hands land on the same frame when they should: work out both, whoever is player one.
  const order = s.f & 1 ? [0, 1] : [1, 0];
  for (const i of order) if (s.p[i].st === 'thr') runThrow(s, i, inputs, ev);
  for (const i of order) if (s.phase === 'fight' || (s.phase === 'finish' && s.winner === i)) strike(s, i, inputs, ev);
  if (s.props.length) props(s, inputs, ev);
  for (const i of [0, 1]) move(s, i, ev);
  apart(s);
  s.p[0].prev = inputs[0]; s.p[1].prev = inputs[1];

  if (s.phase === 'fight') {
    if (--s.clock <= 0) {
      const [a, b] = s.p, qa = a.hp / STATS[a.id].hp, qb = b.hp / STATS[b.id].hp;
      if (s.p.every((p) => p.st !== 'thr')) endRound(s, qa === qb ? -1 : qa > qb ? 0 : 1, 'time', ev);
      else s.clock = 1;
    }
  } else if (s.phase === 'finish') {
    const o = s.p[1 - s.winner], w = s.p[s.winner];
    if (s.t >= FINISH && w.st !== 'atk' && w.st !== 'thr') { endRound(s, s.winner, 'mercy', ev); set(o, 'ko'); }
  } else if (s.phase === 'ko') {
    const w = s.winner;
    if (s.t === 50 && w >= 0 && s.p[w].st !== 'thr' && !s.p[w].y) { set(s.p[w], 'win'); s.p[w].mv = ''; s.p[w].vx = s.p[w].vz = 0; }
    if (s.t >= KO) {
      if (s.p.some((p) => p.wins >= s.need) || s.round >= s.need * 2 + 1) { s.phase = 'over'; s.t = 0; ev.push({ k: 'over', who: s.p[0].wins > s.p[1].wins ? 0 : s.p[1].wins > s.p[0].wins ? 1 : -1 }); } else nextRound(s, rules, ev);
    }
  }
  return ev;
}

function nextRound(s: State, rules: Rules, ev: Ev[]) {
  s.round++;
  s.phase = 'ready'; s.t = 0; s.clock = rules.seconds * 60; s.stop = 0; s.how = ''; s.props = [];
  s.p = s.p.map((p, i) => ({ ...fresh(p.id, i), wins: p.wins, meter: p.meter, landed: p.landed, parries: p.parries, best: p.best, prev: p.prev })) as [P, P];
  ev.push({ k: 'round', who: -1, n: s.round });
}

/** Everything about the fight as one number, to check two computers agree. */
export function hash(s: State): number {
  let h = 2166136261;
  const add = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619); };
  add(s.f); add(s.t); add(s.clock); add(s.round); add(s.stop);
  for (const p of s.p) { add(p.x * 1e6); add(p.z * 1e6); add(p.y * 1e6); add(p.fx * 1e6); add(p.hp); add(p.meter * 1000); add(p.t); add(p.stun); add(p.st.length * 31 + p.st.charCodeAt(0)); add(p.wins); add(p.cd[0]); add(p.cd[1]); add(p.cd[2]); add(p.cd[3]); add(p.pw + p.arm * 8); add(p.way * 128 + p.wayT); add(p.burn); add(p.mark * 16 + p.cuts); add(p.dark); add(p.fast + p.steel * 512); }
  for (const q of s.props) { add(q.from * 32 + q.who * 16 + q.n); add(q.t); add(q.x * 1e6); add(q.z * 1e6); add(q.done); }
  return h >>> 0;
}
export { busy };
