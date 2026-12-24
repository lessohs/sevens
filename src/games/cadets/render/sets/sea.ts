// The Viridian Abyss's set pieces: something four hundred metres long going over the road like it's a garden hose, and
// a wave you don't go round.

import * as THREE from 'three';
import { Kit, type Look } from '../kit.ts';
import { clamp01, ease, inWorld, sweep, water, type Maker } from './set.ts';

const LIT = (c: string, g = 4): Look => ({ c, glow: g, rough: 0.4 });

const LONG = 430;
export const leviathan: Maker = (o) => {
  // It's modelled straight, nose at 0 and tail at LONG along z, and bent over its arch as it's drawn.
  const uHead = { value: -200 };
  const R0 = 104;
  const mat = o.mats.uber({
    rock: 20, rim: 1.4, env: 1.4, key2: 0.3, haze: 0.45, key: 'leviathan', uniforms: { uHead },
    vert: `
      { // Out of the water on one side, over the top, and in on the other.
        float along = uHead - position.z; float a = along / ${R0.toFixed(1)};
        float wob = sin(position.z * .035 + uTime * 2.6) * 5. * smoothstep(20., 160., position.z);
        vec2 c = vec2(cos(a), sin(a)); float rr = ${R0.toFixed(1)} + position.y;
        transformed = vec3(c.x * rr * 1.18 - 8., c.y * rr - 40., -position.x + wob + sin(a) * -26.);
vec3 bn = vec3(c.x * normal.y + c.y * normal.z, c.y * normal.y - c.x * normal.z, -normal.x);
        vNormal = normalize(normalMatrix * bn);
      }`,
  });
  const k = new Kit();
  const skin: Look = { c: '#1c4c60', rough: 0.24, metal: 0.15, pat: 'organic' };
  const belly: Look = { c: '#8ad8cc', rough: 0.35, pat: 'organic' };
  const plate: Look = { c: '#3b2a6a', rough: 0.35, metal: 0.2, pat: 'hex' };
  // Many thin rings, or it couldn't bend.
  const secs: { z: number; w: number; h: number; n: number }[] = [];
  for (let i = 0; i <= 54; i++) {
    const u = i / 54;
    const w = 17 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.16 + u * 0.84)), 0.7) * (1 - 0.55 * u) + 1.2;
    secs.push({ z: 26 + u * (LONG - 40), w, h: w * 0.92, n: 2.2 });
  }
  k.loft(secs, skin, { seg: 20 });
  k.loft(secs.map((s) => ({ ...s, w: s.w * 0.8, h: s.h * 0.66, y: -s.h * 0.42 })), belly, { seg: 14 });
  // The head: a long armoured skull, a jaw that hangs open, eyes set like running lights.
  k.loft([{ z: -34, w: 3, h: 2, y: 3 }, { z: -24, w: 9, h: 4.4, y: 4 }, { z: -6, w: 15, h: 8, y: 4 }, { z: 14, w: 17, h: 13, y: 1 }, { z: 32, w: 14, h: 14 }], plate, { seg: 20 });
  k.loft([{ z: -26, w: 3, h: 1.4, y: -14 }, { z: -12, w: 9, h: 2.6, y: -13 }, { z: 8, w: 13, h: 5, y: -9 }, { z: 24, w: 11, h: 7, y: -4 }], skin, { seg: 16 });
  k.box(10, 8, 26, { c: '#ff4fa0', glow: 1.5, rough: 0.5 }, 0, -5.6, 2, { b: 3 });
  k.both(() => {
    for (let i = 0; i < 11; i++) {
      k.cyl(0.9, 0.05, 6 + (i % 3) * 2, { c: '#eafff6', rough: 0.2 }, 2.5 + i * 0.9, -1.4, -29 + i * 3.1, { rx: Math.PI, seg: 7 });
      k.cyl(0.8, 0.05, 5 + (i % 2) * 2, { c: '#eafff6', rough: 0.2 }, 2 + i * 0.8, -10.6, -23 + i * 2.7, { seg: 7 });
    }
    for (const [z, y, q] of [[-8, 8, 2.1], [0, 9.5, 1.5], [7, 10.5, 1.1]] as const) k.ball(q, LIT('#ffe27a', 8), 13 + z * 0.12, y - 2, z, { seg: 10 });
    k.tube([[9, 9, 6], [20, 24, 26], [24, 30, 54], [20, 27, 84]], (u) => 2.6 * (1 - u * 0.9), plate, { side: 7, seg: 16 });
    k.tube([[12, 3, 18], [30, 6, 34], [46, 2, 60]], (u) => 1.1 * (1 - u) + 0.15, LIT('#4dffd0', 3), { side: 5, seg: 12 });
    // Flank fins and rows of lamps.
    for (let i = 0; i < 24; i++) {
      const z = 46 + i * 14.5;
      const w = secs[Math.min(54, Math.round(((z - 26) / (LONG - 40)) * 54))].w;
      k.ball(1.25 - i * 0.03, LIT(i % 3 ? '#45ffd0' : '#ff6ad8', 6), w * 0.94, 1.5, z, { seg: 7, sz: 2.2 });
      if (i % 4 === 1) k.plate([[0, 0], [w * 1.7, -6], [w * 2, 5], [w * 0.7, 13], [0, 11]], 0.7, { c: '#2a7f8c', rough: 0.3, glow: 0.35, pat: 'organic' }, w * 0.7, -2, z, { rx: Math.PI / 2 - 0.3, rz: -0.24 });
    }
  });
  // A sail down the spine.
  for (let i = 0; i < 30; i++) {
    const z = 30 + i * 12;
    const w = secs[Math.min(54, Math.round(((z - 26) / (LONG - 40)) * 54))].w;
    const h = 20 * Math.sin(Math.PI * Math.min(1, 0.12 + i / 31)) + 4;
    k.plate([[0, 0], [9, 0], [13, h * 0.75], [9, h], [3, h * 0.6]], 0.6, i % 2 ? plate : { c: '#ff5fc4', rough: 0.3, glow: 0.7 }, 0, w * 0.86, z, { ry: -Math.PI / 2 });
    if (i % 3 === 0) k.box(w * 1.2, 2.4, 9, plate, 0, w * 0.86, z + 3, { b: 0.7, tx: 0.7 });
  }
  const beast = new THREE.Mesh(k.build(), mat);
  beast.frustumCulled = false;
  beast.position.z = -92;
  o.group.add(beast);
  // The wash that comes over the road when the tail goes in.
  const uW = { value: 0 };
  const crest = water(o.shared, `
    uniform float uW, uTime2; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam;
    void main(){
      vec2 q = position.xy; float a = q.y * 3.14159; float live = smoothstep(q.x, q.x + .15, uW * 1.2);
      float h = 2.3 + .5 * sin(q.x * 47. + uTime2 * 9.) + .3 * sin(q.x * 120. - uTime2 * 15.);
      vec3 p = vec3((.5 - q.x) * 76., sin(a) * h * live - .2, cos(a) * 7. - 2.6 * sin(a) + sin(q.x * 15. + uTime2 * 3.));
      vec4 w = modelMatrix * vec4(p, 1.); vP = w.xyz; vN = mat3(modelMatrix) * vec3(0., sin(a), cos(a)); vUv = vec2(q.x * 7., q.y * .7); vFoam = .45 + .6 * sin(a);
      gl_Position = projectionMatrix * viewMatrix * w; }`, { uW, uTime2: o.shared.uTime }, '#04252e', '#1fd8b8', 1.2);
  const cg = new THREE.PlaneGeometry(1, 1, 70, 10);
  cg.translate(0.5, 0.5, 0);
  const wave = new THREE.Mesh(cg, crest);
  wave.position.z = -315;
  wave.frustumCulled = false;
  o.group.add(wave);
  o.own.push(crest);
  const glow: [number, number, number] = [0.3, 0.95, 0.85];
  const sea = -46;
  return {
    own: ['low'],
    look: (t, v) => (t < -4.2 ? !!v.set(120, 0, -92) : !!v.set(70 - 60 * ease((t + 4.2) / 3.6), 60, -92)),
    update(c) {
      const { t } = c;
      // The nose breaks the water at -3.7; the tail follows it under about seven seconds later.
      uHead.value = (t + 3.7) * 92 - 34;
      beast.visible = t > -4 && uHead.value - LONG < R0 * Math.PI + 30;
      uW.value = clamp01((t - 0.35) / 0.45);
      wave.visible = t > 0.3;
      if (t > -6 && t < -3.7) {
        // Light under the water first, and it's moving.
        const u = c.ramp(-6, -3.7);
        if (c.chance(30)) c.splash(200 - 90 * u + (Math.random() - 0.5) * 60, sea, -92 + (Math.random() - 0.5) * 60, 9 + u * 14, 2, glow);
        c.ray([115, sea - 10, -92], [115, sea + 26 * u, -92], 26 * u, 0.05, 0.3, 0.26);
      }
      if (c.pass(-3.7)) {
        c.splash(116, sea, -92, 60, 40, [0.6, 0.95, 0.95]);
        c.shockAt(c.at(116, sea, -92), 0.6);
        c.flash(c.at(100, 10, -92), '#4dffd0', 1400, 0.6);
        c.kick(0.7);
      }
      if (t > -3.7 && t < 3.2 && c.chance(26)) c.splash(116, sea, -92, 34, 2, [0.5, 0.85, 0.85]);
      const nose = (uHead.value + 34) / R0;
      if (nose > 0.2 && t < 2.6 && c.chance(30)) {
        // It sheds water the whole way over, and it falls on you.
        const a = Math.random() * Math.min(3, nose);
        c.splash(Math.cos(a) * 122 - 8, Math.sin(a) * 96 - 44, -92 + Math.sin(a) * -26 + (Math.random() - 0.5) * 20, 7, 2, [0.4, 0.7, 0.7]);
      }
      if (nose > 3.05 && t < 3.4 && c.chance(26)) c.splash(-132, sea, -92, 42, 3, [0.55, 0.9, 0.9]);
      if (c.pass(-0.2)) {
        c.splash(-132, sea, -92, 70, 34, [0.6, 0.95, 0.95]);
        c.kick(0.9);
      }
      if (c.pass(0.35)) {
        c.kick(0.6);
        c.splash(30, 0, -315, 14, 12);
      }
      if (t > 0.4 && t < 6 && c.chance(20)) c.splash((Math.random() - 0.5) * 34, 1, -315, 5, 1, glow);
    },
  };
};

