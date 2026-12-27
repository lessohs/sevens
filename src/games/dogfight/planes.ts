// The planes: seven real shapes from 1917 to 1950, a little chubby, built from curves and painted on a canvas (panel
// lines, rivets, roundels, a shark's grin). Every pilot's plane wears their colour. They all fit the same solids.

import * as THREE from 'three';
import type { Air } from './air.ts';
import { Kit } from './props.ts';
import { PLANES } from './rules.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** One slice of a body: how far back, half width, half height, middle height, and how square it is (2 round, 4 boxy). */
type Slice = [z: number, w: number, h: number, y: number, sq?: number];

function mixAt(list: Slice[], f: number): Slice {
  const i = Math.min(list.length - 2, Math.floor(f)), k = f - i, p = [list[Math.max(0, i - 1)], list[i], list[i + 1], list[Math.min(list.length - 1, i + 2)]];
  return [0, 1, 2, 3, 4].map((c) => {
    const [a, b, d, e] = p.map((s) => s[c] ?? 2.2);
    const v = 0.5 * (2 * b + (d - a) * k + (2 * a - 5 * b + 4 * d - e) * k * k + (3 * b - a - 3 * d + e) * k * k * k);
    return c === 0 ? b + (d - b) * k : Math.max(0.01, c === 3 ? v + 9 : v) - (c === 3 ? 9 : 0);
  }) as Slice;
}

