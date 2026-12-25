// The hangar: craft, paint, guns, perks and upgrades, and what they add up to in the air. Pure data and sums.

export type CraftId = 'kestrel' | 'manta' | 'halberd' | 'nocturne' | 'sovereign';
export type GunId = 'pulse' | 'scatter' | 'lance';
export type PerkId = 'none' | 'magnet' | 'deflector' | 'afterburn' | 'scavenger' | 'showoff';
export type UpgradeId = 'engine' | 'shield' | 'weapons' | 'missiles' | 'overdrive';

export interface CraftDef {
  id: CraftId;
  name: string;
  maker: string;
  about: string;
  cost: number;
  /** Rank index needed before it can be bought. */
  rank: number;
  /** 1 is average. */
  speed: number;
  accel: number;
  grip: number;
  shield: number;
  power: number;
}
export const CRAFT: readonly CraftDef[] = [
  { id: 'kestrel', name: 'KESTREL', maker: 'Academy issue', about: 'Honest, quick to answer, and has forgiven a thousand first-years.', cost: 0, rank: 0, speed: 1, accel: 1, grip: 1, shield: 1, power: 1 },
  { id: 'manta', name: 'MANTA', maker: 'Osei-Varga Works', about: 'A wing that learned to corner. Slides like it’s on glass and stops like it isn’t.', cost: 6000, rank: 1, speed: 0.99, accel: 1.12, grip: 1.2, shield: 0.9, power: 1 },
  { id: 'halberd', name: 'HALBERD', maker: 'Brandt Orbital', about: 'A missile rack with somewhere to sit. Slow to turn, slow to die.', cost: 12000, rank: 3, speed: 0.985, accel: 0.92, grip: 0.9, shield: 1.45, power: 1.25 },
  { id: 'nocturne', name: 'NOCTURNE', maker: 'Maker unknown', about: 'Two engines, no lights, no paperwork. Fast enough that nobody has asked.', cost: 22000, rank: 5, speed: 1.05, accel: 1.1, grip: 1.05, shield: 0.8, power: 1.08 },
  { id: 'sovereign', name: 'SOVEREIGN', maker: 'The Academy, once', about: 'Built for the first cadet. Nobody has been good enough since.', cost: 42000, rank: 7, speed: 1.055, accel: 1.15, grip: 1.12, shield: 1.2, power: 1.2 },
];

export interface GunDef {
  id: GunId;
  name: string;
  about: string;
  cost: number;
  /** Shots a second, damage a bolt, bolts a shot, bolt speed over yours (m/s) and how hard it curves to the target. */
  rate: number;
  dmg: number;
  bolts: number;
  speed: number;
  homing: number;
  pierce: boolean;
}
/** Out of use while missiles are the only weapon (the owner, 24 Dec 2026): not sold and not fired, but what anybody bought is kept. */
export const GUNS: readonly GunDef[] = [
  { id: 'pulse', name: 'PULSE REPEATER', about: 'Fast, true, loud.', cost: 0, rate: 9, dmg: 11, bolts: 1, speed: 460, homing: 7, pierce: false },
  { id: 'scatter', name: 'STARLING', about: 'Six bolts a pull. Get close.', cost: 5000, rate: 3.4, dmg: 7, bolts: 6, speed: 380, homing: 3.2, pierce: false },
  { id: 'lance', name: 'LONG LANCE', about: 'One bright line, straight through everything.', cost: 9000, rate: 1.7, dmg: 66, bolts: 1, speed: 900, homing: 9, pierce: true },
];

export interface PerkDef {
  id: PerkId;
  name: string;
  about: string;
  cost: number;
}
export const PERKS: readonly PerkDef[] = [
  { id: 'none', name: 'NONE', about: 'Just you.', cost: 0 },
  { id: 'magnet', name: 'CELL MAGNET', about: 'Cells come to you from twice as far.', cost: 2500 },
  { id: 'deflector', name: 'MATADOR', about: 'Rolls last longer, and what you send back hits three times as hard.', cost: 4000 },
  { id: 'afterburn', name: 'AFTERBURN', about: 'Boost burns a third slower.', cost: 5000 },
  { id: 'scavenger', name: 'SCAVENGER', about: 'Kills patch your shield and load a missile.', cost: 7000 },
  { id: 'showoff', name: 'SHOW-OFF', about: 'Near misses are worth double, and so is the overdrive they charge.', cost: 7000 },
];

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  about: string;
  /** Cost of each level. */
  cost: readonly number[];
}
export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'engine', name: 'ENGINE', about: 'Top speed and pick-up', cost: [1500, 4000, 9000, 18000] },
  { id: 'shield', name: 'SHIELD', about: 'Takes more, comes back faster', cost: [1200, 3200, 7500, 15000] },
  { id: 'weapons', name: 'WEAPONS', about: 'Every missile hits harder', cost: [1500, 4000, 9000, 18000] },
  { id: 'missiles', name: 'MISSILES', about: 'More in the rack, quicker to load', cost: [1200, 3200, 7500, 15000] },
  { id: 'overdrive', name: 'OVERDRIVE', about: 'Charges sooner, burns longer', cost: [1500, 4000, 9000, 18000] },
];
export const UPGRADE_MAX = 4;

