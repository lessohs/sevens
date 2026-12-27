// Builds the path and everything round it, a piece at a time as you run: paving, arches underneath, corners, whatever's in
// the way, coins, and the scenery of whichever place it's in. Nothing here decides anything: the layout is core/'s.

import * as THREE from 'three';
import type { Ob } from '../core/course.ts';
import { lerp, mix, pick, range, type Rng, rng } from '../core/rng.ts';
import { floorAt, FX, FZ, HALF, place, type Seg, type Track, turnDir, yawOf } from '../core/track.ts';
import type { Flames } from './fx.ts';
import { layHand, PIECES, type Pose, POSES } from './hand.ts';
import type { Kit } from './kit.ts';
import { paint } from './paint.ts';
import { type Put, Stock, type Style } from './stock.ts';

export interface Lamp {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  power: number;
  radius: number;
  flicker: number;
}

interface Chunk {
  key: number;
  g: Seg;
  puts: Put[];
  coins: (Put | null)[];
  /** The pieces of each thing in the way, so it can come apart. */
  obs: Map<number, Put[]>;
  lamps: Lamp[];
  flames: number[];
  relic: THREE.Object3D | null;
}

const DOUBLE = /_top$|^(fern|bush|grass|vine\d|gnarl\d|pine\d|flags|reeds|tent|sign|h_.*)$/;
const NO_SHADOW = /^(arch|pier|stilt|spire\d|fang\d|basalt|island\d|cloud\d|temple|coin|grass|end\d|corner\d|row\d|step\d|half\d)$/;
const MANY: Record<string, number> = { coin: 400, grass: 128, curb0: 96, curb1: 96, fern: 64 };
const FIRE = new THREE.Color('#ff9a3c');
const LAMP = new THREE.Color('#ffc062');

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

/** How far ahead and behind the path is kept built, in pieces. */
const AHEAD = 5;
const BEHIND = 2;

export class World {
  readonly group = new THREE.Group();
  readonly stock: Stock;
  private chunks = new Map<number, Chunk>();
  private mats: Record<'one' | 'two' | 'coin', THREE.ShaderMaterial>;
  /** Tests and slow machines can thin the scenery out (0..1). */
  lush = 1;
  /** How many pieces ahead and behind are kept: fewer on slow machines. */
  ahead = AHEAD;
  behind = BEHIND;

  constructor(
    private kit: Kit,
    private flames: Flames,
  ) {
    this.mats = { one: paint(), two: paint({ double: true }), coin: paint({ own: true }) };
    // Coins spin in the shader, each a little out of step, and come in three metals.
    this.mats.coin.vertexShader = this.mats.coin.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal; float sp = uTime * 3.1 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.35; mat2 sr = mat2(cos(sp), -sin(sp), sin(sp), cos(sp)); objectNormal = normal; objectNormal.xz = sr * objectNormal.xz;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position; transformed.xz = sr * transformed.xz; transformed.y += sin(sp * 0.8) * 0.06;')
      .replace('vBake = bake;', 'vBake = bake; if (inst.z > 0.5) vCol.rgb = vec3(0.32, 0.55, 2.6); else if (inst.z > 0.2) vCol.rgb = vec3(1.25, 0.2, 0.22);');
    this.stock = new Stock(kit, (n): Style => ({ mat: n === 'coin' ? this.mats.coin : DOUBLE.test(n) ? this.mats.two : this.mats.one, cast: !NO_SHADOW.test(n), cap: MANY[n] ?? 24 }));
    this.group.add(this.stock.group);
  }

  /** Sends every model to the graphics card now, so nothing hitches when a new place comes into view. */
  warm() {
    return this.stock.warm(this.kit.names.filter((n) => !/^(hat_|r_|pack|idol|handsign)/.test(n)));
  }

  clear() {
    for (const c of this.chunks.values()) this.drop(c);
    this.chunks.clear();
  }

  /** Builds what's coming, at most `budget` pieces, and takes down what's gone. */
  stream(track: Track, i: number, budget = 1, ahead = this.ahead) {
    for (const [k, c] of this.chunks)
      if (c.g.i < i - this.behind || c.g.i > i + ahead + 1) {
        this.drop(c);
        this.chunks.delete(k);
      }
    for (let j = Math.max(0, i - this.behind); j <= i + ahead; j++) {
      track.seg(j + 2);
      for (const g of track.segs[j]) {
        const key = j * 2 + g.alt;
        if (this.chunks.has(key)) continue;
        this.chunks.set(key, this.build(track, g));
        if (--budget <= 0) return;
      }
    }
  }

