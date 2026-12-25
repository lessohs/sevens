// The light strips round the cage. Each fighter's end burns in their colour, every blow runs round the walls,
// and whoever is nearly done has a red heartbeat behind them. The floor and the fence catch the light.

import * as THREE from 'three';
import { WALL } from './looks.ts';
import type { FighterId } from './roster.ts';

/** Not always the paint's first colour: these have to be told apart at a glance. */
const COLOUR: Record<FighterId, number> = { cormac: 0x7a22ff, nightjar: 0xff0a28, anvil: 0xff5a08, blackout: 0x08b8ff };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const TWIN = 0xffc040, WAVES = 5;

export const LIVE = /* glsl */ `
  uniform vec3 lvA, lvB; uniform vec4 lvAxis; uniform vec3 lvLow; uniform vec4 lvWave[${WAVES}]; uniform float lvTime, lvPower;
  vec3 live( vec2 p ) {
    float side = smoothstep( -1.3, 1.3, dot( p, lvAxis.xy ) - lvAxis.z + lvAxis.w * 9. ), an = atan( p.y, p.x );
    float low = mix( lvLow.x, lvLow.y, side ), t = fract( lvTime * 1.45 ), beat = exp( - t * 6. ) + .7 * exp( - abs( t - .26 ) * 14. );
    vec3 s = mix( mix( lvA, lvB, side ) * ( .62 + .26 * sin( an * 8. - lvTime * 1.7 ) * sin( an * 3. + lvTime * .6 ) ), vec3( 1., .012, .02 ) * ( .22 + 2.2 * beat ), low );
    for ( int i = 0; i < ${WAVES}; i ++ ) {
      vec4 w = lvWave[i]; float age = lvTime - w.y; if ( age < 0. || age > 1.3 ) continue;
      float d = abs( atan( sin( an - w.x ), cos( an - w.x ) ) ), front = ( d - age * 6.5 ) * 2.4;
      s += mix( lvA, lvB, w.w ) * w.z * ( 5. * exp( - front * front - age * 2.2 ) + 4.5 * exp( - d * 1.8 - age * 7. ) );
    }
    return s * lvPower / ( 1. + .16 * max( s.r, max( s.g, s.b ) ) );
  }`;

export class Live {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** How strongly blows light it up (the shake setting: some people can't have flashing). */
  amount = 1;
  readonly uniforms = {
    lvA: { value: new THREE.Color(COLOUR.cormac) }, lvB: { value: new THREE.Color(COLOUR.nightjar) },
    /** Which way fighter 1 is from fighter 0, where the middle is, and whose cage it is right now (-1 to 1). */
    lvAxis: { value: new THREE.Vector4(1, 0, 0, 0) },
    lvLow: { value: new THREE.Vector3() }, lvWave: { value: Array.from({ length: WAVES }, () => new THREE.Vector4(0, -9, 0, 0)) },
    lvTime: { value: 0 }, lvPower: { value: 1 },
  };
  private n = 0;
  private last = -9;
  private flash = new THREE.Vector3();

  /** `corners`: the eight posts. */
  constructor(corners: THREE.Vector3[]) {
    const P: number[] = [], U: number[] = [], I: number[] = [], inn = new THREE.Vector3(), q = new THREE.Vector3();
    for (let k = 0; k < 8; k++) {
      const a = corners[k], b = corners[(k + 1) % 8];
      inn.addVectors(a, b).setY(0).normalize().negate();
      // A flat strip facing in and a little up (or down), with room either side for the posts.
      for (const [y, tilt, h] of [[0.15, 0.5, 0.046], [2.42, -0.5, 0.04]]) {
        const n = P.length / 3;
        for (let i = 0; i <= 12; i++) for (const e of [-1, 1]) {
          q.lerpVectors(a, b, 0.045 + (0.91 * i) / 12).addScaledVector(inn, 0.05 - e * tilt * h);
          P.push(q.x, y + e * h * 0.86, q.z); U.push(i / 12, e);
        }
        for (let i = 0; i < 12; i++) { const j = n + i * 2; I.push(j, j + 1, j + 2, j + 2, j + 1, j + 3); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: 'varying vec3 vW; varying vec2 vU; void main() { vW = position; vU = uv; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1. ); }',
      // A hot core in a coloured tube, with dark ends.
      fragmentShader: `varying vec3 vW; varying vec2 vU; ${LIVE}
        void main() { vec3 c = live( vW.xz ); float r = 1. - vU.y * vU.y, end = smoothstep( 0., .006, min( vU.x, 1. - vU.x ) ); float hot = pow( r, 3. );
          gl_FragColor = vec4( ( c * ( .5 + 3. * r ) + dot( c, vec3( .4, .3, .5 ) ) * hot * .45 ) * end + .004, 1. ); }`,
    }));
    this.mesh.frustumCulled = false;
  }

  cast(a: FighterId, b: FighterId) { this.uniforms.lvA.value.set(COLOUR[a]); this.uniforms.lvB.value.set(a === b ? TWIN : COLOUR[b]); }
  /** Light runs round the walls from this direction. `who`: whose colour. */
  wave(x: number, z: number, power: number, who: number) {
    // Blow after blow in quick succession must not turn into a strobe.
    const now = this.uniforms.lvTime.value;
    if (power > 0.3) { power *= clamp((now - this.last) / 0.45, 0.3, 1); this.last = now; }
    this.uniforms.lvWave.value[this.n].set(Math.atan2(z, x), this.uniforms.lvTime.value, power * this.amount, who);
    this.n = (this.n + 1) % WAVES;
    const c = (who ? this.uniforms.lvB : this.uniforms.lvA).value, k = power * this.amount * 3;
    this.flash.set(Math.max(this.flash.x, c.r * k), Math.max(this.flash.y, c.g * k), Math.max(this.flash.z, c.b * k));
  }
  /** The same light on the fighters, dying away. */
  fade(dt: number) {
    this.flash.multiplyScalar(Math.exp(-6.5 * dt));
    const cold = 1 - Math.min(1, this.flash.length() * 0.7);
    WALL.value.set(0.42, 0.62, 1).multiplyScalar(cold).add(this.flash);
  }
  clear() { this.last = -9; this.flash.set(0, 0, 0); for (const w of this.uniforms.lvWave.value) w.y = -9; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
