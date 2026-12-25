// What an ability calls up, painted: a bell, a church window, flames, wings, a count of cuts, a torn picture, feathers,
// lightning in a ball, a ship's door, the weapon in their hands, somebody's soul. Flat colour with hard edges and a dark line round it, the same hand as the brush strokes in ink.ts. They're cut out
// rather than see-through, so they stand in the cage properly: things pass in front of them and behind them.

import * as THREE from 'three';
import { NOISE, PAINT } from './ink.ts';
import type { FighterId } from './roster.ts';

const V = () => new THREE.Vector3();
const A = V(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion();

export type Card = 'fire' | 'rose' | 'arch' | 'tally' | 'static' | 'streak' | 'wings' | 'ball' | 'plume' | 'tail' | 'door' | 'arms';
const KIND: Record<Card, number> = { fire: 0, rose: 1, arch: 2, tally: 3, static: 4, streak: 5, wings: 6, ball: 7, plume: 8, tail: 9, door: 10, arms: 11 };
/** How many of each there can be at once (one for each fighter, unless it says otherwise). */
const MANY: Partial<Record<Card, number>> = { fire: 4, ball: 8, plume: 8, tail: 8 };

/** Turns "how far inside the shape" (d) into paint: dark at the very edge, then colour. */
const OUT = /* glsl */ `
  void ink_( float d, vec3 c, float line ) { float w = max( fwidth( d ), .0015 ) * 1.1, al = smoothstep( -w, w, d ); if ( al < .02 ) discard;
    c = mix( vec3( .012, .008, .016 ), c, smoothstep( line - w, line + w, d ) ); gl_FragColor = vec4( c, al > .97 ? 4. : al ); }`;

const VERT = /* glsl */ `uniform float kind, go; uniform vec3 from; varying vec2 vP; varying float vS;
  void main() { mat4 m = modelMatrix; vS = 0.; vP = position.xy;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix; vS = float( gl_InstanceID ) * 1.37 + 1.;
    #endif
    vec4 w; if ( kind > 1.5 && kind < 2.5 ) { vP = uv; w = m * vec4( position, 1. ); }
    else if ( kind > 6.5 && kind < 8.5 ) { vP.y = vP.y * 2. - 1.; vec3 r = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), u = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ); vec2 q = vP * vec2( length( m[0].xyz ), length( m[1].xyz ) ); float c = cos( go ), s = sin( go );
      w = vec4( m[3].xyz + r * ( c * q.x - s * q.y ) + u * ( s * q.x + c * q.y ), 1. ); } // flat to the picture, and turning
    else if ( kind > 8.5 && kind < 9.5 ) { vec3 b = m[3].xyz, o = mix( from, b, vP.y ), side = normalize( cross( b - from + vec3( 0., 1e-4, 0. ), cameraPosition - o ) ); w = vec4( o + side * position.x * length( m[0].xyz ) * min( 1., distance( o, cameraPosition ) / 1.1 ), 1. ); } // drawn out behind something thrown
    else { vec3 o = m[3].xyz, f = cameraPosition - o; f.y = 0.; f /= max( length( f ), 1e-3 ); w = vec4( o + vec3( f.z, 0., -f.x ) * position.x * length( m[0].xyz ) + vec3( 0., 1., 0. ) * position.y * length( m[1].xyz ), 1. ); } // always square on to the eye
    gl_Position = projectionMatrix * viewMatrix * w; }`;

const FRAG = /* glsl */ `uniform float kind, t, k, n, go; uniform vec3 cA, cB, cD; varying vec2 vP; varying float vS; ${NOISE} ${OUT}
  float seg( vec2 p, vec2 a, vec2 b, out float h ) { vec2 q = p - a, e = b - a; h = clamp( dot( q, e ) / dot( e, e ), 0., 1. ); return length( q - e * h ); }
  void main() { vec2 p = vP; const vec3 white = vec3( 1.9, 1.75, 1.5 ); float gone = 1. - k;
    if ( kind < .5 ) { // a tongue of fire
      float y = p.y, a = vn( vec3( p.x * 1.2 + vS * 5., y * 1.9 - t * 2.9, vS ) ), b = vn( vec3( p.x * 3.4 + vS, y * 4.2 - t * 5.2, vS * 3. ) ), x = p.x + ( a - .5 ) * 1.5 * y + ( b - .5 ) * .5 * y;
      float d = 1.25 * sqrt( y + .01 ) * pow( max( 0., 1. - y ), .85 ) - abs( x ) - ( b - .4 ) * .75 * y - gone * .9; ink_( d, mix( mix( cB, cA, smoothstep( .17, .19, d ) ), white * vec3( 1.1, .95, .5 ), smoothstep( .38, .40, d + ( .3 - y ) * .3 ) ), .055 ); }
    else if ( kind < 1.5 ) { // a rose window
      p.y = p.y * 2. - 1.; float r = length( p ), h = vn( vec3( p * 9., 2. ) ), a = atan( p.y, p.x ) + t * .22, s = 6.2832 / 8., q = mod( a, s ) - s * .5; vec2 u = r * vec2( cos( q ), sin( q ) ); if ( r > 1. ) discard;
      float leaf = length( u - vec2( .70, 0. ) ) - .19, lw = .015 + .013 * h, l = max( max( lw * 1.5 - abs( r - .945 ), lw - abs( leaf ) ), max( lw - abs( r - .43 ), lw * .9 - abs( r - .17 ) ) ); if ( r > .43 ) l = max( l, lw * .8 - abs( abs( q ) - s * .5 ) * r ); else if ( r > .17 ) l = max( l, lw * .7 - abs( u.y ) );
      float shine = step( .60, fract( dot( p, vec2( .9, 1.3 ) ) * 1.6 + h * .25 ) ); vec3 g = leaf < 0. ? mix( cB * 1.35, cB * 2.6 + .12, shine ) : r < .17 ? white : r < .43 ? mix( cA * vec3( .9, .42, .30 ), cA * vec3( 1.1, .7, .5 ), shine ) : cB * ( .30 + .22 * shine );
      float d = 1. - r - smoothstep( 0., 1., gone ) * ( .35 + 1.2 * vn( vec3( p * 3.5, 7. ) ) ); vec3 c = mix( g, vec3( .012, .008, .016 ), smoothstep( -.02, -.01, l ) ); c = mix( c, cA * 1.15, smoothstep( 0., .008, l ) ); ink_( d, c, .012 ); }
    else if ( kind < 2.5 ) { // pointed arches all the way round
      float x = abs( fract( p.x * 10. ) * 2. - 1. ), y = p.y * 2.15, h = vn( vec3( p.x * 64., p.y * 6., 1. ) ), lw = .085 + .05 * h, o = 1.72 - length( vec2( x + .86, max( 0., y - .75 ) ) ); 
      float l = lw - abs( o ); if ( y < 1.35 && o > 0. ) l = max( l, lw * .7 - x ); l = max( l, lw * .8 - abs( length( vec2( x, y - 1.62 ) ) - .24 ) ); l = max( l, .10 - y ); if ( y > .75 && o < -.2 ) discard;
      ink_( l - gone * ( .1 + h * .35 ) - .16 * smoothstep( .5, 2.2, y ) * h, mix( cA, white, step( .72, h ) ), .035 ); }
    else if ( kind < 3.5 ) { // cuts, counted in fives
      float groups = ceil( max( n, 1. ) / 5. ), x = p.x * 1.55 + groups * .5, g = floor( x ), d = -1., h = 0., e; if ( g < 0. || g >= groups ) discard; vec2 u = vec2( x - g, p.y );
      for ( int i = 0; i < 5; i ++ ) { float id = g * 5. + float( i ); if ( id >= n ) break; float s = id * 3.7, w = ih( vec3( s, 1., 2. ) ) - .5, len = id > n - 1.5 ? go : 1.; vec2 a = i < 4 ? vec2( .19 + float( i ) * .2 + w * .04, .93 ) : vec2( .02, .24 ), b = i < 4 ? vec2( .17 + float( i ) * .2 - w * .06, .07 ) : vec2( .98, .80 ); float q = seg( u, a, mix( a, b, max( .02, len ) ), e ), r = vn( vec3( ( i < 4 ? u.x : u.y ) * 46., ( i < 4 ? u.y : u.x ) * 2.5, s ) ), m = .058 * ( 1. - .45 * e ) - q - ( r - .45 ) * ( .02 + .05 * e ); if ( m > d ) { d = m; h = r; } }
      ink_( d - gone * .08, mix( cA * 1.15, white, step( .74, h ) ), .013 ); }
    else if ( kind < 4.5 ) { // a picture that's been cut
      float f = floor( t * 15. ), rows = 11., row = floor( p.y * rows ), a = ih( vec3( row, f, 3. ) ), b = ih( vec3( row, f, 9. ) ), x = p.x + ( a - .5 ) * .7, cell = ih( vec3( floor( x * 7. ), row, f ) );
      float d = min( .62 + b * .36 - abs( p.x + ( a - .5 ) * .3 ), .5 - abs( fract( p.y * rows ) - .5 ) + .04 ); if ( b < .16 || cell < .10 ) discard; vec3 c = cell > .80 ? white : cell > .58 ? cA : cell > .38 ? cB : cell > .24 ? vec3( .30, .32, .36 ) : cD * .6; ink_( d - gone, c, .02 ); }
    else if ( kind < 5.5 ) { // something heavy came down here
      float y = p.y, h = vn( vec3( p.x * 6. + y * .8, y * 3. + t * 3., 1. ) ) * .6 + vn( vec3( p.x * 19. - y, y * 6. + t * 5., 4. ) ) * .4, d = .95 * pow( 1. - y, .55 ) - abs( p.x ) - ( h - .34 ) * ( .5 + 1.5 * y ) - gone * ( .3 + h ); ink_( d, h > .66 ? white : h > .46 ? cA : cB, .05 ); }
    else if ( kind > 10.5 ) { // the weapon they've drawn, as big as they are: candlesticks, swords, a hammer, batons
      vec2 q = vec2( p.x, p.y * 2. - 1. ); float d = -1., h = vn( vec3( p * vec2( 7., 5. ), 3. ) ) * .6 + vn( vec3( p * vec2( 30., 9. ), 8. ) ) * .4; vec3 c = cA; bool one = n > 1.5 && n < 2.5;
      for ( int i = 0; i < 2; i ++ ) { if ( one && i > 0 ) break; float s = i == 0 ? 1. : -1., a = one ? .38 : n > .5 && n < 1.5 ? .86 : .68, co = cos( a ), si = sin( a ), e, f; vec2 u = vec2( co * q.x * s - si * q.y, si * q.x * s + co * q.y ); float x = abs( u.x ), y = u.y + ( 1. - go ) * 1.9; vec3 g;
        if ( n < .5 ) { float w = .045 + .05 * exp( - pow( ( y + .42 ) * 14., 2. ) ) + .04 * exp( - pow( ( y + .05 ) * 16., 2. ) ) + .13 * ( 1. - smoothstep( -.95, -.78, y ) ) + .12 * exp( - pow( ( y - .36 ) * 22., 2. ) );
          e = min( w - x, min( y + .97, .40 - y ) ); g = u.x < -.012 ? cB : h > .62 ? white : cA; f = min( .07 - x, min( y - .37, .60 - y ) ); if ( f > e ) { e = f; g = u.x < -.02 ? white * .62 : white; }
          f = .012 - x - step( y, .59 ) - step( .68, y ); if ( f > e ) { e = f; g = cD; } float v = clamp( ( y - .66 ) / .36, 0., 1. ); f = .30 * sqrt( v ) * pow( 1. - v, 1.4 ) - abs( u.x + ( .10 * sin( t * 11. + v * 4. + s ) + .05 ) * v * v ); if ( v > 0. && f > e ) { e = f; g = f > .05 - v * .03 ? white : f > .028 ? vec3( 1.9, .95, .12 ) : vec3( 1.7, .30, .04 ); } }
        else if ( n < 1.5 ) { float b = u.x - .20 * ( y + .5 ) * ( y + .5 ) + .07, w = ( .062 + .045 * smoothstep( .1, .7, y ) ) * ( 1. - smoothstep( .72, 1.02, y - b * 1.2 ) ); e = min( w - abs( b ), min( y + .5, 1. - y ) ); g = b > w * .25 ? white : h > .58 ? cA * 1.1 : cA * .72;
          f = min( .05 - x, min( y + .98, -.46 - y ) ); if ( f > e ) { e = f; g = fract( y * 13. + u.x * 5. ) < .5 ? cB : cD * 2.; } f = min( .16 - x, .036 - abs( y + .47 ) ); if ( f > e ) { e = f; g = h > .6 ? white : cB; } }
        else if ( one ) { e = min( .058 - x, min( y + 1., .36 - y ) ); g = u.x < -.01 ? cB * .55 : h > .6 ? cA : cB; vec2 m = vec2( x, abs( y - .56 ) ); f = min( min( .50 - m.x, .27 - m.y ), ( .68 - m.x - m.y ) * .7 ); if ( f > e ) { e = f; g = abs( m.x - .355 ) < .012 ? cD : m.x > .355 ? ( h > .52 ? white : cA ) : fract( ( u.x + y ) * 3.4 ) < .5 ? ( h > .66 ? white : cA ) : cD * 1.6; } }
        else { e = min( .078 - x, min( y + .95, .78 - y ) ); g = y < -.35 ? ( fract( y * 11. ) < .5 ? cB : cD * 2. ) : abs( fract( y * 3.6 ) - .5 ) < .07 ? cD * 2. : x < .036 ? white : cA; f = min( .022 - abs( x - .05 ), min( y - .77, .96 - y ) ); if ( f > e ) { e = f; g = white; }
          float z = floor( t * 18. ), j = y * 7. + z * 3.; f = .022 - abs( u.x - .20 * ( mix( ih( vec3( floor( j ), z, s + 2. ) ), ih( vec3( floor( j ) + 1., z, s + 2. ) ), fract( j ) ) - .5 ) * 2. ) - step( y, -.2 ) - step( 1.05, y ); if ( f > e && f > 0. ) { e = f + .02; g = white; } }
        if ( e > 0. ) { d = e; c = g; } else d = max( d, e ); }
      ink_( d - gone * ( .06 + .4 * h ), c, .015 ); }
    else if ( kind > 9.5 ) { // a watertight door, in two halves
      vec2 q = vec2( abs( p.x ) - ( 1. - go ) * .95, p.y * 2. - 1. ); if ( q.x < 0. ) discard; float h = vn( vec3( p * vec2( 5., 26. ), 5. ) ), d = min( min( .80 - q.x, .94 - abs( q.y ) ), ( 1.52 - q.x - abs( q.y ) ) * .7 ), e = min( d, q.x + .02 ), r = length( q );
      vec3 c = mix( cD * 1.1, cD * 1.1 + cB * .13, step( .50, h ) ); if ( abs( abs( q.y ) - .12 - q.x * .82 ) < .05 && e > .15 ) c = h > .46 ? cB : cB * .7; if ( d < .15 ) { vec2 g = fract( q * vec2( 5., 5.32 ) ) - .5; c = h > .42 ? cB : cB * .7; if ( length( g ) < .20 ) c = vec3( .012, .008, .016 ); if ( length( g + vec2( .02, -.03 ) ) < .13 ) c = cA; } if ( abs( d - .15 ) < .013 ) c = vec3( .012, .008, .016 );
      if ( q.x < .12 ) c = fract( ( q.y + q.x ) * 4.5 ) < .5 ? white * vec3( 1., .82, .35 ) : cD * .5; if ( abs( q.x - .12 ) < .010 ) c = vec3( .012, .008, .016 );
      float wl = min( abs( r - .30 ) - .045, max( min( q.x, abs( q.y ) ) - .028, r - .30 ) ); if ( r < .37 && wl > .0 && wl < .016 ) c = vec3( .012, .008, .016 ); if ( wl < 0. ) c = h > .5 ? white : cA; if ( r < .09 ) c = white;
      ink_( min( d, q.x + .012 ) - smoothstep( 0., 1., gone ) * ( .2 + 1.1 * vn( vec3( p * vec2( 4., 3. ), 7. ) ) ), c, .018 ); }
    else if ( kind > 8.5 ) { // paint drawn out behind something thrown
      float y = p.y, h = vn( vec3( p.x * 5., y * 3. - t * 4., vS ) ) * .55 + vn( vec3( p.x * 15., y * 5. - t * 7., 4. ) ) * .45, d = .78 * pow( y, .7 ) - abs( p.x ) - ( h - .34 ) * ( 1.5 - y ) - gone * .8; ink_( d, h > .64 ? white : h > .44 ? cA : cB, .07 ); }
    else if ( kind > 7.5 ) { // a feather, thrown like a knife
      float y = p.y, x = p.x - .34 * y * y + .12, ax = abs( x ), h = vn( vec3( x * 3., y * 7., 2. ) ), b = y * 4.6 - ax * 2.6 + ( x > 0. ? .37 : 0. ), row = floor( b ), f = fract( b ), split = step( .42, ih( vec3( row, x > 0. ? 1. : 2., 3. ) ) );
      float wd = .60 * ( 1. - pow( abs( y ), 4. ) ) * smoothstep( -.80, -.25, y ) * ( .86 + .14 * h ) - split * .42 * smoothstep( .70, .98, f ), d = wd - ax; if ( y < 0. ) d = max( d, .06 + .02 * y - ax );
      vec3 c = b * .22 + h * .35 > .72 ? cB : cA; if ( f < .13 && ax > .10 && y > -.7 ) c = cA * vec3( .42, .25, .3 ); if ( ax < .05 ) c = white; ink_( d - gone, c, .05 ); }
    else if ( kind > 6.5 ) { // lightning, rolled into a ball
      float f = floor( t * 20. ), r = length( p ), a = atan( p.y, p.x ) / 6.2832 + .5, u = a * 13., i = floor( u ), s1 = ih( vec3( i, f, 1. ) ), s2 = ih( vec3( mod( i + 1., 13. ), f, 1. ) ), d = .33 + .20 * mix( s1, s2, fract( u ) ) - r, core = d; 
      for ( int j = 0; j < 6; j ++ ) { float s = float( j ), b = 6.2832 * ( ( s + ih( vec3( s, f, 5. ) ) ) / 6. ), q = r * 7. + s * 3.1, zig = ( mix( ih( vec3( floor( q ), s, f ) ), ih( vec3( floor( q ) + 1., s, f ) ), fract( q ) ) - .5 ) * .30 * smoothstep( .2, .6, r ); vec2 v = vec2( cos( b ), sin( b ) ); if ( dot( p, v ) > 0. ) d = max( d, .062 * ( 1.02 - r ) + .010 - abs( dot( p, vec2( -v.y, v.x ) ) - zig ) - step( .99, r ) ); }
      ink_( d - gone * .4, core > .15 ? ( vn( vec3( p * 7. + f * 3.1, 2. ) ) > .64 ? mix( cA, white, .35 ) : white ) : core > .065 ? cA : core > .0 ? cB : d > .028 ? white : cA, .017 ); }
    else { // wings
      vec2 u = vec2( abs( p.x ), p.y * 1.15 - .42 ); float d = -1., e, id = 0., al = 0.;
      for ( int i = 0; i < 9; i ++ ) { float f = float( i ) / 8., a = mix( 1.12, -.62, f ) * ( .35 + .65 * go ) + .1 * sin( t * 9. ) * ( 1. - f ), l = mix( .98, .42, f * f ) * ( .45 + .55 * go ); vec2 v = vec2( cos( a ), sin( a ) ), r = vec2( .05, .05 - f * .13 ); float q = seg( u, r, r + v * l, e ), m = ( .085 * smoothstep( 1.02, .72, e ) + .02 ) * ( .55 + .45 * smoothstep( 0., .3, e ) ) - q; if ( m > .0 || m > d && d < 0. ) { d = m; id = f; al = e; } } // each feather lies over the last
      float h = vn( vec3( u * 24., 3. ) ); ink_( d - gone * ( .03 + .1 * h ), al > .80 + h * .1 ? cB : al > .42 + h * .3 ? cA : cA * .42 + cD, .014 ); }
  }`;

const GHOST_V = /* glsl */ `uniform vec3 shift; uniform float t, wob; varying vec3 vN, vW; varying float vY;
  #include <common>
  #include <skinning_pars_vertex>
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    vec4 w = modelMatrix * vec4( transformed, 1. ); vN = normalize( mat3( modelMatrix ) * objectNormal ); vY = clamp( w.y / 1.8, 0., 1.2 );
    float up = smoothstep( .1, 1., vY ); w.xyz += shift * ( .25 + .75 * up ) + vN * .015 + wob * up * vec3( sin( t * 7. + w.y * 6. ), .4 * sin( t * 5. + w.x * 7. ), cos( t * 6. + w.y * 5. ) ); vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w; }`;
const GHOST_F = /* glsl */ `uniform vec3 col; uniform float k, t; varying vec3 vN, vW; varying float vY; ${NOISE}
  void main() { vec3 n = normalize( vN ), e = normalize( cameraPosition - vW ); float f = 1. - abs( dot( n, e ) ), m = vn( vW * vec3( 9., 5., 9. ) - vec3( 0., t * 2.5, 0. ) );
    float a = ( smoothstep( .45, .62, f ) * .9 + smoothstep( .25, .3, f ) * .22 + .05 ) * smoothstep( .02, .5, vY + ( m - .5 ) * .4 ) * ( .55 + .8 * step( .42, m ) ); gl_FragColor = vec4( col * a * k, 0. ); }`;

const colour = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);

