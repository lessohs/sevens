// Dogfight on the menu. The game itself is big, so it's only fetched when someone presses play.

import type { GameChannel } from '../types.ts';
import { banner } from './banner.ts';

const channel: GameChannel = {
  id: 'dogfight',
  title: 'DOGFIGHT',
  tagline: 'Last one flying wins.',
  about: 'You and your friends, three old planes each. Race an obstacle course through a canyon, shoot up a balloon range, then fight it out as a storm closes in. The slowest and the worst shots lose a plane; run out and you’re done. Grab a friend with a plunger, roll out of the way of bullets, and try not to look at the ground. Or skip to the arena, or race the clock on five maps.',
  facts: ['1–12 players online', 'Arena and time trials', 'Keyboard and mouse'],
  order: 2,
  banner,
  mount(root, api) {
    let game: { stop: () => void; escape: () => void } | null = null, gone = false;
    // The game gets Esc first (it's how you let go of the mouse); the site's own "Esc leaves" comes second.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !game) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      game.escape();
    };
    window.addEventListener('keydown', onKey, true);
    const sorry = () => {
      if (gone) return;
      const p = document.createElement('p');
      p.textContent = 'Dogfight couldn’t start. Check your connection, or try another browser.';
      p.style.cssText = 'position:absolute;inset:0;margin:0;padding:40px;color:#fff4dc;background:#1c1d24;font:18px system-ui';
      root.append(p);
    };
    void import('./game.ts').then((m) => m.start(root, api, () => gone)).then((g) => {
      if (gone) g?.stop();
      else game = g;
    }).catch((e) => {
      console.error(e);
      sorry();
    });
    return () => {
      gone = true;
      window.removeEventListener('keydown', onKey, true);
      game?.stop();
    };
  },
};

export default channel;
