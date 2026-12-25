// Shader pieces every material shares: noise, the sky's colour in any direction, and the haze that blends the world
// into that same sky (so nothing ever pops against the horizon).

import * as THREE from 'three';

/** Uniforms shared by reference: set once a frame, seen by every material. */
export interface Shared {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uNadir: { value: THREE.Color };
  uGlow: { value: THREE.Color };
  /** x density, y how fast it thins with height, z its base height, w the most it can hide (1 all). */
  uFog: { value: THREE.Vector4 };
  uFogTint: { value: THREE.Color };
  uRimCol: { value: THREE.Color };
  /** How far scenery is drawn; it rises out of the haze over the last stretch. */
  uFar: { value: number };
  /** 0..1 the music's beat and how hot the action is, for lights that pulse. */
  uBeat: { value: number };
  uHeat: { value: number };
  /** Lightning over everything, 0..1. */
  uBolt: { value: number };
}

export const newShared = (): Shared => ({
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uZenith: { value: new THREE.Color(0.1, 0.2, 0.5) },
  uHorizon: { value: new THREE.Color(0.8, 0.5, 0.3) },
  uNadir: { value: new THREE.Color(0.1, 0.1, 0.1) },
  uGlow: { value: new THREE.Color(1, 0.5, 0.2) },
  uFog: { value: new THREE.Vector4(0.001, 0.004, 0, 1) },
  uFogTint: { value: new THREE.Color(1, 1, 1) },
  uRimCol: { value: new THREE.Color(0.3, 0.5, 1) },
  uFar: { value: 1600 },
  uBeat: { value: 0 },
  uHeat: { value: 0 },
  uBolt: { value: 0 },
});

export const NOISE = /* glsl */ `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm2(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn2(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.1; a*=.5; } return s; }
float fbm3(vec3 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn3(p); p=p*2.03+vec3(3.1,1.7,5.3); a*=.5; } return s; }
`;

export const SKY_PARS = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uNadir, uGlow, uFogTint;
uniform vec4 uFog;
uniform float uTime, uBolt;
/** The sky's own colour in a direction, before clouds and planets. */
vec3 skyBase(vec3 d){
  float h = d.y;
  vec3 c = mix(uHorizon, uZenith, pow(clamp(h * 1.15, 0., 1.), .55));
  c = mix(c, uNadir, pow(clamp(-h * 1.6, 0., 1.), .6));
  float s = max(dot(d, uSunDir), 0.);
  c += uGlow * (pow(s, 5.) * .32 + pow(s, 40.) * .7) * smoothstep(-.35, .1, h);
  return c + uBolt * vec3(.35, .42, .6) * (.4 + .6 * clamp(h + .4, 0., 1.));
}
vec3 haze(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition;
  float dist = length(v);
  vec3 d = v / max(dist, .001);
  float k = uFog.y * v.y;
  float thick = uFog.x * exp(-uFog.y * clamp(cameraPosition.y - uFog.z, -200., 2000.)) * dist * (abs(k) > .0005 ? (1. - exp(-clamp(k, -8., 8.))) / k : 1.);
  float a = (1. - exp(-thick)) * uFog.w;
  vec3 dir = normalize(vec3(d.x, d.y * .55 + .015, d.z));
  return mix(col, skyBase(dir) * uFogTint, clamp(a, 0., 1.));
}
`;

/** Copies the shared uniforms into a material's own list. */
export function useShared(u: Record<string, THREE.IUniform>, s: Shared) {
  for (const k of Object.keys(s) as (keyof Shared)[]) u[k] = s[k] as THREE.IUniform;
  return u;
}

/** A plain shader material that knows the sky and the haze. */
export function skyMaterial(s: Shared, p: THREE.ShaderMaterialParameters & { fragmentShader: string; vertexShader: string }): THREE.ShaderMaterial {
  const uniforms = useShared({ ...(p.uniforms ?? {}) }, s);
  return new THREE.ShaderMaterial({ ...p, uniforms, fragmentShader: NOISE + SKY_PARS + p.fragmentShader });
}
