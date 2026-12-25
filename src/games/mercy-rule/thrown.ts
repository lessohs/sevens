// Things thrown: a feather with an edge on it, and lightning rolled into a ball. Drawn as maths, flat to the picture, with a dark line
// round them so they can be followed across the cage. Nothing trails behind them.

import * as THREE from 'three';
import { NOISE, PAINT } from './ink.ts';
import type { FighterId } from './roster.ts';

export type Thing = 'feather' | 'ball';

/** Turns "how far inside the shape" (d) into paint: dark at the very edge, then colour. */
const OUT = /* glsl */ `
  void ink_( float d, vec3 c, float line ) { float w = max( fwidth( d ), .0015 ) * 1.1, al = smoothstep( -w, w, d ); if ( al < .02 ) discard;
    c = mix( vec3( .012, .008, .016 ), c, smoothstep( line - w, line + w, d ) ); gl_FragColor = vec4( c, al > .97 ? 4. : al ); }`;

const VERT = /* glsl */ `uniform float turn; varying vec2 vP;
  void main() { mat4 m = modelMatrix; vP = position.xy; vec3 r = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), u = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
    vec2 q = vP * vec2( length( m[0].xyz ), length( m[1].xyz ) ); float c = cos( turn ), s = sin( turn ); gl_Position = projectionMatrix * viewMatrix * vec4( m[3].xyz + r * ( c * q.x - s * q.y ) + u * ( s * q.x + c * q.y ), 1. ); }`;

const FRAG = /* glsl */ `uniform float ball, t; uniform vec3 cA, cB, cD; varying vec2 vP; ${NOISE} ${OUT}
  void main() { vec2 p = vP; const vec3 white = vec3( 1.9, 1.75, 1.5 );
    if ( ball < .5 ) {
      float y = p.y, x = p.x - .34 * y * y + .12, ax = abs( x ), h = vn( vec3( x * 3., y * 7., 2. ) ), b = y * 4.6 - ax * 2.6 + ( x > 0. ? .37 : 0. ), row = floor( b ), f = fract( b ), split = step( .42, ih( vec3( row, x > 0. ? 1. : 2., 3. ) ) );
      float wd = .60 * ( 1. - pow( abs( y ), 4. ) ) * smoothstep( -.80, -.25, y ) * ( .86 + .14 * h ) - split * .42 * smoothstep( .70, .98, f ), d = wd - ax; if ( y < 0. ) d = max( d, .06 + .02 * y - ax );
      vec3 c = b * .22 + h * .35 > .72 ? cB : cA; if ( f < .13 && ax > .10 && y > -.7 ) c = cA * vec3( .42, .25, .3 ); if ( ax < .05 ) c = white; ink_( d, c, .05 ); }
    else {
      float f = floor( t * 20. ), r = length( p ), a = atan( p.y, p.x ) / 6.2832 + .5, u = a * 13., i = floor( u ), s1 = ih( vec3( i, f, 1. ) ), s2 = ih( vec3( mod( i + 1., 13. ), f, 1. ) ), d = .33 + .20 * mix( s1, s2, fract( u ) ) - r, core = d; 
      for ( int j = 0; j < 6; j ++ ) { float s = float( j ), b = 6.2832 * ( ( s + ih( vec3( s, f, 5. ) ) ) / 6. ), q = r * 7. + s * 3.1, zig = ( mix( ih( vec3( floor( q ), s, f ) ), ih( vec3( floor( q ) + 1., s, f ) ), fract( q ) ) - .5 ) * .30 * smoothstep( .2, .6, r ); vec2 v = vec2( cos( b ), sin( b ) ); if ( dot( p, v ) > 0. ) d = max( d, .062 * ( 1.02 - r ) + .010 - abs( dot( p, vec2( -v.y, v.x ) ) - zig ) - step( .99, r ) ); }
      ink_( d, core > .15 ? ( vn( vec3( p * 7. + f * 3.1, 2. ) ) > .64 ? mix( cA, white, .35 ) : white ) : core > .065 ? cA : core > .0 ? cB : d > .028 ? white : cA, .017 ); }
  }`;

/** One for everything that can be in the air at once. `put` it every frame it should be seen; what isn't put is gone. */
export class Thrown {
  readonly group = new THREE.Group();
  private all: { m: THREE.Mesh; u: Record<string, THREE.IUniform>; used: boolean }[] = [];

  constructor(many: number) {
    const quad = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < many; i++) {
      const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, blending: THREE.NoBlending, vertexShader: VERT, fragmentShader: FRAG, uniforms: { ball: { value: 0 }, t: { value: 0 }, turn: { value: 0 }, cA: { value: new THREE.Color() }, cB: { value: new THREE.Color() }, cD: { value: new THREE.Color() } } });
      const m = new THREE.Mesh(quad, mat);
      m.frustumCulled = false; m.visible = false;
      this.group.add(m); this.all.push({ m, u: mat.uniforms, used: false });
    }
  }

  begin() { for (const x of this.all) x.used = false; }
  end() { for (const x of this.all) x.m.visible = x.used; }

  put(n: number, what: Thing, id: FighterId, at: THREE.Vector3, wide: number, tall: number, t: number, turn = 0) {
    const x = this.all[n], [a, b, d] = PAINT[id], u = x.u;
    x.used = true; u.cA.value.set(a).multiplyScalar(1.35); u.cB.value.set(b).multiplyScalar(1.35); u.cD.value.setHex(d);
    u.ball.value = what === 'ball' ? 1 : 0; u.t.value = t; u.turn.value = turn;
    x.m.position.copy(at); x.m.scale.set(wide, tall, 1);
  }

  dispose() { this.group.removeFromParent(); this.all[0].m.geometry.dispose(); for (const x of this.all) (x.m.material as THREE.Material).dispose(); }
}
