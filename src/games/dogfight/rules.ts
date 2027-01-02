// The numbers and the plain rules of Dogfight: planes, events, who loses a plane, who's left. No graphics, no network.

import type { StyleId } from './looks.ts';

/** Everyone starts a match with this many planes. Run out and you're out. */
export const LIVES = 3;
export const MAX_PILOTS = 12;

export type EventId = 'course' | 'range' | 'fight';
export const EVENTS: readonly { id: EventId; title: string; line: string; cap: number }[] = [
  { id: 'course', title: 'The Course', line: 'Two laps. The slower half lose a plane.', cap: 170 },
  { id: 'range', title: 'The Range', line: 'Pop everything. The bottom half lose a plane.', cap: 70 },
  { id: 'fight', title: 'The Dogfight', line: 'Last one flying wins.', cap: 210 },
];

/** What you can play: all three events, just the dogfight, or a run against the clock (with or without things to shoot). */
export type Mode = 'match' | 'arena' | 'race' | 'shoot';
export const MODES: readonly { id: Mode; title: string; line: string }[] = [
  { id: 'match', title: 'Full match', line: 'Three planes each. An obstacle course, a shooting range, then a dogfight. Last one flying wins.' },
  { id: 'arena', title: 'Arena', line: 'Three planes each and straight into the dogfight. Last one flying wins.' },
  { id: 'race', title: 'Time trial', line: 'Two laps against the clock. Nothing to shoot, nobody shooting you.' },
  { id: 'shoot', title: 'Target trial', line: 'Two laps against the clock. Every balloon you shoot takes 1 second off your time, every bullseye 2.' },
];
export const isTrial = (m: Mode) => m === 'race' || m === 'shoot';
/** The islands with names. Best times belong to these exact islands: don't change a seed, or how islands are made from one. */
export const MAPS: readonly { name: string; line: string; seed: number; style: StyleId }[] = [
  { name: 'Biscuit Bay', line: 'Red rock and a wide lagoon', seed: 31, style: 'bay' },
  { name: 'Pickle Reef', line: 'Jungle pillars and stone arches', seed: 21, style: 'reef' },
  { name: 'Gravy Gulch', line: 'Desert walls to duck behind', seed: 13, style: 'gulch' },
  { name: 'Mount Crumpet', line: 'A snowy peak in the middle', seed: 15, style: 'snow' },
  { name: 'Old Smokey', line: 'A volcano you can dive into', seed: 47, style: 'ash' },
];
export const mapOf = (seed: number) => MAPS.find((m) => m.seed === seed);
/** A trial gives up on you after this long, and has a shorter build-up: you'll be seeing it a lot. */
export const TRIAL = { cap: 300, intro: 4.5 };

export const LAPS = 2;
/** Seconds of build-up before GO, on the results board, and on the podium. */
export const INTRO = 7;
export const BOARD = 7;
export const PODIUM = 16;

export interface PlaneSpec {
  id: string;
  name: string;
  year: number;
  /** Small differences, 1 = average: top speed, how tight it turns, how many hits it takes. */
  speed: number;
  turn: number;
  tough: number;
}
export const PLANES: readonly PlaneSpec[] = [
  { id: 'triplane', name: 'Triplane', year: 1917, speed: 0.95, turn: 1.12, tough: 0.93 },
  { id: 'geebee', name: 'Gee Bee', year: 1932, speed: 1.06, turn: 0.96, tough: 0.94 },
  { id: 'spitfire', name: 'Spitfire', year: 1940, speed: 1, turn: 1.05, tough: 0.95 },
  { id: 'warhawk', name: 'Warhawk', year: 1941, speed: 0.98, turn: 1, tough: 1.08 },
  { id: 'corsair', name: 'Corsair', year: 1943, speed: 1.02, turn: 0.95, tough: 1.08 },
  { id: 'lightning', name: 'Lightning', year: 1944, speed: 1.03, turn: 0.98, tough: 1 },
  { id: 'sabre', name: 'Sabre', year: 1950, speed: 1.07, turn: 0.92, tough: 1 },
];

/** One colour per pilot, far apart from each other and from the island. */
export const COLOURS = ['#e8352b', '#1f8fff', '#ffc21a', '#28c76f', '#a45cff', '#ff7a1a', '#ff5fa8', '#12c9c4', '#f4f1e6', '#3a3f55', '#9be02d', '#8a5a34'] as const;

