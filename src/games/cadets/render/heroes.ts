// The Exalted, in the flesh. One parametric body (lofted muscle over a bone rig) dressed eleven different ways, posed
// by code: they hover, wind up, throw, point, get hit and fall. A villain is two draws: the figure and the cape.

import * as THREE from 'three';
import { BOSSES, FOES, type AnyFoe } from '../core/foes.ts';
import { clamp, damp } from '../core/math.ts';
import { Kit, type Look } from './kit.ts';
import type { Materials } from './materials.ts';

/** Bones. R and L are the figure's sides as you look at it: R is +x. */
const B = { hips: 0, chest: 1, head: 2, armR: 3, foreR: 4, armL: 5, foreL: 6, legR: 7, shinR: 8, legL: 9, shinL: 10, orbit: 11, back: 12 } as const;
const N = 13;
const PARENT = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9, 1, 1];

interface Build {
  /** Shoulder half width, chest, waist and hip sizes, arm and leg thickness. */
  sh: number;
  chest: number;
  waist: number;
  hip: number;
  arm: number;
  leg: number;
  /** Lengths. */
  torso: number;
  upper: number;
  fore: number;
  thigh: number;
  shin: number;
  head: number;
}
const HERO: Build = { sh: 0.4, chest: 0.3, waist: 0.17, hip: 0.19, arm: 0.095, leg: 0.135, torso: 0.66, upper: 0.38, fore: 0.36, thigh: 0.54, shin: 0.56, head: 0.135 };
const LADY: Build = { sh: 0.31, chest: 0.225, waist: 0.135, hip: 0.2, arm: 0.066, leg: 0.115, torso: 0.62, upper: 0.36, fore: 0.35, thigh: 0.56, shin: 0.6, head: 0.128 };
const BRUTE: Build = { sh: 0.62, chest: 0.46, waist: 0.32, hip: 0.27, arm: 0.17, leg: 0.19, torso: 0.72, upper: 0.44, fore: 0.46, thigh: 0.44, shin: 0.46, head: 0.13 };
const RUNNER: Build = { ...HERO, sh: 0.33, chest: 0.235, waist: 0.145, hip: 0.17, arm: 0.07, leg: 0.125, thigh: 0.6, shin: 0.62 };
const KID: Build = { ...HERO, sh: 0.29, chest: 0.22, waist: 0.17, hip: 0.17, arm: 0.075, leg: 0.11, torso: 0.52, upper: 0.29, fore: 0.28, thigh: 0.4, shin: 0.4, head: 0.18 };

interface Dress {
  suit: Look;
  suit2: Look;
  glove: Look;
  boot: Look;
  skin: Look;
}

const pivotsOf = (b: Build): THREE.Vector3[] => {
  const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
  return [
    V(0, 0), V(0, b.torso * 0.24), V(0, b.torso * 1.16, 0.01),
    V(b.sh, b.torso * 0.93), V(b.sh, b.torso * 0.93 - b.upper), V(-b.sh, b.torso * 0.93), V(-b.sh, b.torso * 0.93 - b.upper),
    V(b.hip * 0.6, -0.04), V(b.hip * 0.6, -0.04 - b.thigh), V(-b.hip * 0.6, -0.04), V(-b.hip * 0.6, -0.04 - b.thigh),
    V(0, b.torso * 0.7), V(0, b.torso * 0.8, -0.16),
  ];
};

/** A limb hanging down from the origin: radii at even steps, front to back depth a touch deeper than wide. */
function limb(k: Kit, len: number, r: number[], look: Look, o: { d?: number; bulge?: number[]; seg?: number } = {}) {
  const n = r.length - 1;
  k.loft(r.map((w, i) => ({ z: (len * i) / n, w, h: w * (o.d ?? 1.08), y: o.bulge?.[i] ?? 0 })), look, { seg: o.seg ?? 14, rx: Math.PI / 2 });
}

/** The body under the costume: torso, limbs, hands, boots. */
function body(k: Kit, b: Build, d: Dress, female = false) {
  const T = b.torso;
  k.bones(B.hips, () => {
    k.loft([{ z: -0.13, w: b.hip * 0.62, h: b.hip * 0.6 }, { z: -0.04, w: b.hip, h: b.hip * 0.8, n: 2.3 }, { z: 0.06, w: b.hip * 0.98, h: b.hip * 0.78 }, { z: T * 0.3, w: b.waist, h: b.waist * 0.82 }], d.suit2, { seg: 20, rx: -Math.PI / 2 });
    k.loft([{ z: 0.03, w: b.hip * 1.06, h: b.hip * 0.88, n: 2.6 }, { z: 0.1, w: b.hip * 1.03, h: b.hip * 0.84, n: 2.6 }], d.boot, { seg: 20, rx: -Math.PI / 2 });
  });
  k.bones(B.chest, () => {
    const c = b.chest;
    k.loft(
      [{ z: T * 0.22, w: b.waist * 1.01, h: b.waist * 0.84 }, { z: T * 0.42, w: b.waist * 1.14, h: b.waist * 0.95, y: -0.01 }, { z: T * 0.62, w: c, h: c * 0.72, y: -0.012, n: 2.3 }, { z: T * 0.82, w: c * 1.12, h: c * 0.78, y: -0.006, n: 2.5 }, { z: T * 0.96, w: c * 0.98, h: c * 0.58, y: 0.01, n: 2.2 }, { z: T * 1.06, w: b.head * 0.92, h: b.head * 0.85, y: 0.012 }, { z: T * 1.18, w: b.head * 0.62, h: b.head * 0.66, y: 0 }],
      d.suit, { seg: 26, rx: -Math.PI / 2 },
    );
    // Chest and stomach: enough muscle to catch the light.
    k.both(() => {
      if (female) k.ball(c * 0.42, d.suit, c * 0.42, T * 0.7, c * 0.46, { sy: 0.92, sz: 0.85, seg: 14 });
      else k.ball(c * 0.55, d.suit, c * 0.46, T * 0.76, c * 0.42, { sy: 0.68, sz: 0.6, seg: 14, rz: -0.12 });
      if (!female) for (let i = 0; i < 3; i++) k.ball(b.waist * 0.36, d.suit, b.waist * 0.38, T * (0.33 + i * 0.105), b.waist * 0.72, { sy: 0.62, sz: 0.55, seg: 10 });
      k.ball(b.arm * 1.5, d.suit, b.sh * 0.92, T * 0.94, 0, { sy: 1.02, seg: 14 });
    });
  });
  for (const s of [1, -1] as const) {
    const [arm, fore, leg, shin] = s > 0 ? [B.armR, B.foreR, B.legR, B.shinR] : [B.armL, B.foreL, B.legL, B.shinL];
    const P = pivotsOf(b);
    k.bones(arm, () => k.at(P[arm].x, P[arm].y, 0, () => limb(k, b.upper, [b.arm * 1.25, b.arm * 1.32, b.arm * 1.16, b.arm * 0.92, b.arm * 0.86], d.suit, { bulge: [0, 0, 0.01, 0, 0] })));
    k.bones(fore, () =>
      k.at(P[fore].x, P[fore].y, 0, () => {
        k.ball(b.arm * 0.88, d.suit, 0, 0, 0, { seg: 10 });
        limb(k, b.fore * 0.5, [b.arm * 0.88, b.arm * 1.06, b.arm * 0.94], d.suit);
        k.at(0, -b.fore * 0.42, 0, () => limb(k, b.fore * 0.5, [b.arm * 1.16, b.arm * 1.02, b.arm * 0.72, b.arm * 0.66], d.glove));
        hand(k, b.arm * 0.95, d.glove, 0, -b.fore * 0.98, s);
      }),
    );
    k.bones(leg, () => k.at(P[leg].x, P[leg].y, 0, () => limb(k, b.thigh, [b.leg * 1.22, b.leg * 1.26, b.leg * 1.08, b.leg * 0.86, b.leg * 0.76], d.suit2, { bulge: [0, 0.012, 0.014, 0, 0] })));
    k.bones(shin, () =>
      k.at(P[shin].x, P[shin].y, 0, () => {
        k.ball(b.leg * 0.78, d.suit2, 0, 0, 0.01, { seg: 10 });
        k.ball(b.leg * 0.98, d.boot, 0, -b.shin * 0.07, 0.015, { seg: 14, sy: 0.9 });
        limb(k, b.shin, [b.leg * 0.76, b.leg * 0.92, b.leg * 0.78, b.leg * 0.52, b.leg * 0.46], d.boot, { bulge: [0, -0.02, -0.018, 0, 0] });
        k.loft([{ z: -0.05, w: b.leg * 0.92, h: b.leg * 0.92 }, { z: 0.05, w: b.leg * 0.98, h: b.leg * 0.98 }], d.boot, { rx: Math.PI / 2, y: -b.shin * 0.12, seg: 14 });
        // The foot points down: they're flying.
        k.loft([{ z: 0, w: b.leg * 0.46, h: b.leg * 0.5 }, { z: 0.09, w: b.leg * 0.52, h: b.leg * 0.42, y: b.leg * 0.2 }, { z: 0.22, w: b.leg * 0.4, h: b.leg * 0.2, y: b.leg * 0.42 }], d.boot, { rx: Math.PI / 2, y: -b.shin, seg: 12 });
      }),
    );
  }
}

