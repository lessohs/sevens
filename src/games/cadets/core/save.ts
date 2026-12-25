// What the browser remembers: XP, credits, what you own, medals, best times with their splits and ghosts, and the
// settings. Everything is under `cadets:` in localStorage, every read is checked field by field (an old, half-written
// or hand-edited save loses only what's wrong with it), and a browser that refuses storage just plays without it.

import type { Assist } from './assist.ts';
import { CRAFT, GUNS, NO_LEVELS, PAINTS, PERKS, rankOf, UPGRADE_MAX, UPGRADES, type CraftId, type GunId, type Levels, type PerkId, type UpgradeId } from './craft.ts';
import { freshDaily, KEEP, logDay, type DailyBook } from './daily.ts';
import type { Level } from './roster.ts';
import { TRACKS, type TrackDef } from './tracks.ts';

export type Medal = 0 | 1 | 2 | 3;
export const MEDALS = ['none', 'bronze', 'silver', 'gold'] as const;

export interface Best {
  time: number;
  score: number;
  medal: Medal;
  splits: number[];
}
/** Racing the class keeps its own book, so the solo times and medals above stay what they always were. */
export interface RaceBest {
  /** Best place, and the hardest level that was won: 0 none, 1 Cadet, 2 Ace, 3 Legend. */
  place: number;
  won: number;
  time: number;
  score: number;
}
export interface Save {
  xp: number;
  credits: number;
  craft: CraftId;
  gun: GunId;
  perk: PerkId;
  paint: string;
  owned: string[];
  levels: Levels;
  best: Record<string, Best>;
  race: Record<string, RaceBest>;
  survival: { dist: number; score: number; stage: number };
  /** The Daily Run's own book. */
  daily: DailyBook;
  runs: number;
  kills: number;
  /** Has flown the opening lesson. */
  taught: boolean;
  /** Villains whose card has been shown. */
  met: string[];
  /** Things that have had their one prompt (the streaks, the slipstream). */
  told: string[];
}
export type Quality = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
export interface Settings {
  music: number;
  sfx: number;
  quality: Quality;
  shake: number;
  autofire: boolean;
  mouse: boolean;
  /** How hard the class flies. */
  level: Level;
  /** Show the frame rate while flying. */
  fps: boolean;
  /** Play the run back behind the results. */
  replay: boolean;
  /** Help getting past obstacles (core/assist.ts). */
  assist: Assist;
  /** Arrows and lit lines showing the way past each one. */
  signs: boolean;
}

const KEY = 'cadets:save';
const SET = 'cadets:settings';
const ghostKey = (id: string) => `cadets:ghost:${id}`;

export const freshSave = (): Save => ({
  xp: 0, credits: 0, craft: 'kestrel', gun: 'pulse', perk: 'none', paint: 'academy',
  owned: ['kestrel', 'pulse', 'none', 'academy'], levels: { ...NO_LEVELS }, best: {}, race: {}, survival: { dist: 0, score: 0, stage: 0 }, daily: freshDaily(),
  runs: 0, kills: 0, taught: false, met: [], told: [],
});
export const freshSettings = (touch = false): Settings => ({ music: 0.45, sfx: 0.5, quality: 'auto', shake: 1, autofire: touch, mouse: false, level: 0, fps: false, replay: true, assist: 1, signs: true });

type Bag = Record<string, unknown>;
const bag = (v: unknown): Bag => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Bag) : {});
const num = (v: unknown, d: number, max = 1e9) => (typeof v === 'number' && isFinite(v) && v >= 0 ? Math.min(v, max) : d);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);

