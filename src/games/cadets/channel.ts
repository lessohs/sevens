// CADETS: the flight academy, the year 2500. The menu gets this file and the banner; the game itself (three.js, the
// worlds, the sound) is only fetched when someone presses play.

import type { GameChannel } from '../types.ts';
import { paintBanner } from './banner.ts';

const channel: GameChannel = {
  id: 'cadets',
  title: 'CADETS',
  tagline: 'Year 2500. Fly impossibly fast. Shoot down fallen heroes.',
  about:
    'You’re a cadet at the flight academy, strapped to a repulsor racer that does fifteen hundred kilometres an hour. Thread eight tracks through four impossible worlds, hop, dive and barrel-roll through everything in the way, and shoot down the Exalted: heroes who freeze the road, tear it up, turn gravity over and walk between skyscrapers. Chase your own ghost for gold, then see how far you last in Survival.',
  facts: ['1 player', '4 worlds, 8 tracks', '4 boss fights', 'Keys, mouse, controller, touch'],
  order: 1,
  banner: (canvas) => paintBanner(canvas),
  mount(root, api) {
    let gone = false;
    let stop: (() => void) | null = null;
    const wait = document.createElement('div');
    wait.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;background:#05060c;color:#9fd8ff;font:700 13px/1 system-ui,sans-serif;letter-spacing:.5em';
    wait.textContent = 'CADETS';
    root.append(wait);
    import('./game.ts').then(
      (m) => {
        if (gone) return; // left before it arrived
        wait.remove();
        stop = m.mount(root, api);
      },
      (e) => {
        console.error('[cadets] could not load', e);
        wait.style.letterSpacing = '0';
        wait.textContent = 'CADETS couldn’t load. Check your connection, then press Esc and try again.';
      },
    );
    return () => {
      gone = true;
      stop?.();
    };
  },
};

export default channel;
