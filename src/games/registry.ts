// Every game on the menu: each folder in src/games/ with a channel.ts (found at build time; folders starting with
// _ are skipped). A channel either runs inside the menu (`mount`, a plug-in like Boys Day) or is its own page on the
// site (`href`, like Sevens at /sevens/).

import type { GameChannel } from './types.ts';

export type Channel = Omit<GameChannel, 'mount'> & ({ mount: GameChannel['mount']; href?: undefined } | { mount?: undefined; href: string });

const found = import.meta.glob<{ default: Channel }>(['./*/channel.ts', '!./_*/channel.ts'], { eager: true });

export const CHANNELS: Channel[] = Object.values(found)
  .map((m) => m.default)
  .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title));

if (import.meta.env.DEV) {
  const ids = new Set<string>();
  for (const c of CHANNELS) {
    if (!/^[a-z0-9-]{1,24}$/.test(c.id)) console.error(`[games] channel id "${c.id}" must be lowercase letters, digits and dashes`);
    if (ids.has(c.id)) console.error(`[games] two channels share the id "${c.id}"`);
    ids.add(c.id);
  }
}
