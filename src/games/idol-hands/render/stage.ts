// The theatre: one renderer, one scene, the light and air of wherever you are, and the camera. The menu, the camp and the
// run all play on it. It also keeps the game smooth, trading sharpness and shadows for speed when a computer can't keep up.

import * as THREE from 'three';
import { clamp, damp, smooth } from '../core/rng.ts';
import type { Quality } from '../save.ts';
import { Flames, Puffs } from './fx.ts';
import { Hands } from './hands.ts';
import { Kit } from './kit.ts';
import { LOOKS, Mood } from './looks.ts';
import { brushTexture, Glows, setMood, U } from './paint.ts';
import { Post } from './post.ts';
import { Sky } from './sky.ts';
import type { Put } from './stock.ts';
import { World } from './world.ts';

interface Level {
  px: number;
  msaa: number;
  shadow: number;
  reach: number;
  bloom: boolean;
  shafts: boolean;
  lush: number;
}
const LEVELS: Level[] = [
  { px: 0.5, msaa: 0, shadow: 0, reach: 0, bloom: false, shafts: false, lush: 0.4 },
  { px: 0.7, msaa: 0, shadow: 1024, reach: 26, bloom: false, shafts: false, lush: 0.6 },
  { px: 0.85, msaa: 2, shadow: 1024, reach: 32, bloom: true, shafts: false, lush: 0.8 },
  { px: 1, msaa: 4, shadow: 2048, reach: 42, bloom: true, shafts: true, lush: 1 },
  { px: 1.5, msaa: 4, shadow: 2048, reach: 46, bloom: true, shafts: true, lush: 1 },
];

interface Bit {
  put: Put;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  k: number;
  life: number;
  floor: number;
  biome: number;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(62, 1.6, 0.12, 700);
  readonly renderer: THREE.WebGLRenderer;
  readonly sky = new Sky();
  readonly flames = new Flames();
  readonly puffs = new Puffs();
  readonly hands: Hands;
  readonly world: World;
  readonly post: Post;
  private glows = new Glows();
  private mood = new Mood();
  private brush: THREE.WebGLRenderTarget;
  private level = 3;
  private auto = true;
  private slow = 0;
  private seen = 0;
  private from = 0;
  private to = 0;
  private mix = 1;
  private ground = 0;
  private bits: Bit[] = [];
  private shake = 0;
  private w = 1;
  private h = 1;
  time = 0;
  /** Where the shadows should be sharpest. */
  readonly focus = new THREE.Vector3();
  private aim = new THREE.Vector3(0, 0, -10);

  static async create(root: HTMLElement, quality: Quality) {
    const kit = await Kit.load();
    return new Stage(root, kit, quality);
  }

  private constructor(
    private root: HTMLElement,
    readonly kit: Kit,
    quality: Quality,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'ih-canvas';
    root.prepend(this.renderer.domElement);
    this.brush = brushTexture(this.renderer);
    this.world = new World(kit, this.flames);
    this.hands = new Hands(kit);
    this.scene.add(this.sky.group, this.world.group, this.hands.group, this.flames.mesh, this.puffs.points);
    this.post = new Post(this.renderer, this.scene, this.cam);
    this.quality = quality;
    this.resize();
    // Send every model over once now, so the first look at a new place doesn't hitch.
    const cool = this.world.warm();
    this.place(0);
    this.draw(0);
    cool();
  }

  set quality(q: Quality) {
    this.auto = q === 'auto';
    this.level = { auto: 3, low: 1, medium: 2, high: 4 }[q];
    this.apply();
  }

  private apply() {
    const l = LEVELS[this.level];
    this.renderer.setPixelRatio(Math.min(l.px, l.px * Math.min(1.5, devicePixelRatio)));
    this.sky.setShadow(l.shadow, l.reach || 10);
    this.world.lush = l.lush;
    this.world.ahead = this.level <= 1 ? 3 : this.level === 2 ? 4 : 5;
    this.world.behind = this.level <= 1 ? 1 : 2;
    this.post.setup(l.msaa, l.bloom);
    this.slow = this.seen = 0;
    if (this.w > 1) this.resize(true);
  }

