// The skies: one dome, a different shader for each world. Planets, rings, auroras, clouds and distant skylines are all
// worked out per pixel from the direction you're looking, so they stay sharp at any size.

import * as THREE from 'three';
import type { WorldId } from '../core/tracks.ts';
import { skyMaterial, type Shared } from './glsl.ts';

const HELP = /* glsl */ `
varying vec3 vDir;
uniform float uMood;
/** A sphere hanging in the sky: xyz its surface normal facing us, w 1 inside. q comes back scaled to its radius. */
vec4 orb(vec3 d, vec3 c, float r, out vec2 q){
  vec3 u = normalize(cross(vec3(0., 1., 0.), c)), v = cross(c, u);
  float f = dot(d, c);
  q = vec2(dot(d, u), dot(d, v)) / (r * max(f, .001));
  float l = dot(q, q);
  if (f < 0. || l > 1.) return vec4(0.);
  float z = sqrt(1. - l);
  return vec4(normalize(u * q.x + v * q.y - c * z), 1.);
}
float stars(vec3 d, float n){
  vec3 p = d * n; vec3 i = floor(p), f = fract(p) - .5;
  float h = h31(i);
  vec3 o = (vec3(h31(i + 3.), h31(i + 5.), h31(i + 9.)) - .5) * .6;
  return step(.965, h) * smoothstep(.16, .0, length(f - o)) * (.4 + 6. * pow(h31(i + 11.), 8.)) * (.75 + .25 * sin(uTime * 3. + h * 90.));
}
`;

const HALCYON = /* glsl */ `
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyBase(d);
  float night = uMood;
  c += stars(d, 130.) * smoothstep(.15, .6, d.y) * (1. - night) * .8;
  // A ringed giant, half sunk in the haze.
  vec2 q; vec3 pc = normalize(vec3(-.42, .36, -.82)); float pr = .27;
  vec4 o = orb(d, pc, pr, q);
  vec3 u = normalize(cross(vec3(0., 1., 0.), pc)), v = cross(pc, u);
  vec2 qq = vec2(dot(d, u), dot(d, v)) / pr; float f = dot(d, pc);
  float ca = cos(.42), sa = sin(.42); vec2 rq = mat2(ca, sa, -sa, ca) * qq; rq.y *= 4.2;
  float rr = length(rq);
  float band = smoothstep(1.28, 1.34, rr) * smoothstep(2.35, 2.2, rr) * (.55 + .45 * sin(rr * 34.) * sin(rr * 11.)) * step(0., f);
  band *= 1. - .85 * smoothstep(1.82, 1.85, rr) * smoothstep(1.92, 1.89, rr);
  bool front = (mat2(ca, sa, -sa, ca) * qq).y < 0.;
  float vis = (1. - night) * smoothstep(.02, .3, d.y);
  vec3 ringC = vec3(1., .72, .52) * band * .55 * vis;
  if (o.w > .5) {
    float lat = (mat2(ca, sa, -sa, ca) * q).y;
    float bands = fbm2(vec2(lat * 7. + fbm2(q * 3.) * .7, 3.)) ;
    vec3 pcCol = mix(vec3(.95, .55, .42), vec3(.55, .30, .52), bands);
    float li = clamp(dot(o.xyz, normalize(vec3(.75, .2, .5))), 0., 1.);
    float limb = pow(1. - clamp(dot(o.xyz, -pc), 0., 1.), 3.);
    vec3 p = pcCol * (li * 1.0 + .03) + vec3(1., .5, .35) * limb * li * .9;
    c = mix(c, p + c * .5, vis * .92);
    if (front) c += ringC;
  } else c += ringC * .9;
  // Clouds in long sheets, lit from under by the sun.
  if (d.y > -.02) {
    vec2 p = d.xz / (d.y + .13) * vec2(.55, 1.05);
    float n = fbm2(p * .8 + vec2(uTime * .006, 0.));
    float w = fbm2(p * 2.6 + n * 2.2 + vec2(uTime * .012, 0.));
    float cov = mix(.52, .30, night);
    float a = smoothstep(cov, cov + .3, n * .75 + w * .35) * smoothstep(-.01, .14, d.y) * smoothstep(1., .35, d.y);
    float s = max(dot(d, uSunDir), 0.);
    vec3 lit = mix(vec3(.20, .17, .40), vec3(1.8, .66, .34), pow(s, 3.5) * .9 + .12 * w);
    lit = mix(lit, vec3(.05, .05, .10) + vec3(.35, .12, .28) * (1. - d.y) * .7, night) + uBolt * vec3(.5, .55, .8) * w;
    c = mix(c, lit, a * .82);
  }
  // The rest of the city, all the way to the horizon.
  float az = atan(d.x, -d.z);
  for (int k = 0; k < 3; k++) {
    float fk = float(k), sc = 34. + fk * 26.;
    float col = floor(az * sc), h1 = h11(col + fk * 91.), hh = (.03 + .15 * h1 * h1 * (1. - fk * .22)) + .012 * h11(floor(az * sc * 3.) + 7.);
    float spire = step(.86, h1) * smoothstep(.12, .0, abs(fract(az * sc) - .5)) * .06;
    float top = hh + spire;
    if (d.y < top && d.y > -.4) {
      vec3 b = mix(vec3(.045, .025, .07), skyBase(vec3(d.x, .03, d.z)), .82 - fk * .2);
      vec2 g = vec2(az * sc * 9., d.y * 420.);
      float on = step(.72, h21(floor(g))) * step(.25, fract(g.x)) * step(.35, fract(g.y)) * step(h21(floor(g * .13) + fk), .55);
      b += on * mix(vec3(1., .6, .25), vec3(.4, .8, 1.), step(.6, h1)) * .55 * smoothstep(-.12, .03, d.y);
      c = mix(c, b, smoothstep(-.35, -.05, d.y) * .97);
      if (k == 2) break;
    }
  }
  // The sun, sitting on the rooftops.
  float s = dot(d, uSunDir);
  if (night < .5) c += vec3(5., 2.3, .9) * smoothstep(.99905, .9996, s) * smoothstep(-.02, .02, d.y);
  gl_FragColor = vec4(c, 1.);
}`;

