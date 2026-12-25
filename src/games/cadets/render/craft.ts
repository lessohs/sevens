// The five craft. Each is one mesh with a handful of bones (ailerons, air brakes, engine nozzles), in your paint, plus
// the fire: engine plumes, glow and the trails off the wingtips.

import * as THREE from 'three';
import { PAINTS, type CraftId } from '../core/craft.ts';
import { clamp, damp } from '../core/math.ts';
import { skyMaterial, type Shared } from './glsl.ts';
import { Kit, type Look, type Section } from './kit.ts';
import type { Materials } from './materials.ts';

const A: Look = { c: '#ffffff', rough: 0.26, metal: 0.1, pat: 'paintA' };
const B: Look = { c: '#ffffff', rough: 0.3, metal: 0.1, pat: 'paintB' };
const G = (k: number): Look => ({ c: '#ffffff', glow: k, rough: 0.3, pat: 'glow' });
const METAL: Look = { c: '#7d828c', rough: 0.32, metal: 0.95, pat: 'panel' };
const DARK: Look = { c: '#1c1e25', rough: 0.45, metal: 0.75, pat: 'panel' };
const BLACK: Look = { c: '#07080b', rough: 0.5, metal: 0.4 };
const HOT: Look = { c: '#c98f5c', rough: 0.3, metal: 1 };
const GLASS: Look = { c: '#0a1420', rough: 0.04, metal: 0.6 };

/** Bones: 0 body, 1/2 right/left aileron, 3/4 right/left air brake, 5/6 right/left engine. */
export const BONES = 7;

export interface CraftShape {
  geo: THREE.BufferGeometry;
  pivots: THREE.Vector3[];
  /** Where fire comes out: position, radius, and the engine bone it hangs from. */
  jets: { p: THREE.Vector3; r: number; bone: number }[];
  /** Wingtips, for the trails. */
  tips: THREE.Vector3[];
  guns: THREE.Vector3[];
}

/** A turbine: lipped intake with a fan in it, banded casing, petals round a white-hot throat. */
function engine(k: Kit, r: number, len: number, o: { skin?: Look; petals?: number } = {}) {
  const f = -len * 0.5;
  const b = len * 0.5;
  k.loft([{ z: f, w: r * 0.94, h: r * 0.94 }, { z: f + len * 0.06, w: r * 1.08, h: r * 1.08 }, { z: f + len * 0.3, w: r * 1.14, h: r * 1.12 }, { z: f + len * 0.62, w: r * 1.05, h: r * 1.02 }, { z: b - len * 0.14, w: r * 0.86, h: r * 0.86 }], o.skin ?? A, { seg: 22, caps: false });
  k.ring(r * 0.95, r * 0.09, METAL, 0, 0, f, { seg: 26, side: 8 });
  k.cyl(r * 0.88, r * 0.7, len * 0.14, BLACK, 0, 0, f + len * 0.08, { rx: Math.PI / 2, seg: 20, open: true });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    k.box(r * 0.12, r * 0.74, 0.03, METAL, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, f + len * 0.1, { rz: a - Math.PI / 2, ry: 0.5, b: 0.01 });
  }
  k.lathe([[0, -0.34 * r], [0.12 * r, -0.2 * r], [0.24 * r, 0.05 * r], [0.24 * r, 0.3 * r]], B, 0, 0, f + len * 0.05, { rx: Math.PI / 2, seg: 14 });
  k.ring(r * 1.1, r * 0.045, G(3.4), 0, 0, f + len * 0.44, { seg: 30, side: 6 });
  k.ring(r * 1.12, r * 0.07, DARK, 0, 0, f + len * 0.5, { seg: 26, side: 6 });
  // Exhaust.
  const n = o.petals ?? 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    k.box(((Math.PI * 2) / n) * r * 0.78, r * 0.09, len * 0.26, i % 2 ? HOT : METAL, Math.cos(a) * r * 0.79, Math.sin(a) * r * 0.79, b - len * 0.03, { rz: a - Math.PI / 2, rx: 0, b: 0.02, tz: 0.9 });
  }
  k.cyl(r * 0.8, r * 0.62, len * 0.2, BLACK, 0, 0, b - len * 0.05, { rx: -Math.PI / 2, seg: 18, open: true });
  k.ring(r * 0.64, r * 0.06, G(7), 0, 0, b - len * 0.02, { seg: 24, side: 6 });
  k.cyl(r * 0.6, r * 0.6, 0.04, G(9), 0, 0, b - len * 0.1, { rx: Math.PI / 2, seg: 18 });
  k.lathe([[0, 0.34 * r], [0.14 * r, 0.12 * r], [0.2 * r, 0]], METAL, 0, 0, b - len * 0.09, { rx: Math.PI / 2, seg: 12 });
}

/** The cadet: helmet, visor, shoulders, harness, in an open cockpit with a wraparound screen. */
function pilot(k: Kit, x: number, y: number, z: number, s = 1) {
  k.at(x, y, z, () => {
    k.box(0.62, 0.62, 0.16, BLACK, 0, 0.06, 0.36, { b: 0.06, rx: -0.12 });
    k.box(0.4, 0.26, 0.14, B, 0, 0.44, 0.38, { b: 0.05 });
    k.loft([{ z: -0.12, w: 0.36, h: 0.13, y: 0 }, { z: 0.16, w: 0.33, h: 0.15, y: 0.02 }], { c: '#2a2f3a', rough: 0.8, pat: 'cloth' }, { seg: 14, y: 0.14 });
    k.ball(0.225, A, 0, 0.44, 0.06, { sy: 1.05, sz: 1.14, seg: 20 });
    k.ball(0.2, GLASS, 0, 0.44, -0.035, { sy: 0.7, sz: 1.06, sx: 1.03, seg: 18 });
    k.box(0.07, 0.07, 0.42, B, 0, 0.66, 0.08, { b: 0.02 });
    k.both(() => {
      k.cyl(0.075, 0.075, 0.05, DARK, 0.225, 0.43, 0.08, { rz: Math.PI / 2, seg: 12 });
      k.ball(0.022, G(6), 0.255, 0.43, 0.08, { seg: 6 });
    });
  }, 0, 0, 0, s);
}

