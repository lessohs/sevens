// The TV picture for the menu: a chase down the canyon, tracers whipping past, and the name painted across the bottom.

import shot from './banner.webp?url';
import font from './fonts/shrikhand.woff2?url';

export function banner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!, t0 = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches, img = new Image();
  const frame = (now: number) => {
    if (!canvas.isConnected) return;
    if (!still) requestAnimationFrame(frame);
    const W = canvas.width, H = canvas.height, t = still ? 0.9 : (now - t0) / 1000;
    g.fillStyle = '#1c1d24';
    g.fillRect(0, 0, W, H);
    if (img.complete && img.naturalWidth) {
      // Bobbing on the air, as if from the next plane along.
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight) * 1.08, w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.save();
      g.translate(W / 2 + Math.sin(t * 0.9) * W * 0.012, H / 2 + Math.sin(t * 1.4) * H * 0.012);
      g.rotate(Math.sin(t * 0.7) * 0.012);
      g.drawImage(img, -w / 2, -h / 2, w, h);
      g.restore();
      // Bursts of tracer from behind.
      g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (t * 1.6 + i * 0.09) % 2.4;
        if (a > 0.5) continue;
        const u = a / 0.5, v = u * u, x = W * (0.56 + (i % 2 ? 0.62 : 0.5) * v), y = H * (0.24 + (i % 2 ? 0.2 : 0.34) * v), L = W * 0.16 * (u + 0.1);
        g.strokeStyle = `rgba(255,214,120,${0.35 + u * 0.6})`;
        g.lineWidth = 1 + u * W * 0.007;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + L, y + L * (i % 2 ? 0.24 : 0.51));
        g.stroke();
      }
    }
    const s = g.createLinearGradient(0, H * 0.5, 0, H);
    s.addColorStop(0, '#1c1d2400');
    s.addColorStop(1, '#1c1d24d0');
    g.fillStyle = s;
    g.fillRect(0, H * 0.5, W, H * 0.5);
    g.save();
    g.translate(W / 2, H * 0.76);
    g.rotate(-0.045);
    g.font = `${H * 0.235}px "DF Menu Title", Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = H * 0.05;
    g.strokeStyle = '#1c1d24';
    g.strokeText('Dogfight', 0, H * 0.012, W * 0.9);
    g.lineWidth = H * 0.026;
    g.strokeStyle = '#d9301c';
    g.strokeText('Dogfight', 0, 0, W * 0.9);
    g.fillStyle = '#fff4dc';
    g.fillText('Dogfight', 0, 0, W * 0.9);
    g.restore();
  };
  const again = () => {
    if (still) requestAnimationFrame(frame);
  };
  img.onload = again;
  img.src = shot;
  if (![...document.fonts].some((f) => f.family === 'DF Menu Title')) {
    const f = new FontFace('DF Menu Title', `url(${font})`);
    document.fonts.add(f);
    f.load().then(again, () => {});
  }
  requestAnimationFrame(frame);
}
