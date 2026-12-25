// The class of 2500: the seven cadets you race. Who they are, what they fly, how they fly it, and the few things they
// say on the radio. The flying itself is rivals.ts.

import type { CraftId } from './craft.ts';

export type RivalId = 'rook' | 'juno' | 'brick' | 'fuse' | 'dex' | 'wren' | 'cilla';
export type Say = 'grid' | 'pass' | 'passed' | 'spun' | 'shove' | 'win' | 'lose';
/** How hard the field flies. */
export type Level = 0 | 1 | 2;
export const LEVELS = ['CADET', 'ACE', 'LEGEND'] as const;

export interface RivalDef {
  id: RivalId;
  name: string;
  full: string;
  /** What they're like, for the results and the roster. */
  about: string;
  craft: CraftId;
  /** Coat, second colour and engine glow. The coat is also their colour on the HUD. */
  a: string;
  b: string;
  glow: string;
  tag: string;
  /** 0 the quickest of the class .. 1 the slowest. */
  form: number;
  /** Speed of a boost over their usual, how long it lasts, and seconds between them. */
  burst: number;
  burn: number;
  rest: number;
  /** 0..1 each: how tidily they read the road, how much they lean on people, sit in your way, shoot, and gamble. */
  tidy: number;
  shove: number;
  block: number;
  shoot: number;
  risk: number;
  /** Pictures (ui/faces.ts): skin, hair and visor. */
  skin: string;
  hair: string;
  lines: Record<Say, readonly string[]>;
}

