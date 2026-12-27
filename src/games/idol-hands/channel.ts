// IDOL HANDS on the menu. The game itself (and three.js) is only fetched when someone presses play.

import type { GameChannel } from '../types.ts';
import { banner } from './banner.ts';

const channel: GameChannel = {
  id: 'idol-hands',
  title: 'IDOL HANDS',
  tagline: 'You stole it. They want it back.',
  about: 'An endless run for you and your friends. You’re museum interns, you’ve pinched a golden idol, and the temple’s giant stone hands are after you. Lean, jump, slide and take the corners through five places. Throw each other the idol before it burns, save whoever goes down, or shove them off the edge.',
  facts: ['1–12 players online', 'Mouse and keyboard'],
  order: 2.5,
  banner,
  mount(root, api) {
    let stop: (() => void) | null = null;
    let gone = false;
    // Listening starts now, before the game has arrived, so the site's own "Escape leaves the game" comes second.
    let escape: (() => void) | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !escape) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      escape();
    };
    window.addEventListener('keydown', onKey, true);
    import('./game.ts')
      .then((m) => {
        if (!gone) stop = m.mount(root, api, (f) => (escape = f));
      })
      .catch((e) => {
        console.error('[idol-hands]', e);
        if (gone) return;
        const p = document.createElement('p');
        p.textContent = 'Idol Hands could not load. Check your connection and try again.';
        p.style.cssText = 'color:#fff3d6;font:18px system-ui;padding:40px';
        root.append(p);
      });
    return () => {
      gone = true;
      window.removeEventListener('keydown', onKey, true);
      stop?.();
    };
  },
};

export default channel;