export function parseSave(text: string | null): Save {
  const s = freshSave();
  let raw: Bag;
  try {
    raw = bag(JSON.parse(text ?? '{}'));
  } catch {
    return s;
  }
  s.xp = Math.floor(num(raw.xp, 0));
  s.credits = Math.floor(num(raw.credits, 0));
  s.owned = [...new Set([...s.owned, ...strs(raw.owned)])];
  const own = (id: unknown): id is string => typeof id === 'string' && s.owned.includes(id);
  if (own(raw.craft) && CRAFT.some((c) => c.id === raw.craft)) s.craft = raw.craft as CraftId;
  if (own(raw.gun) && GUNS.some((c) => c.id === raw.gun)) s.gun = raw.gun as GunId;
  if (own(raw.perk) && PERKS.some((c) => c.id === raw.perk)) s.perk = raw.perk as PerkId;
  if (own(raw.paint) && PAINTS.some((c) => c.id === raw.paint)) s.paint = raw.paint;
  const lv = bag(raw.levels);
  for (const u of UPGRADES) s.levels[u.id] = Math.floor(num(lv[u.id], 0, UPGRADE_MAX));
  const best = bag(raw.best);
  for (const t of TRACKS) {
    const b = bag(best[t.id]);
    const time = num(b.time, 0);
    if (time <= 0) continue;
    s.best[t.id] = {
      time,
      score: Math.floor(num(b.score, 0)),
      medal: medalFor(t, time),
      splits: Array.isArray(b.splits) ? b.splits.map((x) => num(x, 0)).slice(0, 8) : [],
    };
  }
  const race = bag(raw.race);
  for (const t of TRACKS) {
    const b = bag(race[t.id]);
    const place = Math.floor(num(b.place, 0, 99));
    const time = num(b.time, 0);
    if (place < 1 || time <= 0) continue;
    s.race[t.id] = { place, time, won: Math.floor(num(b.won, 0, 3)), score: Math.floor(num(b.score, 0)) };
  }
  const sv = bag(raw.survival);
  s.survival = { dist: num(sv.dist, 0), score: Math.floor(num(sv.score, 0)), stage: Math.floor(num(sv.stage, 0)) };
  const dy = bag(raw.daily);
  const log = bag(dy.log);
  for (const k of Object.keys(log).filter((k) => /^-?\d{1,7}$/.test(k)).map(Number).sort((a, b) => b - a).slice(0, KEEP)) {
    const d = bag(log[k]);
    const t = num(d.t, 0);
    if (t <= 0) continue;
    s.daily.log[k] = { t, m: Math.floor(num(d.m, 0, 3)) as Medal, first: num(d.first, 0) || t, goes: Math.max(1, Math.floor(num(d.goes, 1, 9999))) };
  }
  s.daily.best = Math.floor(num(dy.best, 0));
  s.daily.total = Math.max(Object.keys(s.daily.log).length, Math.floor(num(dy.total, 0)));
  s.runs = Math.floor(num(raw.runs, 0));
  s.kills = Math.floor(num(raw.kills, 0));
  s.taught = raw.taught === true;
  s.met = strs(raw.met);
  s.told = strs(raw.told);
  return s;
}

export function parseSettings(text: string | null, touch = false): Settings {
  const s = freshSettings(touch);
  try {
    const raw = bag(JSON.parse(text ?? '{}'));
    s.music = num(raw.music, s.music, 1);
    s.sfx = num(raw.sfx, s.sfx, 1);
    s.shake = num(raw.shake, s.shake, 1);
    if (['auto', 'low', 'medium', 'high', 'ultra'].includes(raw.quality as string)) s.quality = raw.quality as Quality;
    if (typeof raw.autofire === 'boolean') s.autofire = raw.autofire;
    if (typeof raw.mouse === 'boolean') s.mouse = raw.mouse;
    if (typeof raw.fps === 'boolean') s.fps = raw.fps;
    if (typeof raw.replay === 'boolean') s.replay = raw.replay;
    if (raw.level === 1 || raw.level === 2) s.level = raw.level;
    if (raw.assist === 0 || raw.assist === 2) s.assist = raw.assist;
    if (typeof raw.signs === 'boolean') s.signs = raw.signs;
  } catch {
    /* a broken settings blob: the defaults */
  }
  return s;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string): boolean {
  try {
    localStorage.setItem(key, v);
    return true;
  } catch {
    return false;
  }
}

export const loadSave = () => parseSave(read(KEY));
export const storeSave = (s: Save) => write(KEY, JSON.stringify(s));
export const loadSettings = (touch: boolean) => parseSettings(read(SET), touch);
export const storeSettings = (s: Settings) => write(SET, JSON.stringify(s));

// ----------------------------------------------------------------------------------------------- medals, money, unlocks

export function medalFor(t: TrackDef, time: number): Medal {
  if (!(time > 0)) return 0;
  return time <= t.medals.gold ? 3 : time <= t.medals.silver ? 2 : time <= t.medals.bronze ? 1 : 0;
}

/** Finished at all, against the class or alone. */
export const flown = (s: Save, id: string): boolean => !!s.best[id] || !!s.race[id];

/** Sprints open as you finish the world before; a world's hunt opens once you've finished its sprint. */
export function unlocked(s: Save, t: TrackDef): boolean {
  const i = TRACKS.indexOf(t);
  if (i <= 0) return true;
  return flown(s, TRACKS[t.kind === 'hunt' ? i - 1 : i - 2]?.id);
}
/** What you'd have to finish first. */
export function unlockNeeds(t: TrackDef): TrackDef | null {
  const i = TRACKS.indexOf(t);
  return i <= 0 ? null : TRACKS[t.kind === 'hunt' ? i - 1 : i - 2] ?? null;
}