/** Hover pads: the light that spills on the road. */
function pad(k: Kit, x: number, y: number, z: number, r: number) {
  k.cyl(r * 1.25, r, 0.16, DARK, x, y, z, { seg: 18 });
  k.ring(r * 0.86, 0.045, G(6), x, y - 0.09, z, { rx: Math.PI / 2, seg: 22, side: 6 });
  k.cyl(r * 0.45, r * 0.45, 0.03, G(3.5), x, y - 0.09, z, { seg: 14 });
}

/** A wing with an aerofoil section from root to tip. */
function wing(k: Kit, look: Look, root: { x: number; y: number; z: number; c: number; t: number }, tip: { x: number; y: number; z: number; c: number; t: number }) {
  const secs: Section[] = [];
  for (let i = 0; i <= 5; i++) {
    const u = i / 5;
    const q = u * u * (3 - 2 * u) * 0.3 + u * 0.7;
    secs.push({ z: root.x + (tip.x - root.x) * u, w: (root.c + (tip.c - root.c) * q) / 2, h: (root.t + (tip.t - root.t) * u) / 2, x: -(root.z + (tip.z - root.z) * q), y: root.y + (tip.y - root.y) * u * u, n: 1.7 });
  }
  // Lofted along x: turn the loft's z onto x.
  k.loft(secs, look, { seg: 16, ry: Math.PI / 2 });
}

