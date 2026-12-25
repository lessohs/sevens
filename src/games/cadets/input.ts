// Hands to craft: keyboard, mouse, controller and touch all end up as the same few numbers. Presses are remembered
// until the simulation has seen them, so a quick tap between two steps is never lost.

import { BTN } from '../../client/pad.ts';
import type { GameApi } from '../types.ts';
import { clamp } from './core/math.ts';
import { type Input, newInput, type Run, TEMPO } from './core/run.ts';
import type { Settings } from './core/save.ts';

export type Device = 'keys' | 'pad' | 'touch';
export type Act = 'steer' | 'hop' | 'dive' | 'fire' | 'parry' | 'boost' | 'brake' | 'roll' | 'over' | 'streak';

/** What to print on a prompt for each device. */
export const GLYPH: Record<Device, Record<Act, string>> = {
  keys: { steer: 'A  D', hop: 'W', dive: 'S', fire: 'SPACE', parry: 'F', boost: 'SHIFT', brake: 'C', roll: 'Q  E', over: 'X', streak: 'Z' },
  pad: { steer: 'L STICK', hop: 'A', dive: 'B', fire: 'RT', parry: 'X', boost: 'RB', brake: 'LT', roll: 'LB', over: 'Y', streak: 'R STICK' },
  touch: { steer: 'DRAG', hop: 'SWIPE UP', dive: 'SWIPE DOWN', fire: 'AUTO', parry: 'BUBBLE', boost: 'BOOST', brake: 'BRAKE', roll: 'ROLL', over: 'OVERDRIVE', streak: 'TAP IT' },
};

// Never Ctrl: held with W it closes the tab, and no page can stop that.
const KEYS: Record<string, Act | 'left' | 'right'> = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'hop', ArrowUp: 'hop', KeyS: 'dive', ArrowDown: 'dive',
  Space: 'fire', KeyF: 'parry', KeyG: 'parry', ShiftLeft: 'boost', ShiftRight: 'boost', KeyC: 'brake', KeyX: 'over', Enter: 'over', KeyZ: 'streak', KeyV: 'streak',
};

/** Touch: how far a finger moves the craft, and how far counts as a swipe. */
const TOUCH = { reach: 0.52, swipe: 34, dive: 0.42 } as const;

export class Controls {
  readonly out = newInput();
  device: Device;
  private held = new Set<string>();
  private edge = { hop: false, parry: false, over: false, streak: false, roll: 0 };
  private btn = { boost: false, brake: false, fire: false };
  private finger = -1;
  private fx = 0;
  private fy = 0;
  private base = 0;
  private goal = 0;
  private steering = false;
  private diveT = 0;
  private diveHeld = false;
  private lastTap: [string, number] = ['', 0];
  private mx = 0;
  private my = 0;
  private mdown = false;
  private steerK = 0;
  private offs: (() => void)[] = [];
  /** Set by the game: pause pressed on any device. */
  onPause: () => void = () => {};
  onRestart: () => void = () => {};
  on = false;
  onDevice: (d: Device) => void = () => {};

