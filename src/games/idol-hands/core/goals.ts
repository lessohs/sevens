// Things to do on the way: each one done adds one to your score multiplier, for good.

export interface Tally {
  /** This run. */
  coins: number;
  metres: number;
  score: number;
  jumps: number;
  slides: number;
  trips: number;
  smashes: number;
  relics: number;
  boosts: number;
  gates: number;
  /** Metres before the first coin, and before the first trip. */
  poor: number;
  clean: number;
  /** With friends. */
  saves: number;
  shoves: number;
  passes: number;
}
export type Life = Pick<Tally, 'coins' | 'metres' | 'jumps' | 'slides' | 'smashes' | 'relics' | 'saves' | 'shoves'> & { runs: number };

export interface Goal {
  id: string;
  text: string;
  /** How far along, 0..1. */
  at: (t: Tally, l: Life) => number;
}
const g = (id: string, text: string, need: number, of: (t: Tally, l: Life) => number): Goal => ({ id, text, at: (t, l) => Math.min(1, of(t, l) / need) });

export const GOALS: Goal[] = [
  g('m250', 'Run 250 m', 250, (t) => t.metres),
  g('c50', 'Grab 50 coins in one run', 50, (t) => t.coins),
  g('zoom1', 'Go ZOOMIES once', 1, (t) => t.boosts),
  g('m500', 'Reach the first shrine', 1, (t) => t.gates),
  g('relic2', 'Pick up 2 relics in one run', 2, (t) => t.relics),
  g('jump100', 'Jump 100 times (all runs)', 100, (_, l) => l.jumps),
  g('clean500', 'Run 500 m without tripping', 500, (t) => t.clean),
  g('c150', 'Grab 150 coins in one run', 150, (t) => t.coins),
  g('smash10', 'Smash 10 things (all runs)', 10, (_, l) => l.smashes),
  g('m1000', 'Run 1,000 m', 1000, (t) => t.metres),
  g('poor300', 'Run 300 m without a single coin', 300, (t) => t.poor),
  g('slide100', 'Slide 100 times (all runs)', 100, (_, l) => l.slides),
  g('score50', 'Score 50,000', 50000, (t) => t.score),
  g('zoom3', 'Go ZOOMIES 3 times in one run', 3, (t) => t.boosts),
  g('save1', 'Save a friend', 1, (_, l) => l.saves),
  g('gate3', 'Pass 3 shrines in one run', 3, (t) => t.gates),
  g('c400', 'Grab 400 coins in one run', 400, (t) => t.coins),
  g('shove25', 'Shove friends 25 times (sorry)', 25, (_, l) => l.shoves),
  g('clean1500', 'Run 1,500 m without tripping', 1500, (t) => t.clean),
  g('pass10', 'Pass the hot idol 10 times in one run', 10, (t) => t.passes),
  g('m2500', 'Run 2,500 m: all five places', 2500, (t) => t.metres),
  g('coin5000', 'Grab 5,000 coins (all runs)', 5000, (_, l) => l.coins),
  g('score500', 'Score 500,000', 500000, (t) => t.score),
  g('m5000', 'Run 5,000 m', 5000, (t) => t.metres),
];

export const multFor = (done: number) => 10 + done;
/** The three you're working on. */
export const current = (done: string[]) => GOALS.filter((q) => !done.includes(q.id)).slice(0, 3);
/** Any you've just finished. */
export const finished = (done: string[], t: Tally, l: Life) => current(done).filter((q) => q.at(t, l) >= 1);
