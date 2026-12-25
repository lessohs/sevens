// The four pairs of weapons, up close: they're half a metre from the player's eyes, so they get real wear, real
// flames and real edges. Wear is worked out from where a point sits on the weapon, so there are no pictures to load.

import * as THREE from 'three';
import { NOISE } from './ink.ts';
import { HERO, KEY, marked, RIM_PARS, WALL } from './looks.ts';
import type { FighterId } from './roster.ts';

/** What the metal needs to know about whoever's holding it. Two of the same fighter share one, which is fine: they match. */
export const HEAT = { uRim: { value: new THREE.Color() }, uTime: { value: 0 } };
const rims = {} as Record<FighterId, { uRim: { value: THREE.Color }; uPower: { value: number }; uTime: { value: number } }>;
export const rimOf = (id: FighterId) => (rims[id] ??= { uRim: { value: new THREE.Color() }, uPower: { value: 0 }, uTime: HEAT.uTime });

type Part = [THREE.BufferGeometry, number[]?, number[]?];
const A = new THREE.Vector3(), B = new THREE.Vector3(1, 1, 1), Q = new THREE.Quaternion(), M = new THREE.Matrix4();

/** Pieces of one material, joined so they draw together. */
export function join(...parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const [g, at = [0, 0, 0], turn = [0, 0, 0]] of parts) {
    g.applyMatrix4(M.compose(A.fromArray(at), Q.setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2])), B));
    const base = pos.length / 3, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) idx.push(base + i);
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
const rod = (r: number, l: number, r2 = r, n = 16) => new THREE.CylinderGeometry(r2, r, l, n);

