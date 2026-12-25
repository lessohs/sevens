// The two detail maps everything is textured with, painted by code at load: armour panelling (seams, rivets, vents,
// scuffs) and rock (cracks, strata). RG is a normal, B is how deep in a seam or crack we are, A is a per-panel or
// per-patch variation the materials use for wear and shade.

import * as THREE from 'three';
import { clamp01, rng, smooth } from '../core/math.ts';

const N = 512;

function pack(height: Float32Array, cavity: Float32Array, vary: Float32Array, strength: number): THREE.DataTexture {
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = height[y * N + ((x + 1) % N)] - height[y * N + ((x + N - 1) % N)];
      const dy = height[((y + 1) % N) * N + x] - height[((y + N - 1) % N) * N + x];
      const nx = -dx * strength;
      const ny = -dy * strength;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      d[i * 4] = 128 + nx * l * 127;
      d[i * 4 + 1] = 128 + ny * l * 127;
      d[i * 4 + 2] = clamp01(cavity[i]) * 255;
      d[i * 4 + 3] = clamp01(vary[i]) * 255;
    }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Tileable value noise: `cells` lattice cells across the tile. */
export function tileNoise(seed: number, cells: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const fx = (x / N) * cells;
    const fy = (y / N) * cells;
    const x0 = Math.floor(fx) % cells;
    const y0 = Math.floor(fy) % cells;
    const tx = smooth(fx - Math.floor(fx));
    const ty = smooth(fy - Math.floor(fy));
    const x1 = (x0 + 1) % cells;
    const y1 = (y0 + 1) % cells;
    const a = g[y0 * cells + x0] * (1 - tx) + g[y0 * cells + x1] * tx;
    const b = g[y1 * cells + x0] * (1 - tx) + g[y1 * cells + x1] * tx;
    return a * (1 - ty) + b * ty;
  };
}

export function panelTexture(): THREE.DataTexture {
  const r = rng(77);
  const h = new Float32Array(N * N).fill(1);
  const cav = new Float32Array(N * N);
  const vary = new Float32Array(N * N);
  const put = (x0: number, y0: number, w: number, hh: number) => {
    const shade = r();
    const raise = r() < 0.25 ? -0.55 : r() < 0.2 ? 0.5 : 0;
    const line = 1.5;
    for (let y = 0; y < hh; y++)
      for (let x = 0; x < w; x++) {
        const i = ((y0 + y) % N) * N + ((x0 + x) % N);
        const e = Math.min(x, y, w - 1 - x, hh - 1 - y);
        // Cut corners, so seams don't all meet square.
        const c = Math.min(x, w - 1 - x) + Math.min(y, hh - 1 - y);
        const cut = shade > 0.72 ? 12 : 0;
        const edge = Math.min(e, (c - cut) * 0.7);
        const g = clamp01(edge / line);
        h[i] = g * (1 + raise * clamp01((edge - 5) / 3));
        cav[i] = 1 - clamp01((edge - 0.4) / line);
        vary[i] = shade;
      }
    const kind = r();
    if (kind < 0.22 && w > 40 && hh > 26) {
      // A louvred vent.
      const vw = Math.floor(w * 0.6);
      const n = Math.max(2, Math.floor((hh * 0.6) / 7));
      for (let k = 0; k < n; k++)
        for (let y = 0; y < 4; y++)
          for (let x = 0; x < vw; x++) {
            const i = ((y0 + Math.floor(hh * 0.2) + k * 7 + y) % N) * N + ((x0 + Math.floor((w - vw) / 2) + x) % N);
            h[i] = 0.2 + y * 0.12;
            cav[i] = 0.9 - y * 0.12;
          }
    } else if (kind < 0.6) {
      // Rivets round the edge.
      for (let x = 10; x < w - 8; x += 16)
        for (const y of [8, hh - 9]) dot(x0 + x, y0 + y);
      for (let y = 10; y < hh - 8; y += 16)
        for (const x of [8, w - 9]) dot(x0 + x, y0 + y);
    } else if (kind < 0.7 && w > 50 && hh > 50) {
      // A round access hatch.
      const cr = Math.min(w, hh) * 0.3;
      for (let y = 0; y < hh; y++)
        for (let x = 0; x < w; x++) {
          const d = Math.abs(Math.hypot(x - w / 2, y - hh / 2) - cr);
          if (d < 2.2) {
            const i = ((y0 + y) % N) * N + ((x0 + x) % N);
            h[i] = d / 2.2;
            cav[i] = 1 - d / 2.2;
          }
        }
    }
  };
  const dot = (cx: number, cy: number) => {
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) {
        if (x * x + y * y > 5) continue;
        const i = ((cy + y + N) % N) * N + ((cx + x + N) % N);
        h[i] = 1.5;
        cav[i] = 0.25;
      }
  };
  const split = (x: number, y: number, w: number, hh: number, depth: number) => {
    const big = Math.max(w, hh);
    if (depth > 6 || big < 60 || (big < 170 && r() < 0.32)) return put(x, y, w, hh);
    const k = 0.3 + r() * 0.4;
    if (w > hh * (0.8 + r() * 0.5)) {
      const a = Math.round(w * k);
      split(x, y, a, hh, depth + 1);
      split(x + a, y, w - a, hh, depth + 1);
    } else {
      const a = Math.round(hh * k);
      split(x, y, w, a, depth + 1);
      split(x, y + a, w, hh - a, depth + 1);
    }
  };
  split(0, 0, N, N, 0);
  const n1 = tileNoise(5, 8);
  const n2 = tileNoise(6, 32);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      vary[i] = vary[i] * 0.55 + n1(x, y) * 0.25 + n2(x, y) * 0.2;
    }
  return pack(h, cav, vary, 1.5);
}

export function rockTexture(): THREE.DataTexture {
  const oct = [4, 8, 16, 32, 64, 128].map((c, i) => tileNoise(100 + i, c));
  const warp = tileNoise(200, 6);
  const h = new Float32Array(N * N);
  const cav = new Float32Array(N * N);
  const vary = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const wx = (x + warp(x, y) * 60 + N) % N;
      const wy = (y + warp((y + 170) % N, x) * 60 + N) % N;
      let a = 0.5;
      let s = 0;
      let ridge = 1;
      for (let k = 0; k < oct.length; k++) {
        const n = 1 - Math.abs(oct[k](wx, wy) * 2 - 1);
        s += n * n * a;
        if (k < 3) ridge = Math.min(ridge, Math.abs(oct[k](wx, wy) * 2 - 1) + k * 0.05);
        a *= 0.55;
      }
      const crack = 1 - clamp01(ridge / 0.06);
      const i = y * N + x;
      h[i] = s * 9 - crack * 1.6;
      cav[i] = clamp01(crack * 0.9 + (0.45 - s) * 0.9);
      vary[i] = oct[1](x, y) * 0.6 + oct[3](x, y) * 0.4;
    }
  return pack(h, cav, vary, 1.1);
}