function hand(k: Kit, r: number, look: Look, x: number, y: number, s: number) {
  k.box(r * 1.5, r * 1.7, r * 0.85, look, x, y - r * 0.6, 0, { b: r * 0.3 });
  for (let i = 0; i < 4; i++) k.box(r * 0.32, r * 1.25, r * 0.36, look, x + (i - 1.5) * r * 0.38, y - r * 1.95, r * 0.12, { b: r * 0.12, rx: -0.35 });
  k.box(r * 0.36, r * 1.0, r * 0.4, look, x - s * r * 0.95, y - r * 0.7, r * 0.3, { b: r * 0.14, rz: -s * 0.5, rx: -0.3 });
}

interface Face {
  skin: Look;
  /** Eye glow colour and strength. */
  eye: string;
  mask?: Look;
  hair?: (k: Kit, r: number) => void;
}
/** A head facing +z: skull, jaw, nose, brow, lit eyes, and whatever's worn on it. */
function headOf(k: Kit, b: Build, f: Face) {
  const y = b.torso * 1.16;
  const r = b.head;
  k.bones(B.head, () =>
    k.at(0, y + r * 0.95, 0.01, () => {
      k.ball(r, f.skin, 0, 0.12 * r, 0, { sx: 0.84, sy: 1.02, sz: 0.98, seg: 20 });
      k.loft([{ z: -1.05 * r, w: r * 0.3, h: r * 0.2, y: r * 0.42 }, { z: -0.75 * r, w: r * 0.52, h: r * 0.48, y: r * 0.24 }, { z: -0.1 * r, w: r * 0.78, h: r * 0.8 }], f.skin, { seg: 16, rx: -Math.PI / 2, y: 0 });
      k.box(r * 0.2, r * 0.42, r * 0.3, f.skin, 0, -0.12 * r, r * 0.9, { b: r * 0.08, tx: 0.5, tz: 0.4 });
      k.box(r * 0.5, r * 0.07, r * 0.08, { c: '#5a2622', rough: 0.5 }, 0, -0.55 * r, r * 0.74, { b: r * 0.02 });
      if (f.mask) {
        k.loft([{ z: -0.08 * r, w: r * 0.8, h: r * 0.92 }, { z: 0.16 * r, w: r * 0.9, h: r * 1.03 }, { z: 0.46 * r, w: r * 0.84, h: r * 0.96 }], f.mask, { seg: 20, rx: -Math.PI / 2 });
      }
      k.both(() => {
        k.ball(r * 0.17, { c: f.eye, glow: 7 }, r * 0.35, r * 0.17, r * 0.84, { sx: 1.35, sy: 0.55, sz: 0.5, seg: 8, rz: 0.22 });
        k.box(r * 0.52, r * 0.1, r * 0.2, f.mask ?? f.skin, r * 0.36, r * 0.4, r * 0.84, { b: r * 0.04, rz: 0.3 });
        k.ball(r * 0.16, f.skin, r * 0.84, 0, 0, { sx: 0.4, sz: 0.7, seg: 8 });
      });
      f.hair?.(k, r);
    }),
  );
}

/** Spiky crystals or rock in a fan. */
function shards(k: Kit, n: number, f: (i: number) => { x: number; y: number; z: number; rx: number; rz: number; l: number; w: number }, look: Look) {
  for (let i = 0; i < n; i++) {
    const q = f(i);
    k.at(q.x, q.y, q.z, () => k.cyl(q.w, q.w * 0.08, q.l, look, 0, q.l / 2, 0, { seg: 5 }), q.rx, 0, q.rz);
  }
}

export interface HeroSpec {
  build: Build;
  /** Metres tall in the world. */
  tall: number;
  cape?: { inside: string; outside: string; len: number; width: number; glow?: string; ragged?: number };
  windows?: boolean;
  make(k: Kit, b: Build): void;
  /** Wears something long: legs together under it. */
  gown?: boolean;
  /** How it holds itself when it isn't attacking. */
  stance: 'hover' | 'run' | 'inverted' | 'arms' | 'regal' | 'wade' | 'ride';
}

const SKIN = (c: string): Look => ({ c, rough: 0.55, pat: 'skin' });
const SUIT = (c: string, metal = 0.1, rough = 0.42): Look => ({ c, rough, metal, pat: 'hex' });
const ARM = (c: string, metal = 0.8, rough = 0.24): Look => ({ c, rough, metal, pat: 'plain' });
const GLOW = (c: string, g = 5): Look => ({ c, glow: g, rough: 0.4 });