/** Turned on a lathe, with flutes cut into it between two heights. */
function turned(pts: [number, number][], flutes = 0, from = 0, to = 0, deep = 0.12): THREE.BufferGeometry {
  // Extra rings, so a curve is a curve and the flutes have somewhere to be.
  const curve = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y))), g = new THREE.LatheGeometry(curve.getPoints(pts.length * 5).map((v) => v.setX(Math.max(0, v.x))), flutes ? flutes * 4 : 28);
  if (flutes) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < from || y > to) continue; const a = Math.atan2(p.getX(i), p.getZ(i)), k = 1 - deep * (0.5 - 0.5 * Math.cos(a * flutes + y * 34)) * Math.min(1, (y - from) * 60, (to - y) * 60); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals();
  }
  return g;
}
/** A block with its edges ground off. */
function block(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 2, 2, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)], inn = c.map((v, k) => Math.sign(v) * (half[k] - r)), out = new THREE.Vector3(...c.map((v) => (Math.abs(v) > 0.9 ? Math.sign(v) : 0)) as [number, number, number]).normalize();
    p.setXYZ(i, inn[0] + out.x * r, inn[1] + out.y * r, inn[2] + out.z * r); n.setXYZ(i, out.x, out.y, out.z);
  }
  return g;
}
/** A curved blade ground to an edge along +z. uv: along it, and from the back (0) over the ridge (.5) to the edge (1). */
function blade(from: number, long: number, wide: number, bend: number): THREE.BufferGeometry {
  const N = 30, pos: number[] = [], uv: number[] = [], idx: number[] = [], thick = 0.0042;
  const at = (t: number, side: number, k: number): number[] => {
    const tip = 1 - Math.max(0, (t - 0.86) / 0.14) ** 2.2, w = wide * (0.86 + 0.26 * t) * Math.max(0.02, tip), z = bend * t * t, back = z - w * 0.5 + wide * 0.62 * (1 - tip);
    return [side * thick * (1 - t * 0.45) * (k === 1 ? 1 : k ? 0 : 0.55) * Math.max(0.15, tip), from + long * t, k === 0 ? Math.min(back, z + w * 0.5) : k === 1 ? back + (z + w * 0.55 - back) * 0.42 : z + w * 0.55];
  };
  for (const [s1, k1, s2, k2] of [[-1, 0, 1, 0], [1, 0, 1, 1], [1, 1, 1, 2], [-1, 2, -1, 1], [-1, 1, -1, 0]] as const) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) { const t = i / N; pos.push(...at(t, s1, k1), ...at(t, s2, k2)); uv.push(t, k1 / 2, t, k2 / 2); }
    for (let i = 0; i < N; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// `O` is where on the weapon this is, `ON` which way it faces there. Each kind sets diffuseColor, `mrR` (roughness), `mrM` (metal) and `mrE` (its own light).
const KIND = {
  brass: `float g = vn( O * 34. ) * .6 + vn( O * 120. ) * .4, s = vn( vec3( O.x * 260., O.y * 18., O.z * 260. ) ); diffuseColor.rgb = mix( vec3( .20, .085, .02 ), vec3( .86, .52, .16 ), smoothstep( .28, .56, g ) ); diffuseColor.rgb *= .85 + .3 * s; mrR = mix( .62, .17, smoothstep( .3, .6, g ) ) + s * .08; mrM = 1.;`,
  wax: `float g = vn( O * 60. ); diffuseColor.rgb = vec3( .86, .77, .60 ) * ( .8 + .25 * g ); mrR = .42; mrM = 0.; mrE = vec3( 1., .36, .08 ) * smoothstep( .270, .335, O.y ) * ( .55 + .1 * sin( uTime * 13. ) );`,
  blade: `float y = vU.y, t = vU.x, w = .70 + .05 * sin( t * 74. ) + .11 * ( vn( vec3( t * 30., 1., 2. ) ) - .5 ), hard = smoothstep( w - .035, w + .03, y ), fold = vn( vec3( t * 9. + vn( vec3( t * 16., y * 9., 1. ) ) * 1.6, y * 13., 4. ) );
    fold *= 34.; float far = smoothstep( .5, 2.4, fwidth( fold ) ); fold = mix( .5 + .5 * sin( fold ), .5, far ); // the pattern melts into plain steel before it can shimmer
    diffuseColor.rgb = mix( mix( vec3( .10, .105, .13 ), vec3( .32, .33, .37 ), fold ), vec3( .72, .74, .80 ), hard ); float s = vn( vec3( t * 5., y * 220., 1. ) ); mrR = mix( .34 + .12 * fold, .13, hard ) + s * .10; mrM = 1.;
    float q = y - .27, f = abs( fract( t * 17. - abs( q ) * 3.2 ) - .5 ), cut = smoothstep( .16, .11, f ) * smoothstep( .19, .15, abs( q ) ) + smoothstep( .018, .010, abs( q ) ); cut = mix( cut, .16, smoothstep( .25, .8, fwidth( t * 17. - abs( q ) * 3.2 ) ) * step( abs( q ), .19 ) ); cut *= smoothstep( .03, .05, t ) * smoothstep( .62, .40, t );
    diffuseColor.rgb *= 1. - cut * .9; mrE = vec3( 3.4, .16, .10 ) * cut * ( .55 + .45 * sin( t * 22. - uTime * 5. ) ) + vec3( .26, .29, .36 ) * smoothstep( .955, .99, y );`,
  silk: `float b = abs( fract( O.y * 62. + sign( O.x ) * O.z * 24. ) - .5 ); diffuseColor.rgb = mix( vec3( .40, .012, .02 ), vec3( .055, .01, .012 ), smoothstep( .32, .46, b ) ); mrR = .55; mrM = 0.;`,
  hammer: `float wear = vn( O * 26. ) * .55 + vn( O * 71. ) * .45, edge = 1. - max( abs( ON.x ), max( abs( ON.y ), abs( ON.z ) ) ), end = smoothstep( .118, .124, abs( O.z ) ), chip = max( end, smoothstep( .50, .56, wear + edge * 1.1 ) );
    float st = step( .5, fract( ( O.y + O.z * .9 ) * 15. ) ) * step( .055, abs( O.z ) ) * step( abs( O.z ), .118 ); vec3 paint = mix( vec3( .52, .022, .014 ), vec3( .75, .40, .02 ), st ); if ( step( .055, abs( O.z ) ) > .5 && st < .5 && end < .5 ) paint = vec3( .018 );
    diffuseColor.rgb = mix( paint * ( .7 + .5 * wear ) * ( 1. - .7 * end ), vec3( .40, .37, .35 ) * ( .5 + .8 * vn( O * 140. ) ), chip ); mrR = mix( .40, .34 + .3 * wear, chip ); float hot = smoothstep( .146, .172, abs( O.z ) ); mrM = chip * ( 1. - hot ); mrR = mix( mrR, .85, hot ); diffuseColor.rgb *= 1. - .86 * hot; float cr = abs( vn( O * 38. ) - .5 ) * 2.; mrE = vec3( 3.6, .62, .07 ) * hot * ( .035 + 1.25 * smoothstep( .15, .02, cr ) + .16 * smoothstep( .4, .9, vn( O * 13. + uTime * .5 ) ) ) * ( .85 + .15 * sin( uTime * 6. ) );`,
  iron: `float g = vn( O * 48. ) * .6 + vn( O * 150. ) * .4; diffuseColor.rgb = mix( vec3( .10, .09, .085 ), vec3( .36, .34, .33 ), smoothstep( .35, .7, g ) ); mrR = .30 + .4 * g; mrM = 1.;`,
  hull: `float a = atan( O.x, O.z ), w = vn( O * 17. ) * .55 + vn( O * 58. ) * .45, rim = max( smoothstep( .185, .22, abs( O.y ) ), smoothstep( .31, .38, abs( a ) ) ), scr = smoothstep( .80, .86, vn( vec3( ( O.x + O.y ) * 9., ( O.x - O.y ) * 170., 3. ) ) ), chip = max( scr, smoothstep( .50, .58, w + rim * .30 ) );
    float st = step( .5, fract( ( O.y + a * .42 ) * 13. ) ), band = step( .105, abs( O.y ) ) * step( abs( O.y ), .175 ); vec3 paint = mix( vec3( .46, .020, .014 ), mix( vec3( .02 ), vec3( .78, .42, .02 ), st ), band ); paint = mix( paint, vec3( .72, .68, .60 ), step( .088, abs( O.y ) ) * step( abs( O.y ), .098 ) );
    diffuseColor.rgb = mix( paint * ( .65 + .5 * w ), mix( vec3( .13, .05, .02 ), vec3( .36, .34, .33 ), smoothstep( .35, .75, vn( O * 95. ) ) ), chip ); mrR = mix( .38, .42 + .3 * w, chip ); mrM = chip * .8;
    float cut = max( smoothstep( .211, .2195, abs( O.y ) + w * .008 ), smoothstep( .366, .379, abs( a ) + w * .012 ) ); mrE = vec3( 3.2, .55, .06 ) * cut * ( .5 + .8 * vn( O * 40. + uTime ) );`,
  rust: `float w = vn( O * 7. ) * .5 + vn( O * 24. ) * .3 + vn( O * 90. ) * .2; diffuseColor.rgb = mix( mix( vec3( .045, .04, .04 ), vec3( .30, .095, .025 ), smoothstep( .36, .56, w ) ), vec3( .52, .24, .08 ), smoothstep( .58, .74, w ) ); float b = smoothstep( .74, .80, vn( O * 46. + 7. ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .55, .52, .45 ), b * .7 ); mrR = .30 + .5 * smoothstep( .35, .7, w ); mrM = .75 * ( 1. - smoothstep( .40, .60, w ) );`,
  hide: `float b = fract( O.y * 27. + atan( O.x, O.z ) * .159 ), e = smoothstep( .10, .02, min( b, 1. - b ) ), g = vn( O * 90. ); diffuseColor.rgb = vec3( .17, .085, .045 ) * ( .6 + .7 * g ) * ( 1. - .8 * e ); mrR = .62 - .15 * g; mrM = 0.;`,
  ash: `float g = vn( vec3( O.x * 130., O.y * 7., O.z * 130. ) ); diffuseColor.rgb = mix( vec3( .14, .075, .035 ), vec3( .34, .20, .10 ), g ); mrR = .58; mrM = 0.;`,
  carbon: `vec2 c = vec2( atan( O.x, O.z ) * 5.1, O.y * 210. ); float k = step( .5, fract( ( floor( c.x * 2. ) + floor( c.y ) ) * .5 ) ); diffuseColor.rgb = mix( vec3( .012 ), vec3( .055, .06, .07 ), k ); mrR = mix( .24, .48, k ); mrM = .3;`,
  core: `float a = atan( O.x, O.z ) * .1592, h = fract( a + O.y * 21. - uTime * 2.6 ), run = pow( .5 + .5 * sin( O.y * 26. - uTime * 15. ), 5. ); diffuseColor.rgb = vec3( .01 ); mrR = .3; mrM = 0.; mrE = vec3( .10, .80, 1.6 ) * ( .9 + 3.2 * smoothstep( .32, .5, h ) * smoothstep( .72, .5, h ) + 5. * run );`,
} as const;
type Kind = keyof typeof KIND;
const mats = new Map<string, THREE.MeshStandardMaterial>();
/** One material per kind of stuff and fighter, kept for good. */
export function stuff(kind: Kind, id: FighterId): THREE.MeshStandardMaterial {
  const key = kind + id;
  let m = mats.get(key);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ envMapIntensity: 1.7 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, rimOf(id), { uWall: WALL, uKey: KEY });
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vO, vON; varying vec2 vU;\nvoid main() { vO = position; vON = normal; vU = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `${RIM_PARS}uniform float uTime; varying vec3 vO, vON; varying vec2 vU; ${NOISE}\nvoid main() { vec3 O = vO, ON = normalize( vON ), mrE = vec3( 0. ); float mrR = .5, mrM = 0.;`)
      .replace('#include <map_fragment>', `{ ${KIND[kind]} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( mrR, .06, 1. );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mrM;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += mrE;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${HERO(kind === 'blade' ? '.42' : '1.')}`);
  };
  m.customProgramCacheKey = () => 'mr-forge-' + kind;
  marked(m);
  mats.set(key, m);
  return m;
}
const piece = (kind: Kind, id: FighterId, ...parts: Part[]) => { const m = new THREE.Mesh(join(...parts), stuff(kind, id)); m.castShadow = true; return m; };

