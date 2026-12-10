// The pit stop's amusements, played for real in the world rather than on a screen over it.
//
// Golf: stand on the range's mat, look where you want it to go, hold to wind up the swing (the meter fills, then
// falls back if you hold too long) and let go. The ball flies, bounces and rolls over the actual ground (rules.ts
// `ballStep`); how far it went and how close it stopped to a flag is what it pays (`golfPay`).
//
// Fishing: stand at the end of the dock, hold to wind up a cast and let go: the bobber flies out on its line and
// lands on the pond. Wait for it to dunk, strike, then hold to reel against the fish (`fishStep`): the rod bends,
// the line goes taut, too much and it snaps. Land it and you hold it up for everyone to see.

import * as THREE from 'three';
import type { Audio } from './audio.ts';
import type { Frame } from './input.ts';
import type { Minigame } from './minigames.ts';
import { toon } from './models.ts';
import { CAST, FISH, GOLF, ballStep, castFar, fishStep, golfPay, sweep, teeOff, type GolfBall } from './rules.ts';

/** What a pit stop game needs from the session. */
export interface PitCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  ground: (x: number, z: number) => number;
  audio: Audio;
  /** Where you stand (world) and where you're looking (world yaw, pitch). */
  pose: () => { x: number; y: number; z: number; yaw: number; pitch: number };
  /** Tells the host what it paid. */
  report: (v: number) => void;
  /** A big popup in the middle of the screen. */
  pop: (text: string, color: string) => void;
}

/** A little panel along the bottom: the meter and a line of what to do. */
function panel(title: string) {
  const el = document.createElement('div');
  el.className = 'bd-pit';
  const h = document.createElement('b');
  h.textContent = title;
  const bar = document.createElement('div');
  bar.className = 'bd-pit-bar';
  const fill = document.createElement('i');
  bar.append(fill);
  const line = document.createElement('p');
  const out = document.createElement('small');
  out.textContent = 'Esc / Ⓑ: walk away';
  el.append(h, bar, line, out);
  return { el, fill, line, bar };
}

const white = () => toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.25 });

// ---------------------------------------------------------------------------------------------
// Golf

export class RangeGolf implements Minigame {
  el: HTMLElement;
  readonly look = true;
  private fill: HTMLElement;
  private line: HTMLElement;
  private state: 'ready' | 'wind' | 'fly' | 'rest' = 'ready';
  private t = 0;
  private power = 0;
  private ball: GolfBall | null = null;
  private ballMesh: THREE.Mesh;
  private trail: THREE.Line;
  private trailPts: THREE.Vector3[] = [];
  private from = { x: 0, z: 0 };
  private wait = 0;
  private best = 0;
  private wasCharging = false;

