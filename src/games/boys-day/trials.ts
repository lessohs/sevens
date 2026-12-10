// The leg's trial, drawn (route.ts `Trial` has what each is): the lake with its water, the trestle over the gorge
// with its rails, ties and timber legs (and the train that comes up behind you), or the canyon with its ramp, the
// broken bridge's ends, the drawbridge you crank down and its winch. Built once per leg, like the pit stop.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { signTexture, toon } from './models.ts';
import { ROAD, TRIAL, groundAt, type RoadPoint, type Route } from './route.ts';
import type { Look } from './sky.ts';

/** Rails sit this far either side of the centre line; the train's cars are this far apart (m). */
const GAUGE = 0.75;
const CAR = 13;

export class TrialScene {
  readonly group = new THREE.Group();
  private water: THREE.ShaderMaterial | null = null;
  private train: THREE.Group | null = null;
  private puffs: THREE.Sprite[] = [];
  private bridge: THREE.Group | null = null;
  private bridgeTilt = 0;
  private wheel: THREE.Object3D | null = null;

  constructor(
    private route: Route,
    private look: Look,
  ) {
    const t = route.trial;
    if (t.kind === 'water') this.lake();
    else if (t.kind === 'rail') this.trestle();
    else this.canyon();
  }

  private y = (x: number, z: number, deck = true) => groundAt(this.route, x, z, -1, deck);

