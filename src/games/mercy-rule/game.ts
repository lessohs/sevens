// Mercy Rule: the menus, the ladder, training, online rooms, and the loop that runs a fight.

import type { Party } from '../party.ts';
import type { GameApi } from '../types.ts';
import { BTN } from '../../client/pad.ts';
import { Brain, LEVELS as SKILLS } from './ai.ts';
import { Audio, type Sound } from './audio.ts';
import { button, h, Hud, icon, LABEL, paint, picture } from './hud.ts';
import { type Device, Input } from './input.ts';
import { LEVELS, type Quality } from './quality.ts';
import { AHEAD, Rollback, type Wire } from './rollback.ts';
import { BIOS, FIGHTERS, type FighterId, STATS } from './roster.ts';
import { POWERS } from './powers.ts';
import { armed, B, clone, type Ev, type MoveKey, moveOf, newMatch, POWER, type Rules, RULES, RULES_VERSION, type State, step, SUPER } from './sim.ts';
import { WINNER, World } from './world.ts';
import './style.css';


interface Settings { quality: number; master: number; sfx: number; music: number; shake: number; blur: boolean; gore: boolean; fov: number; level: number; look: number }
interface Save { crowns: Partial<Record<FighterId, number>>; trained: boolean; last: FighterId }
/** What was saved, keeping only what still makes sense: anything missing or damaged falls back to the default. */
const load = <T extends object>(k: string, d: T, ok: (k: string, v: number | string) => boolean): T => {
  const out = { ...d } as Record<string, unknown>;
  try {
    const got = JSON.parse(localStorage.getItem(`mercy-rule:${k}`) ?? '{}') as Record<string, unknown> | null;
    for (const [n, v] of Object.entries(got ?? {})) if (n in d && v !== null && typeof v === typeof out[n] && ((typeof v !== 'number' && typeof v !== 'string') || ok(n, v))) out[n] = v;
  } catch { /* storage blocked, or not ours: start afresh */ }
  return out as T;
};
const LIMITS: Record<string, [number, number]> = { quality: [-1, LEVELS.length - 1], level: [0, SKILLS.length - 1], master: [0, 1], sfx: [0, 1], music: [0, 1], shake: [0, 1.5], fov: [50, 100], look: [0.2, 3] };
const OFFLINE = 'Something didn’t download. Check your connection and try again.';
const store = (k: string, v: object) => { try { localStorage.setItem(`mercy-rule:${k}`, JSON.stringify(v)); } catch { /* storage blocked: play on without saving */ } };

type Mode = 'attract' | 'ladder' | 'quick' | 'practice' | 'online';
interface Fight {
  mode: Mode; ids: [FighterId, FighterId]; names: [string, string]; me: number; rules: Rules; level: number;
  state: State; prev: State; brains: (Brain | null)[]; roll: Rollback | null; over: boolean; slow: number;
}
interface Lesson { title: string; how: (k: Record<string, string>, id: FighterId) => string; dummy: 'stand' | 'swing' | 'jab' | 'block'; done: (e: Ev, s: State) => boolean; need?: number }

/** What a drawn weapon sounds like when it lands. */
const STEEL: Record<FighterId, Sound> = { cormac: 'clang', nightjar: 'slash', anvil: 'crunch', blackout: 'shock' };
const PITCH: Record<FighterId, number> = { cormac: 118, nightjar: 215, anvil: 88, blackout: 162 };
const LESSONS: Lesson[] = [
  { title: 'Throw a jab', how: (k) => `Press ${k.light}${k.light === 'M1' ? ', the left mouse button' : ''}. Walk in with ${k.fwd} if you're too far away. Look around with ${k.look}.`, dummy: 'stand', done: (e) => e.k === 'hit' && e.who === 0 && e.mv === 'l1' },
  { title: 'Three in a row', how: (k) => `Press ${k.light}, ${k.light}, ${k.light}. Each hit lets you go straight into the next.`, dummy: 'stand', done: (e, s) => (e.k === 'hit' || e.k === 'counter') && e.who === 0 && e.mv === 'l3' && s.p[1].combo >= 3 },
  { title: 'Finish with something bigger', how: (k) => `${k.light}, ${k.light}, then ${k.heavy}${k.heavy === 'M2' ? ', the right mouse button' : ''}. The last punch hits much harder.`, dummy: 'stand', done: (e) => e.who === 0 && e.mv === 'e1' && (e.k === 'hit' || e.k === 'counter') },
  { title: 'Launch, then hit them in the air', how: (k) => `Hold ${k.duck} and press ${k.heavy}. While they're up, hit them again.`, dummy: 'stand', done: (e, s) => e.k === 'hit' && e.who === 0 && s.p[1].jug >= 2 },
  { title: 'Make your own combo', how: (k) => `When a hit lands, any attack you haven't used yet can follow it. Mix ${k.light}, ${k.heavy}, ${k.kick} and ${k.special} until you've landed six in a row.`, dummy: 'stand', done: (e) => (e.k === 'hit' || e.k === 'counter') && e.who === 0 && (e.n ?? 0) >= 6 },
  { title: 'Go up after them', how: (k) => `Launch them with ${k.duck} and ${k.heavy}, then press ${k.jump} as it lands and hit them in the air.`, dummy: 'stand', done: (e, s) => e.k === 'hit' && e.who === 0 && s.p[0].y > 0 && s.p[1].jug >= 2 },
  { title: 'Abilities', how: (k, id) => `Press ${k.p1}, ${k.p2}, ${k.p3} and ${k.p4}: ${POWERS[id].map((w) => w.name).join(', ')}. Each one recharges after you use it, and all of them work in the middle of a combo.`, dummy: 'stand', need: 4, done: (e) => e.k === 'power' && e.who === 0 },
  { title: 'Block', how: (k) => `Hold ${k.guard} when they swing. Low kicks need ${k.guard} and ${k.duck} together.`, dummy: 'swing', done: (e) => e.k === 'block' && e.who === 1 },
  { title: 'Aim your guard', how: (k) => `Hold ${k.guard}, then press ${k.F} for high, ${k.L} for left, ${k.R} for right or ${k.B} for low. They swing from your left here: meet it squarely and it costs you nothing.`, dummy: 'swing', done: (e) => e.k === 'block' && e.who === 1 && e.n === 1 },
  { title: 'Parry', how: (k) => `Tap ${k.guard} just before the punch lands. They're wide open afterwards: hit them.`, dummy: 'swing', done: (e) => e.k === 'parry' && e.who === 0 },
  { title: 'Duck under it', how: (k) => `Hold ${k.duck} as the punch comes. High punches go over your head.`, dummy: 'swing', done: (e, s) => e.k === 'whiff' && e.who === 1 && s.p[0].st === 'duck' },
  { title: 'Jump', how: (k) => `Press ${k.jump}. Low kicks and grabs pass under you, and you can attack on the way down.`, dummy: 'stand', done: (e) => e.k === 'jump' && e.who === 0 },
  { title: 'Throw someone who only blocks', how: (k) => `Get close and press ${k.throw}. Blocking doesn't stop a throw.`, dummy: 'block', done: (e) => e.k === 'throw' && e.who === 0 },
  { title: 'Your special', how: (k, id) => `Press ${k.special}: ${moveOf(id, 's1').name}. Hold ${k.back} and press ${k.special} for ${moveOf(id, 's2').name}.`, dummy: 'jab', done: (e) => e.k === 'move' && e.who === 0 && (e.mv === 's1' || e.mv === 's2') },
  { title: 'Let the rage out', how: (k, id) => `Your bar is full. Press ${k.super} up close: ${moveOf(id, 'sup').name}.`, dummy: 'stand', done: (e) => e.k === 'hit' && e.who === 0 && e.mv === 'sup' },
];

