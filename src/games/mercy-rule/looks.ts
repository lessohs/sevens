// How things are shaded: skin that lets light bleed through it, sweat and blood on top, wet eyes, cloth, hair, metal.
// Everything starts from three.js's physical material and is patched, so lights, shadows and reflections just work.

import * as THREE from 'three';
import type { FighterId } from './roster.ts';

/** Per fighter, changed every frame: how sweaty and how beaten up they are, and the electric glow (Blackout). */
export interface SkinState {
  uSweat: { value: number };
  uHurt: { value: number };
  uGlow: { value: number };
  uTime: { value: number };
  uFlash: { value: number };
  /** Cloth closer to the eye than this isn't drawn (your own collar, in first person). */
  uNear: { value: number };
  /** Where your own head is, as the camera sees it, and how big: whatever you wear on it isn't drawn (a mask, in first person). */
  uHead: { value: THREE.Vector4 };
  /** The light that cuts them out from the dark: their own colour from behind on one side. The other side is always cold. */
  uRim: { value: THREE.Color };
  /** Power running through them, 0 to 1: the edge light boils and climbs. */
  uPower: { value: number };
}
export const skinState = (): SkinState => ({ uSweat: { value: 0.35 }, uHurt: { value: 0 }, uGlow: { value: 0.25 }, uTime: { value: 0 }, uFlash: { value: 0 }, uNear: { value: 0 }, uHead: { value: new THREE.Vector4(0, 0, 0, 0) }, uRim: { value: new THREE.Color(0, 0, 0) }, uPower: { value: 0 } });

let micro: THREE.DataTexture | null = null;
/** A small tiling texture: RG = sweat drop slope, B = drop height, A = fine skin grain. */
export function microTexture(): THREE.DataTexture {
  if (micro) return micro;
  const N = 512;
  const h = new Float32Array(N * N);
  let s = 12345;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 950; i++) {
    const cx = rnd() * N, cy = rnd() * N, r = 1.6 + rnd() ** 3 * 8, run = rnd() < 0.16 ? 10 + rnd() * 34 : 0;
    const R = Math.ceil(r + run) + 1;
    for (let y = -R; y <= R; y++)
      for (let x = -Math.ceil(r) - 1; x <= Math.ceil(r) + 1; x++) {
        const yy = y > 0 ? Math.max(0, y - run) : y, taper = y > 0 && run ? 1 + (y / run) * 0.6 : 1;
        const d = Math.hypot(x * taper, yy) / r;
        if (d < 1) {
          const k = (((cy + y) | 0) + N * 4) % N * N + ((((cx + x) | 0) + N * 4) % N);
          h[k] = Math.max(h[k], Math.sqrt(1 - d * d) * Math.min(1, r / 6));
        }
      }
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const at = (a: number, b: number) => h[((b + N) % N) * N + ((a + N) % N)];
      const i = (y * N + x) * 4;
      data[i] = 128 + (at(x - 1, y) - at(x + 1, y)) * 120;
      data[i + 1] = 128 + (at(x, y - 1) - at(x, y + 1)) * 120;
      data[i + 2] = at(x, y) * 255;
      data[i + 3] = rnd() * 255;
    }
  micro = new THREE.DataTexture(data, N, N);
  micro.wrapS = micro.wrapT = THREE.RepeatWrapping;
  micro.magFilter = THREE.LinearFilter;
  micro.minFilter = THREE.LinearMipmapLinearFilter;
  micro.generateMipmaps = true;
  micro.anisotropy = 4;
  micro.needsUpdate = true;
  return micro;
}

const SKIN_DIRECT = /* glsl */ `
  vec3 mrNL = vec3( dot( mix( geometryNormal, gSoftN, .75 ), directLight.direction ), dot( mix( geometryNormal, gSoftN, .4 ), directLight.direction ), dot( geometryNormal, directLight.direction ) );
  vec3 mrW = vec3( .34, .13, .07 ) * gSkin;
  vec3 mrDiff = saturate( ( mrNL + mrW ) / ( ( 1. + mrW ) * ( 1. + mrW ) ) ) * directLight.color;
  reflectedLight.directDiffuse += mix( irradiance, mrDiff, gSkin ) * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );`;

