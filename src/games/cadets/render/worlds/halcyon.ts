// Halcyon Prime: a road strung through a canyon of towers four hundred metres tall. At dusk the sun sits at the end of
// it; in the hunt it's midnight, raining, and everything is neon.

import * as THREE from 'three';
import { pick, range } from '../../core/math.ts';
import { newFrame } from '../../core/track.ts';
import { Field, trackMatrix } from '../field.ts';
import { skyMaterial } from '../glsl.ts';
import { Kit, type Look } from '../kit.ts';
import { finish, type Ctx, type Mood, type WorldBuilder } from './world.ts';

export const HALCYON_MOODS: [Mood, Mood] = [
  {
    sun: [0.1, 0.075, -1], sunCol: '#ffb27a', sunPower: 4.4,
    zenith: '#0d3f8f', horizon: '#ff9468', nadir: '#1c2350', glow: '#ff5f22', sky: 1.0,
    fog: { density: 0.0011, fall: 0.0052, base: -40, most: 0.985, tint: '#d2bcec' },
    rim: '#ff9a70', fill: ['#6f9cf0', '#3a3a70', 1.15], env: 0.9,
    grade: { exposure: 1.02, lift: '#0b0616', gain: '#f8f6f4', sat: 1.12, contrast: 0.42, bloom: 0.85, rays: 0.9, raysCol: '#ff9a5a' },
    deck: 'city', strip: ['#2fd8ff', '#ff4f9a'],
  },
  {
    sun: [-0.5, 0.55, -0.7], sunCol: '#8fa8ff', sunPower: 1.1,
    zenith: '#070a1a', horizon: '#2a1a4a', nadir: '#0a0a18', glow: '#3a1a5a', sky: 1.0,
    fog: { density: 0.0021, fall: 0.0038, base: -30, most: 0.985, tint: '#c8d0ff' },
    rim: '#5ad0ff', fill: ['#4a62b0', '#5a2050', 0.85], env: 1.5,
    grade: { exposure: 1.3, lift: '#070318', gain: '#f0f4ff', sat: 1.22, contrast: 0.5, bloom: 1.15, rays: 0, raysCol: '#8fa8ff' },
    deck: 'city', strip: ['#19f0ff', '#ff2f92'],
  },
];

const WALL: Look = { c: '#4a4d5c', rough: 0.55, metal: 0.4, pat: 'window' };
const FRAME: Look = { c: '#5a5d6c', rough: 0.42, metal: 0.65, pat: 'panel' };
const DARK: Look = { c: '#23242e', rough: 0.5, metal: 0.6, pat: 'panel' };
const NEON = (c: string, g = 5): Look => ({ c, glow: g, rough: 0.4 });

/** Rooftop clutter: tanks, vents, dishes, masts with a warning light. */
function roof(k: Kit, y: number, w: number, d: number, r: () => number) {
  for (let i = 0; i < 7; i++) {
    const x = (r() - 0.5) * w * 0.7;
    const z = (r() - 0.5) * d * 0.7;
    const h = 3 + r() * 9;
    if (r() < 0.6) k.box(4 + r() * 8, h, 4 + r() * 8, DARK, x, y + h / 2, z, { b: 0.5 });
    else k.cyl(2 + r() * 3, 2 + r() * 3, h, FRAME, x, y + h / 2, z, { seg: 10 });
  }
  const m = 26 + r() * 30;
  k.cyl(0.9, 0.25, m, FRAME, 0, y + m / 2, 0, { seg: 6 });
  k.ball(1, NEON('#ff3030', 9), 0, y + m, 0, { seg: 8 });
}

