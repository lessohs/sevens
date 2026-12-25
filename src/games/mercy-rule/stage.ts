// The Drydock: a cage bolted to a steel platform under the bow of a rusting ship. The model, its surfaces and its
// baked light come from art/stage.py; the fence, crowd, rain, fire, beams and the wet floor's mirror are made here.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LIVE, Live } from './live.ts';
import type { Quality } from './quality.ts';
import { retry } from './retry.ts';
import { FIRES, KEYS, LIGHT_RANGE } from './stagedata.ts';

const files = import.meta.glob<string>('./assets/stage/*', { query: '?url', import: 'default', eager: true });
const url = (n: string) => files[`./assets/stage/${n}`];

/** Metres one copy of each texture covers (0: painted to fit, no repeat). */
const TILE: Record<string, number> = { floor: 0, hull: 0, concrete: 4, wetcon: 6, rust: 3, corr: 3, contr: 3, contb: 3, conto: 3, deck: 1.3, wood: 1.3, pipe: 0.9, steel: 0.9, padr: 0.9, padk: 0.9, dark: 1, yellow: 2.5, drum: 1.8, bulb: 4, hullw: 4 };
const GLOW: Record<string, [number, number]> = { lamp: [0xfff0d8, 9], lampo: [0xff9a3c, 14], led: [0x9fdcff, 3.2] };
const NOISE = /* glsl */ `
  float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
  float fbm( vec2 p ) { float a = .5, s = 0.; for ( int i = 0; i < 4; i ++ ) { s += a * vn( p ); p = p * 2.03 + 17.1; a *= .5; } return s; }`;

export interface Stage {
  scene: THREE.Scene;
  /** Everything that changes with time: call every frame with seconds, and where the camera is. */
  update(t: number, dt: number, cam: THREE.PerspectiveCamera): void;
  /** Draws the floor's mirror image. Call before the main picture. True if it did (and so has already done the shadows). */
  mirror(r: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, hide: THREE.Object3D[]): boolean;
  /** Something hit the fence here, this hard. */
  rattle(x: number, y: number, z: number, power: number): void;
  /** The light strips round the walls. */
  live: Live;
  /** How worked up the crowd is, 0 to 1. */
  hype: { value: number };
  /** Dims every lamp (1 is normal): for supers and blackouts. */
  setLight(k: number): void;
  setQuality(q: Quality): void;
  lights: THREE.SpotLight[];
  dispose(): void;
}

