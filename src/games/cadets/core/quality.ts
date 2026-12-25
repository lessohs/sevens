// Keeping it smooth without anybody touching a setting. Two dials: sharpness (`res`, cheap to turn, any time) and the
// graphics level (only ever changed while a world is loading). Pure: it's fed milliseconds and says what to do.
//
// The rules it lives by: start low rather than high; act within a second or two when it's slow; go back up seldom, by
// a little, and never again to a setting that turned out too much; and if turning a dial doesn't help, put it back and
// leave it alone (a phone saving battery runs at thirty whatever you do).

export type Tier = 'low' | 'medium' | 'high' | 'ultra';
export const ORDER: readonly Tier[] = ['low', 'medium', 'high', 'ultra'];

export const Q = {
  /** Milliseconds a frame: slower than this needs doing something about, and what to aim for when doing it. */
  slow: 19.5, aim: 14.5,
  /** Quick enough, for long enough (seconds), to try a little more. */
  quick: 17.6, calm: 12, up: 1.12,
  min: 0.55,
  /** The most sharpness to give up in one go. */
  drop: 0.72,
  /** Seconds of frames to judge on, and to ignore after a change or a start. */
  window: 0.45, settle: 0.3,
  /** If two drops haven't bought this much, drawing isn't the trouble. */
  worth: 0.92,
  /** A frame longer than this is a hiccup (a tab waking up), not a measurement. */
  hiccup: 120,
  /** Measured while loading, frame by frame: what's comfortable, plenty to spare, and hopeless. */
  budget: 11, spare: 4.2, hopeless: 26,
} as const;

/** What's remembered between visits. */
export interface Learnt {
  tier: Tier;
  res: number;
  /** The highest level worth trying: lowered for good when one proves too much. */
  top: Tier;
}

export class Governor {
  res: number;
  /** Nothing it can do makes a difference: leave it be. */
  capped = false;
  /** Sharpest it may go, lowered when going up turned out to be a mistake. */
  private ceil = 1;
  private sum = 0;
  private n = 0;
  private late = 0;
  private t = 0;
  private wait: number = Q.settle;
  private calm = 0;
  private sinceUp = 99;
  private beforeUp = 0;
  /** While dropping: where it started, how slow it was then, and how many drops so far. */
  private fall: { res: number; ms: number; n: number } | null = null;
  /** Seconds spent too slow with nothing left to give up, and seconds flown. */
  stuck = 0;
  flown = 0;
  ms = 0;

  constructor(res = 1) {
    this.res = res;
  }

  /** A frame took this long. True when `res` has changed. */
  frame(ms: number): boolean {
    if (ms > Q.hiccup || ms <= 0) return false;
    const dt = ms / 1000;
    this.flown += dt;
    this.sinceUp += dt;
    if (this.wait > 0) {
      this.wait -= dt;
      return false;
    }
    this.sum += ms;
    this.n++;
    if (ms > 24) this.late++;
    this.t += dt;
    if (this.t < Q.window || this.n < 6) return false;
    const avg = this.sum / this.n;
    const late = this.late / this.n;
    this.ms = avg;
    this.sum = this.n = this.t = this.late = 0;
    if (this.capped) return false;
    return avg > Q.slow ? this.down(avg) : this.easy(avg, late);
  }

  private down(avg: number): boolean {
    this.calm = 0;
    // Going up did this: go back, and don't try that again.
    if (this.sinceUp < 8 && this.beforeUp) {
      this.ceil = this.beforeUp;
      const to = this.beforeUp;
      this.beforeUp = 0;
      return this.set(to);
    }
    const f = this.fall;
    if (f && f.n >= 2 && avg > f.ms * Q.worth) {
      this.capped = true;
      return this.set(f.res);
    }
    if (this.res <= Q.min + 0.005) {
      this.stuck += Q.window;
      return false;
    }
    this.fall ??= { res: this.res, ms: avg, n: 0 };
    this.fall.n++;
    return this.set(Math.max(Q.min, this.res * Math.max(Q.drop, Math.sqrt(Q.aim / avg))));
  }
  private easy(avg: number, late: number): boolean {
    this.fall = null;
    this.stuck = Math.max(0, this.stuck - Q.window);
    this.calm = avg < Q.quick && late < 0.04 ? this.calm + Q.window : 0;
    if (this.calm < Q.calm || this.res >= this.ceil - 0.005) return false;
    this.calm = 0;
    this.beforeUp = this.res;
    this.sinceUp = 0;
    return this.set(Math.min(this.ceil, this.res * Q.up));
  }
  private set(res: number): boolean {
    this.wait = Q.settle;
    if (Math.abs(res - this.res) < 0.004) return false;
    this.res = res;
    return true;
  }
}

/**
 * Read off a few frames timed while loading (`ms` each, at sharpness `res`): how sharp to begin, and whether this
 * level is the wrong one altogether. About three quarters of a frame is pixels; the rest doesn't shrink.
 */
export function judge(ms: number, res: number): { res: number; tier: -1 | 0 | 1 } {
  const at = (r: number) => ms * (0.25 + 0.75 * (r / res) ** 2);
  let r = 1;
  if (at(1) > Q.budget) r = Math.sqrt(Math.max(0, (Q.budget / ms - 0.25) / 0.75)) * res;
  r = Math.min(1, Math.max(Q.min, Number.isFinite(r) ? r : 1));
  return { res: r, tier: at(Q.min) > Q.hopeless ? -1 : at(1) < Q.spare ? 1 : 0 };
}

/** After an event: what to remember for the next one. */
export function learn(l: Learnt, g: Governor, touch: boolean): Learnt {
  const i = ORDER.indexOf(l.tier);
  // Too slow for a good part of it with the sharpness already gone: a level down, for good.
  if (!g.capped && g.stuck > 4 && i > 0) return { tier: ORDER[i - 1], res: 0.8, top: ORDER[i - 1] };
  const most = touch ? Math.min(1, ORDER.indexOf(l.top)) : ORDER.indexOf(l.top);
  return { tier: ORDER[Math.min(i, most)], res: Math.round(g.res * 100) / 100, top: l.top };
}

export function parseLearnt(text: string | null): Learnt | null {
  try {
    const o = JSON.parse(text ?? 'null') as Partial<Learnt> | null;
    if (!o || !ORDER.includes(o.tier as Tier)) return null;
    return { tier: o.tier as Tier, res: typeof o.res === 'number' && o.res >= Q.min && o.res <= 1 ? o.res : 1, top: ORDER.includes(o.top as Tier) ? (o.top as Tier) : 'ultra' };
  } catch {
    // What earlier versions wrote was just the name of a level.
    return ORDER.includes(text as Tier) ? { tier: text as Tier, res: 1, top: 'ultra' } : null;
  }
}