/** Things that hang in the air off a weapon: they know how it's moving, and trail behind it. */
export interface Loose { sway: THREE.Vector3; seed: number }
const loose = (vs: string, fs: string, o: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({
  uniforms: { uTime: HEAT.uTime, sway: { value: new THREE.Vector3() }, seed: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...o,
  vertexShader: `uniform vec3 sway; uniform float uTime, seed; varying vec2 vP; varying float vL; void main() { vP = position.xy; vL = 1.; vec3 at = modelMatrix[3].xyz, p; float big = length( modelMatrix[1].xyz ); ${vs} gl_Position = projectionMatrix * viewMatrix * vec4( p, 1. ); }`,
  fragmentShader: `uniform float uTime, seed; varying vec2 vP; varying float vL; ${NOISE}\nvoid main() { ${fs} }`,
});
// A candle flame stands up whichever way the candle's held, and lies back when it's swung.
const FLAME = loose(
  `float y = position.y, lag = length( sway ); vec3 up = normalize( vec3( 0., 1., 0. ) - sway * y * .9 ); vec3 side = normalize( cross( cameraPosition - at, up ) ); float h = ( .185 + .07 * min( lag, 1.6 ) ) * mix( .5, 1., smoothstep( .35, 1.3, distance( cameraPosition, at ) ) );
   p = at + ( up * ( y * h - .012 ) + side * ( position.x * ( .030 + .20 * h ) * .92 + sin( uTime * 9. + y * 5. + seed * 6. ) * .010 * y * y ) ) * big;`,
  `float x = vP.x, y = vP.y, n = vn( vec3( x * 1.6 + seed * 9., y * 2.6 - uTime * 3.4, seed + uTime * .4 ) ), m = vn( vec3( x * 4. + seed * 5., y * 6. - uTime * 6.8, uTime ) );
   x += ( n - .5 ) * y * 1.15; float w = .62 * pow( max( y, .0 ), .42 ) * pow( max( 0., 1. - y ), .85 ) * ( 1.06 + .34 * ( m - .5 ) ), d = w - abs( x );
   float body = smoothstep( 0., .13, d ), core = smoothstep( .10, .34, d ) * smoothstep( .92, .35, y ), root = smoothstep( .22, .0, y );
   vec3 c = mix( vec3( 3.4, .62, .05 ), vec3( 6., 2.5, .42 ), smoothstep( .02, .22, d ) ); c = mix( c, vec3( 9., 6.4, 2.6 ), core ); c = mix( c, vec3( .10, .32, 1.7 ), root * .8 );
   float halo = exp( - ( vP.x * vP.x * 2.6 + ( y - .38 ) * ( y - .38 ) * 5.5 ) * 1.5 ) * smoothstep( 1., .55, abs( vP.x ) ) * smoothstep( 0., .2, y ) * smoothstep( 1., .7, y );
   gl_FragColor = vec4( c * body + vec3( .9, .30, .05 ) * halo * .28, body * .62 * ( 1. - root * .6 ) );`);
// Lightning crawling round the end of a baton.
const ARC = loose(
  `vec3 up = normalize( ( modelMatrix * vec4( 0., 1., 0., 0. ) ).xyz ), side = normalize( cross( cameraPosition - at, up ) ); p = at + ( up * position.y * .46 + side * position.x * .10 - sway * position.y * .05 ) * big;`,
  `float y = vP.y, tick = floor( uTime * 24. ) + seed * 40., v = 0.; for ( int i = 0; i < 3; i ++ ) { float k = float( i ), s = tick * 1.7 + k * 13.; if ( ih( vec3( s, k, 3. ) ) < .34 ) continue;
     float x = ( vn( vec3( y * 5., s, k ) ) - .5 ) * 1.5 + ( vn( vec3( y * 19., s, k + 5. ) ) - .5 ) * .6, d = abs( vP.x - x * smoothstep( 0., .1, y ) ); float lit = smoothstep( ih( vec3( s, 1., 1. ) ) * .5 - .1, ih( vec3( s, 1., 1. ) ) * .5, y ) * smoothstep( 1., .86, y ); v += ( smoothstep( .055, .0, d ) * 3.4 + .05 / ( .05 + d ) * .55 * smoothstep( 1., .5, abs( vP.x ) ) ) * lit; }
   v *= smoothstep( 1., .8, abs( vP.x ) ); gl_FragColor = vec4( vec3( .35, 1.5, 3.2 ) * v + vec3( .8 ) * max( 0., v - 2.6 ), 0. );`);
// A strip of silk off the pommel.
const SILK = loose(
  `float t = position.y; vec3 fall = normalize( vec3( 0., -1., 0. ) - sway * .75 ); vec3 side = normalize( cross( cameraPosition - at, fall ) + vec3( .001 ) ), away = normalize( cross( fall, side ) ); float w = uTime * 5.5 + seed * 7. - t * 6.; float wave = t * ( .030 + .035 * min( 1.5, length( sway ) ) );
   p = at + ( fall * t * .30 + side * ( sin( w ) * wave + position.x * .013 * ( 1. - .3 * t ) * ( .45 + .55 * abs( cos( w * .5 + t * 2. ) ) ) ) + away * cos( w * 1.3 ) * wave ) * big; vL = .42 + .58 * abs( cos( w * .5 + t * 2.4 ) );`,
  `float e = smoothstep( 1., .82, abs( vP.x ) ) , gold = smoothstep( .60, .66, abs( vP.x ) ) * .8 + smoothstep( .90, .92, vP.y ); if ( vP.y > .97 - .05 * abs( vP.x ) ) discard; vec3 c = mix( vec3( .62, .012, .03 ), vec3( .80, .42, .05 ), min( 1., gold ) ); gl_FragColor = vec4( c * vL * ( .55 + .45 * e ), 1. );`,
  { transparent: false, depthWrite: true, blending: THREE.NoBlending });
// A ball of lightning: a white heart, and threads of it feeling their way outwards.
export const ORB = loose(
  `p = at + ( vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x ) * position.x + vec3( viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y ) * position.y ) * .40 * big;`,
  `float r = length( vP ), a = atan( vP.y, vP.x ), tick = floor( uTime * 18. ), v = 0.; vec2 u = vP / max( r, 1e-3 ); if ( r > 1. ) discard;
   for ( int i = 0; i < 9; i ++ ) { float k = float( i ), b = ( k + ih( vec3( k, floor( uTime * 6. + k * .37 ), 2. ) ) ) * .698, reach = .45 + .55 * ih( vec3( k, tick, 5. ) ), bend = ( vn( vec3( r * 6., tick * 1.3, k ) ) - .5 ) * 1.5 * r, d = abs( mod( a - b - bend + 9.42478, 6.28319 ) - 3.14159 ) * r; v += ( smoothstep( .030, .0, d ) * 2.6 + .012 / ( .015 + d ) * .5 ) * smoothstep( reach, reach * .7, r ) * smoothstep( .08, .2, r ); }
   float skin = vn( vec3( u * 3., uTime * 5. ) ), core = smoothstep( .30 + .05 * skin, .12, r ), halo = exp( -r * 4.2 ) * smoothstep( 1., .6, r );
   gl_FragColor = vec4( vec3( .30, 1.35, 3.1 ) * ( v + halo * 2.6 ) + vec3( 5., 7.5, 9. ) * core * ( .8 + .4 * skin ), core * .6 );`);
const strip = (n: number) => new THREE.PlaneGeometry(2, 1, 1, n).translate(0, 0.5, 0);
function hung(mat: THREE.ShaderMaterial, y: number, l: Loose, seed: number, n = 1, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(strip(n), mat);
  m.position.set(0, y, z); m.frustumCulled = false;
  if (mat.transparent) m.renderOrder = 6;
  m.onBeforeRender = () => { mat.uniforms.sway.value.copy(l.sway); mat.uniforms.seed.value = seed; mat.uniformsNeedUpdate = true; };
  return m;
}

/** A candle that's been burning a while: a lip melted down on one side, and runs down the outside. */
function candle(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.0155, 0.0175, 0.075, 26, 9), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i)), y = p.getY(i) / 0.075 + 0.5, r = Math.hypot(p.getX(i), p.getZ(i));
    if (r < 0.003) { p.setY(i, p.getY(i) - (y > 0.5 ? 0.007 : 0)); continue; }
    const run = Math.max(0, Math.sin(a * 3 + 1) * 0.6 + Math.sin(a * 5) * 0.5) * (0.35 + 0.65 * y), k = 1 + run * 0.26 + (y < 0.2 ? (0.2 - y) * 2.4 : 0);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) + (y > 0.9 ? Math.sin(a + 0.6) * 0.007 : 0), p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/** One hand's weapon, standing up from the fist: +y is the thumb's side, +z is where the knuckles point. */