/** The tower types. Each stands on y=0 and is about 330 m tall. */
function towers(r: () => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const T = (f: (k: Kit) => void) => {
    const k = new Kit();
    f(k);
    out.push(k.build());
  };
  // Stepped slab with deep vertical fins and lit setbacks.
  T((k) => {
    let y = 0;
    let w = 58;
    let d = 46;
    for (const h of [120, 90, 66, 44]) {
      k.box(w, h, d, WALL, 0, y + h / 2, 0, { b: 1.4 });
      for (let i = -3; i <= 3; i++) {
        k.box(1.6, h + 3, 2.8, FRAME, (i / 3.4) * (w / 2), y + h / 2, d / 2 + 0.8, { b: 0.4 });
        k.box(1.6, h + 3, 2.8, FRAME, (i / 3.4) * (w / 2), y + h / 2, -d / 2 - 0.8, { b: 0.4 });
      }
      for (let i = -2; i <= 2; i++) {
        k.box(2.8, h + 3, 1.6, FRAME, w / 2 + 0.8, y + h / 2, (i / 2.4) * (d / 2), { b: 0.4 });
        k.box(2.8, h + 3, 1.6, FRAME, -w / 2 - 0.8, y + h / 2, (i / 2.4) * (d / 2), { b: 0.4 });
      }
      y += h;
      k.box(w + 5, 3, d + 5, DARK, 0, y, 0, { b: 0.8 });
      k.box(w + 5.4, 0.7, d + 5.4, NEON('#ffb070', 3.2), 0, y - 1.9, 0, { b: 0.2 });
      w *= 0.78;
      d *= 0.8;
    }
    roof(k, y, w, d, r);
  });
  // A twisting tower of rounded floors.
  T((k) => {
    const secs = [];
    for (let i = 0; i <= 18; i++) {
      const u = i / 18;
      secs.push({ z: u * 330, w: 30 - 11 * u * u, h: 24 - 8 * u, n: 4.5, r: 0, x: Math.sin(u * 2.2) * 7, y: Math.cos(u * 2.2) * 6 });
    }
    k.loft(secs, WALL, { seg: 24, rx: -Math.PI / 2 });
    for (let i = 1; i < 11; i++) {
      const u = i / 11;
      k.at(Math.sin(u * 2.2) * 7, u * 330, -Math.cos(u * 2.2) * 6, () => {
        k.loft([{ z: -1.2, w: 32.5 - 11 * u * u, h: 26.5 - 8 * u, n: 4.5 }, { z: 1.2, w: 32.5 - 11 * u * u, h: 26.5 - 8 * u, n: 4.5 }], i % 3 ? FRAME : NEON('#4fe0ff', 2.6), { seg: 24, rx: -Math.PI / 2 });
      });
    }
    roof(k, 330, 24, 20, r);
  });
  // Twins with bridges between them.
  T((k) => {
    for (const sx of [-1, 1]) {
      const h = sx < 0 ? 330 : 285;
      k.box(26, h, 38, WALL, sx * 23, h / 2, 0, { b: 3, tx: 0.86, tz: 0.86 });
      k.box(3, h * 0.96, 8, FRAME, sx * 37, h * 0.48, 0, { b: 0.8, rz: sx * 0.006 });
      k.box(1.1, h * 0.9, 1.1, NEON(sx < 0 ? '#ff4f9a' : '#38e0ff', 4), sx * 9.6, h * 0.48, 18.4, { rz: sx * 0.004 });
      k.box(22, 14, 30, DARK, sx * 23, h + 4, 0, { b: 3, tx: 0.5, tz: 0.6 });
      k.cyl(0.8, 0.2, 40, FRAME, sx * 23, h + 28, 0, { seg: 6 });
      k.ball(1, NEON('#ff3030', 9), sx * 23, h + 48, 0, { seg: 8 });
    }
    for (const y of [90, 165, 235]) {
      k.box(24, 9, 14, WALL, 0, y, 0, { b: 1.5 });
      k.box(24, 1.2, 15, NEON('#ffd9a0', 2.4), 0, y - 5, 0);
    }
  });
  // A spire: stacked drums, collars and a needle.
  T((k) => {
    k.lathe([[30, 0], [30, 70], [26, 74], [26, 140], [21, 146], [21, 205], [15, 214], [15, 262], [8, 280], [6, 320], [1, 390]], WALL, 0, 0, 0, { seg: 18 });
    for (const [y, q] of [[72, 31], [143, 27], [209, 22], [266, 16]] as const) {
      k.ring(q, 1.8, FRAME, 0, y, 0, { rx: Math.PI / 2, seg: 28, side: 6 });
      k.ring(q + 1.5, 0.5, NEON('#7fe9ff', 5), 0, y - 3, 0, { rx: Math.PI / 2, seg: 28, side: 5 });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      k.box(2.4, 210, 6, FRAME, Math.cos(a) * 30, 105, Math.sin(a) * 30, { ry: -a, b: 0.7, tx: 0.7, tz: 0.5 });
    }
    k.ball(1.6, NEON('#ff3030', 10), 0, 392, 0, { seg: 8 });
  });
  // A cluster of hexagonal shafts at different heights.
  T((k) => {
    const hs = [330, 280, 230, 300, 190, 255, 150];
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = i ? Math.cos(a) * 24 : 0;
      const z = i ? Math.sin(a) * 24 : 0;
      k.cyl(13.4, 12.6, hs[i], WALL, x, hs[i] / 2, z, { seg: 6 });
      k.cyl(14.6, 14.6, 4, FRAME, x, hs[i], z, { seg: 6 });
      k.cyl(9, 4, 9, DARK, x, hs[i] + 6, z, { seg: 6 });
      k.cyl(14.9, 14.9, 0.8, NEON(i % 2 ? '#ff5fae' : '#59d8ff', 3.6), x, hs[i] - 3, z, { seg: 6 });
    }
    k.cyl(0.8, 0.2, 60, FRAME, 0, 365, 0, { seg: 6 });
  });
  // The arch: a slab with its heart cut out, garden terraces in the gap.
  T((k) => {
    k.box(24, 300, 44, WALL, -26, 150, 0, { b: 2 });
    k.box(24, 300, 44, WALL, 26, 150, 0, { b: 2 });
    k.box(76, 60, 44, WALL, 0, 322, 0, { b: 3 });
    k.box(80, 4, 48, FRAME, 0, 291, 0, { b: 1 });
    k.box(80, 4, 48, FRAME, 0, 353, 0, { b: 1 });
    for (let i = -2; i <= 2; i++) k.box(1.2, 1, 40, NEON('#ffc070', 4.5), i * 5.4, 288.6, 0);
    for (const y of [60, 130, 200]) {
      k.box(30, 5, 34, DARK, 0, y, 0, { b: 1 });
      for (let i = 0; i < 6; i++) k.ball(4 + r() * 2, { c: '#2f6b45', rough: 0.9, pat: 'organic' }, -11 + i * 4.4, y + 5, (r() - 0.5) * 22, { seg: 8, sy: 0.8 });
    }
    roof(k, 354, 70, 40, r);
  });
  return out;
}

