// What every world is made of: its light, its haze, its grade, the style of its road, and a builder that puts up the
// scenery in steps (so the loading screen keeps moving and a Survival warp can build the next world on the fly).

import * as THREE from 'three';
import type { Rng } from '../../core/math.ts';
import type { Track } from '../../core/track.ts';
import type { TrackDef, WorldId } from '../../core/tracks.ts';
import type { DeckStyle } from '../deck.ts';
import type { Field, Placer } from '../field.ts';
import type { Shared } from '../glsl.ts';
import type { Materials } from '../materials.ts';
import type { Grade } from '../post.ts';

export interface Mood {
  sun: [number, number, number];
  sunCol: string;
  sunPower: number;
  zenith: string;
  horizon: string;
  nadir: string;
  glow: string;
  /** Multipliers on the sky colours above (they're HDR). */
  sky: number;
  fog: { density: number; fall: number; base: number; most: number; tint: string };
  rim: string;
  /** Fill light from above and below. */
  fill: [string, string, number];
  env: number;
  grade: Grade;
  deck: DeckStyle;
  /** Light strips on the road: the main colour and the accent. */
  strip: [string, string];
}

export interface Ctx {
  track: Track;
  def: TrackDef;
  mats: Materials;
  shared: Shared;
  place: Placer;
  rand: Rng;
  /** Scenery thickness and draw distance for this quality tier. */
  dense: number;
  view: number;
  root: THREE.Group;
}

export interface World {
  id: WorldId;
  mood: Mood;
  fields: Field[];
  /** Things that move on their own: called every frame with where the player is. */
  tick(s: number, time: number, dt: number, eye: THREE.Vector3, more?: number): void;
  dispose(): void;
}

/** Yields between steps; returns the world. */
export type WorldBuilder = Generator<number, World, void>;

export function finish(ctx: Ctx, id: WorldId, mood: Mood, fields: Field[], extra: { tick?: World['tick']; own?: { dispose(): void }[] }): World {
  return {
    id,
    mood,
    fields,
    tick(s, time, dt, eye, more = 0) {
      for (const f of fields) f.update(s, more);
      extra.tick?.(s, time, dt, eye);
    },
    dispose() {
      for (const f of fields) f.dispose();
      for (const o of extra.own ?? []) o.dispose();
      ctx.root.clear();
    },
  };
}

export const hdr = (c: string, k: number) => new THREE.Color(c).multiplyScalar(k);