export const HEROES: Record<AnyFoe, HeroSpec> = {
  sidekick: {
    build: KID, tall: 10.5, stance: 'hover',
    cape: { outside: '#ff7a3c', inside: '#ffb25e', len: 0.8, width: 0.6, ragged: 0.15 },
    make(k, b) {
      const d = { suit: SUIT('#f1ead8', 0.1, 0.4), suit2: SUIT('#5a2a5e'), glove: ARM('#22b8a0', 0.2, 0.4), boot: ARM('#22b8a0', 0.2, 0.4), skin: SKIN('#c98a62') };
      body(k, b, d);
      headOf(k, b, { skin: d.skin, eye: '#ffffff', mask: SUIT('#22b8a0'), hair: (q, r) => shards(q, 7, (i) => ({ x: (i - 3) * r * 0.22, y: r * 0.85, z: -r * 0.1 + (i % 2) * r * 0.2, rx: 0.5 - (i % 2) * 0.3, rz: -(i - 3) * 0.24, l: r * (0.9 + (i % 3) * 0.3), w: r * 0.24 }), { c: '#2a1710', rough: 0.6 }) });
      k.bones(B.chest, () => {
        // A racing stripe, elbow to elbow, and a big stiff collar.
        k.box(b.chest * 1.7, 0.07, 0.05, ARM('#ff7a3c', 0.2, 0.35), 0, b.torso * 0.62, b.chest * 0.74, { b: 0.015, rz: 0.22 });
        k.box(b.chest * 1.7, 0.03, 0.05, ARM('#22b8a0', 0.2, 0.35), 0, b.torso * 0.53, b.chest * 0.72, { b: 0.01, rz: 0.22 });
        k.both(() => k.plate([[0, 0], [0.13, 0.05], [0.16, 0.24], [0.05, 0.12]], 0.03, ARM('#5a2a5e', 0.2, 0.4), 0.05, b.torso * 0.96, 0.06, { ry: 0.6 }));
        // A jet pack his mum doesn't know about.
        k.both(() => {
          k.cyl(0.075, 0.085, 0.34, ARM('#c7ccd6'), 0.1, b.torso * 0.66, -0.22, { seg: 12 });
          k.cyl(0.07, 0.05, 0.06, GLOW('#7fe0ff', 8), 0.1, b.torso * 0.66 - 0.2, -0.22, { seg: 12 });
        });
      });
    },
  },
  kelvane: {
    build: { ...HERO, sh: 0.42 }, tall: 16, stance: 'regal',
    cape: { outside: '#dff6ff', inside: '#3aa5d8', len: 1.7, width: 0.95, glow: '#5fd8ff', ragged: 0.5 },
    make(k, b) {
      const ice: Look = { c: '#a8e6ff', rough: 0.06, metal: 0.35, glow: 0.35 };
      const d = { suit: SUIT('#e4eef6', 0.35, 0.3), suit2: SUIT('#2a4f78', 0.3), glove: ice, boot: ice, skin: SKIN('#a9c4d8') };
      body(k, b, d);
      headOf(k, b, {
        skin: d.skin, eye: '#8ff0ff',
        hair: (q, r) => {
          q.loft([{ z: 0.1 * r, w: r * 0.94, h: r * 1.06, y: r * 0.14 }, { z: 0.7 * r, w: r * 0.9, h: r * 0.98, y: r * 0.1 }, { z: 1.12 * r, w: r * 0.4, h: r * 0.5, y: r * 0.1 }], { c: '#eefaff', rough: 0.35 }, { seg: 16, rx: -Math.PI / 2 });
          // The halo: nine blades of ice.
          shards(q, 9, (i) => { const a = ((i - 4) / 4) * 1.25; return { x: Math.sin(a) * r * 1.5, y: r * 0.5 + Math.cos(a) * r * 1.35, z: -r * 0.55, rx: -0.15, rz: -a, l: r * (i % 2 ? 1.5 : 2.6), w: r * 0.2 }; }, { ...ice, glow: 1.4 });
          q.ring(r * 1.6, r * 0.07, GLOW('#8ff0ff', 5), 0, r * 0.5, -r * 0.55, { seg: 32, side: 6 });
        },
      });
      k.bones(B.chest, () => {
        const T = b.torso;
        k.plate([[0, 0.12], [0.08, 0.02], [0, -0.17], [-0.08, 0.02]], 0.05, GLOW('#7fe8ff', 4), 0, T * 0.72, b.chest * 0.82);
        k.both(() => {
          k.loft([{ z: 0, w: 0.19, h: 0.17 }, { z: 0.1, w: 0.17, h: 0.15 }, { z: 0.2, w: 0.05, h: 0.06 }], ice, { seg: 7, rx: -Math.PI / 2, rz: -0.5, x: b.sh, y: T * 0.93 });
          shards(k, 5, (i) => ({ x: b.sh + 0.02 + i * 0.035, y: T * 1.0, z: 0.1 - i * 0.055, rx: 0.4 - i * 0.2, rz: -0.35 - i * 0.12, l: 0.42 - i * 0.045, w: 0.05 }), ice);
          k.plate([[0, 0], [0.2, 0.05], [0.24, 0.2], [0.04, 0.24]], 0.05, ARM('#cfe9f7', 0.7, 0.18), 0.02, T * 0.62, b.chest * 0.74);
        });
      });
      k.bones(B.hips, () => shards(k, 10, (i) => { const a = (i / 10) * Math.PI * 2; return { x: Math.cos(a) * 0.2, y: 0.02, z: Math.sin(a) * 0.17, rx: Math.PI + Math.sin(a) * 0.3, rz: Math.cos(a) * 0.3, l: 0.36, w: 0.06 }; }, ice));
      for (const f of [B.foreR, B.foreL]) k.bones(f, () => { const s = f === B.foreR ? 1 : -1; shards(k, 4, (i) => ({ x: s * (b.sh + 0.07), y: b.torso * 0.93 - b.upper - 0.1 - i * 0.05, z: -0.02, rx: 0, rz: -s * (2.2 - i * 0.1), l: 0.26 - i * 0.03, w: 0.035 }), ice); });
    },
  },
  overburden: {
    build: BRUTE, tall: 16.5, stance: 'arms',
    make(k, b) {
      const rock: Look = { c: '#7a6250', rough: 0.85, metal: 0.05, pat: 'rock' };
      const plate: Look = { c: '#c98a2a', rough: 0.5, metal: 0.6, pat: 'panel' };
      const lava = GLOW('#ff7a1a', 5);
      const d = { suit: { ...rock, c: '#5c4a40' }, suit2: SUIT('#33302e', 0.2, 0.6), glove: rock, boot: rock, skin: SKIN('#8a5a40') };
      body(k, b, d);
      headOf(k, b, { skin: d.skin, eye: '#ffb040', mask: plate, hair: (q, r) => { q.box(r * 1.9, r * 0.5, r * 1.9, plate, 0, r * 0.85, 0, { b: r * 0.2, tx: 0.7, tz: 0.75 }); q.box(r * 0.5, r * 0.3, r * 0.4, GLOW('#fff0c0', 7), 0, r * 0.8, r * 0.95, { b: r * 0.1 }); q.box(r * 1.5, r * 0.5, r * 0.5, plate, 0, -r * 0.8, r * 0.55, { b: r * 0.16 }); } });
      k.bones(B.chest, () => {
        const T = b.torso;
        let q = 7;
        const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
        k.both(() => {
          // Boulders for shoulders, with the heat showing through the cracks between them.
          for (let i = 0; i < 9; i++) k.box(0.2 + rnd() * 0.2, 0.18 + rnd() * 0.18, 0.2 + rnd() * 0.2, rock, b.sh * (0.72 + rnd() * 0.6), T * (0.95 + rnd() * 0.42), (rnd() - 0.5) * 0.42, { b: 0.05, rx: rnd() * 2, ry: rnd() * 3, rz: rnd() * 2 });
          k.ball(0.27, lava, b.sh * 1.02, T * 1.06, 0, { seg: 10, sy: 0.8 });
          k.box(0.32, 0.26, 0.2, plate, 0.2, T * 0.76, b.chest * 0.66, { b: 0.05, rz: -0.12 });
        });
        k.box(0.16, 0.5, 0.12, lava, 0, T * 0.62, b.chest * 0.64, { b: 0.05 });
        k.cyl(0.13, 0.13, 0.1, plate, 0, T * 0.8, b.chest * 0.76, { rx: Math.PI / 2, seg: 6 });
        k.cyl(0.08, 0.08, 0.12, lava, 0, T * 0.8, b.chest * 0.77, { rx: Math.PI / 2, seg: 6 });
      });
      for (const f of [B.foreR, B.foreL])
        k.bones(f, () => {
          const s = f === B.foreR ? 1 : -1;
          const y = b.torso * 0.93 - b.upper;
          k.box(0.42, 0.5, 0.42, rock, s * b.sh, y - 0.26, 0, { b: 0.1, tx: 0.7, tz: 0.7 });
          k.box(0.5, 0.38, 0.5, rock, s * b.sh, y - 0.62, 0.02, { b: 0.12, ry: 0.4 });
          k.ring(0.24, 0.035, lava, s * b.sh, y - 0.43, 0, { rx: Math.PI / 2, seg: 10, side: 5 });
        });
      // What he's holding up: chunks of somebody's motorway, going round him.
      k.bones(B.orbit, () => {
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          k.box(0.26 + (i % 3) * 0.08, 0.1, 0.34, i % 2 ? rock : { c: '#3a3d48', rough: 0.4, metal: 0.6, pat: 'panel' }, Math.cos(a) * 1.35, b.torso * 0.6 + Math.sin(i * 2.2) * 0.35, Math.sin(a) * 1.35, { b: 0.03, rx: i, ry: i * 2, rz: i * 0.7 });
        }
      });
    },
  },
  stutterstep: {
    build: RUNNER, tall: 14.5, stance: 'run',
    cape: undefined,
    make(k, b) {
      const d = { suit: SUIT('#e9edf0', 0.3, 0.25), suit2: SUIT('#1a1d26', 0.5, 0.25), glove: ARM('#8fe01f', 0.5, 0.2), boot: ARM('#8fe01f', 0.5, 0.2), skin: SKIN('#8a5a3c') };
      body(k, b, d);
      const y = GLOW('#b6ff3a', 3.4);
      headOf(k, b, {
        skin: d.skin, eye: '#e6ffb0', mask: ARM('#e9edf0', 0.4, 0.2),
        hair: (q, r) => {
          q.loft([{ z: -0.2 * r, w: r * 0.95, h: r * 1.06 }, { z: 0.5 * r, w: r * 0.95, h: r * 1.08 }, { z: 1.1 * r, w: r * 0.5, h: r * 0.7, y: -r * 0.1 }], ARM('#15161c', 0.6, 0.15), { seg: 18, rx: -Math.PI / 2, z: -r * 0.12 });
          q.box(r * 1.3, r * 0.34, r * 0.3, y, 0, r * 0.18, r * 0.88, { b: r * 0.1 });
          for (let i = 0; i < 3; i++) q.box(r * 0.12, r * (1.0 - i * 0.22), r * 1.4, ARM('#8fe01f', 0.6, 0.2), 0, r * (0.9 + i * 0.05), -r * (0.6 + i * 0.7), { b: r * 0.04, rx: -0.5, tz: 0.4, sz: -r * 0.5 });
        },
      });
      k.bones(B.chest, () => {
        k.both(() => {
          k.tube([[0.02, b.torso * 0.55, b.chest * 0.74], [0.12, b.torso * 0.78, b.chest * 0.7], [0.3, b.torso * 0.97, 0.06], [0.24, b.torso * 0.98, -0.16]], 0.022, y, { side: 6 });
          k.loft([{ z: 0, w: 0.12, h: 0.13 }, { z: 0.12, w: 0.1, h: 0.11 }, { z: 0.24, w: 0.02, h: 0.03, x: 0.05 }], ARM('#8fe01f', 0.6, 0.2), { seg: 10, rx: -Math.PI / 2, rz: -0.8, x: b.sh, y: b.torso * 0.95 });
        });
        // Shutter bars down the ribs, like a photograph taken too slowly.
        for (let q = 0; q < 5; q++) k.box(b.chest * (1.5 - q * 0.13), 0.028, 0.04, ARM('#1a1d26', 0.5, 0.2), 0.02 * q, b.torso * (0.7 - q * 0.085), b.chest * 0.76 - q * 0.012, { b: 0.008, rz: -0.16 });
      });
      for (const [f, s] of [[B.legR, 1], [B.legL, -1]] as const) k.bones(f, () => k.tube([[s * 0.17, -0.06, 0.06], [s * 0.2, -0.3, 0.05], [s * 0.15, -0.56, 0.06]], 0.016, y, { side: 5 }));
      for (const [f, s] of [[B.shinR, 1], [B.shinL, -1]] as const)
        k.bones(f, () => {
          const yy = -0.04 - b.thigh;
          for (let i = 0; i < 3; i++) k.box(0.02, 0.18 - i * 0.03, 0.2, ARM('#8fe01f', 0.6, 0.2), s * 0.19, yy - 0.2 - i * 0.12, -0.12, { b: 0.006, rx: 0.7, rz: -s * 0.25 });
        });
    },
  },
  plumbline: {
    build: LADY, tall: 16.5, stance: 'inverted',
    cape: { outside: '#3a1460', inside: '#c77bff', len: 1.35, width: 0.6, glow: '#c77bff', ragged: 0.2 },
    make(k, b) {
      const d = { suit: SUIT('#2a1244', 0.45, 0.3), suit2: SUIT('#170a28', 0.4, 0.35), glove: ARM('#e8d8ff', 0.9, 0.14), boot: ARM('#e8d8ff', 0.9, 0.14), skin: SKIN('#caa0a8') };
      body(k, b, d, true);
      const v = GLOW('#c77bff', 5);
      headOf(k, b, {
        skin: d.skin, eye: '#e6b8ff',
        hair: (q, r) => {
          q.ball(r * 1.02, { c: '#e9e2ff', rough: 0.4 }, 0, r * 0.25, -r * 0.14, { sx: 0.96, seg: 16 });
          // Hair that falls whichever way she says.
          for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 1.5 - Math.PI * 1.25; q.tube([[Math.cos(a) * r * 0.7, r * 0.6, Math.sin(a) * r * 0.7], [Math.cos(a) * r * 1.2, r * 1.8, Math.sin(a) * r * 1.0], [Math.cos(a + 0.4) * r * 1.0, r * 3.2, Math.sin(a + 0.3) * r * 0.9], [Math.cos(a + 0.9) * r * 1.5, r * (4.4 + (i % 3)), Math.sin(a) * r]], (u) => r * 0.26 * (1 - u * 0.92), { c: '#e9e2ff', rough: 0.4 }, { side: 6, seg: 12 }); }
          q.ring(r * 1.05, r * 0.06, v, 0, r * 0.55, 0, { rx: Math.PI / 2, seg: 24, side: 6 });
        },
      });
      k.bones(B.chest, () => {
        k.ring(b.chest * 0.75, 0.018, ARM('#e8d8ff', 0.95, 0.1), 0, b.torso * 0.99, 0.02, { rx: Math.PI / 2 - 0.3, seg: 28, side: 6 });
        k.both(() => k.loft([{ z: 0, w: 0.1, h: 0.12 }, { z: 0.08, w: 0.14, h: 0.13 }, { z: 0.26, w: 0.02, h: 0.02, x: 0.08 }], ARM('#e8d8ff', 0.95, 0.12), { seg: 12, rx: -Math.PI / 2, rz: -0.7, x: b.sh, y: b.torso * 0.95 }));
        k.plate([[0, 0.02], [0.05, 0.1], [0, 0.2], [-0.05, 0.1]], 0.03, v, 0, b.torso * 0.58, b.chest * 0.86);
      });
      // Rings and a plumb weight that swing round her.
      k.bones(B.orbit, () => {
        k.ring(1.15, 0.02, v, 0, b.torso * 0.5, 0, { rx: 1.2, rz: 0.3, seg: 60, side: 6 });
        k.ring(1.35, 0.03, ARM('#e8d8ff', 0.95, 0.1), 0, b.torso * 0.5, 0, { rx: 1.9, rz: -0.4, seg: 60, side: 6 });
        for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; k.lathe([[0, -0.2], [0.11, 0], [0.09, 0.09], [0.02, 0.12], [0.02, 0.2]], ARM('#d9c9f5', 1, 0.08), Math.cos(a) * 1.25, b.torso * 0.5 + 0.1, Math.sin(a) * 1.25, { seg: 12 }); }
      });
    },
  },
  volta: {
    build: LADY, tall: 17, stance: 'arms',
    cape: { outside: '#23343c', inside: '#ff9a4a', len: 2.0, width: 1.15, glow: '#8ab8ff', ragged: 0.9 },
    make(k, b) {
      // A lightning conductor that learned to hate: verdigris copper, coils, and a thunderhead where her hair should be.
      const cu = ARM('#c8693a', 1, 0.24);
      const vd: Look = { c: '#3f8f82', rough: 0.5, metal: 0.6, pat: 'hex' };
      const v = GLOW('#a8ccff', 6);
      const d = { suit: vd, suit2: SUIT('#20303a', 0.4, 0.35), glove: cu, boot: cu, skin: SKIN('#b9a69c') };
      body(k, b, d, true);
      headOf(k, b, {
        skin: d.skin, eye: '#d8ecff', mask: ARM('#c8693a', 1, 0.3),
        hair: (q, r) => {
          // Storm cloud, piled up and lit from inside.
          for (let i = 0; i < 15; i++) { const a = i * 2.4; const u = i / 15; q.ball(r * (1.15 - u * 0.4), { c: i % 3 ? '#39424f' : '#5a6675', rough: 0.95, pat: 'organic' }, Math.cos(a) * r * (0.75 + u * 0.7), r * (0.9 + u * 1.5), Math.sin(a) * r * (0.6 + u * 0.4) - r * 0.45, { seg: 10, sy: 0.78 }); }
          for (let i = 0; i < 5; i++) q.ball(r * 0.34, v, Math.cos(i * 2.4) * r * 1.35, r * (1.2 + i * 0.26), Math.sin(i * 2.4) * r * 0.9 - r * 0.4, { seg: 7 });
          q.both(() => { q.cyl(r * 0.07, r * 0.03, r * 3.0, cu, r * 1.0, r * 2.2, -r * 0.2, { seg: 7, rz: -0.35 }); q.ball(r * 0.15, v, r * 1.52, r * 3.62, -r * 0.2, { seg: 8 }); });
        },
      });
      const coil = (x: number, y: number, z: number, r: number, h: number, n: number) => { for (let i = 0; i < n; i++) k.ring(r, r * 0.16, i % 3 === 1 ? v : cu, x, y + (i / n) * h, z, { rx: Math.PI / 2, seg: 18, side: 5 }); };
      k.bones(B.chest, () => {
        coil(0, b.torso * 0.5, b.chest * 0.62, 0.085, 0.2, 6);
        k.ball(0.06, v, 0, b.torso * 0.86, b.chest * 0.72, { seg: 10 });
        k.both(() => {
          coil(b.sh * 1.05, b.torso * 0.98, 0, 0.105, 0.3, 7);
          k.ball(0.085, v, b.sh * 1.05, b.torso * 0.98 + 0.36, 0, { seg: 10 });
        });
      });
      for (const [f, s] of [[B.foreR, 1], [B.foreL, -1]] as const) k.bones(f, () => { for (let i = 0; i < 5; i++) k.ring(b.arm * 1.35, 0.016, i % 2 ? v : cu, s * b.sh, b.torso * 0.93 - b.upper - 0.09 - i * 0.05, 0, { rx: Math.PI / 2, seg: 16, side: 5 }); });
      k.bones(B.hips, () => {
        // A skirt of torn weather.
        for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; k.at(Math.cos(a) * 0.17, 0.02, Math.sin(a) * 0.14, () => k.loft([{ z: 0, w: 0.08, h: 0.02 }, { z: 0.35, w: 0.13, h: 0.025, y: 0.06 }, { z: 0.72, w: 0.05, h: 0.012, y: 0.22 }], i % 2 ? SUIT('#2c4450', 0.3, 0.4) : cu, { seg: 8, rx: Math.PI / 2 }), 0, -a + Math.PI / 2, 0); }
      });
    },
  },
  specula: {
    build: LADY, tall: 16, stance: 'regal',
    make(k, b) {
      const mir: Look = { c: '#f2f4ff', rough: 0.02, metal: 1 };
      const pink = GLOW('#ff8adf', 4);
      const d = { suit: { ...mir, c: '#d8dcf0' }, suit2: { c: '#2a1230', rough: 0.2, metal: 0.7, pat: 'hex' as const }, glove: mir, boot: mir, skin: { c: '#e8eaff', rough: 0.05, metal: 0.95 } };
      body(k, b, d, true);
      headOf(k, b, {
        skin: d.skin, eye: '#ff8adf',
        hair: (q, r) => {
          for (let i = 0; i < 9; i++) q.plate([[0, 0], [r * 0.45, r * 0.5], [r * 0.15, r * (2.2 + (i % 3) * 0.6)], [-r * 0.2, r * 0.7]], r * 0.07, i % 3 ? mir : { c: '#ff9fe4', rough: 0.05, metal: 0.8, glow: 0.5 }, (i - 4) * r * 0.2, r * 0.5, -r * 0.35 - Math.abs(i - 4) * r * 0.08, { rz: -(i - 4) * 0.26, rx: -0.35 });
        },
      });
      // Wings of broken mirror.
      k.bones(B.back, () =>
        k.both(() => {
          for (let i = 0; i < 9; i++) {
            const a = 0.2 + i * 0.2;
            const l = 1.35 - Math.abs(i - 3) * 0.12;
            k.at(0.16, b.torso * 0.8, -0.18, () => k.plate([[-0.03, 0.3], [0.09, 0.42], [0.13, l * 0.8], [0.02, l + 0.25], [-0.09, l * 0.75]], 0.02, i % 3 === 1 ? { c: '#ffb0ea', rough: 0.04, metal: 0.9, glow: 0.4 } : mir, 0, 0, i * 0.012, { b: 0.005 }), 0, 0.25, -a);
          }
        }),
      );
      k.bones(B.chest, () => {
        k.plate([[0, 0.11], [0.07, 0], [0, -0.13], [-0.07, 0]], 0.04, pink, 0, b.torso * 0.66, b.chest * 0.86);
        k.both(() => k.plate([[0, 0], [0.2, 0.08], [0.26, 0.28], [0.05, 0.16]], 0.03, mir, b.sh * 0.72, b.torso * 0.9, 0.05, { ry: 0.3 }));
      });
      k.bones(B.orbit, () => {
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.plate([[-0.08, -0.14], [0.09, -0.1], [0.05, 0.16], [-0.06, 0.1]], 0.012, mir, Math.cos(a) * 1.3, b.torso * 0.6 + Math.sin(i * 2.4) * 0.5, Math.sin(a) * 1.3, { rx: i, ry: i * 1.7 }); }
      });
    },
  },
  highrise: {
    build: { ...BRUTE, sh: 0.66, chest: 0.5, waist: 0.36, head: 0.12, upper: 0.5, fore: 0.56, arm: 0.16 }, tall: 126, stance: 'wade', windows: true,
    make(k, b) {
      const T = b.torso;
      const wall: Look = { c: '#8a8d98', rough: 0.45, metal: 0.4, pat: 'window' };
      const steel: Look = { c: '#b9bcc6', rough: 0.35, metal: 0.45, pat: 'panel' };
      const red = GLOW('#ff3355', 5);
      const amber = GLOW('#ffb45a', 3);
      const d = { suit: steel, suit2: steel, glove: steel, boot: steel, skin: ARM('#8a90a0', 0.8, 0.3) };
      body(k, b, d);
      headOf(k, b, { skin: d.skin, eye: '#ff4a5a', mask: steel, hair: (q, r) => { q.box(r * 1.9, r * 0.7, r * 1.9, wall, 0, r * 0.95, 0, { b: r * 0.12 }); q.box(r * 1.5, r * 0.9, r * 1.5, wall, 0, r * 1.6, 0, { b: r * 0.1 }); for (let i = 0; i < 4; i++) q.cyl(r * 0.06, r * 0.02, r * (1.6 + (i % 2)), steel, (i - 1.5) * r * 0.4, r * 2.7, (i % 2) * r * 0.4, { seg: 5 }); q.ball(r * 0.09, red, r * 0.6, r * 4.0, 0, { seg: 6 }); q.box(r * 1.3, r * 0.5, r * 0.5, steel, 0, -r * 0.75, r * 0.6, { b: r * 0.12 }); } });
      k.bones(B.chest, () => {
        // Towers for shoulders, a street grid of lit floors across his chest, and the reactor.
        k.both(() => {
          k.box(0.42, 0.62, 0.46, wall, b.sh * 1.02, T * 1.12, 0, { b: 0.03 });
          k.box(0.26, 0.34, 0.28, wall, b.sh * 0.94, T * 1.12 + 0.44, -0.02, { b: 0.02 });
          k.box(0.14, 0.24, 0.16, wall, b.sh * 1.2, T * 1.12 + 0.4, 0.08, { b: 0.02 });
          k.cyl(0.014, 0.006, 0.5, steel, b.sh * 0.94, T * 1.12 + 0.84, 0, { seg: 5 });
          k.ball(0.02, red, b.sh * 0.94, T * 1.12 + 1.09, 0, { seg: 6 });
          k.box(0.36, 0.42, 0.14, wall, 0.25, T * 0.78, b.chest * 0.66, { b: 0.03, rz: -0.06 });
          k.box(0.42, 0.03, 0.48, amber, b.sh * 1.02, T * 1.12 - 0.32, 0, { b: 0.01 });
        });
        k.ring(0.16, 0.035, steel, 0, T * 0.74, b.chest * 0.82, { seg: 28, side: 8 });
        k.ball(0.125, GLOW('#ff3355', 9), 0, T * 0.74, b.chest * 0.8, { seg: 16, sz: 0.5 });
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.box(0.05, 0.12, 0.05, steel, Math.cos(a) * 0.19, T * 0.74 + Math.sin(a) * 0.19, b.chest * 0.84, { rz: a - Math.PI / 2, b: 0.01 }); }
        k.both(() => { for (let i = 0; i < 4; i++) k.box(b.waist * 0.8, 0.07, 0.1, i % 2 ? steel : wall, b.waist * 0.45, T * (0.28 + i * 0.09), b.waist * 0.78, { b: 0.015 }); });
      });
      for (const [f, a, s] of [[B.foreR, B.armR, 1], [B.foreL, B.armL, -1]] as const) {
        const y = T * 0.93;
        k.bones(a, () => k.box(0.3, b.upper * 0.7, 0.3, wall, s * b.sh, y - b.upper * 0.55, 0, { b: 0.02 }));
        k.bones(f, () => {
          k.box(0.4, b.fore * 0.72, 0.4, wall, s * b.sh, y - b.upper - b.fore * 0.45, 0, { b: 0.03, tx: 0.8, tz: 0.8 });
          k.box(0.44, 0.05, 0.44, red, s * b.sh, y - b.upper - b.fore * 0.84, 0, { b: 0.01 });
          k.box(0.42, 0.34, 0.4, steel, s * b.sh, y - b.upper - b.fore * 1.12, 0.02, { b: 0.07 });
        });
      }
      for (const [f, s] of [[B.legR, 1], [B.legL, -1]] as const) k.bones(f, () => k.box(0.34, b.thigh * 0.8, 0.36, wall, s * b.hip * 0.7, -0.04 - b.thigh * 0.5, 0, { b: 0.03 }));
    },
  },
  syzygy: {
    build: { ...LADY, sh: 0.33 }, tall: 32, stance: 'regal', gown: true,
    cape: { outside: '#150a2c', inside: '#7a4ae0', len: 2.3, width: 1.3, glow: '#b48bff', ragged: 0.35 },
    make(k, b) {
      const sil = ARM('#cfc4ee', 1, 0.12);
      const v = GLOW('#b48bff', 5);
      const d = { suit: SUIT('#1a0e34', 0.6, 0.22), suit2: SUIT('#120a26', 0.6, 0.25), glove: sil, boot: sil, skin: SKIN('#6e5470') };
      body(k, b, d, true);
      headOf(k, b, {
        skin: d.skin, eye: '#d8b8ff',
        hair: (q, r) => {
          q.ball(r * 1.05, { c: '#120a20', rough: 0.3 }, 0, r * 0.25, -r * 0.16, { seg: 16 });
          // The crown: an eclipse, with phases of the moon round it.
          q.ring(r * 2.3, r * 0.16, sil, 0, r * 1.0, -r * 0.9, { seg: 60, side: 8 });
          q.ring(r * 2.05, r * 0.05, v, 0, r * 1.0, -r * 0.85, { seg: 60, side: 6 });
          q.ring(r * 2.7, r * 0.05, v, 0, r * 1.0, -r * 0.95, { seg: 60, side: 6, arc: Math.PI, rz: 0 });
          for (let i = 0; i < 7; i++) { const a = Math.PI * (i / 6); q.ball(r * (0.2 + 0.18 * (1 - Math.abs(i - 3) / 3)), i === 3 ? GLOW('#efe4ff', 5) : sil, Math.cos(a) * r * 3.0, r * 1.0 + Math.sin(a) * r * 3.0, -r * 0.95, { seg: 10 }); }
        },
      });
      k.bones(B.chest, () => {
        k.ball(0.075, GLOW('#efe4ff', 7), 0, b.torso * 0.68, b.chest * 0.9, { seg: 12 });
        k.ring(0.12, 0.014, sil, 0, b.torso * 0.68, b.chest * 0.88, { seg: 28, side: 6 });
        k.both(() => {
          k.loft([{ z: 0, w: 0.12, h: 0.14 }, { z: 0.12, w: 0.2, h: 0.15, x: 0.03 }, { z: 0.34, w: 0.02, h: 0.02, x: 0.2 }], sil, { seg: 14, rx: -Math.PI / 2, rz: -0.5, x: b.sh, y: b.torso * 0.94 });
          k.tube([[0.06, b.torso * 0.6, b.chest * 0.86], [0.16, b.torso * 0.42, b.waist], [0.18, b.torso * 0.2, 0.1]], 0.012, v, { side: 5 });
        });
      });
      k.bones(B.hips, () => {
        // A gown that hangs in slow orbit.
        for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; k.at(Math.cos(a) * 0.17, 0.04, Math.sin(a) * 0.14, () => k.loft([{ z: 0, w: 0.06, h: 0.02 }, { z: 0.5, w: 0.13, h: 0.02, y: 0.1 }, { z: 1.0, w: 0.15, h: 0.016, y: 0.26 }, { z: 1.45, w: 0.04, h: 0.01, y: 0.5 }], i % 2 ? SUIT('#241046', 0.6, 0.2) : { c: '#4a2a90', rough: 0.2, metal: 0.7, glow: 0.25 }, { seg: 8, rx: Math.PI / 2 }), 0, -a + Math.PI / 2, 0); }
      });
    },
  },
  fathom: {
    build: { ...HERO, sh: 0.5, chest: 0.37, waist: 0.27, arm: 0.12 }, tall: 17, stance: 'ride',
    cape: { outside: '#0e3a38', inside: '#1e8f78', len: 2.0, width: 1.1, glow: '#45ffc8', ragged: 1 },
    make(k, b) {
      const brass: Look = { c: '#b08a3e', rough: 0.35, metal: 0.95, pat: 'panel' };
      const g = GLOW('#45ffc8', 5);
      const weed: Look = { c: '#1f5a44', rough: 0.7, pat: 'organic' };
      const d = { suit: { c: '#28504e', rough: 0.45, metal: 0.3, pat: 'hex' as const }, suit2: { c: '#173634', rough: 0.5, metal: 0.2, pat: 'hex' as const }, glove: brass, boot: brass, skin: SKIN('#5f8a80') };
      body(k, b, d);
      headOf(k, b, {
        skin: d.skin, eye: '#8affe0',
        hair: (q, r) => {
          // An old diver's helm with the faceplate gone, a beard of kelp, antlers of coral.
          q.ring(r * 1.3, r * 0.28, brass, 0, -r * 0.7, 0, { rx: Math.PI / 2, seg: 24, side: 8 });
          q.ball(r * 1.32, brass, 0, r * 0.35, -r * 0.42, { seg: 18 });
          q.ring(r * 1.12, r * 0.14, brass, 0, r * 0.1, r * 0.52, { seg: 24, side: 8 });
          for (let i = 0; i < 9; i++) { const x = (i - 4) * r * 0.2; q.tube([[x, -r * 0.6, r * 0.7], [x * 1.3, -r * 1.5, r * 1.0], [x * 1.1 + r * 0.2 * Math.sin(i * 2), -r * (2.6 + (i % 3) * 0.7), r * 0.8]], (u) => r * 0.2 * (1 - u * 0.85), i % 3 ? weed : { c: '#dfe9d8', rough: 0.7 }, { side: 6, seg: 8 }); }
          q.both(() => { q.tube([[r * 0.7, r * 1.2, -r * 0.3], [r * 1.5, r * 2.2, -r * 0.3], [r * 1.6, r * 3.4, -r * 0.1]], (u) => r * 0.2 * (1 - u * 0.7), { c: '#e0a088', rough: 0.6 }, { side: 6 }); q.tube([[r * 1.5, r * 2.2, -r * 0.3], [r * 2.3, r * 2.7, 0], [r * 2.6, r * 3.5, 0]], (u) => r * 0.13 * (1 - u * 0.7), { c: '#e0a088', rough: 0.6 }, { side: 6 }); q.ball(r * 0.12, g, r * 1.6, r * 3.45, -r * 0.1, { seg: 6 }); });
        },
      });
      k.bones(B.chest, () => {
        k.cyl(0.1, 0.1, 0.08, brass, 0, b.torso * 0.72, b.chest * 0.78, { rx: Math.PI / 2, seg: 16 });
        k.ball(0.07, g, 0, b.torso * 0.72, b.chest * 0.86, { seg: 12, sz: 0.6 });
        k.both(() => { k.ball(0.21, brass, b.sh, b.torso * 0.98, 0, { seg: 14, sy: 0.8 }); for (let i = 0; i < 4; i++) k.ball(0.045, { c: '#d8d2c0', rough: 0.8 }, b.sh + Math.cos(i * 1.6) * 0.15, b.torso * 1.1, Math.sin(i * 1.6) * 0.13, { seg: 8 }); });
      });
      // The harpoon.
      k.bones(B.foreR, () => {
        const x = b.sh;
        const y = b.torso * 0.93 - b.upper - b.fore * 1.12;
        k.cyl(0.028, 0.028, 2.7, brass, x, y, 0.3, { rx: Math.PI / 2, seg: 8 });
        for (const s of [-1, 0, 1]) k.cyl(0.03, 0.002, s ? 0.42 : 0.6, g, x + s * 0.13, y, 1.8, { rx: Math.PI / 2, seg: 6 });
        k.box(0.32, 0.05, 0.07, brass, x, y, 1.55, { b: 0.015 });
      });
    },
  },
  aureon: {
    build: { ...HERO, sh: 0.46, chest: 0.345, waist: 0.19, arm: 0.11 }, tall: 28, stance: 'regal',
    cape: { outside: '#fff4dc', inside: '#ffb52e', len: 2.4, width: 1.25, glow: '#ffd76a' },
    make(k, b) {
      const gold = ARM('#f0b43c', 1, 0.14);
      const wht: Look = { c: '#f6f3ea', rough: 0.24, metal: 0.25, pat: 'hex' };
      const sun = GLOW('#ffd76a', 7);
      const d = { suit: wht, suit2: wht, glove: gold, boot: gold, skin: SKIN('#d9a27c') };
      body(k, b, d);
      headOf(k, b, {
        skin: d.skin, eye: '#fff0b0',
        hair: (q, r) => {
          q.ball(r * 1.0, { c: '#f2c45a', rough: 0.35, metal: 0.3 }, 0, r * 0.32, -r * 0.14, { sx: 0.95, seg: 16 });
          for (let i = 0; i < 7; i++) q.tube([[(i - 3) * r * 0.24, r * 0.75, r * 0.62 - Math.abs(i - 3) * r * 0.08], [(i - 3) * r * 0.3, r * (1.5 - Math.abs(i - 3) * 0.09), r * 0.25], [(i - 3) * r * 0.34, r * (1.42 - Math.abs(i - 3) * 0.1), -r * 0.7], [(i - 3) * r * 0.36, r * 0.75, -r * 1.35]], (u) => r * 0.27 * (1 - u * 0.7), { c: '#f2c45a', rough: 0.35, metal: 0.3 }, { side: 7, seg: 12 });
          // The smile. It never changes.
          q.box(r * 0.62, r * 0.17, r * 0.08, { c: '#ffffff', glow: 1.4 }, 0, -r * 0.52, r * 0.78, { b: r * 0.03 });
        },
      });
      k.bones(B.back, () => {
        // The sun he wears.
        k.ring(0.78, 0.04, sun, 0, b.torso * 1.28, -0.2, { seg: 64, side: 8 });
        k.ring(0.9, 0.03, gold, 0, b.torso * 1.28, -0.2, { seg: 64, side: 8 });
        for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; const l = i % 2 ? 0.26 : 0.5; k.at(Math.cos(a) * 0.95, b.torso * 1.28 + Math.sin(a) * 0.95, -0.2, () => k.cyl(0.05, 0.004, l, i % 2 ? sun : gold, 0, l / 2, 0, { seg: 4 }), 0, 0, a - Math.PI / 2); }
      });
      k.bones(B.chest, () => {
        k.cyl(0.11, 0.11, 0.05, gold, 0, b.torso * 0.76, b.chest * 0.8, { rx: Math.PI / 2, seg: 24 });
        k.ball(0.08, sun, 0, b.torso * 0.76, b.chest * 0.84, { seg: 14, sz: 0.5 });
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.box(0.02, 0.09, 0.02, gold, Math.cos(a) * 0.17, b.torso * 0.76 + Math.sin(a) * 0.17, b.chest * 0.76, { rz: a - Math.PI / 2, b: 0.005 }); }
        k.both(() => {
          k.loft([{ z: -0.05, w: 0.17, h: 0.17 }, { z: 0.08, w: 0.2, h: 0.18 }, { z: 0.2, w: 0.13, h: 0.12 }, { z: 0.26, w: 0.02, h: 0.02, x: 0.03 }], gold, { seg: 16, rx: -Math.PI / 2, rz: -0.55, x: b.sh, y: b.torso * 0.93 });
          k.tube([[0.08, b.torso * 0.28, b.waist * 0.86], [0.16, b.torso * 0.5, b.chest * 0.62], [0.3, b.torso * 0.72, b.chest * 0.56]], 0.018, gold, { side: 6 });
        });
      });
      k.bones(B.hips, () => k.box(0.12, 0.1, 0.06, sun, 0, 0.065, b.hip * 0.88, { b: 0.02 }));
    },
  },
};

