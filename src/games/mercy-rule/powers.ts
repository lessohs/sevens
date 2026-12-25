// The four abilities each fighter has on 1 to 4: what they're called, how long they take and recharge, and what they do.
// Only facts live here; the rules read them (sim.ts), the computer picks from them (ai.ts), and they're drawn in relics.ts.

import type { FighterId } from './roster.ts';
import type { Move } from './sim.ts';

export type Kind =
  /** A weapon in the hands for a while. */ | 'arm'
  /** Pulls the life out of them and into you, for as long as they stay close. */ | 'drain'
  /** Something thrown. */ | 'shot'
  /** A wave along the floor, all the way round. */ | 'ring'
  /** A patch of floor that does something to whoever it's for. */ | 'light' | 'fire'
  /** Falls out of the dark onto where they were standing. */ | 'drop'
  /** Remembers every hit for a while, then pays them all back at once. */ | 'mark'
  /** Puts their eyes out for a moment. */ | 'dark'
  /** Straight up, and them with you. */ | 'rise'
  /** Hits barely hurt and never interrupt. */ | 'steel'
  /** Quicker on your feet, quicker between punches. */ | 'fast';

export interface Power {
  name: string;
  /** What it does, for the move list. */
  tell: string;
  kind: Kind;
  /** Frames before it happens, frames the whole movement takes, and frames until it can be used again. */
  s: number; len: number; cd: number;
  /** How long it lasts, in frames. */
  n: number;
  /** How far it reaches, or how wide it is, in metres; and how fast it travels, in metres a second. */
  size: number; v?: number;
  /** Thrown things: how many, how many frames apart, and how hard each one turns to follow. */
  many?: number; gap?: number; home?: number;
  /** The blow it lands, if it lands one. */
  hit?: Move;
  /** Which recorded movement goes with it: name, and from and to in seconds. */
  clip: [string, number, number];
  /** The picture on the button, drawn in a 24 by 24 box. */
  icon: string;
}

const blow = (name: string, m: Partial<Move>): Move => ({ s: 1, a: 1, r: 1, d: 40, v: 'M', rch: 9, hs: 24, bs: 14, kb: 0.4, lg: 0, limb: 'rh', name, ...m });
const S = 60;

