// SEVENS: the daily word game. It's its own page (public/sevens/index.html, shareable at /sevens/); this file only
// puts it on the menu.

import type { Channel } from '../registry.ts';

const WORD = 'SEVENS';
const VAL: Record<string, number> = { S: 1, E: 1, V: 4, N: 1 };

/** Ivory tiles dropping onto green felt, one letter at a time, then a pause and again. */
function banner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const t0 = performance.now();
  const frame = (now: number) => {
    if (!canvas.isConnected) return;
    requestAnimationFrame(frame);
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#1c5343';
    g.fillRect(0, 0, W, H);
    const cell = Math.min(W / 9, H / 3.2);
    g.fillStyle = '#22604e';
    for (let y = -1; y < H / cell + 1; y++) for (let x = -1; x < W / cell + 1; x++) if ((x + y) % 2 === 0) g.fillRect(x * cell, y * cell, cell - 3, cell - 3);
    const s = cell * 1.15;
    const gap = s * 0.12;
    const x0 = (W - (WORD.length * s + (WORD.length - 1) * gap)) / 2;
    const y0 = H / 2 - s / 2;
    const t = ((now - t0) / 1000) % 5;
    [...WORD].forEach((l, i) => {
      const k = Math.min(1, Math.max(0, (t - i * 0.18) / 0.35));
      if (k <= 0) return;
      const ease = 1 - (1 - k) ** 3;
      const y = y0 - (1 - ease) * H * 0.6;
      const x = x0 + i * (s + gap);
      g.fillStyle = '#c4ad7c';
      g.beginPath();
      g.roundRect(x, y + s * 0.07, s, s, s * 0.12);
      g.fill();
      g.fillStyle = '#f6e8c6';
      g.beginPath();
      g.roundRect(x, y, s, s, s * 0.12);
      g.fill();
      g.fillStyle = '#2a1d0e';
      g.font = `800 ${s * 0.62}px Rubik, system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(l, x + s / 2, y + s * 0.52);
      g.font = `700 ${s * 0.2}px Rubik, system-ui, sans-serif`;
      g.fillText(String(VAL[l]), x + s * 0.8, y + s * 0.8);
    });
  };
  requestAnimationFrame(frame);
}

const channel: Channel = {
  id: 'sevens',
  title: 'SEVENS',
  tagline: 'A daily word game. Same letters for everyone.',
  about: 'Six words, one minute each. Every word hooks onto the board, letters last two rounds, and everything you set aside comes back for the last word.',
  facts: ['Daily puzzle', '1 player', 'Phone or computer'],
  order: 10,
  banner,
  href: '/sevens/',
};

export default channel;