export interface Paint {
  id: string;
  name: string;
  cost: number;
  /** Main coat, second colour, and the glow of the trim and engines. */
  a: string;
  b: string;
  glow: string;
  /** How metallic the coat is. */
  metal: number;
}
export const PAINTS: readonly Paint[] = [
  { id: 'academy', name: 'Academy White', cost: 0, a: '#e9edf2', b: '#ff5a1f', glow: '#35d6ff', metal: 0.15 },
  { id: 'signal', name: 'Signal Red', cost: 800, a: '#d3142b', b: '#f3efe6', glow: '#ffb347', metal: 0.35 },
  { id: 'reef', name: 'Reef', cost: 800, a: '#0fb5a8', b: '#ff7a59', glow: '#b8ff5c', metal: 0.4 },
  { id: 'sodium', name: 'Sodium', cost: 1500, a: '#ffb400', b: '#1b1d24', glow: '#ff5d2e', metal: 0.3 },
  { id: 'ultraviolet', name: 'Ultraviolet', cost: 1500, a: '#4a22d4', b: '#ff4fd0', glow: '#ff66ee', metal: 0.55 },
  { id: 'gunmetal', name: 'Gunmetal', cost: 2500, a: '#3c434d', b: '#c9f24b', glow: '#c9ff3d', metal: 0.85 },
  { id: 'oilslick', name: 'Oilslick', cost: 5000, a: '#12303a', b: '#a05cff', glow: '#4dfff0', metal: 1 },
  { id: 'laurel', name: 'Laurel Gold', cost: 12000, a: '#d9a441', b: '#fff6dc', glow: '#fff0a8', metal: 1 },
];

/** Everything the flight model and the guns need to know about what you brought. */
export interface Loadout {
  craft: CraftId;
  gun: GunId;
  perk: PerkId;
  speed: number;
  accel: number;
  grip: number;
  shield: number;
  regen: number;
  power: number;
  rack: number;
  reload: number;
  overGain: number;
  overTime: number;
}

export type Levels = Record<UpgradeId, number>;
export const NO_LEVELS: Levels = { engine: 0, shield: 0, weapons: 0, missiles: 0, overdrive: 0 };

export function loadout(craft: CraftId, gun: GunId, perk: PerkId, lv: Levels): Loadout {
  const c = CRAFT.find((k) => k.id === craft) ?? CRAFT[0];
  return {
    craft: c.id,
    gun,
    perk,
    speed: c.speed * (1 + lv.engine * 0.0125),
    accel: c.accel * (1 + lv.engine * 0.08),
    grip: c.grip,
    shield: Math.round(100 * c.shield * (1 + lv.shield * 0.15)),
    regen: 9 * (1 + lv.shield * 0.2),
    power: c.power * (1 + lv.weapons * 0.14),
    rack: 4 + Math.ceil(lv.missiles / 2),
    reload: 0.66 * Math.pow(0.93, lv.missiles),
    overGain: 1 + lv.overdrive * 0.12,
    overTime: 6.5 + lv.overdrive * 0.6,
  };
}

export const RANKS: readonly { name: string; xp: number }[] = [
  { name: 'CADET', xp: 0 },
  { name: 'CADET FIRST CLASS', xp: 700 },
  { name: 'WINGMAN', xp: 1900 },
  { name: 'PILOT OFFICER', xp: 3800 },
  { name: 'FLIGHT LEAD', xp: 6500 },
  { name: 'ACE', xp: 10500 },
  { name: 'DOUBLE ACE', xp: 16000 },
  { name: 'SQUADRON LEADER', xp: 23500 },
  { name: 'WING COMMANDER', xp: 34000 },
  { name: 'STARBREAKER', xp: 50000 },
];
export function rankOf(xp: number): { i: number; name: string; into: number; next: number } {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
  const a = RANKS[i].xp;
  const b = RANKS[i + 1]?.xp ?? a;
  return { i, name: RANKS[i].name, into: b > a ? (xp - a) / (b - a) : 1, next: Math.max(0, b - xp) };
}
