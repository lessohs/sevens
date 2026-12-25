// The TV picture for the menu: the four fighters on a torn poster, with light sweeping across it and the name on a stroke of paint.

import art from './assets/banner.webp?url';
import paint from './assets/art/stroke.webp?url';

/** The brush stroke in one flat colour. */
function dye(src: HTMLImageElement, colour: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.naturalWidth; c.height = src.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = colour; g.fillRect(0, 0, c.width, c.height);
  return c;
}

export function banner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!, t0 = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches, img = new Image(), mark = new Image();
  let red: HTMLCanvasElement | null = null, gold: HTMLCanvasElement | null = null;
  const frame = (now: number) => {
    if (!canvas.isConnected) return;
    if (!still) requestAnimationFrame(frame);
    const W = canvas.width, H = canvas.height, t = still ? 0 : (now - t0) / 1000;
    g.fillStyle = '#0a0b10'; g.fillRect(0, 0, W, H);
    if (img.complete && img.naturalWidth) {
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight) * (1.05 + Math.sin(t * 0.5) * 0.03), w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.drawImage(img, (W - w) * 0.5 + Math.sin(t * 0.7) * W * 0.008, (H - h) * 0.12, w, h);
      // A bar of light crosses the poster every few seconds.
      const x = ((t * 0.55) % 2.6) * W * 1.3 - W * 0.3, f = g.createLinearGradient(x, 0, x + W * 0.24, H * 0.06);
      f.addColorStop(0, '#ffffff00'); f.addColorStop(0.5, still ? '#ffffff00' : '#ffffff38'); f.addColorStop(1, '#ffffff00');
      g.globalCompositeOperation = 'lighter'; g.fillStyle = f; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    }
    const s = g.createLinearGradient(0, H * 0.55, 0, H); s.addColorStop(0, '#08090b00'); s.addColorStop(1, '#08090bd9'); g.fillStyle = s; g.fillRect(0, H * 0.55, W, H * 0.45);
    g.save();
    g.translate(W / 2, H * 0.79); g.rotate(-0.06); g.transform(1, 0, -0.16, 1, 0, 0);
    if (gold && red) { g.drawImage(gold, -W * 0.45, -H * 0.12, W * 0.92, H * 0.27); g.drawImage(red, -W * 0.47, -H * 0.145, W * 0.94, H * 0.27); }
    g.font = `900 ${H * 0.25}px "MR Display", Impact, "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = H * 0.026; g.strokeStyle = '#08090b'; g.strokeText('MERCY RULE', 0, 0, W * 0.82); g.fillStyle = '#fff'; g.fillText('MERCY RULE', 0, 0, W * 0.82);
    g.restore();
  };
  const ready = () => { if (still) requestAnimationFrame(frame); };
  img.onload = ready;
  mark.onload = () => { red = dye(mark, '#d9382c'); gold = dye(mark, '#f2b52e'); ready(); };
  img.src = art; mark.src = paint;
  requestAnimationFrame(frame);
}