/** Puts the craft together. Given a kit it only adds to it (rivals.ts packs the whole field into one mesh). */
export function craftShape(id: CraftId, into: Kit | null = null): CraftShape {
  const k = into ?? new Kit();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const pivots = Array.from({ length: BONES }, () => V(0, 0, 0));
  const jets: CraftShape['jets'] = [];
  const tips: THREE.Vector3[] = [];
  const guns: THREE.Vector3[] = [];
  const sides = (f: (side: 1 | -1, i: number) => void) => k.both((s) => f(s, s > 0 ? 0 : 1));

  if (id === 'kestrel') {
    k.loft([{ z: -4.7, w: 0.06, h: 0.05, y: -0.12 }, { z: -4.2, w: 0.24, h: 0.15, y: -0.1 }, { z: -3.2, w: 0.44, h: 0.28, y: -0.04, n: 2.4 }, { z: -2, w: 0.62, h: 0.4, y: 0.02, n: 2.6 }, { z: -0.6, w: 0.76, h: 0.5, y: 0.04, n: 2.8 }, { z: 1.2, w: 0.74, h: 0.52, y: 0.06, n: 2.8 }, { z: 2.4, w: 0.56, h: 0.42, y: 0.1, n: 2.6 }, { z: 3, w: 0.4, h: 0.32, y: 0.12 }], A, { seg: 26 });
    k.loft([{ z: -4.0, w: 0.07, h: 0.03, y: 0.12 }, { z: -2.4, w: 0.17, h: 0.05, y: 0.36 }, { z: -1.75, w: 0.2, h: 0.05, y: 0.44 }], B, { seg: 12 });
    // Cockpit tub, screen, spine and intake scoop behind the pilot's head.
    k.loft([{ z: -1.7, w: 0.34, h: 0.12, y: 0.46 }, { z: -1.2, w: 0.46, h: 0.16, y: 0.5 }, { z: 0.2, w: 0.46, h: 0.18, y: 0.52 }], BLACK, { seg: 18 });
    k.loft([{ z: -1.95, w: 0.12, h: 0.03, y: 0.44 }, { z: -1.5, w: 0.34, h: 0.2, y: 0.52 }, { z: -1.12, w: 0.41, h: 0.33, y: 0.55 }], GLASS, { seg: 18, caps: false });
    pilot(k, 0, 0.42, -0.62, 0.95);
    k.loft([{ z: 0.02, w: 0.25, h: 0.3, y: 0.78, n: 3 }, { z: 0.7, w: 0.3, h: 0.32, y: 0.76, n: 2.6 }, { z: 1.8, w: 0.2, h: 0.2, y: 0.62 }, { z: 2.8, w: 0.07, h: 0.08, y: 0.42 }], A, { seg: 18 });
    k.box(0.36, 0.34, 0.1, BLACK, 0, 0.8, 0, { b: 0.05 });
    k.box(0.05, 0.42, 1.2, B, 0, 1.08, 1.5, { b: 0.02, rx: 0.12, tz: 0.4, sz: 0.3 });
    sides((side, i) => {
      // Engines on outriggers.
      const ex = 1.72;
      k.bones(5 + i, () => k.at(ex, 0.02, 0.9, () => engine(k, 0.62, 4.1)));
      pivots[5 + i] = V(side * ex, 0.02, 0.9);
      jets.push({ p: V(side * ex, 0.02, 2.86), r: 0.5, bone: 5 + i });
      k.box(0.85, 0.2, 1.5, A, 0.98, 0.1, 0.5, { b: 0.07, rz: -0.06 });
      k.box(0.8, 0.1, 0.5, DARK, 0.98, 0.24, 1.0, { b: 0.03, rz: -0.06 });
      k.tube([[0.5, 0.36, -0.4], [0.9, 0.5, 0], [1.3, 0.48, 0.5], [1.55, 0.55, 1.1]], 0.05, HOT, { side: 6 });
      k.tube([[0.5, 0.3, 0.2], [0.85, 0.42, 0.6], [1.2, 0.42, 1.1], [1.5, 0.5, 1.7]], 0.04, BLACK, { side: 6 });
      // Forward-swept wing with a hinged trailing edge.
      wing(k, A, { x: 2.1, y: 0.04, z: 1.1, c: 2.1, t: 0.26 }, { x: 3.75, y: -0.16, z: -0.55, c: 0.8, t: 0.1 });
      wing(k, B, { x: 3.35, y: -0.09, z: -0.2, c: 1.1, t: 0.15 }, { x: 3.8, y: -0.17, z: -0.62, c: 0.78, t: 0.11 });
      k.bones(1 + i, () => k.box(1.15, 0.07, 0.5, B, 2.85, 0.0, 1.45, { b: 0.025, ry: 0.62, rz: -0.08 }));
      pivots[1 + i] = V(side * 2.85, 0, 1.2);
      k.box(0.09, 0.75, 1.15, A, 3.8, 0.02, -0.5, { b: 0.035, tz: 0.5, sz: 0.35, rz: -0.15 });
      k.box(0.03, 0.05, 1.0, G(6), 3.87, -0.3, -0.5, { b: 0.01 });
      tips.push(V(side * 3.82, 0.3, -0.05));
      // Air brake petals on the nacelle.
      k.bones(3 + i, () => k.box(0.6, 0.05, 0.9, B, 1.72, 0.72, 0.6, { b: 0.02 }));
      pivots[3 + i] = V(side * 1.72, 0.7, 0.16);
      // Tail fins, canted out.
      k.box(0.09, 1.3, 1.15, A, 1.98, 1.05, 2.05, { b: 0.035, rz: -0.34, tz: 0.45, sz: 0.55 });
      k.box(0.1, 0.34, 0.62, B, 2.2, 1.62, 2.52, { b: 0.03, rz: -0.34, tz: 0.7, sz: 0.12 });
      k.box(0.02, 0.9, 0.05, G(4), 2.03, 1.08, 2.72, { rz: -0.34, rx: -0.3 });
      // Canards, gun and lamps.
      wing(k, B, { x: 0.35, y: -0.02, z: -3.1, c: 0.7, t: 0.1 }, { x: 1.35, y: 0.02, z: -2.65, c: 0.32, t: 0.05 });
      k.cyl(0.075, 0.075, 1.5, METAL, 0.78, -0.12, -1.7, { rx: Math.PI / 2, seg: 10 });
      k.cyl(0.1, 0.1, 0.4, DARK, 0.78, -0.12, -2.3, { rx: Math.PI / 2, seg: 10 });
      guns.push(V(side * 0.78, -0.12, -2.5));
      k.ball(0.07, { c: '#eaf6ff', glow: 7 }, 0.3, -0.06, -3.92, { seg: 8 });
      pad(k, 0.52, -0.5, -1.6, 0.3);
      pad(k, 1.72, -0.72, 0.4, 0.42);
      k.ball(0.05, { c: side > 0 ? '#40ff70' : '#ff3040', glow: 9 }, 3.86, 0.42, 0.0, { seg: 6 });
    });
    k.at(0, 0.12, 3.0, () => engine(k, 0.3, 1.1, { petals: 8, skin: DARK }));
    jets.push({ p: V(0, 0.12, 3.5), r: 0.24, bone: 0 });
  } else if (id === 'manta') {
    // One wing with a spine: everything flows out from the pilot to curled tips.
    k.loft([{ z: -3.9, w: 0.12, h: 0.06, y: -0.06 }, { z: -3.0, w: 0.6, h: 0.22, y: -0.02, n: 1.9 }, { z: -1.6, w: 1.25, h: 0.36, y: 0.02, n: 1.8 }, { z: 0.2, w: 1.7, h: 0.42, y: 0.04, n: 1.8 }, { z: 1.8, w: 1.5, h: 0.36, y: 0.06, n: 1.9 }, { z: 2.7, w: 1.05, h: 0.26, y: 0.08, n: 2.2 }], A, { seg: 28 });
    k.loft([{ z: -1.9, w: 0.32, h: 0.1, y: 0.34 }, { z: -1.2, w: 0.46, h: 0.15, y: 0.42 }, { z: 0.1, w: 0.44, h: 0.16, y: 0.44 }], BLACK, { seg: 16 });
    k.loft([{ z: -2.1, w: 0.12, h: 0.04, y: 0.34 }, { z: -1.6, w: 0.36, h: 0.18, y: 0.42 }, { z: -1.2, w: 0.42, h: 0.3, y: 0.46 }], GLASS, { seg: 16, caps: false });
    pilot(k, 0, 0.32, -0.7, 0.92);
    k.loft([{ z: 0, w: 0.2, h: 0.24, y: 0.66 }, { z: 1.2, w: 0.26, h: 0.24, y: 0.56 }, { z: 2.9, w: 0.06, h: 0.07, y: 0.32 }], B, { seg: 14 });
    k.tube([[0, 0.3, 2.6], [0, 0.42, 3.6], [0, 0.62, 4.5], [0, 0.95, 5.2]], (u) => 0.09 * (1 - u) + 0.015, DARK, { side: 8 });
    k.ball(0.07, G(9), 0, 0.97, 5.25, { seg: 8 });
    sides((side, i) => {
      wing(k, A, { x: 1.0, y: 0.03, z: 0.1, c: 3.9, t: 0.44 }, { x: 3.7, y: 0.24, z: 1.35, c: 0.9, t: 0.1 });
      wing(k, B, { x: 3.1, y: 0.15, z: 1.08, c: 1.5, t: 0.17 }, { x: 4.0, y: 0.72, z: 1.75, c: 0.4, t: 0.06 });
      k.tube([[1.0, 0.05, -2.2], [2.0, 0.08, -1.35], [3.0, 0.17, -0.1], [3.7, 0.36, 0.9]], 0.035, G(5), { side: 5 });
      for (let j = 0; j < 4; j++) k.box(0.5 - j * 0.06, 0.06, 0.16, DARK, 1.25 + j * 0.42, 0.38 - j * 0.05, 0.1 + j * 0.22, { ry: -0.42, b: 0.02 });
      const ex = 0.78;
      k.bones(5 + i, () => k.at(ex, 0.08, 2.05, () => engine(k, 0.4, 2.3, { petals: 10, skin: DARK })));
      pivots[5 + i] = V(side * ex, 0.08, 2.05);
      jets.push({ p: V(side * ex, 0.08, 3.2), r: 0.33, bone: 5 + i });
      k.at(1.62, 0.05, 1.95, () => engine(k, 0.25, 1.5, { petals: 8, skin: DARK }));
      jets.push({ p: V(side * 1.62, 0.05, 2.7), r: 0.2, bone: 0 });
      k.bones(1 + i, () => k.box(1.3, 0.06, 0.55, B, 2.65, 0.1, 2.15, { b: 0.02, ry: -0.3, rz: 0.06 }));
      pivots[1 + i] = V(side * 2.65, 0.1, 1.9);
      k.bones(3 + i, () => k.box(0.75, 0.05, 0.8, B, 1.35, 0.42, 1.1, { b: 0.02, rz: -0.12 }));
      pivots[3 + i] = V(side * 1.35, 0.4, 0.7);
      k.cyl(0.07, 0.07, 1.4, METAL, 0.95, -0.2, -2.2, { rx: Math.PI / 2, seg: 10 });
      guns.push(V(side * 0.95, -0.2, -2.9));
      tips.push(V(side * 4.0, 0.74, 1.95));
      pad(k, 0.8, -0.38, -1.2, 0.32);
      pad(k, 1.4, -0.36, 1.2, 0.42);
      k.ball(0.05, { c: '#eaf6ff', glow: 8 }, 0.42, 0, -3.25, { seg: 8 });
    });
  } else if (id === 'halberd') {
    // Armour first, aerodynamics second.
    k.loft([{ z: -3.6, w: 0.5, h: 0.22, y: -0.16, n: 5 }, { z: -2.9, w: 0.85, h: 0.42, y: -0.08, n: 5 }, { z: -1.2, w: 1.1, h: 0.62, y: 0, n: 5 }, { z: 1.4, w: 1.15, h: 0.68, y: 0.04, n: 5 }, { z: 2.6, w: 0.95, h: 0.56, y: 0.08, n: 5 }], A, { seg: 24 });
    k.box(1.5, 0.22, 1.9, B, 0, 0.44, -2.1, { b: 0.08, rx: 0.16, tx: 0.7, tz: 0.8 });
    k.box(0.98, 0.3, 1.5, BLACK, 0, 0.62, -0.55, { b: 0.1 });
    k.box(1.02, 0.42, 0.08, GLASS, 0, 0.86, -1.24, { b: 0.03, rx: -0.75 });
    pilot(k, 0, 0.55, -0.55, 0.92);
    k.box(1.1, 0.75, 1.9, A, 0, 0.82, 1.1, { b: 0.16, tx: 0.62, tz: 0.72, sz: 0.2 });
    k.box(0.7, 0.3, 0.1, G(2.5), 0, 0.9, 0.18, { b: 0.04 });
    for (let j = 0; j < 4; j++) k.box(0.9 - j * 0.05, 0.05, 0.12, DARK, 0, 1.22 + j * 0.01, 0.8 + j * 0.26, { b: 0.02 });
    // The back of it: a louvred heat sink with the reactor showing through.
    k.box(1.5, 0.86, 0.16, DARK, 0, 0.1, 2.62, { b: 0.06 });
    for (let j = 0; j < 5; j++) k.box(1.24, 0.05, 0.12, j % 2 ? METAL : HOT, 0, -0.2 + j * 0.15, 2.72, { b: 0.015, rx: 0.4 });
    k.box(1.16, 0.6, 0.02, G(1.5), 0, 0.1, 2.69, { b: 0.005 });
    k.box(0.5, 0.34, 0.5, DARK, 0, 0.86, 2.2, { b: 0.08 });
    k.cyl(0.13, 0.13, 0.06, G(6), 0, 0.88, 2.48, { rx: Math.PI / 2, seg: 14 });
    sides((side, i) => {
      k.box(0.95, 0.95, 3.4, A, 1.95, 0, 0.1, { b: 0.16, tx: 0.72, tz: 0.8, sz: 0.2 });
      k.box(0.98, 0.16, 2.6, B, 1.95, 0.5, 0.3, { b: 0.05, tx: 0.8 });
      k.box(0.5, 0.36, 2.2, METAL, 1.2, 0.05, 0.4, { b: 0.06 });
      k.box(0.2, 0.7, 1.7, DARK, 2.5, -0.05, 0.3, { b: 0.06 });
      // The guns it's named for.
      k.cyl(0.2, 0.17, 2.6, METAL, 1.95, -0.05, -2.7, { rx: -Math.PI / 2, seg: 14 });
      k.cyl(0.26, 0.26, 0.5, DARK, 1.95, -0.05, -3.8, { rx: Math.PI / 2, seg: 14 });
      k.ring(0.2, 0.035, G(6), 1.95, -0.05, -4.06, { seg: 16, side: 6 });
      for (let j = 0; j < 3; j++) k.ring(0.24, 0.045, HOT, 1.95, -0.05, -2.1 - j * 0.4, { seg: 16, side: 6 });
      guns.push(V(side * 1.95, -0.05, -4.1));
      for (const y of [0.34, -0.36]) {
        const bone = y > 0 ? 5 + i : 0;
        k.bones(bone, () => k.at(1.98, y, 2.1, () => engine(k, 0.36, 1.9, { petals: 8, skin: DARK })));
        jets.push({ p: V(side * 1.98, y, 3.0), r: 0.3, bone });
      }
      pivots[5 + i] = V(side * 1.98, 0.34, 2.1);
      wing(k, A, { x: 2.35, y: -0.05, z: 0.8, c: 1.9, t: 0.3 }, { x: 3.5, y: -0.5, z: 1.4, c: 1.0, t: 0.16 });
      k.box(0.18, 1.0, 1.5, B, 3.55, -0.42, 1.35, { b: 0.06, rz: 0.2, tz: 0.6 });
      k.box(0.03, 0.05, 1.2, G(6), 3.72, -0.75, 1.3, { b: 0.01 });
      tips.push(V(side * 3.6, 0.05, 1.9));
      k.bones(1 + i, () => k.box(0.9, 0.08, 0.5, B, 2.95, -0.2, 2.0, { b: 0.03, rz: -0.35 }));
      pivots[1 + i] = V(side * 2.95, -0.2, 1.8);
      k.bones(3 + i, () => k.box(0.7, 0.07, 0.95, B, 1.95, 0.64, 0.9, { b: 0.03 }));
      pivots[3 + i] = V(side * 1.95, 0.6, 0.45);
      k.box(0.14, 0.9, 0.9, A, 0.62, 1.35, 2.0, { b: 0.05, rz: -0.18, tz: 0.6, sz: 0.4 });
      pad(k, 1.95, -0.62, -0.8, 0.36);
      pad(k, 1.95, -0.62, 1.2, 0.36);
      k.box(0.3, 0.09, 0.05, { c: '#ffe9c8', glow: 8 }, 0.42, -0.1, -3.62, { b: 0.02 });
    });
  } else if (id === 'nocturne') {
    // Two knives and a bridge.
    sides((side, i) => {
      k.loft([{ z: -5.2, w: 0.03, h: 0.03, x: 0.95, y: -0.1 }, { z: -3.6, w: 0.22, h: 0.2, x: 1.02, y: -0.04, n: 1.4 }, { z: -1.2, w: 0.42, h: 0.42, x: 1.2, y: 0.02, n: 1.4 }, { z: 1.4, w: 0.5, h: 0.5, x: 1.35, y: 0.06, n: 1.5 }, { z: 2.6, w: 0.4, h: 0.4, x: 1.4, y: 0.08, n: 1.8 }], A, { seg: 16 });
      k.tube([[0.98, 0.16, -4.6], [1.05, 0.26, -3], [1.22, 0.46, -1], [1.36, 0.56, 1.2]], 0.025, G(5), { side: 5 });
      k.bones(5 + i, () => k.at(1.42, 0.08, 2.1, () => engine(k, 0.46, 2.5, { petals: 14, skin: DARK })));
      pivots[5 + i] = V(side * 1.42, 0.08, 2.1);
      jets.push({ p: V(side * 1.42, 0.08, 3.35), r: 0.38, bone: 5 + i });
      // Raked blades for wings, one up and one down.
      wing(k, A, { x: 1.6, y: 0.16, z: 1.2, c: 1.9, t: 0.16 }, { x: 3.3, y: 0.95, z: 2.7, c: 0.4, t: 0.04 });
      wing(k, B, { x: 1.6, y: -0.05, z: 1.0, c: 1.5, t: 0.14 }, { x: 2.9, y: -0.62, z: 2.0, c: 0.4, t: 0.04 });
      tips.push(V(side * 3.32, 0.96, 2.9));
      k.bones(1 + i, () => k.box(0.9, 0.05, 0.36, B, 2.35, 0.42, 2.55, { b: 0.015, rz: 0.42, ry: -0.5 }));
      pivots[1 + i] = V(side * 2.35, 0.42, 2.4);
      k.bones(3 + i, () => k.box(0.42, 0.05, 0.9, B, 1.3, 0.55, 0.6, { b: 0.02, rz: -0.3 }));
      pivots[3 + i] = V(side * 1.3, 0.55, 0.15);
      k.cyl(0.06, 0.05, 1.6, METAL, 0.72, -0.14, -2.4, { rx: -Math.PI / 2, seg: 8 });
      guns.push(V(side * 0.72, -0.14, -3.2));
      pad(k, 1.1, -0.38, -1.4, 0.26);
      pad(k, 1.35, -0.46, 1.2, 0.34);
    });
    k.loft([{ z: -2.2, w: 0.1, h: 0.06, y: 0.06 }, { z: -1.3, w: 0.55, h: 0.24, y: 0.1, n: 1.7 }, { z: 0.4, w: 0.9, h: 0.34, y: 0.12, n: 1.8 }, { z: 2, w: 0.7, h: 0.26, y: 0.14, n: 1.8 }, { z: 2.7, w: 0.3, h: 0.12, y: 0.16 }], A, { seg: 20 });
    k.loft([{ z: -1.4, w: 0.28, h: 0.08, y: 0.34 }, { z: -0.7, w: 0.42, h: 0.14, y: 0.4 }, { z: 0.5, w: 0.4, h: 0.15, y: 0.42 }], BLACK, { seg: 16 });
    k.loft([{ z: -1.7, w: 0.06, h: 0.03, y: 0.3 }, { z: -1.2, w: 0.32, h: 0.17, y: 0.38 }, { z: -0.75, w: 0.4, h: 0.3, y: 0.42 }], GLASS, { seg: 16, caps: false });
    pilot(k, 0, 0.3, -0.28, 0.92);
    k.box(0.06, 0.75, 1.5, A, 0, 0.72, 1.7, { b: 0.02, tz: 0.3, sz: 0.5 });
    k.box(0.02, 0.5, 0.04, G(6), 0, 0.8, 2.42, { rx: -0.6 });
  } else {
    // SOVEREIGN: a long nose, a halo round the engines, and nothing that isn't beautiful.
    k.loft([{ z: -5.0, w: 0.04, h: 0.04, y: -0.1 }, { z: -4.2, w: 0.2, h: 0.14, y: -0.07 }, { z: -2.8, w: 0.4, h: 0.28, y: 0 }, { z: -1, w: 0.66, h: 0.46, y: 0.04 }, { z: 0.8, w: 0.74, h: 0.54, y: 0.06 }, { z: 2.4, w: 0.5, h: 0.44, y: 0.1 }], A, { seg: 28 });
    k.loft([{ z: -4.4, w: 0.05, h: 0.03, y: 0.07 }, { z: -2.8, w: 0.12, h: 0.04, y: 0.27 }, { z: -1.6, w: 0.16, h: 0.04, y: 0.42 }], G(1.6), { seg: 10 });
    k.loft([{ z: -1.6, w: 0.3, h: 0.1, y: 0.42 }, { z: -1, w: 0.42, h: 0.15, y: 0.48 }, { z: 0.2, w: 0.42, h: 0.17, y: 0.5 }], BLACK, { seg: 18 });
    k.loft([{ z: -1.85, w: 0.1, h: 0.03, y: 0.4 }, { z: -1.4, w: 0.32, h: 0.19, y: 0.48 }, { z: -1.0, w: 0.39, h: 0.32, y: 0.52 }], GLASS, { seg: 18, caps: false });
    pilot(k, 0, 0.38, -0.55, 0.95);
    k.loft([{ z: 0.1, w: 0.22, h: 0.28, y: 0.74 }, { z: 1.2, w: 0.25, h: 0.28, y: 0.7 }, { z: 2.7, w: 0.08, h: 0.1, y: 0.42 }], B, { seg: 16 });
    // The ring.
    k.ring(1.95, 0.17, A, 0, 0.35, 2.1, { seg: 56, side: 12 });
    k.ring(1.95, 0.05, G(6), 0, 0.35, 2.3, { seg: 56, side: 6 });
    k.ring(1.72, 0.05, HOT, 0, 0.35, 2.0, { seg: 48, side: 6 });
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + (i / 5) * Math.PI * 2;
      k.box(0.08, 1.25, 0.8, i ? A : B, Math.cos(a) * 1.2, 0.35 + Math.sin(a) * 1.2, 1.95, { rz: a - Math.PI / 2, b: 0.03, tz: 0.7 });
    }
    k.at(0, 0.3, 2.5, () => engine(k, 0.55, 2.2, { petals: 16, skin: DARK }));
    jets.push({ p: V(0, 0.3, 3.55), r: 0.46, bone: 0 });
    sides((side, i) => {
      k.bones(5 + i, () => k.at(1.95, 0.35, 2.0, () => engine(k, 0.34, 2.4, { petals: 10 })));
      pivots[5 + i] = V(side * 1.95, 0.35, 2.0);
      jets.push({ p: V(side * 1.95, 0.35, 3.2), r: 0.27, bone: 5 + i });
      wing(k, A, { x: 0.55, y: 0, z: -0.2, c: 2.4, t: 0.24 }, { x: 3.6, y: -0.28, z: 1.9, c: 0.55, t: 0.07 });
      k.tube([[0.8, 0.02, -1.35], [1.8, 0, -0.5], [2.8, -0.1, 0.55], [3.6, -0.26, 1.6]], 0.03, G(6), { side: 5 });
      wing(k, B, { x: 3.2, y: -0.19, z: 1.55, c: 0.9, t: 0.1 }, { x: 3.9, y: 0.32, z: 2.4, c: 0.3, t: 0.04 });
      tips.push(V(side * 3.9, 0.34, 2.5));
      k.bones(1 + i, () => k.box(1.3, 0.05, 0.42, B, 2.4, -0.1, 1.95, { b: 0.015, ry: -0.5, rz: -0.08 }));
      pivots[1 + i] = V(side * 2.4, -0.1, 1.8);
      k.bones(3 + i, () => k.box(0.5, 0.05, 0.8, B, 0.62, 0.42, 1.0, { b: 0.02, rz: -0.5 }));
      pivots[3 + i] = V(side * 0.62, 0.42, 0.6);
      wing(k, B, { x: 0.25, y: 0, z: -3.3, c: 0.7, t: 0.08 }, { x: 1.2, y: 0.05, z: -2.7, c: 0.25, t: 0.04 });
      k.cyl(0.06, 0.05, 1.4, HOT, 0.62, -0.18, -2.0, { rx: -Math.PI / 2, seg: 10 });
      guns.push(V(side * 0.62, -0.18, -2.7));
      pad(k, 0.5, -0.42, -1.3, 0.3);
      pad(k, 1.3, -0.3, 1.0, 0.4);
    });
  }
  return { geo: into ? new THREE.BufferGeometry() : k.build(true), pivots, jets, tips, guns };
}

