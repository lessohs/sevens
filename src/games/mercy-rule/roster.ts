// The four fighters: who they are and what they're made of.

export type FighterId = 'anvil' | 'nightjar' | 'cormac' | 'blackout';
export const FIGHTERS: FighterId[] = ['cormac', 'nightjar', 'anvil', 'blackout'];

export interface Bio {
  name: string;
  alias: string;
  from: string;
  age: number;
  height: string;
  style: string;
  quote: string;
  story: string[];
  /** Shown when they win the ladder. */
  ending: string;
  /** What makes them different to play, in one line. */
  play: string;
  color: string;
  /** Bars on the select screen, out of 10. */
  bars: { power: number; speed: number; reach: number; toughness: number };
  s1: string;
  s2: string;
  trait: string;
}

/** Numbers the fight rules use. */
export interface Stats {
  hp: number;
  /** Metres a second. */
  walk: number;
  dash: number;
  /** Frames after pressing guard in which a strike is parried. */
  parry: number;
  /** Damage taken is multiplied by this. */
  soft: number;
  meter: number;
  /** Eye height standing in the guard, for the first-person view. */
  eye: number;
}

export const STATS: Record<FighterId, Stats> = {
  anvil: { hp: 1110, walk: 1.6, dash: 3.6, parry: 9, soft: 0.92, meter: 0.9, eye: 1.78 },
  nightjar: { hp: 950, walk: 2.15, dash: 4.9, parry: 10, soft: 0.96, meter: 1.05, eye: 1.5 },
  cormac: { hp: 980, walk: 1.85, dash: 4.2, parry: 14, soft: 1.05, meter: 1, eye: 1.66 },
  blackout: { hp: 950, walk: 2.45, dash: 5.6, parry: 10, soft: 0.93, meter: 1.15, eye: 1.56 },
};

export const BIOS: Record<FighterId, Bio> = {
  cormac: {
    name: 'Father Cormac Dunne', alias: 'LAST RITES', from: 'Derry, Ireland', age: 63, height: '1.87 m', style: 'Bare-knuckle boxing',
    quote: 'Kneel now, or kneel in a minute.',
    story: [
      'For nineteen years Cormac Dunne ran a boxing club in the crypt of his own church. He taught angry boys to keep their hands up and their mouths shut, and most of them lived because of it.',
      'Then one of them, Danny Rourke, was found in the river with a Drydock wristband on his arm. The bishop called it an accident. Cormac called it something else, from the pulpit, with names. They took his collar the same week.',
      'He kept the club open. He kept the rosary. He had LAST and RITE put on his knuckles by a man who cried while doing it. Every fighter in this pit gets the same offer Danny never had: stay down, and it ends.',
    ],
    ending: 'He reads eleven names into the ring microphone. Danny’s is the last. Then he hangs his rosary on the cage door and walks out through a crowd that has forgotten how to cheer.',
    play: 'Patient. Longest parry in the game and the fastest hands. Make them miss, then make them sorry.',
    color: '#ffb52e', bars: { power: 6, speed: 7, reach: 6, toughness: 6 }, s1: 'Confession: five punches in under a second', s2: 'Turn the Other Cheek: arms down, inviting a hit. Take the bait and he counters', trait: 'Parry window half as long again as anyone else’s',
  },
  nightjar: {
    name: 'Nok Srisuk', alias: 'NIGHTJAR', from: 'Khlong Toei, Bangkok', age: 26, height: '1.67 m', style: 'Muay Thai',
    quote: 'You will hear me after I land.',
    story: [
      'Nok had two hundred and eleven fights before she was twenty. She fought barefoot on market days for her family’s rent, and her little sister Fah held the bucket and counted the money.',
      'Fah took a job on a ship. She sent one photograph: a rusted bow, a white name, MERCY. After that, nothing. The company said she had never been aboard.',
      'The feathers on Nok’s arms are one for each month Fah has been gone. She found the ship in a dry dock with a cage in front of it. The man who runs the fights keeps the old crew lists in his office. He only opens the door for a champion.',
    ],
    ending: 'The crew list has forty names. Fah’s has a line through it and a port written beside it. It is not a grave. It is an address. Nok is gone before the lights come down.',
    play: 'Elbows, knees and the best kicks in the cage. Her push kick keeps slow fighters exactly where she wants them.',
    color: '#ff3347', bars: { power: 7, speed: 8, reach: 7, toughness: 5 }, s1: 'Night Dive: a flying knee that crosses the cage', s2: 'Updraft: a push kick that sends them into the fence', trait: 'Elbows cut: her opponents bleed sooner',
  },
  anvil: {
    name: 'Sarki Danjuma', alias: 'THE ANVIL', from: 'Kano, Nigeria', age: 38, height: '2.02 m', style: 'Dambe',
    quote: 'I break ships. You are not a ship.',
    story: [
      'In Dambe the strong arm is wrapped in rope and called the spear. The other hand is the shield. Sarki’s father was a butcher and a champion, and he gave his son both.',
      'Sarki went to the breaking yards to earn more, cutting dead ships apart on a beach. When a fuel tank went up he held a bulkhead door shut for six minutes so that thirty men could climb out. It cost him an eye and most of the skin of his back. The yard docked him a day’s pay.',
      'The MERCY is the ship that burned him. It has been patched, renamed twice and sold to the people who run this pit. He has come to finish the job with his own hands, and he does not mind who is standing in front of it.',
    ],
    ending: 'He takes the winner’s purse in scrap: one ship, whole. It takes him four months, alone, with a cutting torch and a chain. He sends every man from the beach a piece of it.',
    play: 'Slow, huge, and very hard to stop. His heaviest punches plough straight through yours, and his throw takes a sixth of your health.',
    color: '#ff7a1e', bars: { power: 10, speed: 3, reach: 8, toughness: 10 }, s1: 'Freight: a shoulder charge that shrugs off punches', s2: 'Reel In: hooks you with the chain from across the cage', trait: 'Big swings can’t be interrupted by a single hit',
  },
  blackout: {
    name: 'Kai Reyes', alias: 'BLACKOUT', from: 'Port Meridian', age: 24, height: '1.76 m', style: 'Tricking and capoeira',
    quote: 'Smile. This is the last thing they’ll film.',
    story: [
      'Kai fell off buildings for a living. Stunt work, mostly uncredited. On the side Kai climbed pylons and switched off the parts of the city that could afford it.',
      'On the ninth climb the line was live. It went in at the left hand and came out at the hip, and drew a tree of lightning on the way. The doctors said the heart had stopped for four minutes. Kai says it was the best view of the city there has ever been.',
      'The gauntlets are home-made from what was left of the transformer. The mask is for the cameras. The Drydock streams every fight to very rich people behind a very good firewall, and to get inside it, Kai has to be standing in the middle of the cage when the lights go out.',
    ],
    ending: 'Every screen that ever paid to watch goes black at once, and then shows its owner’s name and face to everybody else’s. Then the cage lights die, and when they come back there is only a mask on the floor, still smiling.',
    play: 'Flips, spins and a shock from across the cage. Hits fast from strange angles, but can’t take many back.',
    color: '#22d4ff', bars: { power: 5, speed: 10, reach: 8, toughness: 3 }, s1: 'Arc Flash: a bolt of electricity that hits from range', s2: 'Short Circuit: vanishes, and hits from behind', trait: 'Fills the rage bar faster than anyone',
  },
};