  private drop(c: Chunk) {
    for (const p of c.puts) p.pool.remove(p);
    for (const p of c.coins) if (p) p.pool.remove(p);
    for (const l of c.obs.values()) for (const p of l) p.pool.remove(p);
    for (const f of c.flames) this.flames.remove(f);
    if (c.relic) this.group.remove(c.relic);
  }

  takeCoin(i: number, alt: number, id: number): THREE.Vector3 | null {
    const c = this.chunks.get(i * 2 + alt);
    const p = c?.coins[id];
    if (!c || !p) return null;
    p.pool.remove(p);
    c.coins[id] = null;
    const k = c.g.course.coins[id];
    const w = place(c.g, k.s, k.x, k.y);
    return new THREE.Vector3(w.x, w.y, w.z);
  }

  takeRelic(i: number, alt: number) {
    const c = this.chunks.get(i * 2 + alt);
    if (c?.relic) this.group.remove(c.relic);
    if (c) c.relic = null;
  }

  /** Something got smashed: takes it down and says where it was, for the bits to fly from. */
  smash(i: number, alt: number, id: number): { at: THREE.Vector3; o: Ob; g: Seg } | null {
    const c = this.chunks.get(i * 2 + alt);
    const l = c?.obs.get(id);
    if (!c || !l) return null;
    for (const p of l) p.pool.remove(p);
    c.obs.delete(id);
    const o = c.g.course.obs[id];
    const w = place(c.g, o.s + o.len / 2, o.kind === 'block' || o.kind === 'rubble' ? o.x : 0, 1);
    return { at: new THREE.Vector3(w.x, w.y, w.z), o, g: c.g };
  }

  /** The lamps near the camera, brightest claim first. */
  lamps(at: THREE.Vector3): Lamp[] {
    const all: { l: Lamp; d: number }[] = [];
    for (const c of this.chunks.values())
      for (const l of c.lamps) {
        const d = Math.hypot(l.x - at.x, l.z - at.z);
        if (d < 55) all.push({ l, d });
      }
    return all.sort((a, b) => a.d - b.d).map((a) => a.l);
  }

  update(t: number) {
    for (const c of this.chunks.values())
      if (c.relic) {
        c.relic.rotation.y = t * 1.6;
        c.relic.position.y = c.relic.userData.y + Math.sin(t * 2.4) * 0.12;
      }
  }

  private build(track: Track, g: Seg): Chunk {
    const r = rng(mix(track.seed, g.i, g.alt, 4242));
    const c: Chunk = { key: g.i * 2 + g.alt, g, puts: [], coins: [], obs: new Map(), lamps: [], flames: [], relic: null };
    const b = new Builder(this.stock, this.flames, track, g, c, r, this.lush);
    b.path();
    b.obstacles();
    b.corner();
    b.scenery();
    const yaw = yawOf(g.h);
    for (const k of g.course.coins) {
      const w = place(g, k.s, k.x, k.y);
      M.compose(P.set(w.x, w.y, w.z), Q.setFromEuler(E.set(0, yaw, 0)), S.setScalar(k.v === 1 ? 0.92 : 1.05));
      c.coins.push(this.stock.put('coin', M, g.biome, 0, (k.v - 1) / 3 + (k.v > 1 ? 0.05 : 0)));
    }
    const p = g.course.relic;
    if (p) {
      const w = place(g, p.s, p.x, 1.25);
      c.relic = this.relic(p.kind);
      c.relic.position.set(w.x, w.y, w.z);
      c.relic.userData.y = w.y;
      this.group.add(c.relic);
    }
    return c;
  }

