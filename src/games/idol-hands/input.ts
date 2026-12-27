// Exactly these controls: W A S D, Shift, E, Q, F and both mouse buttons, plus moving the mouse. Presses are remembered
// until somebody asks for them.

const KEYS: Record<string, string> = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', ShiftLeft: 'shift', ShiftRight: 'shift', KeyE: 'e', KeyQ: 'q', KeyF: 'f' };

export class Input {
  private held = new Set<string>();
  private down = new Set<string>();
  private dx = 0;
  /** While you're playing, the keys belong to the game. */
  active = false;
  /** Lock the mouse pointer when the picture is clicked (running, not in camp). */
  wantLock = false;
  onUnlock: (() => void) | null = null;
  onAny: (() => void) | null = null;
  private off: (() => void)[] = [];

  constructor(private el: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      window.addEventListener(t, f, o);
      this.off.push(() => window.removeEventListener(t, f, o));
    };
    on('keydown', (e) => {
      this.onAny?.();
      const k = KEYS[e.code];
      if (!k || !this.active || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      if (!e.repeat) this.press(k);
    });
    on('keyup', (e) => {
      const k = KEYS[e.code];
      if (k) this.held.delete(k);
    });
    on('blur', () => this.held.clear());
    on('mousemove', (e) => {
      // Some browsers report one enormous jump as the pointer locks.
      if (this.locked && Math.abs(e.movementX) < 400) this.dx += e.movementX;
    });
    on('mouseup', (e) => this.held.delete('m' + (e.button === 2 ? 2 : 1)));
    const press = (e: MouseEvent) => {
      this.onAny?.();
      if (!this.active || (e.button !== 0 && e.button !== 2)) return;
      e.preventDefault();
      if (this.wantLock && !this.locked) {
        this.lock();
        return;
      }
      this.press('m' + (e.button === 2 ? 2 : 1));
    };
    el.addEventListener('mousedown', press);
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('contextmenu', menu);
    const change = () => {
      if (!this.locked) this.onUnlock?.();
    };
    document.addEventListener('pointerlockchange', change);
    this.off.push(() => {
      el.removeEventListener('mousedown', press);
      el.removeEventListener('contextmenu', menu);
      document.removeEventListener('pointerlockchange', change);
    });
  }

  private press(k: string) {
    this.held.add(k);
    this.down.add(k);
  }
  get locked() {
    return document.pointerLockElement === this.el;
  }
  lock() {
    // It can be refused (too soon after Esc, or a browser without it): A and D still steer.
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      // fine
    }
  }
  unlock() {
    if (this.locked) document.exitPointerLock();
  }
  is(k: string) {
    return this.held.has(k);
  }
  /** Pressed since you last asked? */
  hit(k: string) {
    return this.down.delete(k);
  }
  move() {
    const d = this.dx;
    this.dx = 0;
    return d;
  }
  clear() {
    this.down.clear();
    this.held.clear();
    this.dx = 0;
  }
  dispose() {
    this.unlock();
    this.off.forEach((f) => f());
  }
}