// Light bouncing back up off the wet floor and the crowd: it reaches only what no lamp does, so a face with the lamps behind it can still be read.
const BOUNCE = /* glsl */ `#include <lights_fragment_maps>
  #ifdef USE_ENVMAP
    irradiance += vec3( .86, .92, 1. ) * envMapIntensity * .8 * ( .3 + .7 * saturate( geometryNormal.z ) ) * exp( -14. * dot( reflectedLight.directDiffuse, vec3( .3, .6, .1 ) ) );
  #endif`;

// The look of a fighting-game hero: creases stay dark even in full light, and two hard edge lights from behind pick out every muscle.
// `N` is the bumpy normal; the lights sit still relative to the eye, so the outline is always drawn.
/** The light off the walls: cold, until a blow lights them up. One for everybody. */
export const WALL = { value: new THREE.Vector3(0.42, 0.62, 1) };
/** A plain white lamp over the watcher's left shoulder, for whoever they're fighting: they're never lost against the yard. None in films. */
export const KEY = { value: new THREE.Vector3() };
export const RIM_PARS = 'uniform vec3 uRim, uWall, uKey; uniform float uPower;\n';
export const HERO = (shade: string) => /* glsl */ `
  float mrAO = ${shade}; reflectedLight.directDiffuse *= mix( .34, 1., smoothstep( .15, .95, mrAO ) ); reflectedLight.directSpecular *= mix( .25, 1., smoothstep( .2, .9, mrAO ) );
  { vec3 V = normalize( vViewPosition ); float nv = saturate( dot( normal, V ) ), edge = pow( 1. - nv, 2.2 ), away = smoothstep( .35, 1.1, length( vViewPosition ) );
    float a = saturate( dot( normal, normalize( vec3( -.80, .42, -.42 ) ) ) + .12 ), b = saturate( dot( normal, normalize( vec3( .86, .30, -.40 ) ) ) + .06 );
    vec3 rim = uRim * smoothstep( .05, .75, a ) * ( .11 + edge * 1.6 ) * 1.5 + length( uRim ) * uWall * smoothstep( .1, .8, b ) * ( .06 + edge ) * .8;
    float boil = .7 + .5 * sin( vViewPosition.y * 26. + uTime * 17. + sin( vViewPosition.x * 31. - uTime * 9. ) * 1.6 );
    rim += uRim * uPower * edge * boil * 3.2;
    reflectedLight.directSpecular += rim * mix( .3, 1., mrAO ) * ( .20 + diffuseColor.rgb * 1.3 ) * away;
    // (Less of it on pale skin, or its shapes wash out.)
    float kd = dot( normal, vec3( -.62, .60, .505 ) );
    reflectedLight.directDiffuse += uKey * diffuseColor.rgb * smoothstep( .08, .95, kd ) * mix( 1.15, .22, smoothstep( .06, .42, dot( diffuseColor.rgb, vec3( .3, .6, .1 ) ) ) ) * mix( .25, 1., smoothstep( .2, .95, mrAO ) ) * away; }`;

/**
 * Marks whatever is drawn with this as part of a fighter, for the last pass (`post.ts`): 4 where a picture's see-through
 * channel is otherwise 1. Costs nothing. Anything less than solid keeps its own number, because hair is cut out with it.
 */
export function marked<T extends THREE.Material>(m: T): T {
  const was = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    was.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n if ( gl_FragColor.a > .98 ) gl_FragColor.a = 4.;');
  };
  return m;
}

export interface Maps {
  c: THREE.Texture;
  n?: THREE.Texture;
  m?: THREE.Texture;
  e?: THREE.Texture;
}

