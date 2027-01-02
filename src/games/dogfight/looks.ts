// What sort of place an island is: the lie of its land, what's in the middle of its lagoon, its colours and its light.
// Plain numbers only. (Changing `land` changes the islands, and with them everyone's best times.)

import { MAPS } from './rules.ts';
import type { Light } from './air.ts';

export type StyleId = 'bay' | 'reef' | 'gulch' | 'snow' | 'ash';
type Rgb = readonly [number, number, number];
type When = 'deck' | 'course' | 'range' | 'fight';

export interface Style {
  id: StyleId;
  land: {
    /** How high the land stands, how much that varies, how tall its hills are, and how jagged. */
    top: number;
    vary: number;
    peak: number;
    crag: number;
    /** Metres from the foot of a canyon wall to its top, how tall each ledge is, and how stepped (0 smooth .. 1). */
    wall: number;
    band: number;
    steps: number;
    /** In the lagoon: how many pillars, how many stone arches, and what's in the middle. */
    stacks: number;
    arches: number;
    middle: '' | 'peak' | 'volcano' | 'walls';
  };
  paint: {
    /** Rock: dark, main, pale, and its darkest bands. */
    rock: readonly [Rgb, Rgb, Rgb, Rgb];
    /** What grows (or lies) on the flat: dark, light, dry. And the beach. */
    grass: readonly [Rgb, Rgb, Rgb];
    sand: Rgb;
    /** How flat it must be for that to cover the rock (starts, full), and how high up (starts, full). */
    cover: readonly [number, number, number, number];
    lava: number;
    /** Trees: trunk, leaves low and high, how many. */
    tree: readonly [string, string, string, number];
  };
  /** The light, where it isn't the usual (see LIGHTS in air.ts): `all` day, and then for each part of a match. */
  light: Partial<Record<When | 'all', Partial<Light>>>;
}