  /** Road point at distance `s` along the road, eased between points (for the train). */
  private along(s: number) {
    const road = this.route.road;
    const f = Math.max(0, Math.min(road.length - 1.001, s / ROAD.step));
    const i = Math.floor(f);
    const k = f - i;
    const a = road[i];
    const b = road[i + 1];
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, y: a.y + (b.y - a.y) * k, h: a.h + (b.h - a.h) * k };
  }

  /** A sign on two posts by the road at road point `i`, on side `side`. */
  private sign(i: number, side: number, text: string, fg = '#1a1a1a', bg = '#ffd23f') {
    const p = this.route.road[Math.max(0, i)];
    const g = new THREE.Group();
    const x = p.x + Math.cos(p.h) * side * (ROAD.half + 2.2);
    const z = p.z - Math.sin(p.h) * side * (ROAD.half + 2.2);
    g.position.set(x, this.y(x, z), z);
    g.rotation.y = p.h;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.6), new THREE.MeshBasicMaterial({ map: signTexture(text, bg, fg, 512, 192, 'bold 46px system-ui, sans-serif'), side: THREE.DoubleSide }));
    board.position.y = 2.6;
    // Faces the traffic coming (the road runs on down -Z).
    board.rotation.y = 0;
    g.add(board);
    for (const k of [-1.6, 1.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6), toon('#5a5a62'));
      post.position.set(k, 1.2, 0.02);
      g.add(post);
    }
    this.group.add(g);
  }

  // -------------------------------------------------------------------------------------------
  // The lake

  /**
   * The water: a sheet over the lake's bed, shaded in its shader (ripples that catch the moon, deep in the middle,
   * pale and foamy where it's shallow, the sky in it at a glance), with the road running on under it.
   */
  private lake() {
    const t = this.route.trial;
    const road = this.route.road;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = t.i0 - 16; i <= t.i1 + 16; i++) {
      const p = road[i];
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    const pad = TRIAL.water.spread + 30;
    x0 -= pad;
    x1 += pad;
    z0 -= pad;
    z1 += pad;
    const step = 4;
    const nx = Math.ceil((x1 - x0) / step);
    const nz = Math.ceil((z1 - z0) / step);
    const pos: number[] = [];
    const depth: number[] = [];
    let hint = t.i0;
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const x = x0 + i * step;
        const z = z0 + j * step;
        const g = groundAt(this.route, x, z, hint);
        pos.push(x, t.y, z);
        depth.push(t.y - g);
      }
    void hint;
    hint = 0;
    const idx: number[] = [];
    const at = (i: number, j: number) => j * (nx + 1) + i;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
        // Only where there's water (or nearly).
        if (q.every((k) => depth[k] < -0.6)) continue;
        idx.push(q[0], q[2], q[1], q[1], q[2], q[3]);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setIndex(idx);
    const sky = new THREE.Color(this.look.sky[2]);
    const deep = new THREE.Color('#1a5a7a').lerp(new THREE.Color(this.look.fog[0]), 0.2);
    const shallow = new THREE.Color('#4fb8c0').lerp(new THREE.Color(this.look.ground[0]), 0.15);
    this.water = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uSky: { value: sky.multiplyScalar(1.8).addScalar(0.08) },
          uDeep: { value: deep },
          uShallow: { value: shallow },
          uMoon: { value: new THREE.Color(this.look.light[0]) },
          uLight: { value: new THREE.Vector3(-60, 90, -40).normalize() },
        },
      ]),
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      transparent: true,
      fog: true,
      depthWrite: false,
    });
    const sheet = new THREE.Mesh(geo, this.water);
    sheet.renderOrder = 2;
    sheet.frustumCulled = false;
    this.group.add(sheet);
    // A car half under, an oil drum or two adrift, buoys marking the road under the water.
    const red = toon('#d8261c', { emissive: '#600800', emissiveIntensity: 0.5 });
    for (let i = t.i0 + 2; i < t.i1; i += 4) {
      const p = road[i];
      for (const side of [-1, 1]) {
        const x = p.x + Math.cos(p.h) * side * (ROAD.half + 0.6);
        const z = p.z - Math.sin(p.h) * side * (ROAD.half + 0.6);
        const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), red);
        buoy.position.set(x, t.y + 0.1, z);
        buoy.name = 'bob';
        buoy.userData.k = i + side;
        this.group.add(buoy);
      }
    }
    const car = toon('#4a6a8a');
    for (const [i, side] of [
      [t.i0 + 9, 1],
      [t.i0 + 22, -1],
    ] as const) {
      const p = road[i];
      const x = p.x + Math.cos(p.h) * side * 13;
      const z = p.z - Math.sin(p.h) * side * 13;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1.4, 4.4), car);
      body.position.set(x, t.y - 0.3, z);
      body.rotation.set(0.35, p.h + 0.8 * side, 0.2);
      this.group.add(body);
    }
    this.sign(t.i0 - 14, 1, '⚠ FLOODED · FLOATIES ONLY');
    this.sign(t.i0 - 40, -1, '🛟 FLOATIES REQUIRED AHEAD');
  }

  // -------------------------------------------------------------------------------------------
  // The trestle

  /** A strip along the road from `i0` to `i1`, `l0` to `l1` m right of the centre line, `top` above the road, `deep` thick. */
  private strip(i0: number, i1: number, l0: number, l1: number, top: number, deep: number) {
    const road = this.route.road;
    const pos: number[] = [];
    const idx: number[] = [];
    const put = (p: RoadPoint, l: number, y: number) => pos.push(p.x + Math.cos(p.h) * l, p.y + y, p.z - Math.sin(p.h) * l);
    for (let i = i0; i <= i1; i++) {
      const p = road[i];
      put(p, l0, top);
      put(p, l1, top);
      put(p, l0, top - deep);
      put(p, l1, top - deep);
      if (i > i0) {
        const a = (i - i0 - 1) * 4;
        const b = a + 4;
        // Top, the two sides, the underside.
        idx.push(a, b, a + 1, a + 1, b, b + 1);
        idx.push(a + 2, b + 2, a, a, b + 2, b);
        idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
        idx.push(a + 3, b + 3, a + 2, a + 2, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * The trestle: a timber deck along the ridge's crest, the rails on it (and on the road leading up to it), ties
   * under them, timber legs braced all the way down into the gorge, red lamps on the edges. And the train.
   */
  private trestle() {
    const t = this.route.trial;
    const road = this.route.road;
    const half = TRIAL.rail.half;
    const timber = toon('#6a4a30');
    const steel = toon('#9aa0aa');
    const deck = new THREE.Mesh(this.strip(t.i0, t.i1, -half, half, 0.02, 0.5), timber);
    deck.receiveShadow = deck.castShadow = true;
    this.group.add(deck);
    const from = t.i0 - 30;
    const to = Math.min(road.length - 2, t.i1 + 20);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(this.strip(from, to, side * GAUGE - 0.07, side * GAUGE + 0.07, 0.28, 0.18), steel);
      this.group.add(rail);
    }
    // Ties every metre and a bit.
    const ties: THREE.Matrix4[] = [];
    const d = new THREE.Object3D();
    for (let s = road[from].s; s < road[to].s; s += 1.2) {
      const p = this.along(s);
      d.position.set(p.x, p.y + 0.12, p.z);
      d.rotation.set(0, p.h, 0);
      d.updateMatrix();
      ties.push(d.matrix.clone());
    }
    const tieMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.16, 0.3), toon('#3a2a1e'), ties.length);
    ties.forEach((m, i) => tieMesh.setMatrixAt(i, m));
    tieMesh.receiveShadow = true;
    this.group.add(tieMesh);
    // The legs: a pair of posts every other road point, splayed, braced in X's down to the gorge's floor.
    const posts: THREE.Matrix4[] = [];
    const braces: THREE.Matrix4[] = [];
    const lamps: THREE.Matrix4[] = [];
    for (let i = t.i0 + 1; i < t.i1; i += 2) {
      const p = road[i];
      const r = { x: Math.cos(p.h), z: -Math.sin(p.h) };
      const top = p.y - 0.5;
      let low = top;
      for (const side of [-1, 1]) {
        const fx = p.x + r.x * side * (half + 2.5);
        const fz = p.z + r.z * side * (half + 2.5);
        low = Math.min(low, this.y(fx, fz, false));
      }
      const tall = Math.max(1, top - low + 2);
      for (const side of [-1, 1]) {
        // From under the deck's edge, splayed out to its foot.
        const tx = p.x + r.x * side * (half - 0.3);
        const tz = p.z + r.z * side * (half - 0.3);
        const lean = Math.atan2(2.8, tall) * side;
        d.position.set(tx + r.x * side * 1.4, top - tall / 2, tz + r.z * side * 1.4);
        d.rotation.set(0, p.h, -lean);
        d.scale.set(1, tall, 1);
        d.updateMatrix();
        posts.push(d.matrix.clone());
      }
      // X braces between the pair, every eight metres down.
      for (let y = top - 4; y > low + 2; y -= 8) {
        const w = 2 * (half + 1.4 * ((top - y) / tall));
        for (const k of [-1, 1]) {
          d.position.set(p.x, y, p.z);
          d.rotation.set(0, p.h, Math.atan2(8, w) * k);
          d.scale.set(1, Math.hypot(w, 8), 1);
          d.updateMatrix();
          braces.push(d.matrix.clone());
        }
      }
      if ((i - t.i0) % 6 === 1)
        for (const side of [-1, 1]) {
          d.position.set(p.x + r.x * side * (half - 0.15), p.y + 0.5, p.z + r.z * side * (half - 0.15));
          d.rotation.set(0, 0, 0);
          d.scale.setScalar(1);
          d.updateMatrix();
          lamps.push(d.matrix.clone());
        }
    }
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], shadow = true) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.count = list.length;
      im.castShadow = shadow;
      im.receiveShadow = true;
      this.group.add(im);
    };
    inst(new THREE.BoxGeometry(0.4, 1, 0.4), timber, posts);
    inst(new THREE.BoxGeometry(0.16, 1, 0.16), toon('#584028'), braces, false);
    inst(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.3, 0.2) }), lamps, false);
    this.sign(t.i0 - 12, 1, '⚠ TRESTLE · NO AUTOPILOT');
    this.sign(t.i0 - 34, -1, '🚂 TRAINS ON THE LINE');
    this.makeTrain();
  }

  /** The zombie train: a black locomotive with a glaring headlight, its cars with zombies riding on the roofs. */
  private makeTrain() {
    const g = new THREE.Group();
    const black = toon('#22222a');
    const red = toon('#a8261c');
    const brass = toon('#c8a040', { emissive: '#503a10', emissiveIntensity: 0.4 });
    const loco = new THREE.Group();
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 7, 16).rotateX(Math.PI / 2), black);
    boiler.position.set(0, 2.3, 1.5);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 3.2), red);
    cab.position.set(0, 2.8, 6);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.25, 3.6), black);
    roof.position.set(0, 4.5, 6);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.3, 1.6, 10), black);
    stack.position.set(0, 4.1, -0.8);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 16).rotateX(Math.PI / 2), brass);
    band.position.set(0, 2.3, -0.5);
    const catcher = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.6, 4, 1).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4), red);
    catcher.scale.set(1, 0.6, 1);
    catcher.position.set(0, 0.8, -2.6);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 1.6) }));
    lamp.position.set(0, 3, -2.05);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.6, 1.3, 0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(9, 9, 1);
    glow.position.copy(lamp.position);
    // A skull painted on the smokebox.
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ map: signTexture('☠', 'rgba(0,0,0,0)', '#f4f0e0', 128, 128, 'bold 110px system-ui'), transparent: true }));
    face.position.set(0, 2.2, -2.02);
    face.rotation.y = Math.PI;
    loco.add(boiler, cab, roof, stack, band, catcher, lamp, glow, face);
    for (const z of [-1, 1.5, 4, 6.5])
      for (const x of [-1.15, 1.15]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.3, 14).rotateZ(Math.PI / 2), red);
        w.position.set(x, 0.75, z);
        loco.add(w);
      }
    loco.name = 'car';
    g.add(loco);
    const zombie = toon('#7fb069');
    for (let c = 1; c <= 2; c++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(3, 2.8, 11), c === 1 ? toon('#5a3a2a') : toon('#3a4a5a'));
      body.position.y = 2.3;
      car.add(body);
      // Zombies riding on the roof, arms up.
      for (let k = 0; k < 3; k++) {
        const z = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.8, 3, 8), zombie);
        z.position.set((k - 1) * 0.8, 4.3, -3 + k * 3);
        car.add(z);
      }
      car.name = 'car';
      g.add(car);
    }
    for (const c of g.children) c.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    g.visible = false;
    this.train = g;
    this.group.add(g);
    // Smoke puffing from the stack.
    for (let k = 0; k < 8; k++) {
      const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#4a4448', transparent: true, depthWrite: false, opacity: 0.6 }));
      p.visible = false;
      this.puffs.push(p);
      this.group.add(p);
    }
  }

  // -------------------------------------------------------------------------------------------
  // The canyon

  /**
   * The canyon: a timber ramp up to the lip, the broken bridge's twisted girders sticking out of both sides, the old
   * drawbridge standing straight up on the near side (crank the winch and it comes down), signs.
   */
  private canyon() {
    const t = this.route.trial;
    const road = this.route.road;
    const timber = toon('#7a5a38');
    const steel = toon('#7a6a5a');
    const ramp = new THREE.Mesh(this.strip(t.i0 - TRIAL.gap.ramp, t.i0, -ROAD.half + 0.4, ROAD.half - 0.4, 0.18, 1.2), timber);
    ramp.receiveShadow = ramp.castShadow = true;
    this.group.add(ramp);
    // Hazard chevrons on the ramp's lip.
    const lipP = road[t.i0];
    const chev = new THREE.Mesh(new THREE.PlaneGeometry(ROAD.half * 2, 0.6), new THREE.MeshBasicMaterial({ map: stripeTexture(), side: THREE.DoubleSide }));
    chev.position.set(lipP.x, lipP.y + 0.5, lipP.z);
    chev.rotation.y = lipP.h;
    this.group.add(chev);
    // The bridge's broken ends: girders sticking out over the drop, bent down.
    for (const [i, dir] of [
      [t.i0, 1],
      [t.i1, -1],
    ] as const) {
      const p = road[i];
      for (const side of [-1, 1]) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 9), steel);
        const r = { x: Math.cos(p.h), z: -Math.sin(p.h) };
        const f = { x: -Math.sin(p.h), z: -Math.cos(p.h) };
        g.position.set(p.x + r.x * side * (ROAD.half + 0.6) + f.x * dir * 3.5, p.y - 0.8, p.z + r.z * side * (ROAD.half + 0.6) + f.z * dir * 3.5);
        g.rotation.set(dir * 0.35 * (side > 0 ? 1 : 0.6), p.h, side * 0.1);
        g.castShadow = true;
        this.group.add(g);
      }
    }
    // The drawbridge, hinged at the near lip: straight up until it's cranked down.
    const len = road[t.i1].s - road[t.i0].s;
    const pivot = new THREE.Group();
    pivot.position.set(lipP.x, lipP.y, lipP.z);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = lipP.h;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(ROAD.half * 2, 0.5, len), timber);
    deck.position.set(0, -0.25, -len / 2);
    deck.castShadow = deck.receiveShadow = true;
    pivot.add(deck);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, len), steel);
      rail.position.set(side * (ROAD.half - 0.1), 0.4, -len / 2);
      pivot.add(rail);
    }
    this.bridge = pivot;
    this.bridgeTilt = Math.atan2(road[t.i0].y - road[t.i1].y, len);
    this.group.add(pivot);
    // The winch: a post, a big wheel with spokes, a chain up to the drawbridge.
    if (t.winch) {
      const w = new THREE.Group();
      w.position.set(t.winch.x, this.y(t.winch.x, t.winch.z), t.winch.z);
      w.rotation.y = lipP.h;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.2, 0.7), timber);
      post.position.y = 1.1;
      const wheel = new THREE.Group();
      wheel.position.set(-0.6, 1.7, 0);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.08, 6, 20).rotateY(Math.PI / 2), steel);
      wheel.add(rim);
      for (let k = 0; k < 4; k++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.8, 0.06), steel);
        spoke.rotation.x = (k / 4) * Math.PI;
        wheel.add(spoke);
      }
      this.wheel = wheel;
      const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.8, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.4, 0.4), transparent: true, opacity: 0.7, depthWrite: false }));
      ring.position.y = 0.08;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 16, 6, 1, true).translate(0, 8, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.4, 0.4), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('WINCH', 'rgba(0,0,0,0)', '#ffe9a0', 256, 64, 'bold 44px system-ui'), transparent: true }));
      tag.scale.set(2.6, 0.65, 1);
      tag.position.y = 3.4;
      w.add(post, wheel, ring, beam, tag);
      this.group.add(w);
    }
    this.sign(t.i0 - 16, 1, '⚠ BRIDGE OUT');
    this.sign(t.i0 - 40, -1, '✈ WINGS OR WINCH');
  }

  /**
   * Per frame: the water's ripples, the buoys bobbing, the train where the host says it is (`run.train`, road
   * distance), the drawbridge as far down as it's been cranked.
   */
  update(t: number, run: { train: number; bridge: number }) {
    if (this.water) this.water.uniforms.uTime.value = t;
    for (const o of this.group.children) if (o.name === 'bob') o.position.y = this.route.trial.y + 0.1 + Math.sin(t * 1.6 + o.userData.k) * 0.12;
    if (this.train) {
      const on = run.train >= 0;
      this.train.visible = on;
      this.train.children.forEach((car, k) => {
        if (!on) return;
        const p = this.along(run.train - 4 - k * CAR);
        car.position.set(p.x, p.y + 0.28, p.z);
        car.rotation.set(0, p.h, 0);
      });
      const stack = this.train.children[0];
      this.puffs.forEach((puff, k) => {
        puff.visible = on;
        if (!on) return;
        const u = (t * 0.9 + k / this.puffs.length) % 1;
        const top = stack.localToWorld(new THREE.Vector3(0, 5, -0.8));
        puff.position.set(top.x, top.y + u * 6, top.z);
        puff.scale.setScalar(1.5 + u * 5);
        (puff.material as THREE.SpriteMaterial).opacity = 0.6 * (1 - u);
      });
    }
    if (this.bridge) {
      // Up (standing straight up over the lip) to down (spanning the canyon).
      const k = Math.max(0, Math.min(1, run.bridge));
      this.bridge.rotation.x = (1 - k) * (Math.PI / 2) - this.bridgeTilt * k;
      if (this.wheel) this.wheel.rotation.x = k * 40;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of mat ? (Array.isArray(mat) ? mat : [mat]) : []) {
        (x as THREE.MeshBasicMaterial).map?.dispose();
        x.dispose();
      }
    });
  }
}

