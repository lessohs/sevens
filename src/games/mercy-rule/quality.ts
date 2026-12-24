// How much the graphics card is asked to do. "Auto" starts high and steps down if the game can't keep up.

export interface Quality {
  name: string;
  /** Pixels rendered per screen pixel, at most; and the share of that actually drawn. */
  dpr: number;
  scale: number;
  msaa: number;
  shadow: number;
  /** How many of the lamps throw shadows, and whether the fighters use every triangle they have. */
  shadows: number;
  full: boolean;
  /** Largest texture on a fighter, and how many fighters to keep ready. */
  tex: number;
  keep: number;
  /** Size of the floor's mirror image (0: no mirror, just a sheen). */
  mirror: number;
  rain: number;
  beams: boolean;
  bloom: boolean;
  ao: boolean;
  aniso: number;
}
export const LEVELS: Quality[] = [
  { name: 'Low', dpr: 1, scale: 0.72, msaa: 2, shadow: 1024, shadows: 1, full: false, tex: 1024, keep: 2, mirror: 0, rain: 500, beams: false, bloom: true, ao: false, aniso: 2 },
  { name: 'Medium', dpr: 1, scale: 0.9, msaa: 4, shadow: 1024, shadows: 2, full: false, tex: 2048, keep: 3, mirror: 0.25, rain: 1200, beams: true, bloom: true, ao: false, aniso: 4 },
  { name: 'High', dpr: 1.5, scale: 1, msaa: 4, shadow: 2048, shadows: 2, full: true, tex: 2048, keep: 5, mirror: 0.4, rain: 2200, beams: true, bloom: true, ao: true, aniso: 8 },
  { name: 'Ultra', dpr: 2, scale: 1, msaa: 4, shadow: 4096, shadows: 2, full: true, tex: 2048, keep: 5, mirror: 0.6, rain: 3600, beams: true, bloom: true, ao: true, aniso: 16 },
];
