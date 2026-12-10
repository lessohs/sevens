// One leg's world, built from its Route in its biome's colours (sky.ts `Look`). A leg is a long drive, so the world
// is built in stretches of road as the bus gets to them and thrown away behind it (`CHUNK` road points each): the
// hilly ground (from `groundAt`, so it matches the bus's physics), the road ribbon on it, the scenery (instanced per
// kind), the mess on the road and the things to drive through. Built once: the pit stop (its walk-in shop, the
// driving range with its flags, the pond and dock, the slot machine, the keg), the gate to the next leg and the arch
// you came in under.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { art, toonArt } from './assets.ts';
import { makeBean, signTexture, toon } from './models.ts';
import { BIOMES, checkpointOf } from './checkpoints.ts';
import { CHUCK } from './roster.ts';
import { FIRE, PARTS, RANGE, ROAD, SHOP, groundAt, groundNear, roadNear, type Hazard, type Pickup, type Prop, type PropKind, type Route } from './route.ts';
import { FOOT, GOLF } from './rules.ts';
import { lookFor, type Look } from './sky.ts';
import { TrialScene } from './trials.ts';

/** The ground's grid spacing (m) and tile size (m); how far the ground reaches either side of the road (m, and round
 *  the pit stop, where the range runs out a long way); how far the road ribbon sits above the ground; how far
 *  buildings run on down into a slope. */
const GROUND_STEP = 5;
const TILE = 100;
const REACH = 190;
const LOT_REACH = 330;
const ROAD_LIFT = 0.12;
const FOOTING = 6;
/** Road points per stretch of world, and how many stretches are kept behind and ahead of the bus. */
export const CHUNK = 50;
const BEHIND = 1;
const AHEAD = 2;

interface Chunk {
  group: THREE.Group;
  pickups: number[];
  /** What's still to build (a little each frame, so building never hitches). */
  todo: (() => void)[];
}

export class World {
  readonly group = new THREE.Group();
  private pickupMeshes = new Map<number, THREE.Object3D>();
  private ring!: THREE.Mesh;
  private portal!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private bars!: THREE.Group;
  readonly look: Look;
  private chunks = new Map<number, Chunk>();
  private byChunk: { props: Prop[]; hazards: Hazard[]; pickups: Pickup[] }[] = [];
  /** Shared by every stretch: the ground's and the road's paint, the fire's flicker. */
  private groundMat: THREE.Material;
  private roadMat: THREE.Material;
  private fireMat: THREE.MeshBasicMaterial;
  /** Grass that sways and smoke that rises: their shaders run off one clock. */
  private grassMat: THREE.MeshToonMaterial;
  private smokeMat: THREE.MeshBasicMaterial;
  private clock = { value: 0 };
  private shared: { dispose(): void }[] = [];
  private lo = 0;
  private hi = 1;
  private y = (x: number, z: number) => groundAt(this.route, x, z);
  /** The pit stop's flags down the range (for the golf to measure against). */
  readonly flags: { x: number; z: number; d: number }[] = [];
  /** The leg's trial (the lake, the trestle, the canyon). */
  private trial: TrialScene;

