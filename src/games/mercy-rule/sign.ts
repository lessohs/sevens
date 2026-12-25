// The knockout letters. They're painted into the scene, behind the fighters, so the last blow lands in front of them.
// One picture holds three stencils, and the last pass (`post.ts`) puts the winner's colours in: red for the letters, green
// for their outline, blue for the stroke of paint under them.

import * as THREE from 'three';

const W = 1024, H = 640;
const made = new Map<string, THREE.CanvasTexture>();

function draw(c: HTMLCanvasElement, lines: string[]) {
  const g = c.getContext('2d')!;
  let s = 7;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  g.translate(W / 2, H / 2); g.rotate(-0.07); g.transform(1, 0, -0.16, 1, 0, 0);
  // Bristles: clean where the brush came down, ragged where it left.
  const tall = H * 0.58;
  g.fillStyle = '#00f';
  for (let y = -tall / 2, wob = 0, n = 0, long = 0; y < tall / 2; n--) {
    // They go in tufts: a few hairs of nearly one length, then a jump.
    if (n <= 0) { n = 2 + Math.floor(rnd() * 7); long = rnd() ** 1.6 * W * 0.13; }
    wob = wob * 0.9 + (rnd() - 0.5) * 16;
    const thick = 2 + rnd() * 4, edge = 1 - Math.abs(y / tall) ** 3 * 2.2, a = -W * 0.43 * edge + wob * 0.6, b = W * 0.35 * edge + long + wob;
    g.beginPath(); g.moveTo(a, y); g.lineTo(b, y); g.lineTo(b + 14 + rnd() * 30, y + thick * 0.6); g.lineTo(b, y + thick + 0.8); g.lineTo(a, y + thick + 0.8); g.fill();
    y += thick;
  }
  const face = (n: number) => { g.font = `900 ${n}px "MR Display", Impact, "Arial Narrow", sans-serif`; };
  let size = (H * 0.86) / (lines.length === 1 ? 1 : 1.9);
  face(size);
  size *= Math.min(1, ((W * 0.86) / Math.max(...lines.map((t) => g.measureText(t).width))) * 1.18);
  face(size); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  // (A long word is squeezed a little, but never enough to look pinched.)
  lines.forEach((t, i) => {
    const y = (i - (lines.length - 1) / 2) * size * 0.84 + size * 0.04;
    g.lineWidth = size * 0.1; g.strokeStyle = g.fillStyle = '#0f0'; g.strokeText(t, 0, y, W * 0.86);
    g.fillStyle = '#f00'; g.fillText(t, 0, y, W * 0.86);
  });
}

/** Lets go of the graphics card's copies of all but these; the drawings themselves are kept, and go back up if they're wanted. */
export function only(words: string[]) { for (const [k, t] of made) if (!words.includes(k)) t.dispose(); }

/** Kept for good: there are only ever a handful. */
export function sign(text: string): THREE.CanvasTexture {
  let t = made.get(text);
  if (t) return t;
  const c = document.createElement('canvas'), lines = text.split('|');
  c.width = W; c.height = H;
  draw(c, lines);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  made.set(text, t);
  const mine = t;
  document.fonts?.load('900 40px "MR Display"').then(() => { draw(c, lines); mine.needsUpdate = true; }).catch(() => {});
  return t;
}
