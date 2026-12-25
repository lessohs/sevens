// Paint. Every heavy blow throws a stroke of the fighter's own two colours: brush strokes, splashes, rings and
// jagged stars, drawn as maths so they stay sharp at any size. Flat and bold on purpose, against a real-looking cage.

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
const N = 72;
export type Mark = 'stroke' | 'splash' | 'ring' | 'rays' | 'star' | 'cut' | 'bolt';
const MARK: Record<Mark, number> = { stroke: 0, splash: 1, ring: 2, rays: 3, star: 4, cut: 5, bolt: 6 };

export const NOISE = /* glsl */ `
  float ih( vec3 p ) { p = fract( p * vec3( .1031, .1030, .0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
  float vn( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
    return mix( mix( mix( ih( i ), ih( i + vec3( 1., 0., 0. ) ), f.x ), mix( ih( i + vec3( 0., 1., 0. ) ), ih( i + vec3( 1., 1., 0. ) ), f.x ), f.y ), mix( mix( ih( i + vec3( 0., 0., 1. ) ), ih( i + vec3( 1., 0., 1. ) ), f.x ), mix( ih( i + vec3( 0., 1., 1. ) ), ih( i + vec3( 1. ) ), f.x ), f.y ), f.z ); }`;

export class Ink {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private at = new Float32Array(N * 3);
  private box = new Float32Array(N * 4); // half length, half width, angle on screen, seed
  private dat = new Float32Array(N * 2); // age 0..1, kind
  private a = new Float32Array(N * 3);
  private b = new Float32Array(N * 3);
  private age = new Float32Array(N).fill(9);
  private life = new Float32Array(N).fill(1);
  private vel = new Float32Array(N * 2);
  private i = 0;
  private live = 0;
  /** Off on slow machines: the picture has its own speed lines anyway. */
  rich = true;

