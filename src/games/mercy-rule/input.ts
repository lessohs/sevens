// Turns whatever you're playing with (keyboard and mouse, or a controller) into the fight's buttons, and the mouse into looking around.

import { BTN, type Pad } from '../../client/pad.ts';
import { B } from './sim.ts';

export const KEYS: Record<string, number> = {
  KeyW: B.F, KeyS: B.B, KeyA: B.L, KeyD: B.R, ArrowUp: B.F, ArrowDown: B.B, ArrowLeft: B.L, ArrowRight: B.R,
  KeyF: B.kick, KeyE: B.throw, KeyQ: B.dash, ShiftLeft: B.guard, ShiftRight: B.guard, Space: B.jump,
  KeyC: B.duck, KeyR: B.special, KeyX: B.super, Digit1: B.p1, Digit2: B.p2, Digit3: B.p3, Digit4: B.p4,
};
export type Device = 'keys' | 'pad';

/** The four ways to walk, as buttons, for a push of `f` forward and `r` right as seen by someone looking `away` radians to the left of their opponent. */
export function heading(f: number, r: number, away: number): number {
  const l = Math.hypot(f, r);
  if (l < 1e-6) return 0;
  const c = Math.cos(away), s = Math.sin(away), a = (f * c + r * s) / l, b = (r * c - f * s) / l;
  return (a > 0.4 ? B.F : a < -0.4 ? B.B : 0) | (b > 0.4 ? B.R : b < -0.4 ? B.L : 0);
}

export class Input {
  device: Device = 'keys';
  onDevice: ((d: Device) => void) | null = null;
  /** Any key or click at all (sound can only start after one). */
  onAny: (() => void) | null = null;
  /** The mouse moved this many pixels during a fight. */
  onLook: ((dx: number, dy: number) => void) | null = null;
  /** The browser gave the mouse pointer back (Escape, or switching to another window). */
  onFreed: (() => void) | null = null;
  active = false;
  /** Someone has pressed a key here, so there is a keyboard. */
  typed = false;
  private held = new Set<string>();
  private mouse = 0;
  /** Presses shorter than a frame still count. */
  private tapped = 0;
  private off: (() => void)[] = [];
  private retry = 0;

  constructor(private root: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => { window.addEventListener(t, f, o); this.off.push(() => window.removeEventListener(t, f, o)); };
    on('keydown', (e) => {
      this.onAny?.();
      if (e.isTrusted) this.typed = true;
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
      const now = (e.buttons & 1 ? B.light : 0) | (e.buttons & 2 ? B.heavy : 0);
      this.tapped |= now & ~this.mouse; this.mouse = now;
    };
    const down = (e: PointerEvent) => {
      this.onAny?.();
      if (!this.active || e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('button')) return;
      this.use('keys'); e.preventDefault();
      // The click that hands over the mouse isn't a punch.
      if (this.loose) this.grab(); else mouse(e);
    };
    const moved = (e: PointerEvent) => {
      if (this.mouse) mouse(e);
      if (this.active && e.pointerType === 'mouse' && Math.abs(e.movementX) < 600 && Math.abs(e.movementY) < 600) this.onLook?.(e.movementX, e.movementY);
    };
    const up = (e: PointerEvent) => { if (this.mouse) mouse(e); };
    const menu = (e: Event) => { if (this.active) e.preventDefault(); };
    const lock = () => { if (this.active && document.pointerLockElement !== root) this.onFreed?.(); };
    root.addEventListener('pointerdown', down); root.addEventListener('contextmenu', menu); document.addEventListener('pointerlockchange', lock);
    on('pointermove', moved); on('pointerup', up);
    this.off.push(() => { root.removeEventListener('pointerdown', down); root.removeEventListener('contextmenu', menu); document.removeEventListener('pointerlockchange', lock); });
  }

  private use(d: Device) { if (this.device !== d) { this.device = d; this.onDevice?.(d); } }
  clear() { this.held.clear(); this.mouse = this.tapped = 0; }

  /** The mouse is still an ordinary pointer, so it would run into the edge of the screen. */
  get loose() { return !!this.root.requestPointerLock && document.pointerLockElement !== this.root; }
  /** Takes the mouse for looking around. Browsers refuse for a moment after Escape, so it tries once more. */
  grab(again = true) {
    clearTimeout(this.retry);
    if (!this.loose) return;
    const no = () => { if (again) this.retry = window.setTimeout(() => { if (this.active) this.grab(false); }, 1400); };
    try { void Promise.resolve(this.root.requestPointerLock() as unknown).catch(no); } catch { no(); }
  }
  release() { clearTimeout(this.retry); if (document.pointerLockElement === this.root) document.exitPointerLock(); }

  /** The buttons right now, for someone looking `away` radians to the left of their opponent. Call once for each step of the fight. */
  read(pad: Pad | null, away = 0): number {
    let n = this.mouse | this.tapped;
    this.tapped = 0;
    for (const k of this.held) n |= KEYS[k] ?? 0;
    let f = 0, r = 0;
    if (pad) {
      const d = pad.down, was = n, push = Math.hypot(pad.lx, pad.ly) > 0.38;
      n |= (d[BTN.Up] ? B.p1 : 0) | (d[BTN.Right] ? B.p2 : 0) | (d[BTN.Down] ? B.p3 : 0) | (d[BTN.Left] ? B.p4 : 0);
      n |= (d[BTN.X] ? B.light : 0) | (d[BTN.Y] ? B.heavy : 0) | (d[BTN.B] ? B.kick : 0) | (d[BTN.A] ? B.jump : 0) | (d[BTN.LT] || pad.lt > 0.4 ? B.guard : 0) | (d[BTN.LB] ? B.duck : 0) | (d[BTN.RB] ? B.throw : 0) | (d[BTN.RT] || pad.rt > 0.4 ? B.special : 0) | (d[BTN.LS] ? B.dash : 0) | (d[BTN.RS] ? B.super : 0);
      if (push) { f = -pad.ly; r = pad.lx; }
      if (n !== was || push) this.use('pad');
    }
    f += (n & B.F ? 1 : 0) - (n & B.B ? 1 : 0); r += (n & B.R ? 1 : 0) - (n & B.L ? 1 : 0);
    return (n & ~(B.F | B.B | B.L | B.R)) | heading(f, r, away);
  }

  dispose() { this.release(); this.off.forEach((f) => f()); }
}
