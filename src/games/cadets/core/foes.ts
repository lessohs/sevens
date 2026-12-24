// The Exalted: heroes people used to have posters of. Who they are, how tough they are, and which attacks each one
// has. The attacks themselves are in attacks.ts; what they look like is render/heroes.ts.

export type FoeId = 'sidekick' | 'kelvane' | 'overburden' | 'stutterstep' | 'plumbline' | 'volta' | 'specula';
export type BossId = 'highrise' | 'syzygy' | 'fathom' | 'aureon';
export type AnyFoe = FoeId | BossId;

export type AttackId =
  | 'shot' | 'volley' | 'ice' | 'rip' | 'dash' | 'flip' | 'wells' | 'strikes' | 'gust' | 'mirrors' | 'blink'
  | 'slam' | 'sweep' | 'shock' | 'cars' | 'moons' | 'tentacles' | 'beams' | 'meteors';

export interface FoeDef {
  id: AnyFoe;
  name: string;
  /** What's stencilled under the name on the intro card. */
  title: string;
  /** What to do about it, in a few words. */
  tip: string;
  /** Signature colour: capes, telegraphs, bolts and the HUD card all use it. */
  color: string;
  hp: number;
  /** Where they like to hold: metres ahead, and how high above the deck. */
  hold: number;
  height: number;
  /** Half extents for hits (generous). */
  w: number;
  h: number;
  score: number;
  xp: number;
  /** Seconds they stay if you can't put them down. */
  stay: number;
  attacks: readonly AttackId[];
  /** Seconds between attacks at heat 1 (shorter as the heat rises). */
  every: number;
}

export interface BossDef extends FoeDef {
  boss: true;
  /** Each phase starts when health falls to `from` (1 is full), with its own attacks and pace. */
  phases: readonly { from: number; line: string; attacks: readonly AttackId[]; every: number }[];
}

export const FOES: Record<FoeId, FoeDef> = {
  sidekick: {
    id: 'sidekick', name: 'SIDEKICK', title: 'Eager. Replaceable.', tip: 'Free points', color: '#ff8a4a',
    hp: 34, hold: 58, height: 7.5, w: 3.6, h: 4.6, score: 250, xp: 12, stay: 13, attacks: ['shot'], every: 2.6,
  },
  kelvane: {
    id: 'kelvane', name: 'KELVANE', title: 'The Zero Saint', tip: 'Ice kills your grip. Get off it', color: '#7fe3ff',
    hp: 620, hold: 60, height: 10, w: 4.6, h: 6.6, score: 1500, xp: 80, stay: 30, attacks: ['ice', 'volley', 'ice'], every: 3.1,
  },
  overburden: {
    id: 'overburden', name: 'OVERBURDEN', title: 'Owns the Road', tip: 'He throws the track at you. Shoot it or dodge it', color: '#ffa63d',
    hp: 820, hold: 64, height: 10.5, w: 6.4, h: 7, score: 1700, xp: 90, stay: 30, attacks: ['rip', 'rip', 'shock'], every: 3.2,
  },
  stutterstep: {
    id: 'stutterstep', name: 'STUTTERSTEP', title: 'Four Places at Once', tip: 'Copies charge down the lanes. Be somewhere else', color: '#b6ff3a',
    hp: 520, hold: 56, height: 8, w: 4.4, h: 6, score: 1600, xp: 85, stay: 30, attacks: ['dash', 'volley', 'dash'], every: 3.0,
  },
  plumbline: {
    id: 'plumbline', name: 'PLUMBLINE', title: 'Decides Which Way Is Down', tip: 'Up is down. Steer by the screen', color: '#c77bff',
    hp: 640, hold: 60, height: 11, w: 4.6, h: 6.6, score: 1700, xp: 90, stay: 32, attacks: ['flip', 'wells', 'volley'], every: 3.2,
  },
  volta: {
    id: 'volta', name: 'VOLTA REGINA', title: 'Weather, With a Grudge', tip: 'Rings mark the strikes. Move', color: '#8ab8ff',
    hp: 600, hold: 64, height: 13, w: 4.8, h: 6.8, score: 1650, xp: 90, stay: 30, attacks: ['strikes', 'gust', 'strikes'], every: 3.0,
  },
  specula: {
    id: 'specula', name: 'SPECULA', title: 'Look Again', tip: 'Mirrors send your shots back. Find the gap', color: '#ff8adf',
    hp: 540, hold: 58, height: 10, w: 4.6, h: 6.6, score: 1700, xp: 90, stay: 32, attacks: ['mirrors', 'blink', 'volley'], every: 2.7,
  },
};