// ---------------------------------------------------------------------------------------------- cloth

const CW = 14;
const CH = 18;
/** A cape's flat grid: u across, v down. The shader hangs it from the shoulders and lets the wind have it. */
function capeGeo(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, CW, CH);
  const p = g.getAttribute('position');
  const n = p.count;
  const col = new Float32Array(n * 3).fill(1);
  const mat = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    mat[i * 4] = 0.75;
    mat[i * 4 + 3] = 0;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
  return g;
}
const CAPE_V = /* glsl */ `
vec3 capeAt(vec2 q){
  float u = q.x * 2. - 1., v = 1. - q.y;
  // Gathered at the neck, wide at the hem, blown up and back with waves running down it.
  float w = mix(uCape.y * .42, uCape.y * (1. + .25 * sin(uTime * 1.3 + uCape.w)), smoothstep(0., .9, v));
  float t = uTime * 7. + uCape.w;
  float a = v * v * .34;
  float wave = sin(v * 7. - t + u * 1.6) * .5 + sin(v * 12. - t * 1.5 - u * 2.8) * .28 + sin(u * 5. + t * .7) * .22;
  float fold = cos(u * 9.4) * .05 * (.3 + v);
  float lift = .25 + .75 * uWind;
  return vec3(u * w + a * .22 * sin(t * .4), -v * uCape.x * (1. - lift * .55) + a * wave * .5, -.12 - v * uCape.x * lift * .8 + a * wave + fold - abs(u) * -.1 * (1. - v));
}`;

