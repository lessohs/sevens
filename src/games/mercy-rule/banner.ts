// The TV picture for the menu: a real moment from the game, with rain falling over it and the lightning flickering.

import art from './assets/banner.webp?url';

export function banner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!, t0 = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches, img = new Image();
  const drops = Array.from({ length: 70 }, () => [Math.random(), Math.random(), 1.1 + Math.random() * 1.2]);
  const frame = (now: number) => {
    if (!canvas.isConnected) return;
    if (!still) requestAnimationFrame(frame);
    const W = canvas.width, H = canvas.height, t = still ? 0 : (now - t0) / 1000;
    g.fillStyle = '#0a0b10'; g.fillRect(0, 0, W, H);
    if (img.complete && img.naturalWidth) {
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight) * (1.08 + Math.sin(t * 0.35) * 0.05), w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.drawImage(img, (W - w) * 0.5 + Math.sin(t * 0.9) * W * 0.006, (H - h) * 0.4, w, h);
      const flick = still ? 0.3 : Math.max(0, Math.sin(t * 23) * Math.sin(t * 7.3) * Math.sin(t * 2.1));
      const f = g.createRadialGradient(W * 0.53, H * 0.78, 0, W * 0.53, H * 0.78, H * 0.55);
      f.addColorStop(0, `rgba(120,225,255,${0.4 * flick})`); f.addColorStop(1, 'rgba(60,170,255,0)');
      g.globalCompositeOperation = 'lighter'; g.fillStyle = f; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    }
    g.strokeStyle = '#cfe0ff40'; g.lineWidth = Math.max(1, W / 600); g.beginPath();
    for (const [a, b, v] of drops) { const y = ((b + t * v) % 1) * H; g.moveTo(a * W, y); g.lineTo(a * W - 2, y + H * 0.06); }
    g.stroke();
    const s = g.createLinearGradient(0, H * 0.5, 0, H); s.addColorStop(0, '#0a0b1000'); s.addColorStop(1, '#0a0b10e6'); g.fillStyle = s; g.fillRect(0, H * 0.5, W, H * 0.5);
    g.font = `900 ${H * 0.23}px "MR Display", Impact, "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.fillStyle = '#efe7d8'; g.fillText('MERCY RULE', W / 2, H * 0.84, W * 0.84);
  };
  img.src = art;
  img.onload = () => { if (still) requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
}