  private own = paint({ own: true, double: true });
  private bubble = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec3 vN, vV; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'varying vec3 vN, vV; void main() { float f = pow(1.0 - clamp(dot(vN, vV), 0.0, 1.0), 2.2); float s = pow(max(0.0, dot(vN, normalize(vec3(-0.4, 0.8, 0.45)))), 24.0); gl_FragColor = vec4(mix(vec3(0.5, 1.0, 0.95), vec3(1.0, 0.8, 1.0), vN.y * 0.5 + 0.5) * (1.2 + f), f * 0.75 + 0.07 + s * 0.9); }',
  });
  private ball = new THREE.SphereGeometry(0.72, 28, 18);

  /** A relic in its bubble. */
  relic(kind: string, bubble = true): THREE.Object3D {
    const o = new THREE.Group();
    const m = new THREE.Mesh(this.kit.get('r_' + kind), this.own);
    m.castShadow = true;
    m.scale.setScalar(1.15);
    o.add(m);
    if (bubble) {
      const s = new THREE.Mesh(this.ball, this.bubble);
      s.renderOrder = 6;
      o.add(s);
    }
    return o;
  }

  dispose() {
    this.clear();
    this.stock.dispose();
    Object.values(this.mats).forEach((m) => m.dispose());
    this.own.dispose();
    this.bubble.dispose();
    this.ball.dispose();
  }
}

/** Puts one piece of the path together. `s` along, `x` across, `y` above the stone, turned `ry` from the way you run. */
class Builder {
  private yaw: number;
  constructor(
    private stock: Stock,
    private flames: Flames,
    private track: Track,
    private g: Seg,
    private c: Chunk,
    private r: Rng,
    private lush: number,
  ) {
    this.yaw = yawOf(g.h);
  }

  private m(s: number, x: number, y: number, ry: number, sx: number, sy: number, sz: number, tilt = 0, level?: number) {
    const w = place(this.g, s, x, y);
    return M.compose(P.set(w.x, level === undefined ? w.y : level + y, w.z), Q.setFromEuler(E.set(tilt, this.yaw + ry, 0, 'YXZ')), S.set(sx, sy, sz));
  }

  put(name: string, s: number, x = 0, y = 0, ry = 0, sx = 1, sy = sx, sz = sx, grow = 1, tilt = 0): Put {
    const p = this.stock.put(name, this.m(s, x, y, ry, sx, sy, sz, tilt), this.g.biome, grow, this.r());
    this.c.puts.push(p);
    return p;
  }

  private lamp(s: number, x: number, y: number, color: THREE.Color, power: number, radius: number, flicker = 0.25) {
    const w = place(this.g, s, x, y);
    this.c.lamps.push({ x: w.x, y: w.y, z: w.z, color, power, radius, flicker });
  }

  private flame(s: number, x: number, y: number, size: number, dir?: { x: number; len: number }) {
    const w = place(this.g, s, x, y);
    const right = turnDir(this.g.h, 1);
    this.c.flames.push(dir ? this.flames.add(w.x, w.y, w.z, FX[right] * dir.x, 0.02, FZ[right] * dir.x, dir.len, size) : this.flames.add(w.x, w.y, w.z, 0, 1, 0, size * 1.9, size));
  }

