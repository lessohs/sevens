// The Daily Run: one event a day, the same for everybody, with nobody to ask. Everything about it comes from the date on
// your own calendar: which road, laid out how, who's on it, what you're lent to fly, and what's odd about today.
// Pure: dates come in as arguments and nothing here looks at a clock.

import { CRAFT, GUNS, loadout, PAINTS, PERKS, type CraftId, type Loadout, type PerkId } from './craft.ts';
import type { FoeId } from './foes.ts';
import { fmtTime, pick, rng, type Rng } from './math.ts';
import { TRACKS, type TrackDef } from './tracks.ts';

/** Day number 1. */
const FIRST = [2026, 12, 24] as const;
const DAY = 86400000;
const civil = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / DAY);

/**
 * The number of the day this moment falls on, by the calendar on the wall where it's asked. Counting calendar squares
 * rather than hours means a 23 or 25 hour day (clocks changing) is still exactly one day.
 */
export const dayOf = (now: Date): number => civil(now.getFullYear(), now.getMonth() + 1, now.getDate()) - civil(...FIRST) + 1;
/** Year, month (1 to 12), date and weekday (0 Monday) of a day number. */
export function dateOf(n: number): { y: number; m: number; d: number; wd: number } {
  const t = new Date((civil(...FIRST) + n - 1) * DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: (t.getUTCDay() + 6) % 7 };
}
/** Milliseconds to the next one: the next local midnight, however long today is. */
export const untilNext = (now: Date): number => Math.max(0, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime());
/** 13:04:09 */
export function fmtLeft(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const p = (v: number) => String(v).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
export const fmtDay = (n: number) => `${dateOf(n).d} ${MONTHS[dateOf(n).m - 1]}`;

export type TwistId = 'mirror' | 'moon' | 'double' | 'weather' | 'glass' | 'wire' | 'rack' | 'traffic';
export interface Twist {
  id: TwistId;
  name: string;
  does: string;
}
export const TWISTS: Record<TwistId, Twist> = {
  mirror: { id: 'mirror', name: 'MIRROR ROAD', does: 'Every corner goes the other way' },
  moon: { id: 'moon', name: 'LOW GRAVITY', does: 'Hops hang. Dive to get back down' },
  double: { id: 'double', name: 'DOUBLE TROUBLE', does: 'Every villain brings a twin' },
  weather: { id: 'weather', name: 'CHANGE OF WEATHER', does: 'The right road under the wrong sky' },
  glass: { id: 'glass', name: 'GLASS SHIELD', does: 'Half the shield, mends twice as fast' },
  wire: { id: 'wire', name: 'LIVE WIRE', does: 'Overdrive charges twice as fast' },
  rack: { id: 'rack', name: 'FULL RACK', does: 'Six missiles, and they reload in a blink' },
  traffic: { id: 'traffic', name: 'RUSH HOUR', does: 'Much more in the way' },
};
/** Pairs that would only cancel out or pile up. */
const CLASH: readonly (readonly [TwistId, TwistId])[] = [['glass', 'traffic'], ['glass', 'double'], ['moon', 'traffic'], ['wire', 'rack']];
const POOL: readonly FoeId[] = ['kelvane', 'stutterstep', 'overburden', 'volta', 'plumbline', 'specula'];

export interface Daily {
  /** The day number. */
  n: number;
  def: TrackDef;
  /** The event it's built on. */
  base: TrackDef;
  kit: Loadout;
  craft: CraftId;
  paint: string;
  twists: Twist[];
}

/** The road for a day: all eight come round once before any comes round again, and never the same two days running. */
function roadOf(n: number): number {
  const N = TRACKS.length;
  const bag = (b: number): number[] => {
    const r = rng(0x5eed ^ Math.imul(b + 4096, 0x9e3779b1));
    const xs = TRACKS.map((_, i) => i);
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  };
  const b = Math.floor(n / N);
  const xs = bag(b);
  // Swap away a repeat across the join. (The one before has only its first two moved by this, never its last.)
  if (xs[0] === bag(b - 1)[N - 1]) [xs[0], xs[1]] = [xs[1], xs[0]];
  return xs[n - b * N];
}

function twistsOf(r: Rng): TwistId[] {
  const all = Object.keys(TWISTS) as TwistId[];
  const a = pick(r, all);
  if (r() < 0.45) return [a];
  const b = pick(r, all.filter((q) => q !== a && !CLASH.some(([x, y]) => (x === a && y === q) || (x === q && y === a))));
  return [a, b];
}

/** The whole of a day's event, from its number and nothing else. */
export function dailyFor(n: number): Daily {
  const r = rng((Math.imul(n + 100003, 0x85ebca6b) ^ 0x2500cade) >>> 0);
  const base = TRACKS[roadOf(n)];
  const ids = twistsOf(r);
  const has = (t: TwistId) => ids.includes(t);
  const craft = pick(r, CRAFT).id;
  const perk = pick(r, PERKS.filter((p) => p.id !== 'none')).id as PerkId;
  const kit = loadout(craft, pick(r, GUNS).id, perk, { engine: 2, shield: 2, weapons: 2, missiles: 2, overdrive: 2 });
  if (has('glass')) {
    kit.shield = Math.round(kit.shield / 2);
    kit.regen *= 2;
  }
  if (has('wire')) kit.overGain *= 2;
  if (has('rack')) {
    kit.rack = 6;
    kit.reload *= 0.3;
  }
  // Half the villains are somebody else today.
  const fights = base.fights.map((f) => {
    const foes: FoeId[] = [];
    for (const id of f.foes) {
      const who = id !== 'sidekick' && r() < 0.5 ? pick(r, POOL) : id;
      foes.push(who);
      if (has('double') && who !== 'sidekick') foes.push(who);
    }
    return { at: f.at, foes };
  });
  const flip = has('mirror') ? -1 : 1;
  const segs = base.segs.map((g) => ({ ...g, ...(g.turn ? { turn: g.turn * flip } : {}), ...(g.loop ? { loop: g.loop * flip } : {}), ...(g.cork ? { cork: g.cork * flip } : {}), ...(g.fork ? { fork: g.fork * flip } : {}) }));
  const def: TrackDef = {
    ...base, id: 'daily', segs, fights,
    seed: 90000 + (((n % 100000) + 100000) % 100000) * 7,
    heat: Math.min(5, base.heat + (has('traffic') ? 1.5 : 0)),
    mood: (has('weather') ? 1 - base.mood : base.mood) as 0 | 1,
    ...(has('moon') ? { gravity: 0.55 } : {}),
    medals: medalsFor(base, kit, ids),
  };
  return { n, def, base, kit, craft, paint: pick(r, PAINTS).id, twists: ids.map((t) => TWISTS[t]) };
}

/**
 * What a day's combination is worth in time, measured by flying the autopilot over a year of them (a share of the event's
 * own gold, which is for the starting craft). The rest of the twists and loaners come out within a couple of percent.
 */
const PAR = {
  road: { skyline: 0.909, undercity: 0.901, 'halo-break': 0.916, terminator: 0.889, lumen: 0.912, fathom: 0.909, emberglass: 0.854, moonfall: 0.861 } as Record<string, number>,
  craft: { nocturne: 0.942, sovereign: 0.944 } as Partial<Record<CraftId, number>>,
  twist: { double: 0.96, wire: 0.95 } as Partial<Record<TwistId, number>>,
  afterburn: 0.974,
  /** Over the autopilot's best: gold is a good flight, not a perfect one. */
  gold: 1.1, silver: 1.2, bronze: 1.42,
} as const;

function medalsFor(base: TrackDef, kit: Loadout, ids: readonly TwistId[]): TrackDef['medals'] {
  let best = base.medals.gold * PAR.road[base.id] * (PAR.craft[kit.craft] ?? 1) * (kit.perk === 'afterburn' ? PAR.afterburn : 1);
  for (const t of ids) best *= PAR.twist[t] ?? 1;
  const half = (v: number) => Math.round(v * 2) / 2;
  return { gold: half(best * PAR.gold), silver: half(best * PAR.silver), bronze: half(best * PAR.bronze) };
}

// ------------------------------------------------------------------------------------------- what you did with it

/** One day's flying: the best time and its medal, the first go, and how many goes it took. */
export interface DayLog {
  t: number;
  m: 0 | 1 | 2 | 3;
  first: number;
  goes: number;
}
export interface DailyBook {
  /** By day number. Only the last `KEEP` days are kept, and the streak is counted from it. */
  log: Record<string, DayLog>;
  /** The longest streak there's been, and days flown in all. */
  best: number;
  total: number;
}
export const KEEP = 400;
export const freshDaily = (): DailyBook => ({ log: {}, best: 0, total: 0 });

const back = (b: DailyBook, n: number): number => {
  let k = 0;
  while (b.log[n - k]) k++;
  return k;
};
/**
 * Days in a row as of `today`. Yesterday still counts, because today isn't over; so does tomorrow, because the calendar
 * can go back a day (you flew west) and that shouldn't cost you anything. A clock that was years out leaves its days in
 * the log where they do no harm.
 */
export const streakOf = (b: DailyBook, today: number): number => back(b, today + 1) || back(b, today) || back(b, today - 1);

/** Writes down a finish for day `n` (the day it was started on). Says what was new about it. */
export function logDay(b: DailyBook, n: number, time: number, medal: 0 | 1 | 2 | 3): { first: boolean; best: boolean; prev: number; prevMedal: 0 | 1 | 2 | 3 } {
  const old = b.log[n];
  const best = !old || time < old.t;
  b.log[n] = { t: best ? time : old.t, m: Math.max(old?.m ?? 0, medal) as DayLog['m'], first: old?.first ?? time, goes: (old?.goes ?? 0) + 1 };
  if (!old) {
    b.total++;
    b.best = Math.max(b.best, back(b, n));
    const days = Object.keys(b.log).map(Number).sort((x, y) => x - y);
    for (const d of days.slice(0, Math.max(0, days.length - KEEP))) if (d !== n) delete b.log[d];
  }
  return { first: !old, best, prev: old?.t ?? 0, prevMedal: old?.m ?? 0 };
}

/** Monday to Sunday of the week `today` is in. */
export function weekOf(today: number): number[] {
  const mon = today - dateOf(today).wd;
  return Array.from({ length: 7 }, (_, i) => mon + i);
}

const MEDAL = ['no medal', 'bronze', 'silver', 'gold'] as const;
/** Something to paste into the group chat. It gives nothing away about the road, so whoever reads it still gets to find out. */
export function shareText(b: DailyBook, n: number, today: number, link = ''): string {
  const d = b.log[n];
  if (!d) return '';
  const run = streakOf(b, today);
  return [
    `CADETS Daily Run #${n}`,
    `${fmtTime(d.t)}, ${MEDAL[d.m]}`,
    d.goes > 1 ? `${d.goes} goes (first go ${fmtTime(d.first)})` : 'First go',
    ...(run > 1 ? [`${run} days in a row`] : []),
    ...(link ? [link] : []),
  ].join('\n');
}