const PLUME_V = /* glsl */ `
attribute vec3 aJet; attribute vec2 aSize; uniform float uLen, uTime2; varying vec2 vP; varying float vA;
void main(){
  // Two crossed cards per engine plus a cap, stretched along the exhaust.
  vec3 p = position; float r = aSize.x;
  vec3 q = vec3(p.x * r * (1. + .1 * sin(uTime2 * 70. + aSize.y * 9.)), p.y * r, p.z * uLen * (.6 + r));
  vP = uv; vA = aSize.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aJet + q, 1.);
}`;
const PLUME_F = /* glsl */ `
uniform vec3 uCol; uniform float uPow, uTime2; varying vec2 vP; varying float vA;
void main(){
  float x = clamp(abs(vP.x * 2. - 1.), 0., 1.), z = clamp(vP.y, 0., 1.);
  float w = mix(1., .22, pow(z, .7));
  float core = 1. - smoothstep(0., w * .42, x), body = 1. - smoothstep(0., w, x);
  float dia = .5 + .5 * cos(z * 38. - uTime2 * 26.);
  float fade = pow(1. - z, 1.7);
  float fl = .85 + .15 * sin(uTime2 * 90. + z * 30. + vA * 5.);
  vec3 c = uCol * body * body * fade * 2.2 + mix(uCol, vec3(1.), .8) * core * fade * (1.2 + 2.4 * dia * (1. - z));
  gl_FragColor = vec4(min(c * uPow * fl, vec3(9.)), 1.);
}`;