  constructor() {
    const g = this.geo, dyn = (x: Float32Array, n: number) => new THREE.InstancedBufferAttribute(x, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('at', dyn(this.at, 3)); g.setAttribute('box', dyn(this.box, 4)); g.setAttribute('dat', dyn(this.dat, 2)); g.setAttribute('ca', dyn(this.a, 3)); g.setAttribute('cb', dyn(this.b, 3));
    for (let i = 0; i < N; i++) this.dat[i * 2] = 1;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec3 at, ca, cb; attribute vec4 box; attribute vec2 dat; varying vec2 vP; varying vec3 vA, vB; varying vec3 vK; varying float vN; varying vec4 vD[7]; ${NOISE}
        void main() { vP = position.xy; vA = ca; vB = cb; vK = vec3( dat, box.w ); if ( dat.x >= 1. ) { gl_Position = vec4( 2., 2., 2., 1. ); return; }
          vec4 c = viewMatrix * vec4( at, 1. ); vec2 d = vec2( cos( box.z ), sin( box.z ) ); c.xy += d * position.x * box.x + vec2( -d.y, d.x ) * position.y * box.y; vN = smoothstep( .25, .7, -c.z );
          for ( int i = 0; i < 7; i ++ ) { float k = float( i ), s = box.w * 17., a = ih( vec3( k, s, 1. ) ) * 6.283; vD[i] = vec4( cos( a ), sin( a ), .45 + .5 * ih( vec3( k, s, 2. ) ), .025 + .055 * ih( vec3( k, s, 3. ) ) ); } // a splash's loose drops
          gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vP; varying vec3 vA, vB, vK; varying float vN; varying vec4 vD[7]; ${NOISE}
        void main() { float t = vK.x, s = vK.z * 17., r = length( vP ), d, core = 0.; vec3 c = vA; vec2 u = r > 1e-4 ? vP / r : vec2( 1., 0. ); if ( vK.y > .5 && r > 1. ) discard; // most of a mark's square is empty: don't work it out
          if ( vK.y < .5 ) { // a brush dragged across
            float x = vP.x, y = vP.y + .34 * ( x * x - .35 ) * ( vK.z > .5 ? 1. : -1. ), run = -1.05 + 2.3 * ( 1. - pow( 1. - min( 1., t * 3.4 ), 3. ) ); if ( abs( y ) > .9 || x > run + .2 ) discard;
            float hair = vn( vec3( x * 1.3 + s, y * 17., s ) ) * .62 + vn( vec3( x * 4., y * 41., s + 3. ) ) * .38, w = .56 * smoothstep( -1., -.62, x ) * ( 1. - .55 * smoothstep( .1, 1., x ) );
            d = w - abs( y ) - ( hair - .42 ) * ( .12 + .95 * smoothstep( -.35, 1., x ) ) * .62; d = min( d, ( run - x ) * .55 + ( hair - .5 ) * .16 ); d -= smoothstep( .34, 1., t ) * ( .12 + .95 * hair );
            c = mix( vA, vB, smoothstep( .54, .60, vn( vec3( x * 1.1 + s, y * 7., s + 9. ) ) ) ); c = mix( c, vec3( 1.5 ), smoothstep( .70, .74, hair ) * .55 ); }
          else if ( vK.y < 1.5 ) { // thrown paint
            float g = 1. - pow( 1. - min( 1., t * 5. ), 3. ), n = vn( vec3( u * 2.3, s ) ), m = vn( vec3( u * 8.5, s + 5. ) ); float R = ( .22 + .30 * n + .75 * m * m * m ) * g; d = R - r;
            for ( int i = 0; i < 7; i ++ ) { vec2 o = vP - vD[i].xy * vD[i].z * g; o -= vD[i].xy * dot( o, vD[i].xy ) * .45; d = max( d, vD[i].w - length( o ) ); }
            d -= smoothstep( .40, 1., t ) * ( .06 + .62 * vn( vec3( vP * 5., s ) ) ); c = mix( vA, vB, smoothstep( .50, .54, vn( vec3( vP * 2.6 + s, s ) ) ) ); }
          else if ( vK.y < 2.5 ) { // one turn of the brush
            float g = 1. - pow( 1. - t, 4. ), R = .20 + .66 * g; if ( abs( r - R ) > .32 ) discard; float hair = vn( vec3( u * 3., r * 26. + s ) ), arc = atan( u.y, u.x ) / 6.2832 + .5, w = ( .15 * ( 1. - t * .7 ) ) * ( .45 + .75 * fract( arc + vK.z ) ); d = w - abs( r - R ) - ( hair - .4 ) * .16 * ( .4 + t ); d -= smoothstep( .35, 1., t ) * .22 * ( .3 + hair ); c = mix( vA, vB, smoothstep( .5, .56, vn( vec3( u * 1.7, s ) ) ) ); c = mix( c, vec3( 1.6 ), smoothstep( .72, .78, hair ) * .6 ); }
          else if ( vK.y < 3.5 ) { // speed lines
            float g = .25 + 1.1 * t; if ( r < g - .33 || r > g + .6 ) discard; float n = vn( vec3( u * 13., s ) ); d = ( n - .60 ) * .6 * smoothstep( g - .32, g, r ) * smoothstep( 1., .8, r ) * step( r, g + .6 ) - .02 - t * t * .10; c = mix( vec3( 1.5 ), vA, step( .7, n ) ); }
          else if ( vK.y > 5.5 ) { // a web of lightning
            float f = floor( t * 5. ); d = .07 * ( 1. - t ) - r;
            for ( int n = 0; n < 7; n ++ ) { float i = float( n ), b = ( i + ih( vec3( i, s, 5. ) ) ) * .8976, q = r * 9. + i * 3.1, h = r * 25. + i * 7.7, len = .5 + .5 * ih( vec3( i, s, 9. + f ) ); vec2 v = vec2( cos( b ), sin( b ) ); if ( dot( vP, v ) < 0. || r > len ) continue;
              float z = ( mix( ih( vec3( floor( q ), i, f + s ) ), ih( vec3( floor( q ) + 1., i, f + s ) ), fract( q ) ) - .5 ) * .30 + ( mix( ih( vec3( floor( h ), i, f - s ) ), ih( vec3( floor( h ) + 1., i, f - s ) ), fract( h ) ) - .5 ) * .10;
              d = max( d, .006 + .026 * ( 1. - r / len ) - t * .012 - abs( dot( vP, vec2( -v.y, v.x ) ) - z * smoothstep( 0., .3, r ) ) ); }
            c = mix( vA * 1.2, vec3( 3. ), smoothstep( .004, .012, d ) ); }
          else if ( vK.y > 4.5 ) { // a cut: one clean line, gone as fast as it came
            float x = vP.x, y = vP.y - .5 * ( x * x - .3 ) * ( vK.z > .5 ? 1. : -1. ), run = -1.05 + 2.2 * min( 1., t * 6. ); if ( x > run ) discard; float q = 1. - x * x; d = .46 * q * q * ( 1. - smoothstep( .25, 1., t ) ) - abs( y ) - ( vn( vec3( x * 9., y * 3., s ) ) - .5 ) * .10; c = mix( vA, vec3( 2.6 ), smoothstep( .10, .13, d ) ); }
          else { // where it lands: a jagged star
            float g = 1. - pow( 1. - min( 1., t * 2.6 ), 2. ), n = vn( vec3( u * 5.5, s ) ), R = ( .16 + 1.35 * n * n * n ) * g; d = R - r; float in_ = R * .66 - r; core = smoothstep( 0., .02, in_ ); d -= smoothstep( .5, 1., t ) * .3; c = mix( vA * 1.5, vec3( 5. ), core ); }
          float w = max( fwidth( d ), .002 ) * 1.2, al = smoothstep( 0., w, d ); if ( al < .01 ) discard;
          float line = .018 * ( 1. - smoothstep( .45, .85, t ) ); // thinner as it dries, or the last of it is all outline
          float rim = line < .001 || vK.y > 2.5 && ( vK.y < 4.5 || vK.y > 5.5 ) ? 0. : 1. - smoothstep( line, line + w, d ); c = mix( c, vec3( .012, .008, .016 ), rim * ( 1. - core ) );
          al *= vN; gl_FragColor = vec4( c * al, al ); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
  }

  /** One mark. `angle` is on the screen, 0 to the right. Sizes in metres. */
  put(k: Mark, p: THREE.Vector3, long: number, wide: number, angle: number, life: number, id: FighterId, swap = false, vx = 0, vz = 0) {
    const i = this.i, [x, y] = PAINT[id];
    this.i = (i + 1) % N;
    this.at.set([p.x, p.y, p.z], i * 3); this.box.set([long, wide, angle, Math.random()], i * 4); this.dat.set([0, MARK[k]], i * 2);
    C.set(swap ? y : x); this.a.set([C.r * 1.5, C.g * 1.5, C.b * 1.5], i * 3); C.set(swap ? x : y); this.b.set([C.r * 1.5, C.g * 1.5, C.b * 1.5], i * 3);
    this.life[i] = life; this.age[i] = 0; this.vel[i * 2] = vx; this.vel[i * 2 + 1] = vz; this.live = Math.max(this.live, life);
  }

  /** A blow landing. `behind` is a spot past the one who's hit, so their outline stands out against the paint. */
  hit(at: THREE.Vector3, behind: THREE.Vector3, id: FighterId, k: number, angle: number) {
    const big = k > 0.8, r = () => Math.random() - 0.5, vx = (behind.x - at.x) * 5, vz = (behind.z - at.z) * 5; // it goes with them, so it never ends up in front
    this.put('star', at, 0.10 + 0.13 * k, 0.10 + 0.13 * k, r() * 6, 0.07 + 0.04 * k, id);
    this.put('stroke', behind, 0.42 + 0.62 * k, 0.12 + 0.2 * k, angle + r() * 0.3, 0.26 + 0.14 * k, id, false, vx, vz);
    if (!big) return;
    this.put('splash', B.copy(behind).add(A.set(r() * 0.2, 0.05 + r() * 0.2, r() * 0.2)), 0.5 + 0.36 * k, 0.5 + 0.36 * k, r() * 6, 0.4, id, true, vx, vz);
    this.put('stroke', B.copy(behind).add(A.set(r() * 0.3, r() * 0.5, r() * 0.3)), 0.5 + 0.55 * k, 0.08 + 0.13 * k, angle + 0.35 + r() * 0.5, 0.36, id, true, vx, vz);
    if (this.rich) this.put('rays', behind, 1.5 * k, 1.5 * k, 0, 0.2, id, false, vx, vz);
  }

  clear() { this.age.fill(9); this.live = 0.01; }

  /** `real`: how long it's been by the clock on the wall. A flash burns out by that, even while a blow holds everything still. */
  update(dt: number, real = dt) {
    if (this.live <= 0) return;
    this.live -= dt;
    for (let i = 0; i < N; i++) { this.age[i] += this.dat[i * 2 + 1] === MARK.star ? Math.max(dt, real * 0.6) : dt; this.dat[i * 2] = Math.min(1, this.age[i] / this.life[i]); this.at[i * 3] += this.vel[i * 2] * dt; this.at[i * 3 + 2] += this.vel[i * 2 + 1] * dt; }
    for (const a of ['at', 'box', 'dat', 'ca', 'cb']) this.geo.attributes[a].needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Color();