  constructor(private root: HTMLElement, private api: GameApi, private settings: Settings, touch: boolean) {
    this.device = touch ? 'touch' : 'keys';
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      addEventListener(t, f, o);
      this.offs.push(() => removeEventListener(t, f, o));
    };
    on('keydown', (e) => {
      if (!this.on || e.metaKey || e.altKey) return;
      if (e.code === 'KeyP') return this.onPause();
      if (e.code === 'KeyR') return void (!e.repeat && this.onRestart());
      const a = KEYS[e.code];
      if (a || e.code === 'KeyQ' || e.code === 'KeyE') e.preventDefault();
      this.use('keys');
      if (e.repeat) return;
      this.held.add(e.code);
      if (e.code === 'KeyQ') this.edge.roll = -1;
      if (e.code === 'KeyE') this.edge.roll = 1;
      if (a === 'hop') this.edge.hop = true;
      if (a === 'parry') this.edge.parry = true;
      if (a === 'over') this.edge.over = true;
      if (a === 'streak') this.edge.streak = true;
      if (a === 'left' || a === 'right') {
        // Two quick taps the same way roll that way too.
        const now = performance.now();
        if (this.lastTap[0] === a && now - this.lastTap[1] < 230) this.edge.roll = a === 'left' ? -1 : 1;
        this.lastTap = [a, now];
      }
    });
    on('keyup', (e) => void this.held.delete(e.code));
    on('blur', () => this.release());
    on('mousemove', (e) => {
      if (!this.on || !this.settings.mouse) return;
      const r = this.root.getBoundingClientRect();
      this.mx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
      this.my = clamp(1 - ((e.clientY - r.top) / r.height) * 2, -1, 1);
    });
    on('mousedown', (e) => {
      if (!this.on || !this.settings.mouse || (e.target as Element).closest?.('button')) return;
      if (e.button === 0) this.mdown = true;
      if (e.button === 2) this.edge.parry = true;
    });
    on('mouseup', () => (this.mdown = false));
    on('contextmenu', (e) => {
      if (this.on) e.preventDefault();
    });
    // Touch: anywhere that isn't a button steers.
    const down = (e: PointerEvent) => {
      if (!this.on || e.pointerType !== 'touch') return;
      this.use('touch');
      if (this.finger >= 0 || (e.target as Element).closest('button')) return;
      this.finger = e.pointerId;
      this.fx = e.clientX;
      this.fy = e.clientY;
      this.base = NaN;
      this.steering = true;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== this.finger) return;
      const w = Math.min(this.root.clientWidth, 620);
      if (!Number.isNaN(this.base)) this.goal = clamp(this.base + ((e.clientX - this.fx) / (w * TOUCH.reach)) * 28, -22, 22);
      const dy = e.clientY - this.fy;
      if (dy < -TOUCH.swipe) {
        this.edge.hop = true;
        this.diveHeld = false;
        this.fy = e.clientY;
      } else if (dy > TOUCH.swipe) {
        this.diveHeld = true;
        this.diveT = TOUCH.dive;
        this.fy = e.clientY;
      }
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.finger) return;
      this.finger = -1;
      this.steering = false;
      this.diveHeld = false;
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    this.offs.push(() => {
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', up);
    });
  }

  private use(d: Device) {
    if (this.device === d) return;
    this.device = d;
    this.onDevice(d);
  }
  /** The on-screen buttons. */
  press(a: Act, down: boolean) {
    this.use('touch');
    if (a === 'boost') this.btn.boost = down;
    else if (a === 'brake') this.btn.brake = down;
    else if (a === 'fire') this.btn.fire = down;
    else if (!down) return;
    else if (a === 'parry') this.edge.parry = true;
    else if (a === 'over') this.edge.over = true;
    else if (a === 'streak') this.edge.streak = true;
    else if (a === 'roll') this.edge.roll = this.out.steer < -0.1 ? -1 : 1;
    else if (a === 'hop') this.edge.hop = true;
  }
  release() {
    this.held.clear();
    this.btn.boost = this.btn.brake = this.btn.fire = false;
    this.mdown = false;
    this.finger = -1;
    this.steering = this.diveHeld = false;
    this.edge = { hop: false, parry: false, over: false, streak: false, roll: 0 };
  }
  private any(a: string): boolean {
    for (const k of this.held) if (KEYS[k] === a) return true;
    return false;
  }

  /** Once a frame, before the simulation steps. */
  read(run: Run, dt: number): Input {
    const o = this.out;
    const e = this.edge;
    // Keys ease in a hair, so a tap is a nudge and a hold is a full turn.
    const k = (this.any('right') ? 1 : 0) - (this.any('left') ? 1 : 0);
    const up = k === 0 || k * this.steerK < 0 ? 16 : 9;
    this.steerK += clamp(k - this.steerK, -up * dt, up * dt);
    let steer = this.steerK;
    let aimX = 0;
    let aimY = 0;
    o.up = this.any('hop');
    o.dive = this.any('dive');
    // Left to itself it only fires at something: missiles run out.
    o.fire = this.any('fire') || this.mdown || this.btn.fire || (this.settings.autofire && run.target !== 0);
    o.boost = this.any('boost') || this.btn.boost;
    o.brake = this.any('brake') || this.btn.brake;
    if (this.settings.mouse && this.device === 'keys') {
      aimX = this.mx * 46;
      aimY = this.my * 26 + 2;
    }
    const pad = this.api.readPad();
    if (pad) {
      if (Math.abs(pad.lx) > 0.05 || pad.pressed.some(Boolean)) this.use('pad');
      if (Math.abs(pad.lx) > 0.02) steer = Math.sign(pad.lx) * Math.pow(Math.abs(pad.lx), 1.25);
      else if (pad.down[BTN.Left] || pad.down[BTN.Right]) steer = pad.down[BTN.Right] ? 1 : -1;
      if (pad.pressed[BTN.A] || pad.pressed[BTN.Up]) e.hop = true;
      o.up ||= pad.down[BTN.A] || pad.down[BTN.Up];
      o.dive ||= pad.down[BTN.B] || pad.down[BTN.Down] || pad.ly > 0.75;
      o.fire ||= pad.rt > 0.2;
      o.brake ||= pad.lt > 0.25;
      o.boost ||= pad.down[BTN.RB];
      if (pad.pressed[BTN.X]) e.parry = true;
      if (pad.pressed[BTN.Y]) e.over = true;
      if (pad.pressed[BTN.RS]) e.streak = true;
      if (pad.pressed[BTN.LB]) e.roll = steer < -0.1 ? -1 : 1;
      if (pad.pressed[BTN.Menu]) this.onPause();
      if (pad.pressed[BTN.View]) this.onRestart();
      if (Math.abs(pad.rx) + Math.abs(pad.ry) > 0.12) {
        aimX = pad.rx * 34;
        aimY = -pad.ry * 18 + 2;
      }
    }
    if (this.device === 'touch') {
      const flip = run.flip > 0.5 ? -1 : 1;
      if (this.steering) {
        if (Number.isNaN(this.base)) this.base = this.goal = run.x * flip;
        steer = clamp((this.goal - run.x * flip - run.vx * flip * 0.05) / 3.4, -1, 1);
      }
      this.diveT = Math.max(0, this.diveT - dt * TEMPO);
      o.dive ||= this.diveHeld || this.diveT > 0;
    }
    o.steer = clamp(steer, -1, 1);
    o.aimX = aimX;
    o.aimY = aimY;
    o.hop = e.hop;
    o.parry = e.parry;
    o.over = e.over;
    o.streak = e.streak;
    o.roll = e.roll;
    return o;
  }
  /** The simulation has taken a step: presses are spent. */
  spent() {
    const o = this.out;
    o.hop = o.parry = o.over = o.streak = false;
    o.roll = 0;
    const e = this.edge;
    e.hop = e.parry = e.over = e.streak = false;
    e.roll = 0;
  }
  destroy() {
    for (const f of this.offs) f();
  }
}
