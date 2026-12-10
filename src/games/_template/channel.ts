// A starting point for a new game. Copy this folder to src/games/<your-id>/ (lowercase letters, digits, dashes),
// change the id and text, and write the game in mount(). It appears on the menu by itself. See CLAUDE.md.

import type { GameChannel } from '../types.ts';

const channel: GameChannel = {
  id: 'template',
  title: 'MY GAME',
  tagline: 'One line about it.',
  about: 'A short paragraph about the game.',
  facts: ['1 player'],
  order: 100,
  banner(canvas) {
    const g = canvas.getContext('2d')!;
    const frame = (now: number) => {
      if (!canvas.isConnected) return; // stop when the tile leaves the page
      requestAnimationFrame(frame);
      g.fillStyle = `hsl(${(now / 40) % 360} 60% 40%)`;
      g.fillRect(0, 0, canvas.width, canvas.height);
    };
    requestAnimationFrame(frame);
  },
  mount(root, api) {
    const b = document.createElement('button');
    b.textContent = `Hi ${api.name}! Click to go back.`;
    b.onclick = () => api.exit();
    root.append(b);
    return () => {
      // stop every loop, timer and listener you started
    };
  },
};

export default channel;