export const RIVALS: readonly RivalDef[] = [
  {
    id: 'rook', name: 'ROOK', full: 'Cassian Rook', about: 'Top of every list, including yours. Always just ahead.',
    craft: 'nocturne', a: '#16181f', b: '#e0193c', glow: '#ff3355', tag: '#ff4a62', form: 0, burst: 1.17, burn: 1.7, rest: 6.2,
    tidy: 0.97, shove: 0.35, block: 0.35, shoot: 0, risk: 0.35, skin: '#d8b49a', hair: '#1c1a22',
    lines: {
      grid: ['Try to stay in the picture.', 'They let you back out? Generous.', 'Second place suits you. Practise the face.'],
      pass: ['There it is.', 'You left the door open.', 'And that’s why I don’t look back.'],
      passed: ['Enjoy it. It’s a loan.', 'Hm. Borrowed that line from me.', 'No. No, that doesn’t count.'],
      spun: ['You’ll be hearing from my father. And his guns.', 'Really? In front of everyone?'],
      shove: ['Hands off the paint.'],
      win: ['As scheduled.', 'I’d say close, but I was there.'],
      lose: ['Check his fuel. Check it again.', 'Tomorrow. Same road. Bring witnesses.'],
    },
  },
  {
    id: 'juno', name: 'JUNO', full: 'Juno Pax', about: 'Never touched a wall in her life. Apologises when she passes.',
    craft: 'kestrel', a: '#f2f4f0', b: '#12a5a0', glow: '#7dfff0', tag: '#5fe8dc', form: 0.18, burst: 1.14, burn: 1.4, rest: 6,
    tidy: 1, shove: 0, block: 0, shoot: 0, risk: 0.1, skin: '#7a4a32', hair: '#2a1a14',
    lines: {
      grid: ['Good luck. I mean it.', 'Lovely evening for it.'],
      pass: ['Sorry! On your left.', 'Coming through, thank you.'],
      passed: ['Oh, that was tidy.', 'Nicely done. I’m taking notes.'],
      spun: ['That wasn’t very kind.', 'I’m fine! I’m fine. I’m upside down.'],
      shove: ['Careful, please.'],
      win: ['Oh! I won. How nice.'],
      lose: ['You earned that one.'],
    },
  },
  {
    id: 'brick', name: 'BRICK', full: 'Harlan “Brick” Halloran', about: 'Races like a parked lorry. Will be in front of you. Will stay there.',
    craft: 'halberd', a: '#d8641c', b: '#2a2c33', glow: '#ffb060', tag: '#ff9142', form: 0.62, burst: 1.12, burn: 1.6, rest: 6.5,
    tidy: 0.9, shove: 0.8, block: 1, shoot: 0, risk: 0.1, skin: '#c98d6a', hair: '#7a3a1a',
    lines: {
      grid: ['Road’s closed today.', 'Plenty of room. Behind me.'],
      pass: ['Mind your toes.', 'Wide load.'],
      passed: ['Oi. I was parked there.', 'Slippery little so-and-so.'],
      spun: ['Felt that in my fillings.', 'Who put that sky there?'],
      shove: ['Budge up.', 'Was that you or a pebble?'],
      win: ['Slow and steady. Mostly steady.'],
      lose: ['I’ll just have a lie down.'],
    },
  },
  {
    id: 'fuse', name: 'FUSE', full: 'Tamsin Fuse', about: 'Thinks “racing line” means the one her bolts take.',
    craft: 'manta', a: '#e8278c', b: '#1a1420', glow: '#ff7ad0', tag: '#ff5cb0', form: 0.4, burst: 1.15, burn: 1.5, rest: 5.4,
    tidy: 0.92, shove: 0.3, block: 0.25, shoot: 1, risk: 0.4, skin: '#e8c0a4', hair: '#ff8a3a',
    lines: {
      grid: ['Safety’s off. Always was.', 'Hold still for me, would you?'],
      pass: ['Boo.', 'Smile for the rear camera.'],
      passed: ['Good. Now I’ve got a target.', 'Ooh, stay right there.'],
      spun: ['Hey! That’s my trick!', 'Rude. Accurate, but rude.'],
      shove: ['Personal space!'],
      win: ['Everyone else just… fell over.'],
      lose: ['I had more fun, though.'],
    },
  },
  {
    id: 'dex', name: 'DEX', full: 'Dexter Okafor', about: 'Empties the tank by the second corner. Every time.',
    craft: 'nocturne', a: '#f5b80a', b: '#1b2a66', glow: '#ffe14a', tag: '#ffd23a', form: 0.5, burst: 1.2, burn: 3.1, rest: 8.5,
    tidy: 0.9, shove: 0.2, block: 0, shoot: 0, risk: 0.5, skin: '#5a3624', hair: '#120c0a',
    lines: {
      grid: ['Full tank. Not for long!', 'Brakes are a rumour!'],
      pass: ['WOOOOO!', 'Can’t talk, going fast!'],
      passed: ['Uh oh. Fumes.', 'Save me some road!'],
      spun: ['Spinning is also going fast!', 'I can see my house! Twice!'],
      shove: ['Bumper craft!'],
      win: ['I ran out of fuel a mile ago!'],
      lose: ['Worth it. Every drop.'],
    },
  },
  {
    id: 'wren', name: 'WREN', full: 'Wren Sato', about: 'Always takes the side of the fork with the sign that says don’t.',
    craft: 'manta', a: '#5ec42e', b: '#f4efe0', glow: '#c8ff6a', tag: '#9dee4e', form: 0.28, burst: 1.16, burn: 1.5, rest: 5.6,
    tidy: 0.88, shove: 0.1, block: 0, shoot: 0, risk: 1, skin: '#ecc9a6', hair: '#e8f0f4',
    lines: {
      grid: ['Left fork’s quicker. Probably.', 'What’s the worst that could happen?'],
      pass: ['Shortcut.', 'Told you it was quicker.'],
      passed: ['Fine. I’ll find another way round.', 'Ooh, spicy.'],
      spun: ['Ten out of ten. Would crash again.', 'Did you see that? Did anyone film that?'],
      shove: ['Eek. Close.'],
      win: ['See? Safe as anything.'],
      lose: ['I took the scenic route.'],
    },
  },
  {
    id: 'cilla', name: 'PRISCILLA', full: 'Priscilla Thorne-Ashby', about: 'Her family paid for the hangar. Expects you to move.',
    craft: 'sovereign', a: '#e9dcc0', b: '#7a3fb8', glow: '#ffe6a0', tag: '#d9a8ff', form: 0.78, burst: 1.15, burn: 1.4, rest: 6,
    tidy: 0.93, shove: 1, block: 0.4, shoot: 0, risk: 0.15, skin: '#f0d2c0', hair: '#f3dc9a',
    lines: {
      grid: ['Do keep out of my way.', 'That’s what you’re flying? Bless.'],
      pass: ['Move. Thank you.', 'Know your place. It’s behind me.'],
      passed: ['Excuse me?', 'Somebody write this down. I want names.'],
      spun: ['Do you know what this COSTS?', 'My cape! Oh, wait. That’s the villains.'],
      shove: ['Don’t touch me!'],
      win: ['Finally, some standards.'],
      lose: ['The road was common.'],
    },
  },
];
export const rivalIndex = (id: string) => RIVALS.findIndex((r) => r.id === id);