  constructor(
    private ctx: PitCtx,
    /** The range: its mat and the way down it, and the flags. */
    private range: { x: number; z: number; h: number },
    private flags: readonly { x: number; z: number; d: number }[],
    /** The club in your hands (the session's viewmodel), swung here. */
    private club: THREE.Object3D,
  ) {
    const p = panel('DRIVING RANGE');
    this.el = p.el;
    this.fill = p.fill;
    this.line = p.line;
    this.line.textContent = 'Look down the range. Hold click / Space / Ⓐ to wind up, let go to swing.';
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), white());
    this.ballMesh.castShadow = true;
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }));
    this.trail.frustumCulled = false;
    ctx.scene.add(this.ballMesh, this.trail);
    this.teeUp();
  }

  /** A fresh ball on the tee, just in front of your feet. */
  private teeUp() {
    const me = this.ctx.pose();
    const f = { x: -Math.sin(this.range.h), z: -Math.cos(this.range.h) };
    this.from = { x: me.x + f.x * 0.9, z: me.z + f.z * 0.9 };
    this.ballMesh.position.set(this.from.x, this.ctx.ground(this.from.x, this.from.z) + 0.12, this.from.z);
    this.ball = null;
    this.trailPts = [];
    this.trail.geometry.setFromPoints([]);
    this.state = 'ready';
  }

  update(dt: number, f: Frame) {
    this.t += dt;
    const club = this.club;
    club.visible = true;
    if (this.state === 'ready' || this.state === 'wind') {
      if (f.charge && !this.wasCharging && this.state === 'ready') {
        this.state = 'wind';
        this.t = 0;
      }
      if (this.state === 'wind') {
        this.power = sweep(this.t, GOLF.charge * 2);
        // The backswing: the club goes up as the meter fills.
        club.rotation.set(0, 0, -0.6 - this.power * 1.8);
        if (!f.charge) this.swing();
      } else club.rotation.set(0, 0, -0.4 + Math.sin(this.t * 2) * 0.05);
    } else {
      // The follow-through.
      club.rotation.z += (1.4 - club.rotation.z) * Math.min(1, dt * 10);
    }
    this.wasCharging = f.charge;
    this.fill.style.width = `${Math.round((this.state === 'wind' ? this.power : this.state === 'ready' ? 0 : this.power) * 100)}%`;
    this.fill.classList.toggle('hot', this.state === 'wind' && this.power > 0.9);
    if (this.state === 'fly' && this.ball) {
      // A few small steps a frame: it's quick off the club.
      for (let k = 0; k < 4; k++) ballStep(this.ball, dt / 4, this.ctx.ground);
      const b = this.ball;
      this.ballMesh.position.set(b.x, b.y + 0.12, b.z);
      if (this.trailPts.length < 400 && (this.trailPts.length === 0 || this.trailPts[this.trailPts.length - 1].distanceToSquared(this.ballMesh.position) > 1)) {
        this.trailPts.push(this.ballMesh.position.clone());
        this.trail.geometry.setFromPoints(this.trailPts);
      }
      const dist = this.distOf(b);
      this.line.textContent = `${Math.round(dist)} m…`;
      if (b.done) this.landed(b);
    } else if (this.state === 'rest' && (this.wait -= dt) <= 0) this.teeUp();
  }

  /** How far down the range a ball is (along it, from the mat). */
  private distOf(b: { x: number; z: number }) {
    const f = { x: -Math.sin(this.range.h), z: -Math.cos(this.range.h) };
    return Math.max(0, (b.x - this.from.x) * f.x + (b.z - this.from.z) * f.z);
  }

  private swing() {
    const me = this.ctx.pose();
    this.ball = teeOff(this.from.x, this.ctx.ground(this.from.x, this.from.z), this.from.z, me.yaw, me.pitch, this.power);
    this.state = 'fly';
    this.ctx.audio.play('thunk', 0.9);
    this.ctx.audio.play('swing', 0.6);
    if (this.power > 0.9) this.ctx.pop('CRUSHED IT!', '#ffe14a');
  }

  private landed(b: GolfBall) {
    const dist = this.distOf(b);
    let pin = Infinity;
    let flag = 0;
    for (const q of this.flags) {
      const d = Math.hypot(q.x - b.x, q.z - b.z);
      if (d < pin) {
        pin = d;
        flag = q.d;
      }
    }
    const pay = golfPay(dist, pin);
    this.best = Math.max(this.best, dist);
    this.ctx.report(pay);
    const onPin = pin <= GOLF.pin;
    this.ctx.pop(onPin ? `ON THE ${flag} m PIN! +${pay} 🔩` : `${Math.round(dist)} m · +${pay} 🔩`, onPin ? '#7cff5b' : '#ffffff');
    if (onPin) this.ctx.audio.play('jingle', 0.7);
    else this.ctx.audio.play('cash', 0.5);
    this.line.textContent = `${Math.round(dist)} m (${Math.round(pin)} m from the ${flag} m flag). Best today: ${Math.round(this.best)} m.`;
    this.state = 'rest';
    this.wait = 1.6;
  }

  dispose() {
    this.club.visible = false;
    this.club.rotation.set(0, 0, 0);
    this.ctx.scene.remove(this.ballMesh, this.trail);
    this.ballMesh.geometry.dispose();
    (this.ballMesh.material as THREE.Material).dispose();
    this.trail.geometry.dispose();
    (this.trail.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// Fishing

/** How a landed fish looks, by how big it is (0..1). */
const FISH_LOOKS = [
  { name: 'a perch', color: '#c8b24a' },
  { name: 'a bass', color: '#5a8a4a' },
  { name: 'a pike', color: '#7a8a5a' },
  { name: 'a walleye', color: '#c8a85a' },
  { name: 'a ZOMBIE FISH', color: '#7ad87a' },
  { name: 'a MUSKIE', color: '#9aa88a' },
] as const;

export class DockFishing implements Minigame {
  el: HTMLElement;
  readonly look = true;
  private fill: HTMLElement;
  private line: HTMLElement;
  private bar: HTMLElement;
  private state: 'ready' | 'wind' | 'cast' | 'wait' | 'bite' | 'fight' | 'landed' = 'ready';
  private t = 0;
  private power = 0;
  private rod: THREE.Group;
  private tip: THREE.Object3D;
  private bobber: THREE.Mesh;
  private string: THREE.Line;
  private fish: THREE.Group;
  /** Where the cast lands, how far the fish still is (1 out there, 0 at the dock), the line's tension, its size. */
  private target = new THREE.Vector3();
  private start = new THREE.Vector3();
  private far = 1;
  private tension = 0;
  private size = 0;
  private bite = 0;
  private wasCharging = false;

  constructor(
    private ctx: PitCtx,
    private pond: { x: number; z: number; r: number },
    /** The water's height. */
    private water: number,
  ) {
    const p = panel('THE DOCK');
    this.el = p.el;
    this.fill = p.fill;
    this.line = p.line;
    this.bar = p.bar;
    this.line.textContent = 'Look out over the pond. Hold click / Space / Ⓐ to wind up a cast, let go to cast.';
    // The rod, held out in front of you (on the camera, like a gun).
    this.rod = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 2.2, 6).translate(0, 1.1, 0), toon('#3a2a1a'));
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10).rotateZ(Math.PI / 2), toon('#c9c9c9'));
    reel.position.set(0.05, 0.25, 0);
    this.tip = new THREE.Object3D();
    this.tip.position.y = 2.2;
    this.rod.add(pole, reel, this.tip);
    this.rod.position.set(0.3, -0.35, -0.5);
    this.rod.rotation.set(-1.0, 0, -0.15);
    ctx.camera.add(this.rod);
    this.bobber = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), toon('#ff3030', { emissive: '#ff2020', emissiveIntensity: 0.4 }));
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.111, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), white());
    this.bobber.add(cap);
    this.bobber.visible = false;
    this.string = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#f4f4f4', transparent: true, opacity: 0.8 }));
    this.string.frustumCulled = false;
    this.fish = new THREE.Group();
    this.fish.visible = false;
    ctx.scene.add(this.bobber, this.string);
    ctx.camera.add(this.fish);
  }

  update(dt: number, f: Frame) {
    this.t += dt;
    const press = f.charge && !this.wasCharging;
    this.wasCharging = f.charge;
    const tip = this.tip.getWorldPosition(new THREE.Vector3());
    // The rod bends with the line's tension (and dips when it's cast).
    const bend = this.state === 'fight' ? this.tension : this.state === 'wind' ? -this.power * 0.6 : 0;
    this.rod.rotation.x += (-1.0 + bend * 0.7 - this.rod.rotation.x) * Math.min(1, dt * 10);
    this.rod.rotation.z = -0.15 + (this.state === 'fight' ? Math.sin(this.t * 9) * this.tension * 0.08 : 0);
    if (this.state === 'ready') {
      this.fill.style.width = '0%';
      if (press) {
        this.state = 'wind';
        this.t = 0;
      }
    } else if (this.state === 'wind') {
      this.power = sweep(this.t, 2.2);
      this.fill.style.width = `${Math.round(this.power * 100)}%`;
      if (!f.charge) this.cast(tip);
    } else if (this.state === 'cast') {
      // Out it flies, in an arc, onto the water.
      const u = Math.min(1, this.t / CAST.flight);
      this.bobber.position.lerpVectors(this.start, this.target, u);
      this.bobber.position.y += Math.sin(Math.PI * u) * (2 + this.power * 3);
      if (u >= 1) {
        const d = Math.hypot(this.target.x - this.pond.x, this.target.z - this.pond.z);
        if (d > this.pond.r - 0.4) {
          this.line.textContent = 'In the reeds! Reel in and try again.';
          this.ctx.audio.play('thunk', 0.3);
          this.reset(1.2);
          return;
        }
        this.ctx.audio.play('splat', 0.4);
        this.state = 'wait';
        this.t = 0;
        this.bite = FISH.waitMin + Math.random() * FISH.waitVar;
        this.line.textContent = 'Wait for it…';
      }
    } else if (this.state === 'wait') {
      this.bob(0.03);
      if (press) {
        this.line.textContent = 'Too soon! Nothing on it. Cast again.';
        this.reset(0.8);
      } else if (this.t >= this.bite) {
        this.state = 'bite';
        this.t = 0;
        this.ctx.audio.play('splat', 0.8);
        this.line.textContent = 'BITE! Click / Space / Ⓐ NOW!';
        this.ctx.pop('BITE!', '#9fe4ff');
      }
    } else if (this.state === 'bite') {
      // Dunked: the bobber's pulled under, bobbing back up.
      this.bobber.position.y = this.water - 0.12 + Math.abs(Math.sin(this.t * 14)) * 0.08;
      if (press) {
        this.state = 'fight';
        this.t = 0;
        this.far = 1;
        this.tension = 0.25;
        // Most are tiddlers; now and then a monster.
        this.size = Math.min(1, Math.random() ** 1.7 * 1.05);
        this.line.textContent = 'Hooked! Hold to reel. Ease off when the line’s tight.';
        this.ctx.audio.play('reload', 0.7);
      } else if (this.t > FISH.window) {
        this.line.textContent = 'It got away. Cast again.';
        this.reset(0.8);
      }
    } else if (this.state === 'fight') {
      const r = fishStep(this.far, this.tension, this.size, this.t, f.charge, dt);
      this.far = r.far;
      this.tension = r.tension;
      this.fill.style.width = `${Math.round(Math.min(1, this.tension) * 100)}%`;
      this.fill.classList.toggle('hot', this.tension > 0.8);
      this.bar.classList.add('tension');
      // The fish drags the bobber about as it comes in.
      const home = new THREE.Vector3(tip.x, this.water, tip.z);
      this.bobber.position.lerpVectors(home, this.target, this.far);
      this.bobber.position.x += Math.sin(this.t * 3.1) * this.far * 1.2;
      this.bobber.position.z += Math.cos(this.t * 2.3) * this.far * 1.2;
      this.bobber.position.y = this.water - 0.05 + Math.sin(this.t * 11) * 0.05;
      if (r.snapped) {
        this.ctx.pop('SNAP!', '#ff5a5a');
        this.ctx.audio.play('thunk', 0.8);
        this.line.textContent = 'The line snapped! Ease off when it’s tight. Cast again.';
        this.reset(1.2);
      } else if (this.far <= 0.02) this.land();
    } else if (this.state === 'landed') {
      // Holding it up, wriggling.
      this.fish.rotation.z = Math.sin(this.t * 12) * 0.25;
      if (this.t > 2.2) {
        this.fish.visible = false;
        this.reset(0);
      }
    }
    // The line, from the rod's tip to the bobber.
    if (this.bobber.visible) this.string.geometry.setFromPoints([tip, this.bobber.position]);
    else this.string.geometry.setFromPoints([]);
  }

  private bob(k: number) {
    this.bobber.position.y = this.water + 0.02 + Math.sin(this.t * 3) * k;
  }

  private cast(tip: THREE.Vector3) {
    const me = this.ctx.pose();
    const far = castFar(this.power);
    this.start.copy(tip);
    this.target.set(me.x - Math.sin(me.yaw) * far, this.water + 0.02, me.z - Math.cos(me.yaw) * far);
    this.bobber.position.copy(tip);
    this.bobber.visible = true;
    this.state = 'cast';
    this.t = 0;
    this.ctx.audio.play('swing', 0.6);
    this.line.textContent = '…';
  }

  private land() {
    const prize = Math.round(this.size * FISH.prize);
    const look = FISH_LOOKS[Math.min(FISH_LOOKS.length - 1, Math.floor(this.size * FISH_LOOKS.length))];
    this.ctx.report(prize);
    this.ctx.audio.play('jingle', 0.6);
    this.ctx.pop(`${look.name.toUpperCase()}!`, '#9fe4ff');
    this.line.textContent = `You landed ${look.name} (${(0.3 + this.size * 1.4).toFixed(1)} kg).`;
    // Hold it up: a fat body, a tail, an eye, sized by the catch.
    this.fish.clear();
    const s = 0.35 + this.size * 0.5;
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8).scale(2.2, 1, 0.7), toon(look.color));
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 4).rotateZ(-Math.PI / 2), toon(look.color));
    tail.position.x = -0.5;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), toon('#111111'));
    eye.position.set(0.28, 0.05, 0.11);
    this.fish.add(body, tail, eye);
    this.fish.scale.setScalar(s);
    this.fish.position.set(0.15, -0.22, -1.4);
    this.fish.visible = true;
    this.bobber.visible = false;
    this.state = 'landed';
    this.t = 0;
  }

  private reset(after: number) {
    this.bar.classList.remove('tension');
    this.fill.classList.remove('hot');
    this.fill.style.width = '0%';
    this.bobber.visible = false;
    this.state = 'ready';
    this.t = -after;
  }

  dispose() {
    this.ctx.camera.remove(this.rod, this.fish);
    this.ctx.scene.remove(this.bobber, this.string);
    for (const o of [this.rod, this.fish, this.bobber]) {
      o.traverse((m) => {
        const mesh = m as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose();
      });
    }
    this.string.geometry.dispose();
    (this.string.material as THREE.Material).dispose();
  }
}
