// Turns whatever you're playing with (keyboard and mouse, a controller, a phone's screen) into the fight's buttons.

import { BTN, type Pad } from '../../client/pad.ts';
import { B } from './sim.ts';

export const KEYS: Record<string, number> = {
  KeyW: B.F, KeyS: B.B, KeyA: B.L, KeyD: B.R, ArrowUp: B.F, ArrowDown: B.B, ArrowLeft: B.L, ArrowRight: B.R,
  KeyJ: B.light, KeyK: B.heavy, KeyF: B.kick, KeyL: B.kick, KeyE: B.throw, KeyU: B.throw, KeyQ: B.guard, ShiftLeft: B.guard, ShiftRight: B.guard, KeyI: B.guard,
  KeyR: B.special, KeyO: B.special, KeyX: B.super, KeyP: B.super, KeyC: B.duck, KeyZ: B.duck, Space: B.dash,
};
export type Device = 'keys' | 'pad' | 'touch';

export class Input {
  device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  onDevice: ((d: Device) => void) | null = null;
  /** Any key or click at all (sound can only start after one). */
  onAny: (() => void) | null = null;
  active = false;
  private held = new Set<string>();
  private mouse = 0;
  private touch = 0;
  private stick = { id: -1, x: 0, y: 0, ox: 0, oy: 0 };
  /** Presses shorter than a frame still count. */
  private tapped = 0;
  private off: (() => void)[] = [];
  private flick = false;

  constructor(root: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => { window.addEventListener(t, f, o); this.off.push(() => window.removeEventListener(t, f, o)); };
    on('keydown', (e) => {
      this.onAny?.();
      const b = KEYS[e.code];
      if (!this.active || b === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      this.use('keys');
      if (!e.repeat) { this.held.add(e.code); this.tapped |= b; }
    });
    on('keyup', (e) => { this.held.delete(e.code); });
    on('blur', () => this.clear());
    // Only the first mouse button down and the last one up get events of their own; the ones between arrive as moves. So look at what's held each time.
    const mouse = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const now = (e.buttons & 1 ? B.light : 0) | (e.buttons & 2 ? B.heavy : 0) | (e.buttons & 4 ? B.kick : 0);
      this.tapped |= now & ~this.mouse; this.mouse = now;
    };
    const down = (e: PointerEvent) => {
      this.onAny?.();
      if (!this.active || e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('button')) return;
      this.use('keys'); mouse(e); e.preventDefault();
    };
    const held = (e: PointerEvent) => { if (this.mouse) mouse(e); };
    const menu = (e: Event) => { if (this.active) e.preventDefault(); };
    root.addEventListener('pointerdown', down); root.addEventListener('contextmenu', menu);
    on('pointermove', held); on('pointerup', held);
    this.off.push(() => { root.removeEventListener('pointerdown', down); root.removeEventListener('contextmenu', menu); });
  }

  private use(d: Device) { if (this.device !== d) { this.device = d; this.onDevice?.(d); } }
  clear() { this.held.clear(); this.mouse = this.touch = this.tapped = 0; this.stick.id = -1; this.stick.x = this.stick.y = 0; }

  /** Sets up the on-screen stick and buttons: `[data-b]` elements press those buttons, `.mr-stick` moves. */
  bindTouch(pad: HTMLElement) {
    const stick = pad.querySelector<HTMLElement>('.mr-stick')!, knob = pad.querySelector<HTMLElement>('.mr-knob')!, st = this.stick;
    const set = (x: number, y: number) => { const l = Math.hypot(x, y), k = l > 48 ? 48 / l : 1; st.x = (x * k) / 48; st.y = (y * k) / 48; knob.style.transform = `translate(${x * k}px, ${y * k}px)`; };
    let lastTap = 0;
    stick.addEventListener('pointerdown', (e) => {
      this.onAny?.(); this.use('touch'); stick.setPointerCapture(e.pointerId);
      const r = stick.getBoundingClientRect();
      st.id = e.pointerId; st.ox = r.left + r.width / 2; st.oy = r.top + r.height / 2;
      set(e.clientX - st.ox, e.clientY - st.oy);
      if (e.timeStamp - lastTap < 280) this.tapped |= B.dash;
      lastTap = e.timeStamp;
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === st.id) set(e.clientX - st.ox, e.clientY - st.oy); });
    const end = (e: PointerEvent) => { if (e.pointerId === st.id) { st.id = -1; set(0, 0); } };
    stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    for (const b of pad.querySelectorAll<HTMLElement>('[data-b]')) {
      const bit = +b.dataset.b!;
      b.addEventListener('pointerdown', (e) => { this.onAny?.(); this.use('touch'); b.setPointerCapture(e.pointerId); this.touch |= bit; this.tapped |= bit; b.classList.add('on'); e.preventDefault(); });
      const up = () => { this.touch &= ~bit; b.classList.remove('on'); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    }
  }

  /** The buttons right now. Call once for each step of the fight. */
  read(pad: Pad | null): number {
    let n = this.mouse | this.touch | this.tapped;
    this.tapped = 0;
    for (const k of this.held) n |= KEYS[k] ?? 0;
    const dir = (x: number, y: number, dead = 0.38) => { const l = Math.hypot(x, y); if (l < dead) return 0; const cx = x / l, cy = y / l; return (cy < -0.42 ? B.F : 0) | (cy > 0.42 ? B.B : 0) | (cx < -0.42 ? B.L : 0) | (cx > 0.42 ? B.R : 0); };
    n |= dir(this.stick.x, this.stick.y);
    if (pad) {
      const d = pad.down, was = n;
      n |= dir(pad.lx, pad.ly) | (d[BTN.Up] ? B.F : 0) | (d[BTN.Down] ? B.B : 0) | (d[BTN.Left] ? B.L : 0) | (d[BTN.Right] ? B.R : 0);
      n |= (d[BTN.X] ? B.light : 0) | (d[BTN.Y] ? B.heavy : 0) | (d[BTN.A] ? B.kick : 0) | (d[BTN.B] ? B.throw : 0) | (d[BTN.LT] || pad.lt > 0.4 ? B.guard : 0) | (d[BTN.LB] ? B.duck : 0) | (d[BTN.RB] ? B.special : 0) | (d[BTN.RT] || pad.rt > 0.4 ? B.super : 0) | (d[BTN.LS] || d[BTN.RS] ? B.dash : 0);
      // Flick the right stick to dash that way.
      const fl = Math.hypot(pad.rx, pad.ry) > 0.7;
      if (fl && !this.flick) n = (n & ~15) | dir(pad.rx, pad.ry) | B.dash;
      this.flick = fl;
      if (n !== was) this.use('pad');
    }
    if ((n & (B.F | B.B)) === (B.F | B.B)) n &= ~(B.F | B.B);
    if ((n & (B.L | B.R)) === (B.L | B.R)) n &= ~(B.L | B.R);
    return n;
  }

  dispose() { this.off.forEach((f) => f()); }
}
