// One physically based material for everything solid, extended with what this game wants from it: per-vertex paint,
// metal and glow, armour panelling and rock detail mapped by position (no UVs to author), lit windows with rooms
// behind them, a coloured rim light so shapes read against busy skies, and the shared haze.

import * as THREE from 'three';
import { NOISE, SKY_PARS, useShared, type Shared } from './glsl.ts';
import { panelTexture, rockTexture } from './textures.ts';

export interface UberOpts {
  /** Lit windows (pattern 2); `rooms` works out what's behind each one. */
  windows?: boolean | 'rooms';
  /** Windows all one colour (somebody's armour, not somebody's office). */
  alarm?: THREE.ColorRepresentation;
  /** Paint slots (patterns 6 to 8) read these. */
  paint?: { a: THREE.Color; b: THREE.Color; glow: THREE.Color; metal: { value: number } };
  /** Metres one repeat of the panel texture covers. */
  panel?: number;
  rock?: number;
  /** Rock laid down in beds: ledges, fissures and glowing seams of this colour (pattern 3). */
  beds?: { vein: THREE.ColorRepresentation; glow: number; pale: THREE.ColorRepresentation; deep: THREE.ColorRepresentation };
  rim?: number;
  /** Light from the camera's side, so whoever matters is never just a silhouette. */
  key2?: number;
  env?: number;
  side?: THREE.Side;
  /** Instanced scenery that rises out of the haze at the far edge, with a per-instance `aInst` (tint rgb, seed). */
  field?: boolean;
  /** Sand, snow or moss lying on whatever faces up. */
  dust?: { color: THREE.ColorRepresentation; amount: number };
  /** Extra GLSL: `vert` moves `transformed`, `frag` can change diffuseColor, roughnessFactor, metalnessFactor, totalEmissiveRadiance. */
  vert?: string;
  frag?: string;
  /** Extra attribute and varying declarations for them. */
  declV?: string;
  declF?: string;
  uniforms?: Record<string, THREE.IUniform>;
  /** How much of the haze it gets (1 all): less for whatever you have to see coming from a long way off. */
  haze?: number;
  /** Holds reflections of the sun to what an eye can look at: for whatever you have to read things against. */
  calm?: boolean;
  key?: string;
  transparent?: boolean;
}

export class Materials {
  readonly panelTex: THREE.DataTexture;
  readonly rockTex: THREE.DataTexture;
  private made: THREE.Material[] = [];

  /** `quiet` turns down everything these shine with (1 is as made): scenery is there to fly through, not to look at. */
  constructor(readonly shared: Shared, private parent: Materials | null = null, private quiet = 1) {
    this.panelTex = parent?.panelTex ?? panelTexture();
    this.rockTex = parent?.rockTex ?? rockTexture();
  }
  /** The same textures with their own list of materials, so a world can throw its own away without touching the rest. */
  fork(quiet = this.quiet): Materials {
    return new Materials(this.shared, this, quiet);
  }