export async function loadStage(renderer: THREE.WebGLRenderer, q: Quality): Promise<Stage> {
  const scene = new THREE.Scene();
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => (trash.push(x), x);
  const images = new THREE.TextureLoader();
  const tex = async (n: string, srgb = false, repeat = 0) => {
    const u = url(n);
    if (!u) return null;
    const t = keep(await retry(() => images.loadAsync(u)));
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = q.aniso;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / repeat, 1 / repeat); }
    return t;
  };
  const time = { value: 0 }, lightK = { value: 1 }, hype = { value: 0.25 };
  const oct = Array.from({ length: 8 }, (_, k) => new THREE.Vector3(Math.cos(((22.5 + 45 * k) * Math.PI) / 180) * 5, 0, Math.sin(((22.5 + 45 * k) * Math.PI) / 180) * 5));
  const live = keep(new Live(oct));

  const [gltf, lmNear, lmFar, crowdTex] = await Promise.all([retry(() => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url('stage.glb'))), tex('lm_near.webp', true), tex('lm_far.webp', true), tex('crowd.webp', true)]);
  for (const t of [lmNear!, lmFar!]) t.channel = 1;
  crowdTex!.flipY = false;

  // ---- surfaces
  const names = new Set<string>();
  gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh) names.add((o.material as THREE.Material).name); });
  const maps: Record<string, (THREE.Texture | null)[]> = {};
  await Promise.all([...names].filter((n) => n in TILE).map(async (n) => { maps[n] = await Promise.all([tex(`${n}_c.webp`, true, TILE[n]), tex(`${n}_n.webp`, false, TILE[n]), tex(`${n}_m.webp`, false, TILE[n])]); }));
  const mirrorTex = { value: null as THREE.Texture | null }, mirrorMat = { value: new THREE.Matrix4() }, mirrorOn = { value: 0 };
  const flat: THREE.Mesh[] = [];
  let floor!: THREE.Mesh;
  const glows: THREE.MeshBasicMaterial[] = [];
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const n = (o.material as THREE.Material).name, near = o.name.startsWith('near');
    keep(o.geometry);
    if (n in GLOW) {
      const m = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(GLOW[n][0]).multiplyScalar(GLOW[n][1]), fog: false }));
      m.userData.base = m.color.clone();
      glows.push(m);
      o.material = m;
      return;
    }
    const [c, nm, mm] = maps[n];
    const m = keep(new THREE.MeshStandardMaterial({ map: c, normalMap: nm, roughnessMap: mm, metalnessMap: mm, roughness: 1, metalness: 1, lightMap: near ? lmNear : lmFar, lightMapIntensity: LIGHT_RANGE * Math.PI, envMapIntensity: near ? 0.8 : 0.45, side: n === 'drum' || n === 'corr' ? THREE.DoubleSide : THREE.FrontSide }));
    if (n === 'floor' || n === 'wetcon' || n === 'deck') wet(m, n === 'floor');
    o.material = m;
    o.receiveShadow = near;
    // Only the cage itself throws live shadows; everything else's are baked in.
    o.castShadow = near && (n === 'pipe' || n === 'padr' || n === 'padk');
    if (n === 'floor') floor = o; else flat.push(o);
  });
  scene.add(gltf.scene);

  /** Rain on it: rings spreading in the puddles, and (on the cage floor) a real reflection. */
  function wet(m: THREE.MeshStandardMaterial, mirror: boolean) {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime: time, uMirror: mirrorTex, uMirrorMat: mirrorMat, uMirrorOn: mirrorOn }, mirror ? live.uniforms : {});
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n varying vec3 vWp; varying vec4 vMir; uniform mat4 uMirrorMat; ${mirror ? `varying vec3 vLive; ${LIVE}` : ''}`).replace('#include <project_vertex>', '#include <project_vertex>\n vWp = ( modelMatrix * vec4( transformed, 1. ) ).xyz; vMir = uMirrorMat * vec4( vWp, 1. );' + (mirror ? ' vLive = live( vWp.xz * ( 1. + .4 * step( dot( vWp.xz, vWp.xz ), .01 ) ) + vec2( 1e-4 ) );' : ''));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          ${mirror ? 'varying vec3 vLive;' : ''} varying vec3 vWp; varying vec4 vMir; uniform sampler2D uMirror; uniform float uTime, uMirrorOn; ${NOISE}
          vec2 ring( vec2 p, float t ) { vec2 i = floor( p ), f = fract( p ) - .5; float r = h21( i ); float a = fract( t * ( .7 + r * .6 ) + r * 7. ); vec2 o = ( vec2( h21( i + 3.1 ), h21( i + 7.7 ) ) - .5 ) * .5; vec2 d = f - o; float l = length( d ), w = sin( ( l - a * .42 ) * 70. ) * smoothstep( .05, .0, abs( l - a * .42 ) ) * ( 1. - a ); return d / max( l, .001 ) * w; }
          float mrWet = 0.;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          mrWet = texture2D( roughnessMap, vRoughnessMapUv ).r;
          vec2 rp = ring( vWp.xz * 5.5, uTime ) + ring( vWp.xz * 7.3 + 4.7, uTime * 1.1 + .4 );
          float near = smoothstep( 6., 1.5, length( vViewPosition ) );
          normal = normalize( normal + ( viewMatrix * vec4( rp.x, 0., rp.y, 0. ) ).xyz * .22 * ( .15 + mrWet ) * near );`)
        .replace('#include <opaque_fragment>', `${mirror ? `
          if ( uMirrorOn > .5 ) {
            vec3 wn = inverseTransformDirection( normal, viewMatrix );
            float rg = roughnessFactor, ndv = saturate( dot( normal, normalize( vViewPosition ) ) );
            vec2 mu = vMir.xy / vMir.w + wn.xz * vec2( .10, .16 ) * ( .4 + rg );
            float lod = rg * 9.; vec3 mr = textureLod( uMirror, mu, lod ).rgb * .5 + textureLod( uMirror, mu + vec2( 0., -.012 * rg * 4. ), lod + .6 ).rgb * .5;
            float fr = ( .05 + .95 * pow( 1. - ndv, 5. ) ) * ( 1. - rg * .55 ); float metal = metalnessFactor * ( 1. - rg );
            vec3 tint = mix( vec3( 1. ), diffuseColor.rgb * 1.6, metalnessFactor * ( 1. - mrWet ) );
            outgoingLight = mix( outgoingLight, mr * tint, saturate( max( fr, mrWet * ( .22 + .78 * pow( 1. - ndv, 3. ) ) ) + metal * .22 ) );
          }
          // The strips light the floor in front of them.
          vec2 lq = abs( vWp.xz ); float le = 4.62 - max( max( lq.x, lq.y ), ( lq.x + lq.y ) * .7071 );
          outgoingLight += vLive * ( diffuseColor.rgb * ( 2.2 * exp( - le * 1.5 ) + .42 * exp( - le * .45 ) ) + mrWet * .05 * exp( - le * .8 ) );` : ''}
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `mr-wet-${mirror}`;
  }

  // ---- chain-link: drawn as maths, so the wires stay clean at any distance
  const hits = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, -99)), power = [0, 0, 0, 0];
  let hitN = 0;
  const link = keep(new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.85, roughness: 0.42, transparent: true, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1 }));
  link.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: time, uHits: { value: hits }, uPow: { value: power } }, live.uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n varying vec2 vL; varying vec3 vLive; uniform float uTime; uniform vec4 uHits[4]; uniform float uPow[4]; ${LIVE}`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vL = uv; vLive = live( ( modelMatrix * vec4( position, 1. ) ).xz ) * ( exp( - uv.y * 3.2 ) + exp( ( uv.y - 2.43 ) * 4. ) ); float edge = smoothstep( 0., .5, uv.y ) * smoothstep( 2.43, 1.9, uv.y );
      for ( int i = 0; i < 4; i ++ ) { float a = uTime - uHits[i].w, d = distance( ( modelMatrix * vec4( position, 1. ) ).xyz, uHits[i].xyz ); transformed += normal * edge * uPow[i] * exp( -a * 3.2 ) * ( exp( -d * 1.3 ) * .10 * cos( a * 34. ) + .016 * sin( d * 7. - a * 40. ) ); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec2 vL; varying vec3 vLive;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vLive * .5;').replace('#include <map_fragment>', `
      vec2 q = vec2( vL.x + vL.y, vL.x - vL.y ) / .078; vec2 fw = fwidth( q ); vec2 e = fract( q + .5 ) - .5; float w = .052;
      vec2 cov = clamp( ( w - abs( e ) ) / max( fw, 1e-4 ) + .5, 0., 1. ); vec2 av = vec2( w * 2. ); cov = mix( cov, av, smoothstep( .16, .5, fw ) );
      vec2 prof = clamp( e / w, -1., 1. ); float over = step( .5, fract( ( floor( q.x + .5 ) + floor( q.y + .5 ) ) * .5 ) );
      diffuseColor.a = max( cov.x, cov.y ); diffuseColor.rgb *= .75 + .25 * over; vec2 bend = ( cov.x > cov.y ) ? vec2( prof.x, prof.x ) : vec2( prof.y, -prof.y ); float far = smoothstep( .05, .22, max( fw.x, fw.y ) ); bend *= 1. - far; diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * .8, far );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( roughnessFactor, .75, far );')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n vec3 lt = normalize( dFdx( - vViewPosition ) * dFdy( vL ).y - dFdy( - vViewPosition ) * dFdx( vL ).y ), lb = normalize( cross( normal, lt ) ); normal = normalize( normal + ( lt * bend.x + lb * bend.y ) * .85 );');
  };
  const fence = new THREE.Group();
  for (let k = 0; k < 8; k++) {
    const a = oct[k], b = oct[(k + 1) % 8], w = a.distanceTo(b), g = keep(new THREE.PlaneGeometry(w, 2.43, 22, 12)), uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * 2.43);
    const m = new THREE.Mesh(g, link);
    m.position.addVectors(a, b).multiplyScalar(0.5).setY(1.285);
    m.lookAt(0, 1.285, 0);
    m.renderOrder = 4;
    fence.add(m);
  }
  scene.add(fence, live.mesh);

  // ---- the lamps that cast live shadows
  const lights = KEYS.map((k) => {
    const l = new THREE.SpotLight(new THREE.Color(...(k.c as [number, number, number])), k.i, 0, (k.a * Math.PI) / 180, 0.6, 2);
    l.position.fromArray(k.p);
    l.target.position.fromArray(k.t);
    l.castShadow = !!k.s;
    l.shadow.mapSize.setScalar(q.shadow);
    l.shadow.camera.near = 2; l.shadow.camera.far = 13;
    l.shadow.bias = -0.00025; l.shadow.normalBias = 0.014; l.shadow.radius = 2.2; l.shadow.intensity = 0.72;
    l.userData.i = k.i;
    scene.add(l, l.target);
    return l;
  });

  // ---- sky: low cloud lit orange by the city, and its lights along the horizon
  const skyM = keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uTime: time },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = ( projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1. ) ).xyww; }',
    fragmentShader: `varying vec3 vD; uniform float uTime; ${NOISE}
      void main() { vec3 d = normalize( vD ); float h = d.y; vec2 p = d.xz / max( .10, h + .22 ); float c = fbm( p * 1.3 + uTime * .006 ), c2 = fbm( p * 3.1 - uTime * .010 + c );
        float glow = exp( - max( h, 0. ) * 4.2 ) * ( .6 + .4 * dot( normalize( d.xz + 1e-4 ), normalize( vec2( .6, -.8 ) ) ) );
        vec3 col = mix( vec3( .006, .010, .020 ), vec3( .030, .036, .052 ), smoothstep( .3, .75, c * .7 + c2 * .3 ) ); col += vec3( .40, .17, .055 ) * glow * ( .18 + .75 * smoothstep( .28, .8, c * .6 + c2 * .4 ) );
        float az = atan( d.z, d.x ) * 90.; float tower = step( h, .05 + .10 * h21( vec2( floor( az * .35 ), 3. ) ) ); vec2 w = vec2( az * 3.2, h * 240. ); float lit = step( .80, h21( floor( w ) ) ) * step( .3, fract( w.x ) ) * step( .35, fract( w.y ) );
        col = mix( col, vec3( .010, .011, .015 ), tower * step( -.05, h ) ); col += tower * lit * step( 0., h ) * mix( vec3( 1., .62, .28 ), vec3( .7, .85, 1. ), h21( floor( w ) + 9. ) ) * .55; gl_FragColor = vec4( col, 1. ); }`,
  }));
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(150, 40, 24)), skyM);
  sky.renderOrder = -5; sky.frustumCulled = false;
  scene.add(sky);
  scene.fog = new THREE.FogExp2(0x11151b, 0.0125);

  // ---- the crowd: photographed people on cards that always face you
  const seats: number[][] = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) for (let z = -17; z < 20; z += 0.66) if (rnd() < 0.9 - i * 0.045 - Math.max(0, -z - 6) * 0.03) seats.push([sx * (12.55 + i * 1.2 + rnd() * 0.3), -0.35 + i * 0.95, z + rnd() * 0.3, 0.75 - i * 0.05]);
  [[13.3, 0.44], [15.5, 2.44], [17.7, 4.44]].forEach(([z, y], i) => { for (let x = -8.6; x < 8.7; x += 0.6) if (rnd() < 0.93) seats.push([x + rnd() * 0.25, y, z + rnd() * 0.5, 0.85 - i * 0.1]); });
  for (let a = 0; a < Math.PI * 2; a += 0.075) { const r = 8.3 + rnd() * 2.6, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) < 10.8 && z > -7.5 && !(z > 5.5 && Math.abs(x) < 1.6) && FIRES.every(([fx, , fz]) => Math.hypot(fx - x, fz - z) > 1.2)) seats.push([x, -1.3, z, 1]); }
  const cg = keep(new THREE.InstancedBufferGeometry());
  cg.setAttribute('position', new THREE.Float32BufferAttribute([-0.63, 0, 0, 0.63, 0, 0, 0.63, 2.42, 0, -0.63, 2.42, 0], 3));
  cg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  cg.setIndex([0, 1, 2, 0, 2, 3]);
  cg.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(seats.flat()), 4));
  cg.setAttribute('who', new THREE.InstancedBufferAttribute(new Float32Array(seats.flatMap(() => [Math.floor(rnd() * 12), rnd()])), 2));
  cg.instanceCount = seats.length;
  const cm = keep(new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: time, uMap: { value: crowdTex }, uHype: hype, uK: lightK, uFog: { value: new THREE.Color(0x11151b) } },
    vertexShader: `attribute vec4 seat; attribute vec2 who; uniform float uTime, uHype; varying vec2 vUv; varying vec3 vC; varying float vF; ${NOISE}
      void main() { float ph = who.y * 40.; float beat = floor( uTime * ( .5 + .5 * who.y + uHype * 1.2 ) + ph ), r = h21( vec2( beat, who.y * 91. ) ); float pose = r < uHype * 1.1 ? ( r < uHype * .55 ? 1. : 2. ) : ( who.y > .86 ? 3. : who.y > .5 && uHype > .3 ? 4. : 0. );
        float j = abs( sin( uTime * ( 5. + 3. * who.y ) + ph ) ) * uHype * .16 * step( .5, pose ) + sin( uTime * 1.6 + ph ) * .008; vec3 c = vec3( seat.x, seat.y + j, seat.z ); vec3 to = cameraPosition - c; vec2 f = normalize( to.xz ); float s = .94 + .12 * fract( who.y * 7. ); float side = fract( who.y * 13. ) < .5 ? 1. : -1.;
        vec3 p = c + vec3( f.y, 0., -f.x ) * position.x * s * side + vec3( 0., position.y * s, 0. ); p.xz += vec2( f.y, -f.x ) * sin( uTime * 1.1 + ph ) * .03 * position.y;
        vUv = ( vec2( who.x, pose ) + mix( vec2( .015 ), vec2( .985 ), uv ) ) / vec2( 12., 5. ); float warm = 0.; ${FIRES.map(([x, , z]) => `warm += 1. / ( 1. + pow( distance( c.xz, vec2( ${x.toFixed(2)}, ${z.toFixed(2)} ) ), 2. ) * .6 );`).join(' ')}
        vC = vec3( .55, .62, .78 ) * seat.w + vec3( 1.7, .75, .25 ) * warm * ( .85 + .15 * sin( uTime * 9. + ph ) ); vC *= 1.6; vC *= .5 + .5 * smoothstep( 0., 1.7, position.y ); vec4 mv = viewMatrix * vec4( p, 1. ); vF = 1. - exp( - .0125 * .0125 * dot( mv.xyz, mv.xyz ) ); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'uniform sampler2D uMap; uniform float uK; uniform vec3 uFog; varying vec2 vUv; varying vec3 vC; varying float vF; void main() { vec4 c = texture2D( uMap, vUv ); if ( c.a < .5 ) discard; gl_FragColor = vec4( mix( c.rgb * vC * .62 * ( .3 + .7 * uK ) + step( 2.75, c.r + c.g + c.b ) * 1.2, uFog, vF ), 1. ); }',
  }));
  const crowd = new THREE.Mesh(cg, cm);
  crowd.frustumCulled = false;
  scene.add(crowd);

  // ---- fire in the drums
  const fg = keep(new THREE.InstancedBufferGeometry());
  fg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1.5, 0, -0.5, 1.5, 0], 3));
  fg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  fg.setIndex([0, 1, 2, 0, 2, 3]);
  fg.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(FIRES.flat()), 3));
  fg.instanceCount = FIRES.length;
  const fire = new THREE.Mesh(fg, keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time },
    vertexShader: 'attribute vec3 at; varying vec2 vUv; varying float vS; void main() { vUv = uv; vS = at.x + at.z * 3.; vec2 f = normalize( ( cameraPosition - at ).xz ); vec3 p = at + vec3( f.y, 0., -f.x ) * position.x + vec3( 0., position.y - .06, 0. ); gl_Position = projectionMatrix * viewMatrix * vec4( p, 1. ); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vS; ${NOISE} void main() { vec2 p = vUv; float t = uTime * 1.7 + vS; float n = fbm( vec2( p.x * 4., p.y * 3. - t * 1.6 ) ), n2 = fbm( vec2( p.x * 9. + 5., p.y * 6. - t * 2.9 ) ); float x = ( p.x - .5 ) + ( n - .5 ) * .55 * p.y; float w = .30 * ( 1. - p.y * .85 ) * smoothstep( 0., .08, p.y ); float f = smoothstep( w, w * .25, abs( x ) ) * smoothstep( 1., .1, p.y + ( n2 - .4 ) * 1.1 ); vec3 c = mix( vec3( 1.2, .16, .02 ), vec3( 3.4, 1.7, .5 ), smoothstep( .3, 1., f * ( 1.2 - p.y ) ) ); gl_FragColor = vec4( c * f * 1.7, 1. ); }`,
  })));
  fire.frustumCulled = false; fire.renderOrder = 3;
  scene.add(fire);

  // ---- light you can see in the wet air
  const beamM = keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: time, uK: lightK },
    vertexShader: 'varying vec3 vN, vV, vW; varying float vY; attribute vec3 tint; varying vec3 vT; void main() { vY = uv.y; vT = tint; vec4 w = modelMatrix * vec4( position, 1. ); vW = w.xyz; vec4 mv = viewMatrix * w; vV = -mv.xyz; vN = normalize( normalMatrix * normal ); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float uTime, uK; varying vec3 vN, vV, vW, vT; varying float vY; ${NOISE} void main() { float e = abs( dot( normalize( vN ), normalize( vV ) ) ); float a = pow( e, 2.2 ) * pow( vY, 1.6 ) * smoothstep( .4, 2.5, length( vV ) ); a *= .55 + .7 * fbm( vW.xy * .9 + vW.z * .7 + vec2( 0., uTime * .22 ) ); gl_FragColor = vec4( vT * a * uK, 1. ); }`,
  }));
  const cone = (from: THREE.Vector3, to: THREE.Vector3, r: number, c: number, k: number) => {
    const L = from.distanceTo(to), g = keep(new THREE.CylinderGeometry(0.16, r, L, 28, 1, true)), col = new THREE.Color(c).multiplyScalar(k);
    g.setAttribute('tint', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => col.toArray()).flat(), 3));
    const m = new THREE.Mesh(g, beamM);
    m.position.addVectors(from, to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
    m.renderOrder = 6;
    return m;
  };
  const beams = new THREE.Group();
  for (let k = 0; k < 8; k++) { const m = oct[k].clone().add(oct[(k + 1) % 8]).multiplyScalar(0.485).setY(5.1); beams.add(cone(m, m.clone().multiplyScalar(0.18).setY(0), 1.5, k % 3 === 1 ? 0xffb070 : 0xbfd8ff, 0.055)); }
  for (const sx of [-1, 1]) for (const z of [-9.5, 9.5]) beams.add(cone(new THREE.Vector3(sx * 21.8, 15.6, z), new THREE.Vector3(sx * 2, 0, z * 0.6), 5, z < 0 ? 0xa8c8ff : 0xffcf9a, 0.05));
  scene.add(beams);

  // ---- rain
  const rg = keep(new THREE.InstancedBufferGeometry());
  rg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  rg.setIndex([0, 1, 2, 0, 2, 3]);
  rg.setAttribute('drop', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: 3600 * 4 }, () => Math.random())), 4));
  const rain = new THREE.Mesh(rg, keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: time, uK: lightK },
    vertexShader: `attribute vec4 drop; uniform float uTime; varying float vA; varying vec2 vP;
      void main() { vec3 box = vec3( 22., 13., 22. ); float v = 8.5 + drop.w * 3.; vec3 p = vec3( drop.x * box.x + uTime * .7, drop.y * box.y - uTime * v, drop.z * box.z ); vec3 o = cameraPosition - box * .5; p = mod( p - o, box ) + o; vec3 dir = normalize( vec3( .08, -1., 0. ) ); vec3 to = cameraPosition - p; float d = length( to ); vec3 side = normalize( cross( dir, to ) ); p += side * position.x * ( .0016 + d * .00055 ) - dir * position.y * ( .22 + drop.w * .12 ); vP = position.xy;
        float lit = exp( - dot( p.xz, p.xz ) * .035 ) * .8 + .25; vA = lit * smoothstep( .5, 1.6, d ) * smoothstep( 12., 5., d ) * step( -1.3, p.y ); gl_Position = projectionMatrix * viewMatrix * vec4( p, 1. ); }`,
    fragmentShader: 'uniform float uK; varying float vA; varying vec2 vP; void main() { gl_FragColor = vec4( vec3( .62, .74, .92 ) * vA * .30 * uK * max( 0., 1. - vP.x * vP.x ) * max( 0., vP.y * ( 1. - vP.y ) ) * 4., 1. ); }',
  })));
  rain.frustumCulled = false; rain.renderOrder = 7;
  scene.add(rain);

  // ---- what the wet skin and steel reflect: the place itself
  const place = scene.children.filter((o) => o !== rain && o !== beams && o !== live.mesh && !lights.includes(o as (typeof lights)[number]));
  let env: THREE.WebGLRenderTarget | null = null;
  const reflect = () => {
    const pm = new THREE.PMREMGenerator(renderer), was = scene.children.map((o) => [o, o.visible] as const), k = scene.environmentIntensity;
    for (const [o] of was) if (!place.includes(o)) o.visible = false;
    scene.environment = null;
    env?.dispose();
    env = pm.fromScene(scene, 0.015, 0.1, 200, { size: 256, position: new THREE.Vector3(0, 1.5, 0) });
    pm.dispose();
    scene.environment = env.texture;
    scene.environmentIntensity = k;
    for (const [o, v] of was) o.visible = v;
  };
  beams.visible = false;
  reflect();
  // The graphics card can be taken away and given back (switching apps on a phone does it). This picture only lives there, so draw it again.
  renderer.domElement.addEventListener('webglcontextrestored', reflect);
  trash.push({ dispose() { renderer.domElement.removeEventListener('webglcontextrestored', reflect); env?.dispose(); } });

  // ---- the floor's mirror
  let rt: THREE.WebGLRenderTarget | null = null, mirrorSize = 0;
  const mcam = new THREE.PerspectiveCamera(); mcam.layers.enable(1);
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), qv = new THREE.Vector4(), size = new THREE.Vector2();
  const R = new THREE.Matrix4().makeScale(1, -1, 1);
  const stage: Stage = {
    scene, lights, hype, live,
    update(t, _dt, cam) {
      time.value = t;
      sky.position.copy(cam.position);
      const fl = 1 + 0.07 * Math.sin(t * 11.3) * Math.sin(t * 7.1);
      lights.forEach((l, i) => { l.intensity = l.userData.i * lightK.value * (i === 2 ? fl : 1); });
    },
    mirror(r, cam, hide) {
      mirrorOn.value = 0;
      if (!mirrorSize || cam.position.y < 0.06) return false;
      r.getDrawingBufferSize(size);
      const w = Math.max(64, Math.round(size.x * mirrorSize)), h = Math.max(64, Math.round(size.y * mirrorSize));
      if (!rt || rt.width !== w || rt.height !== h) {
        rt?.dispose();
        rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      }
      // The camera seen in the floor: everything flipped top to bottom.
      cam.updateMatrixWorld();
      mcam.matrixAutoUpdate = false;
      mcam.matrixWorld.multiplyMatrices(R, cam.matrixWorld).multiply(R);
      mcam.matrixWorldInverse.copy(mcam.matrixWorld).invert();
      mcam.matrix.copy(mcam.matrixWorld);
      mcam.matrixWorldAutoUpdate = false;
      mcam.projectionMatrix.copy(cam.projectionMatrix);
      mirrorMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mcam.projectionMatrix).multiply(mcam.matrixWorldInverse);
      // Cut off everything below the floor.
      plane.set(new THREE.Vector3(0, 1, 0), 0.004).applyMatrix4(mcam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = mcam.projectionMatrix.elements;
      qv.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      clip.multiplyScalar(2 / clip.dot(qv));
      p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
      mcam.projectionMatrixInverse.copy(mcam.projectionMatrix).invert();
      const off = [floor, rain, ...hide], was = off.map((o) => o.visible);
      off.forEach((o) => { o.visible = false; });
      const prev = r.getRenderTarget();
      r.shadowMap.autoUpdate = true;
      r.setRenderTarget(rt);
      r.clear();
      r.render(scene, mcam);
      r.setRenderTarget(prev);
      off.forEach((o, i) => { o.visible = was[i]; });
      mirrorTex.value = rt.texture;
      mirrorOn.value = 1;
      return true;
    },
    rattle(x, y, z, pw) {
      hits[hitN].set(x, y, z, time.value);
      power[hitN] = pw;
      hitN = (hitN + 1) % 4;
    },
    setLight(k) {
      lightK.value = k;
      scene.environmentIntensity = 0.15 + 0.85 * k;
      for (const g of glows) g.color.copy(g.userData.base).multiplyScalar(0.06 + 0.94 * k);
      for (const o of flat) (o.material as THREE.MeshStandardMaterial).lightMapIntensity = LIGHT_RANGE * Math.PI * (0.12 + 0.88 * k);
      (floor.material as THREE.MeshStandardMaterial).lightMapIntensity = LIGHT_RANGE * Math.PI * (0.12 + 0.88 * k);
    },
    setQuality(n) {
      mirrorSize = n.mirror;
      if (!n.mirror) { rt?.dispose(); rt = null; }
      rg.instanceCount = n.rain;
      beams.visible = n.beams;
      lights.filter((_, i) => KEYS[i]?.s).forEach((l, i) => { l.castShadow = i === 0 || n.shadows > 1; });
      for (const l of lights) if (l.castShadow && l.shadow.mapSize.x !== n.shadow) { l.shadow.mapSize.setScalar(n.shadow); l.shadow.map?.dispose(); l.shadow.map = null; }
    },
    dispose() {
      rt?.dispose();
      for (const l of lights) l.shadow.map?.dispose();
      for (const t of trash) t.dispose();
    },
  };
  stage.setQuality(q);
  return stage;
}
