// Fire, sparks, smoke, debris, lightning and tracer. Particles live on the graphics card: spawning one writes a few
// numbers into a ring and the shader works out where it is for the rest of its life. Beams are camera-facing ribbons,
// rebuilt each frame from whatever is in flight.

import * as THREE from 'three';
import { skyMaterial, type Shared } from './glsl.ts';

export const FX = { spark: 0, fire: 1, glow: 2, chunk: 3, ring: 4, smoke: 5, star: 6 } as const;

const STRIDE = 16;

export class Particles {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private head = 0;
  private lo = Infinity;
  private hi = -1;
  private mat: THREE.ShaderMaterial;
  now = 0;
  private c = new THREE.Color();

  constructor(shared: Shared, readonly cap: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new Float32Array(cap * STRIDE);
    for (let i = 0; i < cap; i++) this.data[i * STRIDE + 7] = -100;
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    this.buf.onUpload(() => {
      this.lo = Infinity;
      this.hi = -1;
    });
    g.setAttribute('aP', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); // place, life
    g.setAttribute('aV', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); // speed, birth
    g.setAttribute('aC', new THREE.InterleavedBufferAttribute(this.buf, 4, 8)); // colour, kind
    g.setAttribute('aS', new THREE.InterleavedBufferAttribute(this.buf, 4, 12)); // size from, to, drag, seed
    g.instanceCount = cap;
    this.mat = skyMaterial(shared, {
      uniforms: { uNow: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec4 aP, aV, aC, aS; uniform float uNow; varying vec2 vQ; varying vec4 vC; varying vec3 vK; varying vec3 vW;
        void main(){
          float t = uNow - aV.w, u = t / aP.w;
          if (u < 0. || u >= 1.) { gl_Position = vec4(0., 0., -9., 1.); return; }
          float k = aC.w, dr = max(aS.z, .001);
          float go = (1. - exp(-dr * t)) / dr;
          vec3 p = aP.xyz + aV.xyz * go;
          if (k < .5 || (k > 2.5 && k < 3.5)) p.y -= 14. * t * t;
          if (k > 4.5 && k < 5.5) p.y += 2.5 * t;
          float s = mix(aS.x, aS.y, k > .5 && k < 1.5 ? 1. - pow(1. - u, 2.6) : u);
          vec4 mv = viewMatrix * vec4(p, 1.);
          // Nothing fills the lens: whatever comes past the camera shrinks as it does.
          s *= clamp((-mv.z - 1.5) / 10., 0., 1.);
          vec2 q = position.xy;
          vQ = q;
          if (k < .5) { // stretched along its flight
            vec3 vel = (viewMatrix * vec4(aV.xyz * exp(-dr * t) - vec3(0., 28. * t, 0.), 0.)).xyz;
            vec2 d = normalize(vel.xy + vec2(1e-4));
            float l = clamp(length(vel) * .022, 1., 9.);
            q = d * q.y * l + vec2(d.y, -d.x) * q.x;
            s *= 1. - u * .8;
          } else { float a = aS.w * 6.283 + t * (aS.w - .5) * (k > 2.5 && k < 3.5 ? 16. : 2.4); q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; }
          mv.xy += q * s;
          vC = aC; vK = vec3(u, aS.w, s); vW = p;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uNow; varying vec2 vQ; varying vec4 vC; varying vec3 vK; varying vec3 vW;
        void main(){
          float k = vC.w, u = vK.x, r = length(vQ); vec3 c; float a = 0.;
          if (k < .5) { float e = max(0., 1. - abs(vQ.x)) * max(0., 1. - vQ.y * vQ.y); c = (vC.rgb * e + e * e * e) * 3.4 * (1. - u * u); }
          else if (k < 1.5) {
            // A ball of fire: billowing, white in the heart, then soot with embers in it.
            float n = fbm2(vQ * 1.6 + vK.y * 40. + vec2(0., -u * 1.4)), n2 = vn2(vQ * 4.5 - vK.y * 17.);
            float d = r + (n - .5) * 1.0 + (n2 - .5) * .22;
            float body = 1. - smoothstep(.62, .82, d);
            float heat = clamp((1. - d) * 1.5 - u * 1.75 + .45, 0., 1.);
            vec3 f = mix(vec3(.035, .025, .03), vC.rgb * 1.5, smoothstep(.02, .4, heat));
            f = mix(f, vC.rgb * vec3(3.4, 2.6, 1.6) + .3, smoothstep(.35, .75, heat));
            f = mix(f, vec3(7., 6., 4.4), smoothstep(.75, 1., heat));
            // Lit from above like a cartoon cloud.
            f += vec3(.13, .11, .12) * smoothstep(.0, .7, vQ.y + n * .5) * (1. - heat);
            a = body * (1. - smoothstep(.55, 1., u)); c = f * a; a *= mix(.25, .92, smoothstep(.15, .5, u));
          }
          else if (k < 2.5) { float e = max(0., 1. - r); c = vC.rgb * (e * e * 1.6 + pow(e, 6.) * 4.) * (1. - u) * (1. - u); }
          else if (k < 3.5) { vec2 q = abs(vQ); float s = step(max(q.x + q.y * .4, q.y), .5 + .3 * sin(vK.y * 50.)); c = vC.rgb * s * (.25 + .5 * step(0., vQ.x + vQ.y)) + vec3(4., 1.4, .3) * s * smoothstep(.45, .0, u); a = s * (1. - smoothstep(.8, 1., u)); c *= a; }
          else if (k < 4.5) { float w = .30 * (1. - u) + .02; float e = smoothstep(w, 0., abs(r - .84 + w)); c = vC.rgb * e * 3.2 * pow(1. - u, 1.6); }
          else if (k < 5.5) { float n = fbm2(vQ * 1.4 + vK.y * 30.); a = (1. - smoothstep(.35, 1., r + (n - .5) * .8)) * .42 * smoothstep(0., .1, u) * pow(1. - u, 1.3); c = vC.rgb * a * (.7 + .5 * vQ.y); }
          else { vec2 q = abs(vQ); float e = max(0., 1. - r); c = vC.rgb * (pow(e, 3.) * 2. + smoothstep(.05, .0, min(q.x, q.y)) * e * e * 4.) * (1. - u); }
          gl_FragColor = vec4(c, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
  }

  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, r: number, g: number, b: number, drag = 1.5, wait = 0) {
    const i = this.head;
    this.head = (i + 1) % this.cap;
    const d = this.data;
    const o = i * STRIDE;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = life;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = this.now + wait;
    d[o + 8] = r;
    d[o + 9] = g;
    d[o + 10] = b;
    d[o + 11] = kind;
    d[o + 12] = from;
    d[o + 13] = to;
    d[o + 14] = drag;
    d[o + 15] = Math.random();
    this.lo = Math.min(this.lo, i);
    this.hi = Math.max(this.hi, i);
  }

  /** A whole explosion: flash, fireball, shock ring, sparks, chunks and smoke. `v` is what it was moving at; a small `hang` keeps it up the road with you. */
  burst(p: THREE.Vector3, v: THREE.Vector3, size: number, color: THREE.ColorRepresentation, density = 1, chunks = true, hang = 1) {
    const c = this.c.set(color);
    const R = () => Math.random() * 2 - 1;
    this.add(FX.glow, p.x, p.y, p.z, v.x, v.y, v.z, 0.24, size * 2.4, size * 1.1, 1.5, 0.95, 0.5, 0.8 * hang);
    this.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.17, size * 4.2, size * 1.8, c.r * 1.3 + 0.45, c.g * 1.3 + 0.45, c.b * 1.3 + 0.45, 0.8 * hang);
    this.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.42, size * 0.5, size * 4.4, c.r + 0.35, c.g + 0.3, c.b + 0.25, 0.8 * hang);
    const n = Math.round(7 * density);
    for (let i = 0; i < n; i++) this.add(FX.fire, p.x + R() * size * 0.5, p.y + R() * size * 0.5, p.z + R() * size * 0.5, v.x * (1 - 0.2 * hang) + R() * size * 3.2, v.y * (1 - 0.2 * hang) + R() * size * 3.2, v.z * (1 - 0.2 * hang) + R() * size * 3.2, 0.5 + Math.random() * 0.55, size * 0.35, size * (0.9 + Math.random() * 0.8), 1.15 + c.r * 0.3, 0.42 + c.g * 0.22, 0.1 + c.b * 0.2, 1.6 * hang);
    const s = Math.round(20 * density);
    for (let i = 0; i < s; i++) this.add(FX.spark, p.x, p.y, p.z, v.x + R() * size * 17, v.y + R() * size * 15 + size * 5, v.z + R() * size * 17, 0.35 + Math.random() * 0.6, 0.16 + size * 0.03, 0.05, 0.6 + c.r, 0.4 + c.g * 0.9, 0.2 + c.b, 1.3 * hang);
    if (!chunks) return;
    const k = Math.round(9 * density);
    for (let i = 0; i < k; i++) this.add(FX.chunk, p.x, p.y, p.z, v.x + R() * size * 8, v.y + R() * size * 7 + size * 3.5, v.z + R() * size * 8, 0.8 + Math.random() * 0.7, size * (0.08 + Math.random() * 0.16), size * 0.07, 0.12 + c.r * 0.3, 0.11 + c.g * 0.3, 0.13 + c.b * 0.3, 0.5);
    for (let i = 0; i < 4 * density; i++) this.add(FX.smoke, p.x + R() * size, p.y + R() * size, p.z + R() * size, v.x * (1 - 0.4 * hang) + R() * 5, v.y * (1 - 0.4 * hang) + 4, v.z * (1 - 0.4 * hang) + R() * 5, 1.1 + Math.random() * 0.7, size * 0.8, size * 2.2, 0.16, 0.13, 0.16, hang);
  }

  /**
   * What a big kill leaves in the air after the first flash, set off in order: a hot core, two or three smaller blasts
   * working through it, a second slower ring, and burning pieces that arc away trailing fire and smoke.
   */
  wreckage(p: THREE.Vector3, v: THREE.Vector3, size: number, color: THREE.ColorRepresentation, density = 1) {
    const c = this.c.set(color);
    const R = () => Math.random() * 2 - 1;
    const P = Math.max(2, Math.round(3 * density));
    for (let i = 0; i < P; i++) {
      const w = 0.09 + i * 0.1 + Math.random() * 0.05;
      const x = p.x + v.x * w + R() * size * 0.9;
      const y = p.y + v.y * w + R() * size * 0.7;
      const z = p.z + v.z * w + R() * size * 0.9;
      this.add(FX.star, x, y, z, v.x, v.y, v.z, 0.12, size * 1.9, size, 2.4, 1.8, 1.1, 0.3, w);
      for (let j = 0; j < 2; j++) this.add(FX.fire, x, y, z, v.x + R() * size * 2, v.y + R() * size * 2 + size, v.z + R() * size * 2, 0.55 + Math.random() * 0.3, size * 0.3, size * (0.8 + Math.random() * 0.5), 1.4, 0.55, 0.16, 0.5, w);
      this.add(FX.ring, x, y, z, v.x, v.y, v.z, 0.3, size * 0.2, size * 2, c.r + 0.3, c.g + 0.25, c.b + 0.2, 0.3, w);
    }
    this.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.75, size * 0.4, size * 7.5, c.r * 0.7 + 0.1, c.g * 0.7 + 0.1, c.b * 0.7 + 0.1, 0.2, 0.07);
    // Pieces: one lump each, and puffs laid along the arc it's going to take.
    const n = Math.round(6 * density);
    for (let i = 0; i < n; i++) {
      const vx = v.x + R() * size * 6;
      const vy = v.y + (0.6 + Math.random()) * size * 3.4;
      const vz = v.z + R() * size * 6;
      this.add(FX.chunk, p.x, p.y, p.z, vx, vy, vz, 1.5, size * 0.2, size * 0.13, 0.14 + c.r * 0.2, 0.12 + c.g * 0.2, 0.13 + c.b * 0.2, 0.45);
      const m = density > 0.6 ? 8 : 5;
      for (let j = 1; j <= m; j++) {
        const t = (j / m) * 1.15;
        const go = (1 - Math.exp(-0.45 * t)) / 0.45;
        const x = p.x + vx * go;
        const y = p.y + vy * go - 14 * t * t;
        const z = p.z + vz * go;
        this.add(j < m * 0.6 ? FX.fire : FX.smoke, x, y, z, v.x * 0.8, v.y * 0.8 + 2, v.z * 0.8, 0.55, size * 0.13, size * 0.34, j < m * 0.6 ? 1.4 : 0.2, j < m * 0.6 ? 0.55 : 0.17, j < m * 0.6 ? 0.15 : 0.18, 0.45, t);
      }
    }
  }

  flush(now: number) {
    this.now = now;
    this.mat.uniforms.uNow.value = now;
    if (this.hi < 0) return;
    // The range keeps growing until the graphics card has actually had it, so a frame that's never drawn loses nothing.
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(this.lo * STRIDE, (this.hi - this.lo + 1) * STRIDE);
    this.buf.needsUpdate = true;
  }
  clear() {
    for (let i = 0; i < this.cap; i++) this.data[i * STRIDE + 7] = -100;
    this.lo = 0;
    this.hi = this.cap - 1;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

export const BEAM = { bolt: 0, zap: 1, orb: 2, ray: 3, wake: 4, sun: 5, trail: 6 } as const;

/** Ribbons from A to B that always face the camera: tracer, lightning, orbs, beams of light. */
export class Beams {
  readonly mesh: THREE.Mesh;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private c: THREE.InstancedBufferAttribute;
  private n = 0;
  private g = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;

  constructor(shared: Shared, readonly cap = 460) {
    const g = this.g;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.c = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('aA', this.a);
    g.setAttribute('aB', this.b);
    g.setAttribute('aCol', this.c);
    this.mat = skyMaterial(shared, {
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 aA, aB, aCol; varying vec2 vQ; varying vec4 vC; varying float vL;
        void main(){
          vec4 a = viewMatrix * vec4(aA.xyz, 1.), b = viewMatrix * vec4(aB.xyz, 1.);
          float w = aA.w; vec4 p = mix(a, b, position.y);
          if (aCol.w > 1.5 && aCol.w < 2.5) { p = a; p.xy += (position.xy * vec2(1., 2.) - vec2(0., 1.)) * w; vL = 1.; }
          else {
            // Keep both ends in front of the lens.
            a.z = min(a.z, -.2); b.z = min(b.z, -.2); p = mix(a, b, position.y);
            vec3 d = b.xyz - a.xyz; vec3 s = normalize(cross(d + 1e-5, p.xyz)); 
            // Anything that runs past the lens tapers as it does, or a wingtip trail fills the screen.
            p.xyz += s * position.x * w * clamp(-p.z / 8., 0., 1.); vL = length(d) / w; }
          vQ = position.xy; vC = aCol; gl_Position = projectionMatrix * p; vC.w += aB.w * .001;
        }`,
      fragmentShader: `
        varying vec2 vQ; varying vec4 vC; varying float vL;
        void main(){
          float k = floor(vC.w + .01), seed = fract(vC.w) * 1000.; float x = abs(vQ.x), v = clamp(vQ.y, 0., 1.); vec3 c;
          if (k < .5) { float e = smoothstep(0., .12, v) * smoothstep(1., .75, v); c = (vC.rgb * pow(max(0., 1. - x), 2.) * 2.4 + smoothstep(.34, .1, x) * 4.) * e * (.25 + .75 * v); }
          else if (k < 1.5) {
            float t = floor(uTime * 24.) + seed; float o = 0., am = .5;
            for (int i = 0; i < 4; i++) { o += (vn2(vec2(v * (4. + vL * .16) * exp2(float(i)) , t + float(i) * 9.)) - .5) * am; am *= .55; }
            o *= smoothstep(0., .08, v) * smoothstep(1., .92, v) * 1.5; float d = abs(vQ.x * .5 - o * .5);
            c = vC.rgb * (.012 / (d + .012)) * 2.2 + smoothstep(.022, .0, d) * 6.; c *= smoothstep(1., .7, x);
          }
          else if (k < 2.5) { vec2 q = vec2(vQ.x, vQ.y * 2. - 1.); float r = length(q); float a = atan(q.y, q.x);
            c = vC.rgb * (pow(max(0., 1. - r), 2.) * 2.2 + smoothstep(.09, .0, abs(r - .42 - .03 * sin(a * 5. + uTime * 22. + seed))) * 2.6) + smoothstep(.30, .12, r) * vec3(3.5); }
          else if (k > 5.5) { c = vC.rgb * pow(max(0., 1. - x), 1.4) * v * 1.5; } // a soft ribbon, no white in it
          else if (k > 4.5) {
            // Daybreak: a solid column of sun with a surface to it. Round (the pattern squeezes toward its edges), boiling,
            // cut by dark seams, brightest where it's thinnest at the rim, with a tight corona and nothing soft about it.
            float y = v * vL, body = smoothstep(1., .97, x / .74); vec2 q = vec2(asin(clamp(vQ.x / .74, -1., 1.)) * 1.1 + uTime * 1.6, y * .75 + uTime * 9.);
            float g = vn2(q * vec2(2.6, 1.1) + vn2(q * vec2(1.3, .6)) * 2.4), g2 = vn2(q * vec2(7., 2.6) + g * 3.);
            float seam = smoothstep(.16, .0, abs(g - .5)) * (.5 + .5 * g2), hot = smoothstep(.45, .8, g * .65 + g2 * .4);
            float limb = pow(clamp(x / .74, 0., 1.), 5.);
            vec3 skin = mix(vC.rgb * .9, vC.rgb * 2.2 + .35, hot) * (1. - .72 * seam) + vC.rgb * vec3(1.6, 1.3, 1.) * limb * 1.6;
            float ray = pow(vn2(vec2(y * 1.6 - uTime * 7., sign(vQ.x) * 5.)), 3.) * 3.;
            c = skin * body + vC.rgb * (1. - body) * exp(-(x - .74) * (15. - 9. * clamp(ray, 0., 1.))) * (.5 + ray);
            c *= smoothstep(1., .55, v) * (1. + 1.2 * exp(-y * 1.4)); }
          else if (k > 3.5) { // The hole a craft leaves in the air: thin lines streaming back through it.
            float id = floor((vQ.x + 1.) * 7.), h = h11(id * 3.7 + seed); float line = smoothstep(.5, .0, abs(fract((vQ.x + 1.) * 7.) - .5));
            float s = fract(v * 2.2 + uTime * (2.2 + h) + h); c = vC.rgb * line * pow(s, 3.) * smoothstep(0., .12, v) * smoothstep(1., .7, v) * (1. - x * x) * 1.5; }
          else { float n = .75 + .25 * vn2(vec2(vQ.x * 3., v * vL * .5 - uTime * 24.)); c = vC.rgb * pow(max(0., 1. - x), 1.6) * 2. * n + smoothstep(.5, .1, x) * 3.2 * n; }
          gl_FragColor = vec4(min(c, vec3(14.)), 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 61;
  }
  begin() {
    this.n = 0;
  }
  add(kind: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, r: number, g: number, b: number, seed = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++ * 4;
    const A = this.a.array as Float32Array;
    const Bb = this.b.array as Float32Array;
    const C = this.c.array as Float32Array;
    A[i] = ax;
    A[i + 1] = ay;
    A[i + 2] = az;
    A[i + 3] = w;
    Bb[i] = bx;
    Bb[i + 1] = by;
    Bb[i + 2] = bz;
    Bb[i + 3] = (seed * 131) % 900;
    C[i] = r;
    C[i + 1] = g;
    C[i + 2] = b;
    C[i + 3] = kind;
  }
  end() {
    this.g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const x of [this.a, this.b, this.c]) {
      x.clearUpdateRanges();
      x.addUpdateRange(0, this.n * 4);
      x.needsUpdate = true;
    }
  }
  dispose() {
    this.g.dispose();
    this.mat.dispose();
  }
}

/** Drifting motes in the air round the camera, streaking with speed: rain, spores, embers, ice, dust. */
export class Motes {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(shared: Shared, n: number, look: { color: THREE.ColorRepresentation; size: number; fall: number; streak: number; glow: number }) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(n * 4);
    for (let i = 0; i < s.length; i++) s[i] = Math.random();
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(s, 4));
    g.instanceCount = n;
    this.mat = skyMaterial(shared, {
      uniforms: { uVel: { value: new THREE.Vector3() }, uLook: { value: new THREE.Vector4(look.size, look.fall, look.streak, look.glow) }, uCol: { value: new THREE.Color(look.color) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec4 aR; uniform vec3 uVel; uniform vec4 uLook; uniform float uTime2; varying vec2 vQ; varying float vF;
        void main(){
          vec3 box = vec3(70., 44., 70.);
          vec3 p = aR.xyz * box + vec3(sin(uTime2 * .6 + aR.w * 40.) * 2., -uTime2 * uLook.y * (.6 + .8 * aR.w), cos(uTime2 * .5 + aR.w * 70.) * 2.);
          p = mod(p - cameraPosition, box) - box * .5 + cameraPosition;
          vec3 st = (uVel * -1. + vec3(0., -uLook.y, 0.)) * .5 * uLook.z;
          vec4 a = viewMatrix * vec4(p, 1.), b = viewMatrix * vec4(p + st, 1.);
          vec2 d = b.xy - a.xy; float l = length(d); d = l > .001 ? d / l : vec2(0., 1.);
          float w = uLook.x * (.5 + aR.w);
          vec4 m = mix(a, b, position.y * .5 + .5);
          m.xy += vec2(d.y, -d.x) * position.x * w + d * position.y * w;
          vQ = position.xy; vF = smoothstep(33., 20., -a.z) * smoothstep(1.5, 5., -a.z) / (1. + l * .35);
          gl_Position = projectionMatrix * m;
        }`,
      fragmentShader: 'uniform vec3 uCol; uniform vec4 uLook; varying vec2 vQ; varying float vF; void main(){ float e = max(0., 1. - vQ.x * vQ.x) * max(0., 1. - vQ.y * vQ.y); gl_FragColor = vec4(uCol * e * vF * uLook.w, 1.); }',
    });
    this.mat.uniforms.uTime2 = shared.uTime;
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 59;
  }
  /** How fast the camera is moving through them. */
  move(v: THREE.Vector3) {
    (this.mat.uniforms.uVel.value as THREE.Vector3).copy(v).multiplyScalar(0.02);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