export class CapeView {
  readonly mesh: THREE.Mesh;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material) {
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
  }
}

function capeMat(mats: Materials, c: NonNullable<HeroSpec['cape']>, seed: number) {
  return mats.uber({
    side: THREE.DoubleSide, rim: 0.9, key: 'cape',
    uniforms: {
      uCape: { value: new THREE.Vector4(c.len, c.width / 2, c.ragged ?? 0, seed) },
      uIn: { value: new THREE.Color(c.inside) }, uOut: { value: new THREE.Color(c.outside) }, uTrim: { value: new THREE.Color(c.glow ?? '#000000') }, uWind: { value: 0.6 }, uGone: { value: 0 },
    },
    declV: 'varying vec2 vQ;\n' + CAPE_V,
    declF: 'varying vec2 vQ;',
    vert: 'vQ = uv; transformed = capeAt(uv);',
    frag: `
      float edge = min(vQ.x, 1. - vQ.x);
      float tear = uCape.z * (.10 * vn2(vec2(vQ.x * 13., 3.)) + .10 * abs(fract(vQ.x * 6.) - .5));
      if (vQ.y < tear || h21(floor(vQ * 60.)) < uGone * 1.2) discard;
      vec3 cloth = gl_FrontFacing ? uIn : uOut;
      diffuseColor.rgb = cloth * (.82 + .18 * sin(vQ.x * 60.));
      roughnessFactor = .6;
      totalEmissiveRadiance = cloth * .10 + uTrim * (smoothstep(.035, .012, edge) + smoothstep(tear + .035, tear + .01, vQ.y)) * 2.2;
      // Cloth is thin: light comes through.
      totalEmissiveRadiance += cloth * uSunCol * .05;
      normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      if (dot(normal, vViewPosition) < 0.) normal = -normal;`,
  });
}