/** A body: slices joined by smooth curves, nose to tail. */
function hull(list: Slice[], x = 0, rings = 42, sides = 26): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], z0 = list[0][0], z1 = list[list.length - 1][0];
  for (let i = 0; i <= rings; i++) {
    const [z, w, h, y, sq = 2.2] = mixAt(list, (i / rings) * (list.length - 1));
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2, s = Math.sin(a), c = -Math.cos(a), k = 1 / Math.pow(Math.pow(Math.abs(s), sq) + Math.pow(Math.abs(c), sq), 1 / sq);
      pos.push(x + s * k * w, y + c * k * h, z);
      uv.push(((z - z0) / (z1 - z0)) * 0.5, 1 - Math.abs(1 - (j / sides) * 2));
      if (i < rings && j < sides) {
        const q = i * (sides + 1) + j, n = q + sides + 1;
        idx.push(q, q + 1, n, q + 1, n + 1, n);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The seam runs along the belly: same normal on both sides of it.
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i <= rings; i++) {
    const a = i * (sides + 1), b = a + sides, v = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

/** Where a wing is at `t` (0 root .. 1 tip): out, up, leading edge, front to back, thickness. */
type Span = (t: number) => { x: number; y: number; z: number; c: number; th: number };
const PROFILE = [[1, 0], [0.82, 0.32], [0.6, 0.72], [0.38, 0.98], [0.2, 0.92], [0.07, 0.6], [0, 0], [0.07, -0.42], [0.2, -0.55], [0.4, -0.5], [0.65, -0.3], [0.85, -0.12], [1, 0]] as const;

/** One wing (or tail, or fin: `up` stands it on end). `v0`..`v1` is its strip of the paint. */
function wing(f: Span, side: number, up = false, v0 = 0.42, v1 = 1, n = 16): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], m = PROFILE.length;
  for (let i = 0; i <= n + 1; i++) {
    const t = Math.min(1, i / n), s = f(t), cap = i > n;
    for (const [cx, cy] of PROFILE) {
      const z = s.z + s.c * (cap ? 0.35 + (cx - 0.35) * 0.05 : cx), th = cy * s.th * (cap ? 0.05 : 1);
      if (up) pos.push(th + s.y, s.x, z);
      else pos.push(side * s.x, s.y + th, z);
      uv.push(0.5 + t * 0.5, v1 - (v1 - v0) * cx);
    }
  }
  for (let i = 0; i <= n; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + m;
    if (side > 0 !== up) idx.push(a, a + 1, b, a + 1, b + 1, b);
    else idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const taper = (half: number, root: number, tip: number, o: { y?: number; z?: number; rise?: number; sweep?: number; th?: number; in?: number; round?: number } = {}): Span => (t) => {
  // Straight edges, with the last bit of the tip rounded off.
  const r = o.round ?? 0.16, e = t > 1 - r ? Math.sqrt(Math.max(0, 1 - Math.pow((t - 1 + r) / r, 2))) : 1, c = (root + (tip - root) * t) * (0.25 + 0.75 * e);
  return { x: (o.in ?? 0) + half * t, y: (o.y ?? 0) + (o.rise ?? 0) * t, z: (o.z ?? 0) + (o.sweep ?? 0) * t + (root + (tip - root) * t - c) * 0.45, c, th: (o.th ?? 0.17) * (1 - 0.55 * t) * (0.4 + 0.6 * e) };
};
const ellipse = (half: number, root: number, o: { y?: number; z?: number; rise?: number; th?: number } = {}): Span => (t) => {
  const c = root * Math.sqrt(Math.max(0.012, 1 - t * t * 0.995));
  return { x: half * t, y: (o.y ?? 0) + (o.rise ?? 0) * t, z: (o.z ?? 0) + (root - c) * 0.36, c, th: (o.th ?? 0.17) * (1 - 0.6 * t) };
};

interface Shape {
  body: THREE.BufferGeometry[];
  /** Each side's wing pieces. */
  wings: (side: number) => THREE.BufferGeometry[];
  /** Struts, guns, exhausts and the like, painted plainly. */
  bits: (k: Kit, main: string) => void;
  /** Wheels: on the deck, or always. */
  gear: { x: number; y: number; z: number; r: number; always?: boolean; spats?: boolean };
  props: { x: number; y: number; z: number; r: number; blades: number; wood?: boolean; cone: number }[];
  seat: { y: number; z: number };
  metal?: boolean;
  jet?: { y: number; z: number; r: number };
  /** Wingtips, for the vapour trails; and where the guns are. */
  tip: THREE.Vector3;
}

const tails = (half: number, root: number, tip: number, y: number, z: number, sweep = 0.35) => [-1, 1].map((s) => wing(taper(half, root, tip, { y, z, sweep, th: 0.09, round: 0.3 }), s, false, 0, 0.36, 10));
const fin = (h: number, root: number, tip: number, y: number, z: number, sweep = 0.7, x = 0) => wing((t) => {
  const s = taper(h, root, tip, { in: y, z, sweep, th: 0.09, round: 0.35 })(t);
  return { ...s, y: x };
}, 1, true, 0, 0.36, 10);

const SHAPES: Record<string, () => Shape> = {
  triplane: () => ({
    body: [
      hull([[-3.35, 0.3, 0.3, 0], [-3.3, 0.74, 0.76, 0], [-2.9, 0.86, 0.88, 0], [-2.2, 0.84, 0.86, 0], [-1.2, 0.66, 0.78, 0, 3.4], [0.8, 0.62, 0.76, 0.02, 4], [2.4, 0.36, 0.5, 0.12, 4], [3.7, 0.1, 0.26, 0.2, 3]]),
      ...[-1, 1].map((s) => wing(taper(1.75, 1.35, 0.7, { y: 0.32, z: 2.9, sweep: 0.5, th: 0.06, round: 0.45 }), s, false, 0, 0.36, 10)),
      wing((t) => ({ x: -0.05 + 1.65 * t, y: 0, z: 3.05 + 0.55 * t * t, c: 1.2 * Math.sqrt(Math.max(0.05, 1 - Math.pow(Math.abs(t * 1.5 - 0.62), 2.4))), th: 0.07 }), 1, true, 0, 0.36, 12),
    ],
    wings: (s) => [[4.1, -0.62, -1.5], [4.45, 0.62, -1.75], [4.8, 1.86, -2.05]].map(([half, y, z]) => wing(taper(half, 1.32, 1.3, { y, z, th: 0.13, round: 0.1 }), s, false)),
    bits: (k) => {
      for (const s of [-1, 1]) k.bar(V(s * 3.2, -0.6, -1.1), V(s * 3.2, 1.86, -1.55), 0.1, '#7a5238', '#a57a50', 0.34).bar(V(s * 0.5, 0.6, -1.1), V(s * 0.78, 1.86, -1.7), 0.07, '#3a3f46').bar(V(s * 0.5, 0.6, -0.6), V(s * 0.78, 1.86, -1.1), 0.07, '#3a3f46');
      for (const s of [-0.22, 0.22]) k.put(new THREE.CylinderGeometry(0.06, 0.06, 1.7, 8).rotateX(Math.PI / 2).translate(s, 0.9, -1.4), '#22262c').box(0.16, 0.2, 0.7, s, 0.86, -0.6, '#22262c');
      for (let a = 0; a < 9; a++) k.put(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 8).rotateZ((a / 9) * 6.283).translate(-Math.sin((a / 9) * 6.283) * 0.42, Math.cos((a / 9) * 6.283) * 0.42, -3.32), '#4a4f57', '#7a8088');
      // The little wing between the wheels.
      k.box(2, 0.1, 0.8, 0, -1.55, -1.7, '#a57a50');
    },
    gear: { x: 1, y: -1.55, z: -1.7, r: 0.46, always: true }, props: [{ x: 0, y: 0, z: -3.55, r: 1.55, blades: 2, wood: true, cone: 0.16 }], seat: { y: 0.62, z: 0.75 }, tip: V(4.7, 1.86, -1.2),
  }),
  geebee: () => ({
    body: [
      hull([[-3.1, 0.5, 0.5, 0], [-3.05, 1.12, 1.12, 0], [-2.6, 1.34, 1.34, 0], [-1.6, 1.4, 1.42, 0], [-0.4, 1.24, 1.32, 0], [0.9, 0.92, 1.12, 0.08], [2.2, 0.52, 0.8, 0.2], [3.4, 0.16, 0.42, 0.34]]),
      ...tails(1.7, 1.15, 0.7, 0.42, 2.55, 0.3), fin(1.25, 1.7, 0.75, 0.55, 2.1, 0.85),
    ],
    wings: (s) => [wing(taper(4.6, 1.85, 1.2, { y: -0.35, z: -1.55, rise: 0.22, sweep: 0.3, th: 0.17, round: 0.22 }), s)],
    bits: (k) => {
      for (const s of [-1, 1]) for (const z of [-1, -0.3]) k.bar(V(s * 0.9, 1, z), V(s * 3.3, -0.16, z), 0.035, '#c8d2da').bar(V(s * 1.35, -1.7, -1.1), V(s * 3.3, -0.24, z), 0.035, '#c8d2da');
      for (let a = 0; a < 9; a++) k.put(new THREE.CylinderGeometry(0.15, 0.15, 0.5, 8).rotateZ((a / 9) * 6.283).translate(-Math.sin((a / 9) * 6.283) * 0.68, Math.cos((a / 9) * 6.283) * 0.68, -3), '#4a4f57', '#8a9098');
    },
    gear: { x: 1.35, y: -1.75, z: -1.2, r: 0.5, always: true, spats: true }, props: [{ x: 0, y: 0, z: -3.35, r: 1.65, blades: 2, cone: 0.42 }], seat: { y: 0.92, z: 1 }, tip: V(4.55, -0.15, -0.6),
  }),
  spitfire: () => ({
    body: [
      hull([[-3.55, 0.36, 0.36, 0], [-3.2, 0.5, 0.52, 0], [-2.2, 0.6, 0.68, 0.02], [-1, 0.68, 0.78, 0.04], [0.3, 0.68, 0.8, 0.04], [1.5, 0.5, 0.62, 0.1], [2.8, 0.27, 0.36, 0.18], [3.9, 0.07, 0.14, 0.24]]),
      ...[-1, 1].map((s) => wing(ellipse(1.75, 1.2, { y: 0.28, z: 2.75, th: 0.08 }), s, false, 0, 0.36, 10)), fin(1.35, 1.5, 0.6, 0.2, 2.65, 0.75),
    ],
    wings: (s) => [wing(ellipse(4.95, 2.5, { y: -0.42, z: -1.5, rise: 0.42, th: 0.2 }), s)],
    bits: (k) => {
      for (const s of [-1, 1]) {
        for (let e = 0; e < 4; e++) k.put(new THREE.CylinderGeometry(0.075, 0.095, 0.34, 8).rotateZ(s * 0.9).rotateY(s * -0.5).translate(s * 0.63, 0.24, -2.6 + e * 0.34), '#4a3630', '#8a5a48');
        k.put(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 8).rotateX(Math.PI / 2).translate(s * 2.1, -0.24, -1.75), '#22262c');
        k.box(0.62, 0.2, 1.3, s * 1.5, -0.56, 0, '#cfd8d2');
      }
    },
    gear: { x: 1.05, y: -1.55, z: -0.9, r: 0.38 }, props: [{ x: 0, y: 0, z: -3.6, r: 1.62, blades: 4, cone: 0.42 }], seat: { y: 0.6, z: 0.35 }, tip: V(4.9, 0, -0.4),
  }),
  warhawk: () => ({
    body: [
      hull([[-3.6, 0.42, 0.52, -0.1], [-3.45, 0.58, 0.8, -0.16], [-2.8, 0.66, 0.92, -0.18], [-1.7, 0.68, 0.84, -0.06], [-0.4, 0.7, 0.8, 0.02], [0.7, 0.66, 0.78, 0.04], [2, 0.42, 0.52, 0.12], [3.8, 0.09, 0.2, 0.22]]),
      ...tails(1.8, 1.15, 0.65, 0.26, 2.75, 0.35), fin(1.3, 1.55, 0.75, 0.25, 2.6, 0.7),
    ],
    wings: (s) => [wing(taper(4.9, 2.3, 1.1, { y: -0.5, z: -1.4, rise: 0.5, sweep: 0.35, th: 0.2, round: 0.2 }), s)],
    bits: (k) => {
      for (const s of [-1, 1]) {
        for (let e = 0; e < 6; e++) k.put(new THREE.CylinderGeometry(0.07, 0.09, 0.26, 8).rotateZ(s * 1.1).translate(s * 0.68, 0.2, -2.7 + e * 0.24), '#4a3630', '#8a5a48');
        for (const x of [1.9, 2.25, 2.6]) k.put(new THREE.CylinderGeometry(0.05, 0.06, 0.8, 8).rotateX(Math.PI / 2).translate(s * x, -0.28, -1.5), '#22262c');
      }
      k.put(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 18).rotateX(Math.PI / 2).translate(0, -0.42, -3.56), '#15181c');
    },
    gear: { x: 1.35, y: -1.6, z: -1, r: 0.42 }, props: [{ x: 0, y: 0.14, z: -3.68, r: 1.6, blades: 3, cone: 0.4 }], seat: { y: 0.62, z: 0.3 }, tip: V(4.85, 0, -0.5),
  }),
  corsair: () => ({
    body: [
      hull([[-3.5, 0.55, 0.55, 0], [-3.45, 0.84, 0.84, 0], [-3, 0.94, 0.94, 0], [-2.1, 0.93, 0.93, 0], [-1.6, 0.84, 0.88, 0], [0.4, 0.74, 0.84, 0.02], [1.8, 0.5, 0.62, 0.1], [3.7, 0.1, 0.2, 0.2]]),
      ...tails(1.85, 1.2, 0.75, 0.4, 2.6, 0.25), fin(1.35, 1.5, 0.8, 0.3, 2.5, 0.55),
    ],
    wings: (s) => [wing((t) => {
      // Down, then up: the bent wing.
      const b = taper(4.95, 2.1, 1.25, { z: -1.45, sweep: 0.3, th: 0.2, round: 0.16 })(t), k = 0.3;
      const y = t < k ? -0.3 - 0.85 * Math.sin((t / k) * Math.PI * 0.5) : -1.15 + 1.25 * Math.pow((t - k) / (1 - k), 0.92);
      return { ...b, y };
    }, s, false, 0.42, 1, 24)],
    bits: (k) => {
      for (let a = 0; a < 12; a++) k.put(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 8).rotateZ((a / 12) * 6.283).translate(-Math.sin((a / 12) * 6.283) * 0.5, Math.cos((a / 12) * 6.283) * 0.5, -3.42), '#4a4f57', '#8a9098');
      for (const s of [-1, 1]) for (const x of [2.3, 2.6, 2.9]) k.put(new THREE.CylinderGeometry(0.05, 0.06, 0.7, 8).rotateX(Math.PI / 2).translate(s * x, -0.72 + (x - 2.3) * 0.36, -1.45), '#22262c');
    },
    gear: { x: 1.5, y: -1.75, z: -0.8, r: 0.44 }, props: [{ x: 0, y: 0, z: -3.75, r: 1.85, blades: 3, cone: 0.24 }], seat: { y: 0.68, z: 0.5 }, tip: V(4.9, 0.08, -0.6),
  }),
  lightning: () => ({
    body: [
      hull([[-3.3, 0.1, 0.1, 0.02], [-3, 0.32, 0.32, 0.02], [-2, 0.58, 0.6, 0.02], [-0.6, 0.7, 0.8, 0.04], [0.6, 0.6, 0.7, 0.06], [1.6, 0.26, 0.32, 0.05], [2.1, 0.04, 0.05, 0.04]]),
      ...[-1, 1].map((s) => hull([[-2.9, 0.28, 0.28, 0], [-2.6, 0.42, 0.44, 0], [-1.4, 0.48, 0.54, -0.02], [0.2, 0.42, 0.52, 0], [1.6, 0.28, 0.34, 0.06], [3.9, 0.14, 0.16, 0.16]], s * 2.15, 34, 18)),
      ...[-1, 1].map((s) => fin(1.05, 1.35, 0.7, 0.1, 2.95, 0.5, s * 2.15)), ...[-1, 1].map((s) => fin(0.6, 1.2, 0.8, -0.42, 3, -0.1, s * 2.15)),
      ...[-1, 1].map((s) => wing(taper(2.55, 0.95, 0.9, { y: 0.24, z: 3.1, th: 0.07, round: 0.12 }), s, false, 0, 0.36, 8)),
    ],
    wings: (s) => [wing(taper(5.1, 2, 0.8, { y: -0.1, z: -1.4, rise: 0.4, sweep: 0.5, th: 0.19, round: 0.16 }), s)],
    bits: (k) => {
      for (const [x, y] of [[0, 0.02], [-0.16, 0.16], [0.16, 0.16], [-0.16, -0.12], [0.16, -0.12]]) k.put(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8).rotateX(Math.PI / 2).translate(x, y, -3.35), '#22262c');
      for (const s of [-1, 1]) k.put(new THREE.CylinderGeometry(0.24, 0.28, 0.5, 12).translate(s * 2.15, 0.46, -0.6), '#4a3630', '#8a7a70').box(0.24, 0.42, 1, s * 2.68, -0.02, 0.9, '#8a9098');
    },
    gear: { x: 2.15, y: -1.5, z: -0.7, r: 0.4 }, props: [-1, 1].map((s) => ({ x: s * 2.15, y: 0, z: -3, r: 1.3, blades: 3, cone: 0.3 })), seat: { y: 0.64, z: -0.1 }, metal: true, tip: V(5.05, 0.3, -0.6),
  }),
  sabre: () => ({
    body: [
      hull([[-3.75, 0.5, 0.52, -0.06], [-3.6, 0.58, 0.6, -0.06], [-2.8, 0.7, 0.76, -0.02], [-1.4, 0.8, 0.92, 0.04], [0.4, 0.84, 0.94, 0.06], [2, 0.7, 0.74, 0.08], [3.5, 0.5, 0.5, 0.1], [3.8, 0.46, 0.46, 0.1]]),
      ...tails(1.75, 1.15, 0.6, 0.42, 2.5, 1.25), fin(1.75, 1.7, 0.7, 0.55, 1.75, 1.6),
    ],
    wings: (s) => [wing(taper(4.75, 2.2, 1, { y: -0.4, z: -1.9, rise: 0.22, sweep: 2.9, th: 0.17, round: 0.12 }), s)],
    bits: (k) => {
      k.put(new THREE.CylinderGeometry(0.44, 0.44, 0.3, 22).rotateX(Math.PI / 2).translate(0, -0.06, -3.62), '#0d0f12').put(new THREE.TorusGeometry(0.5, 0.07, 8, 26).translate(0, -0.06, -3.76), '#8a9098', '#d8dfe4');
      for (const s of [-1, 1]) for (const y of [-0.16, 0.04, 0.24]) k.put(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 8).rotateX(Math.PI / 2).translate(s * 0.68, y, -2.95), '#22262c');
      k.put(new THREE.CylinderGeometry(0.4, 0.4, 0.2, 20).rotateX(Math.PI / 2).translate(0, 0.1, 3.72), '#1c130f');
    },
    gear: { x: 1.1, y: -1.55, z: 0.2, r: 0.38 }, props: [], seat: { y: 0.8, z: -0.75 }, metal: true, jet: { y: 0.1, z: 3.8, r: 0.42 }, tip: V(4.7, -0.18, 1.6),
  }),
};

