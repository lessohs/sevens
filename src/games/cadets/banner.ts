// The channel's art on the TV: a racer screaming down a neon road at a ringed planet, towers tearing past, a caped
// somebody up ahead getting shot at. Plain 2D canvas (the game proper isn't loaded yet); stops when the canvas goes.

const TAU = Math.PI * 2;

export function paintBanner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d');
  if (!g) return;
  const W = canvas.width;
  const H = canvas.height;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hx = W * 0.56;
  const hy = H * 0.47;

  // The sky never changes, so it's painted once.
  const sky = document.createElement('canvas');
  sky.width = W;
  sky.height = H;
  paintSky(sky.getContext('2d')!, W, H, hx, hy);

  // Towers live in depth: z runs from 1 (far) to 0 (past you).
  let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const towers = Array.from({ length: 34 }, (_, i) => ({ side: i % 2 ? 1 : -1, z: (i + r()) / 34, w: 0.5 + r() * 0.7, h: 0.8 + r() * 1.5, x: 1.35 + r() * 1.7, hue: r(), lit: Array.from({ length: 60 }, r) }));
  const shots: { z: number; s: number }[] = [];
  const bits: { x: number; y: number; vx: number; vy: number; t: number; c: string }[] = [];
  let last = performance.now();
  let next = 0.3;
  let boom = 9;
  let t = 0;

  const draw = (now: number) => {
    if (!canvas.isConnected) return;
    if (!still) requestAnimationFrame(draw);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    const sway = Math.sin(t * 0.62);
    const vx = hx + sway * W * 0.05;
    const roll = Math.cos(t * 0.62) * 0.1;
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-roll * 0.45);
    g.scale(1.12, 1.12);
    g.translate(-W / 2, -H / 2);
    g.drawImage(sky, sway * W * 0.03, 0);

    /** Depth to the screen: how far along the road's bend, and how big. */
    const at = (z: number): [number, number, number] => {
      const k = 1 / (0.045 + z * 2.2);
      return [vx + Math.pow(z, 1.6) * sway * -W * 0.16 + (W * 0.47 - vx) * Math.min(1.4, k * 0.075), hy + k * H * 0.034, k];
    };

    // Towers, far to near.
    for (const q of towers) {
      q.z -= dt * 0.34 * (1.25 - q.z);
      if (q.z < 0.012) q.z += 1;
    }
    towers.sort((a, b) => b.z - a.z);
    for (const q of towers) {
      const [cx, cy, k] = at(q.z);
      const x = cx + q.side * q.x * k * W * 0.056;
      const w = q.w * k * W * 0.036;
      const h = q.h * k * H * 0.11;
      const near = 1 - q.z;
      g.globalAlpha = Math.min(1, (1 - q.z) * 6);
      const body = g.createLinearGradient(x - w, 0, x + w, 0);
      const edge = `rgba(255,${120 + 40 * q.hue},${100 + 60 * q.hue},${0.55 * near})`;
      body.addColorStop(0, q.side > 0 ? edge : '#150b24');
      body.addColorStop(q.side > 0 ? 0.18 : 0.82, '#150b24');
      body.addColorStop(1, q.side > 0 ? '#0c0718' : edge);
      g.fillStyle = body;
      g.fillRect(x - w, cy - h, w * 2, h * 2.4);
      g.fillRect(x - w * 0.6, cy - h * 1.16, w * 1.2, h * 0.2);
      g.fillRect(x - w * 0.05, cy - h * 1.42, w * 0.1, h * 0.3);
      const cols = 6;
      const cw = (w * 1.8) / cols;
      const ch = h / 11;
      if (cw > 1.1)
        for (let i = 0; i < 60; i++) {
          if (q.lit[i] < 0.46) continue;
          g.fillStyle = q.lit[i] > 0.88 ? '#6fe6ff' : q.lit[i] > 0.8 ? '#ff6ab8' : '#ffc98a';
          g.globalAlpha = Math.min(1, near * 1.4) * (0.45 + 0.55 * q.lit[(i + 7) % 60]);
          g.fillRect(x - w * 0.9 + (i % cols) * cw, cy - h * 0.94 + Math.floor(i / cols) * ch, cw * 0.62, ch * 0.5);
        }
      g.globalAlpha = Math.min(1, near * 1.6);
      g.fillStyle = q.hue > 0.5 ? '#ff4f9a' : '#38e0ff';
      g.fillRect(x - w, cy - h - Math.max(1, h * 0.012), w * 2, Math.max(1.2, h * 0.018));
    }
    g.globalAlpha = 1;

    // The road.
    const edgeX = (z: number, s: number): [number, number] => {
      const [cx, cy, k] = at(z);
      return [cx + s * k * W * 0.044, cy + k * H * 0.012];
    };
    const N = 26;
    g.beginPath();
    for (let i = 0; i <= N; i++) g.lineTo(...edgeX(Math.pow(1 - i / N, 2), -1));
    for (let i = N; i >= 0; i--) g.lineTo(...edgeX(Math.pow(1 - i / N, 2), 1));
    const road = g.createLinearGradient(0, hy, 0, H);
    road.addColorStop(0, '#ff9a6a');
    road.addColorStop(0.1, '#5a2a50');
    road.addColorStop(0.42, '#1a1026');
    road.addColorStop(1, '#0a0814');
    g.fillStyle = road;
    g.fill();
    // Sun on the wet, straight down the middle.
    const wet = g.createLinearGradient(0, hy, 0, H * 0.95);
    wet.addColorStop(0, 'rgba(255,190,130,.6)');
    wet.addColorStop(0.35, 'rgba(255,150,100,.2)');
    wet.addColorStop(1, 'rgba(255,120,80,0)');
    g.fillStyle = wet;
    g.beginPath();
    for (const w of [0.09, 0.055, 0.03]) {
      g.beginPath();
      g.moveTo(hx - 3, hy);
      g.lineTo(hx + 3, hy);
      g.lineTo(hx + W * (0.01 + w), H);
      g.lineTo(hx + W * (0.01 - w), H);
      g.globalAlpha = 0.4;
      g.fill();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'lighter';
    // Dashes and strips.
    for (let i = 0; i < 18; i++) {
      const z = (i / 18 + 1 - ((t * 0.75) % (1 / 18)) * 1) % 1;
      const z2 = z * z;
      const [ax, ay, k] = at(z2);
      const [bx, by, k2] = at(Math.max(0.0005, z2 - 0.012 - z2 * 0.05));
      for (const s of [-0.36, 0.36]) {
        g.strokeStyle = 'rgba(70,215,255,.8)';
        g.lineWidth = Math.max(0.6, k * W * 0.0011);
        g.beginPath();
        g.moveTo(ax + s * k * W * 0.044, ay + k * H * 0.012);
        g.lineTo(bx + s * k2 * W * 0.044, by + k2 * H * 0.012);
        g.stroke();
      }
    }
    for (const s of [-1, 1])
      for (const [w, a, c] of [[0.02, 0.16, '#ff2f86'], [0.009, 0.45, '#ff4f9a'], [0.0032, 1, '#ffd9ec']] as const) {
        g.fillStyle = c;
        g.globalAlpha = a;
        g.beginPath();
        for (let i = 0; i <= N; i++) {
          const z = Math.pow(1 - i / N, 2);
          const [x, y] = edgeX(z, s);
          g.lineTo(x - at(z)[2] * W * w * 0.5, y);
        }
        for (let i = N; i >= 0; i--) {
          const z = Math.pow(1 - i / N, 2);
          const [x, y] = edgeX(z, s);
          g.lineTo(x + at(z)[2] * W * w * 0.5, y);
        }
        g.fill();
      }
    g.globalAlpha = 1;

    // The craft, and whoever it's chasing.
    const px = W * 0.47 + sway * W * -0.13 + W * 0.02;
    const py = H * 0.8 + Math.sin(t * 3) * H * 0.006;
    const ex = vx + Math.sin(t * 1.25) * W * 0.085;
    const ey = hy - H * 0.1 + Math.sin(t * 2.1) * H * 0.028;
    g.globalCompositeOperation = 'source-over';
    if (boom > 0.55) villain(g, ex, ey, H * 0.082, t);
    g.globalCompositeOperation = 'lighter';
    next -= dt;
    if (next <= 0) {
      next = 0.12;
      if (Math.sin(t * 1.1) > -0.25) shots.push({ z: 0, s: shots.length % 2 ? 1 : -1 });
    }
    for (const s of shots) {
      s.z += dt * 3.4;
      const u = s.z;
      const u2 = Math.min(1, u + 0.16);
      const p = (k: number): [number, number] => [px + s.s * W * 0.05 * (1 - k) + (ex - px) * k, py - H * 0.02 + (ey - py) * k];
      g.strokeStyle = 'rgba(80,225,255,.9)';
      g.lineWidth = H * 0.012 * (1.05 - u) + 1;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(...p(u));
      g.lineTo(...p(u2));
      g.stroke();
      g.strokeStyle = '#fff';
      g.lineWidth *= 0.36;
      g.stroke();
      if (u >= 0.84 && bits.length < 60) for (let i = 0; i < 2; i++) bits.push({ x: ex, y: ey, vx: (Math.random() - 0.5) * W * 0.6, vy: (Math.random() - 0.6) * H * 0.7, t: 0, c: '#ffd9a0' });
    }
    while (shots.length && shots[0].z > 0.86) shots.shift();
    boom += dt;
    if (boom > 5.4) {
      boom = 0;
      for (let i = 0; i < 40; i++) bits.push({ x: ex, y: ey, vx: Math.cos(i * 2.4) * W * (0.1 + Math.random() * 0.5), vy: Math.sin(i * 2.4) * H * (0.1 + Math.random() * 0.5), t: -Math.random() * 0.15, c: i % 3 ? '#ff9a50' : '#7fe6ff' });
    }
    if (boom < 0.6) {
      const k = boom / 0.6;
      const f = g.createRadialGradient(ex, ey, 0, ex, ey, H * (0.05 + 0.24 * Math.sqrt(k)));
      f.addColorStop(0, `rgba(255,250,225,${1 - k})`);
      f.addColorStop(0.4, `rgba(255,150,60,${(1 - k) * 0.8})`);
      f.addColorStop(1, 'rgba(255,60,40,0)');
      g.fillStyle = f;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = `rgba(160,235,255,${(1 - k) * 0.9})`;
      g.lineWidth = 6 * (1 - k);
      g.beginPath();
      g.ellipse(ex, ey, W * 0.24 * Math.sqrt(k), H * 0.13 * Math.sqrt(k), 0, 0, TAU);
      g.stroke();
    }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i];
      b.t += dt;
      if (b.t > 0.7) {
        bits.splice(i, 1);
        continue;
      }
      if (b.t < 0) continue;
      const k = 1 - b.t / 0.7;
      g.strokeStyle = b.c;
      g.globalAlpha = k;
      g.lineWidth = 2.4 * k;
      g.beginPath();
      g.moveTo(b.x + b.vx * b.t, b.y + b.vy * b.t + 160 * b.t * b.t);
      g.lineTo(b.x + b.vx * (b.t - 0.05), b.y + b.vy * (b.t - 0.05) + 160 * (b.t - 0.05) ** 2);
      g.stroke();
    }
    g.globalAlpha = 1;
    // Speed lines.
    for (let i = 0; i < 16; i++) {
      const a = i * 2.399 + Math.floor(t * 9 + i) * 1.7;
      const k = (t * 2.2 + i * 0.37) % 1;
      const d0 = W * (0.3 + k * 0.4);
      g.strokeStyle = `rgba(200,225,255,${0.22 * k})`;
      g.lineWidth = 1 + k * 1.6;
      g.beginPath();
      g.moveTo(hx + Math.cos(a) * d0, hy + Math.sin(a) * d0);
      g.lineTo(hx + Math.cos(a) * d0 * 1.22, hy + Math.sin(a) * d0 * 1.22);
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    racer(g, px, py, H * 0.23, -roll * 2.4 - sway * 0.04, t);
    g.restore();

    // Corners pulled down, and the name.
    const v = g.createRadialGradient(W / 2, H * 0.5, H * 0.36, W / 2, H * 0.5, H * 0.86);
    v.addColorStop(0, 'rgba(6,3,16,0)');
    v.addColorStop(1, 'rgba(6,3,16,.78)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    g.save();
    g.transform(1, 0, -0.16, 1, W * 0.5 + H * 0.028, H * 0.225);
    g.font = `800 ${H * 0.2}px Bahnschrift, "DIN Condensed", "Avenir Next Condensed", "Arial Narrow", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.shadowColor = 'rgba(8,2,20,.75)';
    g.shadowBlur = H * 0.045;
    g.fillStyle = '#f7f3ea';
    g.fillText('CADETS', 0, 0, W * 0.8);
    g.shadowBlur = 0;
    g.fillStyle = '#ff5a26';
    g.fillRect(-W * 0.27, H * 0.022, W * 0.54, H * 0.009);
    g.restore();
  };
  requestAnimationFrame(draw);
}

function paintSky(g: CanvasRenderingContext2D, W: number, H: number, hx: number, hy: number) {
  const s = g.createLinearGradient(0, 0, 0, hy * 1.06);
  for (const [k, c] of [[0, '#0b1f5c'], [0.36, '#3f3a8c'], [0.66, '#b84f86'], [0.88, '#ff8f5e'], [1, '#ffd09a']] as const) s.addColorStop(k, c);
  g.fillStyle = s;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff';
  for (let i = 0; i < 80; i++) {
    g.globalAlpha = 0.25 + ((i * 37) % 60) / 100;
    g.fillRect((i * 211.7) % W, ((i * 97.3) % (H * 0.27)), 1.3, 1.3);
  }
  g.globalAlpha = 1;
  // The planet, banded, with its ring passing behind and then in front.
  const px = W * 0.2;
  const py = H * 0.25;
  const pr = H * 0.17;
  const ring = (a: number, b: number) => {
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(255,${190 - i * 7},${160 + i * 4},${0.5 - Math.abs(i - 4) * 0.075})`;
      g.lineWidth = H * 0.0062;
      g.beginPath();
      g.ellipse(px, py, pr * (1.42 + i * 0.105), pr * (0.27 + i * 0.027), -0.36, a, b);
      g.stroke();
    }
  };
  ring(Math.PI, TAU);
  g.save();
  g.beginPath();
  g.arc(px, py, pr, 0, TAU);
  g.clip();
  const body = g.createLinearGradient(px - pr, py - pr, px + pr, py + pr);
  body.addColorStop(0, '#5a2f6e');
  body.addColorStop(0.55, '#c26a7e');
  body.addColorStop(1, '#ffc79a');
  g.fillStyle = body;
  g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  g.translate(px, py);
  g.rotate(-0.36);
  for (let i = -6; i < 7; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,225,200,.13)' : 'rgba(70,25,80,.17)';
    g.beginPath();
    g.ellipse(0, (i * pr) / 6.4, pr * 1.2, pr * (0.04 + ((i * i) % 5) * 0.014), 0, 0, TAU);
    g.fill();
  }
  g.restore();
  ring(0, Math.PI);
  // Sheets of cloud, lit from under.
  for (let i = 0; i < 22; i++) {
    const y = hy * (0.42 + (i / 22) * 0.52);
    const x = (i * 173.3) % W;
    const c = g.createRadialGradient(x, y, 0, x, y, W * 0.24);
    c.addColorStop(0, i % 2 ? 'rgba(255,150,120,.26)' : 'rgba(120,70,150,.26)');
    c.addColorStop(1, 'rgba(255,150,120,0)');
    g.save();
    g.translate(0, y * 0.88);
    g.scale(1, 0.12);
    g.fillStyle = c;
    g.fillRect(x - W * 0.3, y - W * 0.3, W * 0.6, W * 0.6);
    g.restore();
  }
  const sun = g.createRadialGradient(hx, hy, 0, hx, hy, H * 0.42);
  sun.addColorStop(0, 'rgba(255,250,225,1)');
  sun.addColorStop(0.07, 'rgba(255,236,190,.95)');
  sun.addColorStop(0.2, 'rgba(255,170,100,.45)');
  sun.addColorStop(1, 'rgba(255,110,80,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H);
  // A far row of the city.
  for (let i = 0; i < 70; i++) {
    const x = (i / 70) * W;
    const h = H * (0.03 + 0.12 * (((i * 7919) % 97) / 97) * Math.min(1, Math.abs(x - hx) / (W * 0.2)));
    g.fillStyle = `rgba(${120 - i % 3 * 14},60,104,.72)`;
    g.fillRect(x, hy - h, W / 62, h + 4);
  }
  const low = g.createLinearGradient(0, hy, 0, H);
  low.addColorStop(0, '#c25a6a');
  low.addColorStop(0.3, '#3a1a44');
  low.addColorStop(1, '#0c0716');
  g.fillStyle = low;
  g.fillRect(0, hy, W, H - hy);
}