  uber(o: UberOpts = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: o.side ?? THREE.FrontSide, envMapIntensity: o.env ?? 1, transparent: o.transparent ?? false });
    const own: Record<string, THREE.IUniform> = {
      tPanel: { value: this.panelTex },
      tRock: { value: this.rockTex },
      uPanel: { value: 1 / (o.panel ?? 5) },
      uRock: { value: 1 / (o.rock ?? 18) },
      uRim: { value: (o.rim ?? 0.6) * this.quiet },
      uQuiet: { value: this.quiet },
      uFlash: { value: 0 },
      uKey: { value: o.key2 ?? 0 },
      uEnvK: { value: o.env ?? 1 },
      uAlarm: { value: new THREE.Vector4(...new THREE.Color(o.alarm ?? '#ffffff').toArray(), o.alarm ? 1 : 0) },
      ...(o.uniforms ?? {}),
    };
    if (o.paint) Object.assign(own, { uPaintA: { value: o.paint.a }, uPaintB: { value: o.paint.b }, uPaintGlow: { value: o.paint.glow }, uPaintMetal: o.paint.metal });
    if (o.dust) Object.assign(own, { uDust: { value: new THREE.Vector4(...new THREE.Color(o.dust.color).toArray(), o.dust.amount) } });
    if (o.beds) Object.assign(own, { uVein: { value: new THREE.Color(o.beds.vein).multiplyScalar(o.beds.glow) }, uPale: { value: new THREE.Color(o.beds.pale) }, uDeep: { value: new THREE.Color(o.beds.deep) } });
    m.userData.u = own;
    const defs = [
      o.windows ? '#define WINDOWS' : '',
      o.windows === 'rooms' ? '#define ROOMS' : '',
      o.paint ? '#define PAINTED' : '',
      o.field ? '#define FIELD' : '',
      o.dust ? '#define DUST' : '',
      o.beds ? '#define BEDS' : '',
      o.calm ? '#define CALM' : '',
    ].join('\n');
    m.customProgramCacheKey = () => `cadets-uber|${defs}|${o.key ?? ''}|${o.haze ?? ''}|${o.vert ?? ''}|${o.frag ?? ''}`;
    m.onBeforeCompile = (sh) => {
      useShared(sh.uniforms, this.shared);
      Object.assign(sh.uniforms, own);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          ${defs}
          attribute vec4 aMat;
          #ifdef FIELD
          attribute vec4 aInst;
          flat varying vec4 vInst;
          uniform float uFar;
          #endif
          uniform float uTime, uBeat;
          varying vec4 vMat; varying vec3 vObj, vObjN, vWP;
          #ifdef WINDOWS
          varying vec3 vRay;
          #endif
          ${o.vert ? NOISE : ''}
          ${Object.entries(o.uniforms ?? {}).map(([k, v]) => decl(k, v)).join('\n')}
          ${o.declV ?? ''}`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vMat = aMat;
          vec3 cScale = vec3(1.);
          #ifdef USE_INSTANCING
            cScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          #endif
          vObj = position * cScale;
          vObjN = normal;
          #ifdef FIELD
            vInst = aInst;
            float cd = distance(cameraPosition.xz, (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xz);
            transformed.y *= 1. - smoothstep(uFar * .86, uFar, cd);
          #endif
          ${o.vert ?? ''}`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 cWP = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            cWP = instanceMatrix * cWP;
          #endif
          vWP = (modelMatrix * cWP).xyz;
          #ifdef WINDOWS
          { // the line of sight, turned into the building's own axes
            mat3 cM = mat3(modelMatrix);
            #ifdef USE_INSTANCING
              cM = cM * mat3(instanceMatrix);
            #endif
            vec3 cR = vWP - cameraPosition;
            vRay = vec3(dot(cR, normalize(cM[0])), dot(cR, normalize(cM[1])), dot(cR, normalize(cM[2])));
          }
          #endif`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          ${defs}
          varying vec4 vMat; varying vec3 vObj, vObjN, vWP;
          #ifdef WINDOWS
          varying vec3 vRay;
          #endif
          #ifdef FIELD
          flat varying vec4 vInst;
          #endif
          uniform sampler2D tPanel, tRock;
          uniform float uPanel, uRock, uRim, uFlash, uKey, uEnvK, uBeat, uHeat, uQuiet;
          uniform vec3 uRimCol; uniform vec4 uAlarm;
          #ifdef PAINTED
          uniform vec3 uPaintA, uPaintB, uPaintGlow; uniform float uPaintMetal;
          #endif
          #ifdef DUST
          uniform vec4 uDust;
          #endif
          #ifdef BEDS
          uniform vec3 uVein, uPale, uDeep;
          #endif
          ${Object.entries(o.uniforms ?? {}).map(([k, v]) => decl(k, v)).join('\n')}
          ${NOISE}${SKY_PARS}
          ${o.declF ?? ''}
          vec2 cAxis(vec3 p, vec3 n){ vec3 a = abs(n); return a.x > a.y && a.x > a.z ? p.zy : a.y > a.z ? p.xz : p.xy; }
          vec3 cBump(vec3 n, vec2 uv, vec2 nn, float k){
            vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
            vec2 s0 = dFdx(uv), s1 = dFdy(uv);
            vec3 a = cross(q1, n), b = cross(n, q0);
            vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
            float d = max(dot(T, T), dot(B, B));
            float s = d < 1e-12 ? 0. : inversesqrt(d);
            return normalize(n + (T * nn.x + B * nn.y) * s * k);
          }`,
        )
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${SURFACE}\n${o.frag ?? ''}`)
        .replace(
          '#include <opaque_fragment>',
          `{
            float cNV = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
            vec3 cWN = inverseTransformDirection(normal, viewMatrix);
            outgoingLight -= totalEmissiveRadiance * (1. - uQuiet);
            outgoingLight += uRimCol * uRim * pow(1. - cNV, 3.5) * (.35 + .65 * clamp(cWN.y * .6 + .5, 0., 1.)) * (1. - cCavity * .7);
            #ifndef USE_ENVMAP
            { // The lowest level has no baked reflections: the sky's three colours, straight up, do for both.
              vec3 rW = reflect(normalize(vWP - cameraPosition), cWN); float rr = clamp(roughnessFactor, 0., 1.);
              vec3 mid = mix(uHorizon, uZenith, .45), amb = mix(uNadir, mid, cWN.y * .5 + .5);
              vec3 sharp = mix(uNadir, mix(uHorizon, uZenith, clamp(rW.y * 1.4, 0., 1.)), smoothstep(-.12, .1, rW.y)) + uGlow * pow(max(dot(rW, uSunDir), 0.), 12.) * .5;
              vec3 f0 = mix(vec3(.04), diffuseColor.rgb, metalnessFactor); f0 += (1. - rr) * (1. - f0) * pow(1. - cNV, 4.) * .6;
              outgoingLight += (diffuseColor.rgb * (1. - metalnessFactor) * amb + f0 * mix(sharp, amb, rr)) * uEnvK * (1. - cCavity * .5);
            }
            #endif
            #ifdef CALM
            { vec3 sp = reflectedLight.directSpecular; float l = max(sp.r, max(sp.g, sp.b)), k = .34, top = .85;
              if (l > k) outgoingLight -= sp * (1. - (k + (top - k) * (1. - exp((k - l) / (top - k)))) / l); }
            #endif
            outgoingLight += diffuseColor.rgb * uKey * (.25 + .75 * cNV * cNV);
            outgoingLight += uFlash * vec3(1.6, 1.5, 1.3) * (.35 + pow(1. - cNV, 2.));
          }
          #include <opaque_fragment>`,
        )
        .replace('#include <fog_fragment>', o.haze === undefined ? 'gl_FragColor.rgb = haze(gl_FragColor.rgb, vWP);' : `gl_FragColor.rgb = mix(gl_FragColor.rgb, haze(gl_FragColor.rgb, vWP), ${o.haze.toFixed(2)});`);
    };
    this.made.push(m);
    return m;
  }

  dispose() {
    for (const m of this.made) m.dispose();
    this.made.length = 0;
    if (this.parent) return;
    this.panelTex.dispose();
    this.rockTex.dispose();
  }
}

