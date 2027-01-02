// Your best times in the trials, kept in this browser, and how the run you're flying compares with them.

import type { Core, News } from './core.ts';
import { isTrial, mapOf, type Mode } from './rules.ts';

interface Best {
  /** The finishing time, with the seconds won by shooting taken off. */
  time: number;
  /** The same sum as each gate went by. */
  splits: number[];
}
const KEY = 'dogfight-best';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** One board for each trial on each map. */
export const boardOf = (mode: Mode, seed: number) => `${mode}-${seed}`;

/** 83.4 → "1:23.40". */
export function stopwatch(s: number, places = 2): string {
  const unit = 10 ** places, all = Math.round(Math.max(0, s) * unit), m = Math.floor(all / (60 * unit)), rest = (all - m * 60 * unit) / unit;
  return `${m}:${rest.toFixed(places).padStart(places + 3, '0')}`;
}

export class Bests {
  private all: Record<string, Best> = {};

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      const had = JSON.parse(store?.getItem(KEY) ?? '{}') as Record<string, Partial<Best>>;
      for (const [k, b] of Object.entries(had)) if (b && num(b.time) && b.time > 0 && Array.isArray(b.splits) && b.splits.every(num)) this.all[k] = { time: b.time, splits: b.splits };
    } catch {
      // Nothing saved, or nothing that makes sense.
    }
  }
  get(mode: Mode, seed: number): Best | undefined {
    return this.all[boardOf(mode, seed)];
  }
  /** Keeps it if it's the best so far. */
  offer(mode: Mode, seed: number, run: Best): boolean {
    const old = this.get(mode, seed);
    if (old && old.time <= run.time) return false;
    this.all[boardOf(mode, seed)] = run;
    try {
      this.store?.setItem(KEY, JSON.stringify(this.all));
    } catch {
      // Nowhere to keep it; it still counts until you leave.
    }
    return true;
  }
}

/** Follows one run at a time: splits as you pass gates, and the result when you finish. */
export class Run {
  private splits: number[] = [];
  private against: Best | undefined;
  /** Seconds behind your best at the last gate (less than 0: ahead). Null with nothing to compare. */
  gap: number | null = null;
  /** Set once you've finished. `old` is the best you had before. */
  result: { time: number; best: boolean; old: number | null } | null = null;

  constructor(readonly bests: Bests) {}

  heard(n: News, core: Core) {
    const { mode, seed, phase } = core.match;
    if (!isTrial(mode)) return;
    if (n.k === 'match' && phase !== 'board') {
      this.splits = [];
      this.gap = this.result = null;
      this.against = mapOf(seed) ? this.bests.get(mode, seed) : undefined;
    } else if (n.k === 'gate' && n.id === core.link.id) {
      // (A late arrival, or a gate heard twice, can't shift the others.)
      const now = core.eventTime - core.bonus, then = this.against?.splits[n.n - 1];
      this.splits[n.n - 1] = Math.round(now * 1000) / 1000;
      this.gap = then === undefined ? null : now - then;
    } else if (n.k === 'finish' && n.id === core.link.id && !this.result) {
      const time = Math.round((n.t - core.bonus) * 1000) / 1000, old = this.against?.time ?? null;
      const whole = this.splits.length === core.gatesToWin && this.splits.every(num);
      this.result = { time, old, best: whole && !!mapOf(seed) && this.bests.offer(mode, seed, { time, splits: this.splits }) };
    }
  }
}