const WATER_VERT = /* glsl */ `
  attribute float aDepth;
  uniform float uTime;
  varying float vDepth;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vDepth = aDepth;
    vec3 p = position;
    p.y += (sin(p.x * 0.35 + uTime * 1.3) + sin(p.z * 0.28 - uTime * 1.1)) * 0.05;
    vWorld = p;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSky, uDeep, uShallow, uMoon, uLight;
  varying float vDepth;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  void main() {
    // Ripples: a few waves running different ways, their slopes give the surface's tilt.
    vec2 q = vWorld.xz;
    float t = uTime;
    vec2 g = vec2(0.0);
    g += vec2(0.35, 0.0) * cos(q.x * 0.35 + t * 1.3);
    g += vec2(0.0, -0.28) * cos(q.y * 0.28 - t * 1.1);
    g += vec2(0.6, 0.6) * 0.5 * cos(dot(q, vec2(0.6, 0.6)) * 1.1 + t * 2.1);
    g += vec2(-0.9, 0.4) * 0.3 * cos(dot(q, vec2(-0.9, 0.4)) * 1.7 - t * 2.7);
    vec3 n = normalize(vec3(-g.x * 0.18, 1.0, -g.y * 0.18));
    vec3 view = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - max(dot(n, view), 0.0), 4.0);
    float d = clamp(vDepth / 3.5, 0.0, 1.0);
    vec3 col = mix(uShallow, uDeep, d);
    col = mix(col, uSky, fres * 0.85);
    // The moon's glint on the ripples.
    vec3 h = normalize(uLight + view);
    col += uMoon * pow(max(dot(n, h), 0.0), 120.0) * 3.0;
    // A faint shimmer of its own so the lake reads even on the darkest night.
    col += vec3(0.05, 0.12, 0.16) * (0.6 + 0.4 * sin(q.x * 0.9 + q.y * 0.7 + t * 1.5));
    // Foam where it's shallow, broken up by the ripples.
    float foam = smoothstep(0.55, 0.0, vDepth) * (0.6 + 0.4 * sin(q.x * 2.3 + q.y * 1.9 + t * 2.0));
    col = mix(col, vec3(0.92, 0.96, 1.0), clamp(foam, 0.0, 1.0) * 0.8);
    float alpha = mix(0.72, 0.96, max(fres, d)) * smoothstep(-0.4, 0.05, vDepth);
    gl_FragColor = vec4(col, alpha);
    #include <fog_fragment>
  }`;

/** A soft round glow (headlights, smoke). */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Black and yellow hazard stripes. */
function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd23f';
  g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#1a1a1a';
  for (let x = -32; x < 256; x += 32) {
    g.beginPath();
    g.moveTo(x, 32);
    g.lineTo(x + 16, 32);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 16, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

void mergeGeometries;
