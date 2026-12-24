// One physically based material for everything solid, extended with what this game wants from it: per-vertex paint,
// metal and glow, armour panelling and rock detail mapped by position (no UVs to author), lit windows with rooms
// behind them, a coloured rim light so shapes read against busy skies, and the shared haze.

import * as THREE from 'three';
import { NOISE, SKY_PARS, useShared, type Shared } from './glsl.ts';
import { panelTexture, rockTexture } from './textures.ts';

export interface UberOpts {
  /** Lit windows (pattern 2). */
  windows?: boolean;
  /** Windows all one colour (somebody's armour, not somebody's office). */
  alarm?: THREE.ColorRepresentation;
  /** Paint slots (patterns 6 to 8) read these. */
  paint?: { a: THREE.Color; b: THREE.Color; glow: THREE.Color; metal: { value: number } };
  /** Metres one repeat of the panel texture covers. */
  panel?: number;
  rock?: number;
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
  key?: string;
  transparent?: boolean;
}

export class Materials {
  readonly panelTex: THREE.DataTexture;
  readonly rockTex: THREE.DataTexture;
  private made: THREE.Material[] = [];

  constructor(readonly shared: Shared, private parent: Materials | null = null) {
    this.panelTex = parent?.panelTex ?? panelTexture();
    this.rockTex = parent?.rockTex ?? rockTexture();
  }
  /** The same textures with their own list of materials, so a world can throw its own away without touching the rest. */
  fork(): Materials {
    return new Materials(this.shared, this);
  }

  uber(o: UberOpts = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: o.side ?? THREE.FrontSide, envMapIntensity: o.env ?? 1, transparent: o.transparent ?? false });
    const own: Record<string, THREE.IUniform> = {
      tPanel: { value: this.panelTex },
      tRock: { value: this.rockTex },
      uPanel: { value: 1 / (o.panel ?? 5) },
      uRock: { value: 1 / (o.rock ?? 18) },
      uRim: { value: o.rim ?? 0.6 },
      uFlash: { value: 0 },
      uKey: { value: o.key2 ?? 0 },
      uAlarm: { value: new THREE.Vector4(...new THREE.Color(o.alarm ?? '#ffffff').toArray(), o.alarm ? 1 : 0) },
      ...(o.uniforms ?? {}),
    };
    if (o.paint) Object.assign(own, { uPaintA: { value: o.paint.a }, uPaintB: { value: o.paint.b }, uPaintGlow: { value: o.paint.glow }, uPaintMetal: o.paint.metal });
    if (o.dust) Object.assign(own, { uDust: { value: new THREE.Vector4(...new THREE.Color(o.dust.color).toArray(), o.dust.amount) } });
    m.userData.u = own;
    const defs = [
      o.windows ? '#define WINDOWS' : '',
      o.paint ? '#define PAINTED' : '',
      o.field ? '#define FIELD' : '',
      o.dust ? '#define DUST' : '',
    ].join('\n');
    m.customProgramCacheKey = () => `cadets-uber|${defs}|${o.key ?? ''}|${o.vert ?? ''}|${o.frag ?? ''}`;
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
          vWP = (modelMatrix * cWP).xyz;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          ${defs}
          varying vec4 vMat; varying vec3 vObj, vObjN, vWP;
          #ifdef FIELD
          flat varying vec4 vInst;
          #endif
          uniform sampler2D tPanel, tRock;
          uniform float uPanel, uRock, uRim, uFlash, uKey, uBeat, uHeat;
          uniform vec3 uRimCol; uniform vec4 uAlarm;
          #ifdef PAINTED
          uniform vec3 uPaintA, uPaintB, uPaintGlow; uniform float uPaintMetal;
          #endif
          #ifdef DUST
          uniform vec4 uDust;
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
            outgoingLight += uRimCol * uRim * pow(1. - cNV, 3.5) * (.35 + .65 * clamp(cWN.y * .6 + .5, 0., 1.)) * (1. - cCavity * .7);
            outgoingLight += diffuseColor.rgb * uKey * (.25 + .75 * cNV * cNV);
            outgoingLight += uFlash * vec3(1.6, 1.5, 1.3) * (.35 + pow(1. - cNV, 2.));
          }
          #include <opaque_fragment>`,
        )
        .replace('#include <fog_fragment>', 'gl_FragColor.rgb = haze(gl_FragColor.rgb, vWP);');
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
  diffuseColor.rgb *= (.62 + .5 * t.w + .3 * strata) * (1. - .6 * cCavity);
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
    vec2 w = vec2(an.x > an.z ? vObj.z : vObj.x, vObj.y);
    vec2 cell = vec2(2.7 + floor(h11(cSeed * 7.7) * 3.) * .8, 3.7);
    vec2 g = w / cell, id = floor(g), f = fract(g);
    vec2 fw = fwidth(g);
    float aa = max(fw.x, fw.y);
    float lod = smoothstep(.28, .9, aa);
    float face = an.x > an.z ? 3. : 9.;
    // Lights go out by the floor and by the block, not at random.
    float block = vn2(vec2(id.x * .11 + cSeed * 31. + face, id.y * .07));
    float r = h21(id + cSeed * 57. + face);
    float on = smoothstep(.62, .68, r * .62 + block * .62);
    vec2 e = smoothstep(vec2(.06) - fw, vec2(.06) + fw + .01, f) * smoothstep(vec2(.06) - fw, vec2(.06) + fw + .01, 1. - f);
    float spand = smoothstep(.2 - fw.y, .2 + fw.y + .01, f.y);
    float glass = e.x * e.y * spand;
    // A room: brighter by the ceiling lamps, darker at the back, somebody's furniture.
    float r2 = h21(id * 1.7 + 3.1 + cSeed);
    vec3 v = normalize(vWP - cameraPosition);
    vec2 par = f + vec2(dot(v, an.x > an.z ? vec3(0,0,1) : vec3(1,0,0)), v.y) * .35;
    float lamp = .4 + 1.0 * smoothstep(.2, 1., par.y) * (.75 + .25 * sin(par.x * 9. + r2 * 20.));
    float blind = step(.62, h11(r * 77.)) * step(1. - r2 * .7, f.y);
    lamp *= 1. - .75 * blind;
    vec3 warm = mix(vec3(1., .62, .28), vec3(.5, .82, 1.), step(.52, h11(floor(id.y * .25) + cSeed * 13.)));
    warm = mix(warm, vec3(1., .35, .75), step(.94, r2));
    vec3 lit = warm * on * max(.08, lamp) * (.5 + 1.3 * r2);
    vec3 avg = mix(vec3(1., .66, .36), vec3(.6, .8, 1.), step(.52, h11(cSeed * 13.))) * smoothstep(.35, .8, block) * .34;
    lit = mix(lit, uAlarm.rgb * dot(lit, vec3(.5)) * 1.5, uAlarm.a); avg = mix(avg, uAlarm.rgb * dot(avg, vec3(.5)), uAlarm.a);
    totalEmissiveRadiance += mix(lit * glass, avg, lod) * 1.5;
    float g2 = mix(glass, .55, lod);
    diffuseColor.rgb = mix(diffuseColor.rgb * .55, vec3(.012, .017, .026), g2);
    roughnessFactor = mix(.62, .08 + .1 * r2, g2);
    metalnessFactor = mix(metalnessFactor, .35, g2);
    normal = normalize(normal + (vec3(r2, h11(r * 91.), 0.) - .5) * .035 * glass * (1. - lod));
    cCavity = (1. - e.x * e.y) * (1. - lod) * .5;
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