/** Skin: `m` holds shade (r), roughness (g) and "this is bare skin" (b, 0 where it's wrapped in cloth). */
export function skinMaterial(maps: Maps, state: SkinState, tile: number, damage?: THREE.Texture): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ map: maps.c, normalMap: maps.n, aoMap: maps.m, roughnessMap: maps.m, roughness: 1, metalness: 0, specularIntensity: 0.85, ior: 1.42 });
  if (mat.aoMap) mat.aoMap.channel = 0;
  mat.defines = { ...mat.defines, MR_SKIN: '', ...(maps.e ? { MR_GLOW: '' } : {}), ...(damage ? { MR_DAMAGE: '' } : {}), ...(tile === 9 ? { MR_CLIP: '' } : {}) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, state, { uWall: WALL, uKey: KEY, uMicro: { value: microTexture() }, uTile: { value: tile }, uGlowMap: { value: maps.e ?? null }, uDamage: { value: damage ?? null } });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', () =>
        `${RIM_PARS}uniform sampler2D uMicro; uniform float uSweat, uHurt, uGlow, uTime, uTile, uFlash, uNear;
        #ifdef MR_GLOW
        uniform sampler2D uGlowMap;
        #endif
        #ifdef MR_DAMAGE
        uniform sampler2D uDamage;
        #endif
        float gSkin = 1.; vec3 gSoftN = vec3( 0., 0., 1. ); float gBlood = 0.;
        ${THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );', SKIN_DIRECT)}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        #ifdef MR_CLIP
          if ( length( vViewPosition ) < uNear ) discard;
        #endif
        #include <roughnessmap_fragment>
        gSkin = texture2D( roughnessMap, vRoughnessMapUv ).b;
        vec4 mrA = texture2D( uMicro, vMapUv * uTile );
        vec4 mrB = texture2D( uMicro, vMapUv * uTile * 3.7 );
        roughnessFactor += ( mrB.a - .5 ) * .10 * gSkin;
        #ifdef MR_DAMAGE
          vec4 dmg = texture2D( uDamage, vMapUv );
          float bruise = smoothstep( .15, 1., dmg.g * uHurt * 1.7 );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( .62, .28, .36 ), bruise * .85 );
          gBlood = smoothstep( .02, .10, dmg.r - ( 1. - uHurt * 1.05 ) );
        #else
          gBlood = 0.;
        #endif
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .16, .004, .003 ) , gBlood * .93 );
        roughnessFactor = mix( roughnessFactor, .18, gBlood * .9 );
        float wet = gSkin * uSweat * ( 1. - gBlood );
        float film = wet * smoothstep( .25, .75, texture2D( uMicro, vMapUv * 1.7 ).a * .3 + .45 );
        float drop = smoothstep( .10, .5, max( mrA.b, mrB.b * .7 ) ) * wet;
        roughnessFactor = mix( roughnessFactor, .27, film * .62 );
        roughnessFactor = clamp( mix( roughnessFactor, .07, drop ), .06, 1. );`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 mrGeo = normal;
        #include <normal_fragment_maps>
        gSoftN = normalize( mix( normal, mrGeo, .8 ) );
        normal = normalize( normal + tbn * vec3( ( mrA.rg - .5 ) * 1.1 + ( mrB.rg - .5 ) * .7, 0. ) * drop + tbn * vec3( ( mrB.aa - texture2D( uMicro, vMapUv * uTile * 3.7 + vec2( .002 ) ).ar ) * .10, 0. ) * gSkin * .5 );`)
      .replace('#include <lights_fragment_maps>', BOUNCE + HERO('texture2D( aoMap, vMapUv ).r'))
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        #ifdef MR_GLOW
          float bolt = texture2D( uGlowMap, vMapUv ).r;
          totalEmissiveRadiance += vec3( .10, .72, 1.0 ) * bolt * bolt * uGlow * ( 5. + 3. * sin( uTime * 23. + vMapUv.y * 60. ) );
        #endif
        totalEmissiveRadiance += vec3( 1., .25, .15 ) * uFlash * pow( 1. - saturate( dot( normalize( vViewPosition ), normal ) ), 2.5 );`);
  };
  mat.customProgramCacheKey = () => `mr-skin-${maps.e ? 1 : 0}${damage ? 1 : 0}${tile === 9 ? 1 : 0}`;
  return mat;
}

