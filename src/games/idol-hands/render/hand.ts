// A giant stone hand, as sixteen pieces and a pose. The same hand chases you, holds up the shrines and offers the idol.

import * as THREE from 'three';

/** Each finger: how far it bends at its three joints (0 straight, 1.5 a fist), and how far it's spread. */
export interface Pose {
  curl: [number, number, number][];
  spread: number[];
  thumb: [number, number, number];
  /** Wrist bend. */
  wrist: number;
}

const FINGERS = [
  { x: -0.44, s: 0.82, w: 0.94 },
  { x: -0.15, s: 0.98, w: 1 },
  { x: 0.15, s: 1.06, w: 1.02 },
  { x: 0.44, s: 0.94, w: 1 },
];
const LEN = [0.62, 0.46, 0.4];
export const PIECES = ['h_palm', 'h_wrist', 'h_f0', 'h_f0b', 'h_f1', 'h_f2', 'h_t0', 'h_t1'];

const m = new THREE.Matrix4();
const e = new THREE.Euler();
const at = new THREE.Matrix4();

/** Where every piece goes, given the hand's own place in the world. `emit` is called sixteen times, always in the same order. */
export function layHand(root: THREE.Matrix4, p: Pose, emit: (piece: string, at: THREE.Matrix4) => void) {
  emit('h_palm', root);
  emit('h_wrist', at.copy(root).multiply(m.makeRotationX(p.wrist)));
  for (let i = 0; i < 4; i++) {
    const f = FINGERS[i];
    const c = p.curl[i];
    at.copy(root).multiply(m.makeTranslation(f.x, 0.06, -1.06));
    at.multiply(m.makeRotationFromEuler(e.set(-c[0], -p.spread[i], 0, 'YXZ')));
    const scale = m.clone().makeScale(f.w, f.w, f.s);
    emit(i === 2 ? 'h_f0' : 'h_f0b', at.clone().multiply(scale));
    for (let j = 1; j < 3; j++) {
      at.multiply(m.makeTranslation(0, 0, -LEN[j - 1] * f.s)).multiply(m.makeRotationX(-c[j]));
      emit(j === 1 ? 'h_f1' : 'h_f2', at.clone().multiply(scale));
    }
  }
  at.copy(root).multiply(m.makeTranslation(0.6, -0.06, -0.42)).multiply(m.makeRotationFromEuler(e.set(-p.thumb[0], -p.thumb[1], 0, 'YXZ')));
  emit('h_t0', at.clone());
  at.multiply(m.makeTranslation(0, 0, -0.56)).multiply(m.makeRotationX(-p.thumb[2]));
  emit('h_t1', at.clone());
}

export const POSES = {
  open: { curl: [[-0.1, 0.12, 0.1], [-0.08, 0.1, 0.08], [-0.08, 0.1, 0.08], [-0.1, 0.12, 0.1]], spread: [-0.26, -0.08, 0.08, 0.24], thumb: [0, 0.95, 0.15], wrist: 0 },
  cup: { curl: [[0.5, 0.45, 0.3], [0.45, 0.45, 0.3], [0.45, 0.45, 0.3], [0.5, 0.45, 0.3]], spread: [-0.12, -0.04, 0.04, 0.12], thumb: [0.35, 0.8, 0.3], wrist: 0 },
  arch: { curl: [[0.32, 0.3, 0.2], [0.28, 0.26, 0.18], [0.28, 0.26, 0.18], [0.32, 0.3, 0.2]], spread: [-0.1, -0.03, 0.03, 0.1], thumb: [0.1, 0.75, 0.2], wrist: 0 },
  fist: { curl: [[1.45, 1.5, 0.9], [1.45, 1.5, 0.9], [1.45, 1.5, 0.9], [1.45, 1.5, 0.9]], spread: [0, 0, 0, 0], thumb: [1.0, 0.1, 0.8], wrist: 0 },
  point: { curl: [[1.4, 1.5, 0.9], [1.4, 1.5, 0.9], [1.35, 1.5, 0.9], [0, 0.05, 0.03]], spread: [0, 0, 0, 0], thumb: [0.9, 0.2, 0.7], wrist: 0 },
} satisfies Record<string, Pose>;
