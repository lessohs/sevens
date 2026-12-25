// The class, painted: a head and shoulders for the radio and the results, drawn on a canvas from a few choices each.
// Always the same face, the same hair and the same colours, so you learn who to be annoyed with.

import { RIVALS, type RivalDef, type RivalId } from '../core/roster.ts';

/** How each of them holds their face: brow tilt (+ is angry), eyes open, mouth curve (+ is a smile), open mouth. */
const MOOD: Record<RivalId, { brow: number; eye: number; smile: number; open: number; jaw: number }> = {
  rook: { brow: 0.3, eye: 0.62, smile: 0.35, open: 0, jaw: 0.94 },
  juno: { brow: -0.35, eye: 1, smile: 0.8, open: 0, jaw: 0.96 },
  brick: { brow: 0.15, eye: 0.6, smile: 0.15, open: 0, jaw: 1.22 },
  fuse: { brow: 0.42, eye: 1.05, smile: 1, open: 0.7, jaw: 0.92 },
  dex: { brow: -0.3, eye: 1.15, smile: 1, open: 1, jaw: 1 },
  wren: { brow: -0.12, eye: 0.95, smile: 0.7, open: 0, jaw: 0.9 },
  cilla: { brow: -0.45, eye: 0.55, smile: -0.35, open: 0, jaw: 0.88 },
};
const cache = new Map<string, HTMLCanvasElement>();