export const BOSSES: Record<BossId, BossDef> = {
  highrise: {
    boss: true, id: 'highrise', name: 'HIGHRISE', title: 'Ninety Metres of Ego', tip: 'Hit the reactor in his chest', color: '#ff4a6a',
    hp: 2900, hold: 128, height: 24, w: 16, h: 16, score: 20000, xp: 500, stay: Infinity, attacks: [], every: 3,
    phases: [
      { from: 1, line: 'MIND THE GAP', attacks: ['slam', 'cars', 'slam', 'shock'], every: 3.3 },
      { from: 0.62, line: 'ARMOUR BREACHED', attacks: ['sweep', 'slam', 'cars', 'shock'], every: 2.8 },
      { from: 0.28, line: 'REACTOR EXPOSED', attacks: ['slam', 'sweep', 'shock', 'cars'], every: 2.3 },
    ],
  },
  syzygy: {
    boss: true, id: 'syzygy', name: 'SYZYGY', title: 'Empress of Falling Things', tip: 'Shoot the moons down before she throws them', color: '#b48bff',
    hp: 2900, hold: 82, height: 15, w: 7, h: 10, score: 22000, xp: 550, stay: Infinity, attacks: [], every: 3,
    phases: [
      { from: 1, line: 'KNEEL', attacks: ['moons', 'wells', 'volley', 'moons'], every: 3.1 },
      { from: 0.64, line: 'UP IS A PRIVILEGE', attacks: ['flip', 'moons', 'sweep', 'wells'], every: 2.7 },
      { from: 0.3, line: 'THE SKY IS MINE', attacks: ['meteors', 'moons', 'flip', 'sweep'], every: 2.3 },
    ],
  },
  fathom: {
    boss: true, id: 'fathom', name: 'OLD FATHOM', title: 'And His Whale', tip: 'When the whale breaches, dive', color: '#45ffc8',
    hp: 3050, hold: 92, height: 17, w: 12, h: 11, score: 24000, xp: 600, stay: Infinity, attacks: [], every: 3,
    phases: [
      { from: 1, line: 'THE TIDE COMES IN', attacks: ['tentacles', 'shock', 'strikes', 'tentacles'], every: 3.1 },
      { from: 0.64, line: 'SHE’S HUNGRY', attacks: ['sweep', 'tentacles', 'gust', 'shock'], every: 2.7 },
      { from: 0.3, line: 'ALL HANDS LOST', attacks: ['sweep', 'strikes', 'tentacles', 'shock'], every: 2.2 },
    ],
  },
  aureon: {
    boss: true, id: 'aureon', name: 'AUREON', title: 'Humanity’s Favourite Son', tip: 'Never fly toward the light', color: '#ffd76a',
    hp: 3500, hold: 74, height: 13, w: 6, h: 9, score: 30000, xp: 800, stay: Infinity, attacks: [], every: 3,
    phases: [
      { from: 1, line: 'SMILE FOR ME', attacks: ['beams', 'dash', 'volley', 'beams'], every: 3.0 },
      { from: 0.68, line: 'I SAVED YOU PEOPLE', attacks: ['meteors', 'beams', 'sweep', 'dash'], every: 2.6 },
      { from: 0.34, line: 'LOOK AT ME', attacks: ['beams', 'shock', 'meteors', 'sweep', 'dash'], every: 2.1 },
    ],
  },
};

export const foeDef = (id: AnyFoe): FoeDef => (FOES as Record<string, FoeDef>)[id] ?? BOSSES[id as BossId];
export const isBoss = (id: AnyFoe): id is BossId => id in BOSSES;