const HALO = /* glsl */ `
/** The ringworld from inside: a ray against a cylinder far bigger than the scene. */
vec3 ringworld(vec3 d, vec3 ax, vec3 off, float w, float tone, inout float mask){
  vec3 o = off; vec3 dp = d - ax * dot(d, ax), op = o - ax * dot(o, ax);
  float a = dot(dp, dp), b = 2. * dot(dp, op), cc = dot(op, op) - 1.;
  float disc = b * b - 4. * a * cc;
  if (disc < 0.) return vec3(0.);
  float t = (-b + sqrt(disc)) / (2. * a);
  if (t < 0.) return vec3(0.);
  vec3 p = o + d * t; float h = dot(p, ax);
  vec3 u = normalize(cross(ax, vec3(.3, .1, 1.))), v = cross(ax, u);
  float an = atan(dot(p, v), dot(p, u));
  float br = .8 * vn2(vec2(an * 5., h * 3.)) + .5 * vn2(vec2(an * 21., h * 16.)) + .34 * vn2(vec2(an * 70., h * 60.)) + .16 * vn2(vec2(an * 240., h * 190.));
  float gone = smoothstep(.78, .86, br + .12 * sin(an * 3.));
  float e = smoothstep(w, w * .985, abs(h));
  mask = e * (1. - gone);
  if (mask <= 0.) return vec3(0.);
  // Continents and seas on the inside, city lights where it's dark, a bright rim wall.
  vec2 m = vec2(an * 26., h * 26.);
  float land = smoothstep(.45, .55, fbm2(m));
  float cloud = smoothstep(.5, .75, fbm2(m * 1.7 + 4.));
  vec3 n = -normalize(p - ax * h);
  float li = clamp(dot(n, uSunDir) * .7 + .3, 0., 1.);
  vec3 g = mix(vec3(.05, .16, .30), mix(vec3(.13, .22, .10), vec3(.40, .33, .22), fbm2(m * 2.)), land);
  g = mix(g, vec3(.85, .88, .92), cloud * .8) * (li * 1.2 + .02);
  float grid = step(.93, h21(floor(m * 9.))) * land * (1. - li);
  g += vec3(1., .62, .25) * grid * .8;
  float rim = smoothstep(w * .93, w * .95, abs(h));
  g = mix(g, vec3(.42, .45, .5) * (li + .12) * (.7 + .3 * step(.5, fract(an * 160.))), rim);
  g += vec3(1.8, .55, .12) * smoothstep(.74, .785, br + .12 * sin(an * 3.)) * (1. - gone) * .5;
  // Seen through a hundred thousand kilometres of its own air.
  g = mix(g, vec3(.16, .34, .62) * (.25 + li), .42 * (1. - rim));
  return g * tone;
}
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyBase(d) * .55;
  float neb = fbm3(d * 2.4 + 3.), neb2 = fbm3(d * 5.5 + neb * 2.);
  vec3 n1 = mix(vec3(.07, .16, .34), vec3(.42, .10, .22), smoothstep(.35, .7, neb2));
  n1 = mix(n1, vec3(.05, .20, .24), uMood * .6);
  c += n1 * pow(smoothstep(.30, .82, neb * .7 + neb2 * .45), 1.6) * 1.5;
  c += (stars(d, 120.) + stars(d + .3, 210.) * .6) * vec3(.85, .92, 1.1) * 1.5;
  float s = max(dot(d, uSunDir), 0.);
  float m1 = 0., m2 = 0.;
  vec3 r1 = ringworld(d, normalize(vec3(.92, .30, .24)), vec3(.0, -.80, .05), .105, 1., m1);
  // The planet: fills the bottom of the sky.
  vec2 q; vec3 pc = normalize(vec3(.46, -.34, -.82)); float pr = .80;
  vec4 o = orb(d, pc, pr, q);
  float ang = acos(clamp(dot(d, pc), -1., 1.)), R = atan(pr);
  vec3 air = mix(vec3(.25, .55, 1.), vec3(1., .55, .25), pow(s, 3.));
  float lum = smoothstep(-.35, .55, dot(normalize(d - pc * dot(d, pc)), uSunDir) + .25 - uMood * .35);
  if (m1 > 0. && o.w < .5) c = mix(c, r1 + c * .1, m1);
  if (o.w > .5) {
    vec2 g = q * 2.3 + vec2(uTime * .0012, 0.);
    float land = fbm2(g * 1.6 + 9.);
    float cl = smoothstep(.44, .78, fbm2(g * 2.4 + fbm2(g * 5.) * .9 + vec2(uTime * .002, 0.)));
    float storm = length(g - vec2(-.4, 1.4)); float sw = fbm2(vec2(atan(g.y - 1.4, g.x + .4) * 2.2 + storm * 7., storm * 6.));
    cl = max(cl, smoothstep(.55, .1, storm) * smoothstep(.3, .6, sw));
    vec3 sea = vec3(.015, .07, .16), soil = mix(vec3(.10, .14, .06), vec3(.36, .22, .12), fbm2(g * 6.));
    vec3 p = mix(sea, soil, smoothstep(.5, .56, land));
    p = mix(p, vec3(.92, .95, 1.), cl);
    float li = clamp(dot(o.xyz, uSunDir) * 1.5 + .42 - uMood * .5, 0., 1.);
    float term = smoothstep(0., .35, li) * smoothstep(.7, .2, li);
    p = p * li * 1.25 + vec3(1., .35, .12) * term * .22;
    float lights = step(.90, h21(floor(g * 95.))) * smoothstep(.54, .60, land) * smoothstep(.55, .75, fbm2(g * 9.)) * (1. - cl);
    p += vec3(1., .66, .3) * lights * (1. - smoothstep(0., .2, li)) * 1.6;
    float limb = pow(clamp(length(q), 0., 1.), 7.);
    p = mix(p, air * (lum * 1.7 + .03), limb * .85);
    c = p;
  } else {
    float g = exp(-(ang - R) * 26.) * .95 + exp(-(ang - R) * 90.) * 1.2;
    c += air * g * (lum * 1.3 + .02);
  }
  // The star: small, white and merciless.
  c += vec3(14., 12., 9.5) * smoothstep(.99955, .99985, s) + vec3(1., .85, .6) * pow(s, 700.) * 2. + vec3(.5, .45, .5) * pow(s, 60.) * .35;
  gl_FragColor = vec4(c, 1.);
}`;