/** Cloth, leather, rope and metal: `m` holds shade (r), roughness (g), metal (b). */
export function gearMaterial(maps: Maps, state?: SkinState, opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map: maps.c, normalMap: maps.n, aoMap: maps.m, roughnessMap: maps.m, metalnessMap: maps.m, roughness: 1, metalness: 1, side: THREE.DoubleSide, ...opts });
  if (state) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uGlow: state.uGlow, uTime: state.uTime, uNear: state.uNear, uHead: state.uHead, uRim: state.uRim, uWall: WALL, uKey: KEY, uPower: state.uPower, uGlowMap: { value: maps.e ?? null } });
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', `${RIM_PARS}uniform float uGlow, uTime, uNear; uniform vec4 uHead;\n${maps.e ? 'uniform sampler2D uGlowMap;' : ''}\nvoid main() {\n if ( ! gl_FrontFacing && length( vViewPosition ) < .5 ) discard;\n if ( length( vViewPosition ) < uNear || distance( - vViewPosition, uHead.xyz ) < uHead.w || ( uNear > 0. && ! gl_FrontFacing && length( vViewPosition ) < 1.1 ) ) discard; // your own clothes, seen from inside
 if ( uNear > .35 && ( length( vViewPosition ) - uNear ) / .16 < fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) ) discard;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', BOUNCE + HERO('texture2D( aoMap, vMapUv ).r'));
      if (maps.e) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'vec3 gl = texture2D( uGlowMap, vMapUv ).rgb; totalEmissiveRadiance += gl * gl * ( 1.6 + uGlow * ( 9. + 3. * sin( uTime * 31. ) ) );');
    };
    mat.customProgramCacheKey = () => `mr-gear-${maps.e ? 1 : 0}`;
  }
  return mat;
}

const IRIS: Record<FighterId, [string, string, string]> = {
  anvil: ['#3a1d0c', '#6a3a18', '#1a0c05'],
  nightjar: ['#6a3210', '#c9762a', '#160804'],
  cormac: ['#5f8299', '#b9d6e2', '#15222b'],
  blackout: ['#2f8f8c', '#9ff0e4', '#07211f'],
};

/** An eyeball's texture: white with veins, iris fibres, pupil. `milky` is a blinded eye. */
export function eyeTexture(id: FighterId, milky = false): THREE.CanvasTexture {
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const [a, b, dark] = milky ? ['#8d9aa0', '#c3ccd0', '#6f7c84'] : IRIS[id];
  const w = g.createRadialGradient(N / 2, N / 2, 40, N / 2, N / 2, N / 2);
  w.addColorStop(0, '#e6ded6'); w.addColorStop(0.45, '#dccfc6'); w.addColorStop(0.75, '#c79c90'); w.addColorStop(1, '#a0584c');
  g.fillStyle = w; g.fillRect(0, 0, N, N);
  let s = id.length * 977 + (milky ? 5 : 0);
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.lineCap = 'round';
  for (let i = 0; i < 60; i++) {
    let t = rnd() * Math.PI * 2, r = N * 0.46;
    g.strokeStyle = `rgba(150,30,24,${0.08 + rnd() * 0.22})`; g.lineWidth = 0.5 + rnd() * 1.3; g.beginPath();
    g.moveTo(N / 2 + Math.cos(t) * r, N / 2 + Math.sin(t) * r);
    for (let k = 0; k < 9; k++) { r -= N * 0.022; t += (rnd() - 0.5) * 0.13; g.lineTo(N / 2 + Math.cos(t) * r, N / 2 + Math.sin(t) * r); }
    g.stroke();
  }
  const R = N * 0.146;
  const lim = g.createRadialGradient(N / 2, N / 2, R * 0.75, N / 2, N / 2, R * 1.12);
  lim.addColorStop(0, dark); lim.addColorStop(0.7, dark); lim.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = lim; g.beginPath(); g.arc(N / 2, N / 2, R * 1.12, 0, 7); g.fill();
  g.fillStyle = a; g.beginPath(); g.arc(N / 2, N / 2, R * 0.92, 0, 7); g.fill();
  for (let i = 0; i < 420; i++) {
    const t = rnd() * Math.PI * 2, r0 = R * (0.34 + rnd() * 0.15), r1 = R * (0.6 + rnd() * 0.32);
    g.strokeStyle = rnd() < 0.6 ? b : dark; g.globalAlpha = 0.18 + rnd() * 0.4; g.lineWidth = 0.6 + rnd() * 1.2; g.beginPath();
    g.moveTo(N / 2 + Math.cos(t) * r0, N / 2 + Math.sin(t) * r0); g.lineTo(N / 2 + Math.cos(t + (rnd() - 0.5) * 0.1) * r1, N / 2 + Math.sin(t) * r1); g.stroke();
  }
  g.globalAlpha = milky ? 0.35 : 1;
  g.fillStyle = '#040303'; g.beginPath(); g.arc(N / 2, N / 2, R * 0.36, 0, 7); g.fill();
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4;
  return t;
}

