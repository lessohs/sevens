// Each fighter's colours, how anything that glows is mixed into the picture, and the noise the shaders share.

import * as THREE from 'three';
import type { FighterId } from './roster.ts';

/** Each fighter's main colour, second colour, and the dark they're painted over. */
export const PAINT: Record<FighterId, [number, number, number]> = {
  cormac: [0xffb52e, 0x6a1fd0, 0x0d0716],
  nightjar: [0xff1f3a, 0xffb400, 0x160407],
  anvil: [0xff6a12, 0xc4140c, 0x140805],
  blackout: [0x19d3ff, 0x7a35ff, 0x040a16],
};
/** For anything made of light. It adds colour and leaves the picture's fourth channel alone, which is where `marked()` says what's a
 * fighter: with three's own AdditiveBlending a few beams on top of each other would turn the yard into one. */
export const LIGHT = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

export const NOISE = /* glsl */ `
  float ih( vec3 p ) { p = fract( p * vec3( .1031, .1030, .0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
  float vn( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
    return mix( mix( mix( ih( i ), ih( i + vec3( 1., 0., 0. ) ), f.x ), mix( ih( i + vec3( 0., 1., 0. ) ), ih( i + vec3( 1., 1., 0. ) ), f.x ), f.y ), mix( mix( ih( i + vec3( 0., 0., 1. ) ), ih( i + vec3( 1., 0., 1. ) ), f.x ), mix( ih( i + vec3( 0., 1., 1. ) ), ih( i + vec3( 1. ) ), f.x ), f.y ), f.z ); }`;