const ABYSS = /* glsl */ `
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyBase(d);
  float storm = uMood;
  float hi = smoothstep(.0, .4, d.y);
  c += (stars(d, 140.) + stars(d + .4, 90.) * .7) * vec3(.7, .95, 1.) * hi * (1. - storm);
  // Two moons, one with weather.
  vec2 q; vec3 pc = normalize(vec3(.40, .40, -.82));
  vec4 o = orb(d, pc, .185, q);
  if (o.w > .5) {
    float li = clamp(dot(o.xyz, normalize(vec3(-.55, .5, .45))) * 1.1 + .05, 0., 1.);
    float cr = fbm2(q * 4. + 2.) * .6 + fbm2(q * 11.) * .4;
    vec3 p = mix(vec3(.42, .62, .70), vec3(.92, 1., .95), cr) * li;
    p += vec3(.15, 1., .8) * smoothstep(.56, .62, fbm2(q * 7. + 20.)) * (1. - li) * .5;
    // The air in front of it is lit too: its night side is sky, not a hole.
    c = mix(c, p * 1.25 + c * .82, (1. - storm * .8));
  } else {
    float a = acos(clamp(dot(d, pc), -1., 1.)) - .183;
    c += vec3(.25, .7, .75) * (exp(-a * 16.) * .32 + exp(-a * 60.) * .4) * (1. - storm * .7);
  }
  vec3 pc2 = normalize(vec3(-.62, .27, -.74));
  o = orb(d, pc2, .055, q);
  if (o.w > .5) c = c * .8 + vec3(1., .55, .75) * (clamp(dot(o.xyz, normalize(vec3(.6, .4, .5))), 0., 1.) * 1.1 + .04) * (.7 + .5 * fbm2(q * 5.));
  // Aurora: curtains folding down the sky.
  if (d.y > .02 && storm < .5) {
    vec3 a = vec3(0.);
    for (int i = 0; i < 14; i++) {
      float h = .55 + float(i) * .055;
      vec2 p = d.xz / (d.y + .08) * h;
      float w = vn2(p * .55 + vec2(uTime * .03, 0.)) * 2.4 + uTime * .02;
      float f = abs(sin(p.x * .75 + w * 2.6 + p.y * .32));
      float k = pow(1. - f, 9.) * (.45 + .55 * vn2(vec2(p.x * 7., p.y * 2. + uTime * .4)));
      a += k * mix(vec3(.05, 1., .55), vec3(.75, .18, 1.), float(i) / 13.);
    }
    c += a * .085 * smoothstep(.04, .3, d.y) * smoothstep(1.1, .45, d.y);
  }
  // Clouds: a low bank on the horizon, or the whole roof when the storm's in.
  if (d.y > -.02) {
    vec2 p = d.xz / (d.y + .1);
    float n = fbm2(p * .55 + vec2(uTime * .02 * (1. + storm * 3.), 0.)), w = fbm2(p * 1.7 + n * 2.6);
    float a = mix(smoothstep(.48, .85, n * .6 + w * .5) * smoothstep(.4, .05, d.y), smoothstep(.25, .6, n * .6 + w * .5), storm);
    float fl = pow(max(0., vn2(vec2(floor(uTime * 7.) * .7, 3.)) - .62) * 2.6, 2.) * smoothstep(.75, .1, distance(p * .12, vec2(sin(floor(uTime * .6) * 4.), -1.)));
    vec3 cl = mix(vec3(.03, .09, .13), vec3(.07, .20, .24), w) + vec3(.6, .75, 1.) * (uBolt + fl * storm) * w * w;
    c = mix(c, cl, a * smoothstep(-.02, .08, d.y) * .9);
  }
  gl_FragColor = vec4(c, 1.);
}`;

