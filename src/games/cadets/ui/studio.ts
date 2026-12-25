// The bar along the bottom of a replay, and photo mode's few controls. Both get out of the way when you stop touching them.

import { fmtTime } from '../core/math.ts';
import { DT } from '../core/run.ts';
import type { Replayer } from '../replayer.ts';
import { btn, el, say, svg } from './dom.ts';

const HIDE = 2.6;
const PLAY = 'M6 3l15 9-15 9z';
const PAUSE = 'M6 4h4v16H6zm8 0h4v16h-4z';
const pic = (d: string) => svg('0 0 24 24', 'cx-i', [['path', { d }]]) as unknown as Node;

export class ReplayBar {
  readonly root = el('div', 'cx-rep');
  private bar = el('div', 'cx-rbar');
  private range = el('input');
  private time = el('b', 'cx-rtime');
  private label = el('div', 'cx-rlabel');
  private toggle: HTMLButtonElement;
  private cam: HTMLButtonElement;
  private quiet = 0;
  private was = '';
  private span = 1;

  constructor(private r: Replayer, act: { back(): void; photo(): void }) {
    const { tape, cut } = r;
    this.span = Math.max(1, tape.steps - tape.from);
    this.toggle = btn('cx-rb', '', () => r.play(!r.playing), pic(PAUSE));
    this.toggle.dataset.autofocus = '';
    this.toggle.setAttribute('aria-label', 'Play or pause');
    const prev = btn('cx-rb', '', () => r.skip(-1), pic('M20 4v16l-9-8zM10 4v16l-9-8z'));
    const next = btn('cx-rb', '', () => r.skip(1), pic('M4 4v16l9-8zM14 4v16l9-8z'));
    prev.setAttribute('aria-label', 'Previous highlight');
    next.setAttribute('aria-label', 'Next highlight');
    this.cam = btn('cx-rb wide', 'DIRECTOR', () => this.view());
    this.range.type = 'range';
    this.range.min = '0';
    this.range.max = '1000';
    this.range.setAttribute('aria-label', 'Where in the run');
    this.range.addEventListener('input', () => r.seek(tape.from + (Number(this.range.value) / 1000) * this.span));
    const marks = el('div', 'cx-rmk');
    for (const m of cut.marks) {
      const i = el('i', m.kind);
      i.style.left = `${((m.k - tape.from) / this.span) * 100}%`;
      marks.append(i);
    }
    this.bar.append(
      el('div', 'cx-rline', '', marks, this.range),
      el('div', 'cx-rrow', '', prev, this.toggle, next, this.time, this.cam, btn('cx-rb wide', 'PHOTO', act.photo), btn('cx-rb wide', 'DONE', act.back)));
    this.root.append(this.label, this.bar);
    for (const k of ['pointermove', 'pointerdown', 'focusin'] as const) this.root.addEventListener(k, () => this.wake());
  }
  /** The director's cameras, or your own seat. */
  view() {
    this.r.auto = !this.r.auto;
    this.cam.firstElementChild!.textContent = this.r.auto ? 'DIRECTOR' : 'CHASE';
  }
  wake() {
    this.quiet = 0;
  }
  tick(dt: number) {
    const { r } = this;
    this.quiet = r.playing ? this.quiet + dt : 0;
    this.root.classList.toggle('idle', this.quiet > HIDE);
    const u = (r.at - r.tape.from) / this.span;
    if (document.activeElement !== this.range || r.playing) this.range.value = String(Math.round(u * 1000));
    say(this.time, fmtTime(Math.max(0, (r.at - r.tape.from) * DT)));
    const d = r.playing ? PAUSE : PLAY;
    if (d !== this.was) {
      this.was = d;
      this.toggle.replaceChildren(pic(d));
    }
    const n = r.auto ? r.shot?.note : null;
    say(this.label, n?.label ?? '');
    this.label.classList.toggle('on', !!n?.label);
  }
}