/** A fresh canvas with their face on it (the painting itself is only done once). */
export function face(id: RivalId, size = 128): HTMLCanvasElement {
  const key = `${id}${size}`;
  let art = cache.get(key);
  if (!art) {
    art = document.createElement('canvas');
    art.width = art.height = size;
    paint(art, RIVALS.find((r) => r.id === id)!, size);
    cache.set(key, art);
  }
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')?.drawImage(art, 0, 0);
  return c;
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function paint(cv: HTMLCanvasElement, r: RivalDef, size: number) {
  const g = cv.getContext('2d');
  if (!g) return;
  const m = MOOD[r.id];
  g.scale(size / 100, size / 100);
  const path = (f: () => void, fill: string) => {
    g.beginPath();
    f();
    g.fillStyle = fill;
    g.fill();
  };
  // Backdrop: their colour with the light coming from the top right.
  const bg = g.createLinearGradient(0, 100, 100, 0);
  bg.addColorStop(0, shade(r.tag, -0.72));
  bg.addColorStop(1, shade(r.tag, -0.1));
  g.fillStyle = bg;
  g.fillRect(0, 0, 100, 100);
  g.globalAlpha = 0.22;
  for (let i = 0; i < 5; i++) path(() => {
    g.moveTo(10 + i * 24, 0);
    g.lineTo(20 + i * 24, 0);
    g.lineTo(-10 + i * 24, 100);
    g.lineTo(-20 + i * 24, 100);
  }, shade(r.tag, 0.4));
  g.globalAlpha = 1;
  const skin = r.skin;
  const dark = shade(skin, -0.28);
  const J = 21 * m.jaw;
  hairBack(g, r);
  // Suit: collar, shoulders, a stripe in their second colour.
  path(() => {
    g.moveTo(2, 100);
    g.quadraticCurveTo(8, 80, 34, 77);
    g.lineTo(66, 77);
    g.quadraticCurveTo(92, 80, 98, 100);
  }, r.a);
  path(() => {
    g.moveTo(66, 77);
    g.quadraticCurveTo(92, 80, 98, 100);
    g.lineTo(72, 100);
  }, shade(r.a, r.a === '#16181f' ? 0.16 : -0.22));
  path(() => {
    g.moveTo(17, 82);
    g.lineTo(25, 79);
    g.lineTo(33, 100);
    g.lineTo(23, 100);
  }, r.b);
  // Neck and head.
  path(() => {
    g.moveTo(39, 60);
    g.lineTo(61, 60);
    g.lineTo(63, 82);
    g.lineTo(50, 90);
    g.lineTo(37, 82);
  }, dark);
  path(() => {
    g.moveTo(32, 80);
    g.quadraticCurveTo(50, 92, 68, 80);
    g.lineTo(70, 87);
    g.quadraticCurveTo(50, 100, 30, 87);
  }, shade(r.b, -0.1));
  const head = () => {
    g.moveTo(50 - J, 40);
    g.bezierCurveTo(50 - J - 1, 14, 50 + J + 1, 14, 50 + J, 40);
    g.bezierCurveTo(50 + J, 58, 50 + J * 0.62, 72, 50, 73.5);
    g.bezierCurveTo(50 - J * 0.62, 72, 50 - J, 58, 50 - J, 40);
  };
  path(() => g.ellipse(50 - J, 46, 4, 6.5, 0.1, 0, 7), dark);
  path(() => g.ellipse(50 + J, 46, 4, 6.5, -0.1, 0, 7), skin);
  path(head, skin);
  // One clean shadow down the left, like the rest of the game's light.
  g.save();
  g.beginPath();
  head();
  g.clip();
  path(() => {
    g.moveTo(20, 10);
    g.lineTo(42, 10);
    g.quadraticCurveTo(33, 45, 47, 76);
    g.lineTo(20, 80);
  }, dark);
  g.globalAlpha = 0.3;
  path(() => g.ellipse(37, 54, 5, 3, 0, 0, 7), '#e0405a');
  path(() => g.ellipse(64, 54, 5, 3, 0, 0, 7), '#e0405a');
  g.globalAlpha = 1;
  g.restore();
  // Eyes.
  for (const s of [-1, 1]) {
    const x = 50 + s * 9.4;
    const h = 4.6 * m.eye;
    path(() => g.ellipse(x, 45, 5.2, h, 0, 0, 7), '#fbfaf5');
    path(() => g.ellipse(x + 1, 45.4, 2.9, Math.min(h, 3.5), 0, 0, 7), shade(r.tag, -0.45));
    path(() => g.ellipse(x + 1, 45.4, 1.5, Math.min(h, 2), 0, 0, 7), '#0b0a10');
    path(() => g.ellipse(x + 2.2, 43.8, 0.9, 0.9, 0, 0, 7), '#fff');
    // The lid is what makes a look.
    g.strokeStyle = '#17121a';
    g.lineWidth = 1.8;
    g.beginPath();
    g.ellipse(x, 45, 5.4, h + 0.3, 0, Math.PI * 1.05, Math.PI * 1.95);
    g.stroke();
    if (r.id === 'cilla' || r.id === 'fuse') {
      g.beginPath();
      g.moveTo(x + s * 4.6, 43.4);
      g.lineTo(x + s * 7.6, 41);
      g.stroke();
    }
    g.strokeStyle = shade(r.hair, r.id === 'wren' || r.id === 'cilla' ? -0.35 : -0.1);
    g.lineWidth = r.id === 'brick' ? 3.6 : 2.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - s * 5, 38.4 + m.brow * 3.4);
    g.quadraticCurveTo(x + s, 36 - m.brow * 1.2, x + s * 6, 38.4 - m.brow * 4);
    g.stroke();
  }
  // Nose and mouth.
  g.strokeStyle = shade(skin, -0.42);
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(51.5, 47);
  g.quadraticCurveTo(54.4, 54, 50, 54.6);
  g.stroke();
  const my = 62;
  if (m.open) {
    path(() => {
      g.moveTo(42, my - 1.5);
      g.quadraticCurveTo(50, my + 1, 58.5, my - 2.5);
      g.quadraticCurveTo(57, my + 5 + m.open * 3, 50, my + 5 + m.open * 3);
      g.quadraticCurveTo(43.5, my + 4 + m.open * 2, 42, my - 1.5);
    }, '#4a1220');
    path(() => {
      g.moveTo(43, my - 1);
      g.quadraticCurveTo(50, my + 1.2, 57.6, my - 1.9);
      g.lineTo(56.8, my + 1);
      g.quadraticCurveTo(50, my + 3.2, 44, my + 1.2);
    }, '#fff');
  } else {
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(43.5, my - m.smile * 1.4);
    g.quadraticCurveTo(50, my + m.smile * 3.6, r.id === 'rook' ? 59.5 : 57, my - m.smile * (r.id === 'rook' ? 4 : 1.8));
    g.stroke();
  }
  marks(g, r);
  hairFront(g, r);
}

type G = CanvasRenderingContext2D;
function blob(g: G, fill: string, pts: number[][]) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) {
    if (p.length === 2) g.lineTo(p[0], p[1]);
    else g.quadraticCurveTo(p[0], p[1], p[2], p[3]);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}