// ---------------------------------------------------------------------------------------------- one villain, live

type Pose = Float32Array; // N bones x 3 angles
const _p = new Float32Array(N * 3);

/** Geometry shared by every copy of a villain. */
export interface HeroModel {
  spec: HeroSpec;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
  capeG: THREE.BufferGeometry | null;
  scale: number;
  dispose(): void;
}

export function heroModel(id: AnyFoe, mats: Materials): HeroModel {
  const spec = HEROES[id];
  const k = new Kit();
  spec.make(k, spec.build);
  const b = spec.build;
  const tall = b.torso * 1.16 + b.head * 2 + b.thigh + b.shin;
  const geo = k.build(true);
  const mat = mats.uber({ rim: spec.windows ? 1.6 : 0.95, env: 1.25, key2: spec.windows ? 1.15 : 0.55, windows: spec.windows, alarm: spec.windows ? '#ff4a3a' : undefined, panel: 0.6, rock: 1.1, key: `hero${spec.windows ? 'w' : ''}`,
    // Edged in their own colour, like ink round a drawing: at two hundred metres a second it's the edge you see.
    uniforms: { uTint: { value: new THREE.Color((BOSSES as Record<string, { color: string }>)[id]?.color ?? (FOES as Record<string, { color: string }>)[id].color) } },
    frag: 'totalEmissiveRadiance += uTint * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.6) * 2.2;' });
  if (spec.windows) {
    // The window pattern is drawn in metres: scale the body's coordinates up to building size for it.
    const old = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      old.call(mat, sh, r);
      sh.vertexShader = sh.vertexShader.replace('vObj = position * cScale;', 'vObj = position * 36.;');
    };
    (mat.userData.u.uPanel as { value: number }).value = 1 / 16;
  }
  const capeG = spec.cape ? capeGeo() : null;
  return { spec, geo, mat, capeG, scale: spec.tall / tall, dispose: () => (geo.dispose(), capeG?.dispose()) };
}

