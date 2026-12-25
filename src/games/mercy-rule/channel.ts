// MERCY RULE on the menu. The game itself is big, so it's only fetched when someone presses play.

import type { GameChannel } from '../types.ts';
import { banner } from './banner.ts';

const channel: GameChannel = {
  id: 'mercy-rule',
  title: 'MERCY RULE',
  tagline: 'First-person cage fighting. There isn’t one.',
  about: 'Four fighters, one cage, and you’re looking out of your own eyes. Parry a punch in the instant before it lands, string together long combos, jump, break out of throws, and decide what happens when they can’t stand up. Climb the ladder, train, or fight a friend online with a room code.',
  facts: ['1 player', '2 players online', 'Keyboard and mouse', 'Controller'],
  order: 5,
  banner,
  mount(root, api) {
    let stop: (() => void) | null = null, gone = false;
    // Listening starts now, before the game has arrived: a controller's B is sent straight to the window, where whoever listened first
    // hears it first, and the site's own "Escape leaves the game" must come second.
    let escape: (() => void) | null = null;
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape' || !escape) return; e.preventDefault(); e.stopImmediatePropagation(); escape(); };
    window.addEventListener('keydown', onKey, true);
    void import('./game.ts').then((m) => { if (!gone) stop = m.mount(root, api, (f) => (escape = f)); }).catch(() => { if (gone) return; const p = document.createElement('p'); p.textContent = 'Mercy Rule could not load. Check your connection and try again.'; p.style.cssText = 'color:#efe7d8;font:18px system-ui;padding:40px'; root.append(p); });
    return () => { gone = true; window.removeEventListener('keydown', onKey, true); stop?.(); };
  },
};

export default channel;