export const PAY = { perPoint: 1 / 90, finish: 350, medal: [0, 300, 700, 1500], record: 250, first: 600, xpScore: 1 / 300, xpFinish: 90,
  /** Racing: by place, by level, and once for the first win at each level. */
  /** The Daily: turning up, and the medal (paid once, then the difference). */
  daily: 500, dailyMedal: [0, 250, 500, 1000],
  place: [900, 600, 400, 240, 140, 70], level: [1, 1.6, 2.4], win: [700, 1400, 2800],
} as const;

export interface Outcome {
  credits: number;
  xp: number;
  medal: Medal;
  newMedal: boolean;
  record: boolean;
  scoreRecord: boolean;
  /** Racing: your place now and your best before (0 if none), and whether it's your first win at this level. */
  place?: number;
  prevPlace?: number;
  firstWin?: boolean;
  /** Best time before this run (0 if there wasn't one). */
  prev: number;
  rankUp: string;
}

/** Banks a finished race: pays it, keeps the best time and its splits, says what was new. */
export function bankRace(s: Save, t: TrackDef, r: { time: number; score: number; splits: number[]; kills: number }): Outcome {
  const old = s.best[t.id];
  const medal = medalFor(t, r.time);
  const record = !old || r.time < old.time;
  const scoreRecord = !old || r.score > old.score;
  const newMedal = medal > (old?.medal ?? 0);
  let credits = Math.round(r.score * PAY.perPoint) + PAY.finish;
  // A medal pays in full the first time, and the difference when you improve on it.
  if (newMedal) credits += PAY.medal[medal] - PAY.medal[old?.medal ?? 0];
  if (record && old) credits += PAY.record;
  if (!old) credits += PAY.first;
  const xp = Math.round(r.score * PAY.xpScore) + PAY.xpFinish + (newMedal ? medal * 60 : 0);
  s.best[t.id] = {
    time: record ? r.time : old.time,
    splits: record ? r.splits.slice() : old.splits,
    score: Math.max(r.score, old?.score ?? 0),
    medal: Math.max(medal, old?.medal ?? 0) as Medal,
  };
  return { ...pay(s, credits, xp, r.kills), medal, newMedal, record, scoreRecord, prev: old?.time ?? 0 };
}

/** Banks a race against the class. It never touches the solo book: a tow and seven boosts for overtaking aren't a solo time. */
export function bankField(s: Save, t: TrackDef, r: { time: number; place: number; level: Level; score: number; kills: number }): Outcome {
  const old = s.race[t.id];
  const record = !old || r.time < old.time;
  const scoreRecord = !old || r.score > old.score;
  const firstWin = r.place === 1 && (old?.won ?? 0) < r.level + 1;
  let credits = Math.round(r.score * PAY.perPoint) + PAY.finish + Math.round((PAY.place[r.place - 1] ?? 0) * PAY.level[r.level]);
  if (firstWin) credits += PAY.win[r.level];
  if (record && old) credits += PAY.record;
  if (!flown(s, t.id)) credits += PAY.first;
  const xp = Math.round(r.score * PAY.xpScore) + PAY.xpFinish + (firstWin ? 80 * (r.level + 1) : 0) + Math.max(0, 4 - r.place) * 20;
  s.race[t.id] = {
    place: Math.min(r.place, old?.place ?? 99),
    won: Math.max(old?.won ?? 0, r.place === 1 ? r.level + 1 : 0),
    time: record ? r.time : old.time,
    score: Math.max(r.score, old?.score ?? 0),
  };
  return { ...pay(s, credits, xp, r.kills), medal: 0, newMedal: false, record, scoreRecord, prev: old?.time ?? 0, place: r.place, prevPlace: old?.place ?? 0, firstWin };
}

/** Banks a Daily Run for the day it was started on. It has its own book: a borrowed craft on an odd road isn't your record there. */
export function bankDaily(s: Save, n: number, t: TrackDef, r: { time: number; score: number; kills: number }): Outcome {
  const medal = medalFor(t, r.time);
  const was = logDay(s.daily, n, r.time, medal);
  const newMedal = medal > was.prevMedal;
  let credits = Math.round(r.score * PAY.perPoint) + PAY.finish;
  if (was.first) credits += PAY.daily;
  if (newMedal) credits += PAY.dailyMedal[medal] - PAY.dailyMedal[was.prevMedal];
  const xp = Math.round(r.score * PAY.xpScore) + PAY.xpFinish + (was.first ? 100 : 0) + (newMedal ? medal * 40 : 0);
  return { ...pay(s, credits, xp, r.kills), medal, newMedal, record: was.best, scoreRecord: false, prev: was.prev };
}

