// Mouse, W A S D, E, Q, F, V, Shift. That's all of it.

import type { Controls, Look } from './flight.ts';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'KeyV', 'ShiftLeft', 'ShiftRight']);

export class Input {
  readonly down = new Set<string>();
  /** The mouse belongs to the game (the pointer is hidden and can't leave the window). */
  locked = false;
  fire = false;
  zoom = false;
  cockpit = false;
  /** Looking behind (V held). */
  back = false;
  sens = 1;
  /** Mouse movement since last asked, in pixels. */
  private dx = 0;
  private dy = 0;
  private dodge = 0;
  private hook = false;
  /** How much longer to keep Q or E down before flares go out with the roll (0: they have). */
  private holdFor = 0;
  private tapped = false;
  private vAt = 0;
  private off: (() => void)[] = [];

  constructor(private el: HTMLElement, private onLock: (locked: boolean) => void) {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K | 'pointerlockchange' | 'pointerlockerror', f: (e: never) => void) => {
      t.addEventListener(k, f as EventListener);
      this.off.push(() => t.removeEventListener(k, f as EventListener));
    };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (!KEYS.has(e.code) || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
      if (this.locked) e.preventDefault();
      if (e.repeat || this.down.has(e.code)) return;
      this.down.add(e.code);
      if (e.code === 'KeyE' || e.code === 'KeyQ') {
        this.dodge = e.code === 'KeyE' ? 1 : -1;
        this.holdFor = 0.17;
      }
      if (e.code === 'KeyF') this.hook = true;
      if (e.code === 'KeyV') this.vAt = e.timeStamp;
    });
    on(window, 'keyup', (e: KeyboardEvent) => {
      this.down.delete(e.code);
      if (e.code === 'KeyV') {
        // A tap changes the view; a hold was a look over the shoulder.
        if (this.locked && e.timeStamp - this.vAt < 220) this.cockpit = !this.cockpit;
        this.back = false;
      }
    });
    on(window, 'blur', () => this.drop());
    on(document, 'pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.drop();
      this.dx = this.dy = 0;
      this.onLock(this.locked);
    });
    on(document, 'pointerlockerror', () => this.onLock(false));
    on(window, 'mousemove', (e: MouseEvent) => {
      if (!this.locked) return;
      // Now and then browsers report one mad jump; nobody moves a mouse that far in one go.
      if (Math.abs(e.movementX) > 500 || Math.abs(e.movementY) > 500) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    on(window, 'mousedown', (e: MouseEvent) => {
      if (!this.locked) return;
      if (e.button === 0) this.fire = this.tapped = true;
      if (e.button === 2) this.zoom = true;
    });
    on(window, 'mouseup', (e: MouseEvent) => {
      if (e.button === 0) this.fire = false;
      if (e.button === 2) this.zoom = false;
    });
    on(this.el, 'contextmenu', (e: MouseEvent) => e.preventDefault());
  }

  private drop() {
    this.down.clear();
    this.fire = this.zoom = this.back = false;
  }

  /** Takes the mouse. Browsers only allow it from a click, and not straight after Esc. */
  async lock() {
    if (this.locked) return;
    try {
      await (this.el.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined);
    } catch {
      try {
        await (this.el.requestPointerLock() as unknown as Promise<void> | undefined);
      } catch {
        this.onLock(false);
      }
    }
  }
  unlock() {
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  /** True once for every click of the left button. */
  click(): boolean {
    const t = this.tapped;
    this.tapped = false;
    return t;
  }

  /** Puts what the pilot is doing into the plane's controls. */
  read(c: Controls, look: Look, dt: number, steer: boolean) {
    const k = this.down, has = (x: string) => (k.has(x) ? 1 : 0);
    if (k.has('KeyV') && performance.now() - this.vAt >= 220) this.back = true;
    // Pixels to radians; finer when aiming down the sight.
    const s = 0.0021 * this.sens * (this.zoom ? 0.45 : 1);
    if (steer) look.move(this.dx * s, this.dy * s);
    this.dx = this.dy = 0;
    look.settle(dt);
    c.aim.copy(look.aim);
    c.up.copy(look.up);
    c.thr = has('KeyW') - has('KeyS');
    c.tip = has('KeyD') - has('KeyA');
    c.boost = !!(has('ShiftLeft') || has('ShiftRight'));
    c.fire = this.fire;
    c.zoom = this.zoom;
    if (this.dodge) c.dodge = this.dodge;
    if (this.hook) c.hook = true;
    // (Counted in short steps, so one slow frame can't turn a tap into a hold.)
    if (!k.has('KeyE') && !k.has('KeyQ')) this.holdFor = 0;
    else if (this.holdFor > 0 && (this.holdFor -= Math.min(dt, 0.04)) <= 0) c.flare = true;
    this.dodge = 0;
    this.hook = false;
  }

  dispose() {
    this.off.forEach((f) => f());
    this.unlock();
  }
}
