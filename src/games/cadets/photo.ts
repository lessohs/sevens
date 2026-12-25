// Photo mode: the moment stops and the camera is yours. Works from the pause menu and from a replay. Keys, mouse,
// controller and fingers all fly the same camera; a small panel sets the lens, the blur and the look, and saves the picture.

import * as THREE from 'three';
import { BTN } from '../../client/pad.ts';
import type { GameApi } from '../types.ts';
import { clamp } from './core/math.ts';
import type { Run } from './core/run.ts';
import type { Grade } from './render/post.ts';
import type { View } from './render/view.ts';
import { btn, el, say } from './ui/dom.ts';

const FLY = { speed: 26, fast: 3, look: 1.7, drag: 0.0042, reach: 90, least: 3.2 } as const;

/** Looks: what each does to the world's own grade. */
const LOOKS: readonly { name: string; f: (g: Grade) => Grade }[] = [
  { name: 'AS IT IS', f: (g) => g },
  { name: 'GOLDEN', f: (g) => ({ ...g, gain: '#ffe9c4', lift: '#1a0c04', sat: g.sat * 1.08, exposure: g.exposure * 1.05, bloom: g.bloom * 1.25 }) },
  { name: 'STEEL', f: (g) => ({ ...g, gain: '#cfe4ff', lift: '#04101e', sat: g.sat * 0.62, contrast: Math.min(1, g.contrast + 0.15) }) },
  { name: 'POSTER', f: (g) => ({ ...g, sat: g.sat * 1.45, contrast: 0.85, bloom: g.bloom * 0.7 }) },
  { name: 'INK', f: (g) => ({ ...g, sat: 0, contrast: 0.8, lift: '#0a0a0e', gain: '#fffaf0' }) },
];

export class Photo {
  readonly root = el('div', 'cx-photo');
  private pos = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private home = new THREE.Vector3();
  private lens = 55;
  private blur = 0;
  private look = 0;
  private held = new Set<string>();
  private pts = new Map<number, { x: number; y: number }>();
  private offs: (() => void)[] = [];
  private v = new THREE.Vector3();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private q = new THREE.Quaternion();
  private level = new THREE.Quaternion();
  private rows: HTMLElement[] = [];
  private vals: HTMLElement[] = [];
  private pick = 0;
  private padHeld = false;
  private msg = el('small', 'cx-pmsg');
  private msgT = 0;
  private hidden = false;
  private busy = false;
  private gone = false;

