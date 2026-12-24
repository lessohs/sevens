// The TV picture for the menu: rain, a cage, and two fists that meet.

export function banner(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!, t0 = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const drops = Array.from({ length: 90 }, () => [Math.random(), Math.random(), 0.6 + Math.random() * 0.8]);
  const fist = (x: number, y: number, s: number, dir: number, skin: string, wrap: string) => {
    g.save(); g.translate(x, y); g.scale(dir * s, s);
    g.fillStyle = wrap; g.beginPath(); g.moveTo(-3.4, -0.62); g.lineTo(-0.6, -0.56); g.lineTo(-0.6, 0.6); g.lineTo(-3.4, 0.86); g.fill();
    g.strokeStyle = '#0005'; g.lineWidth = 0.05; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(-3.1 + i * 0.44, -0.62); g.lineTo(-2.9 + i * 0.44, 0.78); g.stroke(); }
    g.fillStyle = skin; g.beginPath(); g.roundRect(-0.75, -0.72, 1.5, 1.42, 0.34); g.fill();
    g.fillStyle = '#0003'; for (let i = 0; i < 3; i++) g.fillRect(0.02, -0.4 + i * 0.34, 0.7, 0.05);
    g.fillStyle = skin; g.beginPath(); g.roundRect(-0.5, 0.18, 1.0, 0.42, 0.2); g.fill(); g.strokeStyle = '#0004'; g.lineWidth = 0.05; g.stroke();
    g.restore();
  };
  const frame = (now: number) => {
    if (!canvas.isConnected) return;
    if (!still) requestAnimationFrame(frame);
    const W = canvas.width, H = canvas.height, t = still ? 1.02 : ((now - t0) / 1000) % 3.2, hit = Math.max(0, 1 - Math.abs(t - 1) * (t < 1 ? 14 : 2.2)), k = Math.min(1, t) ** 5, back = Math.max(0, t - 1.25);
    const sx = (Math.random() - 0.5) * hit * W * 0.02;
    g.save(); g.translate(sx, 0);
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#0a0d14'); sky.addColorStop(0.65, '#2a1b18'); sky.addColorStop(1, '#0d0e11');
    g.fillStyle = sky; g.fillRect(-20, 0, W + 40, H);
    // The bow of the ship.
    g.fillStyle = '#5b1b17'; g.beginPath(); g.moveTo(W * 0.32, -5); g.lineTo(W * 0.68, -5); g.quadraticCurveTo(W * 0.62, H * 0.62, W * 0.5, H * 0.72); g.quadraticCurveTo(W * 0.38, H * 0.62, W * 0.32, -5); g.fill();
    g.strokeStyle = '#8c98a433'; g.lineWidth = Math.max(1, W / 420); g.beginPath();
    for (let i = -H; i < W + H; i += W / 26) { g.moveTo(i, 0); g.lineTo(i + H, H); g.moveTo(i, 0); g.lineTo(i - H, H); } g.stroke();
    const x = W * (0.5 - 0.36 * (1 - k) - back * 0.16), y = H * 0.42, s = H * 0.17;
    if (hit > 0) { const f = g.createRadialGradient(W / 2, y, 0, W / 2, y, H * 0.8 * hit + 1); f.addColorStop(0, `rgba(255,214,140,${hit})`); f.addColorStop(1, 'rgba(255,150,60,0)'); g.fillStyle = f; g.fillRect(-20, 0, W + 40, H); }
    fist(x - s * 0.76, y, s, 1, '#b98a68', '#23262b'); fist(W - x + s * 0.76, y, s, -1, '#c98f63', '#b32126');
    g.strokeStyle = '#cfe0ff55'; g.lineWidth = Math.max(1, W / 600); g.beginPath();
    for (const [a, b, v] of drops) { const yy = ((b + (still ? 0 : (now / 1000) * v)) % 1) * H; g.moveTo(a * W, yy); g.lineTo(a * W - 2, yy + H * 0.05); } g.stroke();
    g.font = `900 ${H * 0.24}px Impact, "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#efe7d8'; g.fillText('MERCY RULE', W / 2, H * 0.9, W * 0.92);
    g.restore();
  };
  requestAnimationFrame(frame);
}
