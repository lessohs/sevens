// What a chain of takedowns buys. Every kill, spin-out and smashed villain adds to the chain; wrecking empties it. The
// slot holds one reward at a time and swaps up as the chain grows, so there's never a choice to agonise over: spend it
// now, or keep going and spend something bigger.

export type StreakId = 'sparrows' | 'hush' | 'daybreak';
export interface StreakDef {
  id: StreakId;
  name: string;
  at: number;
  /** For the one prompt you ever get about it. */
  does: string;
  color: string;
}
export const STREAKS: readonly StreakDef[] = [
  { id: 'sparrows', name: 'SPARROWS', at: 5, does: 'Two drones fly with you and shoot', color: '#7dffb0' },
  { id: 'hush', name: 'HUSH', at: 11, does: 'A wave that switches off the road ahead', color: '#6fd0ff' },
  { id: 'daybreak', name: 'DAYBREAK', at: 20, does: 'Bring the sun down', color: '#ffd07a' },
];
/** After the last one the chain keeps counting and they come round again. */
export const LAP = 20;

export const STREAK = {
  /** What each takedown adds. */
  kick: 1,
  rival: 1,
  villain: 3,
  phase: 3,
  wingTime: 15,
  wingEvery: 0.17,
  wingDmg: 8,
  /** The wave: metres it reaches and how fast it goes. */
  waveReach: 330,
  waveSpeed: 420,
  waveDmg: 260,
  /** The strike: a breath to look up, then the light walks up the road ahead of you. */
  dayWait: 1.15,
  dayTime: 4.6,
  dayNear: 82,
  daySpeed: 38,
  dayReach: 26,
  /** Damage a second to a villain standing in it, and to a boss. */
  dayDmg: 1500,
  dayBoss: 560,
} as const;

/** The best reward a chain that just grew from `was` to `now` has earned, or -1. */
export function earned(was: number, now: number): number {
  for (let i = STREAKS.length - 1; i >= 0; i--) {
    const at = STREAKS[i].at;
    if (Math.floor((now - at) / LAP) > Math.floor((was - at) / LAP) && now >= at) return i;
  }
  return -1;
}
/** Progress to the next one: which it is, and takedowns still to go. */
export function nextUp(chain: number): { i: number; need: number; from: number } {
  const base = Math.floor(chain / LAP) * LAP;
  let from = base;
  for (let i = 0; i < STREAKS.length; i++) {
    const at = base + STREAKS[i].at;
    if (chain < at) return { i, need: at - chain, from };
    from = at;
  }
  return { i: 0, need: base + LAP + STREAKS[0].at - chain, from: base + LAP };
}
