// One track dressed and lit: the road, the world round it, the sky and its reflections, the sun and its shadow.
// Built in steps by `makeStage`, so whoever asks can draw frames in between.

import * as THREE from 'three';
import { rng } from '../core/math.ts';
import type { Track } from '../core/track.ts';
import type { TrackDef } from '../core/tracks.ts';
import { Deck } from './deck.ts';
import { Placer } from './field.ts';
import type { Shared } from './glsl.ts';
import { reserve, Scenes } from './scenes.ts';
import type { Materials } from './materials.ts';
import { TIERS, type Tier } from './post.ts';
import { Sky } from './sky.ts';
import { buildAbyss } from './worlds/abyss.ts';
import { buildEmber } from './worlds/ember.ts';
import { buildHalcyon } from './worlds/halcyon.ts';
import { buildHalo } from './worlds/halo.ts';
import type { World, WorldBuilder } from './worlds/world.ts';

export interface Stage {
  def: TrackDef;
  track: Track;
  group: THREE.Group;
  world: World;
  deck: Deck;
  sky: Sky;
  scenes: Scenes;
  env: THREE.WebGLRenderTarget;
  dispose(): void;
}

/** How bright the scenery's own lights and outlines are, against the road's and everyone on it. */
const SCENERY = 0.36;

export function* makeStage(renderer: THREE.WebGLRenderer, all: Materials, shared: Shared, tier: Tier, def: TrackDef, track: Track): Generator<number, Stage, void> {
  const group = new THREE.Group();
  const mats = all.fork();
  const T = TIERS[tier];
  const scenery = all.fork(SCENERY);
  const ctx = { track, def, mats: scenery, shared, place: new Placer(track), rand: rng(def.seed * 7 + 3), dense: T.dense, view: T.view, root: group };
  reserve(def, track, ctx.place);
  yield 0.05;
  const build = { halcyon: buildHalcyon, halo: buildHalo, abyss: buildAbyss, ember: buildEmber }[def.world];
  const gen: WorldBuilder = build(ctx);
  let step = gen.next();
  while (!step.done) {
    yield 0.05 + step.value * 0.75;
    step = gen.next();
  }
  const world = step.value;
  const scenes = new Scenes(mats, shared, def, track, T.parts);
  group.add(scenes.group);
  yield 0.85;
  const m = world.mood;
  // Solid things nearest first, as near as can be told without sorting: whatever is hidden behind them then costs nothing.
  world.fields.slice().sort((a, b) => a.range.front - (a.range.near ?? 0) - (b.range.front - (b.range.near ?? 0))).forEach((f, i) => {
    if (!(f.mat as THREE.Material).transparent) f.mesh.renderOrder = -60 + i;
  });
  const deck = new Deck(track, mats, m.deck, m.strip[0], m.strip[1]);
  for (const lay = deck.build(); !lay.next().done; ) yield 0.87;
  for (const m of deck.group.children) m.renderOrder = -80;
  group.add(deck.group);
  yield 0.9;
  const sky = new Sky(shared, def.world, def.mood);
  group.add(sky.mesh);
  yield 0.95;
  // The reflections are baked with this world's colours, then whoever is on screen gets theirs back.
  const keep = applyMood(shared, null, null, world);
  const env = sky.bake(renderer);
  keep();
  yield 1;
  return {
    def, track, group, world, deck, sky, scenes, env,
    dispose() {
      world.dispose();
      scenes.dispose();
      deck.dispose();
      sky.dispose();
      env.dispose();
      mats.dispose();
      scenery.dispose();
      group.removeFromParent();
    },
  };
}

/** Puts a world's light and air in force. Returns a function that puts back what was there. */
export function applyMood(shared: Shared, sun: THREE.DirectionalLight | null, fill: THREE.HemisphereLight | null, world: World, far = shared.uFar.value): () => void {
  const m = world.mood;
  const old = { sun: shared.uSunDir.value.clone(), suc: shared.uSunCol.value.clone(), z: shared.uZenith.value.clone(), h: shared.uHorizon.value.clone(), n: shared.uNadir.value.clone(), g: shared.uGlow.value.clone(), f: shared.uFog.value.clone(), t: shared.uFogTint.value.clone(), r: shared.uRimCol.value.clone(), far: shared.uFar.value };
  shared.uSunDir.value.set(...m.sun).normalize();
  shared.uSunCol.value.set(m.sunCol).multiplyScalar(m.sunPower);
  shared.uZenith.value.set(m.zenith).multiplyScalar(m.sky);
  shared.uHorizon.value.set(m.horizon).multiplyScalar(m.sky);
  shared.uNadir.value.set(m.nadir).multiplyScalar(m.sky);
  shared.uGlow.value.set(m.glow).multiplyScalar(m.sky);
  shared.uFog.value.set(m.fog.density * 1.3, m.fog.fall, m.fog.base, m.fog.most);
  shared.uFogTint.value.set(m.fog.tint);
  shared.uRimCol.value.set(m.rim);
  shared.uFar.value = far;
  if (sun) {
    sun.color.set(m.sunCol);
    sun.intensity = m.sunPower;
  }
  if (fill) {
    fill.color.set(m.fill[0]);
    fill.groundColor.set(m.fill[1]);
    fill.intensity = m.fill[2];
  }
  return () => {
    shared.uSunDir.value.copy(old.sun);
    shared.uSunCol.value.copy(old.suc);
    shared.uZenith.value.copy(old.z);
    shared.uHorizon.value.copy(old.h);
    shared.uNadir.value.copy(old.n);
    shared.uGlow.value.copy(old.g);
    shared.uFog.value.copy(old.f);
    shared.uFogTint.value.copy(old.t);
    shared.uRimCol.value.copy(old.r);
    shared.uFar.value = old.far;
  };
}