export const FORGE: Record<FighterId, (left: boolean, l: Loose) => THREE.Object3D[]> = {
  cormac: (left, l) => {
    const cross: Part[] = [];
    for (const a of [0, 1, 2, 3]) { const s = Math.sin(a * 1.571), c = Math.cos(a * 1.571); cross.push([block(0.0055, 0.024, 0.005, 0.0012), [s * 0.0285, 0.119, c * 0.0285], [0, a * 1.571, 0]], [block(0.016, 0.0055, 0.005, 0.0012), [s * 0.0285, 0.122, c * 0.0285], [0, a * 1.571, 0]]); }
    const claws: Part[] = [];
    for (let a = 0; a < 8; a++) claws.push([new THREE.ConeGeometry(0.005, 0.022, 6), [Math.sin(a * 0.785) * 0.0425, 0.262, Math.cos(a * 0.785) * 0.0425], [Math.cos(a * 0.785) * 0.35, 0, -Math.sin(a * 0.785) * 0.35]]);
    return [
      piece('brass', 'cormac', [turned([[0, -0.186], [0.03, -0.184], [0.05, -0.176], [0.052, -0.166], [0.036, -0.156], [0.026, -0.14], [0.03, -0.128], [0.02, -0.112], [0.0165, -0.09], [0.0155, 0.06], [0.021, 0.078], [0.03, 0.088], [0.0255, 0.104], [0.0265, 0.134], [0.031, 0.15], [0.02, 0.162], [0.0145, 0.176], [0.0165, 0.2], [0.0145, 0.216], [0.022, 0.23], [0.042, 0.246], [0.045, 0.254], [0.03, 0.258], [0.0, 0.258]], 9, -0.112, 0.074, 0.13)], ...cross, ...claws, [new THREE.TorusGeometry(0.0445, 0.0032, 8, 30), [0, 0.253, 0], [Math.PI / 2, 0, 0]], [new THREE.TorusGeometry(0.0515, 0.0035, 8, 30), [0, -0.171, 0], [Math.PI / 2, 0, 0]]),
      piece('wax', 'cormac', [candle(), [0, 0.292, 0]], [rod(0.0014, 0.014, 0.001, 6), [0, 0.33, 0]]),
      hung(FLAME, 0.333, l, left ? 0.2 : 0.7),
    ];
  },
  nightjar: (left, l) => [
    piece('blade', 'nightjar', [blade(0.078, 0.53, 0.046, -0.085)]),
    piece('silk', 'nightjar', [turned([[0, -0.108], [0.0125, -0.107], [0.0145, -0.07], [0.0128, -0.02], [0.0142, 0.04], [0.0125, 0.058], [0, 0.058]])]),
    piece('brass', 'nightjar', [turned([[0, 0.056], [0.03, 0.057], [0.036, 0.062], [0.034, 0.069], [0.018, 0.073], [0, 0.073]], 8, 0.055, 0.074, 0.2)], [block(0.0115, 0.02, 0.036, 0.002), [0, 0.082, -0.001]], [turned([[0, -0.152], [0.006, -0.15], [0.016, -0.136], [0.0175, -0.122], [0.0145, -0.106], [0, -0.105]], 7, -0.15, -0.106, 0.16)], [new THREE.TorusGeometry(0.0085, 0.0022, 6, 14), [0, -0.158, 0], [0, Math.PI / 2, 0]]),
    hung(SILK, -0.16, l, left ? 0.1 : 0.6, 12), hung(SILK, -0.16, l, left ? 0.4 : 0.9, 12, 0.004),
  ],
  anvil: () => {
    const nuts: Part[] = [];
    for (const x of [-1, 1]) for (const z of [-0.038, 0.038]) for (const y of [-0.055, 0.055]) nuts.push([rod(0.0105, 0.012, 0.009, 6), [x * 0.077, 0.61 + y, z], [0, 0, Math.PI / 2]]);
    const at = (g: THREE.BufferGeometry, z = 0): Part => [g, [0, 0, z]], head = join(at(block(0.142, 0.156, 0.25, 0.012)), at(block(0.165, 0.18, 0.052, 0.011), 0.145), at(block(0.165, 0.18, 0.052, 0.011), -0.145));
    const h = new THREE.Mesh(head, stuff('hammer', 'anvil')); // its paint is measured from the middle of the head
    h.position.y = 0.61; h.castShadow = true;
    return [
      h,
      piece('ash', 'anvil', [rod(0.0185, 0.66, 0.0165), [0, 0.24, 0]]),
      piece('hide', 'anvil', [rod(0.0215, 0.34, 0.0205), [0, -0.03, 0]]),
      piece('iron', 'anvil', ...nuts, [block(0.152, 0.03, 0.05, 0.005), [0, 0.61, 0]], [turned([[0, 0.47], [0.026, 0.471], [0.03, 0.49], [0.042, 0.525], [0.044, 0.535], [0, 0.536]])], [block(0.05, 0.022, 0.07, 0.005), [0, 0.695, 0]], [turned([[0, -0.235], [0.02, -0.234], [0.029, -0.22], [0.027, -0.2], [0.021, -0.192], [0, -0.191]])], [new THREE.TorusGeometry(0.018, 0.005, 8, 18), [0, -0.248, 0], [0, 0, 0]]),
    ];
  },
  blackout: (left, l) => {
    const rails: Part[] = [], rings: Part[] = [], teeth: Part[] = [];
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; rails.push([block(0.0052, 0.36, 0.0068, 0.0014), [Math.sin(a) * 0.0175, 0.27, Math.cos(a) * 0.0175], [0, a, 0]]); }
    for (const y of [0.1, 0.19, 0.28, 0.37, 0.445]) rings.push([turned([[0.0165, y - 0.007], [0.0225, y - 0.005], [0.0225, y + 0.005], [0.0165, y + 0.007]])]);
    for (const a of [0, 2.094, 4.189]) teeth.push([new THREE.ConeGeometry(0.0055, 0.052, 5), [Math.sin(a) * 0.014, 0.482, Math.cos(a) * 0.014], [Math.cos(a) * 0.16, 0, -Math.sin(a) * 0.16]]);
    return [
      piece('carbon', 'blackout', [rod(0.0185, 0.2, 0.0175, 20), [0, -0.012, 0]], [turned([[0.012, 0.082], [0.03, 0.088], [0.032, 0.096], [0.022, 0.106], [0.012, 0.107]])], [turned([[0, -0.142], [0.018, -0.14], [0.0235, -0.128], [0.022, -0.11], [0, -0.108]])]),
      piece('iron', 'blackout', ...rails, ...rings, ...teeth),
      piece('core', 'blackout', [rod(0.0125, 0.38, 0.0115, 14), [0, 0.265, 0]], [new THREE.TorusGeometry(0.0205, 0.0022, 6, 22), [0, -0.09, 0], [Math.PI / 2, 0, 0]], [new THREE.TorusGeometry(0.0205, 0.0022, 6, 22), [0, 0.066, 0], [Math.PI / 2, 0, 0]]),
      hung(ARC, 0.12, l, left ? 0.15 : 0.62),
    ];
  },
};
/** Which hands hold one, and how far up it the business end is. */
export const HANDS: Record<FighterId, string> = { cormac: 'lr', nightjar: 'lr', anvil: 'r', blackout: 'lr' };
export const TIP: Record<FighterId, number> = { cormac: 0.36, nightjar: 0.52, anvil: 0.61, blackout: 0.48 };