  path() {
    const { g, r } = this;
    // Cut the piece into spans at every change of surface.
    const cuts = new Set<number>([HALF, g.len - HALF]);
    for (const o of g.course.obs) if (o.kind === 'gap' || o.kind === 'half' || o.kind === 'beam') cuts.add(o.s).add(o.s + o.len);
    if (g.step) cuts.add(g.step.a).add(g.step.b);
    const at = [...cuts].sort((a, b) => a - b);
    const plankish = [0.16, 0.72, 0.22, 0, 0.0][g.biome];
    for (let k = 0; k < at.length - 1; k++) {
      const a = at[k];
      const b = at[k + 1];
      const L = b - a;
      if (L < 0.02) continue;
      const mid = (a + b) / 2;
      const o = g.course.obs.find((q) => (q.kind === 'gap' || q.kind === 'half' || q.kind === 'beam') && mid > q.s && mid < q.s + q.len);
      if (o?.kind === 'gap') {
        this.put('end' + Math.floor(r() * 3), a, 0, 0, 0);
        this.put('end' + Math.floor(r() * 3), b, 0, 0, Math.PI);
        this.lip(a, b, 0, 1);
        continue;
      }
      const steps = g.step && mid > g.step.a && mid < g.step.b;
      if (steps) {
        const n = Math.round(L / 0.92);
        for (let j = 0; j < n; j++) this.put('step' + Math.floor(r() * 3), a + ((j + 0.5) / n) * L, 0, 0, r() < 0.5 ? Math.PI : 0, 1, 1, L / n, 0.35);
        for (let s = a + 1.5; s < b; s += 3.2) this.put('pier', s, 0, -0.1, 0, 1, 1, 1.3);
        continue;
      }
      const planks = L > 7 && g.i > 0 && r() < plankish;
      const n = Math.max(1, Math.round(L / 1.4));
      for (let j = 0; j < n; j++) {
        const s = a + ((j + 0.5) / n) * L;
        const z = L / n / 1.4;
        if (!o) this.put(planks ? 'plank' + Math.floor(r() * 5) : 'row' + Math.floor(r() * 8), s, 0, 0, r() < 0.5 ? Math.PI : 0, 1, 1, z, planks ? 0.2 : 0.45);
        else if (o.kind === 'half') this.put(planks ? 'plankhalf' + Math.floor(r() * 2) : 'half' + Math.floor(r() * 4), s, 0, 0, o.x < 0 ? 0 : Math.PI, 1, 1, z, 0.45);
        else this.put(planks ? 'plankbeam' + Math.floor(r() * 2) : 'beam' + Math.floor(r() * 3), s, o.x, 0, r() < 0.5 ? Math.PI : 0, o.w / 2.5, 1, z, 0.45);
      }
      // What holds it up.
      if (o) {
        const x = o.kind === 'half' ? -o.x * 1.9 : o.x;
        for (let s = a + 2; s < b; s += 6) if (planks) this.put('stilt', s, x, 0, 0, 0.42, 1, 1);
        else this.put('pier', s, x, -0.05, 0, 0.42, 1, 0.8);
      } else if (planks) for (let s = a + 1.2; s < b; s += 5.2) this.put('stilt', s);
      else if (L > 7.5) {
        const m = Math.max(1, Math.round(L / 11.2));
        const z = L / m / 11.2;
        for (let j = 0; j < m; j++) this.put('arch', a + ((j + 0.5) / m) * L, 0, 0, 0, 1, 1, z);
        this.put('pier', b - 1.1);
      } else this.put('pier', mid, 0, 0, 0, 1, 1, Math.min(1.4, L / 2.6));
      if (!o) this.edges(a, b, planks);
      else if (o.kind === 'half') this.lip(a, b, Math.sign(o.x) * 1.75, 0.5);
      else for (const side of [-1, 1]) {
        const wide = HALF + side * o.x * -1 - o.w / 2;
        if (wide > 0.5) this.lip(a, b, side * (HALF - wide / 2), wide / 7);
      }
    }
    if (g.i === 0) this.start();
    if (g.shrine) this.shrine();
  }

  /** Where the ground stops: a painted edge you can see coming, and a dark far wall so the hole reads as a hole. */
  private lip(a: number, b: number, x: number, wide: number) {
    this.put('lip', a - 0.36, x, 0.02, 0, wide, 1, 1, 0);
    // Only right across: with path left beside it, it looks like a wall standing there.
    if (wide === 1) this.put('drop', b - 0.3, x, 0, 0, 1, 1, 1, 0);
    for (const side of [-1, 1]) if (side * x >= 0) this.put('gatepost', a - 0.4, side * 3.78, 0, 0, 1, 1, 1, 0.3);
  }