export function eyeMaterial(id: FighterId, milky = false): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ map: eyeTexture(id, milky), roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.03, metalness: 0 });
  // The lids shade the top of the eyeball.
  m.onBeforeCompile = (sh) => {
    // Light gathers in the lower half of the iris, and there's always one spark on the wet of it: that's what makes a stare.
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n vec2 iq = ( vMapUv - .5 ) / .146; diffuseColor.rgb *= 1. + 1.2 * smoothstep( 1., .75, length( iq ) ) * smoothstep( .3, .5, length( iq ) ) * smoothstep( -.3, .8, iq.y ); diffuseColor.rgb *= ( 1. - .58 * smoothstep( .52, .72, 1. - vMapUv.y + abs( vMapUv.x - .5 ) * .25 ) ) * ( 1. - .5 * smoothstep( .1, .33, distance( vMapUv, vec2( .5 ) ) ) );')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n { vec3 sv = normalize( vViewPosition ), sh1 = normalize( normalize( vec3( -.42, .62, .8 ) ) + sv ), sh2 = normalize( normalize( vec3( .7, .1, .5 ) ) + sv ); reflectedLight.directSpecular += vec3( 3.2 ) * smoothstep( .9925, .9965, dot( normal, sh1 ) ) + vec3( .35, .42, .5 ) * smoothstep( .985, .999, dot( normal, sh2 ) ); }');
  };
  return m;
}

let strand: THREE.CanvasTexture | null = null;
/** Hair cards share one texture: four columns of strand clumps, dense to wispy. */
export function strandTexture(): THREE.CanvasTexture {
  if (strand) return strand;
  const c = document.createElement('canvas'), W = 1024, H = 1024, K = W / 4;
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  let s = 99;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.clearRect(0, 0, W, H);
  g.lineCap = 'round';
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < [210, 130, 74, 26][k]; i++) {
      // Locks: each strand belongs to one of a few that drift together and taper to a point.
      const lock = Math.floor(rnd() * 7), lx = K * (0.14 + 0.72 * ((lock + 0.5) / 7)), x0 = lx + (rnd() - 0.5) * K * 0.16, x1 = lx + Math.sin(lock * 9 + k) * K * 0.09 + (x0 - lx) * 0.12, end = H * (0.42 + 0.56 * Math.min(1, 0.25 + rnd() * 0.45 + ((lock * 37) % 10) / 18)), v = 150 + rnd() ** 0.7 * 105, wob = rnd() * 6, amp = 2 + rnd() * 5, from = rnd() ** 1.5 * 0.2;
      for (let j = 0; j < 22; j++) {
        const a = from + (j / 22) * (1 - from), b = from + ((j + 1) / 22) * (1 - from), X = (t: number) => k * K + x0 + (x1 - x0) * t ** 1.6 + Math.sin(t * 5 + wob) * amp * t;
        g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 2.3 * (1 - a * 0.62) * (j < 2 ? 0.55 + j * 0.2 : 1); g.beginPath(); g.moveTo(X(a), a * end); g.lineTo(X(b), b * end); g.stroke();
      }
    }
  strand = new THREE.CanvasTexture(c);
  strand.flipY = false; strand.anisotropy = 8; strand.colorSpace = THREE.NoColorSpace;
  return strand;
}