export class HeroView {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = [];
  private cur: Pose = new Float32Array(N * 3);
  private cape: THREE.Mesh | null = null;
  private capeU: Record<string, THREE.IUniform> | null = null;
  readonly mat: THREE.MeshStandardMaterial;
  private spin = 0;
  private base: number;

  constructor(readonly model: HeroModel, mats: Materials, seed = 0) {
    const { spec } = model;
    this.mat = model.mat;
    this.mesh = new THREE.SkinnedMesh(model.geo, model.mat);
    const P = pivotsOf(spec.build);
    this.base = P[0].y;
    for (let i = 0; i < N; i++) this.bones.push(new THREE.Bone());
    for (let i = 0; i < N; i++) {
      const p = PARENT[i];
      this.bones[i].position.copy(P[i]);
      if (p >= 0) {
        this.bones[i].position.sub(P[p]);
        this.bones[p].add(this.bones[i]);
      }
      this.bones[i].rotation.order = 'YXZ';
    }
    this.mesh.add(this.bones[0]);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.root.add(this.mesh);
    if (spec.cape && model.capeG) {
      const m = capeMat(mats, spec.cape, seed * 7);
      this.capeU = m.userData.u;
      this.cape = new CapeView(model.capeG, m).mesh;
      this.cape.position.set(0, spec.build.torso * 0.72, -spec.build.chest * 0.3);
      this.bones[B.chest].add(this.cape);
    }
    this.root.scale.setScalar(model.scale);
    this.root.visible = false;
  }