// --- Paint --------------------------------------------------------------------------------------------------------

const cache = new Map<string, THREE.CanvasTexture>();

/** Paints a plane's skin: the left half is the body (nose to tail, belly to back), the right half wings and tail. */
function skin(id: string, colour: string, fine: boolean): THREE.CanvasTexture {
  const key = id + colour + fine, had = cache.get(key);
  if (had) return had;
  // Drawn as if it were 2048 x 1024; other people's planes are kept at half that.
  const S = 1024, c = document.createElement('canvas'), k = fine ? 1 : 0.5;
  c.width = S * 2 * k;
  c.height = S * k;
  const g = c.getContext('2d')!, main = new THREE.Color(colour), hsl = { h: 0, s: 0, l: 0 };
  g.scale(k, k);
  main.getHSL(hsl);
  const shade = (k: number) => `#${new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * (k < 0 ? 1.05 : 0.9)), Math.max(0.05, Math.min(0.96, hsl.l + k))).getHexString()}`;
  const M = shade(0), D = shade(-0.17), L = shade(0.16), pale = hsl.l > 0.8, cream = pale ? '#c93a2c' : '#f7edd8', ink = '#1c1d24', silver = '#c3ccd3';
  // Body: u 0..1 nose to tail, v 0 belly .. 1 back. Wings: s 0 root .. 1 tip, k 0 leading .. 1 trailing. Tail likewise.
  const B = (u: number, v: number): [number, number] => [u * S, (1 - v) * S], W = (s: number, k: number): [number, number] => [S + s * S, k * S * 0.58], T = (s: number, k: number): [number, number] => [S + s * S, S * 0.64 + k * S * 0.36];
  const quad = (f: (a: number, b: number) => [number, number], a0: number, b0: number, a1: number, b1: number, col: string) => {
    const [x0, y0] = f(a0, b0), [x1, y1] = f(a1, b1);
    g.fillStyle = col;
    g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  };
  const poly = (pts: [number, number][], col: string) => {
    g.fillStyle = col;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  const disc = ([x, y]: [number, number], rx: number, ry: number, col: string) => {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, 7);
    g.fill();
  };
  const star = ([x, y]: [number, number], rx: number, ry: number, col: string) => {
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 0.42 : 1;
      g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r);
    }
    g.fill();
  };
  // A roundel nobody ever flew under: cream ring, dark ring, a star in the pilot's colour.
  const badge = (at: [number, number], rx: number, ry: number) => {
    disc(at, rx * 1.12, ry * 1.12, ink);
    disc(at, rx, ry, cream);
    disc(at, rx * 0.74, ry * 0.74, ink);
    star(at, rx * 0.62, ry * 0.62, cream);
  };

  quad(B, 0, 0, 1, 1, M);
  quad(W, 0, 0, 1, 1, M);
  quad(T, 0, 0, 1, 1, M);
  g.fillStyle = M;
  g.fillRect(S, S * 0.58, S, S * 0.06);

  if (id === 'triplane') {
    quad(B, 0, 0, 0.2, 1, silver);
    quad(B, 0.2, 0, 0.225, 1, ink);
    quad(B, 0.74, 0, 0.8, 1, cream);
    quad(B, 0.82, 0, 0.84, 1, cream);
    for (let i = 1; i < 15; i++) {
      quad(W, i / 15, 0, i / 15 + 0.006, 1, D);
      quad(W, i / 15 + 0.006, 0, i / 15 + 0.012, 1, L);
    }
    badge(W(0.7, 0.5), 84, 190);
    quad(T, 0, 0, 1, 1, cream);
    quad(T, 0.44, 0, 0.62, 1, M);
  } else if (id === 'geebee') {
    // The famous scallops.
    quad(B, 0, 0, 1, 1, cream);
    quad(W, 0, 0, 1, 1, cream);
    quad(T, 0, 0, 1, 1, cream);
    quad(B, 0, 0, 0.2, 1, M);
    for (let i = 0; i < 9; i++) poly([B(0.2, i / 9), B(0.46 + 0.34 * ((i * 5) % 3) * 0.33, (i + 0.5) / 9), B(0.2, (i + 1) / 9)], M);
    quad(W, 0, 0, 1, 0.22, M);
    for (let i = 0; i < 8; i++) poly([W(i / 8, 0.22), W((i + 0.5) / 8, 0.74), W((i + 1) / 8, 0.22)], M);
    quad(T, 0, 0, 1, 0.26, M);
    for (let i = 0; i < 4; i++) poly([T(i / 4, 0.26), T((i + 0.5) / 4, 0.8), T((i + 1) / 4, 0.26)], M);
  } else if (id === 'spitfire') {
    // Two-tone camouflage waves, pale underneath.
    g.fillStyle = D;
    for (const [x, y, rx, ry, a] of [[180, 180, 190, 130, 0.5], [560, 90, 210, 100, -0.4], [860, 230, 170, 100, 0.3], [330, 420, 170, 70, -0.2], [S + 180, 190, 150, 260, 0.6], [S + 520, 420, 130, 240, 0.8], [S + 830, 160, 120, 240, 0.7], [S + 300, 820, 170, 110, 0.4], [S + 800, 900, 160, 110, -0.4]]) {
      g.beginPath();
      g.ellipse(x, y, rx, ry, a, 0, 7);
      g.fill();
    }
    quad(B, 0, 0, 1, 0.3, cream);
    quad(B, 0.84, 0, 0.885, 1, cream);
    badge(B(0.7, 0.56), 62, 96);
    badge(W(0.66, 0.46), 84, 170);
    quad(W, 0.42, 0, 1, 0.05, '#ffd23f');
    quad(T, 0.3, 0.2, 0.46, 0.8, cream);
  } else if (id === 'warhawk') {
    quad(B, 0, 0, 1, 0.26, cream);
    // The grin.
    const mouth: [number, number][] = [B(0, 0.3), B(0.06, 0.24), B(0.16, 0.21), B(0.27, 0.36), B(0.18, 0.39), B(0.08, 0.44), B(0, 0.46)];
    poly(mouth.map(([x, y]) => [x + 5, y + 8]), ink);
    poly(mouth, '#c8271c');
    for (let i = 0; i < 9; i++) {
      const u = 0.004 + i * 0.027, top = 0.455 - i * 0.0085, low = 0.29 - Math.sin((i / 9) * 2.6) * 0.075 + (i > 6 ? (i - 6) * 0.03 : 0);
      poly([B(u, top), B(u + 0.026, top - 0.008), B(u + 0.013, top - 0.07)], '#ffffff');
      if (i < 8) poly([B(u, low), B(u + 0.026, low), B(u + 0.013, low + 0.06)], '#ffffff');
    }
    disc(B(0.13, 0.62), 40, 46, ink);
    disc(B(0.13, 0.62), 33, 38, '#ffffff');
    disc(B(0.12, 0.61), 15, 20, ink);
    badge(B(0.72, 0.55), 62, 92);
    badge(W(0.7, 0.46), 80, 170);
    quad(B, 0.85, 0, 0.9, 1, cream);
    for (let i = 0; i < 8; i++) if (i % 2) quad(T, i / 8, 0.62, (i + 1) / 8, 1, cream);
  } else if (id === 'corsair') {
    quad(B, 0, 0, 1, 1, D);
    quad(W, 0, 0, 1, 1, D);
    quad(T, 0, 0, 1, 1, D);
    quad(B, 0, 0, 1, 0.24, cream);
    // A chequered nose.
    for (let i = 0; i < 4; i++) for (let j = 0; j < 16; j++) quad(B, i * 0.042, j / 16, (i + 1) * 0.042, (j + 1) / 16, (i + j) % 2 ? cream : M);
    quad(B, 0.168, 0, 0.18, 1, ink);
    quad(W, 0.52, 0.36, 0.92, 0.6, cream);
    badge(W(0.72, 0.48), 76, 160);
    quad(B, 0.6, 0.46, 0.86, 0.66, cream);
    badge(B(0.73, 0.56), 60, 92);
    quad(W, 0.94, 0, 1, 1, M);
    quad(T, 0.5, 0, 1, 1, M);
  } else {
    // Bare metal: every panel a slightly different grey.
    for (let i = 0; i < 16; i++) for (let j = 0; j < 8; j++) {
      const m = 176 + ((i * 37 + j * 71) % 9) * 6;
      for (const f of [B, W, T]) quad(f, i / 16, j / 8, (i + 1) / 16, (j + 1) / 8, `rgb(${m - 6},${m},${m + 6})`);
    }
    if (id === 'sabre') {
      quad(B, 0, 0, 0.12, 1, M);
      poly([B(0.12, 0.35), B(0.62, 0.5), B(0.12, 0.65)], M);
      quad(B, 0.8, 0, 0.92, 1, M);
      quad(B, 0.785, 0, 0.8, 1, ink);
      quad(B, 0.92, 0, 0.935, 1, ink);
      for (const [a, b, col] of [[0.44, 0.74, ink], [0.46, 0.72, '#ffd23f'], [0.88, 1, M]] as const) quad(W, a, 0, b, 1, col);
      badge(W(0.59, 0.5), 74, 170);
      quad(T, 0.42, 0, 1, 1, M);
    } else {
      quad(B, 0, 0, 0.2, 1, M);
      quad(B, 0.2, 0, 0.215, 1, ink);
      quad(B, 0.76, 0, 0.86, 1, M);
      quad(W, 0.84, 0, 1, 1, M);
      for (let i = 0; i < 5; i++) quad(W, 0.5 + i * 0.035, 0, 0.5 + i * 0.035 + 0.0175 * 2, 1, i % 2 ? cream : ink);
      badge(W(0.75, 0.48), 60, 160);
      quad(T, 0, 0, 1, 1, M);
      quad(T, 0.3, 0, 0.4, 1, cream);
    }
  }

  // Panel lines, rivets, and a bit of a life lived.
  const line = (a: [number, number], b: [number, number]) => {
    g.strokeStyle = 'rgba(15,16,24,.42)';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.2)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(a[0] + 2.2, a[1] + 2.2);
    g.lineTo(b[0] + 2.2, b[1] + 2.2);
    g.stroke();
    const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 13);
    g.fillStyle = 'rgba(15,16,24,.3)';
    for (let i = 1; i < n; i++) g.fillRect(a[0] + ((b[0] - a[0]) * i) / n - 5, a[1] + ((b[1] - a[1]) * i) / n - 5, 2.6, 2.6);
  };
  if (id !== 'triplane') for (const u of [0.17, 0.31, 0.45, 0.58, 0.7, 0.82, 0.92]) line(B(u, 0), B(u, 1));
  for (const v of [0.34, 0.68]) line(B(0.03, v), B(0.97, v));
  for (const s of [0.16, 0.34, 0.52, 0.76, 0.9]) line(W(s, 0), W(s, 1));
  for (const k of [0.26, 0.7]) line(W(0, k), W(0.94, k));
  line(W(0.52, 0.76), W(0.93, 0.76));
  line(T(0, 0.62), T(0.96, 0.62));
  const smear = (x: number, y: number, w: number, h: number, col: string) => {
    const m = g.createLinearGradient(x, 0, x + w, 0);
    m.addColorStop(0, col);
    m.addColorStop(1, 'rgba(20,14,10,0)');
    g.fillStyle = m;
    g.fillRect(x, y, w, h);
  };
  for (let i = 0; i < 5; i++) smear(S * (0.2 + i * 0.03), S * (0.36 + i * 0.022), S * 0.4, S * 0.02, 'rgba(24,16,12,.4)');
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * S * 2, y = Math.random() * S;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(225,228,232,.34)' : 'rgba(20,14,12,.2)';
    g.fillRect(x, y, 2 + Math.random() * 9, 1 + Math.random() * 3);
  }
  const wash = g.createLinearGradient(0, 0, 0, S);
  wash.addColorStop(0, 'rgba(255,255,255,.12)');
  wash.addColorStop(0.6, 'rgba(0,0,0,0)');
  wash.addColorStop(1, 'rgba(0,0,0,.26)');
  g.fillStyle = wash;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