// ---------------------------------------------------------------------------------------------------- the wave

export const barrel: Maker = (o) => {
  // A surface swept along the road itself: each cross section is a wall of water that stands up on the right, throws
  // its lip over the top and comes down on the left, one after another, just ahead of you.
  const g = sweep(o, 50, 470, 118, 40);
  const uC = { value: 0 };
  const uE = { value: 0 };
  const m = water(o.shared, `
    attribute vec3 aR, aU; attribute vec2 aT; uniform float uC, uE, uTime2; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam;
    vec2 curl(float v, float s){
      // k: 0 flat swell, 1 a full tube. It closes from the far end after you're through.
      float k = smoothstep(s * 1.15, s * 1.15 + .85, uC * 2.); float big = 27. + 5. * sin(s * 11. + 1.);
      float turn = mix(.7, 4.35, k) ; float a = -1.35 + v * turn; float grow = 1. + .55 * (1. - v) * (1. - v);
      vec2 c = vec2(0., big - 6.); float r = big * mix(.55, 1., k) * grow;
      vec2 p = c + vec2(cos(a) * r * 1.12, sin(a) * r * (.96 - .2 * uE)); p.x += 30. * (1. - k);
      p += .9 * vec2(sin(v * 23. + s * 60. - uTime2 * 7.), cos(v * 19. - s * 80. + uTime2 * 6.)) * v;
      return p + vec2(0., -34. * uE - 60. * (1. - smoothstep(0., .12, k + step(.001, uC) * .1))); }
    void main(){
      float v = aT.y, s = aT.x; vec2 p = curl(v, s), q = curl(v + .015, s) - p;
      vec3 w = position + aR * p.x + aU * p.y; vP = w; vN = normalize(aR * -q.y + aU * q.x);
      vUv = vec2(s * 26., v * 2.2); vFoam = smoothstep(.62, 1., v) * 1.15 + .18;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`, { uC, uE, uTime2: o.shared.uTime }, '#04303a', '#23b8a0', 0.75);
  const world = inWorld(o);
  const tube = new THREE.Mesh(g, m);
  tube.frustumCulled = false;
  tube.renderOrder = 4;
  world.add(tube);
  // The lip falling across the way out.
  const lip = water(o.shared, `
    uniform float uE, uL, uTime2; varying vec3 vP, vN; varying vec2 vUv; varying float vFoam; uniform float uW;
    void main(){ vec2 q = position.xy; float y = 2.15 + (1. - q.y) * (.4 * sin(q.x * 40. + uTime2 * 12.) + .4) + q.y * 30.;
      vec3 p = vec3((q.x - .5) * 62., mix(34., y, uL), sin(q.x * 9. + uTime2 * 3.) * 1.5 + q.y * 9.);
      vec4 w = modelMatrix * vec4(p, 1.); vP = w.xyz; vN = mat3(modelMatrix) * vec3(0., .2, 1.); vUv = vec2(q.x * 6., -q.y * 2.4); vFoam = 1. - q.y * .5;
      gl_Position = projectionMatrix * viewMatrix * w; }`, { uE, uL: { value: 0 }, uW: { value: 0 }, uTime2: o.shared.uTime }, '#0a4048', '#48d8c0', 0.5);
  const lg = new THREE.PlaneGeometry(1, 1, 60, 10);
  lg.translate(0.5, 0.5, 0);
  const sheet = new THREE.Mesh(lg, lip);
  sheet.position.z = -420;
  sheet.frustumCulled = false;
  sheet.renderOrder = 6;
  o.group.add(sheet);
  o.own.push(m, lip);
  const uL = lip.uniforms.uL;
  return {
    own: ['beam'],
    look: (_t, v) => !!v.set(40, 34, -160),
    update(c) {
      const { t } = c;
      uC.value = ease(c.ramp(-3.4, 1.5));
      tube.visible = t > -3.6 && t < 6.5;
      uE.value = ease(c.ramp(3.4, 6));
      uL.value = ease(c.ramp(0.3, 0.95));
      sheet.visible = t > 0.25 && t < 6;
      if (t > -6 && t < -2 && c.chance(20)) c.splash(70 + Math.random() * 60, -30, -Math.random() * 300, 18, 2);
      if (t > -3 && t < 4) {
        // Spray off the lip, thrown back over the top.
        if (c.chance(44)) {
          const z = 30 - Math.random() * 430 * Math.min(1, uC.value * 1.4);
          c.splash(-26 - Math.random() * 6, 14 + Math.random() * 10, z, 7, 1, [0.5, 0.85, 0.82]);
        }
        if (c.chance(18)) c.splash(-30, -3, 20 - Math.random() * 400, 10, 2, [0.55, 0.85, 0.85]);
      }
      if (c.pass(-3.2)) c.kick(0.4);
      if (c.pass(0)) {
        c.kick(1);
        c.splash(-30, 0, -20, 30, 14);
        c.flash(c.at(0, 20, -60), '#5fffe0', 900, 0.5);
      }
      if (c.pass(0.95)) {
        c.kick(0.7);
        c.splash(0, 0, -420, 24, 16);
      }
    },
  };
};