export class Ghost {
  readonly mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: GHOST_V, fragmentShader: GHOST_F, uniforms: { shift: { value: V() }, t: { value: 0 }, wob: { value: 0 }, col: { value: new THREE.Color() }, k: { value: 0 } } });
  constructor(readonly meshes: THREE.SkinnedMesh[]) { for (const m of meshes) { m.material = this.mat; m.visible = false; m.renderOrder = 6; } }
  /** Steps out of whoever it belongs to, by `shift`; `k` is how bright (0 puts it away). */
  set(shift: THREE.Vector3, k: number, wob: number, col: number, t: number) {
    const u = this.mat.uniforms;
    for (const m of this.meshes) m.visible = k > 0.01;
    u.shift.value.copy(shift); u.k.value = k; u.wob.value = wob; u.col.value.setHex(col); u.t.value = t;
  }
  dispose() { for (const m of this.meshes) m.removeFromParent(); this.mat.dispose(); }
}

const FLAMES = 15;
/** Two of everything, one for each fighter. `lay` it every frame it should be seen; what isn't laid is gone. */
export class Spirits {
  readonly group = new THREE.Group();
  private cards = new Map<string, { m: THREE.Mesh; u: Record<string, THREE.IUniform>; used: boolean }>();
  private bells: { g: THREE.Group; mat: THREE.ShaderMaterial; tongue: THREE.Object3D; used: boolean }[] = [];

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), drum = new THREE.CylinderGeometry(1, 1, 1, 56, 1, true).translate(0, 0.5, 0);
    for (const c of Object.keys(KIND) as Card[]) for (const who of Array(MANY[c] ?? 2).keys()) {
      const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, blending: THREE.NoBlending, vertexShader: VERT, fragmentShader: FRAG, uniforms: { kind: { value: KIND[c] }, t: { value: 0 }, k: { value: 0 }, n: { value: 0 }, go: { value: 1 }, from: { value: V() }, cA: { value: new THREE.Color() }, cB: { value: new THREE.Color() }, cD: { value: new THREE.Color() } } });
      const m = c === 'fire' ? new THREE.InstancedMesh(quad, mat, FLAMES) : new THREE.Mesh(c === 'arch' ? drum : quad, mat);
      m.frustumCulled = false; m.visible = false;
      this.group.add(m); this.cards.set(c + who, { m, u: mat.uniforms, used: false });
    }
    // A church bell, turned on a lathe, with its beam and its tongue.
    const side = [[0, 1], [0.13, 0.99], [0.21, 0.94], [0.255, 0.84], [0.285, 0.6], [0.33, 0.36], [0.41, 0.17], [0.5, 0.05], [0.53, 0], [0.47, 0.01], [0.38, 0.14]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), cup = new THREE.LatheGeometry(side, 40).translate(0, -1.08, 0), yoke = new THREE.BoxGeometry(0.62, 0.15, 0.15), ear = new THREE.TorusGeometry(0.085, 0.032, 8, 18).translate(0, -0.06, 0), drop = new THREE.SphereGeometry(0.1, 16, 12).translate(0, -1.02, 0), stem = new THREE.CylinderGeometry(0.022, 0.03, 0.8, 8).translate(0, -0.62, 0);
    for (let i = 0; i < 2; i++) {
      const u = { t: { value: 0 }, k: { value: 0 }, cA: { value: new THREE.Color() }, cB: { value: new THREE.Color() }, cD: { value: new THREE.Color() }, hull: { value: 0 } };
      const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, blending: THREE.NoBlending, uniforms: u,
        vertexShader: 'varying vec3 vN, vW, vP; void main() { vP = position; vec4 w = modelMatrix * vec4( position, 1. ); vN = mat3( modelMatrix ) * normal; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform float t, k; uniform vec3 cA, cB, cD; varying vec3 vN, vW, vP; ${NOISE} ${OUT}
          void main() { vec3 n = normalize( vN ), e = normalize( cameraPosition - vW ); bool in_ = ! gl_FrontFacing; if ( in_ ) n = -n; float h = vn( vec3( atan( vP.z, vP.x ) * 5., vP.y * 3., 2. ) ) * .6 + vn( vP * vec3( 26., 5., 26. ) ) * .4, s = dot( n, normalize( vec3( e.z * .8 + e.x * .4, .75, -e.x * .8 + e.z * .4 ) ) ) + ( h - .5 ) * .5;
            vec3 c = s > .78 ? vec3( 1.9, 1.7, 1.25 ) : s > .30 ? cA : s > -.05 ? cA * vec3( .62, .38, .30 ) : cB * .55; if ( in_ ) c = cB * ( .16 + .25 * step( .5, h ) ); float band = min( abs( vP.y + .79 ), min( abs( vP.y + .27 ), abs( vP.y + .20 ) ) ); if ( ! in_ && band < .012 ) c = cD * .4;
            float edge = in_ ? 1. : dot( n, e ) - .20; c = mix( vec3( .012, .008, .016 ), c, smoothstep( -.03, .03, edge ) ); ink_( k * 1.25 - .02 - vn( vP * 4.2 ) * .7 - vn( vP * 15. ) * .3, c, .03 ); }` });
      const g = new THREE.Group(), tongue = new THREE.Group();
      tongue.add(new THREE.Mesh(drop, mat), new THREE.Mesh(stem, mat));
      g.add(new THREE.Mesh(cup, mat), new THREE.Mesh(yoke, mat), new THREE.Mesh(ear, mat), tongue);
      g.traverse((o) => { o.frustumCulled = false; }); g.visible = false;
      this.group.add(g); this.bells.push({ g, mat, tongue, used: false });
    }
  }

  begin() { for (const c of this.cards.values()) c.used = false; for (const b of this.bells) b.used = false; }
  end() { for (const c of this.cards.values()) c.m.visible = c.used; for (const b of this.bells) b.g.visible = b.used; }

  private tint(u: Record<string, THREE.IUniform>, id: FighterId) { const [a, b, d] = PAINT[id]; u.cA.value.copy(colour(a, 1.35)); u.cB.value.copy(colour(b, 1.35)); u.cD.value.setHex(d); }

  /** `k`: how much of it is there, 0 to 1. `n` and `go`: a count, and how far its last stroke (or a wing's spread) has got. */
  lay(c: Card, who: number, id: FighterId, at: THREE.Vector3, wide: number, tall: number, k: number, t: number, n = 0, go = 1, from?: THREE.Vector3) {
    const x = this.cards.get(c + who)!;
    if (k < 0.02) return;
    x.used = true; this.tint(x.u, id);
    x.u.k.value = Math.min(1, k); x.u.t.value = t; x.u.n.value = n; x.u.go.value = go; if (from) x.u.from.value.copy(from);
    x.m.position.copy(at); x.m.scale.set(wide, tall, c === 'arch' ? wide : 1);
  }

  /** Flames over a patch of floor, or (with `on`) licking off a body. They keep out of the watcher's own eyes. */
  burn(who: number, id: FighterId, at: THREE.Vector3, size: number, tall: number, k: number, t: number, eye: THREE.Vector3, on?: THREE.Vector3[]) {
    const x = this.cards.get('fire' + who)!, m = x.m as THREE.InstancedMesh;
    if (k < 0.02) return;
    x.used = true; this.tint(x.u, id); x.u.k.value = 1; x.u.t.value = t;
    m.position.set(0, 0, 0); m.scale.setScalar(1);
    for (let i = 0; i < FLAMES; i++) {
      const h = (i * 0.618) % 1, g = (i * 0.377 + 0.2) % 1, w = i * 2.4;
      if (on) A.copy(on[i % on.length]).add(M1.set(Math.cos(w) * 0.24, -0.2 + h * 0.16, Math.sin(w) * 0.24)); else { const r = Math.sqrt((i + 0.6) / FLAMES) * size * 0.93; A.set(at.x + Math.cos(w) * r, at.y - 0.02, at.z + Math.sin(w) * r); }
      const near = Math.min(1, Math.max(0, (Math.hypot(A.x - eye.x, A.z - eye.z) - 0.35) / 0.8)), s = k * near * (0.7 + 0.5 * g) * (0.9 + 0.16 * Math.sin(t * 11 + i * 1.9));
      m.setMatrixAt(i, M.compose(A, Q.identity(), M2.set(Math.max(1e-4, tall * 0.42 * s), Math.max(1e-4, tall * s), 1)));
    }
    m.instanceMatrix.needsUpdate = true;
  }

  /** A bell over `at`, swung to `angle` across the view. */
  bell(who: number, id: FighterId, at: THREE.Vector3, size: number, face: number, angle: number, tongue: number, k: number, t: number) {
    const b = this.bells[who];
    if (k < 0.02) return;
    b.used = true; this.tint(b.mat.uniforms, id); b.mat.uniforms.k.value = Math.min(1, k); b.mat.uniforms.t.value = t;
    b.g.position.copy(at); b.g.scale.setScalar(size); b.g.quaternion.setFromAxisAngle(UP, face).multiply(Q.setFromAxisAngle(A.set(0, 0, 1), angle)); b.tongue.rotation.z = tongue;
  }

  dispose() { this.group.removeFromParent(); this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); if (o instanceof THREE.InstancedMesh) o.dispose(); } }); }
}
const M1 = V(), M2 = V();