export const GUN = { every: 0.088, speed: 430, life: 1.35, dmg: 8, heat: 0.034, cool: 0.42, hitR: 4.3, assist: 0.06, gimbal: 0.13 };
export const HP = { max: 130, wait: 5, regen: 14, ram: 45 };
/** The barrel roll. Nothing hits you during it, and for `slip` seconds from its start nobody's guns get any help finding you. */
export const DODGE = { time: 0.7, wait: 1.15, push: 54, slip: 1.3 };
/** One big hit, then a long wait. It follows whoever it's locked on to, but turns wider than they can; `shake` is how near it must be for a roll to lose it. */
export const ROCKET = { range: 620, cone: 0.17, speed: 215, turn: 1.25, life: 5, dmg: 78, hitR: 6.5, blast: 17, wait: 16, first: 7, shake: 90 };
/** Flares: for a few seconds rockets chase them instead of you, and this share of bullets that would have hit go wide. */
export const FLARE = { time: 3, wait: 13, bullets: 0.6 };
export const HOOK = { range: 230, cone: 0.42, time: 2.4, wait: 7, pull: 78, drag: 30, close: 24, sling: 48 };
export const BOOST = { drain: 0.36, regen: 0.045, skim: 0.34, gate: 0.3, pop: 0.12, kill: 1, skimAt: 13 };
/** Seconds until you're back in the air, and seconds nobody can hurt you once you are. */
export const RESPAWN = { course: 1.7, range: 2, fight: 3.4, safe: 3 };
/** Guns stay cold this long after GO, so the launch isn't a massacre. */
export const COLD = 4;

/** The storm round the dogfight: it holds, then closes in. */
export function stormRadius(t: number): number {
  const from = 900, to = 200, hold = 15, shrink = 95;
  const k = Math.min(1, Math.max(0, (t - hold) / shrink));
  // After it has closed, it finishes the job.
  const late = Math.max(0, t - hold - shrink - 12);
  return Math.max(0, from + (to - from) * k - late * 5);
}
export const STORM_DPS = 11;

/** A small seeded random number generator (the same numbers on every computer). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 'live' starts with a build-up: its `at` (GO) is a few seconds in the future. */
export type Phase = 'lobby' | 'live' | 'board' | 'podium';

export interface Pilot {
  id: number;
  name: string;
  bot: boolean;
  /** Index into PLANES and COLOURS. */
  plane: number;
  hue: number;
  lives: number;
  /** This event: gates passed (course), points (range), planes shot down (fight). */
  score: number;
  /** When the score last changed (earlier wins a tie), and when they finished the course (0: not yet). */
  at: number;
  done: number;
  /** Trials: seconds taken off by shooting targets. */
  bonus: number;
  /** Lost a plane in the event just finished. */
  lost: boolean;
  /** When they ran out of planes (0: still in). */
  out: number;
  /** Planes shot down over the whole match. */
  kills: number;
}

export interface Match {
  /** Counts matches, so a new one is easy to tell from an old one. */
  n: number;
  seed: number;
  mode: Mode;
  phase: Phase;
  ev: number;
  /** Room clock time this phase began. For 'live' it is GO. */
  at: number;
  /** Planes in the sky: computers fill whatever friends don't. */
  size: number;
  pilots: Pilot[];
  /** Whoever won (0 until then). */
  winner: number;
}

export const newPilot = (id: number, name: string, bot: boolean, plane: number, hue: number): Pilot => ({ id, name, bot, plane, hue, lives: LIVES, score: 0, at: 0, done: 0, bonus: 0, lost: false, out: 0, kills: 0 });

/** Best first, for the event being played. */
export function ranking(ps: readonly Pilot[], ev: EventId): Pilot[] {
  const by = (a: Pilot, b: Pilot): number => {
    if (ev === 'course' && (a.done || b.done)) return a.done && b.done ? a.done - a.bonus - (b.done - b.bonus) : a.done ? -1 : 1;
    if (ev === 'fight') return !a.out !== !b.out ? (a.out ? 1 : -1) : a.out && b.out ? b.out - a.out : b.lives - a.lives || b.kills - a.kills || a.id - b.id;
    return b.score - a.score || a.at - b.at || a.id - b.id;
  };
  return [...ps].sort(by);
}

/** How many of `n` pilots are safe in the course and the range. */
export const safeSpots = (n: number) => Math.ceil(n / 2);

/** Takes a plane from the bottom half (never the last one: everybody makes it to the dogfight). */
export function takePlanes(ps: Pilot[], ev: EventId) {
  const order = ranking(ps, ev);
  const safe = safeSpots(order.length);
  order.forEach((p, i) => {
    p.lost = i >= safe && p.lives > 1;
    if (p.lost) p.lives--;
  });
}

const BOT_NAMES = ['Biscuit', 'Gravy', 'Big Kev', 'Nana', 'Turnip', 'Sir Loin', 'Mittens', 'Dave', 'Pickles', 'Moose', 'Wobbles', 'Uncle Rick', 'Noodle', 'Crumpet', 'Bogdan', 'Fig'];
export function botName(seed: number, i: number): string {
  const r = rng(seed ^ 0x51ab);
  const names = [...BOT_NAMES];
  for (let k = names.length - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [names[k], names[j]] = [names[j], names[k]];
  }
  return names[i % names.length];
}

/** The first colour nobody has. */
export const freeHue = (taken: readonly number[]) => COLOURS.findIndex((_, i) => !taken.includes(i));