  /** Low stones, grass and hanging things along both sides. */
  private edges(a: number, b: number, planks: boolean) {
    const { g, r } = this;
    for (const side of [-1, 1]) {
      for (let s = a + 0.8; s < b - 0.5; s += range(r, 1.3, 2.6)) {
        const t = r();
        if (planks) {
          if (t < 0.12) this.put('lantern', s, side * 3.75, 0, side > 0 ? Math.PI : 0, 0.9), this.lamp(s, side * 3.0, 2.2, LAMP, 1.5, 6.5, 0.08);
          continue;
        }
        if (t < 0.5) this.put('curb' + Math.floor(r() * 4), s, side * (HALF + 0.08), 0, r() < 0.5 ? Math.PI : 0);
        else if (t < 0.72 && g.biome !== 3) this.put('grass', s, side * range(r, 2.9, 3.6), 0, r() * 6, range(r, 0.8, 1.3));
        if (r() < [0.34, 0.2, 0.05, 0, 0.12][g.biome] * this.lush) this.put('vine' + Math.floor(r() * 2), s, side * (HALF + 0.12), 0, side > 0 ? -Math.PI / 2 : Math.PI / 2, range(r, 0.7, 1.15));
        if (r() < [0.16, 0.05, 0, 0, 0.06][g.biome]) this.put('fern', s, side * 3.55, -0.02, r() * 6, range(r, 0.55, 0.9));
        if (g.biome === 1 && r() < 0.13) this.put('shroom_small', s, side * 3.45, 0, r() * 6, range(r, 0.8, 1.3));
        if (g.biome === 2 && r() < 0.12) this.put('ice', s, side * 3.75, -0.1, r() * 6, range(r, 0.35, 0.6));
      }
    }
    // A tuft here and there in the cracks.
    if (!planks && g.biome !== 3) for (let s = a + 1; s < b; s += range(r, 3, 9)) this.put('grass', s, range(r, -3, 3), -0.02, r() * 6, range(r, 0.4, 0.65));
    // Bigger things standing on their own piers beside the path.
    if (b - a > 9 && r() < 0.75) {
      const s = range(r, a + 3, b - 3);
      const side = r() < 0.5 ? -1 : 1;
      const lit = g.biome === 3 || g.biome === 4 || r() < 0.4;
      this.put('pier', s, side * 5.05, 0, 0, 0.36, 1, 0.85);
      this.put(lit ? 'brazier' : 'pillar' + Math.floor(r() * 2), s, side * 5.05, -0.7, r() * 6);
      if (lit) {
        this.flame(s, side * 5.05, 0.75, 0.62);
        this.lamp(s, side * 4.7, 1.5, FIRE, 2.4, 9);
      }
    }
  }

  obstacles() {
    const { g, r } = this;
    for (const o of g.course.obs) {
      const mine: Put[] = [];
      const add = (name: string, s: number, x = 0, y = 0, ry = 0, sx = 1, sy = 1, sz = 1, grow = 1) => {
        mine.push(this.stock.put(name, this.m(s, x, y, ry, sx, sy, sz), g.biome, grow, r()));
      };
      const s = o.s + o.len / 2;
      const flip = o.v < 0.5 ? 0 : Math.PI;
      const wild = g.biome === 0 || g.biome === 1 || (g.biome === 2 && o.v < 0.5);
      switch (o.kind) {
        case 'root':
          if (wild) add('root' + (o.v * 10 > 5 ? 1 : 0), s, 0, 0, flip, 1, 1, 1, 0.8);
          else add('column', s, 0, 0, flip, 1, 1, 1, 0.8);
          break;
        case 'log':
          add(wild ? 'log0' : 'log1', s, 0, 0, flip);
          break;
        case 'fire': {
          for (const side of [-1, 1]) {
            this.put('totem', s, side * 4.1, -0.35, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0.98);
            this.put('pier', s, side * 4.6, -0.25, 0, 0.4, 1, 0.85);
            this.flame(s, side * 3.35, 1.42, 1.25, { x: -side, len: 4.9 });
            this.flame(s + 0.1, side * 3.35, 1.75, 0.95, { x: -side, len: 5.4 });
          }
          this.lamp(s, 0, 1.7, FIRE, 4.5, 12, 0.5);
          this.c.obs.set(o.id, []);
          continue;
        }
        case 'block': {
          const kind = o.w < 2.6 ? 'block2' : o.v < 0.62 ? 'block0' : 'block1';
          add(kind, s, o.x, 0, kind === 'block0' ? flip : Math.PI, kind === 'block2' ? o.w / 2.05 : o.w / 3.5, 1.05, 1);
          break;
        }
        case 'rubble':
          add('rubble' + (o.v < 0.5 ? 0 : 1), s, o.x, 0, flip, o.w / 3.5, 1, 1);
          break;
        case 'door':
          this.put('frame', s, 0, 0, Math.PI);
          add('boards', s, 0, 0, Math.PI);
          break;
        default:
          continue;
      }
      this.c.obs.set(o.id, mine);
    }
  }