let blur: THREE.CanvasTexture | null = null;
/** What a spinning propeller looks like. */
function propBlur(): THREE.CanvasTexture {
  if (blur) return blur;
  const c = document.createElement('canvas'), S = 256;
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 360; i += 2) {
    const a = (i / 180) * Math.PI, k = Math.pow(Math.abs(Math.sin(a * 1.5)), 3);
    const m = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
    m.addColorStop(0, `rgba(40,40,46,${0.3 + k * 0.4})`);
    m.addColorStop(0.86, `rgba(60,60,66,${0.07 + k * 0.24})`);
    m.addColorStop(0.9, `rgba(255,214,90,${0.12 + k * 0.4})`);
    m.addColorStop(0.985, `rgba(255,214,90,${0.12 + k * 0.4})`);
    m.addColorStop(1, 'rgba(255,214,90,0)');
    g.fillStyle = m;
    g.beginPath();
    g.moveTo(S / 2, S / 2);
    g.arc(S / 2, S / 2, S / 2, a, a + 0.04);
    g.fill();
  }
  blur = new THREE.CanvasTexture(c);
  blur.colorSpace = THREE.SRGBColorSpace;
  return blur;
}

export class PlaneModel {
  /** The windscreen: hidden from inside, where it would only fog the view. */
  glass!: THREE.Material;
  readonly group = new THREE.Group();
  /** Where the pilot sits: the bean goes in here. */
  readonly seat = new THREE.Group();
  readonly tip: THREE.Vector3;
  readonly skin: THREE.MeshStandardMaterial;
  /** The pieces it breaks into. */
  readonly parts: THREE.Mesh[] = [];
  private spin: { blades: THREE.Object3D; disc: THREE.Mesh }[] = [];
  private gear: THREE.Object3D;
  /** Too small to see from far away. */
  private small: THREE.Object3D[] = [];
  private always: boolean;
  private flame: THREE.Mesh | null = null;
  private junk: { dispose(): void }[] = [];