const EMBER = /* glsl */ `
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyBase(d);
  float dusk = uMood;
  c += stars(d, 140.) * smoothstep(.2, .7, d.y) * dusk * 1.1;
  // The moon that came apart: half of it still round, the rest strung across the sky.
  vec3 pc = normalize(vec3(-.36, .46, -.81)); float pr = .245;
  vec3 u = normalize(cross(vec3(0., 1., 0.), pc)), v = cross(pc, u);
  vec2 qq = vec2(dot(d, u), dot(d, v)) / pr; float f = dot(d, pc);
  vec3 ls = normalize(vec3(.62, .35, .55));
  if (f > 0. && abs(qq.x) < 5.5 && abs(qq.y) < 4.) {
    float a = .55, ca = cos(a), sa = sin(a);
    vec2 e = mat2(ca, sa, -sa, ca) * qq;
    // Chunks: cells that drift apart the further they are from the core.
    float pull = smoothstep(-.15, 3.6, e.x);
    vec2 g = (e - vec2(pull * 1.2, 0.)) / mix(.30, .19, pull), ip = floor(g), fp = fract(g);
    float d1 = 9., d2 = 9.; vec2 id = vec2(0.), off = vec2(0.);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 k = vec2(i, j), o = h22(ip + k) * .8 + .1; vec2 r = k + o - fp; float l = dot(r, r) * (.8 + .5 * h21(ip + k)); if (l < d1) { d2 = d1; d1 = l; id = ip + k; off = r; } else if (l < d2) d2 = l; }
    float gap = sqrt(d2) - sqrt(d1);
    float body = step(length(qq), 1.) * step(e.x, .1 + .25 * h21(id));
    float trail = step(.12, e.x) * step(abs(e.y + .12 * sin(e.x * 1.4)), (.95 - e.x * .1) * (.25 + .75 * h21(id + 4.))) * step(h21(id + 9.), .92 - pull * .55) * step(length(e), 5.);
    float solid = max(body * smoothstep(.0, .05 + .1 * h21(id), gap + (1. - smoothstep(-.7, .1, e.x)) * .2), trail * smoothstep(.10 + pull * .34, .18 + pull * .36, gap));
    if (solid > 0.) {
      vec3 n = normalize(u * qq.x * .8 + v * qq.y * .8 - pc * sqrt(max(.1, 1. - min(1., dot(qq, qq) * .64))));
      n = normalize(n + (u * off.x + v * off.y) * -(.35 + .9 * trail));
      float li = clamp(dot(n, ls), 0., 1.);
      float cr = fbm2(e * 7.);
      vec3 p = mix(vec3(.55, .50, .55), vec3(1., .93, .84), cr) * (li * 1.05 + .05);
      p += vec3(2.2, .5, .1) * smoothstep(.22, .02, gap) * smoothstep(-.6, .4, e.x) * .8;
      c = mix(c, p + c * .42, solid * (.9 - .35 * pull) * smoothstep(.0, .2, d.y));
    }
    float dust = exp(-abs(e.y) * 2.4) * smoothstep(-.4, .8, e.x) * smoothstep(5.5, 1., e.x);
    c += vec3(1., .72, .5) * dust * .13 * (.4 + fbm2(e * 3.));
  }
  // High torn cloud and, low down, a wall of dust with mountains in it.
  if (d.y > 0.) {
    vec2 p = d.xz / (d.y + .16);
    float n = fbm2(p * vec2(.35, 1.1) + vec2(uTime * .008, 0.)), w = fbm2(p * vec2(1.2, 3.) + n * 2.);
    float a = smoothstep(.5, .85, n * .55 + w * .5) * smoothstep(.02, .2, d.y);
    float s = max(dot(d, uSunDir), 0.);
    vec3 cl = mix(mix(vec3(1.05, .98, .94), vec3(.62, .26, .46), dusk), vec3(1.7, 1.0, .55), pow(s, 3.));
    c = mix(c, cl, a * .5 * smoothstep(.95, .4, d.y));
  }
  float az = atan(d.x, -d.z);
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float x = az * (5. + fk * 5.) + fk * 17.;
    float mesa = smoothstep(.38, .56, vn2(vec2(x, fk))) * (.6 + .4 * vn2(vec2(x * 4., 2.))) ;
    float top = (.035 + .10 * mesa + .012 * vn2(vec2(x * 14., 1.))) * (1. - fk * .24);
    if (d.y < top && d.y > -.3) {
      float st = .85 + .15 * sin(d.y * 420. + vn2(vec2(x * 3., 7.)) * 4.);
      vec3 b = mix(vec3(.50, .24, .16), vec3(.20, .10, .26), dusk) * st;
      c = mix(c, mix(b, skyBase(vec3(d.x, .02, d.z)), .72 - fk * .2), .95);
    }
  }
  float s = dot(d, uSunDir);
  c += mix(vec3(11., 8.5, 5.5), vec3(8., 3., 1.), dusk) * smoothstep(.9989, .9995, s) * smoothstep(-.03, .02, d.y);
  gl_FragColor = vec4(c, 1.);
}`;

const FRAG: Record<WorldId, string> = { halcyon: HALCYON, halo: HALO, abyss: ABYSS, ember: EMBER };

/** One per renderer, kept: its shaders would otherwise be built again for every world. */
const bakers = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  constructor(shared: Shared, world: WorldId, mood: number) {
    this.mat = skyMaterial(shared, {
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uMood: { value: mood } },
      // Always at the far plane, wherever the camera is.
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader: HELP + FRAG[world],
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.mat);
    this.mesh.frustumCulled = false;
    // Last of the solid things, so hidden sky costs nothing.
    this.mesh.renderOrder = 50;
  }

  /** Reflections for glossy things: this sky, seen from the middle, blurred for every roughness. */
  bake(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    let pm = bakers.get(renderer);
    if (!pm) bakers.set(renderer, (pm = new THREE.PMREMGenerator(renderer)));
    const sc = new THREE.Scene();
    const was = this.mesh.parent;
    sc.add(this.mesh);
    const rt = pm.fromScene(sc, 0, 0.1, 10, { size: 128 });
    was?.add(this.mesh);
    return rt;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