  corner() {
    const { g, r } = this;
    // Both ways round a fork end on the same corner: one of them builds it.
    const merge = g.leg === 3;
    if (merge && g.alt === 1) return;
    const e = g.len;
    this.put('corner' + (r() < 0.5 ? 0 : 1), e, 0, 0, Math.floor(r() * 4) * (Math.PI / 2), 1, 1, 1, 0.55);
    this.put('pier', e, 0, 0.02, 0, 1.18, 1, 2.9);
    const t = g.turn;
    if (merge) {
      // The side nobody comes from or leaves by.
      const back = this.track.seg(g.i + 1).h;
      const away = -FX[back] * FX[turnDir(g.h, 1)] - FZ[back] * FZ[turnDir(g.h, 1)];
      for (const s of [-2.4, 0, 2.3]) this.put('curb2', e + s, away * (HALF + 0.1), 0, 0);
      return;
    }
    if (t === 0) {
      // A fork: a wall with a great head glaring over it.
      this.put('wall0', e + HALF + 0.55, 0, 0, 0);
      this.put('bighead', e + HALF + 5.2, 0, -1.2, Math.PI, 1.02);
      this.put('pier', e + HALF + 5, 0, -1, 0, 1.5, 1, 2.4);
      for (const side of [-1, 1]) {
        this.put('sign', e + HALF - 0.35, side * 2.1, 0, 0, side * 1.15, 1.15, 1.15, 0.3);
        this.put('brazier', e + HALF + 0.4, side * 4.5, 0.6, 0);
        this.put('pier', e + HALF + 0.4, side * 4.6, 0.6, 0, 0.36, 1, 0.8);
        this.flame(e + HALF + 0.4, side * 4.5, 2.1, 0.7);
      }
      this.lamp(e + HALF - 1, 0, 2.8, FIRE, 2.6, 11);
      return;
    }
    if (g.wall) this.put('wall0', e + HALF + 0.55, 0, 0, 0);
    this.put('sign', e + HALF - 0.35, -t * 0.4, 0, 0, t * 1.2, 1.2, 1.2, 0.3);
    const side = -t * (HALF + 0.55);
    if (r() < 0.6) this.put('wall1', e, side, 0, Math.PI / 2);
    else for (const s of [-2.6, -0.4, 2.2]) this.put('curb' + Math.floor(r() * 4), e + s, -t * (HALF + 0.08));
    if (g.wall && r() < 0.6) {
      this.put('brazier', e + HALF - 0.55, -t * (HALF - 0.6), 0, 0, 0.9);
      this.flame(e + HALF - 0.55, -t * (HALF - 0.6), 1.33, 0.55);
      this.lamp(e + HALF - 1.4, -t * 2, 1.8, FIRE, 2.4, 9);
    }
  }

  /** Two giant hands, fingertips together over the path, and a fire between them. */
  shrine() {
    const { g } = this;
    this.put('corner1', g.gate, 0, 0.07, 0, 1.3, 1, 1.3, 0.3);
    for (const side of [-1, 1]) {
      this.hand(g.gate, side * 6.6, 1.3, side, POSES.arch, 2.65);
      this.put('pier', g.gate, side * 6.7, -0.1, 0, 0.62, 1, 1.5);
      this.put('brazier', g.gate - 4.2, side * 4.6, 0, 0, 1.1);
      this.put('pier', g.gate - 4.2, side * 4.9, 0, 0, 0.4, 1, 0.9);
      this.flame(g.gate - 4.2, side * 4.6, 1.65, 0.8);
      this.lamp(g.gate - 3.6, side * 3.6, 2.2, FIRE, 3, 12);
    }
  }

