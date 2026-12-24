// Little painted views of each world, for the event cards (and the loading screen behind them). Plain 2D canvas: the
// sky, something enormous, three layers of scenery and the road running into it.

import { rng } from '../core/math.ts';
import type { WorldId } from '../core/tracks.ts';

interface Pal { sky: [string, string, string]; far: string; mid: string; near: string; strip: string; accent: string; orb: [string, string] }
const PALS: Record<WorldId, [Pal, Pal]> = {
  halcyon: [
    { sky: ['#0d2f78', '#8a3f8e', '#ff9a62'], far: '#9a4a78', mid: '#4a2552', near: '#1a1026', strip: '#38e0ff', accent: '#ff4f9a', orb: ['#ffb08a', '#8a4a7a'] },
    { sky: ['#05081a', '#1a1440', '#4a2468'], far: '#2a2456', mid: '#171334', near: '#080818', strip: '#19f0ff', accent: '#ff2f92', orb: ['#3a3a78', '#1a1a40'] },
  ],
  halo: [
    { sky: ['#04060f', '#16204a', '#5a2a5a'], far: '#33406e', mid: '#262a3c', near: '#101218', strip: '#ff8a3a', accent: '#5fc4ff', orb: ['#7fc0ff', '#123a6a'] },
    { sky: ['#06040f', '#2a1444', '#a0482c'], far: '#4a2a50', mid: '#241a30', near: '#0c0a12', strip: '#b06aff', accent: '#ff7a3a', orb: ['#ff9a5a', '#2a1a4a'] },
  ],
  abyss: [
    { sky: ['#041430', '#0a4a5c', '#1fa08c'], far: '#12606a', mid: '#0a3440', near: '#04141c', strip: '#35ffd0', accent: '#ff4fd8', orb: ['#d8fff4', '#4a90a0'] },
    { sky: ['#0a1420', '#1c3844', '#3a6a70'], far: '#1e4650', mid: '#122a32', near: '#060f14', strip: '#4dffe0', accent: '#8f6aff', orb: ['#6a8a94', '#2a424a'] },
  ],
  ember: [
    { sky: ['#1f6f9a', '#c8b098', '#ffc080'], far: '#d08a5c', mid: '#9a4c30', near: '#4a2018', strip: '#3fe0ff', accent: '#ff8a2a', orb: ['#fff0dc', '#b89a90'] },
    { sky: ['#180f3a', '#8a2a4a', '#ff6a34'], far: '#8a3440', mid: '#4a1a2a', near: '#1c0a12', strip: '#ff5a1f', accent: '#ffd03f', orb: ['#ffd8b8', '#7a3a50'] },
  ],
};