  /** Poses the figure. `act` is the attack in progress ('' none), `k` 0..1 through it, `hurt` 0..1, `lean` sideways speed. */
  pose(dt: number, time: number, act: string, k: number, hurt: number, lean: number, dying: number) {
    const p = _p.fill(0);
    const set = (b: number, x: number, y = 0, z = 0) => {
      p[b * 3] = x;
      p[b * 3 + 1] = y;
      p[b * 3 + 2] = z;
    };
    const b1 = Math.sin(time * 1.9);
    const b2 = Math.sin(time * 1.9 + 1.1);
    const st = this.model.spec.stance;
    // Arms hang down; -x swings them forward (toward the camera), z out to the side.
    if (st === 'run') {
      const c = time * 16;
      set(B.hips, 0.35);
      set(B.chest, 0.12, Math.sin(c) * 0.25);
      set(B.head, -0.4);
      set(B.legR, Math.sin(c) * 1.05 - 0.2);
      set(B.legL, -Math.sin(c) * 1.05 - 0.2);
      set(B.shinR, 0.9 + Math.cos(c) * 0.75);
      set(B.shinL, 0.9 - Math.cos(c) * 0.75);
      set(B.armR, -Math.sin(c) * 1.0, 0, 0.22);
      set(B.armL, Math.sin(c) * 1.0, 0, -0.22);
      set(B.foreR, -1.45);
      set(B.foreL, -1.45);
    } else if (st === 'wade') {
      const c = time * 1.5;
      set(B.hips, 0.08, Math.sin(c) * 0.1, Math.sin(c) * 0.05);
      set(B.chest, 0.1, -Math.sin(c) * 0.18);
      set(B.head, 0.16, Math.sin(time * 0.5) * 0.25);
      set(B.legR, -Math.sin(c) * 0.6);
      set(B.legL, Math.sin(c) * 0.6);
      set(B.shinR, 0.35 + Math.cos(c) * 0.3);
      set(B.shinL, 0.35 - Math.cos(c) * 0.3);
      set(B.armR, Math.sin(c) * 0.45 - 0.1, 0, 0.3);
      set(B.armL, -Math.sin(c) * 0.45 - 0.1, 0, -0.3);
      set(B.foreR, -0.55);
      set(B.foreL, -0.55);
    } else if (st === 'ride') {
      set(B.hips, -0.1);
      set(B.chest, 0.16 + b1 * 0.04, b2 * 0.08);
      set(B.head, -0.06, b1 * 0.12);
      set(B.legR, -1.15, 0, 0.5);
      set(B.legL, -1.15, 0, -0.5);
      set(B.shinR, 1.35);
      set(B.shinL, 1.35);
      set(B.armR, -0.65 + b1 * 0.06, 0, 0.5);
      set(B.foreR, -0.7);
      set(B.armL, -0.5, 0, -0.35);
      set(B.foreL, -0.95);
    } else {
      // Hovering: one knee up, toes down, chest out.
      const arms = st === 'arms' ? 1.05 : st === 'regal' ? 0.42 : 0.55;
      set(B.hips, 0.12 + b1 * 0.03, 0, 0);
      set(B.chest, -0.14 + b2 * 0.03);
      set(B.head, 0.1, Math.sin(time * 0.8) * 0.14);
      const knee = this.model.spec.gown ? 0.12 : 1;
      set(B.legR, (-0.62 + b1 * 0.05) * knee, 0, 0.1 * knee);
      set(B.shinR, (1.15 + b2 * 0.05) * knee);
      set(B.legL, 0.06 + b2 * 0.05, 0, -0.06);
      set(B.shinL, 0.3 + b1 * 0.05);
      set(B.armR, -0.12 + b2 * 0.06, 0, arms + b1 * 0.05);
      set(B.armL, -0.12 - b2 * 0.06, 0, -arms - b1 * 0.05);
      set(B.foreR, st === 'arms' ? -0.35 : -0.55, 0, st === 'arms' ? 0.35 : 0);
      set(B.foreL, st === 'arms' ? -0.35 : -0.55, 0, st === 'arms' ? -0.35 : 0);
    }
    if (act) {
      const wind = clamp(k / 0.45, 0, 1);
      const go = clamp((k - 0.45) / 0.18, 0, 1);
      const back = clamp((k - 0.8) / 0.2, 0, 1);
      const w = 1 - back;
      const mix = (b: number, x: number, y: number, z: number) => {
        p[b * 3] += (x - p[b * 3]) * w;
        p[b * 3 + 1] += (y - p[b * 3 + 1]) * w;
        p[b * 3 + 2] += (z - p[b * 3 + 2]) * w;
      };
      if (act === 'slam' || act === 'rip' || act === 'cars' || act === 'moons' || act === 'shock' || act === 'meteors' || act === 'tentacles') {
        // Both arms up, then down hard.
        const a = -2.75 * wind + 2.1 * go;
        mix(B.armR, a, 0, 0.32);
        mix(B.armL, a, 0, -0.32);
        mix(B.foreR, -0.5 + go * 0.35, 0, 0);
        mix(B.foreL, -0.5 + go * 0.35, 0, 0);
        mix(B.chest, -0.35 * wind + 0.85 * go, 0, 0);
      } else if (act === 'sweep' || act === 'gust' || act === 'mirrors') {
        // One arm hauled right across.
        mix(B.armR, -1.5, 0.9 * wind - 2.2 * go, 0.25);
        mix(B.foreR, -0.2, 0, 0);
        mix(B.chest, 0, 0.6 * wind - 1.3 * go, 0);
      } else if (act === 'flip' || act === 'wells' || act === 'ice') {
        // Hands spread, then turned over.
        mix(B.armR, -1.35, 0, 0.6 - go * 0.5);
        mix(B.armL, -1.35, 0, -0.6 + go * 0.5);
        mix(B.foreR, -0.3 - 0.6 * (1 - go), 0, 0);
        mix(B.foreL, -0.3 - 0.6 * (1 - go), 0, 0);
        mix(B.chest, -0.25 * wind + 0.3 * go, 0, 0);
        mix(B.head, 0.25, 0, 0);
      } else {
        // Point at you and let go.
        mix(B.armR, -0.5 - 1.05 * wind, 0, 0.1);
        mix(B.foreR, -1.3 * (1 - go), 0, 0);
        mix(B.chest, 0, 0.45 * wind - 0.75 * go, 0);
        mix(B.armL, 0.5 * wind, 0, -0.55);
      }
    }
    if (hurt > 0) {
      p[B.chest * 3] -= hurt * 0.5;
      p[B.head * 3] -= hurt * 0.4;
      p[B.armR * 3 + 2] += hurt * 0.4;
      p[B.armL * 3 + 2] -= hurt * 0.4;
    }
    if (dying > 0) {
      const q = Math.min(1, dying * 4);
      const flail = Math.sin(time * 19) * 0.5;
      for (const [b, x, z] of [[B.armR, -2.2 + flail, 0.9], [B.armL, -2.0 - flail, -0.9], [B.legR, -0.5 + flail, 0.3], [B.legL, 0.4 - flail, -0.3], [B.chest, -0.5, 0]] as const) {
        p[b * 3] += (x - p[b * 3]) * q;
        p[b * 3 + 2] += (z - p[b * 3 + 2]) * q;
      }
    }
    p[B.hips * 3 + 2] -= clamp(lean * 0.02, -0.5, 0.5);
    this.spin += dt * (act ? 3.2 : 1.1);
    p[B.orbit * 3 + 1] = 0;
    const fast = st === 'run' && !act && !dying ? 60 : act ? 16 : 9;
    for (let i = 0; i < N * 3; i++) this.cur[i] = damp(this.cur[i], p[i], fast, dt);
    for (let i = 0; i < N; i++) this.bones[i].rotation.set(this.cur[i * 3], this.cur[i * 3 + 1], this.cur[i * 3 + 2]);
    this.bones[B.orbit].rotation.set(Math.sin(this.spin * 0.6) * 0.15, this.spin, 0);
    this.bones[B.hips].position.y = this.base + (st === 'wade' ? Math.abs(Math.sin(time * 1.5)) * 0.03 : 0);
    if (this.capeU) this.capeU.uWind.value = damp(this.capeU.uWind.value as number, act ? 0.85 : 0.5 + 0.12 * b1, 3, dt);
  }

  dispose() {
    this.mesh.skeleton.dispose();
  }
}
