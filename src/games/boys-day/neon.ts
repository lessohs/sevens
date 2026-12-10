// The bus's neon: a pool of coloured light on the road underneath it and glowing strips down both sides, cycling
// through hot pink, cyan and lime (brighter the faster it goes). No real lights: the glow is the bloom's job, so
// nothing recompiles mid-run.

import * as THREE from 'three';
import { BUS } from './rules.ts';

export function makeNeon() {
  const group = new THREE.Group();
  group.name = 'neon';
  // The pool under the bus: a soft radial gradient on a flat plane, added onto the road.
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const poolMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(2, 0.3, 1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(BUS.width + 3.2, BUS.length + 4), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.08;
  pool.renderOrder = 1;
  group.add(pool);
  // The strips: thin bars down each side at the skirt, and across the back.
  const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 2.4) });
  const side = new THREE.BoxGeometry(0.06, 0.07, BUS.length * 0.92);
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(side, stripMat);
    m.position.set(s * (BUS.width / 2 + 0.03), 0.42, 0);
    group.add(m);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(BUS.width * 0.9, 0.07, 0.06), stripMat);
  back.position.set(0, 0.42, BUS.length / 2 + 0.03);
  group.add(back);

  const col = new THREE.Color();
  return {
    group,
    /** Per frame: the clock (s) and the bus's speed (m/s). */
    update(t: number, speed: number) {
      const hue = (t * 0.08) % 1;
      const boost = 1 + Math.min(1, speed / 25) * 0.8;
      col.setHSL(hue, 1, 0.55);
      stripMat.color.setRGB(col.r * 3 * boost, col.g * 3 * boost, col.b * 3 * boost);
      poolMat.color.setRGB(col.r * 1.6 * boost, col.g * 1.6 * boost, col.b * 1.6 * boost);
      pool.scale.setScalar(1 + Math.sin(t * 6) * 0.04);
    },
  };
}