/** Cheap stand-ins for the far rows: the same silhouettes, a tenth of the triangles. */
function farTowers(): THREE.BufferGeometry[] {
  const a = new Kit();
  let y = 0;
  let w = 60;
  for (const h of [130, 100, 70, 40]) {
    a.box(w, h, w * 0.8, WALL, 0, y + h / 2, 0, { b: 1 });
    y += h;
    w *= 0.76;
  }
  a.cyl(1.4, 0.4, 60, DARK, 0, y + 30, 0, { seg: 4 });
  const b = new Kit();
  b.lathe([[28, 0], [28, 120], [22, 126], [22, 220], [14, 230], [10, 300], [1, 380]], WALL, 0, 0, 0, { seg: 9 });
  b.cyl(29, 29, 3, NEON('#7fe9ff', 2.2), 0, 122, 0, { seg: 9 });
  return [a.build(), b.build()];
}

const SIGN_FRAG = /* glsl */ `
varying vec2 vUv; flat varying vec4 vI; varying vec3 vP;
float bar(vec2 p, vec2 c, vec2 h){ vec2 d = abs(p - c) - h; return step(max(d.x, d.y), 0.); }
void main(){
  // Holograms nobody asked for: glyph blocks, a scanning figure or a pulse of rings, in the sponsor's colours.
  vec2 uv = vUv; float k = floor(vI.w * 97.);
  float t = uTime + k;
  uv.x += (step(.985, h11(floor(uv.y * 40.) + floor(t * 12.))) - .5) * .02;
  float m = 0.;
  float kind = mod(k, 4.);
  if (kind < 1.) {
    vec2 g = uv * vec2(4., 9.); vec2 i = floor(g), f = fract(g) - .5;
    float r = h21(i + floor(t * .25) * 3. + k);
    m = max(bar(f, vec2(0.), vec2(.36, .09)) * step(.25, r), bar(f, vec2((r - .5) * .5, 0.), vec2(.08, .36)) * step(.4, h21(i + 9.)));
    m = max(m, bar(f, vec2(0., .28), vec2(.3, .05)) * step(.6, r));
  } else if (kind < 2.) {
    vec2 q = (uv - vec2(.5, .55)) * vec2(1., 2.); float r = length(q);
    m = smoothstep(.06, .0, abs(fract(r * 4. - t * .5) - .5) - .12) * smoothstep(.55, .3, r);
    m = max(m, bar(uv, vec2(.5, .1), vec2(.35, .03)));
  } else if (kind < 3.) {
    float w = sin(uv.x * 14. + t * 2.) * .08 + sin(uv.x * 31. - t * 3.) * .04;
    m = smoothstep(.02, .0, abs(uv.y - .5 - w) - .02) + smoothstep(.02, .0, abs(uv.y - .5 + w * 1.4) - .008);
    m = max(m, step(.5, fract(uv.x * 9.)) * bar(uv, vec2(.5, .88), vec2(.4, .04)));
  } else {
    vec2 q = abs(uv - .5); float d = max(q.x * 1.3, q.y); m = step(fract(d * 6. - t * .6), .4) * step(d, .48);
    m *= .5 + .5 * step(.5, fract((uv.x + uv.y) * 6.));
  }
  float line = .72 + .28 * sin(vUv.y * 420. + uTime * 8.);
  float e = smoothstep(.0, .03, min(min(vUv.x, 1. - vUv.x), min(vUv.y, 1. - vUv.y)));
  float frame = 1. - smoothstep(.006, .016, min(min(vUv.x, 1. - vUv.x), min(vUv.y, 1. - vUv.y)));
  vec3 c = vI.rgb * (m * 2.6 + .12 + frame * 2.) * line * e * (.9 + .1 * sin(t * 37.));
  float dist = length(vP - cameraPosition);
  gl_FragColor = vec4(c * exp(-dist * .0011), 1.);
}`;