function hairBack(g: G, r: RivalDef) {
  const h = shade(r.hair, -0.3);
  if (r.id === 'cilla') blob(g, h, [[26, 34], [16, 60, 22, 86], [80, 86], [85, 58, 74, 32], [50, 6, 26, 34]]);
  else if (r.id === 'juno') for (const [x, y, q] of [[27, 32, 13], [73, 32, 13], [36, 20, 13], [64, 20, 13], [50, 15, 14], [23, 47, 10], [77, 47, 10]]) {
    g.beginPath();
    g.ellipse(x, y, q, q, 0, 0, 7);
    g.fillStyle = h;
    g.fill();
  } else if (r.id === 'wren') blob(g, h, [[27, 36], [20, 56, 27, 68], [36, 60], [64, 60], [73, 68], [80, 56, 73, 34], [50, 8, 27, 36]]);
}
function hairFront(g: G, r: RivalDef) {
  const h = r.hair;
  const hi = shade(h, 0.22);
  if (r.id === 'rook') {
    blob(g, h, [[28, 40], [25, 14, 52, 12], [78, 12, 73, 41], [70, 30, 62, 26], [44, 30, 34, 26], [30, 32, 28, 40]]);
    blob(g, shade(h, 0.3), [[36, 22], [52, 11, 68, 22], [54, 17, 36, 22]]);
  } else if (r.id === 'juno') {
    for (const [x, y, q] of [[34, 25, 8], [44, 19, 8.5], [56, 19, 8.5], [66, 25, 8], [30, 34, 6], [70, 34, 6]]) {
      g.beginPath();
      g.ellipse(x, y, q, q, 0, 0, 7);
      g.fillStyle = h;
      g.fill();
    }
    blob(g, r.b, [[29, 31], [50, 22, 71, 31], [71, 27], [50, 17, 29, 27]]);
  } else if (r.id === 'brick') {
    blob(g, h, [[26, 36], [26, 17, 50, 16], [74, 17, 74, 36], [68, 26, 50, 25], [32, 26, 26, 36]]);
    blob(g, h, [[25, 50], [28, 76, 50, 80], [72, 76, 75, 50], [70, 58, 62, 57], [50, 54, 38, 57], [30, 58, 25, 50]]);
    g.strokeStyle = shade(r.skin, -0.45);
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(44, 65.5);
    g.quadraticCurveTo(50, 66.5, 57, 64.8);
    g.stroke();
  } else if (r.id === 'fuse') {
    blob(g, h, [[27, 42], [18, 26], [31, 26], [27, 8], [43, 17], [50, 0], [58, 16], [74, 6], [70, 24], [84, 24], [73, 42], [68, 30], [60, 32], [55, 25], [47, 34], [41, 26], [33, 33]]);
    blob(g, '#ffd23a', [[43, 17], [50, 0], [58, 16], [51, 23]]);
  } else if (r.id === 'dex') {
    blob(g, h, [[29, 36], [28, 18, 50, 17], [72, 18, 71, 36], [66, 28, 50, 27], [34, 28, 29, 36]]);
    // Goggles, up where they can't help.
    blob(g, r.b, [[27, 31], [50, 22, 73, 31], [73, 26], [50, 16, 27, 26]]);
    for (const x of [40, 60]) {
      g.beginPath();
      g.ellipse(x, 24, 8.4, 6.4, 0, 0, 7);
      g.fillStyle = r.a;
      g.fill();
      g.beginPath();
      g.ellipse(x, 24, 6, 4.3, 0, 0, 7);
      g.fillStyle = '#9fe6ff';
      g.fill();
      blob(g, '#ffffffc0', [[x - 3, 26], [x + 1, 21], [x + 3, 21], [x - 1, 26]]);
    }
  } else if (r.id === 'wren') {
    blob(g, h, [[27, 44], [22, 14, 50, 12], [80, 13, 73, 46], [69, 34, 66, 30], [58, 38, 40, 43], [44, 36, 43, 31], [33, 36, 27, 44]]);
    blob(g, r.a, [[60, 14], [71, 17, 74, 34], [66, 30], [66, 22, 60, 14]]);
    blob(g, hi, [[34, 20], [44, 13, 54, 15], [42, 18, 34, 20]]);
  } else {
    blob(g, h, [[27, 46], [22, 13, 50, 11], [79, 12, 74, 46], [72, 30, 52, 20], [38, 30, 27, 46]]);
    blob(g, hi, [[40, 17], [52, 12, 64, 20], [52, 16, 40, 17]]);
    blob(g, '#ffd75a', [[38, 13], [41, 4], [46, 10], [50, 1], [54, 10], [60, 4], [62, 13], [50, 10, 38, 13]]);
  }
}
/** The one thing you'd describe them by. */
function marks(g: G, r: RivalDef) {
  g.lineCap = 'round';
  if (r.id === 'rook') {
    // A thin scar, and he'll tell you about it.
    g.strokeStyle = '#8a3a3a';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(62, 36);
    g.lineTo(65, 53);
    g.stroke();
  } else if (r.id === 'fuse') {
    blob(g, '#2a2430c0', [[60, 52], [70, 49], [68, 55], [61, 57]]);
  } else if (r.id === 'wren') {
    blob(g, '#fff3dc', [[34, 51], [44, 53], [43, 56.5], [33, 54.5]]);
  } else if (r.id === 'juno') {
    g.fillStyle = '#4a2a1a';
    for (const [x, y] of [[43, 52], [41, 54], [58, 53], [60, 51.5]]) g.fillRect(x, y, 1.2, 1.2);
  }
}