/** Hair: two shifted highlights running along the strands, tinted by the vertex colour. */
export function hairMaterial(state: SkinState, color: THREE.ColorRepresentation, rough = 0.42): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: strandTexture(), color, roughness: rough, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.35, vertexColors: true, envMapIntensity: 0.25 });
  m.alphaToCoverage = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uRim: state.uRim, uWall: WALL, uKey: KEY, uPower: state.uPower, uTime: state.uTime });
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `${RIM_PARS}uniform float uTime;\nvoid main() {`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${HERO('( .35 + .65 * vColor.r )')}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n vec2 mt = fwidth( vMapUv ) * 1024.; diffuseColor.a *= 1. + .55 * max( 0., log2( max( mt.x, mt.y ) ) );')
      .replace('#include <lights_physical_pars_fragment>', () => `vec3 gT = vec3( 0., 1., 0. ); float gShift = 0.;
        ${THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;', /* glsl */ `
          vec3 hh = normalize( directLight.direction + geometryViewDir ); float hl = saturate( dot( geometryNormal, directLight.direction ) * .6 + .4 );
          float t1 = dot( normalize( gT + geometryNormal * ( .10 + gShift ) ), hh ), t2 = dot( normalize( gT - geometryNormal * ( .16 - gShift ) ), hh );
          reflectedLight.directSpecular += directLight.color * hl * vColor.r * ( .013 * pow( sqrt( max( 0., 1. - t1 * t1 ) ), 60. ) + .16 * material.diffuseContribution * pow( sqrt( max( 0., 1. - t2 * t2 ) ), 22. ) );`)
          .replace('reflectedLight.directDiffuse += irradiance *', 'reflectedLight.directDiffuse += directLight.color * saturate( dotNL * .75 + .15 ) * vColor.r *')}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 q1 = dFdx( - vViewPosition ), q2 = dFdy( - vViewPosition ); vec2 s1 = dFdx( vMapUv ), s2 = dFdy( vMapUv );
        gT = normalize( ( q2 * s1.x - q1 * s2.x ) * sign( s1.x * s2.y - s2.x * s1.y ) + vec3( 1e-6 ) ); gShift = ( texture2D( map, vMapUv ).r - .7 ) * .35;`);
  };
  m.customProgramCacheKey = () => 'mr-hair';
  return m;
}

/** Lashes: fine hairs fading out from the lid. */
export function lashMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x050404, roughness: 0.7, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'float q = fract( vUv.x * 900. ); diffuseColor.a = .38 * smoothstep( .5, .2, abs( q - .5 ) );');
  };
  return m;
}

/** Twisted cord: a tiling height map drawn in code, for the rope, the armbands and the braid. */
export function cordMaterial(kind: 'rope' | 'cord' | 'braid', color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const N = 128, h = new Float32Array(N * N), strands = kind === 'braid' ? 0 : 3;
  let s = 7;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const col = Float32Array.from({ length: N }, () => rnd());
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const p = strands ? (((u * strands + v * 3) % 1) + 1) % 1 : 0;
      const fib = strands ? Math.sin((u * 21 - v * 14) * Math.PI * 2) * 0.10 + rnd() * 0.10 : col[(x + ((Math.sin(v * 6.28) * 3) | 0) + N) % N] * 0.8 + rnd() * 0.06;
      h[y * N + x] = strands ? Math.sqrt(Math.max(0, 1 - (2 * p - 1) ** 2)) + fib : fib;
    }
  const c = new Uint8Array(N * N * 4), n = new Uint8Array(N * N * 4), at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4, k = Math.min(1, 0.28 + at(x, y) * 0.75) * 255, gx = (at(x - 1, y) - at(x + 1, y)) * (strands ? 1.6 : 1.1), gy = (at(x, y - 1) - at(x, y + 1)) * (strands ? 1.6 : 0.3), l = Math.hypot(gx, gy, 1);
      c[i] = c[i + 1] = c[i + 2] = k; c[i + 3] = 255;
      n[i] = 128 + (gx / l) * 127; n[i + 1] = 128 + (gy / l) * 127; n[i + 2] = 128 + 127 / l; n[i + 3] = 255;
    }
  const mk = (d: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(d, N, N);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  return new THREE.MeshStandardMaterial({ map: mk(c), normalMap: mk(n), color, roughness: kind === 'braid' ? 0.45 : 0.92, side: THREE.DoubleSide });
}