export function* buildHalcyon(ctx: Ctx): WorldBuilder {
  const { track, place, rand: r, mats, root, shared, dense, view } = ctx;
  const m = HALCYON_MOODS[ctx.def.mood];
  const night = ctx.def.mood === 1;
  const fields: Field[] = [];
  const own: { dispose(): void }[] = [];
  const wall = mats.uber({ windows: ctx.dense < 0.6 ? true : 'rooms', field: true, panel: 14, rim: 0.35, env: 1 });
  const solid = mats.uber({ field: true, panel: 9, rim: 0.4 });
  const L = track.length;

  // The canyon walls: rows of towers, close ones detailed, far ones plain, their feet lost in the haze far below.
  const near = towers(r).map((g) => new Field(g, wall, { back: 120, front: Math.min(view, 1000) }, true));
  yield 0.2;
  const plain = mats.uber({ windows: true, field: true, panel: 14, rim: 0.35, env: 1 });
  const far = farTowers().map((g) => new Field(g, plain, { back: 60, front: view + 200 }));
  const tint = (): [number, number, number] => {
    const k = range(r, 0.7, 1.25);
    const w = range(r, -0.12, 0.12);
    return [k * (1 + w), k, k * (1 - w)];
  };
  const rows: [number, number, number, number, Field[]][] = [
    [66, 100, 74, 0, near], [118, 168, 84, 30, near], [215, 300, 92, 10, far], [340, 520, 105, 60, far], [560, 900, 150, 0, far],
  ];
  for (const [x0, x1, gap, off, set] of rows) {
    for (const side of [-1, 1]) {
      for (let s = -600 + off + (side > 0 ? gap * 0.5 : 0); s < L + 1500; s += (gap * range(r, 0.8, 1.2)) / (set === far ? dense : 1)) {
        const x = side * range(r, x0, x1);
        const o = place.at(s, x);
        const sc = range(r, 0.85, 1.25);
        const w = 38 * sc;
        if (!place.clear(o.x, o.z, w)) continue;
        const h = range(r, 0.62, 1.18) * (set === far ? 1.25 : 1);
        const f = pick(r, set);
        f.add(s, o.x, o.y - range(r, 210, 240), o.z, o.yaw + Math.floor(r() * 4) * (Math.PI / 2) + range(r, -0.12, 0.12), [sc, h * 1.15, sc], tint(), r());
      }
    }
  }
  for (const f of [...near, ...far]) fields.push(f.done(root));
  yield 0.45;

  // Holographic signs on the canyon walls and over the road.
  const signGeo = new THREE.PlaneGeometry(1, 1);
  const signMat = skyMaterial(shared, {
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute vec4 aInst; varying vec2 vUv; flat varying vec4 vI; varying vec3 vP; void main(){ vUv = uv; vI = aInst; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: SIGN_FRAG,
  });
  own.push(signMat);
  const signs = new Field(signGeo, signMat, { back: 30, front: 800 });
  const inks: [number, number, number][] = [[1, 0.18, 0.5], [0.1, 0.85, 1], [1, 0.55, 0.12], [0.55, 0.35, 1], [0.2, 1, 0.6]];
  for (let s = -500; s < L + 900; s += range(r, 42, 95) / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 42, 58), range(r, 2, 62));
    if (!place.clear(o.x, o.z, 8, o.y - 25, o.y + 25)) continue;
    const h = range(r, 16, 44);
    signs.add(s, o.x, o.y, o.z, o.yaw - side * range(r, 0.45, 1.1), [h * range(r, 0.35, 0.6), h, 1], pick(r, inks), r());
  }
  fields.push(signs.done(root));

  // The road's own bones: pylons underneath, and gantries striding over it.
  const py = new Kit();
  py.box(7, 5, 11, DARK, 0, -6.4, 0, { b: 1 });
  py.both(() => py.box(2.4, 34, 5, FRAME, 11, -20, 0, { b: 0.6, rz: 0.42 }));
  py.box(6, 260, 9, { c: '#3a3c48', rough: 0.6, metal: 0.4, pat: 'panel' }, 0, -160, 0, { b: 1.4 });
  py.both(() => py.box(0.5, 240, 0.5, NEON('#2fd8ff', 3), 3.2, -160, 4.6));
  const pylons = new Field(py.build(), solid, { back: 200, front: 1100 });
  const ga = new Kit();
  ga.both(() => {
    ga.box(2.6, 26, 5, FRAME, 21, 10, 0, { b: 0.6, rz: -0.12, tx: 0.7 });
    ga.box(1, 15, 6.4, DARK, 22.6, 5, 0, { b: 0.3, rz: -0.12 });
    ga.box(0.4, 20, 0.6, NEON('#ff4f9a', 5), 18.9, 10, 2.6, { rz: -0.12 });
    ga.box(8, 2, 4.4, FRAME, 14.5, 23.4, 0, { b: 0.4, rz: 0.12 });
  });
  ga.box(24, 3, 6, FRAME, 0, 24.6, 0, { b: 0.7 });
  ga.box(20, 0.5, 0.6, NEON('#2fd8ff', 6), 0, 23, 2.8);
  ga.box(20, 0.5, 0.6, NEON('#2fd8ff', 6), 0, 23, -2.8);
  for (let i = -3; i <= 3; i++) ga.box(2.2, 1.6, 7, DARK, i * 3.1, 26.4, 0, { b: 0.3 });
  const gantry = new Field(ga.build(), solid, { back: 40, front: 1000 }, true);
  const f = newFrame();
  const mm = new THREE.Matrix4();
  const showy = (s: number, pad: number) => track.within(track.loops, s, pad) || track.within(track.corks, s, pad);
  for (let s = -100; s < L + 1200; s += 95) {
    if (showy(s, 30)) continue;
    const o = place.at(s, 0);
    if (place.clear(o.x, o.z, -18, o.y - 300, o.y - 20)) pylons.add(s, o.x, o.y, o.z, o.yaw, 1, [1, 1, 1], r());
  }
  for (let s = 210; s < L + 1000; s += range(r, 260, 420)) {
    if (place.isOpen(s) || showy(s, 60) || track.within(track.tunnels, s, 20)) continue;
    track.frame(s, f);
    const k = f.half / 16;
    trackMatrix(track, s, 0, 0, mm, f).scale(new THREE.Vector3(k, 1, 1));
    gantry.addMatrix(s, mm, [1, 1, 1], r());
  }
  fields.push(pylons.done(root), gantry.done(root));
  yield 0.6;

  // Tunnels: ribs and light, a covered street with the city showing between.
  const ru = new Kit();
  ru.ring(22, 1.5, FRAME, 0, 3, 0, { arc: Math.PI, seg: 20, side: 6 });
  ru.ring(20.3, 0.35, NEON('#ffb35a', 7), 0, 3, 0, { arc: Math.PI, seg: 20, side: 5 });
  ru.both(() => {
    ru.box(3, 16, 4, DARK, 21.5, -4, 0, { b: 0.5 });
    ru.box(4.6, 9, 11.4, WALL, 23.4, 8, 5.7, { b: 0.4, rz: 0.3 });
    ru.box(4.6, 9, 11.4, FRAME, 16.6, 18.6, 5.7, { b: 0.4, rz: 0.95 });
  });
  const ribs = new Field(ru.build(), wall, { back: 40, front: 700 });
  for (const t of track.tunnels) for (let s = t.s0 + 10; s < t.s1 - 10; s += 12) ribs.addMatrix(s, trackMatrix(track, s, 0, 0, mm, f), [1, 1, 1], r());
  fields.push(ribs.done(root));

  // Skybridges crossing between towers, above and below the road.
  const br = new Kit();
  br.box(150, 8, 12, WALL, 0, 0, 0, { b: 1.2 });
  br.box(152, 1.4, 14, FRAME, 0, 4.6, 0, { b: 0.4 });
  br.box(152, 1.4, 14, FRAME, 0, -4.6, 0, { b: 0.4 });
  br.box(150, 0.4, 0.5, NEON('#ffd29a', 4), 0, -5.6, 5);
  for (let i = -5; i <= 5; i++) br.box(1.2, 11, 13.4, DARK, i * 14, 0, 0, { b: 0.3 });
  const bridges = new Field(br.build(), wall, { back: 60, front: view }, true);
  for (let s = 420; s < L + 900; s += range(r, 200, 380)) {
    const o = place.at(s, 0, r() < 0.6 ? range(r, 42, 110) : -range(r, 36, 90));
    let ok = !place.isOpen(s);
    for (let x = -60; x <= 60; x += 20) ok &&= place.clear(o.x + Math.cos(o.yaw) * x, o.z - Math.sin(o.yaw) * x, -8, o.y - 12, o.y + 12);
    if (ok) bridges.add(s, o.x, o.y, o.z, o.yaw + range(r, -0.35, 0.35), [range(r, 0.9, 1.4), 1, 1], tint(), r());
  }
  fields.push(bridges.done(root));
  yield 0.75;

  // Traffic: streams of lights threading the canyon at every height. The cars move in the shader.
  const car = new THREE.BoxGeometry(1.6, 0.8, 5);
  const traffic = skyMaterial(shared, {
    uniforms: { uNight: { value: night ? 1 : 0.65 } },
    vertexShader: `attribute vec4 aInst; varying vec3 vC; varying vec3 vP; varying float vF; varying vec3 vL; uniform float uTime2;
      void main(){ vec3 p = position; vL = vec3(position.x / .8, position.y / .4, position.z / 2.5); p.xy *= mix(1., .62, smoothstep(.0, 1., p.y) * .6 + .5 * step(2., p.z)); float len = length(instanceMatrix[2].xyz); vec3 dir = instanceMatrix[2].xyz / len;
        float u = fract(aInst.w + aInst.z * uTime2 / len);
        mat4 im = instanceMatrix; vec3 side = normalize(im[0].xyz), up = normalize(im[1].xyz);
        float big = length(im[0].xyz); p *= big;
        vec3 w = im[3].xyz + dir * (u - .5) * len + side * (p.x + aInst.y * 7.) + up * (p.y + aInst.y * 2.) + dir * p.z;
        float head = step(0., p.z); vC = mix(vec3(1., .12, .08), vec3(1., .9, .72), head) * mix(1.4, 4.5, head); vF = smoothstep(0., .06, u) * smoothstep(1., .94, u);
        vP = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
    fragmentShader: `varying vec3 vC; varying vec3 vP; varying float vF; varying vec3 vL; uniform float uNight;
      void main(){ if (vF < .05) discard; float d = length(vP - cameraPosition);
        // Two lights from far away; close to, a car: dark shell, a cabin, lamps at the ends and a glow underneath.
        float cab = step(.1, vL.y) * step(abs(vL.z), .55), end = step(.96, abs(vL.z)) * step(.35, abs(vL.x)) * step(abs(vL.y), .5);
        vec3 body = mix(vec3(.05, .055, .075), vec3(.9, .7, .45) * .5, cab * step(.25, fract(vL.z * 2.5))) + vec3(.1, .6, 1.) * 1.4 * step(vL.y, -.96) + vC * end * 1.6;
        gl_FragColor = vec4(haze(mix(body, vC, smoothstep(70., 220., d)) * vF * uNight * 1.6, vP), 1.); }`,
  });
  traffic.uniforms.uTime2 = shared.uTime;
  own.push(traffic);
  const cars = new Field(car, traffic, { back: 500, front: 1100 });
  const lane = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let s = 0; s < L + 800; s += 210) {
    for (let j = 0; j < 3; j++) {
      const side = r() < 0.5 ? -1 : 1;
      const o = place.at(s + range(r, -80, 80), side * range(r, 48, 150), range(r, -80, 95));
      const cross = r() < 0.3;
      const yaw = o.yaw + (cross ? Math.PI / 2 : range(r, -0.25, 0.25)) + (r() < 0.5 ? Math.PI : 0);
      let ok = true;
      const len = 620;
      for (let d = -len / 2; d <= len / 2; d += 40) ok &&= place.clear(o.x + Math.sin(yaw) * d, o.z + Math.cos(yaw) * d, -2, o.y - 6, o.y + 6);
      if (!ok) continue;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      lane.compose(new THREE.Vector3(o.x, o.y, o.z), q, new THREE.Vector3(1, 1, len));
      const n = Math.round(22 * dense);
      const sp = range(r, 45, 80);
      for (let i = 0; i < n; i++) cars.addMatrix(s, lane, [0, Math.floor(r() * 3) - 1, sp], (i + r() * 0.6) / n);
    }
  }
  // And the traffic you share the street with: bigger, closer, keeping pace with the road on either side.
  for (let s = 60; s < L + 600; s += 190) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 27, 36), range(r, -3, 13));
    const len = 230;
    const yaw = o.yaw + (side > 0 ? 0 : Math.PI);
    let ok = true;
    for (let d = -len / 2; d <= len / 2; d += 12) ok &&= place.clear(o.x + Math.sin(yaw) * d, o.z + Math.cos(yaw) * d, 5, o.y - 12, o.y + 12);
    if (!ok) continue;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    lane.compose(new THREE.Vector3(o.x, o.y, o.z), q, new THREE.Vector3(2.1, 1, len));
    const n = Math.round(6 * dense);
    for (let i = 0; i < n; i++) cars.addMatrix(s, lane, [0, i % 2 ? 0.5 : -0.4, range(r, 40, 60)], (i + r() * 0.5) / n);
  }
  fields.push(cars.done(root));

  // Steam off the vents, lit by whatever is underneath it.
  const steamMat = skyMaterial(shared, {
    transparent: true, depthWrite: false,
    uniforms: { uInk: { value: new THREE.Color(night ? '#5a7cc8' : '#ff9c88') } },
    vertexShader: `attribute vec4 aInst; varying vec2 vUv; varying vec3 vP; flat varying vec4 vI;
      void main(){ vUv = uv; vI = aInst; vec3 c = instanceMatrix[3].xyz; vec3 to = normalize(vec3(cameraPosition.z - c.z, 0., c.x - cameraPosition.x));
        vP = c + to * position.x * length(instanceMatrix[0].xyz) * (.5 + uv.y) + vec3(0., (position.y + .5) * length(instanceMatrix[1].xyz), 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vP; flat varying vec4 vI; uniform vec3 uInk;
      void main(){ float t = uTime * .35 + vI.w * 50.; vec2 p = vec2(vUv.x * 2.2 + sin(vUv.y * 3. + t) * .2, vUv.y * 2.6 - t * 1.5);
        float n = fbm2(p + fbm2(p * 1.7 + t * .3) * .9); float x = abs(vUv.x - .5) * 2.;
        float a = smoothstep(.36, .8, n) * smoothstep(1., .25, x) * smoothstep(0., .1, vUv.y) * smoothstep(1., .3, vUv.y);
        float d = length(vP - cameraPosition); a *= .62 * smoothstep(8., 40., d);
        gl_FragColor = vec4(haze(mix(uInk, vI.rgb, smoothstep(.55, .0, vUv.y)) * (.35 + .5 * n), vP), a); }`,
  });
  own.push(steamMat);
  const steam = new Field(new THREE.PlaneGeometry(1, 1), steamMat, { back: 10, front: 620 });
  for (let s = 40; s < L + 500; s += range(r, 60, 120) / dense) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 25, 46), range(r, -14, 2));
    if (!place.clear(o.x, o.z, 6, o.y - 4, o.y + 34)) continue;
    steam.add(s, o.x, o.y, o.z, 0, [range(r, 14, 26), range(r, 26, 52), 1], pick(r, inks), r());
  }
  fields.push(steam.done(root));

  // The city under the city: a floor of streets and haze far below.
  const floorMat = skyMaterial(shared, {
    vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vP;
      void main(){ vec2 p = vP.xz; vec2 g = abs(fract(p / 90.) - .5) * 90.; float st = min(g.x, g.y); float fw = fwidth(p.x) + fwidth(p.y);
        float road = smoothstep(5. + fw, 2., st); vec2 id = floor(p / 90.);
        float fl = fract((g.x < g.y ? p.y : p.x) / 22. + uTime * (h21(id) - .5) * 2.);
        vec3 c = vec3(.02, .02, .035) + road * mix(vec3(1., .5, .18), vec3(.25, .7, 1.), step(.55, h21(id + 3.))) * (.35 + 1.6 * smoothstep(.75, 1., fl));
        c += vec3(1., .5, .3) * step(.86, h21(floor(p / 6.))) * .45 * smoothstep(9., 2., fw);
        gl_FragColor = vec4(haze(c, vP), 1.); }`,
  });
  own.push(floorMat);
  const floorGeo = new THREE.PlaneGeometry(7000, 7000);
  floorGeo.rotateX(-Math.PI / 2);
  own.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.frustumCulled = false;
  root.add(floor);
  yield 0.9;

  // Something enormous going the other way: capital ships sliding over the rooftops.
  const ship = new Field(liner(), solid, { back: 900, front: view + 900 });
  for (let s = 700; s < L; s += 2300) {
    const side = r() < 0.5 ? -1 : 1;
    const o = place.at(s, side * range(r, 120, 260), range(r, 190, 260));
    ship.add(s, o.x, o.y, o.z, o.yaw + Math.PI + side * 0.35, range(r, 1.2, 1.8), [1, 1, 1], r());
  }
  fields.push(ship.done(root));

  const fr = newFrame();
  let fy = 0;
  return finish(ctx, 'halcyon', m, fields, {
    own,
    tick(s, time, dt, eye) {
      track.frame(s, fr);
      fy = fy === 0 ? fr.py - 230 : fy + (fr.py - 230 - fy) * Math.min(1, dt * 0.4);
      floor.position.set(eye.x, fy, eye.z);
      ship.mesh.position.y = Math.sin(time * 0.2) * 3;
    },
  });
}

/** A city liner: three hundred metres of hull, window decks and engine glow. */
export function liner(): THREE.BufferGeometry {
  const k = new Kit();
  const hull: Look = { c: '#5b5f70', rough: 0.4, metal: 0.7, pat: 'panel' };
  k.loft(
    [{ z: -150, w: 3, h: 2, n: 2.5 }, { z: -120, w: 14, h: 8, n: 3 }, { z: -40, w: 27, h: 14, n: 3.6 }, { z: 60, w: 30, h: 17, n: 4 }, { z: 130, w: 26, h: 15, n: 4 }, { z: 150, w: 20, h: 11, n: 4 }],
    hull, { seg: 22 },
  );
  k.box(30, 12, 150, hull, 0, 18, 40, { b: 3, tx: 0.7, tz: 0.85 });
  k.box(16, 14, 40, hull, 0, 30, 80, { b: 3, tx: 0.6, tz: 0.6 });
  for (let i = 0; i < 5; i++) k.both(() => k.box(0.6, 0.9, 170 - i * 14, { c: '#ffd9a0', glow: 3.5 }, 28.4 - i * 0.6, 6 - i * 3.1, 30, { b: 0.1 }));
  k.both(() => {
    k.box(44, 3, 46, hull, 44, -2, 90, { b: 1, rz: -0.08, tz: 0.6 });
    k.cyl(8, 9.5, 46, hull, 62, -4, 100, { rx: Math.PI / 2, seg: 14 });
    k.cyl(7.4, 7.4, 2, { c: '#6fd8ff', glow: 8 }, 62, -4, 124, { rx: Math.PI / 2, seg: 14 });
    k.cyl(6, 7, 6, hull, 12, 0, 152, { rx: Math.PI / 2, seg: 14 });
    k.cyl(5.8, 5.8, 1, { c: '#6fd8ff', glow: 9 }, 12, 0, 155.4, { rx: Math.PI / 2, seg: 14 });
  });
  for (let i = 0; i < 14; i++) k.box(5 + (i % 3) * 3, 3 + (i % 4), 6 + (i % 5) * 2, hull, ((i * 37) % 30) - 15, 15 + (i % 2) * 2, -70 + i * 11, { b: 0.5 });
  return k.build();
}