  constructor(private view: View, private api: GameApi, private touch: boolean, run: Run, private name: string, private back: () => void) {
    // One last arrangement of the scenery with nobody chasing the craft, then everything holds still.
    const cam = view.rig.cam;
    const at = cam.position.clone();
    const way = cam.quaternion.clone();
    view.guide = () => {
      cam.position.copy(at);
      cam.quaternion.copy(way);
      cam.updateMatrixWorld(true);
    };
    view.sync(run, 1e-4);
    view.craft!.root.visible = run.wreckT <= 0 && run.state !== 'dead';
    Object.assign(view.post.feel, { speed: 0, hurt: 0, flash: 0, impact: 0, low: 0, dead: 0, white: 0 });
    this.home.setFromMatrixPosition(view.craft!.root.matrixWorld);
    this.pos.copy(at);
    // Turn in the road's own idea of up, so a photo taken half way round a loop isn't sideways.
    const f = run.track.frame(run.s, { ...FRAME });
    const up = this.v.set(f.ux, f.uy, f.uz).clone();
    const z = new THREE.Vector3(-f.tx, -f.ty, -f.tz);
    this.level.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, z).normalize(), up, z));
    this.e.setFromQuaternion(this.level.clone().invert().multiply(way), 'YXZ');
    this.pitch = clamp(this.e.x, -1.4, 1.4);
    this.yaw = this.e.y;
    this.lens = Math.round(cam.fov);
    this.panel();
    const on = <K extends keyof WindowEventMap>(k: K, g: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      addEventListener(k, g, o);
      this.offs.push(() => removeEventListener(k, g, o));
    };
    on('keyup', (e) => void this.held.delete(e.code));
    on('blur', () => this.held.clear());
    const pad = this.root;
    pad.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('.cx-pp')) return;
      if (this.hidden && this.pts.size === 0) this.hide(false);
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pad.setPointerCapture(e.pointerId);
    });
    pad.addEventListener('pointermove', (e) => this.drag(e));
    for (const k of ['pointerup', 'pointercancel'] as const) pad.addEventListener(k, (e) => this.pts.delete(e.pointerId));
    pad.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.set(0, this.lens + Math.sign(e.deltaY) * 3);
    }, { passive: false });
    this.api.setMenuNav(false);
    this.api.readPad();
  }

  private panel() {
    const box = el('div', 'cx-pp');
    const slide = (i: number, name: string, min: number, max: number, step: number, v: number) => {
      const r = el('input');
      r.type = 'range';
      r.min = String(min);
      r.max = String(max);
      r.step = String(step);
      r.value = String(v);
      r.setAttribute('aria-label', name);
      r.addEventListener('input', () => this.set(i, Number(r.value)));
      const val = el('b');
      this.vals[i] = val;
      this.rows[i] = el('label', 'cx-prow', '', el('span', '', name), r, val);
      return this.rows[i];
    };
    const look = btn('cx-prow', '', () => this.set(2, this.look + 1), el('span', '', 'LOOK'), (this.vals[2] = el('b')));
    this.rows[2] = look;
    this.rows[3] = btn('cx-nb', 'SAVE PICTURE', () => void this.save());
    this.rows[4] = btn('cx-nb', 'HIDE THIS', () => this.hide(true));
    this.rows[5] = btn('cx-nb', 'BACK', () => this.back());
    box.append(slide(0, 'LENS', 14, 100, 1, this.lens), slide(1, 'BLUR', 0, 100, 5, 0), look, this.rows[3], el('div', 'cx-half', '', this.rows[4], this.rows[5]), this.msg);
    this.root.append(box);
    this.set(0, this.lens);
    this.set(1, 0);
    this.set(2, 0);
    this.hint();
  }
  private hint() {
    this.tell(this.touch ? 'Drag to look. Two fingers to move, pinch to go nearer.' : 'Drag to look, W A S D to move, Q E down and up. Shift is faster. H hides this.', 9);
  }
  private tell(t: string, secs = 4) {
    say(this.msg, t);
    this.msgT = secs;
  }
  private set(i: number, v: number) {
    if (i === 0) this.lens = clamp(v, 14, 100);
    else if (i === 1) this.blur = clamp(v, 0, 100);
    else {
      this.look = (v + LOOKS.length) % LOOKS.length;
      this.view.post.setGrade(LOOKS[this.look].f(this.view.stage!.world.mood.grade));
    }
    say(this.vals[i], i === 0 ? String(Math.round(this.lens)) : i === 1 ? (this.blur ? String(this.blur) : 'OFF') : LOOKS[this.look].name);
    const r = this.rows[i].querySelector('input');
    if (r) r.value = String(i === 0 ? this.lens : this.blur);
  }
  hide(on: boolean) {
    this.hidden = on;
    this.root.classList.toggle('bare', on);
  }

  /** Every key while it's open comes here first. True if it was ours. */
  key(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === 'Escape') {
      if (this.hidden) this.hide(false);
      else this.back();
      return true;
    }
    if (e.code === 'KeyH') return this.hide(!this.hidden), true;
    if (/^(Key[WASDQE]|Shift(Left|Right))$/.test(e.code)) return this.held.add(e.code), true;
    const typing = document.activeElement instanceof HTMLInputElement;
    if (/^Arrow/.test(e.code) && !(typing && /Left|Right/.test(e.code))) return this.held.add(e.code), true;
    return false;
  }
  private drag(e: PointerEvent) {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    const k = FLY.drag * (this.lens / 60);
    if (this.pts.size === 1) this.turn(dx * k, dy * k);
    else {
      const o = [...this.pts.entries()].find(([id]) => id !== e.pointerId)![1];
      const was = Math.hypot(p.x - o.x, p.y - o.y);
      const is = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      this.move(-dx * 0.012, dy * 0.012, (was - is) * 0.05);
    }
    p.x = e.clientX;
    p.y = e.clientY;
  }
  private turn(x: number, y: number) {
    this.yaw += x;
    this.pitch = clamp(this.pitch + y, -1.5, 1.5);
  }
  private aim() {
    this.q.copy(this.level).multiply(new THREE.Quaternion().setFromEuler(this.e.set(this.pitch, this.yaw, this.roll, 'YXZ')));
  }
  /** Right, up and back, in the camera's own terms, on a lead tied to the craft. */
  private move(x: number, y: number, z: number) {
    this.aim();
    this.pos.add(this.v.set(x, y, z).applyQuaternion(this.q));
    const d = this.v.copy(this.pos).sub(this.home);
    const l = d.length();
    if (l > FLY.reach || l < FLY.least) this.pos.copy(this.home).addScaledVector(d.normalize(), clamp(l, FLY.least, FLY.reach));
  }

  private pad(dt: number) {
    const p = this.api.readPad();
    if (!p) return;
    const sp = FLY.speed * dt;
    this.move(p.lx * sp, (p.rt - p.lt) * sp, p.ly * sp);
    this.turn(-p.rx * FLY.look * dt * (this.lens / 60), -p.ry * FLY.look * dt * (this.lens / 60));
    const step = (p.pressed[BTN.Down] ? 1 : 0) - (p.pressed[BTN.Up] ? 1 : 0);
    if (step) {
      this.pick = (this.pick + step + this.rows.length) % this.rows.length;
      this.padHeld = true;
    }
    if (this.padHeld) this.rows.forEach((r, i) => r.classList.toggle('sel', i === this.pick));
    const lr = (p.down[BTN.Right] ? 1 : 0) - (p.down[BTN.Left] ? 1 : 0);
    if (lr && this.pick === 0) this.set(0, this.lens + lr * 40 * dt);
    if (lr && this.pick === 1) this.set(1, Math.round((this.blur + lr * 90 * dt) * 10) / 10);
    if (this.pick === 2 && (p.pressed[BTN.Right] || p.pressed[BTN.Left])) this.set(2, this.look + lr);
    if (p.pressed[BTN.Y]) this.hide(!this.hidden);
    if (p.pressed[BTN.X]) void this.save();
    if (p.pressed[BTN.A]) {
      if (this.hidden) this.hide(false);
      else if (this.pick === 2) this.set(2, this.look + 1);
      else if (this.pick > 2) (this.rows[this.pick] as HTMLButtonElement).click();
    }
    if (p.pressed[BTN.B]) {
      if (this.hidden) this.hide(false);
      else this.back();
    }
  }

  frame(dt: number) {
    if (this.gone || this.busy) return;
    const h = this.held;
    const on = (k: string) => (h.has(k) ? 1 : 0);
    const sp = FLY.speed * dt * (h.has('ShiftLeft') || h.has('ShiftRight') ? FLY.fast : 1);
    this.move((on('KeyD') - on('KeyA')) * sp, (on('KeyE') - on('KeyQ')) * sp, (on('KeyS') - on('KeyW')) * sp);
    this.turn((on('ArrowLeft') - on('ArrowRight')) * FLY.look * dt * (this.lens / 60), (on('ArrowUp') - on('ArrowDown')) * FLY.look * dt * (this.lens / 60));
    this.pad(dt);
    if (this.gone) return;
    if (this.msgT > 0 && (this.msgT -= dt) <= 0) say(this.msg, '');
    this.draw();
  }
  private draw() {
    const cam = this.view.rig.cam;
    this.aim();
    cam.position.copy(this.pos);
    cam.quaternion.copy(this.q);
    cam.fov = this.lens;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    // In focus: the craft. Everything nearer or further goes soft.
    this.view.post.dof.set(this.pos.distanceTo(this.home), this.blur / 100);
    this.view.post.cut();
    this.view.render(1 / 60);
  }

  /** Draws one frame as sharp as the machine will go, and hands it over whichever way this browser allows. */
  private async save() {
    if (this.busy) return;
    this.busy = true;
    const v = this.view;
    const was = v.res;
    let blob: Blob | null = null;
    try {
      v.setRes(Math.max(1, was));
      this.draw();
      // Read it in the same breath as drawing it: the browser throws the picture away afterwards.
      blob = await new Promise<Blob | null>((r) => v.renderer.domElement.toBlob(r, 'image/png'));
    } catch {
      blob = null;
    }
    if (this.gone) return;
    v.setRes(was);
    this.busy = false;
    if (!blob) return this.tell('This browser won’t give up the picture. Hide the panel and take a screenshot.', 7);
    const file = new File([blob], `cadets-${this.name}.png`, { type: 'image/png' });
    if (this.touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return this.tell('Done.');
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = el('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    this.tell('Saved to your downloads.');
  }

  /** Puts everything back the way it was found. */
  close() {
    this.gone = true;
    for (const f of this.offs) f();
    this.root.remove();
    this.view.post.dof.set(0, 0);
    if (this.view.stage) this.view.post.setGrade(this.view.stage.world.mood.grade);
    this.view.guide = null;
    this.view.post.cut();
    this.api.readPad();
    this.api.setMenuNav(true);
  }
}
const FRAME = { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: -1, ux: 0, uy: 1, uz: 0, rx: 1, ry: 0, rz: 0, half: 16 };