export const POWERS: Record<FighterId, [Power, Power, Power, Power]> = {
  cormac: [
    { name: 'Altar Irons', tell: 'A burning candlestick in each fist for nine seconds. Longer reach, and heavy hits set them alight.', kind: 'arm', s: 14, len: 24, cd: 24 * S, n: 9 * S, size: 0.28, clip: ['par', 0, 0.42], icon: 'M8 21h8M12 21v-9M9 12h6M10 9h4v3h-4zM12 2c2 2.5 1.6 4 0 5-1.6-1-2-2.5 0-5z' },
    { name: 'Take Confession', tell: 'Draws the soul out of them and into you while they stay close. Step away, or hit him, to break it.', kind: 'drain', s: 18, len: 112, cd: 18 * S, n: 78, size: 2.9, hit: blow('Take Confession', { d: 7 }), clip: ['s2', 0.05, 0.75], icon: 'M12 3a5 5 0 0 1 5 5c0 3-2 3.5-2 6 0 3 2 3 2 5-2 0-3-1-5-1s-3 1-5 1c0-2 2-2 2-5 0-2.5-2-3-2-6a5 5 0 0 1 5-5zM10 9v.1M14 9v.1M11 13h2' },
    { name: 'Toll the Bell', tell: 'One stroke, and a wave rolls out along the floor. Block it or jump it.', kind: 'ring', s: 16, len: 34, cd: 11 * S, n: 36, size: 4.2, v: 7, hit: blow('Toll the Bell', { d: 46, hs: 34, bs: 15, kb: 0.3, wall: 1 }), clip: ['ov', 0.1, 0.72], icon: 'M12 3v2M6 17c2-2 1.5-5 2-8a4 4 0 0 1 8 0c.5 3 0 6 2 8zM10.5 20h3' },
    { name: 'Sanctuary', tell: 'A circle of light on the floor for five seconds. Standing in it heals him and softens every blow.', kind: 'light', s: 14, len: 26, cd: 20 * S, n: 5 * S, size: 1.15, clip: ['s2', 0.02, 0.45], icon: 'M12 2v13M7 7h10M4 20c0-2 3.6-3 8-3s8 1 8 3' },
  ],
  nightjar: [
    { name: 'Twin Krabi', tell: 'A short curved sword in each hand for nine seconds. Longer reach, and they cut through a guard.', kind: 'arm', s: 12, len: 22, cd: 24 * S, n: 9 * S, size: 0.32, clip: ['par', 0, 0.4], icon: 'M4 20l3-3M20 20l-3-3M6 15l3 3M18 15l-3 3M8 16C14 11 17 8 19 3M16 16C10 11 7 8 5 3' },
    { name: 'Three Feathers', tell: 'Three thrown blades, one after another. Duck them, block them, or parry them straight back.', kind: 'shot', s: 11, len: 34, cd: 9 * S, n: 70, size: 0.42, v: 10, many: 3, gap: 6, hit: blow('Three Feathers', { d: 32, v: 'H', hs: 22, bs: 10, kb: 0.16 }), clip: ['l2', 0, 0.55], icon: 'M4 20C5 12 10 5 20 4c0 8-5 14-13 14M4 20L14 10' },
    { name: 'Take Wing', tell: 'Bursts upward in a storm of birds and carries them with her. Works in the middle of a combo, even in the air.', kind: 'rise', s: 5, len: 14, cd: 10 * S, n: 14, size: 1.85, hit: blow('Take Wing', { d: 42, launch: 1, hs: 30, kb: 0.1 }), clip: ['up', 0.1, 0.4], icon: 'M12 20V9M12 12C9 6 5 5 2 6c1 4 4 7 10 8M12 12c3-6 7-7 10-6-1 4-4 7-10 8' },
    { name: 'Forty Names', tell: 'Marks them for six seconds. Every hit is counted, and when the time is up they all land again at once.', kind: 'mark', s: 12, len: 24, cd: 16 * S, n: 6 * S, size: 12, hit: blow('Forty Names', { d: 17, hs: 34, wall: 1, kb: 0.3 }), clip: ['par', 0, 0.42], icon: 'M5 5v14M9 5v14M13 5v14M17 5v14M3 17L20 7' },
  ],
  anvil: [
    { name: 'Breaking Hammer', tell: 'A shipbreaker’s sledge for nine seconds. Huge reach, and blocking it barely helps.', kind: 'arm', s: 18, len: 30, cd: 30 * S, n: 9 * S, size: 0.42, clip: ['par', 0, 0.5], icon: 'M13 11L5 21M9 3l9 7-3 4-9-7z' },
    { name: 'Drop Anchor', tell: 'An anchor falls where they’re standing. Watch the floor and move.', kind: 'drop', s: 18, len: 36, cd: 18 * S, n: 46, size: 0.95, hit: blow('Drop Anchor', { d: 88, v: 'O', launch: 1, hs: 40, bs: 22, kb: 0.4 }), clip: ['e1', 0, 0.75], icon: 'M12 6v15M12 6a2 2 0 1 0 0-.1M8 9h8M4 14c0 4 4 7 8 7s8-3 8-7' },
    { name: 'Bulkhead', tell: 'Hull plate on his shield arm for three seconds. Hits do little more than half and can’t stop his swing.', kind: 'steel', s: 8, len: 16, cd: 21 * S, n: 3 * S, size: 0, clip: ['par', 0, 0.3], icon: 'M5 4h14v9c0 4-4 6-7 8-3-2-7-4-7-8zM8 7v.1M16 7v.1M8 13v.1M16 13v.1' },
    { name: 'Cutting Torch', tell: 'Sets the floor under them on fire for five seconds.', kind: 'fire', s: 16, len: 32, cd: 19 * S, n: 5 * S, size: 1.05, clip: ['l3', 0, 0.62], icon: 'M12 2c1 5 6 7 6 13a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 2-3 2-6 1-10z' },
  ],
  blackout: [
    { name: 'Live Batons', tell: 'Two sparking batons for nine seconds. Longer reach, and every hit recharges the other abilities.', kind: 'arm', s: 10, len: 20, cd: 24 * S, n: 9 * S, size: 0.3, clip: ['par', 0, 0.36], icon: 'M5 20L15 10M19 20L9 10M17 2l-3 4h4l-3 4M7 2L4 6h4L5 10' },
    { name: 'Ball Lightning', tell: 'A slow ball of lightning that follows them round the cage and locks up whoever it touches.', kind: 'shot', s: 15, len: 30, cd: 13 * S, n: 170, size: 0.5, v: 2.7, many: 1, home: 0.07, hit: blow('Ball Lightning', { d: 68, hs: 46, bs: 18, wall: 1, kb: 0.1, zap: 1 }), clip: ['s1', 0, 0.62], icon: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M13 9l-2.5 3h3L11 15' },
    { name: 'Overclock', tell: 'Five seconds of moving faster and recovering faster.', kind: 'fast', s: 6, len: 14, cd: 18 * S, n: 5 * S, size: 0, clip: ['par', 0, 0.26], icon: 'M13 2L5 13h6l-1 9 9-12h-6z' },
    { name: 'Dead Air', tell: 'Cuts their picture for three seconds. They can hardly see, and can’t use abilities.', kind: 'dark', s: 14, len: 26, cd: 18 * S, n: 3 * S, size: 12, clip: ['par', 0, 0.45], icon: 'M3 5h18v12H3zM8 21h8M6 8l12 6M18 8L6 14' },
  ],
};
/** What a weapon does to damage: the more it's his whole style, the more it matters. */
export const EDGE: Record<FighterId, number> = { cormac: 1.12, nightjar: 1.2, anvil: 1.06, blackout: 1.18 };