  resize(force = false) {
    const w = Math.max(1, this.root.clientWidth);
    const h = Math.max(1, this.root.clientHeight);
    if (!force && w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.post.size(w, h);
  }

  /** Jump straight to a place. */
  place(biome: number, ground = 0) {
    this.from = this.to = biome;
    this.mix = 1;
    this.ground = ground;
    this.post.u.uGrey.value = this.post.u.uRush.value = this.post.u.uDanger.value = this.post.u.uFlash.value = 0;
  }
  /** Drift into it. */
  enter(biome: number) {
    if (biome === this.to) return;
    this.from = this.to;
    this.to = biome;
    this.mix = 0;
  }
  get biome() {
    return this.to;
  }

  jolt(v: number) {
    this.shake = Math.min(1.2, Math.max(this.shake, v));
  }

  look(at: THREE.Vector3) {
    this.aim.copy(at);
    this.cam.updateMatrixWorld();
  }

  /** Things come apart: chunks of whatever it was, tumbling. */
  burst(at: THREE.Vector3, what: 'stone' | 'wood', dir: { x: number; z: number }, floor: number) {
    const m = new THREE.Matrix4();
    for (let i = 0; i < 11; i++) {
      const name = what === 'wood' ? 'shard' : i % 2 ? 'chunk0' : 'chunk1';
      const k = what === 'wood' ? 0.7 + Math.random() * 0.8 : 0.5 + Math.random() * 1.1;
      this.bits.push({
        put: this.world.stock.put(name, m, this.to, 0.3, Math.random()), biome: this.to, k, floor, life: 1.6 + Math.random(),
        p: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.3) * 1.4, (Math.random() - 0.5) * 2.4)),
        v: new THREE.Vector3(dir.x * (8 + Math.random() * 12) + (Math.random() - 0.5) * 9, 3 + Math.random() * 7, dir.z * (8 + Math.random() * 12) + (Math.random() - 0.5) * 9),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), w: new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, 0),
      });
    }
    this.puffs.burst(at, 16, new THREE.Color(what === 'wood' ? '#c9a071' : LOOKS[this.to].stoneA), { speed: 5, up: 1.5, size: 0.7, life: 0.8, grow: 1.6, alpha: 0.75, spread: 1.2 });
  }

  private tumble(dt: number) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    this.bits = this.bits.filter((b) => {
      b.life -= dt;
      if (b.life <= 0) {
        b.put.pool.remove(b.put);
        return false;
      }
      b.v.y -= 22 * dt;
      b.p.addScaledVector(b.v, dt);
      b.r.x += b.w.x * dt;
      b.r.y += b.w.y * dt;
      if (b.p.y < b.floor + 0.1 && b.v.y < 0 && b.p.y > b.floor - 0.6) {
        b.v.y *= -0.4;
        b.v.x *= 0.7;
        b.v.z *= 0.7;
        b.p.y = b.floor + 0.1;
      }
      b.put.pool.set(b.put, m.compose(b.p, q.setFromEuler(b.r), s.setScalar(b.k * clamp(b.life * 3, 0, 1))));
      return true;
    });
  }

  /** One frame. `ground` is the height of the path you're on. */
  draw(dt: number, ground = this.ground) {
    this.resize();
    this.pace(dt);
    this.time += dt;
    U.uTime.value = this.time;
    this.post.u.uTime.value = this.time % 100;
    this.ground = damp(this.ground, ground, 1.6, dt);
    this.mix = Math.min(1, this.mix + dt / 2.4);
    this.mood.blend(LOOKS[this.from], LOOKS[this.to], smooth(this.mix));
    setMood(this.mood, this.ground);
    const px = (this.h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
    this.sky.set(this.mood, this.ground, px);
    this.post.mood(this.mood);
    this.world.update(this.time);
    this.hands.update(dt);
    this.tumble(dt);
    this.puffs.update(dt, px);
    this.shake = damp(this.shake, 0, 6, dt);
    const c = this.cam;
    const was = c.position.clone();
    c.lookAt(this.aim);
    if (this.shake > 0.004) {
      const k = this.shake * 0.24;
      const t = this.time * 38;
      c.position.x += Math.sin(t * 1.1) * k;
      c.position.y += Math.sin(t * 1.37 + 2) * k;
      c.rotateZ(Math.sin(t * 0.9 + 1) * k * 0.12);
    }
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.glows.begin();
    for (const l of this.world.lamps(this.focus)) {
      const f = 1 - l.flicker * (0.5 + 0.5 * Math.sin(this.time * 11 + l.x * 3 + l.z) * Math.sin(this.time * 7.3 + l.z));
      this.glows.add(l.x, l.y, l.z, l.color, l.power * f, l.radius);
    }
    this.extra?.(this.glows);
    this.glows.end();
    this.sky.follow(c.position, this.focus);
    this.post.render(U.uSun.value, LEVELS[this.level].shafts);
    c.position.copy(was);
  }
  /** Somebody else with lights to add (the camp's fire). */
  extra: ((g: Glows) => void) | null = null;

  /** Drops a level if frames keep coming late. */
  private pace(dt: number) {
    if (!this.auto || dt <= 0 || document.hidden) return;
    this.seen += dt;
    if (dt > 1 / 42) this.slow += dt;
    if (this.seen < 2.5) return;
    if (this.slow / this.seen > 0.5 && this.level > 0) {
      this.level--;
      this.apply();
    }
    this.slow = this.seen = 0;
  }

  /** Where something in the world is on the screen (pixels), or null if it's behind you. */
  onScreen(p: THREE.Vector3): { x: number; y: number; far: number } | null {
    const v = p.clone().project(this.cam);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, far: p.distanceTo(this.cam.position) };
  }

  clearBits() {
    for (const b of this.bits) b.put.pool.remove(b.put);
    this.bits = [];
  }

  dispose() {
    this.clearBits();
    this.world.dispose();
    this.hands.dispose();
    this.flames.dispose();
    this.puffs.dispose();
    this.sky.dispose();
    this.post.dispose();
    this.brush.dispose();
    this.kit.dispose();
    U.uTex.value = null;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
