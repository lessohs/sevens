// The simulation ticks 120 times a second; screens don't. Drawn as it stands, a frame gets two ticks, then three, then
// one, and at two hundred metres a second that's a shudder (worst in slow motion, or on a fast screen, where whole frames
// go by without a tick). So everything that moves is drawn part way to its next tick, then put back exactly as it was.

import type { Run } from './run.ts';

type Moves = Record<string, number>;
type Each = (o: Moves, k: string, most: number) => void;
const CLOCKS = ['time', 'clock', 'introT', 'endT', 'rollT'] as const;

export class Glide {
  /** Each number a tick ago (NaN: there was nothing there), and what it really is while leaned. */
  private was = new Float64Array(1024).fill(NaN);
  private real = new Float64Array(1024);
  private i = 0;
  private f = 0;

  /** Just before every tick. */
  before(run: Run) {
    this.each(run, this.note);
  }
  /** Draws `run` `f` of the way (0..1) to its next tick. */
  draw(run: Run, f: number, paint: () => void) {
    this.f = f;
    this.each(run, this.lean);
    try {
      paint();
    } finally {
      this.each(run, this.back);
    }
  }
  /** Something else entirely is on screen: nothing to carry on from. */
  reset() {
    this.was.fill(NaN);
  }

  private note = (o: Moves, k: string) => {
    this.was[this.i++] = o[k];
  };
  /** Further than `most` in a tick isn't movement, it's being put somewhere else. */
  private lean = (o: Moves, k: string, most: number) => {
    const at = o[k];
    const d = at - this.was[this.i];
    this.real[this.i++] = at;
    if (Math.abs(d) < most) o[k] = at + d * this.f;
  };
  private back = (o: Moves, k: string) => {
    o[k] = this.real[this.i++];
  };

  /** One thing that moves: along the road, across it and up. */
  private spot(o: object, live: boolean, along: string, far: number, f: Each) {
    const at = this.i;
    if (live) {
      f(o as Moves, along, far);
      f(o as Moves, 'x', 2);
      f(o as Moves, 'y', 2);
    } else if (f === this.note) this.was.fill(NaN, at, at + 3);
    this.i = at + 3;
  }
  /** Everything that moves, always in the same order and the same place in the lists. */
  private each(run: Run, f: Each) {
    this.i = 0;
    const r = run as unknown as Moves;
    this.spot(run, true, 's', 6, f);
    f(r, 'bank', 0.3);
    f(r, 'flip', 0.1);
    f(r, 'wave', 12);
    for (const k of CLOCKS) f(r, k, 0.02);
    const sc = this.i;
    if (run.scene) f(run.scene as unknown as Moves, 't', 0.02);
    else if (f === this.note) this.was[sc] = NaN;
    this.i = sc + 1;
    if (run.field)
      for (const q of run.field.rivals) {
        this.spot(q, true, 's', 6, f);
        f(q as unknown as Moves, 'bank', 0.3);
        f(q as unknown as Moves, 'spinT', 0.02);
      }
    for (const o of run.foes) this.spot(o, o.alive, 'd', 12, f);
    for (const o of run.bodies) this.spot(o, o.alive, 's', 12, f);
    for (const o of run.bolts) this.spot(o, o.alive, 'd', 16, f);
  }
}
