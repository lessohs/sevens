import type { GameChannel } from '../types.ts';
import detective from './detective.svg';
import './banner.css';

const channel: GameChannel = {
  id: 'blurble',
  title: 'Blurble',
  tagline: 'Ten hints. Five guesses each. Warmer or colder?',
  about:
    'Start with a riddle and uncover stranger-than-fiction facts. Follow the detective’s temperature readings and use fewer hints for more points, then challenge a friend without spoiling the answer.',
  facts: ['1 player', 'Daily', 'Endless practice'],
  order: 3,
  banner(canvas) {
    const ctx = canvas.getContext('2d')!;
    const image = new Image();
    image.src = detective;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = (now: number) => {
      if (!canvas.isConnected) return;
      const { width: w, height: h } = canvas;
      const t = reduced ? 0 : now / 550;
      const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.6);
      glow.addColorStop(0, '#8050eb');
      glow.addColorStop(1, '#161434');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 53; i++) {
        ctx.fillStyle = i % 3 ? '#e7deff' : '#ffdb5f';
        const x = w * ((i * 0.618) % 1),
          y = h * ((i * 0.417) % 1),
          s = w * (0.005 + 0.004 * Math.sin(i + t));
        ctx.fillRect(x - s, y - 1, 2 * s, 2);
        ctx.fillRect(x - 1, y - s, 2, 2 * s);
      }
      if (image.naturalWidth)
        ctx.drawImage(image, w * 0.28, h * (0.06 + 0.025 * Math.sin(t)), w * 0.44, h * 0.52);
      ctx.textAlign = 'center';
      ctx.font = w * 0.155 + 'px BlurbleTitan, sans-serif';
      ctx.fillStyle = '#261347';
      ctx.fillText('Blurble', w / 2, h * 0.785);
      ctx.fillStyle = '#fff9e4';
      ctx.fillText('Blurble', w / 2, h * 0.76);
      if (!reduced || !image.complete) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  },
  mount(root, api) {
    // Keep the puzzle book and play screen off the Arcade menu's initial download.
    let disposed = false;
    let cleanup: (() => void) | undefined;
    root.textContent = 'Loading Blurble…';
    import('./ui.ts')
      .then(({ mount }) => {
        if (disposed) return;
        root.replaceChildren();
        cleanup = mount(root, api);
      })
      .catch((error) => {
        if (disposed) return;
        console.error(error);
        const back = document.createElement('button');
        back.textContent = 'Blurble could not load. Back to Arcade';
        back.onclick = () => api.exit();
        root.replaceChildren(back);
      });
    return () => {
      disposed = true;
      cleanup?.();
    };
  },
};
export default channel;