export function paintWorld(c: HTMLCanvasElement, world: WorldId, mood: 0 | 1, seed: number) {
  const g = c.getContext('2d');
  if (!g) return;
  const W = c.width;
  const H = c.height;
  const p = PALS[world][mood];
  const r = rng(seed);
  const hz = H * 0.62;
  const sky = g.createLinearGradient(0, 0, 0, hz);
  p.sky.forEach((q, i) => sky.addColorStop(i / 2, q));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  if (world === 'halo' || mood === 1) {
    g.fillStyle = '#fff';
    for (let i = 0; i < 90; i++) {
      g.globalAlpha = r() * 0.8;
      g.fillRect(r() * W, r() * hz * 0.8, 1.2, 1.2);
    }
    g.globalAlpha = 1;
  }
  // Something enormous overhead.
  const ox = W * (0.2 + r() * 0.2);
  const oy = world === 'halo' ? H * 0.78 : H * 0.28;
  const or = world === 'halo' ? H * 0.72 : H * 0.23;
  const orb = g.createRadialGradient(ox - or * 0.4, oy - or * 0.5, or * 0.1, ox, oy, or);
  orb.addColorStop(0, p.orb[0]);
  orb.addColorStop(0.75, p.orb[1]);
  orb.addColorStop(1, p.orb[1] + '00');
  g.globalAlpha = 0.9;
  g.fillStyle = orb;
  g.beginPath();
  g.arc(ox, oy, or, 0, 7);
  g.fill();
  if (world === 'halcyon' || world === 'halo') {
    g.strokeStyle = p.orb[0];
    for (let i = 0; i < 5; i++) {
      g.globalAlpha = 0.5 - i * 0.07;
      g.lineWidth = H * 0.012;
      g.beginPath();
      if (world === 'halcyon') g.ellipse(ox, oy, or * (1.45 + i * 0.15), or * (0.3 + i * 0.035), -0.35, 0, 7);
      else g.ellipse(W * 0.9, H * 1.2, W * (0.9 + i * 0.012), H * 1.18, -0.3, Math.PI * 0.95, Math.PI * 1.7);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  // Three layers, each darker and closer.
  const layer = (col: string, base: number, tall: number, step: number, lit: number) => {
    g.fillStyle = col;
    for (let x = -step; x < W + step; x += step * (0.7 + r() * 0.5)) {
      const mid = Math.abs(x / W - 0.56);
      const h = tall * (0.35 + r() * 0.65) * (0.35 + Math.min(1, mid * 2.6));
      const w = step * (0.7 + r() * 0.6);
      g.fillStyle = col;
      g.beginPath();
      if (world === 'halcyon') {
        g.rect(x, base - h, w, h + H);
        g.rect(x + w * 0.2, base - h * 1.18, w * 0.5, h);
        g.rect(x + w * 0.44, base - h * 1.4, w * 0.05, h);
      } else if (world === 'halo') {
        g.lineWidth = w * 0.22;
        g.strokeStyle = col;
        g.arc(x + w / 2, base + H * 0.05, h * 1.1, Math.PI * (1 + r() * 0.2), Math.PI * (1.6 + r() * 0.4));
        g.stroke();
        g.beginPath();
        g.moveTo(x, base - h * 0.5 * r());
        for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i) * w * 0.4, base - h * r() + Math.sin(i) * w * 0.4);
      } else if (world === 'abyss') {
        g.rect(x + w * 0.42, base - h, w * 0.16, h + H);
        g.ellipse(x + w / 2, base - h, w * 0.7, h * 0.12 + 3, 0, Math.PI, 0);
        g.ellipse(x + w / 2, base - h * 0.55, w * 0.42, h * 0.07 + 2, 0, Math.PI, 0);
      } else {
        g.moveTo(x - w * 0.2, base + H);
        g.lineTo(x, base - h * 0.75);
        g.lineTo(x + w * 0.16, base - h * (0.95 + r() * 0.05));
        g.lineTo(x + w * 0.74, base - h);
        g.lineTo(x + w * 0.9, base - h * 0.7);
        g.lineTo(x + w * 1.2, base + H);
      }
      g.fill();
      if (!lit) continue;
      for (let i = 0; i < lit; i++) {
        g.globalAlpha = 0.35 + r() * 0.65;
        g.fillStyle = r() < 0.5 ? p.strip : r() < 0.6 ? p.accent : '#ffd9a0';
        if (world === 'abyss') { g.beginPath(); g.arc(x + r() * w, base - h * r(), 1 + r() * 1.6, 0, 7); g.fill(); }
        else if (world === 'halcyon') g.fillRect(x + w * r() * 0.9, base - h * r() * 0.95, 2.2, 1.6);
        else if (r() < 0.4) g.fillRect(x + w * r(), base - h * r() * 0.6, world === 'ember' ? 2 : 6, world === 'ember' ? 5 : 1.6);
        g.globalAlpha = 1;
      }
    }
  };
  layer(p.far, hz + H * 0.02, H * 0.42, W * 0.07, 3);
  const haze = g.createLinearGradient(0, hz - H * 0.24, 0, hz + H * 0.08);
  haze.addColorStop(0, p.sky[2] + '00');
  haze.addColorStop(1, p.sky[2] + 'b0');
  g.fillStyle = haze;
  g.fillRect(0, 0, W, hz + H * 0.08);
  layer(p.mid, hz + H * 0.08, H * 0.6, W * 0.12, 9);
  layer(p.near, H * 0.86, H * 0.8, W * 0.2, 14);
  // The road.
  const vx = W * 0.56;
  const road = g.createLinearGradient(0, hz, 0, H);
  road.addColorStop(0, p.mid);
  road.addColorStop(1, '#06070c');
  g.fillStyle = road;
  g.beginPath();
  g.moveTo(vx - 3, hz);
  g.lineTo(vx + 3, hz);
  g.quadraticCurveTo(W * 0.66, H * 0.78, W * 0.94, H);
  g.lineTo(W * 0.1, H);
  g.quadraticCurveTo(W * 0.44, H * 0.78, vx - 3, hz);
  g.fill();
  g.lineCap = 'round';
  for (const [x, cx] of [[0.1, 0.44], [0.94, 0.66]]) {
    for (const [w, a] of [[9, 0.18], [4.5, 0.4], [1.8, 1]]) {
      g.globalAlpha = a;
      g.strokeStyle = w < 2 ? '#ffffff' : p.strip;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(W * x, H);
      g.quadraticCurveTo(W * cx, H * 0.78, vx, hz);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}
export const accentOf = (w: WorldId, m: 0 | 1) => PALS[w][m].strip;