export function bankSurvival(s: Save, r: { dist: number; score: number; stage: number; kills: number }): Outcome {
  const old = s.survival;
  const record = r.dist > old.dist;
  const scoreRecord = r.score > old.score;
  const prev = old.dist;
  s.survival = { dist: Math.max(old.dist, r.dist), score: Math.max(old.score, r.score), stage: Math.max(old.stage, r.stage) };
  const credits = Math.round(r.score * PAY.perPoint) + (record && prev > 0 ? PAY.record : 0);
  return { ...pay(s, credits, Math.round(r.score * PAY.xpScore + r.dist / 250), r.kills), medal: 0, newMedal: false, record, scoreRecord, prev };
}

function pay(s: Save, credits: number, xp: number, kills: number) {
  const was = rankOf(s.xp).i;
  s.credits += credits;
  s.xp += xp;
  s.runs++;
  s.kills += kills;
  const now = rankOf(s.xp);
  return { credits, xp, rankUp: now.i > was ? now.name : '' };
}

/** Buys something with a flat price, or says no. */
export function buy(s: Save, id: string, cost: number, rank = 0): boolean {
  if (s.owned.includes(id) || s.credits < cost || rankOf(s.xp).i < rank) return false;
  s.credits -= cost;
  s.owned.push(id);
  return true;
}
export function buyLevel(s: Save, id: UpgradeId): boolean {
  const u = UPGRADES.find((k) => k.id === id);
  const lv = s.levels[id];
  if (!u || lv >= UPGRADE_MAX || s.credits < u.cost[lv]) return false;
  s.credits -= u.cost[lv];
  s.levels[id]++;
  return true;
}

// ----------------------------------------------------------------------------------------------- ghosts

/** A ghost: samples every tenth of a second of where you were on the track. */
export interface Ghost {
  craft: CraftId;
  paint: string;
  n: number;
  /** s, x, y, bank per sample. */
  data: Float32Array;
}
const Q = [4, 200, 200, 2000] as const;

export function packGhost(g: Ghost): string {
  const ints = new Int16Array(g.n * 4);
  let last = 0;
  for (let i = 0; i < g.n; i++) {
    // Distance is stored as the step since the sample before, so it fits 16 bits on any track.
    const s = Math.round(g.data[i * 4] * Q[0]);
    ints[i * 4] = s - last;
    last = s;
    for (let k = 1; k < 4; k++) ints[i * 4 + k] = Math.max(-32768, Math.min(32767, Math.round(g.data[i * 4 + k] * Q[k])));
  }
  const bytes = new Uint8Array(ints.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `1|${g.craft}|${g.paint}|${btoa(bin)}`;
}

export function unpackGhost(text: string | null): Ghost | null {
  if (!text) return null;
  try {
    const [ver, craft, paint, b64] = text.split('|');
    if (ver !== '1' || !b64) return null;
    const bin = atob(b64);
    if (bin.length < 16 || bin.length % 8) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ints = new Int16Array(bytes.buffer);
    const n = ints.length / 4;
    const data = new Float32Array(n * 4);
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += ints[i * 4];
      data[i * 4] = s / Q[0];
      for (let k = 1; k < 4; k++) data[i * 4 + k] = ints[i * 4 + k] / Q[k];
    }
    return { craft: CRAFT.some((c) => c.id === craft) ? (craft as CraftId) : 'kestrel', paint: PAINTS.some((p) => p.id === paint) ? paint : 'academy', n, data };
  } catch {
    return null;
  }
}
export const loadGhost = (id: string) => unpackGhost(read(ghostKey(id)));
export const storeGhost = (id: string, g: Ghost) => write(ghostKey(id), packGhost(g));

/** Where the ghost is at time t: fills [s, x, y, bank]. False once it has finished. */
export function ghostAt(g: Ghost, t: number, out: Float32Array): boolean {
  const f = Math.max(0, t * 10);
  const i = Math.floor(f);
  if (i >= g.n - 1) return false;
  const u = f - i;
  for (let k = 0; k < 4; k++) out[k] = g.data[i * 4 + k] * (1 - u) + g.data[(i + 1) * 4 + k] * u;
  return true;
}
/** When the ghost got to s (for the live gap). `hint` is the last answer's index. */
export function ghostTime(g: Ghost, s: number, hint: { i: number }): number {
  let i = Math.min(hint.i, g.n - 2);
  while (i > 0 && g.data[i * 4] > s) i--;
  while (i < g.n - 2 && g.data[(i + 1) * 4] < s) i++;
  hint.i = i;
  const a = g.data[i * 4];
  const b = g.data[(i + 1) * 4];
  return (i + (b > a ? Math.min(1, Math.max(0, (s - a) / (b - a))) : 0)) / 10;
}
