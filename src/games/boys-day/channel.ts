// BOYS DAY: a co-op zombie road trip. Wake up hungover in the paintball arena after the apocalypse started, and
// drive a battered city bus home through Kingston while the boys paint zombies out of the windows. A new map every run.

import type { GameChannel } from '../types.ts';
import { paintBanner } from './banner.ts';
import { mount } from './game.ts';

const channel: GameChannel = {
  id: 'boys-day',
  title: 'BOYS DAY',
  tagline: 'Zombie Highway with the boys. Every pit stop is a new world.',
  about:
    'You wake up in the paintball arena after the biggest night of your lives, and the world has ended. Drive the bus down a long, chaotic highway while the horde sprints out of the trees and leaps onto it: shoot them off, scrape them off on wrecks, blow them up with red barrels, flip on the autopilot so everyone can shoot. Every leg ends at a pit stop in a new world: shop at Chuck’s, hit balls on the range, fish off the dock, play cards on the bus. Every third one is under siege. There is no finish line.',
  facts: ['1–8 players online', 'Co-op', 'Controller', 'Endless: thousands of pit stops'],
  order: 35,
  banner: (canvas) => paintBanner(canvas),
  mount,
};

export default channel;