  constructor(air: Air, plane: number, colour: string, fine = false) {
    const spec = PLANES[plane] ?? PLANES[0], s = SHAPES[spec.id]();
    this.tip = s.tip;
    this.always = !!s.gear.always;
    this.skin = air.airy(new THREE.MeshStandardMaterial({ map: skin(spec.id, colour, fine), metalness: s.metal ? 0.72 : 0.12, roughness: s.metal ? 0.34 : 0.46, envMapIntensity: s.metal ? 1.15 : 0.8, side: THREE.DoubleSide }), undefined, 'skin');
    const paint = air.airy(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.55, side: THREE.DoubleSide }), undefined, 'bits');
    this.junk.push(this.skin, paint);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D = this.group) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = o.receiveShadow = true;
      this.junk.push(g);
      to.add(o);
      return o;
    };
    const whole = (list: THREE.BufferGeometry[]) => {
      if (list.length === 1) return list[0];
      let n = 0, m = 0;
      for (const g of list) {
        n += g.attributes.position.count;
        m += g.index!.count;
      }
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint16Array(m);
      let a = 0, b = 0;
      for (const g of list) {
        pos.set(g.attributes.position.array, a * 3);
        nor.set(g.attributes.normal.array, a * 3);
        uv.set(g.attributes.uv.array, a * 2);
        for (let i = 0; i < g.index!.count; i++) idx[b++] = g.index!.getX(i) + a;
        a += g.attributes.position.count;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.setIndex(new THREE.BufferAttribute(idx, 1));
      return out;
    };
    this.parts.push(add(whole(s.body), this.skin), add(whole(s.wings(-1)), this.skin), add(whole(s.wings(1)), this.skin));

    const k = new Kit();
    s.bits(k, colour);
    // The cockpit: a dark hole with a padded leather rim, a headrest and an instrument panel.
    const { y, z } = s.seat;
    k.put(new THREE.SphereGeometry(1, 18, 10).scale(0.5, 0.2, 0.78).translate(0, y + 0.04, z), '#120d0c').put(new THREE.TorusGeometry(1, 0.13, 8, 26).rotateX(Math.PI / 2).scale(0.52, 0.8, 0.8).translate(0, y + 0.12, z), '#5a3018', '#a5673a');
    k.put(new THREE.CapsuleGeometry(0.24, 0.24, 4, 10).rotateZ(Math.PI / 2).translate(0, y + 0.42, z + 0.82), '#5a3018', '#a5673a').box(0.3, 0.36, 0.2, 0, y + 0.2, z + 0.92, '#3a3f46');
    this.parts.push(add(k.done(), paint));
    // A little windscreen.
    const glass = new THREE.MeshStandardMaterial({ color: '#cfeaf5', metalness: 0, roughness: 0.06, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
    this.junk.push(glass);
    this.glass = glass;
    const pane = add(new THREE.CylinderGeometry(0.42, 0.56, 0.52, 16, 1, true, Math.PI * 0.62, Math.PI * 0.76).translate(0, y + 0.36, z - 0.32), glass);
    pane.castShadow = false;
    const frame = new Kit();
    for (const a of [-1.15, -0.4, 0.4, 1.15]) frame.bar(V(Math.sin(a) * 0.56, y + 0.1, z - 0.32 - Math.cos(a) * 0.56), V(Math.sin(a) * 0.42, y + 0.63, z - 0.32 - Math.cos(a) * 0.42), 0.02, '#3a3f46', '#8a9098');
    this.small.push(pane, add(frame.done(), paint));

    // Wheels.
    const w = new Kit(), G = s.gear;
    for (const q of [-1, 1]) {
      w.put(new THREE.TorusGeometry(G.r * 0.72, G.r * 0.34, 10, 20).rotateY(Math.PI / 2).translate(q * G.x, G.y, G.z), '#17181c', '#2c2e35').put(new THREE.CylinderGeometry(G.r * 0.62, G.r * 0.62, 0.16, 16).rotateZ(Math.PI / 2).translate(q * G.x, G.y, G.z), '#b9c2c9');
      w.bar(V(q * G.x * 0.96, G.y, G.z), V(q * G.x * 0.72, -0.2, G.z + 0.1), 0.13, '#8a9098', '#c3ccd3');
      if (G.spats) w.put(new THREE.SphereGeometry(1, 16, 12).scale(0.34, 0.62, 1.05).translate(q * G.x, G.y + 0.2, G.z + 0.18), colour);
    }
    w.put(new THREE.TorusGeometry(0.13, 0.07, 6, 12).rotateY(Math.PI / 2).translate(0, -0.42, 3.3), '#17181c').bar(V(0, -0.36, 3.3), V(0, 0.1, 3.1), 0.07, '#8a9098');
    this.gear = add(w.done(), paint);

    for (const p of s.props) {
      const hub = new THREE.Group(), b = new Kit();
      hub.position.set(p.x, p.y, p.z);
      if (p.cone > 0.2) b.put(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(p.cone, p.cone, p.cone * 1.75), colour);
      else b.put(new THREE.CylinderGeometry(p.cone, p.cone, 0.2, 12).rotateX(Math.PI / 2), '#b9c2c9');
      this.junk.push(b.done());
      const blades = new THREE.Group(), kb = new Kit();
      for (let i = 0; i < p.blades; i++) {
        const g = new THREE.SphereGeometry(1, 10, 8).scale(0.15, p.r / 2, 0.035).translate(0, p.r / 2, 0).rotateY(0.45).rotateZ((i / p.blades) * Math.PI * 2);
        kb.put(g, p.wood ? '#7a4a26' : '#2a2d33', p.wood ? '#b9793f' : '#4a4f57');
        kb.put(new THREE.SphereGeometry(1, 8, 6).scale(0.13, p.r * 0.075, 0.04).translate(0, p.r * 0.93, 0).rotateY(0.45).rotateZ((i / p.blades) * Math.PI * 2), '#ffc21a');
      }
      add(kb.done(), paint, blades);
      add(b.done(), paint, hub);
      const dm = air.airy(new THREE.MeshLambertMaterial({ map: propBlur(), transparent: true, depthWrite: false, side: THREE.DoubleSide }), undefined, 'disc');
      this.junk.push(dm);
      const disc = add(new THREE.CircleGeometry(p.r, 40), dm, hub);
      disc.castShadow = disc.receiveShadow = false;
      hub.add(blades);
      this.group.add(hub);
      this.spin.push({ blades, disc });
    }
    if (s.jet) {
      const fm = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uK: { value: 0.4 }, uT: { value: 0 } },
        vertexShader: 'varying float vK; uniform float uK, uT; void main() { vK = position.z; vec3 p = position; p.z *= (0.5 + uK * 1.8) * (0.92 + 0.08 * sin(uT * 60.0)); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
        fragmentShader: 'varying float vK; uniform float uK; void main() { float a = pow(1.0 - clamp(vK / 2.0, 0.0, 1.0), 2.0); gl_FragColor = vec4(mix(vec3(1.0, 0.45, 0.12), vec3(0.5, 0.7, 1.4), a * 0.6) * a * (0.5 + uK * 2.4), 1.0); }',
      });
      this.junk.push(fm);
      const g = new THREE.ConeGeometry(s.jet.r, 2, 18, 6, true).rotateX(Math.PI / 2).translate(0, 0, 1);
      this.flame = add(g, fm);
      this.flame.castShadow = this.flame.receiveShadow = false;
      this.flame.position.set(0, s.jet.y, s.jet.z);
    }
    this.seat.position.set(0, y - 0.72, z + 0.06);
    this.group.add(this.seat);
  }

  /** `power` 0 stopped .. 1 flat out .. 2 boosting. */
  update(t: number, dt: number, power: number, parked: boolean, safe: boolean, far = false) {
    this.gear.visible = parked || this.always;
    for (const o of this.small) o.visible = !far;
    for (const s of this.spin) {
      const quick = power > 0.3;
      s.blades.visible = !quick;
      s.disc.visible = quick;
      s.blades.rotation.z += dt * (power * 40);
      s.disc.rotation.z -= dt * 9;
    }
    if (this.flame) {
      const u = (this.flame.material as THREE.ShaderMaterial).uniforms;
      u.uK.value += (Math.max(0, power - 0.3) - u.uK.value) * Math.min(1, dt * 6);
      u.uT.value = t;
      this.flame.visible = power > 0.1;
    }
    const glow = safe ? 0.25 + 0.25 * Math.sin(t * 18) : 0;
    this.skin.emissive.setScalar(glow);
  }

  dispose() {
    for (const j of this.junk) j.dispose();
  }
}

/** Forget every painted skin (when the game closes). */
export function dropSkins() {
  for (const t of cache.values()) t.dispose();
  cache.clear();
  blur?.dispose();
  blur = null;
}