const TRAIL = 26;

/** A craft you can put in the world: drives its bones, plumes and trails from how it's being flown. */
export class CraftView {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly shape: CraftShape;
  private bones: THREE.Bone[] = [];
  private paint = { a: new THREE.Color(), b: new THREE.Color(), glow: new THREE.Color(), metal: { value: 0 } };
  readonly mat: THREE.MeshStandardMaterial;
  private plume: THREE.Mesh;
  private plumeMat: THREE.ShaderMaterial;
  readonly trail: THREE.Mesh;
  private trailMat: THREE.ShaderMaterial;
  private hist: Float32Array;
  private histOn = false;
  private v = new THREE.Vector3();
  private power = 0;
  private steer = 0;
  private brake = 0;

  private mats: Materials;
  /** A ghost's strength, 0..1: it thins out as it comes near enough to hide the road. */
  readonly fade = { value: 1 };

  constructor(id: CraftId, all: Materials, shared: Shared, paint: string, ghost: THREE.ColorRepresentation | null = null) {
    const mats = (this.mats = all.fork());
    this.shape = craftShape(id);
    const { geo, pivots, jets } = this.shape;
    this.mat = mats.uber({
      paint: this.paint, panel: 4.4, rim: 0.55, env: 1.35, key2: ghost ? 0 : 0.16, key: ghost ? 'ghost' : 'craft',
      transparent: !!ghost,
      uniforms: { uOver: { value: 0 }, uWear: { value: 0 }, uFresh: { value: 0 }, uGhost: { value: new THREE.Color(ghost ?? '#ffffff') }, uFade: this.fade },
      frag: ghost
        ? // Whoever's colour it is, all the way through: dark glass in the middle, light at the edges, lines running along it.
          'float gF = pow(1. - abs(dot(normal, normalize(vViewPosition))), 1.6); float gL = .82 + .18 * sin(vObj.z * 9. - uTime * 14.); diffuseColor.rgb = uGhost * .12; metalnessFactor = 0.; roughnessFactor = 1.; totalEmissiveRadiance = uGhost * (.72 + 2.2 * gF) * gL; diffuseColor.a = (.6 + .4 * gF) * uFade;'
        : `if (uWear > .01) { // Burnt where it's been hit: soot, bare metal round it, and embers in the edge while it's fresh.
            float b = vn3(vObj * 1.35 + 3.) * .62 + vn3(vObj * 4.6) * .38, k = .96 - uWear * .42; b += (vn3(vObj * vec3(22., 22., 7.)) - .5) * .1; float so = smoothstep(k - .09, k + .06, b), rim = smoothstep(.035, .0, abs(b - k)) * step(.05, uWear);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34, .33, .32), rim * .8); diffuseColor.rgb *= 1. - .93 * so; roughnessFactor = mix(roughnessFactor, .92, so); metalnessFactor = mix(metalnessFactor, .3, so);
            float cr = smoothstep(.05, .0, abs(vn3(vObj * 5.5) - .5)) * smoothstep(k + .06, k + .16, b); totalEmissiveRadiance = totalEmissiveRadiance * (1. - so * .8) + vec3(2.6, .6, .09) * (rim * uFresh * .9 + cr * (.35 + uFresh) * uWear) * (.7 + .3 * sin(uTime * 23. + vObj.z * 9.)); }
          ` +
          'totalEmissiveRadiance += uOver * mix(vec3(.6, .2, 1.4), vec3(1.6, .5, 1.2), .5 + .5 * sin(vObj.z * 2.4 - uTime * 14.)) * (.06 + pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.5) * 1.2);',
    });
    this.mesh = new THREE.SkinnedMesh(geo, this.mat);
    for (let i = 0; i < BONES; i++) {
      const b = new THREE.Bone();
      b.position.copy(pivots[i]);
      this.bones.push(b);
      this.mesh.add(b);
    }
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = !ghost;
    this.mesh.receiveShadow = !ghost;
    this.root.add(this.mesh);

    // Plumes: every engine in one draw.
    const pos: number[] = [];
    const uv: number[] = [];
    const jet: number[] = [];
    const size: number[] = [];
    jets.forEach((j, n) => {
      for (let c = 0; c < 3; c++) {
        const a = (c / 3) * Math.PI;
        const x = Math.cos(a) * 1.25;
        const y = Math.sin(a) * 1.25;
        for (const [u, z] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
          pos.push(x * u, y * u, z);
          uv.push(u * 0.5 + 0.5, z);
          jet.push(j.p.x, j.p.y, j.p.z);
          size.push(j.r, n);
        }
      }
    });
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    pg.setAttribute('aJet', new THREE.Float32BufferAttribute(jet, 3));
    pg.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 2));
    this.plumeMat = new THREE.ShaderMaterial({ vertexShader: PLUME_V, fragmentShader: PLUME_F, uniforms: { uLen: { value: 1 }, uPow: { value: ghost ? 1.5 : 1 }, uTime2: shared.uTime, uCol: { value: ghost ? new THREE.Color(ghost) : this.paint.glow } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.plume = new THREE.Mesh(pg, this.plumeMat);
    this.plume.frustumCulled = false;
    this.root.add(this.plume);

    // Trails: a ribbon off each wingtip, in world space.
    const n = this.shape.tips.length;
    this.hist = new Float32Array(n * TRAIL * 3);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * TRAIL * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const age = new Float32Array(n * TRAIL * 2 * 2);
    const ti: number[] = [];
    for (let t = 0; t < n; t++)
      for (let i = 0; i < TRAIL; i++) {
        const o = (t * TRAIL + i) * 2;
        age[o * 2] = i / (TRAIL - 1);
        age[o * 2 + 1] = 0;
        age[o * 2 + 2] = i / (TRAIL - 1);
        age[o * 2 + 3] = 1;
        if (i < TRAIL - 1) ti.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    tg.setAttribute('aAge', new THREE.BufferAttribute(age, 2));
    tg.setIndex(ti);
    this.trailMat = skyMaterial(shared, {
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uCol: { value: this.paint.glow }, uPow: { value: 0 } },
      vertexShader: 'attribute vec2 aAge; varying vec2 vA; void main(){ vA = aAge; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 vA; uniform vec3 uCol; uniform float uPow; void main(){ float e = 1. - abs(vA.y * 2. - 1.); float f = pow(clamp(1. - vA.x, 0., 1.), 1.6) * smoothstep(0., .06, vA.x); gl_FragColor = vec4(uCol * f * e * e * uPow * 1.6, 1.); }',
    });
    this.trail = new THREE.Mesh(tg, this.trailMat);
    this.trail.frustumCulled = false;
    this.trail.matrixAutoUpdate = false;
    this.setPaint(paint);
  }

  setPaint(id: string) {
    const p = PAINTS.find((x) => x.id === id) ?? PAINTS[0];
    this.paint.a.set(p.a);
    this.paint.b.set(p.b);
    this.paint.glow.set(p.glow);
    this.paint.metal.value = p.metal;
  }
  get glow() {
    return this.paint.glow;
  }

  private worn = 0;
  private fresh = 0;
  /** How knocked about it is, 0 (new) to 1 (nothing left). Soot goes on at once and polishes off slowly. */
  wear(dt: number, k: number) {
    if (k > this.worn + 0.04) this.fresh = 1;
    this.worn = k > this.worn ? k : damp(this.worn, k, 0.9, dt);
    this.fresh = damp(this.fresh, 0, 0.9, dt);
    const u = this.mat.userData.u as Record<string, { value: number }>;
    u.uWear.value = clamp(this.worn * 1.15, 0, 1);
    u.uFresh.value = this.fresh;
  }

  /** `throttle` 0..1.6, `steer` -1..1, `brake` 0..1. Trails need the craft's final world matrix. */
  drive(dt: number, throttle: number, steer: number, brake: number, over: number, trail: number, eye?: THREE.Vector3) {
    this.power = damp(this.power, throttle, 7, dt);
    this.steer = damp(this.steer, steer, 12, dt);
    this.brake = damp(this.brake, brake, 10, dt);
    const b = this.bones;
    b[1].rotation.x = this.steer * 0.55 - this.brake * 0.3;
    b[2].rotation.x = -this.steer * 0.55 - this.brake * 0.3;
    b[3].rotation.x = this.brake * 1.0;
    b[4].rotation.x = this.brake * 1.0;
    for (const i of [5, 6]) {
      b[i].rotation.y = -this.steer * 0.1;
      b[i].rotation.x = (i === 5 ? 1 : -1) * this.steer * 0.05;
    }
    this.plumeMat.uniforms.uLen.value = clamp(0.4 + this.power * 2.9, 0.4, 6.5);
    this.plumeMat.uniforms.uPow.value = 0.5 + this.power * 0.75;
    (this.mat.userData.u.uOver as { value: number }).value = over;
    this.trailMat.uniforms.uPow.value = trail;
    if (!eye) return;
    const pos = this.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    this.shape.tips.forEach((tip, t) => {
      this.v.copy(tip).applyMatrix4(this.root.matrixWorld);
      const h = this.hist;
      const o = t * TRAIL * 3;
      if (!this.histOn) for (let i = 0; i < TRAIL; i++) h.set([this.v.x, this.v.y, this.v.z], o + i * 3);
      h.copyWithin(o + 3, o, o + (TRAIL - 1) * 3);
      h[o] = this.v.x;
      h[o + 1] = this.v.y;
      h[o + 2] = this.v.z;
      for (let i = 0; i < TRAIL; i++) {
        const w = 0.05 + 0.09 * (i / TRAIL);
        const a = (t * TRAIL + i) * 6;
        const p = o + i * 3;
        arr[a] = h[p];
        arr[a + 1] = h[p + 1] - w;
        arr[a + 2] = h[p + 2];
        arr[a + 3] = h[p];
        arr[a + 4] = h[p + 1] + w;
        arr[a + 5] = h[p + 2];
      }
    });
    this.histOn = true;
    pos.needsUpdate = true;
  }
  /** After a jump (respawn, new stage): no streak across the sky. */
  resetTrail() {
    this.histOn = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
    this.plume.geometry.dispose();
    this.plumeMat.dispose();
    this.trail.geometry.dispose();
    this.trailMat.dispose();
    this.mats.dispose();
  }
}