  constructor(readonly route: Route) {
    this.look = lookFor(route.cp.biome, route.cp.twist);
    const ys = route.road.map((p) => p.y);
    this.lo = Math.min(...ys) - 12;
    this.hi = Math.max(...ys) + 22;
    this.groundMat = toon('#ffffff', { map: groundTexture(), vertexColors: true });
    this.roadMat = toon('#ffffff', { map: roadTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.fireMat = new THREE.MeshBasicMaterial({ map: fireTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, color: new THREE.Color(1.6, 1.3, 1.1) });
    this.grassMat = swaying(toon('#ffffff', { vertexColors: true, side: THREE.DoubleSide }), this.clock);
    this.smokeMat = rising(new THREE.MeshBasicMaterial({ map: puffTexture(), color: '#3c363c', transparent: true, depthWrite: false, side: THREE.DoubleSide }), this.clock);
    this.shared.push(this.groundMat, this.roadMat, this.fireMat, this.grassMat, this.smokeMat, (this.groundMat as THREE.MeshToonMaterial).map!, (this.roadMat as THREE.MeshToonMaterial).map!, this.fireMat.map!, this.smokeMat.map!);
    const n = Math.ceil(route.road.length / CHUNK);
    for (let c = 0; c < n; c++) this.byChunk.push({ props: [], hazards: [], pickups: [] });
    const of = (i: number) => Math.max(0, Math.min(n - 1, Math.floor(i / CHUNK)));
    for (const p of route.props) this.byChunk[of(p.i)].props.push(p);
    for (const h of route.hazards) this.byChunk[of(h.i)].hazards.push(h);
    for (const p of route.pickups) this.byChunk[of(p.i)].pickups.push(p);
    const fixed = new THREE.Group();
    this.stop(fixed);
    this.shop(fixed);
    this.range(fixed);
    this.pond(fixed);
    this.sites(fixed);
    this.gate(fixed);
    this.trial = new TrialScene(route, this.look);
    fixed.add(this.trial.group);
    this.group.add(fixed);
    for (let c = 0; c <= AHEAD; c++) this.build(c, true);
  }

  /** Which stretch a road point is in. */
  private chunkOf(i: number) {
    return Math.max(0, Math.min(this.byChunk.length - 1, Math.floor(i / CHUNK)));
  }

  /** Keeps the stretches round road point `at` built (one new one a call, so it never hitches) and drops the rest. */
  stream(at: number) {
    const k = this.chunkOf(at);
    for (const c of [...this.chunks.keys()]) if (c < k - BEHIND || c > k + AHEAD) this.drop(c);
    // One bite a frame: the nearest stretch still being built first, then the next one wanted.
    const want = [k, k + 1, k - 1, k + 2].filter((c) => c >= 0 && c < this.byChunk.length && c >= k - BEHIND && c <= k + AHEAD);
    for (const c of want) {
      const ch = this.chunks.get(c);
      if (ch?.todo.length) return ch.todo.shift()!();
    }
    for (const c of want) if (!this.chunks.has(c)) return this.build(c);
  }

  /** Starts a stretch (`now`: builds all of it at once, at the start of a leg). */
  private build(c: number, now = false) {
    if (this.chunks.has(c) || c < 0 || c >= this.byChunk.length) return;
    const group = new THREE.Group();
    const pumpkins: THREE.Matrix4[] = [];
    const list = this.byChunk[c];
    const todo: (() => void)[] = [
      ...this.ground(c, group),
      () => this.road(c, group),
      () => this.grass(c, group),
      () => this.props(list.props, group, pumpkins),
      () => this.hazards(list.hazards, group),
      () => {
        this.pickups(list.pickups, group);
        this.lanterns(pumpkins, group);
        if (c === 0) this.arch(this.route.road[1], `${this.route.leg ? 'LEG' : 'DAY'} ${this.route.leg + 1}: NEXT STOP ${this.route.cp.name.toUpperCase()}`, group);
      },
    ];
    this.chunks.set(c, { group, pickups: list.pickups.map((p) => p.id), todo });
    this.group.add(group);
    if (now) while (todo.length) todo.shift()!();
  }

  private drop(c: number) {
    const ch = this.chunks.get(c);
    if (!ch) return;
    this.chunks.delete(c);
    this.group.remove(ch.group);
    for (const id of ch.pickups) this.pickupMeshes.delete(id);
    disposeGroup(ch.group, this.shared);
  }

  /**
   * The ground under one stretch: square tiles (each built by exactly one stretch: the one whose road is nearest its
   * middle), each vertex lifted to `groundAt` and tinted by height (dark hollows, pale hilltops, worn dirt by the road).
   */
  private ground(c: number, into: THREE.Group): (() => void)[] {
    const road = this.route.road;
    const stop = this.route.stop;
    const i0 = c * CHUNK;
    const i1 = Math.min(road.length - 1, (c + 1) * CHUNK);
    const seen = new Set<string>();
    const low = new THREE.Color(this.look.ground[0]);
    const high = new THREE.Color(this.look.ground[1]);
    const dirt = new THREE.Color(this.look.ground[2]);
    const col = new THREE.Color();
    const tiles: [number, number][] = [];
    for (let i = i0; i <= i1; i += 3) {
      const p = road[i];
      const reach = Math.abs(i - stop.i) < 60 ? LOT_REACH : REACH;
      for (let tx = Math.floor((p.x - reach) / TILE); tx <= Math.floor((p.x + reach) / TILE); tx++)
        for (let tz = Math.floor((p.z - reach) / TILE); tz <= Math.floor((p.z + reach) / TILE); tz++) {
          const key = `${tx},${tz}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const cx = (tx + 0.5) * TILE;
          const cz = (tz + 0.5) * TILE;
          const near = roadNear(road, cx, cz);
          const lot = Math.hypot(cx - stop.x, cz - stop.z) < LOT_REACH;
          if (near.d > (lot ? LOT_REACH : REACH) + TILE * 0.71) continue;
          // Owned by the stretch nearest its middle (round the stop: the stop's own stretch).
          const owner = lot && near.d > REACH ? this.chunkOf(stop.i) : this.chunkOf(near.i);
          if (owner !== c) continue;
          tiles.push([tx, tz]);
        }
    }
    // A few tiles a step, then one mesh of the lot.
    const geos: THREE.BufferGeometry[] = [];
    const steps: (() => void)[] = [];
    for (let k = 0; k < tiles.length; k += 4) steps.push(() => tiles.slice(k, k + 4).forEach(([tx, tz]) => geos.push(this.tile(tx, tz, low, high, dirt, col))));
    steps.push(() => {
      if (!geos.length) return;
      const geo = mergeGeometries(geos);
      for (const q of geos) q.dispose();
      const mesh = new THREE.Mesh(geo, this.groundMat);
      mesh.receiveShadow = true;
      into.add(mesh);
    });
    return steps;
  }

  private tile(tx: number, tz: number, low: THREE.Color, high: THREE.Color, dirt: THREE.Color, col: THREE.Color) {
    const n = TILE / GROUND_STEP;
    const geo = new THREE.PlaneGeometry(TILE, TILE, n, n);
    geo.rotateX(-Math.PI / 2);
    geo.translate((tx + 0.5) * TILE, 0, (tz + 0.5) * TILE);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const road = this.route.road;
    // Neighbouring vertices are near the same bit of road: search a short window round the last one's.
    let hint = roadNear(road, pos.getX(0), pos.getZ(0)).i;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let near = roadNear(road, x, z, hint, 8);
      if (near.i === Math.max(0, hint - 8) || near.i === Math.min(road.length - 2, hint + 7)) near = roadNear(road, x, z, near.i);
      hint = near.i;
      const y = groundNear(this.route, x, z, near, false);
      pos.setY(i, y);
      uv.setXY(i, x / 24, z / 24);
      col.copy(low).lerp(high, Math.max(0, Math.min(1, (y - this.lo) / (this.hi - this.lo))));
      // Worn dirt shoulders by the road.
      if (near.d < 11) col.lerp(dirt, 0.7 * (1 - near.d / 11));
      colors.set([col.r, col.g, col.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    // Bare rock where it's steep (gorge walls, canyon sides, crags), a little lighter on the very steepest faces.
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const rock = new THREE.Color(this.look.ground[2]).lerp(new THREE.Color('#6a6470'), 0.6);
    for (let i = 0; i < pos.count; i++) {
      const steep = 1 - nrm.getY(i);
      if (steep < 0.25) continue;
      col.fromArray(colors, i * 3).lerp(rock, Math.min(1, (steep - 0.25) * 2.2));
      if (steep > 0.7) col.offsetHSL(0, 0, 0.04 * Math.sin(pos.getY(i) * 1.7));
      colors.set([col.r, col.g, col.b], i * 3);
    }
    return geo;
  }

  /** The road ribbon through one stretch (overlapping the next by a point, so there's no gap). */
  private road(c: number, into: THREE.Group) {
    const all = this.route.road;
    const pts = all.slice(c * CHUNK, Math.min(all.length, (c + 1) * CHUNK + 1));
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const t = this.route.trial;
    // No asphalt on the trestle (it has its own deck) or across the canyon.
    const gone = (i: number) => t.kind !== 'water' && i >= t.i0 && i < t.i1;
    pts.forEach((p, i) => {
      const r = { x: Math.cos(p.h), z: -Math.sin(p.h) };
      pos.push(p.x - r.x * ROAD.half, p.y + ROAD_LIFT, p.z - r.z * ROAD.half, p.x + r.x * ROAD.half, p.y + ROAD_LIFT, p.z + r.z * ROAD.half);
      uv.push(0, p.s / 12, 1, p.s / 12);
      if (i > 0 && !gone(c * CHUNK + i - 1)) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const road = new THREE.Mesh(geo, this.roadMat);
    road.receiveShadow = true;
    into.add(road);
  }

  /**
   * Tufts of grass on the verges and out into the fields (one instanced mesh a stretch), in the world's own greens,
   * swaying in the wind. Thinner in the snow, the sand and the rock.
   */
  private grass(c: number, into: THREE.Group) {
    const road = this.route.road;
    const biome = this.route.cp.biome;
    const thin = biome === 'snow' || biome === 'desert' || biome === 'canyon' || biome === 'crystal' || biome === 'ember' ? 0.3 : 1;
    let seed = (this.route.seed ^ Math.imul(c + 7, 0x9e3779b1)) >>> 0;
    const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const lo = new THREE.Color(this.look.ground[1]);
    const tints = [lo.clone().multiplyScalar(1.15), lo.clone().lerp(new THREE.Color(this.look.leaves[0]), 0.5), lo.clone().multiplyScalar(0.9), new THREE.Color(this.look.ground[2]).lerp(lo, 0.5)];
    const list: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const d = new THREE.Object3D();
    const stop = this.route.stop;
    for (let i = c * CHUNK; i < Math.min(road.length, (c + 1) * CHUNK); i++) {
      const p = road[i];
      const n = Math.round(14 * thin);
      for (let k = 0; k < n; k++) {
        const side = r() < 0.5 ? -1 : 1;
        // Thickest just off the shoulder, thinning out into the fields.
        const off = ROAD.half + 0.8 + r() ** 1.8 * 55;
        const along = (r() - 0.5) * 6;
        const x = p.x + Math.cos(p.h) * side * off - Math.sin(p.h) * along;
        const z = p.z - Math.sin(p.h) * side * off - Math.cos(p.h) * along;
        // Not on the shop's floor or in the pond.
        if (Math.hypot(x - stop.bx, z - stop.bz) < SHOP.w * 0.75 || Math.hypot(x - this.route.pond.x, z - this.route.pond.z) < this.route.pond.r + 1) continue;
        d.position.set(x, this.y(x, z) - 0.05, z);
        d.rotation.set(0, r() * 6.28, 0);
        d.scale.setScalar(0.7 + r() * 0.9);
        d.updateMatrix();
        list.push({ m: d.matrix.clone(), c: tints[Math.floor(r() * tints.length)] });
      }
    }
    if (!list.length) return;
    const im = new THREE.InstancedMesh(tuftGeometry(), this.grassMat, list.length);
    list.forEach((q, i) => {
      im.setMatrixAt(i, q.m);
      im.setColorAt(i, q.c);
    });
    im.receiveShadow = true;
    into.add(im);
  }

  /** Smoke pouring up off whatever's burning: puffs that rise, swell and thin out, round and round. */
  private smoke(at: readonly THREE.Vector3[]) {
    const per = 6;
    const sheet = new THREE.PlaneGeometry(2.2, 2.2);
    const geo = mergeGeometries([sheet, sheet.clone().rotateY(Math.PI / 2)]) as THREE.BufferGeometry;
    sheet.dispose();
    const phase = new Float32Array(at.length * per);
    const im = new THREE.InstancedMesh(geo, this.smokeMat, at.length * per);
    const d = new THREE.Object3D();
    at.forEach((p, i) => {
      for (let k = 0; k < per; k++) {
        d.position.set(p.x, p.y + 1, p.z);
        d.rotation.set(0, k * 1.1, 0);
        d.updateMatrix();
        im.setMatrixAt(i * per + k, d.matrix);
        phase[i * per + k] = k / per + i * 0.37;
      }
    });
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    im.frustumCulled = false;
    return im;
  }

  /** Flames (crossed sheets of the flickering fire texture) at each point, `size` m tall. */
  private fires(at: readonly THREE.Vector3[], size: number) {
    const sheet = new THREE.PlaneGeometry(size * 0.7, size).translate(0, size / 2, 0);
    const geo = mergeGeometries([sheet, sheet.clone().rotateY(Math.PI / 2)]);
    sheet.dispose();
    const im = new THREE.InstancedMesh(geo, this.fireMat, at.length);
    const d = new THREE.Object3D();
    at.forEach((p, i) => {
      d.position.copy(p);
      d.rotation.set(0, i * 0.7, 0);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    });
    im.name = 'fire';
    return im;
  }

  /** The pit stop's parking spot: a glowing ring on the road, and the lot's edge (as far as you can wander). */
  private stop(into: THREE.Group) {
    const s = this.route.stop;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(5.5, 6.6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.7, 0.5), transparent: true, opacity: 0.85, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(s.x, s.y + ROAD_LIFT + 0.05, s.z);
    into.add(this.ring);
    const n = 60;
    const stakes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.9, 0.3) }), n);
    const d = new THREE.Object3D();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = s.x + Math.cos(a) * (FOOT.leash + 0.6);
      const z = s.z + Math.sin(a) * (FOOT.leash + 0.6);
      d.position.set(x, this.y(x, z) + 0.75, z);
      d.updateMatrix();
      stakes.setMatrixAt(k, d.matrix);
    }
    into.add(stakes);
  }

  /**
   * The shop: four walls you walk inside through the door in the front, the name up in lights. Shelves of stock
   * down both sides (parts, guns, clothes), a counter at the back with Chuck behind it, lights in the ceiling.
   */
  private shop(into: THREE.Group) {
    const s = this.route.stop;
    const cp = this.route.cp;
    const siege = cp.job === 'boss';
    const g = new THREE.Group();
    g.position.set(s.bx, s.y, s.bz);
    g.rotation.y = s.bh;
    const h = 6;
    const W = SHOP.w;
    const D = SHOP.d;
    const t = SHOP.wall;
    const wallMat = toon(siege ? '#7a5a46' : '#6b1d4f');
    // Lit from inside: a little glow of their own, so the room isn't a cave under the roof's shadow.
    const lit_ = (c: string, k = 0.45) => toon(c, { emissive: c, emissiveIntensity: k });
    const inner = lit_(siege ? '#d8c8b0' : '#f0e2c8');
    const box = (w: number, hh: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    // The front faces the road (the group's -Z). Walls run on down into the ground.
    const wy = (h - FOOTING) / 2;
    box(W, h + FOOTING, t, wallMat, 0, wy, D / 2);
    box(t, h + FOOTING, D, wallMat, -W / 2, wy, 0);
    box(t, h + FOOTING, D, wallMat, W / 2, wy, 0);
    const side = (W - SHOP.door) / 2;
    box(side, h + FOOTING, t, wallMat, -(SHOP.door + side) / 2, wy, -D / 2);
    box(side, h + FOOTING, t, wallMat, (SHOP.door + side) / 2, wy, -D / 2);
    box(SHOP.door, h - 3.4, t, wallMat, 0, 3.4 + (h - 3.4) / 2, -D / 2);
    // Painted plaster inside: a slab just inside each wall, so the room's warm and the outside is the brand.
    box(W - 1.1, h - 0.1, 0.05, inner, 0, h / 2, D / 2 - t / 2 - 0.05);
    box(0.05, h - 0.1, D - 1.1, inner, -W / 2 + t / 2 + 0.05, h / 2, 0);
    box(0.05, h - 0.1, D - 1.1, inner, W / 2 - t / 2 - 0.05, h / 2, 0);
    box(W + 0.8, 0.5, D + 0.8, toon(siege ? '#3a2a22' : '#2e7d4a'), 0, h + 0.25, 0);
    const floor = box(W - t, 0.12, D - t, lit_('#d9c49a', 0.4), 0, 0.06, 0);
    floor.castShadow = false;
    // Checkerboard lino.
    const tiles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lit_('#9a3a2a', 0.35), 120);
    const d = new THREE.Object3D();
    let k = 0;
    for (let x = -W / 2 + 1; x < W / 2 - 0.5 && k < 120; x++)
      for (let z = -D / 2 + 1; z < D / 2 - 0.5 && k < 120; z++)
        if ((Math.round(x) + Math.round(z)) % 2 === 0) {
          d.position.set(x, 0.13, z);
          d.updateMatrix();
          tiles.setMatrixAt(k++, d.matrix);
        }
    tiles.count = k;
    tiles.receiveShadow = true;
    g.add(tiles);
    // Ceiling lights (they glow; no real lights mid-run).
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.6, 1.3) });
    for (const x of [-W / 4, W / 4]) for (const z of [-D / 5, D / 5]) box(2.4, 0.08, 0.5, lamp, x, h - 0.15, z).castShadow = false;
    // The counter at the back, a till on it, and Chuck behind it.
    box(8, 1.1, 1.2, lit_('#9a5a32', 0.35), 0, 0.55, D / 2 - 2.6);
    box(8.2, 0.08, 1.4, toon('#d8d0c0'), 0, 1.14, D / 2 - 2.6);
    box(0.7, 0.45, 0.5, toon('#2a2a30'), -2, 1.4, D / 2 - 2.6);
    box(0.5, 0.25, 0.05, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.6, 0.6) }), -2, 1.55, D / 2 - 2.86);
    const chuck = makeBean(CHUCK, '#ffd23f');
    chuck.root.position.set(1, 0.1, D / 2 - 1.4);
    chuck.root.rotation.y = Math.PI;
    chuck.gun.visible = false;
    chuck.can.visible = false;
    chuck.root.name = 'chuck';
    g.add(chuck.root);
    // Shelves down both sides, stocked: boxes of parts, guns on a rack, clothes on a rail.
    const stock: THREE.Matrix4[] = [];
    const stockCol: THREE.Color[] = [];
    const palette = ['#d8261c', '#2e86de', '#f1c40f', '#27ae60', '#ecf0f1', '#8e44ad', '#e67e22'];
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 - 1.4);
      box(1.2, 2.6, D - 7, lit_('#8a7a64', 0.3), x, 1.3, -0.5);
      for (let shelf = 0; shelf < 3; shelf++) {
        box(1.3, 0.08, D - 7, toon('#a08a6a'), x, 0.5 + shelf * 0.8, -0.5);
        for (let z = -D / 2 + 3.6; z < D / 2 - 4.4; z += 0.55) {
          d.position.set(x - sx * 0.1, 0.5 + shelf * 0.8 + 0.22, z);
          d.rotation.set(0, (z * 13) % 1, 0);
          d.scale.set(0.42, 0.36 + ((z * 7 + shelf) % 0.3), 0.4);
          d.updateMatrix();
          stock.push(d.matrix.clone());
          stockCol.push(new THREE.Color(palette[Math.abs(Math.round(z * 7 + shelf * 3 + sx)) % palette.length]));
        }
      }
    }
    const goods = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.25 }), stock.length);
    stock.forEach((m, i) => {
      goods.setMatrixAt(i, m);
      goods.setColorAt(i, stockCol[i]);
    });
    goods.castShadow = true;
    g.add(goods);
    const sign = (text: string, fg: string, x: number, y: number, z: number, ry: number, w = 3) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: signTexture(text, '#1a1020', fg, 512, 128, 'bold 64px system-ui, sans-serif'), color: new THREE.Color(1.3, 1.3, 1.3) }));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      g.add(m);
    };
    sign('PARTS & GUNS', '#ffd23f', -W / 2 + 2.1, 3.6, -0.5, Math.PI / 2, 3.4);
    sign('THREADS & COMFORTS', '#9fe4ff', W / 2 - 2.1, 3.6, -0.5, -Math.PI / 2, 3.4);
    sign('PAY HERE', '#7cff5b', 0, 3.3, D / 2 - t - 0.08, Math.PI, 3);
    // Outside: the name up in lights over the door, an OPEN sign, marquee bulbs.
    const name = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.92, 2.4), new THREE.MeshBasicMaterial({ map: signTexture(cp.name.toUpperCase(), siege ? '#2a1008' : '#1a0610', siege ? '#ff6a4a' : '#ffd23f', 1024, 128, 'bold 60px system-ui, sans-serif'), color: new THREE.Color(1.5, 1.5, 1.5) }));
    name.position.set(0, h + 1.9, -D / 2 - 0.3);
    name.rotation.y = Math.PI;
    g.add(name);
    sign('OPEN', '#ff5ad0', 4.6, 2.4, -D / 2 - t / 2 - 0.04, Math.PI, 1.8);
    const bulb = (on: boolean) => toon(on ? '#fff5b0' : '#ff9df0', { emissive: on ? '#fff0a0' : '#ff60e0', emissiveIntensity: 1.6 });
    const bulbs = [bulb(true), bulb(false)];
    for (let b = 0; b < 24; b++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), bulbs[b % 2]);
      m.position.set(-W * 0.44 + (b * W * 0.88) / 23, h + 3.3, -D / 2 - 0.35);
      g.add(m);
    }
    // Lit windows each side of the door.
    const lit = toon('#ffcf6a', { emissive: '#ffb340', emissiveIntensity: 1.3 });
    for (const x of [-W * 0.36, -W * 0.2, W * 0.2, W * 0.36]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.4), lit);
      m.position.set(x, 2.6, -D / 2 - t / 2 - 0.03);
      m.rotation.y = Math.PI;
      g.add(m);
    }
    g.updateMatrix();
    const pumpkins = [-3.2, 3.2].map((x) => new THREE.Matrix4().makeTranslation(x, 0, -D / 2 - 1.2).premultiply(g.matrix));
    this.lanterns(pumpkins, into);
    into.add(g);
  }

  /** The driving range: a mat to stand on, white lines down the range, flags at the distances with signs and a ring
   *  painted round each pin. */
  private range(into: THREE.Group) {
    const r = this.route.range;
    const f = { x: -Math.sin(r.h), z: -Math.cos(r.h) };
    const rt = { x: Math.cos(r.h), z: -Math.sin(r.h) };
    const colours = ['#ff3030', '#ffd23f', '#3a9aff', '#ff60e0'];
    GOLF.flags.forEach((dist, k) => {
      const x = r.x + f.x * dist;
      const z = r.z + f.z * dist;
      this.flags.push({ x, z, d: dist });
      const y = this.y(x, z);
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), toon('#f4f4f4'));
      pole.position.y = 2;
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(colours[k]).multiplyScalar(1.4), side: THREE.DoubleSide }));
      flag.position.set(0.7, 3.5, 0);
      flag.name = 'flag';
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(`${dist} m`, 'rgba(0,0,0,0)', colours[k], 256, 64, 'bold 48px system-ui'), transparent: true }));
      tag.scale.set(5, 1.25, 1);
      tag.position.y = 5.4;
      g.add(pole, flag, tag);
      into.add(g);
      // The pin's ring, painted on the grass.
      into.add(drape(new THREE.RingGeometry(GOLF.pin - 0.4, GOLF.pin, 40).rotateX(-Math.PI / 2), x, z, this.y, new THREE.MeshBasicMaterial({ color: new THREE.Color(colours[k]).multiplyScalar(1.2), transparent: true, opacity: 0.7, depthWrite: false })));
    });
    // Lines down each side of the range, and the yardage dashes across it.
    const line = new THREE.MeshBasicMaterial({ color: '#f4f4f4', transparent: true, opacity: 0.55, depthWrite: false });
    for (let dist = 20; dist < RANGE.long; dist += 20)
      for (const sd of [-1, 1]) {
        const x = r.x + f.x * dist + rt.x * sd * RANGE.half * 0.8;
        const z = r.z + f.z * dist + rt.z * sd * RANGE.half * 0.8;
        into.add(drape(new THREE.PlaneGeometry(0.5, 6).rotateX(-Math.PI / 2).rotateY(r.h), x, z, this.y, line));
      }
    // The mat, a ball on a tee, a bucket of balls, and a sign.
    const g = new THREE.Group();
    g.position.set(r.x, this.y(r.x, r.z), r.z);
    g.rotation.y = r.h;
    const mat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 3.2), toon('#3fae4a'));
    mat.position.y = 0.04;
    mat.receiveShadow = true;
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.5, 12), toon('#ffd23f'));
    bucket.position.set(-1.1, 0.25, 0.9);
    const balls = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon('#ffffff'));
    balls.position.set(-1.1, 0.5, 0.9);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('DRIVING RANGE', 'rgba(0,0,0,0)', '#baffc0', 512, 64, 'bold 44px system-ui, sans-serif'), transparent: true }));
    tag.scale.set(4.4, 0.55, 1);
    tag.position.y = 2.6;
    g.add(mat, bucket, balls, tag);
    into.add(g);
  }

  /** The pond (a basin in the ground, water on top) with a dock out to the fishing spot. */
  private pond(into: THREE.Group) {
    const p = this.route.pond;
    const y = this.route.stop.y - 0.3;
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(p.r + 0.6, 48),
      // Pond water, pulled toward whatever this world's air is doing.
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#2f6ea8').lerp(new THREE.Color(this.look.fog[0]), 0.3), transparent: true, opacity: 0.85 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(p.x, y, p.z);
    water.name = 'water';
    into.add(water);
    // Planks from the bank out to the rod.
    const rod = this.route.sites.find((s) => s.kind === 'rod');
    if (!rod) return;
    const dx = rod.x - p.x;
    const dz = rod.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    // From the end at the rod back out past the bank.
    const long = 6;
    const dock = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, long), toon('#8a6238'));
    dock.position.set(rod.x + ux * (long / 2 - 1.2), y + 0.45, rod.z + uz * (long / 2 - 1.2));
    dock.rotation.y = Math.atan2(dx, dz);
    dock.receiveShadow = true;
    into.add(dock);
    for (let k = 0; k <= 3; k++)
      for (const sx of [-0.75, 0.75]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2, 6), toon('#6a4a32'));
        const t = -1.2 + (k / 3) * long;
        post.position.set(rod.x + ux * t + uz * sx, y - 0.3, rod.z + uz * t - ux * sx);
        into.add(post);
      }
    // Lily pads and a few reeds round the edge.
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4;
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.5 + (k % 3) * 0.2, 10, 0.3, Math.PI * 1.8), toon('#3f8a3a'));
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(p.x + Math.cos(a) * p.r * 0.7, y + 0.02, p.z + Math.sin(a) * p.r * 0.7);
      into.add(pad);
    }
  }

  /** The things to use: the slot machine by the shop door, the dock's end, the keg (each under a beam of light). */
  private sites(into: THREE.Group) {
    const metal = toon('#c9c9c9');
    for (const s of this.route.sites) {
      if (s.kind === 'shop' || s.kind === 'tee') continue;
      const g = new THREE.Group();
      g.position.set(s.x, s.kind === 'rod' ? this.route.stop.y + 0.2 : this.y(s.x, s.z), s.z);
      g.rotation.y = this.route.stop.bh;
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        g.add(m);
        return m;
      };
      if (s.kind === 'rod') {
        // The end of the dock: a bucket, a tackle box and a folding chair.
        add(new THREE.CylinderGeometry(0.3, 0.26, 0.5, 10), toon('#3a7ad8'), -0.7, 0.25, 0.3);
        add(new THREE.BoxGeometry(0.6, 0.3, 0.4), toon('#2e8a4a'), -0.6, 0.15, -0.5);
        add(new THREE.BoxGeometry(0.7, 0.08, 0.7), toon('#c83a3a'), 0.9, 0.45, 0.6);
        add(new THREE.BoxGeometry(0.7, 0.7, 0.08), toon('#c83a3a'), 0.9, 0.8, 0.95);
        const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('FISH', 'rgba(0,0,0,0)', '#9fe4ff', 256, 64, 'bold 44px system-ui'), transparent: true }));
        tag.scale.set(2.2, 0.55, 1);
        tag.position.y = 2.3;
        g.add(tag);
      } else if (s.kind === 'keg') {
        // The keg the big one wants.
        g.rotation.y = 0;
        add(new THREE.CylinderGeometry(1, 1, 1.9, 16), toon('#c9c9d2'), 0, 0.95, 0);
        add(new THREE.CylinderGeometry(1.06, 1.06, 0.18, 16), toon('#8a8a96'), 0, 0.5, 0);
        add(new THREE.CylinderGeometry(1.06, 1.06, 0.18, 16), toon('#8a8a96'), 0, 1.4, 0);
        add(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 8), toon('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.6 }), 0, 2.05, 0);
        const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('THE KEG', 'rgba(0,0,0,0)', '#ffe9a0', 256, 64, 'bold 44px system-ui'), transparent: true, depthTest: false }));
        tag.scale.set(2.8, 0.7, 1);
        tag.position.y = 3.2;
        g.add(tag, beam(new THREE.Color(1.8, 1.4, 0.3)));
      } else {
        add(new THREE.BoxGeometry(1.1, 2, 0.9), toon('#6b1d4f'), 0, 1, 0);
        add(new THREE.BoxGeometry(0.85, 0.6, 0.1), toon('#ffe14a', { emissive: '#ffd23f', emissiveIntensity: 1.6 }), 0, 1.45, -0.46);
        add(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), metal, 0.65, 1.3, 0);
        add(new THREE.SphereGeometry(0.11, 8, 6), toon('#ff3030'), 0.65, 1.75, 0);
        const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('SLOTS', 'rgba(0,0,0,0)', '#ffe9a0', 256, 64, 'bold 44px system-ui, sans-serif'), transparent: true }));
        tag.scale.set(2.2, 0.55, 1);
        tag.position.y = 2.7;
        g.add(tag);
      }
      into.add(g);
    }
  }

  private arch(p: { x: number; z: number; h: number; y: number }, text: string, into: THREE.Group) {
    const stone = toon('#4a4654');
    const g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.h;
    for (const k of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9 + FOOTING, 1.6), stone);
      post.position.set(k * (ROAD.half + 1.6), (9 - FOOTING) / 2, 0);
      post.castShadow = true;
      g.add(post);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.4, 0.5) }));
      lamp.position.set(k * (ROAD.half + 1.6), 9.5, 0);
      g.add(lamp);
    }
    const beamM = new THREE.Mesh(new THREE.BoxGeometry(ROAD.half * 2 + 4.8, 1.6, 1.2), stone);
    beamM.position.y = 8.2;
    g.add(beamM);
    // The sign faces the way you come from (the group's +Z).
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(ROAD.half * 2 + 2, 1.3), new THREE.MeshBasicMaterial({ map: signTexture(text, '#14101c', '#ffe9a0', 1024, 128, 'bold 50px system-ui, sans-serif'), color: new THREE.Color(1.4, 1.4, 1.4) }));
    sign.position.set(0, 8.2, 0.62);
    g.add(sign);
    into.add(g);
    return g;
  }

  /** The gate into the next leg (barred until the stop's cleared). */
  private gate(into: THREE.Group) {
    const next = BIOMES[checkpointOf(this.route.seed, this.route.leg + 1).biome].name;
    const g = this.arch(this.route.gate, `NEXT: ${next.toUpperCase()}`, into);
    // The way through: a sheet of light (red while it's shut, the next world's colour once it's open) and the bars.
    this.portal = new THREE.Mesh(new THREE.PlaneGeometry(ROAD.half * 2 + 1.6, 7.4), new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.portal.position.y = 3.7;
    g.add(this.portal);
    this.bars = new THREE.Group();
    const iron = toon('#22222a');
    for (let k = -3; k <= 3; k++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 7.4, 6), iron);
      bar.position.set(k * 1.7, 3.7, 0);
      this.bars.add(bar);
    }
    g.add(this.bars);
  }

  /** The scenery beside one stretch of road, instanced per kind (a few hundred trees are a handful of draw calls). */
  private props(list: readonly Prop[], into: THREE.Group, pumpkins: THREE.Matrix4[]) {
    const by = new Map<PropKind, Prop[]>();
    for (const p of list) {
      const list = by.get(p.kind) ?? [];
      list.push(p);
      by.set(p.kind, list);
    }
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    // Each prop stands on the ground (a little sunk in, so nothing floats on a slope).
    const base = new Map<Prop, number>();
    for (const p of list) base.set(p, this.y(p.x, p.z) - 0.15);
    const at = (p: Prop) => base.get(p)!;
    /** One InstancedMesh per part of a kind: `place` sets the part's transform for prop p (y up from its ground). */
    const parts = (list: Prop[], geo: THREE.BufferGeometry, color: string | ((p: Prop) => string), place: (p: Prop, o: THREE.Object3D) => void, glow = 0) => {
      if (!list.length) return;
      // `glow`: an unlit material brighter than white, so it blooms (mushroom caps, crystals).
      // A Blender model brings its own vertex colours (times the tint).
      const im = new THREE.InstancedMesh(geo, glow ? new THREE.MeshBasicMaterial({ color: '#ffffff' }) : toon('#ffffff', { vertexColors: geo.hasAttribute('color') }), list.length);
      im.castShadow = !glow;
      list.forEach((p, i) => {
        d.position.set(p.x, 0, p.z);
        d.rotation.set(0, p.h, 0);
        d.scale.setScalar(1);
        place(p, d);
        d.position.y += at(p);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        im.setColorAt(i, col.set(typeof color === 'string' ? color : color(p)).multiplyScalar(glow || 1));
      });
      into.add(im);
    };
    const pick = <T>(a: readonly T[], k: number) => a[Math.floor(k * a.length) % a.length];
    const trees = by.get('tree') ?? [];
    const pines = by.get('pine') ?? [];
    const treeTrunk = art('p_tree_trunk');
    const treeTop = art('p_tree_top');
    const pineTrunk = art('p_pine_trunk');
    const pineTop = art('p_pine_top');
    if (treeTrunk && treeTop && pineTrunk && pineTop) {
      // The Blender trees: a trunk in its own colours and a crown tinted by the world (maples in autumn: it's Ontario).
      const tree = (p: Prop, o: THREE.Object3D) => o.scale.setScalar(0.75 + p.s * 0.5);
      parts(trees, treeTrunk, '#ffffff', tree);
      parts(trees, treeTop, (p) => pick(this.look.leaves, p.c), tree);
      const pine = (p: Prop, o: THREE.Object3D) => o.scale.setScalar(0.8 + p.s * 0.35);
      parts(pines, pineTrunk, '#ffffff', pine);
      parts(pines, pineTop, (p) => pick(this.look.pines, p.c), pine);
    } else {
      parts(trees, new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6), '#7a5233', (p, o) => {
        o.position.y = 1.2;
        o.scale.setScalar(0.8 + p.s * 0.6);
      });
      parts(trees, new THREE.IcosahedronGeometry(2, 1), (p) => pick(this.look.leaves, p.c), (p, o) => {
        // Maples in autumn: it's Ontario.
        o.position.y = 3.2 + p.s * 1.2;
        o.scale.setScalar(0.9 + p.s * 0.7);
      });
      parts(pines, new THREE.CylinderGeometry(0.2, 0.3, 1.6, 6), '#6a4a2e', (_, o) => (o.position.y = 0.8));
      parts(pines, new THREE.ConeGeometry(1.7, 5, 7), (p) => pick(this.look.pines, p.c), (p, o) => {
        o.position.y = 3.6 + p.s;
        o.scale.setScalar(0.9 + p.s * 0.5);
      });
    }
    const houses = by.get('house') ?? [];
    parts(houses, new THREE.BoxGeometry(9, 5 + FOOTING, 7), (p) => pick(['#d8cfb8', '#b85c4a', '#e8dcc0', '#8fa6b5', '#c9a77a'], p.c), (_, o) => (o.position.y = (5 - FOOTING) / 2));
    const roofGeo = new THREE.CylinderGeometry(0.01, 5.6, 3, 4, 1);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1.1, 1, 0.85);
    parts(houses, roofGeo, (p) => pick(['#4a3a3a', '#3a4a5a', '#5a3a2a'], p.s), (_, o) => (o.position.y = 6.5));
    // Their windows on the road side: most dark, some still lit.
    const win = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.4, 1.2), new THREE.MeshBasicMaterial({ color: '#ffffff' }), houses.length * 2);
    houses.forEach((p, i) => {
      [-2.3, 2.3].forEach((lx, k) => {
        const lz = -3.52;
        d.position.set(p.x + lx * Math.cos(p.h) + lz * Math.sin(p.h), at(p) + 2.8, p.z - lx * Math.sin(p.h) + lz * Math.cos(p.h));
        d.rotation.set(0, p.h + Math.PI, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        win.setMatrixAt(i * 2 + k, d.matrix);
        win.setColorAt(i * 2 + k, col.set((p.c * 7 + k) % 1 < 0.4 ? '#ffcf6a' : '#1c2030'));
      });
    });
    into.add(win);
    const wrecks = by.get('wreck') ?? [];
    parts(wrecks, new THREE.BoxGeometry(2, 0.9, 4.4), (p) => pick(['#c0392b', '#2e86de', '#8e8e8e', '#27ae60', '#f1c40f', '#ecf0f1'], p.c), (p, o) => {
      o.position.y = 0.65;
      o.rotation.z = (p.s - 0.5) * 0.3;
    });
    parts(wrecks, new THREE.BoxGeometry(1.8, 0.7, 2.2), '#2b2f3a', (p, o) => {
      o.position.y = 1.4;
      o.rotation.z = (p.s - 0.5) * 0.3;
    });
    // Some of the wrecks are still burning.
    const burning = wrecks.filter((p) => p.c < FIRE);
    if (burning.length) {
      const spots = burning.map((p) => new THREE.Vector3(p.x, at(p) + 1.2, p.z));
      into.add(this.fires(spots, 2.6), this.smoke(spots));
    }
    const barrels = by.get('barrel') ?? [];
    parts(barrels, new THREE.CylinderGeometry(0.4, 0.4, 1.1, 10), '#4a5a6a', (_, o) => (o.position.y = 0.55));
    const flame = new THREE.InstancedMesh(new THREE.ConeGeometry(0.35, 1, 7), toon('#ff8a2a', { emissive: '#ff6a00', emissiveIntensity: 1.2 }), barrels.length);
    barrels.forEach((p, i) => {
      d.position.set(p.x, at(p) + 1.55, p.z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      flame.setMatrixAt(i, d.matrix);
    });
    flame.name = 'flames';
    into.add(flame);
    const lamps = by.get('lamp') ?? [];
    parts(lamps, new THREE.CylinderGeometry(0.08, 0.1, 6, 6), '#3a3d44', (_, o) => (o.position.y = 3));
    const lampHead = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.2, 1.4), new THREE.MeshBasicMaterial({ color: '#ffe9a0' }), lamps.length);
    lamps.forEach((p, i) => {
      d.position.set(p.x, at(p) + 6, p.z);
      d.rotation.set(0, p.h, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      lampHead.setMatrixAt(i, d.matrix);
    });
    into.add(lampHead);
    // A pool of warm light under each lamp (painted on the ground, not a real light: cheap, and no recompiles).
    const pool = new THREE.InstancedMesh(new THREE.CircleGeometry(3.2, 20), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.16, depthWrite: false }), lamps.length);
    lamps.forEach((p, i) => {
      d.position.set(p.x, at(p) + 0.25, p.z);
      d.rotation.set(-Math.PI / 2, 0, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      pool.setMatrixAt(i, d.matrix);
    });
    into.add(pool);
    // Dead trees: a bare trunk with crooked branches.
    const dead = by.get('dead') ?? [];
    const branch = (len: number, rx: number, rz: number, y: number) => {
      const c = new THREE.CylinderGeometry(0.06, 0.12, len, 5);
      c.translate(0, len / 2, 0);
      c.rotateX(rx);
      c.rotateZ(rz);
      c.translate(0, y, 0);
      return c;
    };
    const deadGeo = art('p_dead') ?? mergeGeometries([
      new THREE.CylinderGeometry(0.16, 0.32, 4.4, 6).translate(0, 2.2, 0),
      branch(1.8, 0.2, 0.9, 2.6),
      branch(1.5, -0.3, -1.0, 3.1),
      branch(1.2, 0.9, 0.2, 3.6),
      branch(1.0, -0.8, 0.5, 3.9),
    ]);
    parts(dead, deadGeo, (p) => pick(['#3b3030', '#2e2a2a', '#45383a'], p.c), (p, o) => o.scale.setScalar(0.9 + p.s * 0.6));
    // Headstones: a slab with a rounded top, a little crooked.
    const graves = by.get('grave') ?? [];
    const stone = mergeGeometries([new THREE.BoxGeometry(0.8, 0.9, 0.22).translate(0, 0.45, 0), new THREE.CylinderGeometry(0.4, 0.4, 0.22, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0.9, 0)]);
    parts(graves, stone, (p) => pick(['#8a8a96', '#757582', '#9a9aa6'], p.c), (p, o) => (o.rotation.z = (p.s - 0.5) * 0.25));
    // Jack-o'-lanterns.
    for (const p of by.get('pumpkin') ?? []) {
      d.position.set(p.x, at(p) + 0.1, p.z);
      d.rotation.set(0, p.h, 0);
      d.scale.setScalar(0.8 + p.s * 0.6);
      d.updateMatrix();
      pumpkins.push(d.matrix.clone());
    }
    // Cacti: a trunk with two arms.
    const arm = (side: number, y: number) => mergeGeometries([new THREE.CylinderGeometry(0.16, 0.16, 0.9, 7).rotateZ(Math.PI / 2).translate(side * 0.55, y, 0), new THREE.CylinderGeometry(0.16, 0.16, 1.1, 7).translate(side * 0.95, y + 0.5, 0)]);
    parts(by.get('cactus') ?? [], art('p_cactus') ?? mergeGeometries([new THREE.CylinderGeometry(0.28, 0.3, 3.2, 8).translate(0, 1.6, 0), new THREE.SphereGeometry(0.28, 8, 6).translate(0, 3.2, 0), arm(1, 1.4), arm(-1, 2)]), (p) => pick(['#3f8a4a', '#4f9a52', '#3a7a56'], p.c), (p, o) => o.scale.setScalar(0.8 + p.s * 0.8));
    // Giant mushrooms: a pale stem under a cap that glows.
    const shrooms = by.get('shroom') ?? [];
    parts(shrooms, new THREE.CylinderGeometry(0.22, 0.4, 3, 7).translate(0, 1.5, 0), '#d8d0e8', (p, o) => o.scale.setScalar(0.7 + p.s * 1.6));
    parts(shrooms, new THREE.SphereGeometry(1.5, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 2.9, 0), (p) => pick(['#ff4ad0', '#4ad8ff', '#a86bff', '#7cff9a'], p.c), (p, o) => o.scale.setScalar(0.7 + p.s * 1.6), 1.5);
    // Crystals: leaning shards that glow.
    parts(by.get('crystal') ?? [], mergeGeometries([new THREE.OctahedronGeometry(0.8).scale(0.6, 2.6, 0.6).translate(0, 1.6, 0), new THREE.OctahedronGeometry(0.6).scale(0.5, 2, 0.5).rotateZ(0.5).translate(0.7, 1, 0.2), new THREE.OctahedronGeometry(0.5).scale(0.5, 1.6, 0.5).rotateZ(-0.6).translate(-0.6, 0.8, -0.3)]), (p) => pick(['#4affea', '#6ab8ff', '#b88aff'], p.c), (p, o) => o.scale.setScalar(0.8 + p.s * 1.4), 1.25);
    parts(by.get('rock') ?? [], art('p_rock') ?? new THREE.DodecahedronGeometry(1.2, 0).scale(1, 0.7, 0.9).translate(0, 0.5, 0), (p) => pick(['#7a7a86', '#6a6a74', '#8a847a'], p.c), (p, o) => o.scale.setScalar(0.7 + p.s * 0.9));
    // Reeds: a clump of stalks with dark heads.
    const stalk = (x: number, z: number, hgt: number) => mergeGeometries([new THREE.CylinderGeometry(0.03, 0.04, hgt, 4).translate(x, hgt / 2, z), new THREE.CylinderGeometry(0.07, 0.07, 0.35, 5).translate(x, hgt, z)]);
    parts(by.get('reed') ?? [], mergeGeometries([stalk(0, 0, 2.2), stalk(0.3, 0.2, 1.8), stalk(-0.25, 0.3, 2), stalk(0.1, -0.3, 1.6), stalk(-0.3, -0.2, 1.9)]), (p) => pick(['#6a7a3a', '#5a6a34', '#7a7a40'], p.c), (p, o) => o.scale.setScalar(0.8 + p.s * 0.6));
    const hay = by.get('hay') ?? [];
    const hayGeo = new THREE.CylinderGeometry(1, 1, 1.4, 14);
    hayGeo.rotateZ(Math.PI / 2);
    parts(hay, hayGeo, '#e3c46a', (_, o) => (o.position.y = 1));
    const fences = by.get('fence') ?? [];
    parts(fences, new THREE.BoxGeometry(0.1, 0.12, 12), '#a07a50', (_, o) => (o.position.y = 0.9));
    parts(fences, new THREE.BoxGeometry(0.1, 0.12, 12), '#a07a50', (_, o) => (o.position.y = 0.45));
  }

  /** The mess on the road: fallen trees and boulders (solid: steer round), potholes (a jolt) and mud (slow, slippery). */
  private hazards(list: readonly Hazard[], into: THREE.Group) {
    const bark = toon('#5a3c26');
    const ringsMat = toon('#c9a26a');
    const rock = toon('#7a7a86');
    const hole = new THREE.MeshBasicMaterial({ color: '#141418', polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const rim = toon('#55555e', { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    const mud = toon('#4a3522', { transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    const wet = new THREE.MeshBasicMaterial({ color: '#8a7a9a', transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
    /** A decal on the road: a disc squashed to (sx, sz), turned to the hazard's heading, each vertex draped on the
     *  ground (the road can be on a slope). */
    const flat = (r: number, segs: number, mat: THREE.Material, h: Hazard, lift: number, sx = 1, sz = 1, dx = 0, dz = 0) => {
      const geo = new THREE.CircleGeometry(r, segs).rotateX(-Math.PI / 2).scale(sx, 1, sz).rotateY(h.h).translate(h.x + dx, 0, h.z + dz);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) pos.setY(i, this.y(pos.getX(i), pos.getZ(i)) + ROAD_LIFT + lift);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      into.add(m);
    };
    for (const h of list) {
      const y = this.y(h.x, h.z) + ROAD_LIFT;
      if (h.kind === 'log') {
        const g = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, h.r, 9).rotateX(Math.PI / 2), bark);
        trunk.castShadow = true;
        const end = new THREE.Mesh(new THREE.CircleGeometry(0.42, 9), ringsMat);
        end.position.z = h.r / 2 + 0.01;
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.3, 5), bark);
        stub.position.set(0.2, 0.7, -h.r * 0.2);
        stub.rotation.z = -0.5;
        const stub2 = stub.clone();
        stub2.position.set(-0.25, 0.6, h.r * 0.25);
        stub2.rotation.z = 0.6;
        g.add(trunk, end, stub, stub2);
        g.position.set(h.x, y + 0.4, h.z);
        g.rotation.y = h.h;
        into.add(g);
      } else if (h.kind === 'rocks') {
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          const b = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rock);
          b.scale.set(1 + (k % 2) * 0.2, 0.75, 0.95);
          b.rotation.set(k, a, k * 0.5);
          b.position.set(h.x + Math.cos(a) * 1.1, y + 0.45, h.z + Math.sin(a) * 1.1);
          b.castShadow = b.receiveShadow = true;
          into.add(b);
        }
      } else if (h.kind === 'pothole') {
        flat(h.r + 0.25, 12, rim, h, 0.02, 1, 0.8);
        flat(h.r, 12, hole, h, 0.04, 1, 0.8);
      } else {
        // Mud: a long brown wallow across the road, with a sheen of puddles.
        flat(h.r, 22, mud, h, 0.02, 0.75, 1.15);
        for (let k = 0; k < 3; k++) flat(h.r * 0.22, 12, wet, h, 0.05, 1, 1, Math.cos(k * 2.1 + h.h) * h.r * 0.35, Math.sin(k * 2.1 + h.h) * h.r * 0.35);
      }
    }
  }

  /** Jack-o'-lanterns: three instanced parts (body, stem, glowing face). */
  private lanterns(list: readonly THREE.Matrix4[], into: THREE.Group) {
    const n = list.length;
    if (!n) return;
    const body = new THREE.SphereGeometry(0.42, 12, 8).scale(1.15, 0.85, 1.1).translate(0, 0.36, 0);
    const stem = new THREE.CylinderGeometry(0.05, 0.07, 0.18, 5).translate(0, 0.76, 0);
    const face = new THREE.PlaneGeometry(0.62, 0.62).rotateY(Math.PI).translate(0, 0.38, -0.47);
    const parts: [THREE.BufferGeometry, THREE.Material][] = [
      [body, toon('#e8761c', { emissive: '#a03a00', emissiveIntensity: 0.35 })],
      [stem, toon('#3f6b2a')],
      [face, new THREE.MeshBasicMaterial({ map: pumpkinFace(), transparent: true, color: new THREE.Color(1.6, 1.4, 1.1) })],
    ];
    for (const [geo, mat] of parts) {
      const im = new THREE.InstancedMesh(geo, mat, n);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = mat !== parts[2][1];
      into.add(im);
    }
  }

  /**
   * What's on the road to drive through or shoot: scrap, gas cans and repair kits (bobbing, with a tag), stacks of
   * red barrels (they blow), and barricades across the road (smash through).
   */
  private pickups(list: readonly Pickup[], into: THREE.Group) {
    const cash = toon('#b8c0cc', { emissive: '#40505a', emissiveIntensity: 0.6 });
    const cross = toon('#ffffff');
    const kit = toon('#e03a3a');
    const can = toon('#d8261c', { emissive: '#601000', emissiveIntensity: 0.4 });
    const metal = toon('#c9c9c9');
    const red = toon('#d8261c', { emissive: '#500800', emissiveIntensity: 0.5 });
    const stripe = toon('#ffd23f', { emissive: '#604a00', emissiveIntensity: 0.4 });
    const wood = toon('#b88a4a');
    const white = toon('#f4f4f4');
    for (const p of list) {
      const g = new THREE.Group();
      const ground = this.y(p.x, p.z) + ROAD_LIFT;
      let still = false;
      if (p.kind === 'floatie' || p.kind === 'part') {
        // Big, bright and under a beam of light, so you can spot them off the road and go and get them.
        const floatie = p.kind === 'floatie';
        const colour = floatie ? new THREE.Color(1.9, 0.6, 1.3) : new THREE.Color(0.5, 1.9, 0.6);
        if (floatie) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.26, 10, 18), toon('#ff5aa8', { emissive: '#801040', emissiveIntensity: 0.5 }));
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.265, 6, 18, Math.PI / 2), toon('#ffd23f'));
          g.add(ring, band);
        } else {
          // A crate with the part on it: the propeller's blades, a wing, or a tail fin.
          const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 1), wood);
          crate.position.y = -0.5;
          g.add(crate);
          const n = p.n ?? 0;
          if (n === 0) for (let k = 0; k < 3; k++) {
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 0.05).translate(0, 0.6, 0), metal);
            blade.rotation.z = (k / 3) * Math.PI * 2;
            g.add(blade);
          }
          else if (n === 1) g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.7), white));
          else g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.9), white));
        }
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 22, 6, 1, true).translate(0, 10, 0), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
        beam.name = 'beam';
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(floatie ? '🛟 FLOATIE' : `✈ ${PARTS[p.n ?? 0].toUpperCase()}`, 'rgba(0,0,0,0)', floatie ? '#ffc0e8' : '#baffc0', 256, 64, 'bold 34px system-ui, sans-serif'), transparent: true }));
        label.scale.set(2.4, 0.6, 1);
        label.position.y = 1.4;
        g.add(beam, label);
      } else if (p.kind === 'boom') {
        // Three red barrels with a yellow band and a danger sign.
        still = true;
        for (let k = 0; k < 3; k++) {
          const a = k * 2.1;
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 12), red);
          b.position.set(Math.cos(a) * 0.55, 0.58, Math.sin(a) * 0.55);
          b.castShadow = true;
          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.16, 12), stripe);
          band.position.copy(b.position);
          g.add(b, band);
        }
        const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('☢ BOOM', 'rgba(0,0,0,0)', '#ffd23f', 256, 64, 'bold 44px system-ui, sans-serif'), transparent: true }));
        tag.scale.set(1.8, 0.45, 1);
        tag.position.y = 1.8;
        g.add(tag);
      } else if (p.kind === 'planks') {
        // Sawhorses and boards right across the road, and a hand-painted sign.
        still = true;
        g.rotation.y = p.h;
        for (const x of [-ROAD.half + 0.8, -1.6, 1.6, ROAD.half - 0.8]) {
          for (const lean of [-0.35, 0.35]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.12), wood);
            leg.position.set(x, 0.6, lean * 0.6);
            leg.rotation.x = lean;
            g.add(leg);
          }
        }
        for (const y of [0.75, 1.15]) {
          const board = new THREE.Mesh(new THREE.BoxGeometry(ROAD.half * 2 + 0.6, 0.26, 0.08), y > 1 ? white : wood);
          board.position.y = y;
          board.rotation.z = (y - 0.95) * 0.05;
          board.castShadow = true;
          g.add(board);
        }
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.8), new THREE.MeshBasicMaterial({ map: signTexture('TURN BACK', '#f4f0e0', '#c8261c', 512, 128, 'bold 72px system-ui, sans-serif'), side: THREE.DoubleSide }));
        sign.position.set(-1.5, 1.75, 0.06);
        sign.rotation.z = 0.08;
        g.add(sign);
      } else if (p.kind === 'gas') {
        const jerry = art('p_jerry');
        if (jerry) g.add(new THREE.Mesh(jerry, toonArt('#ffffff', { emissive: '#601000', emissiveIntensity: 0.4 })));
        else {
          g.add(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.34), can));
          const handle = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.04, 6, 12, Math.PI), metal);
          handle.position.set(-0.08, 0.39, 0);
          const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.3, 8), metal);
          spout.position.set(0.22, 0.5, 0);
          spout.rotation.z = -0.6;
          g.add(handle, spout);
        }
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('GAS', 'rgba(0,0,0,0)', '#fff6a0', 128, 64, 'bold 44px system-ui, sans-serif') }));
        label.scale.set(0.9, 0.45, 1);
        label.position.set(0, 0.75, 0);
        g.add(label);
      } else if (p.kind === 'scrap') {
        const gear = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.12, 6, 8), cash);
        gear.rotation.x = 0.4;
        g.add(gear);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.5), metal);
        plate.position.y = -0.3;
        plate.rotation.z = 0.2;
        g.add(plate);
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('SCRAP', 'rgba(0,0,0,0)', '#fff6a0', 128, 64, 'bold 36px system-ui, sans-serif') }));
        label.scale.set(0.9, 0.45, 1);
        label.position.set(0, 0.7, 0);
        g.add(label);
      } else {
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.5), kit));
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.52), cross), new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.52), cross));
      }
      const y = still ? ground : ground + 1.2;
      g.position.set(p.x, y, p.z);
      g.userData = { base: p.id * 1.7, y, still };
      this.pickupMeshes.set(p.id, g);
      into.add(g);
    }
  }

  /**
   * Per frame: keeps the road round the bus built (`at`: its road point), pickups bob and spin (and vanish once
   * taken), the fires flicker, the parking ring pulses until you've parked, the gate's bars lift once it's open.
   */
  update(t: number, taken: ReadonlySet<number>, run: { phase: string; done: boolean; train: number; bridge: number }, at: number) {
    this.stream(at);
    this.trial.update(t, run);
    for (const [id, g] of this.pickupMeshes) {
      g.visible = !taken.has(id);
      if (!g.visible || g.userData.still) continue;
      g.rotation.y = t * 2 + g.userData.base;
      g.position.y = g.userData.y + Math.sin(t * 3 + g.userData.base) * 0.15;
    }
    // Four frames of flame in the texture, stepped quickly.
    this.fireMat.map!.offset.x = Math.floor(t * 12) % 4 / 4;
    this.clock.value = t;
    this.ring.visible = run.phase === 'drive' && !run.done;
    this.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
    this.bars.position.y += ((run.done ? 8 : 0) - this.bars.position.y) * 0.06;
    this.portal.material.color.set(run.done ? '#3aff8a' : '#ff2a2a');
    this.portal.material.opacity = 0.3 + Math.sin(t * 3) * 0.1;
  }

  dispose() {
    this.trial.dispose();
    for (const c of [...this.chunks.keys()]) this.drop(c);
    disposeGroup(this.group, this.shared);
    for (const d of this.shared) d.dispose();
    faceTex?.dispose();
    faceTex = null;
  }
}

/** Three crossed blades in a tuft, dark at the root and pale at the tips; normals all straight up, so it's lit like
 *  the ground it grows out of. */
function tuftGeometry() {
  const blades: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const b = new THREE.PlaneGeometry(0.7, 0.55, 1, 2).translate(0, 0.27, 0);
    const pos = b.attributes.position as THREE.BufferAttribute;
    // Pinch the top to a point.
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.5) pos.setX(i, pos.getX(i) * 0.15);
    b.rotateY((k / 3) * Math.PI);
    blades.push(b);
  }
  const geo = mergeGeometries(blades) as THREE.BufferGeometry;
  for (const b of blades) b.dispose();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.55 + (pos.getY(i) / 0.55) * 0.6;
    col.set([k, k, k], i * 3);
    nrm.setXYZ(i, 0, 1, 0);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** The wind: each tuft's tips sway, out of step with its neighbours. */
function swaying<M extends THREE.Material>(m: M, clock: { value: number }) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = clock;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(uTime * 1.9 + root.x * 0.21 + root.z * 0.17) * 0.5 + sin(uTime * 3.3 + root.z * 0.4) * 0.25;
      transformed.x += sway * 0.22 * position.y;
      transformed.z += sway * 0.12 * position.y;`,
    );
  };
  m.customProgramCacheKey = () => 'bd-grass';
  return m;
}

/** Smoke: each puff rises, swells and fades over its own loop (`aPhase` staggers them). */
function rising<M extends THREE.Material>(m: M, clock: { value: number }) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = clock;
    sh.vertexShader = 'uniform float uTime;\nattribute float aPhase;\nvarying float vFade;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float t = fract(uTime * 0.16 + aPhase);
      transformed *= 0.5 + t * 2.4;
      transformed.y += t * 11.0;
      transformed.x += t * t * 4.0;
      vFade = smoothstep(0.0, 0.12, t) * (1.0 - t);`,
    );
    sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n diffuseColor.a *= vFade * 0.75;');
  };
  m.customProgramCacheKey = () => 'bd-smoke';
  return m;
}

/** A soft round puff. */
function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Frees everything in a group (its geometries, materials, textures, instanced buffers) but what's in `keep`. */
function disposeGroup(g: THREE.Object3D, keep: readonly { dispose(): void }[]) {
  const skip = new Set<unknown>(keep);
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    if (m.geometry && !skip.has(m.geometry)) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const x of Array.isArray(mat) ? mat : [mat]) {
      if (skip.has(x)) continue;
      const map = (x as THREE.MeshBasicMaterial).map;
      if (map && !skip.has(map) && map !== faceTex) map.dispose();
      x.dispose();
    }
  });
}

/** A flat shape (already lying in the XZ plane) laid on the ground at (x, z), each vertex draped onto it. */
function drape(geo: THREE.BufferGeometry, x: number, z: number, y: (x: number, z: number) => number, mat: THREE.Material) {
  geo.translate(x, 0, z);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, y(pos.getX(i), pos.getZ(i)) + 0.08);
  return new THREE.Mesh(geo, mat);
}

/** A beam of light over something you can use, so you can find it from across the lot. */
function beam(color: THREE.Color) {
  const geo = new THREE.CylinderGeometry(0.12, 0.12, 14, 6, 1, true).translate(0, 7, 0);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
}

/** Cartoon grass blotches (the vertex colour gives the green; this just breaks it up). */
function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = i % 7 === 0 ? 'rgba(150,120,80,0.35)' : i % 3 ? 'rgba(255,255,230,0.18)' : 'rgba(0,30,0,0.22)';
    const r = 4 + ((i * 37) % 14);
    g.beginPath();
    g.arc((i * 97) % 256, (i * 61) % 256, r, 0, 7);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tarmac: lines down both edges, a broken yellow centre line, a crack or two. */
function roadTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a3a46';
  g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    g.fillRect((i * 53) % 128, (i * 89) % 256, 6, 4);
  }
  g.fillStyle = '#f2f2e8';
  g.fillRect(6, 0, 4, 256);
  g.fillRect(118, 0, 4, 256);
  g.fillStyle = '#ffcc33';
  g.fillRect(61, 0, 6, 150);
  g.strokeStyle = 'rgba(20,20,25,0.6)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(30, 40);
  g.lineTo(44, 70);
  g.lineTo(38, 100);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Four frames of cartoon flame side by side (the material steps through them). */
function fireTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  for (let f = 0; f < 4; f++) {
    const ox = f * 64;
    for (const [col, k] of [['rgba(255,80,0,0.9)', 1], ['rgba(255,170,30,0.95)', 0.68], ['rgba(255,240,170,1)', 0.38]] as const) {
      g.fillStyle = col;
      g.beginPath();
      const w = 26 * k;
      const top = 6 + (f % 2) * 6 + (1 - k) * 18;
      g.moveTo(ox + 32 - w, 62);
      g.quadraticCurveTo(ox + 32 - w * 1.1, 34, ox + 32 + Math.sin(f * 1.7) * 6, top);
      g.quadraticCurveTo(ox + 32 + w * 1.1, 34, ox + 32 + w, 62);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.repeat.set(0.25, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let faceTex: THREE.CanvasTexture | null = null;

/** A jack-o'-lantern's carved face (painted once, shared). */
function pumpkinFace() {
  if (faceTex) return faceTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd24a';
  g.beginPath();
  g.moveTo(14, 26);
  g.lineTo(24, 14);
  g.lineTo(28, 28);
  g.moveTo(50, 26);
  g.lineTo(40, 14);
  g.lineTo(36, 28);
  g.fill();
  g.beginPath();
  g.moveTo(12, 38);
  for (let k = 0; k <= 6; k++) g.lineTo(12 + k * 6.7, k % 2 ? 46 : 38);
  g.lineTo(52, 50);
  g.quadraticCurveTo(32, 60, 12, 50);
  g.fill();
  faceTex = new THREE.CanvasTexture(c);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  return faceTex;
}