  /** A stone hand standing on its wrist, leaning in over the path from one side. */
  private hand(s: number, x: number, y: number, side: number, pose: Pose, size: number) {
    const w = place(this.g, s, x, y);
    const root = new THREE.Matrix4().makeTranslation(w.x, w.y, w.z);
    root.multiply(new THREE.Matrix4().makeRotationY(this.yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2)));
    // Fingers up, palm toward the path, tipping inward.
    root.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.42));
    root.multiply(new THREE.Matrix4().makeScale(size * side, size, size));
    layHand(root, pose, (name, at) => this.c.puts.push(this.stock.put(name, at, this.g.biome, 0.9, 0.3)));
  }

  /** Where it all begins: the temple behind you. */
  private start() {
    this.put('temple', -16.5, 0, -0.2, Math.PI, 1);
    this.put('corner0', 0, 0, 0, 0);
    this.put('pier', 0, 0, 0, 0, 1.18, 1, 2.9);
    for (let s = -4.5; s > -9; s -= 1.4) this.put('row' + Math.floor(this.r() * 8), s, 0, 0, 0);
    this.put('pier', -6, 0, 0, 0, 1, 1, 3);
    for (const side of [-1, 1]) {
      this.put('brazier', 2.4, side * 4.3, 0, 0, 1.2);
      this.put('pier', 2.4, side * 4.6, 0, 0, 0.4, 1, 0.8);
      this.flame(2.4, side * 4.3, 1.8, 0.85);
      this.lamp(3, side * 3.6, 2.4, FIRE, 3.2, 12);
    }
  }

  /** How far a spot is from any stretch of path near this one (so nothing grows through it). */
  private clear(x: number, z: number, need: number): boolean {
    const { g, track } = this;
    for (let j = Math.max(0, g.i - 6); j <= g.i + 7; j++) {
      track.seg(j);
      for (const q of track.segs[j]) {
        const f = (x - q.x) * FX[q.h] + (z - q.z) * FZ[q.h];
        const side = turnDir(q.h, 1);
        const l = (x - q.x) * FX[side] + (z - q.z) * FZ[side];
        const df = f < -HALF ? -HALF - f : f > q.len + HALF ? f - q.len - HALF : 0;
        const dl = Math.max(0, Math.abs(l) - HALF);
        if (Math.hypot(df, dl) < need) return false;
      }
    }
    return true;
  }

  scenery() {
    const { g, r } = this;
    const b = g.biome;
    const spot = (s: number, x: number, need: number) => {
      const w = place(g, s, x);
      return this.clear(w.x, w.z, need);
    };
    const n = Math.round((g.len / 7.5) * this.lush);
    for (const side of [-1, 1]) {
      for (let k = 0; k < n; k++) {
        const s = ((k + r()) / n) * g.len;
        const near = r() < 0.55;
        const x = side * (HALF + (near ? range(r, 4.5, 10) : range(r, 11, 28)));
        const t = r();
        if (b === 0) {
          if (t < 0.52) {
            if (!spot(s, x, 4.2)) continue;
            const i = Math.floor(r() * 2);
            const ry = r() * 6;
            const k2 = range(r, 0.75, 1.25);
            const y = range(r, -4, 1.5);
            this.put('giant' + i, s, x, y, ry, k2);
            this.put(`giant${i}_top`, s, x, y, ry, k2);
          } else if (t < 0.9) this.rock(s, x, spot, range(r, -5.5, 0.2), ['palm', 'tree', 'bush', 'fern', 'bush', 'palm']);
          else if (spot(s, x, 5)) this.put('bighead', s, x, range(r, -7, -3), side > 0 ? -Math.PI / 2 : Math.PI / 2, range(r, 0.7, 1));
        } else if (b === 1) {
          if (t < 0.42) {
            if (spot(s, x, 3)) this.put('gnarl' + Math.floor(r() * 2), s, x, range(r, -3, 0.5), r() * 6, range(r, 0.8, 1.35));
          } else if (t < 0.72) {
            if (spot(s, x, 3)) this.put('shroom_big', s, x, range(r, -7, -3.4), r() * 6, range(r, 0.75, 1.5));
          } else if (t < 0.86) this.rock(s, x, spot, range(r, -5.6, -2.5), ['shroom_mid', 'shroom_mid', 'fern', 'shroom_small', 'bush']);
          else if (spot(s, x, 1.5)) this.put('reeds', s, x, -6, r() * 6, range(r, 1.2, 2));
        } else if (b === 2) {
          if (t < 0.4) {
            if (spot(s, x, 3.4)) this.put('pine' + Math.floor(r() * 2), s, x, range(r, -6, -0.5), r() * 6, range(r, 0.8, 1.4));
          } else if (t < 0.9) this.rock(s, x, spot, range(r, -7, 1.5), ['pine0', 'pine1', 'pine0', 'rock1', 'ice']);
          else if (spot(s, x, 2.5)) this.put('ice', s, x, range(r, -12, -7), r() * 6, range(r, 3, 6));
        } else if (b === 3) {
          if (t < 0.4) {
            if (spot(s, x, 4.5)) this.put('fang' + Math.floor(r() * 2), s, x, range(r, -7, -1), r() * 6, range(r, 0.7, 1.4));
          } else if (t < 0.72) {
            if (spot(s, x, 4)) this.put('basalt', s, x, range(r, -8, -0.5), r() * 6, range(r, 0.8, 1.6));
          } else if (t < 0.92) this.rock(s, x, spot, range(r, -9, -1), ['brazier', 'rock0', 'rock2', 'fang0']);
          else if (spot(s, x, 5)) this.put('bighead', s, x, range(r, -8, -4), side > 0 ? -Math.PI / 2 : Math.PI / 2, range(r, 0.8, 1.2));
        } else if (t < 0.5) {
          const i = Math.floor(r() * 2);
          const k2 = range(r, 0.55, 1.05);
          if (!spot(s, x, 5.4 * k2 + 1)) continue;
          const y = range(r, -7, 2.5);
          this.put('island' + i, s, x, y, r() * 6, k2);
          this.tops(s, x, y - 0.18, 3.2 * k2, ['tree', 'tree', 'pillar0', 'bush', 'tree', 'pillar1']);
        } else if (t < 0.88) {
          if (spot(s, x, 4)) this.put('cloud' + Math.floor(r() * 2), s, x, range(r, -9, -2), r() * 6, range(r, 0.9, 2.2));
        } else if (spot(s, x, 1.6)) {
          this.put('pillar0', s, x, range(r, -4, 0), r() * 6, range(r, 1.2, 2));
          this.put('cloud1', s, x, -5, r() * 6, 1.2);
        }
      }
    }
    // Far off: mountains of rock in the haze, and now and then a temple.
    for (let k = 0; k < 3 * this.lush; k++) {
      const side = r() < 0.5 ? -1 : 1;
      const s = r() * g.len;
      const x = side * range(r, 45, 105);
      const big = range(r, 1.7, 3.6);
      if (!spot(s, x, 6 * big + 4)) continue;
      if (b === 4) this.put('island' + Math.floor(r() * 2), s, x, range(r, -4, 22), r() * 6, big);
      else if (b === 3) this.put('fang' + Math.floor(r() * 2), s, x, range(r, -12, 4), r() * 6, big);
      else if (k === 0 && r() < 0.3) this.put('temple', s, x, range(r, -16, -7), Math.floor(r() * 4) * (Math.PI / 2), range(r, 1, 1.5));
      else this.put('spire' + Math.floor(r() * 3), s, x, range(r, -4, 20), r() * 6, big);
    }
    // Over your head: a ruined arch, or flags.
    if (!g.leg && !g.shrine && g.i > 0 && r() < 0.5) {
      for (let k = 0; k < 6; k++) {
        const s = range(r, 9, g.len - 9);
        if (g.course.obs.some((o) => Math.abs(o.s + o.len / 2 - s) < o.len / 2 + 5) || (g.step && s > g.step.a - 2 && s < g.step.b + 2)) continue;
        if (b === 2) for (let j = 0; j < 2; j++) this.put('flags', s + j * 5, 0, 5.4 + j * 0.3, j * 0.12, 1.25);
        else if (b !== 1) {
          this.put('archway', s, 0, 0, r() < 0.5 ? 0 : Math.PI);
          for (const side of [-1, 1]) this.put('pier', s, side * 4.6, 0, 0, 0.36, 1, 0.8);
        }
        break;
      }
    }
  }

  private rock(s: number, x: number, spot: (s: number, x: number, need: number) => boolean, y: number, on: string[]) {
    const { r } = this;
    const k = range(r, 0.5, 1.05);
    if (!spot(s, x, 6.2 * k + 0.6)) return;
    this.put('spire' + Math.floor(r() * 3), s, x, y, r() * 6, k, k * 1.1, k);
    this.tops(s, x, y - 0.35 * k, 3.4 * k, on);
  }

  /** A few things growing on a flat top. */
  private tops(s: number, x: number, y: number, reach: number, on: string[]) {
    const { r } = this;
    const n = 1 + Math.floor(r() * 3 * this.lush);
    for (let j = 0; j < n; j++) {
      const what = pick(r, on);
      const a = r() * 6.283;
      const d = Math.sqrt(r()) * reach * 0.75;
      const ds = Math.cos(a) * d;
      const dx = Math.sin(a) * d;
      const k = range(r, 0.75, 1.3);
      const ry = r() * 6;
      const low = floorAt(this.g, s + ds);
      const yy = y + floorAt(this.g, s) - low;
      this.put(what, s + ds, x + dx, yy, ry, k);
      if (what === 'palm' || what === 'tree') this.put(what + '_top', s + ds, x + dx, yy, ry, k);
      if (what === 'brazier') this.flame(s + ds, x + dx, yy + 1.45 * k, lerp(0.5, 0.8, r()));
    }
  }
}

export { PIECES };