export const STYLES: Record<StyleId, Style> = {
  // Red rock, green tops, white villages.
  bay: {
    id: 'bay',
    land: { top: 88, vary: 62, peak: 74, crag: 0, wall: 50, band: 24, steps: 0.72, stacks: 9, arches: 0, middle: '' },
    paint: {
      rock: [[0.4, 0.125, 0.082], [0.72, 0.31, 0.165], [0.86, 0.58, 0.37], [0.27, 0.095, 0.09]],
      grass: [[0.13, 0.25, 0.045], [0.42, 0.47, 0.1], [0.62, 0.5, 0.17]], sand: [0.86, 0.69, 0.42], cover: [0.76, 0.9, 8, 15], lava: 0,
      tree: ['#4a2c1e', '#1c4420', '#6a9a34', 2600],
    },
    light: {},
  },
  // Grey pillars under deep green jungle, warm shallow sea.
  reef: {
    id: 'reef',
    land: { top: 76, vary: 70, peak: 60, crag: 18, wall: 42, band: 15, steps: 0.25, stacks: 26, arches: 4, middle: '' },
    paint: {
      rock: [[0.19, 0.2, 0.17], [0.42, 0.42, 0.35], [0.66, 0.64, 0.52], [0.1, 0.13, 0.1]],
      grass: [[0.03, 0.17, 0.035], [0.16, 0.42, 0.06], [0.42, 0.56, 0.1]], sand: [0.95, 0.86, 0.66], cover: [0.5, 0.7, 5, 11], lava: 0,
      tree: ['#4b3a26', '#0c3a1c', '#4fa032', 3400],
    },
    light: {
      all: { zenith: '#0f6fc2', mid: '#54b7dd', horizon: '#d8f3e6', sky: '#a5dcec', bounce: '#7fb06a', deep: '#07698c', shallow: '#22c7a8', sunCol: '#fff3cf', sun: [140, 52], haze: 0.00026, power: 4.3, fill: 1.45, cloudLit: '#ffffff', cloudDark: '#a4c6dc', grade: ['#fbfff4', 1.14, 1.06] },
      deck: { sun: [62, 30] },
      range: { sun: [-58, 34] },
      fight: { sun: [205, 24], sunCol: '#ffe0a0', horizon: '#ffe3ae', mid: '#7fb6c9', zenith: '#1e5f9e', cloudLit: '#fff0cf' },
    },
  },
  // Bare desert: tall stepped cliffs the colour of mustard, dust in the air.
  gulch: {
    id: 'gulch',
    land: { top: 118, vary: 50, peak: 46, crag: 0, wall: 30, band: 33, steps: 0.9, stacks: 3, arches: 0, middle: 'walls' },
    paint: {
      rock: [[0.5, 0.27, 0.11], [0.78, 0.51, 0.26], [0.92, 0.79, 0.58], [0.36, 0.17, 0.09]],
      grass: [[0.66, 0.45, 0.2], [0.87, 0.67, 0.34], [0.72, 0.56, 0.2]], sand: [0.93, 0.78, 0.5], cover: [0.72, 0.9, 6, 12], lava: 0,
      tree: ['#5a3a22', '#4d5a24', '#9a9a44', 620],
    },
    light: {
      all: { zenith: '#3f86b8', mid: '#a9c4bd', horizon: '#f8e2b8', sky: '#cfd3cf', bounce: '#e0a457', deep: '#1a6173', shallow: '#4bb59b', sunCol: '#ffe3ae', sun: [118, 38], haze: 0.0003, power: 4.3, fill: 1.25, cloudLit: '#fff3d6', cloudDark: '#c9ab8a', grade: ['#fff6e0', 1.06, 1.08] },
      deck: { sun: [62, 22] },
      range: { sun: [-58, 22], sunCol: '#ffc98a' },
      fight: { sun: [205, 14], sunCol: '#ffae5e', zenith: '#4a6a94', mid: '#b7a394', horizon: '#f3c594', haze: 0.00036, cloudLit: '#ffc98e', cloudDark: '#7d5a5e' },
    },
  },
  // Blue-grey crags under snow, thin cold light.
  snow: {
    id: 'snow',
    land: { top: 74, vary: 60, peak: 74, crag: 84, wall: 56, band: 20, steps: 0.12, stacks: 5, arches: 0, middle: 'peak' },
    paint: {
      rock: [[0.15, 0.18, 0.25], [0.31, 0.35, 0.43], [0.54, 0.59, 0.67], [0.09, 0.11, 0.17]],
      grass: [[0.74, 0.83, 0.95], [0.95, 0.97, 1], [0.86, 0.92, 1]], sand: [0.6, 0.67, 0.75], cover: [0.3, 0.5, 3, 9], lava: 0,
      tree: ['#3a2c28', '#173a38', '#dfeaf2', 3000],
    },
    light: {
      all: { zenith: '#1f5cb4', mid: '#86b6e4', horizon: '#eef6fc', sky: '#b9d3f5', bounce: '#c6d4e8', deep: '#0c3f66', shallow: '#3f9fb8', sunCol: '#fff4e2', sun: [140, 30], haze: 0.00024, power: 3.7, fill: 1.2, cloudLit: '#ffffff', cloudDark: '#aebfdc', grade: ['#f6faff', 1.04, 1.06] },
      deck: { sun: [62, 18], sunCol: '#ffe2c0' },
      range: { sun: [-58, 18], sunCol: '#ffdcb8', horizon: '#ffe8dc' },
      fight: { sun: [205, 12], sunCol: '#ffb4a8', zenith: '#2c3f86', mid: '#8a86c4', horizon: '#ffc4b8', sky: '#a9b4ea', cloudLit: '#ffd0c8', cloudDark: '#6a6ba4' },
    },
  },
  // Black rock with fire in the cracks, and a sky to match.
  ash: {
    id: 'ash',
    land: { top: 84, vary: 72, peak: 84, crag: 34, wall: 44, band: 18, steps: 0.4, stacks: 7, arches: 0, middle: 'volcano' },
    paint: {
      rock: [[0.075, 0.07, 0.085], [0.17, 0.155, 0.17], [0.31, 0.27, 0.27], [0.045, 0.04, 0.05]],
      grass: [[0.14, 0.12, 0.13], [0.27, 0.23, 0.22], [0.36, 0.26, 0.17]], sand: [0.13, 0.12, 0.14], cover: [0.76, 0.92, 6, 14], lava: 1,
      tree: ['#1d1718', '#2b2320', '#5a3f30', 520],
    },
    light: {
      all: { zenith: '#1b2142', mid: '#4a4664', horizon: '#b87866', sky: '#98a2cc', bounce: '#8a5548', deep: '#1d3c5e', shallow: '#44788c', sunCol: '#ffc3a0', sun: [150, 24], haze: 0.0002, power: 4.4, fill: 2.1, cloudLit: '#c98d80', cloudDark: '#39354a', grade: ['#fff8f4', 1, 1.05] },
      deck: { sun: [62, 15] },
      range: { sun: [-58, 17] },
      fight: { sun: [205, 15], zenith: '#161a38', mid: '#453d5e', horizon: '#b86a58' },
    },
  },
};

/** The named maps have their own; islands nobody's seen before take turns. */
export function styleOf(seed: number): Style {
  const ids = Object.keys(STYLES) as StyleId[];
  return STYLES[MAPS.find((m) => m.seed === seed)?.style ?? ids[Math.abs(Math.floor(seed)) % ids.length]];
}