function decl(k: string, u: THREE.IUniform): string {
  const v = u.value;
  if (typeof v === 'number') return `uniform float ${k};`;
  if (v instanceof THREE.Vector2) return `uniform vec2 ${k};`;
  if (v instanceof THREE.Vector3 || v instanceof THREE.Color) return `uniform vec3 ${k};`;
  if (v instanceof THREE.Vector4) return `uniform vec4 ${k};`;
  if (v instanceof THREE.Texture) return `uniform sampler2D ${k};`;
  if (Array.isArray(v)) return `uniform vec4 ${k}[${v.length}];`;
  return '';
}

/** What the surface is made of, from the vertex's paint and pattern. */
const SURFACE = /* glsl */ `
int cPat = int(vMat.w + .5);
float cCavity = 0.;
roughnessFactor = vMat.x;
metalnessFactor = vMat.y;
vec3 cTint = diffuseColor.rgb;
float cSeed = 0.;
#ifdef FIELD
  if (cPat != 8) diffuseColor.rgb *= vInst.rgb;
  cTint = diffuseColor.rgb;
  cSeed = vInst.a;
#endif
#ifdef PAINTED
  if (cPat == 6) { diffuseColor.rgb = uPaintA * vColor.rgb; metalnessFactor = max(metalnessFactor, uPaintMetal); }
  else if (cPat == 7) diffuseColor.rgb = uPaintB * vColor.rgb;
  else if (cPat == 8) diffuseColor.rgb = uPaintGlow * vColor.rgb;
#endif
if (cPat == 1 || cPat == 6 || cPat == 7) {
  vec2 uv = cAxis(vObj, vObjN) * uPanel;
  vec4 t = texture2D(tPanel, uv);
  float far = clamp(1.4 - fwidth(uv.x) * 40. - fwidth(uv.y) * 40., 0., 1.);
  // Bare plate is rugged; a painted hull is smooth, with fine shut lines.
  float coat = cPat == 1 ? 1. : .4;
  normal = cBump(normal, uv, t.xy * 2. - 1., .7 * far * coat);
  cCavity = t.z * far * mix(.3, 1., coat);
  // Seams hold dirt; panels differ a little; edges beside a seam are scuffed to bare metal.
  diffuseColor.rgb *= (1. - .72 * cCavity) * mix(.96 + .08 * t.w, .84 + .3 * t.w, coat);
  roughnessFactor = clamp(roughnessFactor + (t.w - .5) * .28 * coat + cCavity * .3, .06, 1.);
  float wear = smoothstep(.62, .8, t.w * .8 + vn3(vObj * 2.3) * .4) * .35 * coat;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .41, .4), wear * .5);
  metalnessFactor = mix(metalnessFactor, .8, wear);
} else if (cPat == 3) {
  vec2 uv = cAxis(vObj, vObjN) * uRock;
  vec4 t = texture2D(tRock, uv), t2 = texture2D(tRock, uv * .21 + .37);
  normal = cBump(normal, uv, (t.xy + t2.xy * 1.3) - 1.15, 1.15);
  cCavity = clamp(t.z * .7 + t2.z * .5, 0., 1.);
  float sy = vObj.y * .55 + vn2(vObj.xz * .04) * 5. + t2.w * 3.;
  float strata = .5 + .5 * sin(sy) * smoothstep(1.6, .3, fwidth(sy));
  #ifndef BEDS
  diffuseColor.rgb *= (.62 + .5 * t.w + .3 * strata) * (1. - .6 * cCavity);
  #else
  // Rock laid down a bed at a time: hard beds stand proud and throw a shadow on the soft one below, each its own
  // colour, split top to bottom by fissures. Sized to be read at speed: metres, not millimetres.
  float steep = smoothstep(.75, .45, abs(vObjN.y));
  vec3 bp = vObj + cSeed * vec3(40., 9., 70.);
  float by = bp.y / 7.5 + (vn2(bp.xz * .022) - .5) * 1.5 + (t2.w - .5) * .55;
  float bi = floor(by), bf = by - bi, bw = fwidth(by);
  float h0 = h11(bi * 3.17 + 1.3), h1 = h11(bi * 3.17 + 4.47), hb = h11(bi * 3.17 - 1.87);
  float seen = smoothstep(.55, .16, bw) * steep;
  // The lip at the top of a bed that stands out from the one above it, and the shade under one that overhangs.
  float lip = smoothstep(.16 + bw, .0, 1. - bf) * step(h1, h0), under = smoothstep(.42 + bw, .0, 1. - bf) * step(h0, h1) * (h1 - h0);
  float thin = .5 + .5 * sin(by * 31. + t2.w * 7.);
  vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
  normal = normalize(normal + up * seen * (lip * .75 - under * .9 + (thin - .5) * .16));
  vec4 fs = texture2D(tRock, uv * vec2(1.7, .3) + .13);
  float fis = smoothstep(.45, .95, fs.z) * steep;
  vec3 bedc = mix(diffuseColor.rgb, h0 > .6 ? uPale : uDeep, (h0 > .6 ? .75 : h0 < .3 ? .7 : .12) * mix(.45, 1., seen));
  float light = .62 + .55 * vn3(bp * .021);
  diffuseColor.rgb = bedc * (.68 + .5 * t.w + .12 * thin * seen) * light * (1. - .55 * cCavity) * (1. - .8 * under * seen) * (1. + .35 * lip * seen) * (1. - .7 * fis);
  cCavity = clamp(max(cCavity, max(fis * .8, under * seen)), 0., 1.);
  // A seam of crystal runs through some of it, along the fissures and between the beds.
  float rich = smoothstep(.60, .74, vn3(bp * .013 + 7.));
  float vn = abs(vn2(uv * vec2(3.1, 2.2) + t2.xy * .8) - .5), vw = fwidth(vn);
  float vein = smoothstep(.035 + vw, .0, vn) * rich;
  totalEmissiveRadiance += uVein * (vein * (.6 + .6 * sin(vWP.x * .05 + vWP.z * .04 + uTime * 1.4)) + rich * .05);
  roughnessFactor = mix(roughnessFactor, .25, vein);
  #endif
} else if (cPat == 4) {
  vec2 uv = cAxis(vObj, vObjN) * uRock * 2.;
  vec4 t = texture2D(tRock, uv);
  normal = cBump(normal, uv, t.xy * 2. - 1., .5);
  cCavity = t.z * .6;
  diffuseColor.rgb *= (.7 + .5 * t.w) * (1. - .5 * cCavity);
} else if (cPat == 5) {
  // Woven cloth: a fine rib and a soft sheen.
  float rib = sin(vObj.x * 90.) * sin(vObj.y * 90.);
  diffuseColor.rgb *= .92 + .08 * rib;
  roughnessFactor = .82;
} else if (cPat == 10) {
  // Hexagonal scale armour.
  vec2 p = cAxis(vObj, vObjN) * 15.;
  vec2 r = vec2(1., 1.732), h = r * .5;
  vec2 a = mod(p, r) - h, b = mod(p - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  float e = max(abs(g.x), dot(abs(g), normalize(r)));
  float far = clamp(1.5 - fwidth(p.x) * 2.5, 0., 1.);
  cCavity = smoothstep(.4, .49, e) * far * .55;
  diffuseColor.rgb *= 1. - .7 * cCavity;
  roughnessFactor += cCavity * .3;
}
#ifdef WINDOWS
else if (cPat == 2) {
  vec3 an = abs(vObjN);
  if (an.y < .6) {
    // Four sorts of building: punched windows, ribbons of glass, curtain wall, and flats with balconies.
    float sort = floor(h11(cSeed * 51.3 + .17) * 3.999);
    bool rib = sort > .5 && sort < 1.5, flats = sort > 2.5;
    vec2 cell = sort < .5 ? vec2(3.1, 3.7) : rib ? vec2(6.2, 3.9) : flats ? vec2(5.2, 3.6) : vec2(2.5, 4.1);
    vec4 hole = sort < .5 ? vec4(.15, .24, .85, .88) : rib ? vec4(.02, .36, .98, .92) : flats ? vec4(.05, .06, .95, .9) : vec4(.04, .05, .96, .95);
    float deep = sort < .5 ? .7 : rib ? .5 : flats ? 1.9 : .16;
    vec2 w = vec2(an.x > an.z ? vObj.z : vObj.x, vObj.y);
    vec2 g = w / cell, id = floor(g), f = fract(g);
    vec2 fw = fwidth(g);
    float aa = max(fw.x, fw.y);
    float lod = smoothstep(.28, .9, aa);
    float face = an.x > an.z ? 3. : 9.;
    // Every dozen floors the machinery gets one to itself: louvres, and a line of light under them.
    float plant = step(h11(cSeed * 9.1) * 11., mod(id.y + floor(cSeed * 40.), 13.)) * step(mod(id.y + floor(cSeed * 40.), 13.), h11(cSeed * 9.1) * 11. + 1.);
    // Which way we are looking, in the wall's own terms: along it, up it, and into it.
    vec3 rd = an.x > an.z ? vec3(vRay.z, vRay.y, -vRay.x * sign(vObjN.x)) : vec3(vRay.x, vRay.y, -vRay.z * sign(vObjN.z));
    rd.z = max(rd.z, .06); rd /= rd.z;
    // Lights go out by the floor and by the block, not at random.
    float block = vn2(vec2(id.x * .11 + cSeed * 31. + face, id.y * .07));
    float r = h21(id + cSeed * 57. + face), r2 = h21(id * 1.7 + 3.1 + cSeed);
    float on = smoothstep(.62, .68, r * .62 + block * .62) * (1. - plant);
    vec3 warm = mix(vec3(1., .62, .28), vec3(.5, .82, 1.), step(.52, h11(floor(id.y * .25) + cSeed * 13.)));
    warm = mix(warm, vec3(1., .35, .75), step(.94, r2));
    // The opening, and the same opening seen through to the glass set back behind it.
    vec2 p0 = f, p1 = f + rd.xy * deep / cell;
    vec2 e0 = smoothstep(hole.xy - fw, hole.xy + fw, p0) * smoothstep(hole.zw + fw, hole.zw - fw, p0);
    vec2 e1 = smoothstep(hole.xy - fw, hole.xy + fw, p1) * smoothstep(hole.zw + fw, hole.zw - fw, p1);
    float open = e0.x * e0.y * (1. - plant), glass = open * e1.x * e1.y;
    vec3 room = vec3(0.);
    #ifdef ROOMS
    if (lod < .99 && on > .01) {
      // A real room behind the glass: walls, floor, ceiling lamps, somebody's furniture, worked out along the ray.
      vec2 q0 = clamp(p1, .001, .999) * cell; float D = 3.4 + 3.2 * r2;
      vec3 far3 = vec3(step(0., rd.xy) * cell, D);
      vec2 tt = (far3.xy - q0) / (rd.xy + sign(rd.xy) * 1e-4 + 1e-5);
      float tz = D, tm = min(tz, min(tt.x, tt.y));
      vec3 q = vec3(q0 + rd.xy * tm, tm); float back = 1. - q.z / (D * 1.7);
      vec3 paint = mix(vec3(.95, .86, .74), vec3(.45, .5, .62), step(.5, h11(r * 31.)));
      float lum;
      if (tm == tz) lum = .55 + .3 * step(.62, fract(q.x * .43 + r)) * step(1.1, q.y) * step(q.y, 2.5);
      else if (tm == tt.x) lum = .42;
      else lum = rd.y > 0. ? .5 + 3.2 * step(.36, fract(q.z * .55 + .2)) * step(abs(q.x / cell.x - .5), .22) : .24;
      room = warm * paint * lum * (.5 + .9 * back);
      // Something standing in it, dark against the light.
      vec2 s1 = q0 + rd.xy * D * .45; float sx = floor(s1.x * 1.7), tall = .5 + 1.5 * step(.6, h21(vec2(sx, r * 90.))) * h21(vec2(sx, r * 50.));
      if (D * .45 < tm && s1.y < tall && h21(vec2(sx, r * 17.)) > .35) room *= .16;
      float blind = step(.66, h11(r * 77.)) * step(1. - r2 * .7, f.y); room = mix(room, warm * .34 * (.8 + .2 * sin(f.y * 90.)), blind);
      room *= .75 + .9 * r2;
    }
    #else
    room = warm * (.35 + .8 * smoothstep(.1, 1., p1.y)) * (.5 + 1.1 * r2) * (1. - .7 * step(.62, h11(r * 77.)) * step(1. - r2 * .7, f.y));
    #endif
    vec3 lit = room * on * glass;
    // The sides of the opening catch what spills out.
    float reveal = open * (1. - e1.x * e1.y);
    lit += warm * on * reveal * .16;
    float rail = 0.;
    if (flats) { rail = open * step(f.y, .34) * max(step(.30, f.y), step(.55, fract(f.x * cell.x * 3.)) * (1. - lod)); lit *= 1. - rail; }
    vec3 avg = mix(vec3(1., .66, .36), vec3(.6, .8, 1.), step(.52, h11(cSeed * 13.))) * smoothstep(.35, .8, block) * .34;
    lit = mix(lit, uAlarm.rgb * dot(lit, vec3(.5)) * 1.5, uAlarm.a); avg = mix(avg, uAlarm.rgb * dot(avg, vec3(.5)), uAlarm.a);
    // A name in lights down one corner of some of them, and a sky lobby that never closes.
    float col0 = floor(h11(cSeed * 5.3 + face) * 6.) - 3., tag = step(.5, h11(cSeed * 3.7 + face)) * step(abs(id.x - col0), .5) * step(mod(id.y + floor(cSeed * 90.), 34.), 15.) * (1. - uAlarm.a);
    if (tag > .5) {
      vec2 gg = vec2(f.x, fract(id.y * .5 + f.y * .5)); vec2 gi = floor(gg * vec2(4., 5.));
      float ch = h21(gi + floor(id.y * .5) * 3.7 + cSeed * 77.), box = step(.12, gg.x) * step(gg.x, .88) * step(.12, gg.y) * step(gg.y, .88);
      vec3 ink = h11(cSeed * 21.) > .5 ? vec3(1., .16, .42) : vec3(.1, .85, 1.);
      float gl = step(.45, ch) * box;
      lit = ink * mix(gl * 2.6 + .1, 1.1, lod); avg = ink * .8; open = glass = rail = 0.;
    }
    totalEmissiveRadiance += mix(lit, avg, lod) * 1.5 + plant * warm * smoothstep(.1 + fw.y, .02, f.y) * .9;
    float g2 = mix(glass, .55 * (1. - plant), lod);
    float grime = .78 + .34 * vn2(vec2(w.x * .35, w.y * .03) + cSeed * 9.);
    float shade = 1. - .72 * reveal * (1. - lod) - .25 * smoothstep(.12, .0, abs(f.y - hole.w)) * (1. - lod);
    float louvre = plant * (.45 + .55 * step(.4, fract(f.y * 7.))) + 1. - plant;
    diffuseColor.rgb = mix(diffuseColor.rgb * (sort > 1.5 && !flats ? .4 : .72) * grime * shade * louvre, vec3(.012, .017, .026), g2);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.11, .12, .14), rail * (1. - lod));
    roughnessFactor = mix(.62, .08 + .1 * r2, g2);
    metalnessFactor = mix(metalnessFactor, .35, g2);
    // The bevel round each opening, so its edges take the light.
    vec2 lipN = (smoothstep(.07, .0, abs(p0 - hole.xy)) - smoothstep(.07, .0, abs(p0 - hole.zw))) * (1. - open) * (1. - lod);
    normal = normalize(normal + (viewMatrix * vec4(0., lipN.y, 0., 0.)).xyz * .5 + (vec3(r2, h11(r * 91.), 0.) - .5) * .035 * glass * (1. - lod));
    cCavity = reveal * (1. - lod) * .6;
  } else {
    vec2 uv = vObj.xz * .06;
    vec4 t = texture2D(tPanel, uv);
    cCavity = t.z;
    diffuseColor.rgb *= .6 + .4 * t.w;
  }
}
#endif
#ifdef DUST
{
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  float up = smoothstep(.35, .85, wn.y + (vn3(vWP * .12) - .5) * .5);
  diffuseColor.rgb = mix(diffuseColor.rgb, uDust.rgb, up * uDust.a);
  roughnessFactor = mix(roughnessFactor, .95, up * uDust.a);
  metalnessFactor *= 1. - up * uDust.a;
}
#endif
if (vMat.z > 0.) {
  totalEmissiveRadiance += (cPat == 8 ? diffuseColor.rgb : cTint) * vMat.z * (1. - .8 * cCavity);
  diffuseColor.rgb *= .25;
}
`;