/** `onEscape` is told what Escape (or B on a controller) should do. */
export function mount(root: HTMLElement, api: GameApi, onEscape: (f: () => void) => void): () => void {
  const el = h('div', 'mercy-rule'), canvas = h('canvas', 'mr-view'), hud = new Hud(), audio = new Audio();
  const set = load<Settings>('settings', { quality: -1, master: 0.8, sfx: 1, music: 0.55, shake: 1, blur: true, gore: true, fov: 64, level: 1, look: 1 }, (k, v) => typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1] && (Number.isInteger(v) || (k !== 'quality' && k !== 'level')));
  const save = load<Save>('save', { crowns: {}, trained: false, last: 'cormac' }, (_, v) => FIGHTERS.includes(v as FighterId));
  const task = h('div', 'mr-task mr-hide'), taskT = h('b'), taskP = h('span');
  task.append(taskT, taskP);
  el.append(canvas, hud.root, task);
  root.append(el);
  const input = new Input(el);
  hud.root.classList.add('mr-hide');

  let world: World | null = null, dead = false, raf = 0, last = 0, acc = 0, fight: Fight | null = null, paused = false, screen: HTMLElement | null = null, back: (() => void) | null = null;
  let auto = 2, slowFrames = 0, slowRun = 0, frames = 0, beat = 0, party: Party | null = null, lesson = -1, lessonN = 0, lessonWait = 0, dummy = 'stand', dummyT = 0, stuck = 0, ladder: { id: FighterId; at: number; foes: FighterId[] } | null = null, token = 0;
  // A sensible start; it steps down by itself if the machine can't keep up.
  if (matchMedia('(pointer: coarse)').matches) auto = 0; else if ((navigator.hardwareConcurrency ?? 4) <= 4) auto = 1;
  const quality = (): Quality => LEVELS[set.quality < 0 ? auto : set.quality];

  const applySettings = () => {
    store('settings', set);
    audio.levels(set.master, set.sfx, set.music);
    if (!world) return;
    Object.assign(world.look, { shake: set.shake, blur: set.blur, gore: set.gore, fov: set.fov });
    world.setQuality(quality());
    size();
  };
  const size = () => world?.resize(el.clientWidth, el.clientHeight, devicePixelRatio || 1);
  const ro = new ResizeObserver(size);
  ro.observe(el);

  // ------------------------------------------------------------------ loading
  const loader = (title: string, line: string) => {
    const bar = h('i'), p = h('p', '', line), box = h('div', 'mr-load', h('h1', '', title), p, h('div', '', bar));
    box.setAttribute('role', 'status');
    el.append(box);
    return { step(k: number, t?: string) { bar.style.transform = `scaleX(${k})`; if (t) p.textContent = t; }, done() { box.classList.add('done'); setTimeout(() => box.remove(), 520); }, fail(t: string, then = () => api.exit()) { p.textContent = t; box.append(first(button('Back to the menu', () => { box.remove(); then(); }))); } };
  };

  /** Two fighters thrown up on two halves of a torn poster while the fight gets ready. Stays up long enough to be enjoyed. */
  const versusCard = (ids: [FighterId, FighterId], me: number, names: [string, string]) => {
    const bar = h('i'), p = h('p', ''), since = performance.now(), order: [number, number] = me === 1 ? [1, 0] : [0, 1];
    const half = (n: number, side: 'l' | 'r') => {
      const id = ids[n], img = h('img', 'mr-hero'), b = BIOS[id];
      img.src = picture(id, 'full', side); img.alt = '';
      return paint(h('div', `mr-half ${side}`, h('div', 'mr-burst'), h('div', 'mr-splat under'), h('div', 'mr-splat'), img, h('div', 'mr-plate', h('h2', '', b.alias), h('span', '', names[n] !== b.alias ? names[n] : b.style))), id);
    };
    const box = h('div', 'mr-vsx', half(order[0], 'l'), half(order[1], 'r'), h('div', 'mr-bolt', h('b', '', 'VS')), h('div', 'mr-vsbar', bar), p);
    box.setAttribute('role', 'status'); box.setAttribute('aria-label', `${BIOS[ids[order[0]]].alias} against ${BIOS[ids[order[1]]].alias}`);
    el.append(box);
    audio.play('slam', 0.7);
    return {
      step(k: number, t = '') { bar.style.transform = `scaleX(${k})`; p.textContent = t; },
      /** Until it has been up for this many seconds. */
      seen: (s: number) => new Promise<void>((ok) => setTimeout(ok, Math.max(0, s * 1000 - (performance.now() - since)))),
      done() { box.classList.add('done'); setTimeout(() => box.remove(), 460); },
      fail(t: string, then = () => api.exit()) { p.textContent = t; p.append(first(button('Back to the menu', () => { box.remove(); then(); }))); },
    };
  };

  void (async () => {
    const l = loader('Mercy Rule', 'Flooding the dry dock');
    try {
      l.step(0.08);
      const w = await World.create(canvas, quality());
      if (dead) { w.dispose(); return; }
      world = w;
      w.onStep = (i, a) => { const me = fight?.me ?? -1; audio.play('step', i === me ? 0.22 : 0.3, pan(i), a.scale > 1.05 ? 0.8 : 1.05); };
      applySettings();
      l.step(0.45, 'Wrapping hands');
      await attract();
      l.step(0.8, 'Letting the crowd in');
      await audio.prepare();
      l.step(1);
      if (dead) return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
      // A first look before the curtain lifts.
      setTimeout(() => { l.done(); title(); }, 120);
    } catch (e) {
      console.error(e);
      l.fail(canvas.getContext('webgl2') ? OFFLINE : 'This needs a browser with WebGL 2 turned on. Try a newer one, or another device.');
    }
  })();

  // ------------------------------------------------------------------ fights
  async function begin(f: Omit<Fight, 'state' | 'prev' | 'roll' | 'over' | 'slow'>, start?: () => Rollback): Promise<boolean> {
    const my = ++token;
    await world!.cast(f.ids);
    if (dead || my !== token) return false;
    const roll = start?.() ?? null, state = roll?.state ?? newMatch(f.ids[0], f.ids[1], f.rules);
    fight = { ...f, state, prev: clone(state), roll, over: false, slow: 1 };
    world!.me = f.me; world!.setShot(null); world!.fade(f.mode === 'attract' ? 1 : 0); world!.fx.clear(); // a fight is behind its poster until it's lit
    for (const a of world!.actors) a.group.visible = true;
    hud.begin(f.ids, f.names, f.me);
    acc = 0; paused = false; input.clear();
    return true;
  }
  /** Two computers fight behind the title. */
  async function attract() {
    const a = FIGHTERS[Math.floor(Math.random() * 4)], b = FIGHTERS.filter((x) => x !== a)[Math.floor(Math.random() * 3)];
    await begin({ mode: 'attract', ids: [a, b], names: ['', ''], me: -1, rules: { rounds: 9, seconds: 90, intro: false }, level: 3, brains: [new Brain(3, a, 3), new Brain(3, b, 8)] });
  }
  function enterFight() {
    show(null);
    hud.root.classList.remove('mr-hide');
    el.classList.add('fighting');
    api.setMenuNav(false);
    input.active = true;
    input.clear();
    if (input.device === 'keys') input.grab();
  }
  function leaveFight() {
    hud.root.classList.add('mr-hide'); task.classList.add('mr-hide');
    el.classList.remove('fighting');
    api.setMenuNav(true);
    input.active = false; input.release();
    lesson = -1;
  }
  const pan = (who: number) => (fight && fight.me >= 0 ? (who === fight.me ? 0 : 0.0) : who ? 0.3 : -0.3);

  async function versus(mode: Mode, me: FighterId, foe: FighterId, level: number): Promise<boolean> {
    save.last = me; store('save', save);
    show(null);
    const l = versusCard([me, foe], 0, [BIOS[me].alias, BIOS[foe].alias]);
    l.step(0.3);
    const my = token + 1;
    // Everything is made ready behind the poster; the fight itself only starts once it comes down.
    await world!.cast([me, foe]).catch(() => {});
    if (my !== token + 1 || dead) { l.done(); return false; }
    l.step(0.85);
    if (!test.hold) await l.seen(1.9);
    if (my !== token + 1 || dead) { l.done(); return false; }
    const ok = await begin({ mode, ids: [me, foe], names: [BIOS[me].alias, BIOS[foe].alias], me: 0, rules: mode === 'practice' ? { rounds: 99, seconds: 99, intro: false } : RULES, level, brains: [null, mode === 'practice' ? null : new Brain(level, foe, (Date.now() % 1e6) + 1)] }).catch(() => (my === token ? null : false));
    if (ok === null) { if (dead) l.done(); else l.fail(OFFLINE, title); return false; }
    if (!ok) { l.done(); if (!dead && !fight) title(); return false; }
    l.step(1); l.done();
    enterFight();
    return true;
  }

  // ------------------------------------------------------------------ one step of the fight
  function dummyButtons(s: State): number {
    const p = s.p[1], o = s.p[0], d = Math.hypot(p.x - o.x, p.z - o.z);
    dummyT++;
    if (dummy === 'fight') return (dummyBrain ??= new Brain(1, p.id, 4)).think(s, 1);
    if (dummy === 'block') return B.guard;
    if (dummy === 'swing' || dummy === 'jab') {
      if (p.st !== 'free') return 0;
      if (d > 1.35) return B.F;
      const n = dummyT % 105;
      return n < 3 ? (dummy === 'swing' ? B.heavy : B.light) : 0;
    }
    return 0;
  }
  let dummyBrain: Brain | null = null;

  let wasMine = 0;
  function tick(f: Fight) {
    let ev: Ev[];
    const mine = input.active && !paused ? input.read(pad, world!.away) : 0, asked = mine & ~wasMine & POWER;
    wasMine = mine;
    if (asked && f.me >= 0 && f.state.phase === 'fight') for (let n = 0; n < 4; n++) if (asked & (B.p1 << n) && (f.state.p[f.me].cd[n] || f.state.p[f.me].dark)) { hud.deny(n); audio.play('tick', 0.5, 0, 0.6); }
    if (f.roll) { ev = f.roll.tick(mine); f.state = f.roll.state; f.prev = f.roll.prev; }
    else {
      f.prev = clone(f.state);
      const s = f.state, b = f.brains, a: [number, number] = [f.me === 0 ? mine : b[0] ? b[0].think(s, 0) : 0, b[1] ? b[1].think(s, 1) : f.mode === 'practice' ? dummyButtons(s) : 0];
      if (f.mode === 'practice') {
        s.clock = 99 * 60;
        for (const p of s.p) { for (let n = 0; n < 4; n++) p.cd[n] = Math.min(p.cd[n], 120); if (p.combo === 0 || p.hp < 60) p.hp = STATS[p.id].hp; if (lesson === LESSONS.length - 1 || lesson < 0) s.p[0].meter = SUPER; }
      }
      ev = step(s, a, f.rules);
    }
    for (const e of ev) happen(f, e);
    if (f.mode === 'attract' && f.state.phase === 'over') void attract();
  }

  function happen(f: Fight, e: Ev) {
    const s = f.state;
    world!.event(e, s);
    if (f.mode === 'attract') return;
    hud.event(e, s, f.me, world!.calls);
    sounds(f, e);
    const mine = e.who === f.me;
    if (e.k === 'hit' || e.k === 'counter') { if (mine) api.rumble(0, e.heavy ? 0.6 : 0.3, 70); else api.rumble(e.heavy ? 1 : 0.6, 0.5, e.heavy ? 220 : 120); }
    if (e.k === 'parry') api.rumble(0.8, 1, 150);
    if (e.k === 'slam' || e.k === 'land') api.rumble(1, 0.3, 200);
    if ((e.k === 'ko' || e.k === 'finished') && !f.roll) f.slow = e.k === 'finished' ? 0.22 : 0.27;
    if (e.k === 'over' && !f.over) { f.over = true; setTimeout(() => { if (fight === f && !dead) result(f, e.who); }, 900); }
    if (lesson >= 0 && lessonWait <= 0 && LESSONS[lesson].done(e, s)) { lessonN++; if (lessonN >= (LESSONS[lesson].need ?? 1)) { lessonWait = 1.5; task.classList.add('ok'); taskT.textContent = 'That’s it'; audio.play('select', 0.8); } }
  }

  /** Whose music is it? Whoever's walking in, whoever's winning (louder the further ahead they are), and then whoever won. */
  function tune(f: Fight): [FighterId | null, number] {
    const s = f.state, me = Math.max(0, f.me), k = s.p[0].hp / STATS[s.p[0].id].hp - s.p[1].hp / STATS[s.p[1].id].hp;
    if (f.mode === 'attract' || s.phase === 'ready') return [null, 0];
    if (s.phase === 'intro') return [s.p[s.t < 102 ? 1 - me : me].id, 0.9];
    if (s.phase !== 'fight') return s.winner < 0 ? [null, 0] : [s.p[s.winner].id, 1];
    return Math.abs(k) < 0.05 ? [null, 0] : [s.p[k > 0 ? 0 : 1].id, Math.min(1, 0.45 + Math.abs(k) * 1.2)];
  }

  function sounds(f: Fight, e: Ev) {
    const s = f.state, id = e.who >= 0 ? s.p[e.who].id : 'cormac', oid = e.who >= 0 ? s.p[1 - e.who].id : 'cormac', me = e.who === f.me, big = id === 'anvil';
    const P = (n: Sound, v = 1, r = 1, d = 0) => audio.play(n, v, 0, r, d);
    switch (e.k) {
      case 'move': { const m = moveOf(id, e.mv!), hv = m.d >= 60 || m.limb.endsWith('f'); audio.play(hv ? 'whooshH' : 'whoosh', me ? 0.5 : 0.7, 0, big ? 0.8 : 1.05, Math.max(0, (m.hits?.[0] ?? m.s) - 7) / 60); if (hv && !m.throw) audio.voice(PITCH[id], 'throw'); if (big && (e.mv === 's2' || e.mv === 'h')) P('chain', 0.7); break; }
      case 'hit': case 'counter': {
        const m = e.mv ? moveOf(id, e.mv) : null;
        if (m && armed(s.p[e.who], m)) { P(STEEL[id], e.heavy ? 1.1 : 0.85, e.heavy ? 0.9 : 1.05); if (id === 'cormac') P('fire', 0.4, 1.7); }
        if (e.heavy) audio.duck(0.35, 0.16);
        P(e.heavy ? 'heavy' : m?.v === 'M' || m?.v === 'L' ? 'body' : 'light', me ? 0.95 : 1.05, big ? 0.85 : id === 'nightjar' ? 1.1 : 1); if (e.heavy || Math.random() < 0.35) audio.voice(PITCH[oid], 'hurt'); if (m?.zap) P('zap', 0.7); if (e.heavy && Math.random() < 0.6) P(me ? 'cheer' : 'gasp', 0.35, 1, 0.12); if (!me && s.p[f.me]?.hp < STATS[oid].hp * 0.2) P('heart', 0.9, 1, 0.2); break; }
      case 'armor': P('blockH', 1, 0.8); break;
      case 'block': P(e.heavy ? 'blockH' : 'block', 1); if (e.n) P('parry', 0.35, 0.8); break;
      case 'parry': audio.duck(0.5, 0.1); audio.muffle(0.5); P('parry', 1); P('tech', 0.5); P('cheer', 0.4, 1.05, 0.1); break;
      case 'throw': P('tech', 0.9); audio.voice(PITCH[id], 'throw'); break;
      case 'tech': P('tech', 1); P('parry', 0.4, 0.8); break;
      case 'slam': P('slam', 1.1); audio.voice(PITCH[oid], 'hurt'); P('gasp', 0.5, 1, 0.1); break;
      case 'land': P('slam', 0.7, 1.15); P('splash', 0.7); break;
      case 'wall': P('cage', 1); break;
      case 'jump': P('whoosh', 0.4, 0.85); P('splash', 0.3, 1.2); break;
      case 'step': P('splash', 0.35, 1.3); P('whoosh', 0.3); break;
      case 'launch': P('cheer', 0.5, 1.1, 0.1); break;
      case 'cast': audio.voice(PITCH[id], 'throw'); break;
      case 'power': {
        const w = POWERS[id][+e.mv![1] - 1].kind;
        if (w === 'arm') { P('summon', 0.9, big ? 0.7 : 1); P('cheer', 0.4, 1.1, 0.1); if (id === 'blackout') P('zap', 0.5, 1.2); }
        else if (w === 'drain') { P('drain', 1); P('gasp', 0.5, 0.9, 0.2); }
        else if (w === 'shot') P(id === 'blackout' ? 'zap' : 'whoosh', 0.8, id === 'blackout' ? 0.8 : 1.5);
        else if (w === 'ring') { P('bell', 1.2, 0.5); P('slam', 0.6, 0.8); }
        else if (w === 'light') P('summon', 0.7, 0.6);
        else if (w === 'fire') P('fire', 1);
        else if (w === 'drop') P('chain', 0.9, 0.7);
        else if (w === 'mark') { P('flock', 0.6, 0.7); P('heart', 1); }
        else if (w === 'dark') { P('zap', 0.9, 0.6); P('blink', 0.7, 0.7); }
        else if (w === 'rise') P('flock', 1);
        else if (w === 'steel') { P('cage', 0.6, 0.6); P('blockH', 0.8, 0.7); }
        else P('blink', 0.8, 1.4);
        break;
      }
      case 'burst': P('break', 0.8 + Math.min(0.4, (e.n ?? 1) * 0.05), 1.15); P('flock', 0.6); break;
      case 'fizz': if (e.y === 0) { P('slam', 1.3, 0.65); P('chain', 1, 0.6); P('splash', 0.9, 0.8); } else P('tick', 0.6, 0.7); break;
      case 'zap': P('zap', 1); break;
      case 'blink': P('blink', e.n ? 0.8 : 0.5, e.n ? 1.2 : 1); break;
      case 'break': P('break', 1); break;
      case 'super': audio.duck(0.55, 0.5); audio.muffle(0.8); P('super', 1.1); audio.voice(PITCH[id], 'die'); break;
      case 'fight': P('bell', 0.9); P('cheer', 0.6); break;
      case 'round': if (e.n === 1) P('horn', 0.55); break;
      case 'finish': P('finish', 1.1); P('cheer', 0.8); break;
      case 'finished': case 'ko': audio.halt(); P('finish', 1.2); P('cheer', 1, 1, 0.3); P('bell', 0.7, 1, 0.9); audio.voice(PITCH[oid], 'die'); break;
      case 'mercy': P('gasp', 0.7); P('bell', 0.6, 1, 0.5); break;
      case 'time': P('bell', 1); break;
    }
  }

  // ------------------------------------------------------------------ the loop
  let pad: ReturnType<GameApi['readPad']> = null;
  function loop(now: number) {
    if (dead) return;
    raf = requestAnimationFrame(loop);
    const real = Math.min(0.1, (now - last) / 1000), dt = Math.min(0.05, real);
    const was = last;
    last = now;
    const w = world!, f = fight;
    if (test.hold) return;
    if (input.active) { pad = api.readPad(); if (pad?.pressed[BTN.Menu]) { if (paused) resume(); else pause(); } if (pad && input.active) { const s = (v: number) => Math.sign(v) * Math.abs(v) ** 1.6 * 3.8 * dt * set.look; w.lookBy(-s(pad.ry), -s(pad.rx)); } } else pad = null;
    hud.loose = input.active && input.loose;
    if (!f) return;
    const stop = paused && !f.roll;
    if (!stop) {
      if (f.slow < 1 && f.state.stop === 0) f.slow = Math.min(1, f.slow + real * 0.55);
      acc += (f.roll ? real : dt) * (f.state.stop ? 1 : f.slow); // a held frame is held for just as long
      let n = 0;
      while (acc >= 1 / 60 && n < (f.roll ? 8 : 4)) { acc -= 1 / 60; n++; tick(f); if (fight !== f) break; }
      if (n >= (f.roll ? 8 : 4)) acc = 0;
    }
    if (fight && w.actors.length) {
      const g = fight;
      w.frame(g.prev, g.state, stop ? 1 : Math.min(1, acc * 60), stop ? 0.0001 : dt * g.slow);
      if (g.mode !== 'attract') hud.update(g.state, g.me, dt, world?.signing);
      if (g.roll) { stuck = g.roll.guessing >= AHEAD ? stuck + dt : 0; hud.notice(stuck > 0.7 ? 'Waiting for the other player' : ''); }
    }
    if (lesson >= 0) { if (lessonWait > 0 && (lessonWait -= dt) <= 0) startLesson(lesson + 1); }
    if ((beat += dt) > 0.25) {
      beat = 0;
      const g = fight, hp = g ? Math.min(g.state.p[0].hp / STATS[g.state.p[0].id].hp, g.state.p[1].hp / STATS[g.state.p[1].id].hp) : 1;
      audio.mood(w.stage.hype.value, !g || g.mode === 'attract' ? 0.1 : g.state.phase === 'fight' ? (hp < 0.4 ? 1 : 0.5) : g.state.phase === 'finish' ? 1 : 0.35);
      const [whose, much] = g ? tune(g) : [null, 0];
      audio.theme(whose, much); audio.blind(!!g && g.me >= 0 && g.state.phase === 'fight' && g.state.p[g.me].dark > 0);
      // After a knockout there's nothing to hear until the winner turns round.
      if (!audio.playing && !(g && g.state.phase === 'ko' && g.state.t < WINNER)) audio.strike();
    }
    // Can't keep up? Draw a little less.
    if (set.quality < 0 && auto > 0 && !document.hidden && now - was < 600) {
      // Counted in time, not frames, so the slowest machines don't wait the longest for help.
      const t = (now - was) / 17;
      frames += Math.max(1, t); if (t > 1.4) { slowFrames += t; slowRun++; }
      // One long pause (loading a fighter) is not a slow machine: it takes a good few slow frames.
      if (frames >= 150 && (slowRun >= 16 || slowFrames <= frames / 2 || frames > 900)) { if (slowRun >= 16 && slowFrames > frames / 2) { auto--; w.setQuality(quality()); size(); } frames = slowFrames = slowRun = 0; }
    }
  }
  const onHide = () => { audio.suspend(document.hidden); last = performance.now(); if (document.hidden && fight && fight.mode !== 'attract' && !fight.roll && input.active && !paused) pause(); };
  document.addEventListener('visibilitychange', onHide);

  // ------------------------------------------------------------------ screens
  function show(s: HTMLElement | null, onBack: (() => void) | null = null) {
    screen?.remove();
    screen = s; back = onBack;
    if (!s) return;
    s.dataset.navScope = '';
    el.append(s);
    s.addEventListener('pointerdown', () => audio.start());
    s.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) { audio.start(); audio.play('tick', 0.8); } });
    (s.querySelector<HTMLElement>('[data-autofocus]') ?? s.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }
  const first = <T extends HTMLElement>(e: T): T => { e.dataset.autofocus = ''; return e; };

  /** There's nothing to play this with on a phone or tablet alone. */
  const equipped = () => matchMedia('(any-pointer: fine)').matches || input.typed || !!api.readPad();
  function needs(then: () => void): boolean {
    if (equipped()) return false;
    show(h('div', 'mr-screen shade', h('div', 'mr-title', h('h2', '', 'Not on touch'), h('p', '', 'Mercy Rule needs a keyboard and mouse, or a controller. Connect one and press any button on it, or open this page on a computer.'), h('div', 'mr-list', first(button('Try again', () => { if (!needs(then)) then(); }, 'solid')), button('Back', title, 'small')))), title);
    screen!.querySelector('h2')!.style.fontSize = 'clamp(48px, 9vw, 130px)';
    return true;
  }

  function title() {
    leaveFight();
    party?.leave(); party = null; ladder = null;
    if (fight?.mode !== 'attract') void attract().catch(() => {});
    const won = FIGHTERS.filter((id) => save.crowns[id]).length;
    show(h('div', 'mr-screen shade', h('div', 'mr-title',
      h('div', '', h('h1', 'mr-logo', h('span', '', 'Mercy '), h('span', '', 'Rule')), h('p', '', 'There isn’t one.')),
      h('div', 'mr-list',
        first(button(save.trained ? 'Climb the ladder' : 'Learn to fight', () => (save.trained ? pick('ladder') : pick('practice')))),
        button(save.trained ? 'Quick fight' : 'Climb the ladder', () => (save.trained ? pick('quick') : pick('ladder'))),
        ...(save.trained ? [] : [button('Quick fight', () => pick('quick'))]),
        button('Fight a friend online', lobby),
        ...(save.trained ? [button('Train', () => pick('practice'))] : []),
        button('Controls and moves', () => moves(save.last, title)),
        button('Settings', () => settings(title)),
        button('Leave', () => api.exit(), 'small')),
      ...(won ? [h('p', '', won === 4 ? 'You have won the ladder with all four.' : `Ladder won with ${won} of 4 fighters.`)] : []))), () => api.exit());
  }

  /** Choose a fighter, see them in the cage, read who they are. */
  function pick(mode: Mode, onPick?: (id: FighterId) => void) {
    if (!onPick && needs(() => pick(mode))) return;
    let cur: FighterId = save.last, foe: FighterId | null = null, choosing: 'me' | 'foe' = 'me';
    const who = h('div', 'mr-who'), cards = h('div', 'mr-cards'), go = first(button('', () => next(), 'solid')), foot = h('div', 'mr-go'), head = h('p');
    const view = (id: FighterId) => {
      cur = id;
      const b = BIOS[id];
      paint(who, id); s.style.setProperty('--c', who.style.getPropertyValue('--c'));
      const bars = h('div', 'mr-bars');
      for (const [k, v] of Object.entries(b.bars)) { const i = h('i'); i.style.setProperty('--v', `${v * 10}%`); bars.append(h('span', '', k[0].toUpperCase() + k.slice(1)), i); }
      who.replaceChildren(h('h2', 'mr-brush', b.alias), h('p', 'mr-real', b.name), h('p', 'mr-from', `${b.style}. ${b.from}. ${b.age} years old, ${b.height}.`), h('blockquote', '', `“${b.quote}”`), h('p', '', b.play), bars,
        button('Read the story', () => story(id, reopen), 'small'), button('See the moves', () => moves(id, reopen), 'small'));
      for (const c of cards.children) { const on = (c as HTMLElement).dataset.id === id; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); }
      const l = [`Fight as ${b.alias}`, `Fight ${b.alias}`][choosing === 'me' ? 0 : 1];
      go.textContent = l;
      void pose(id);
    };
    for (const id of FIGHTERS) {
      const img = h('img'); img.src = picture(id, 'face', 'r'); img.alt = '';
      const c = h('button', 'mr-card', img, h('span', '', BIOS[id].alias)); c.type = 'button'; c.dataset.id = id; paint(c, id);
      if (save.crowns[id]) c.append(h('em', '', 'Won'));
      c.addEventListener('click', () => view(id));
      cards.append(c);
    }
    let s: HTMLElement; // eslint-disable-line prefer-const
    const next = () => {
      if (onPick) { save.last = cur; store('save', save); onPick(cur); return; }
      if (mode === 'ladder') { ladder = { id: cur, at: 0, foes: FIGHTERS.filter((x) => x !== cur).sort((a, b) => ORDER[a] - ORDER[b]) }; rung(); return; }
      if (mode === 'practice') { const id = cur; void versus('practice', id, id === 'cormac' ? 'nightjar' : 'cormac', 0).then((ok) => { if (ok) startLesson(0); }); return; }
      if (choosing === 'me') { foe = cur; choosing = 'foe'; head.textContent = 'Who are you fighting?'; foot.prepend(level()); view(FIGHTERS.find((x) => x !== cur)!); return; }
      void versus('quick', foe!, cur, set.level);
    };
    const level = () => seg(SKILLS.map((n, i) => [n, i] as [string, number]), set.level, (v) => { set.level = v; store('settings', set); });
    head.textContent = mode === 'ladder' ? 'Who climbs?' : 'Who are you?';
    foot.append(go);
    s = h('div', 'mr-screen shade select', h('div', 'mr-sel', h('div', 'mr-who-wrap', head, who), h('div', 'mr-foot', cards, foot)));
    head.className = 'mr-real';
    const quit = () => { if (choosing === 'foe' && !onPick) { pick(mode); return; } if (onPick) lobbyQuit(); else title(); };
    const reopen = () => { show(s, quit); view(cur); };
    foot.append(button('Back', quit, 'small'));
    show(s, quit);
    view(cur);
  }
  const ORDER: Record<FighterId, number> = { blackout: 0, nightjar: 1, cormac: 2, anvil: 3 };

  /** One fighter, alone under the lights, for the select screen. */
  async function pose(id: FighterId) {
    const my = ++token;
    const w = world!;
    await w.cast([id]).catch(() => {});
    if (dead || my !== token) return;
    const s = newMatch(id, id, { rounds: 1, seconds: 90, intro: false });
    s.p[0].x = 0; s.p[0].z = 0.3; s.p[1].z = 4.2; s.p[0].fz = 1; s.p[0].st = 'intro';
    fight = { mode: 'attract', ids: [id, id], names: ['', ''], me: -1, rules: RULES, level: 0, state: s, prev: clone(s), brains: [null, null], roll: null, over: false, slow: 1 };
    s.phase = 'over'; s.winner = 0;
    fight.mode = 'practice'; fight.rules = { rounds: 9, seconds: 9, intro: false };
    posing(fight);
    w.me = -1; w.setShot('pose', 0); w.fade();
  }
  /** Runs the entrance once, then stands in the guard. */
  function posing(f: Fight) { f.brains = [{ think: () => { const p = f.state.p[0]; if (p.st === 'intro' && p.t > 200) { p.st = 'free'; p.t = 0; } return 0; } } as unknown as Brain, { think: () => 0 } as unknown as Brain]; }

  function story(id: FighterId, onBack: () => void) {
    const b = BIOS[id], won = save.crowns[id];
    show(h('div', 'mr-screen full', h('div', 'mr-panel mr-story', h('h2', '', b.name), ...b.story.map((t) => h('p', '', t)), ...(won ? [h('p', 'mr-real', b.ending)] : []), first(button('Back', onBack)))), onBack);
  }

  const seg = <T,>(opts: [string, T][], cur: T, on: (v: T) => void) => {
    const box = h('div', 'mr-seg');
    for (const [t, v] of opts) { const b = h('button', v === cur ? 'on' : '', t); b.type = 'button'; b.addEventListener('click', () => { for (const x of box.children) x.classList.toggle('on', x === b); on(v); }); box.append(b); }
    return box;
  };

  function settings(onBack: () => void) {
    const slide = (k: 'master' | 'sfx' | 'music' | 'shake' | 'fov' | 'look', lo: number, hi: number, st: number, label: string) => { const i = h('input'); i.type = 'range'; i.min = String(lo); i.max = String(hi); i.step = String(st); i.value = String(set[k]); i.setAttribute('aria-label', label); i.addEventListener('input', () => { set[k] = +i.value; applySettings(); }); return [h('span', '', label), i]; };
    show(h('div', 'mr-screen full', h('div', 'mr-panel', h('h2', '', 'Settings'), h('div', 'mr-set',
      h('span', '', 'Graphics'), seg([['Auto', -1], ...LEVELS.map((q, i) => [q.name, i] as [string, number])], set.quality, (v) => { set.quality = v; applySettings(); }),
      ...slide('master', 0, 1, 0.05, 'Volume'), ...slide('sfx', 0, 1, 0.05, 'Fight sounds'), ...slide('music', 0, 1, 0.05, 'Music'),
      ...slide('look', 0.2, 3, 0.1, 'Look speed'), ...slide('fov', 52, 84, 2, 'Field of view'), ...slide('shake', 0, 1.4, 0.1, 'Camera shake'),
      h('span', '', 'Motion blur'), seg([['On', true], ['Off', false]], set.blur, (v) => { set.blur = v; applySettings(); }),
      h('span', '', 'Blood'), seg([['On', true], ['Off', false]], set.gore, (v) => { set.gore = v; applySettings(); })), first(button('Back', onBack)))), onBack);
  }

  /** The buttons, and everything one fighter can do. */
  function moves(id: FighterId, onBack: () => void) {
    const L = LABEL[input.device], k = (n: string) => h('kbd', '', L[n]), row = (t: string, ...ks: (Node | string)[]) => h('div', '', h('span', '', t), h('span', '', ...ks));
    const table = h('table'), M = (n: MoveKey) => moveOf(id, n), hits: Record<string, string> = { H: 'High', M: 'Middle', L: 'Low: block ducking', O: 'Overhead: block standing' };
    const line = (n: MoveKey, ...ks: (Node | string)[]) => { const m = M(n), d = m.hits && !m.split ? m.d * m.hits.length : m.d; return h('tr', '', h('td', '', m.name), h('td', '', ...ks), h('td', '', String(d)), h('td', '', n === 'thr' ? 'Can’t be blocked' : m.counter ? 'Beats any strike' : hits[m.v]), h('td', '', `${Math.round((m.s / 60) * 100) / 100} s`)); };
    table.append(h('tr', '', ...['Move', 'Press', 'Damage', 'Where it hits', 'Lands after'].map((t) => h('th', '', t))),
      line('l1', k('light')), line('l2', k('light'), k('light')), line('l3', k('light'), k('light'), k('light')), line('e1', k('light'), k('light'), k('heavy')), line('e2', k('light'), k('light'), k('kick')),
      line('h', k('heavy')), line('ov', k('F'), k('heavy')), line('up', k('duck'), k('heavy')), line('k', k('kick')), line('low', k('duck'), k('light')), line('thr', k('throw')), line('s1', k('special')), line('s2', k('B'), k('special')), line('sup', k('super')));
    const b = BIOS[id];
    show(h('div', 'mr-screen full', h('div', 'mr-panel', h('h2', '', 'Controls'), h('div', 'mr-cols',
      row('Move', k('F'), k('L'), k('B'), k('R')), row('Look around', input.device === 'keys' ? 'Mouse' : 'Right stick'), row('Light punch', k('light'), ...(input.device === 'keys' ? ['left click'] : [])), row('Heavy punch', k('heavy'), ...(input.device === 'keys' ? ['right click'] : [])), row('Kick', k('kick')), row('Throw, or break a throw', k('throw')), row('Block (hold)', k('guard')), row('Aim the block', k('guard'), 'and', k('F'), 'high', k('L'), 'left', k('R'), 'right', k('B'), 'low'), row('Parry (tap just before a hit)', k('guard')), row('Duck', k('duck')), row('Jump', k('jump')), row('Abilities', k('p1'), k('p2'), k('p3'), k('p4')), row('Low attack', k('duck'), 'and', k('light')), row('High attack', k('F'), 'and', k('heavy')), row('Dash', k('dash')), row('Special', k('special')), row('Rage move (full bar)', k('super')), row('Breaker (half bar, while being hit)', k('guard'))),
      h('h2', '', b.alias), h('div', 'mr-seg', ...FIGHTERS.map((f) => { const x = h('button', f === id ? 'on' : '', BIOS[f].alias); x.type = 'button'; x.addEventListener('click', () => moves(f, onBack)); return x; })),
      h('p', '', `${b.trait}.`), h('div', 'mr-powers', ...POWERS[id].map((w, n) => h('div', '', h('div', 'mr-slot', icon(id, n)), h('div', '', h('b', '', w.name, k(`p${n + 1}`)), h('p', '', w.tell), h('small', '', `Ready again after ${w.cd / 60} seconds`))))), table, h('p', '', 'Combos: when a hit lands, any attack you haven’t used yet can follow it, in any order. Press jump after a hit to go up after them and every attack is fresh again. You can tap a couple of moves ahead.'), first(button('Back', onBack)))), onBack);
  }

  // ------------------------------------------------------------------ ladder
  function rung() {
    const l = ladder!, foe = l.foes[l.at], lv = [1, 2, 3][l.at] + (set.level >= 4 ? 1 : 0);
    void pose(foe);
    show(h('div', 'mr-screen shade', h('div', 'mr-title', h('p', '', `Fight ${l.at + 1} of ${l.foes.length}`), h('div', 'mr-vs', paint(h('h2', 'mr-brush', BIOS[foe].alias), foe)), h('p', '', `“${BIOS[foe].quote}”`), h('div', 'mr-list', first(button('Step into the cage', () => void versus('ladder', l.id, foe, lv), 'solid')), button('Walk away', title, 'small')))), title);
  }

  function result(f: Fight, who: number) {
    leaveFight();
    world!.setShot('pose', Math.max(0, who)); // beside the words, not behind them
    const won = who === f.me, p = f.state.p[f.me], l = ladder;
    const stats = h('div', 'mr-stats', ...([['Hits landed', p.landed], ['Best combo', p.best], ['Parries', p.parries]] as [string, number][]).map(([t, n]) => h('div', '', h('b', '', String(n)), t)));
    const list = h('div', 'mr-list'), line = f.state.how === 'mercy' && won ? 'You let them stand. They won’t forget it.' : won ? BIOS[f.ids[f.me]].quote : who < 0 ? 'Nobody gets paid for a draw.' : `“${BIOS[f.ids[1 - f.me]].quote}”`;
    let heading = who < 0 ? 'Draw' : won ? 'You win' : 'You lose';
    if (f.mode === 'online') {
      let asked = false;
      const again = first(button('Fight again', () => { if (asked) return; asked = true; again.textContent = 'Waiting for them'; party?.send({ t: 'again' }); wantAgain[0] = true; tryAgain(); }, 'solid'));
      list.append(again, button('Leave the room', lobbyQuit, 'small'));
    } else if (l && f.mode === 'ladder') {
      if (won && l.at + 1 >= l.foes.length) {
        save.crowns[l.id] = (save.crowns[l.id] ?? 0) + 1; store('save', save);
        const b = BIOS[l.id];
        show(h('div', 'mr-screen shade', h('div', 'mr-title mr-end', paint(h('h2', 'mr-brush', 'Champion'), l.id), h('p', '', b.ending), h('div', 'mr-list', first(button('Back to the dock', title, 'solid'))))), title);
        return;
      }
      if (won) list.append(first(button('Next fight', () => { l.at++; rung(); }, 'solid'))); else list.append(first(button('Try again', () => rung(), 'solid')));
      list.append(button('Walk away', title, 'small'));
      if (won) heading = 'You win';
    } else list.append(first(button('Rematch', () => void versus(f.mode, f.ids[0], f.ids[1], f.level), 'solid')), button('Change fighters', () => pick('quick')), button('Main menu', title, 'small'));
    show(h('div', 'mr-screen shade', h('div', 'mr-title mr-over', paint(h('h2', 'mr-brush', heading), f.ids[Math.max(0, who)]), h('p', '', line), stats, list)), () => (f.mode === 'online' ? lobbyQuit() : title()));
    screen!.querySelector('h2')!.style.fontSize = 'clamp(64px, 12vw, 170px)';
  }

  // ------------------------------------------------------------------ training
  function startLesson(n: number) {
    if (!fight || fight.mode !== 'practice') return;
    lesson = n < LESSONS.length ? n : -1; lessonN = 0; lessonWait = 0; dummyT = 40;
    task.classList.remove('ok', 'mr-hide');
    if (lesson < 0) {
      dummy = 'fight'; dummyBrain = null;
      save.trained = true; store('save', save);
      taskT.textContent = 'You’re ready'; taskP.textContent = 'They’ll fight back now, gently. Pause when you’ve had enough.';
      setTimeout(() => { if (lesson < 0) task.classList.add('mr-hide'); }, 5000);
      return;
    }
    const l = LESSONS[n];
    dummy = l.dummy;
    if (n === LESSONS.length - 1) fight.state.p[0].meter = SUPER;
    taskT.textContent = l.title; taskP.textContent = l.how(LABEL[input.device], fight.ids[0]);
  }
  input.onDevice = (d: Device) => { hud.setDevice(d); if (lesson >= 0 && fight) taskP.textContent = LESSONS[lesson].how(LABEL[d], fight.ids[0]); };
  input.onDevice(input.device);
  input.onAny = () => audio.start();
  input.onLook = (dx, dy) => { if (!paused) world?.lookBy(-dy * 0.0022 * set.look, -dx * 0.0022 * set.look); };
  // Escape hands the mouse back without telling the page a key was pressed, so that's the pause button. (Some browsers do both.)
  let freed = -1e9;
  input.onFreed = () => { freed = performance.now(); pause(); };

  // ------------------------------------------------------------------ pause
  function pause() {
    const f = fight;
    if (!f || !input.active || f.over || paused) return;
    paused = true;
    input.active = false; input.clear(); input.release();
    api.setMenuNav(true);
    el.classList.remove('fighting');
    const re = () => screenPause(f);
    screenPause(f);
    function screenPause(g: Fight) {
      show(h('div', 'mr-screen full', h('div', 'mr-panel', h('h2', '', g.roll ? 'Still fighting' : 'Paused'), ...(g.roll ? [h('p', '', 'Online fights don’t stop. Your fighter is standing there.')] : []), h('div', 'mr-list',
        first(button('Back to the fight', resume)),
        ...(g.mode === 'practice' ? [button(lesson >= 0 ? 'Skip this lesson' : 'Start the lessons again', () => { resume(); startLesson(lesson >= 0 ? lesson + 1 : 0); }), ...([['stand', 'Partner stands still'], ['block', 'Partner blocks'], ['swing', 'Partner swings'], ['fight', 'Partner fights back']] as const).filter(([d]) => d !== dummy && lesson < 0).map(([d, t]) => button(t, () => { dummy = d; dummyBrain = null; resume(); }, 'small'))] : []),
        button('Controls and moves', () => moves(g.ids[Math.max(0, g.me)], re)), button('Settings', () => settings(re)),
        button(g.roll ? 'Leave the room' : 'Give up', () => { paused = false; if (g.roll) lobbyQuit(); else title(); }, 'small')))), resume);
    }
  }
  function resume() {
    if (!paused) return;
    paused = false;
    enterFight();
    if (fight?.mode === 'practice' && lesson >= 0) task.classList.remove('mr-hide');
    last = performance.now(); acc = 0;
  }

  // ------------------------------------------------------------------ online
  type Msg = { t: 'pick'; id: FighterId; v?: number } | { t: 'go'; ids: [FighterId, FighterId] } | { t: 'ready' } | { t: 'start' } | { t: 'again' } | { t: 'old' } | { t: 'r'; m: Wire };
  let picks: (FighterId | null)[] = [null, null], ready = [false, false], wantAgain = [false, false], pending: { ids: [FighterId, FighterId]; loader: ReturnType<typeof versusCard> } | null = null, early: Wire[] = [], offs: (() => void)[] = [];
  const other = () => party?.members.find((m) => m.id !== party!.id);
  const isId = (x: unknown): x is FighterId => typeof x === 'string' && (FIGHTERS as string[]).includes(x);

  function lobby() {
    if (needs(lobby)) return;
    const err = h('p', 'mr-err'), code = h('input', 'mr-field'), rooms = h('div', 'mr-list');
    code.maxLength = 4; code.autocomplete = 'off'; code.spellcheck = false; code.setAttribute('aria-label', 'Room code'); code.placeholder = 'CODE';
    const attempt = async (p: Promise<Party>) => { err.textContent = 'Connecting'; try { const x = await p; if (dead) { x.leave(); return; } joined(x); } catch (e) { err.textContent = e instanceof Error ? e.message : 'Could not connect. Try again.'; } };
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter' && code.value.trim().length === 4) void attempt(api.party.join(code.value.trim().toUpperCase())); });
    show(h('div', 'mr-screen shade', h('div', 'mr-title', h('h2', '', 'Fight online'), h('p', '', 'Open a room and send a friend the code, or type theirs.'),
      h('div', 'mr-list', first(button('Open a room', () => void attempt(api.party.host()), 'solid'))),
      h('div', 'mr-go', code, button('Join', () => { if (code.value.trim().length === 4) void attempt(api.party.join(code.value.trim().toUpperCase())); else err.textContent = 'A room code has 4 letters.'; })), err, rooms, h('div', 'mr-list', button('Back', title, 'small')))), title);
    screen!.querySelector('h2')!.style.fontSize = 'clamp(52px, 9vw, 130px)';
    void api.party.list().then((l) => {
      const open = l.filter((r) => r.players < 2).slice(0, 4);
      if (open.length && rooms.isConnected) rooms.append(h('p', '', 'Waiting for someone to fight'), ...open.map((r) => button(`${r.host} (${r.code})`, () => void attempt(api.party.join(r.code)), 'small')));
    }).catch(() => {});
  }

  function joined(p: Party) {
    party = p;
    picks = [null, null]; ready = [false, false]; wantAgain = [false, false]; early = [];
    offs.forEach((f) => f());
    offs = [p.onMessage((from, d) => { if (from === other()?.id) heard(d as Msg); }), p.onMembers(roster), p.onClose((why) => { party = null; gone(why || 'The connection was lost.'); })];
    roster();
  }
  let paired = false;
  function roster() {
    const p = party;
    if (!p) return;
    if (p.members.length > 2 && ![...p.members].slice(0, 2).some((m) => m.id === p.id)) { lobbyQuit(); lobby(); return; }
    const two = p.members.length >= 2;
    if (p.isHost && p.open === two) p.setOpen(!two);
    if (two && !paired) { paired = true; choose(); }
    if (!two && paired) { gone('They left.'); return; }
    if (!two) {
      show(h('div', 'mr-screen shade', h('div', 'mr-title', h('p', '', 'Your room code'), h('div', 'mr-code', p.code), h('p', '', 'Waiting for someone to join. Keep this page open.'), h('div', 'mr-list', first(button('Close the room', lobbyQuit, 'small'))))), lobbyQuit);
    }
  }
  const mySide = () => (party?.isHost ? 0 : 1);
  function choose() {
    leaveFight();
    if (fight?.roll) fight = null;
    picks = [null, null]; ready = [false, false]; wantAgain = [false, false]; early = []; pending = null;
    pick('online', (id) => {
      picks[mySide()] = id;
      party?.send({ t: 'pick', id, v: RULES_VERSION });
      show(h('div', 'mr-screen shade', h('div', 'mr-title', paint(h('h2', 'mr-brush', BIOS[id].alias), id), h('p', '', `Waiting for ${other()?.name ?? 'the other player'} to choose.`), h('div', 'mr-list', first(button('Leave the room', lobbyQuit, 'small'))))), lobbyQuit);
      go();
    });
  }
  function go() {
    if (!party?.isHost || !picks[0] || !picks[1]) return;
    const ids = [picks[0], picks[1]] as [FighterId, FighterId];
    party.send({ t: 'go', ids });
    void prepare(ids);
  }
  async function prepare(ids: [FighterId, FighterId]) {
    show(null);
    const me = mySide(), l = versusCard(ids, me, [0, 1].map((i) => (i === me ? party?.members.find((m) => m.id === party!.id)?.name : other()?.name) || BIOS[ids[i]].alias) as [string, string]);
    pending = { ids, loader: l };
    l.step(0.3);
    try { await world!.cast(ids); } catch { l.done(); gone('The fighters could not load.'); return; }
    l.step(0.8);
    await l.seen(1.9);
    if (!party || dead || pending?.loader !== l) { l.done(); return; }
    l.step(0.9, `Waiting for ${other()?.name ?? 'the other player'}`);
    ready[me] = true;
    party.send({ t: 'ready' });
    launch();
  }
  function launch() { if (party?.isHost && ready[0] && ready[1] && pending) { party.send({ t: 'start' }); void online(); } }
  async function online() {
    const pd = pending!, me = mySide() as 0 | 1, nm = [party!.isHost ? party!.members.find((m) => m.id === party!.id)?.name : other()?.name, party!.isHost ? other()?.name : party!.members.find((m) => m.id === party!.id)?.name];
    pending = null;
    const names = [0, 1].map((i) => nm[i] || BIOS[pd.ids[i]].alias) as [string, string];
    const ok = await begin({ mode: 'online', ids: pd.ids, names, me, rules: RULES, level: 0, brains: [null, null] }, () => new Rollback(newMatch(pd.ids[0], pd.ids[1], RULES), me, RULES, (m) => party?.send({ t: 'r', m })));
    pd.loader.done();
    if (!ok || !party) return;
    for (const m of early.splice(0)) fight!.roll!.receive(m);
    enterFight();
  }
  function heard(d: Msg) {
    if (!d || typeof d !== 'object') return;
    const old = d.t === 'pick' && d.v !== RULES_VERSION;
    // Whoever notices tells the other, so both know why.
    if (old) party?.send({ t: 'old' });
    if (old || d.t === 'old') { gone('One of you has an older version of the game open. Both reload the page, then try again.'); return; }
    if (d.t === 'pick' && isId(d.id)) { picks[1 - mySide()] = d.id; go(); }
    if (d.t === 'go' && !party!.isHost && Array.isArray(d.ids) && d.ids.length === 2 && d.ids.every(isId)) void prepare(d.ids);
    if (d.t === 'ready') { ready[1 - mySide()] = true; launch(); }
    if (d.t === 'start' && !party!.isHost && pending) void online();
    if (d.t === 'again') { wantAgain[1] = true; tryAgain(); }
    if (d.t === 'r' && d.m && typeof d.m === 'object') { if (fight?.roll && !fight.over) fight.roll.receive(d.m); else if (fight?.roll) fight.roll.receive(d.m); else if (early.length < 600) early.push(d.m); }
  }
  function tryAgain() { if (wantAgain[0] && wantAgain[1]) choose(); }
  function gone(why: string) {
    paired = false; token++;
    pending?.loader.done(); pending = null;
    leaveFight(); paused = false;
    party?.leave(); party = null; offs.forEach((f) => f()); offs = [];
    void attract();
    show(h('div', 'mr-screen shade', h('div', 'mr-title', h('h2', '', 'It’s over'), h('p', '', why), h('div', 'mr-list', first(button('Find another fight', lobby, 'solid')), button('Main menu', title, 'small')))), title);
  }
  function lobbyQuit() { paired = false; token++; pending?.loader.done(); pending = null; offs.forEach((f) => f()); offs = []; party?.leave(); party = null; paused = false; fight = null; title(); }

  // ------------------------------------------------------------------ Escape
  onEscape(() => { if (performance.now() - freed < 250) return; if (input.active) pause(); else if (back) back(); else api.exit(); });

  // For checking the game by script: hold the loop, then play many steps and draw only the last.
  const run = (n: number, bits?: number | ((i: number) => number), until?: string) => {
    const w = world!, draw = w.draw;
    w.draw = () => {};
    let i = 0;
    for (; i < n && fight; i++) {
      const f = fight, read = input.read;
      if (bits !== undefined) input.read = () => (typeof bits === 'number' ? bits : bits(i));
      tick(f);
      input.read = read;
      if (fight !== f) break;
      if (until && f.state.phase === until) { n = Math.min(n, i + 4); until = undefined; }
      if (i >= n - 4) w.draw = draw;
      w.frame(f.prev, f.state, 1, 1 / 60);
      if (f.mode !== 'attract') hud.update(f.state, f.me, 1 / 60, world?.signing);
    }
    w.draw = draw;
    return i;
  };
  const test = { get fight() { return fight; }, get world() { return world; }, get lesson() { return lesson; }, versus, pose, run, startLesson, settings: set, hold: false };
  (el as unknown as { __mercy: typeof test }).__mercy = test;

  return () => {
    dead = true; token++;
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onHide);
    ro.disconnect(); input.dispose(); audio.dispose();
    offs.forEach((f) => f()); party?.leave();
    world?.dispose();
    api.setMenuNav(true);
    el.remove();
  };
}
