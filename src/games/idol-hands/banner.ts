// The TV picture for the menu: the chase, jolting along to the hands' gallop, with the name up in the sky.

import art from './art/banner.webp?url';

export function banner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const t0 = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const img = new Image();
  const word = (text: string, x: number, y: number, size: number, fill: string, edge: string) => {
    g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
    g.lineJoin = 'round';
    g.lineWidth = size * 0.16;
    g.strokeStyle = '#2a1a12';
    g.strokeText(text, x, y + size * 0.09);
    g.strokeText(text, x, y);
    g.fillStyle = edge;
    g.fillText(text, x, y + size * 0.05);
    g.fillStyle = fill;
    g.fillText(text, x, y);
  };
  const frame = (now: number) => {
    if (!canvas.isConnected) return;
    if (!still) requestAnimationFrame(frame);
    const W = canvas.width;
    const H = canvas.height;
    const t = still ? 0 : (now - t0) / 1000;
    // Two thumps a second, dying away.
    const thump = still ? 0 : Math.exp(-((t * 2) % 1) * 6) * 0.008;
    g.fillStyle = '#2f8f86';
    g.fillRect(0, 0, W, H);
    if (img.complete && img.naturalWidth) {
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight) * (1.07 + Math.sin(t * 0.6) * 0.025);
      const w = img.naturalWidth * k;
      const h = img.naturalHeight * k;
      g.drawImage(img, (W - w) / 2 + Math.sin(t * 0.8) * W * 0.01, (H - h) * 0.6 + thump * H, w, h);
    }
    g.save();
    g.translate(W / 2, H * 0.2);
    g.rotate(-0.05);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = Math.min(H * 0.26, W * 0.17) * (1 + thump * 3);
    // Side by side, whatever font this machine has.
    g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
    const [a, b, gap] = [g.measureText('IDOL').width, g.measureText('HANDS').width, size * 0.3];
    const fit = Math.min(1, (W * 0.88) / (a + b + gap));
    g.scale(fit, fit);
    word('IDOL', -(b + gap) / 2, 0, size, '#ffc42e', '#b9560e');
    word('HANDS', (a + gap) / 2, 0, size, '#fff3d6', '#b48a55');
    g.restore();
  };
  if (still) img.onload = () => requestAnimationFrame(frame);
  img.src = art;
  requestAnimationFrame(frame);
}