/** From behind: three engines, canted fins, wings, the pilot's helmet. `s` is its width. */
function racer(g: CanvasRenderingContext2D, x: number, y: number, s: number, roll: number, t: number) {
  g.save();
  g.translate(x, y);
  g.rotate(roll);
  g.scale(s, s);
  // Light under it.
  g.globalCompositeOperation = 'lighter';
  const u = g.createRadialGradient(0, 0.34, 0, 0, 0.34, 1);
  u.addColorStop(0, 'rgba(60,200,255,.5)');
  u.addColorStop(1, 'rgba(60,200,255,0)');
  g.save();
  g.scale(1, 0.34);
  g.translate(0, 0.62);
  g.fillStyle = u;
  g.fillRect(-1.1, -0.9, 2.2, 2.4);
  g.restore();
  g.globalCompositeOperation = 'source-over';
  const poly = (c: string, p: number[]) => {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.fill();
  };
  for (const m of [-1, 1]) {
    g.save();
    g.scale(m, 1);
    poly('#cfd5e2', [0.5, 0.02, 0.95, 0.1, 0.96, 0.15, 0.5, 0.13]);
    poly('#ff5a26', [0.8, 0.075, 0.95, 0.1, 0.96, 0.15, 0.8, 0.14]);
    poly('#e9edf4', [0.93, -0.06, 0.985, -0.05, 0.97, 0.21, 0.93, 0.2]);
    poly('#eef1f6', [0.47, -0.13, 0.62, -0.43, 0.7, -0.45, 0.59, -0.1]);
    poly('#ff5a26', [0.585, -0.36, 0.62, -0.43, 0.7, -0.45, 0.68, -0.37]);
    poly('#aab2c4', [0.2, -0.05, 0.4, -0.03, 0.4, 0.07, 0.2, 0.06]);
    g.restore();
  }
  const hull = g.createLinearGradient(0, -0.26, 0, 0.18);
  hull.addColorStop(0, '#fff');
  hull.addColorStop(0.6, '#c4cbdb');
  hull.addColorStop(1, '#5a6078');
  g.fillStyle = hull;
  g.beginPath();
  g.ellipse(0, -0.02, 0.2, 0.17, 0, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(0, -0.19, 0.075, 0.1, 0, 0, TAU);
  g.fill();
  g.fillStyle = '#ff5a26';
  g.fillRect(-0.013, -0.42, 0.026, 0.26);
  const jet = (jx: number, jy: number, r: number) => {
    g.fillStyle = hull;
    g.beginPath();
    g.arc(jx, jy, r * 1.32, 0, TAU);
    g.fill();
    g.fillStyle = '#c98f5c';
    g.beginPath();
    g.arc(jx, jy, r * 1.1, 0, TAU);
    g.fill();
    g.fillStyle = '#12131c';
    g.beginPath();
    g.arc(jx, jy, r * 0.96, 0, TAU);
    g.fill();
    g.globalCompositeOperation = 'lighter';
    const k = 1 + 0.12 * Math.sin(t * 60 + jx * 9);
    const e = g.createRadialGradient(jx, jy, 0, jx, jy, r * 2.7 * k);
    e.addColorStop(0, 'rgba(255,255,255,1)');
    e.addColorStop(0.24, 'rgba(170,240,255,1)');
    e.addColorStop(0.42, 'rgba(50,190,255,.6)');
    e.addColorStop(1, 'rgba(30,140,255,0)');
    g.fillStyle = e;
    g.fillRect(jx - r * 3, jy - r * 3, r * 6, r * 6);
    g.globalCompositeOperation = 'source-over';
  };
  jet(-0.42, 0.02, 0.125);
  jet(0.42, 0.02, 0.125);
  jet(0, 0.03, 0.068);
  g.restore();
}

/** Someone who used to be a hero: cape out, one arm up, an ugly glow. `s` is their height. */
function villain(g: CanvasRenderingContext2D, x: number, y: number, s: number, t: number) {
  g.save();
  g.translate(x, y);
  g.rotate(Math.sin(t * 1.4) * 0.14);
  g.scale(s, s);
  const a = g.createRadialGradient(0, 0, 0, 0, 0, 1.5);
  a.addColorStop(0, 'rgba(190,90,255,.75)');
  a.addColorStop(1, 'rgba(190,90,255,0)');
  g.fillStyle = a;
  g.fillRect(-1.5, -1.5, 3, 3);
  g.fillStyle = '#7a1fc0';
  g.beginPath();
  g.moveTo(-0.17, -0.36);
  g.lineTo(0.17, -0.36);
  for (let i = 0; i <= 6; i++) g.lineTo(0.62 - i * 0.2, 0.62 + Math.sin(t * 9 + i * 1.3) * 0.08 + (i % 2) * 0.09);
  g.fill();
  g.fillStyle = '#140a24';
  g.strokeStyle = '#140a24';
  g.lineCap = 'round';
  g.beginPath();
  g.ellipse(0, -0.18, 0.17, 0.26, 0, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(0, -0.53, 0.105, 0, TAU);
  g.fill();
  const limb = (w: number, p: number[]) => {
    g.lineWidth = w;
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  };
  limb(0.1, [0.14, -0.33, 0.36, -0.52, 0.42, -0.8]);
  limb(0.1, [-0.14, -0.33, -0.36, -0.16, -0.3, 0.06]);
  limb(0.13, [0.07, 0.04, 0.12, 0.36, 0.04, 0.66]);
  limb(0.13, [-0.07, 0.04, -0.18, 0.28, -0.06, 0.48]);
  g.fillStyle = '#fff0ff';
  g.fillRect(-0.075, -0.56, 0.055, 0.03);
  g.fillRect(0.02, -0.56, 0.055, 0.03);
  g.fillStyle = '#e9b8ff';
  g.beginPath();
  g.arc(0.42, -0.84, 0.11 + Math.sin(t * 14) * 0.02, 0, TAU);
  g.fill();
  g.restore();
}
