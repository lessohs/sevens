// Everything that flies: sweat, blood, sparks, water, dust, electricity, and the streaks behind a fast fist.

import * as THREE from 'three';

const N = 700, DECALS = 48;
type Kind = 'sweat' | 'blood' | 'spark' | 'water' | 'dust' | 'arc' | 'glow' | 'ring';
const KIND: Record<Kind, number> = { sweat: 0, water: 0, blood: 1, spark: 2, arc: 2, dust: 3, glow: 4, ring: 5 };

interface Bolt { from: () => THREE.Vector3; to: () => THREE.Vector3; t: number; life: number; w: number }

export class Fx {
  readonly group = new THREE.Group();
  /** One lamp that's always there, dark, and flares up on big impacts. */
  readonly flare = new THREE.PointLight(0xffffff, 0, 7, 2);
  gore = true;
  /** Share of particles to draw, for slower machines. */
  amount = 1;
  private i = 0;
  private pos = new Float32Array(N * 3);
  private vel = new Float32Array(N * 3);
  private data = new Float32Array(N * 4); // size, age 0..1, kind, stretch
  private col = new Float32Array(N * 3);
  private life = new Float32Array(N);
  private age = new Float32Array(N).fill(9);
  private grav = new Float32Array(N);
  private drag = new Float32Array(N);
  private geo = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;
  private decals: THREE.InstancedMesh;
  private di = 0;
  private bolts: Bolt[] = [];
  private boltGeo = new THREE.BufferGeometry();
  private boltPos = new Float32Array(6 * 24 * 6 * 3);
  private trails: { p: THREE.Vector3[]; on: number; col: THREE.Color; w: number }[] = [];
  private trailGeo = new THREE.BufferGeometry();
  private trailPos = new Float32Array(4 * 16 * 3 * 3);
  private trailCol = new Float32Array(4 * 16 * 3 * 3);
  private flareT = 0;
  private flareK = 0;

  constructor() {
    const g = this.geo, dyn = (a: Float32Array, n: number) => { const b = new THREE.InstancedBufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('at', dyn(this.pos, 3)); g.setAttribute('vel', dyn(this.vel, 3)); g.setAttribute('dat', dyn(this.data, 4)); g.setAttribute('col', dyn(this.col, 3));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec3 at, vel, col; attribute vec4 dat; varying vec2 vP; varying vec3 vC; varying vec2 vK; varying float vN;
        void main() { vP = position.xy; vC = col; vK = vec2( dat.z, dat.y ); if ( dat.y >= 1. ) { gl_Position = vec4( 2., 2., 2., 1. ); return; }
          vec4 c = viewMatrix * vec4( at, 1. ); vec3 v = ( viewMatrix * vec4( vel, 0. ) ).xyz; float sp = length( v.xy ); vec2 d = sp > .01 ? v.xy / sp : vec2( 0., 1. ); float s = dat.x, nr = -c.z; if ( dat.z < 1.5 ) s = min( s, nr * .009 ); float len = s + min( sp * dat.w, dat.z < 1.5 ? nr * .05 : .5 );
          if ( dat.z > 3.5 ) { d = vec2( 0., 1. ); len = s; } c.xy += d * position.y * len + vec2( d.y, -d.x ) * position.x * s; vN = smoothstep( .18, .55, -c.z ); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vP; varying vec3 vC; varying vec2 vK; varying float vN;
        void main() { float r = length( vP ), a = vK.y, k = vK.x; vec3 c = vC; float al;
          if ( k < .5 ) { al = smoothstep( 1., .5, r ) * ( 1. - a * a ); float h = smoothstep( .55, .1, length( vP - vec2( -.25, .35 ) ) ); gl_FragColor = vec4( c * ( .10 + .9 * h + .5 * smoothstep( .5, .95, r ) ) * al, al * .30 ) * vN; }
          else if ( k < 1.5 ) { al = smoothstep( 1., .7, r ) * ( 1. - a * a * a ); float h = smoothstep( .4, .1, length( vP - vec2( -.3, .35 ) ) ); gl_FragColor = vec4( ( c + h * .35 ) * al, al ) * vN; }
          else if ( k < 2.5 ) { al = pow( max( 0., 1. - r ), 1.4 ) * ( 1. - a ); gl_FragColor = vec4( c * al * 7., 0. ); }
          else if ( k < 3.5 ) { al = pow( max( 0., 1. - r ), 1.6 ) * ( 1. - a ) * .22 * vN; gl_FragColor = vec4( c * al, al ); }
          else if ( k < 4.5 ) { al = pow( max( 0., 1. - r ), 2.6 ) * ( 1. - a ) * ( 1. - a ); float sx = pow( max( 0., 1. - abs( vP.y ) * 14. ), 2. ) * max( 0., 1. - abs( vP.x ) ) + pow( max( 0., 1. - abs( vP.x ) * 18. ), 2. ) * max( 0., 1. - abs( vP.y ) ) * .6; gl_FragColor = vec4( c * ( al * 3. + sx * ( 1. - a ) * 1.6 ), 0. ); }
          else { float w = smoothstep( .22, 0., abs( r - .3 - .6 * sqrt( a ) ) ) * ( 1. - a ) * ( 1. - a ); gl_FragColor = vec4( c * w * 1.4, 0. ); } }`,
    });
    for (let i = 0; i < N; i++) this.data[i * 4 + 1] = 1;
    const m = new THREE.Mesh(g, this.mat);
    m.frustumCulled = false; m.renderOrder = 8;

    const dg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ map: splat(), color: 0x3a0302, roughness: 0.12, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), DECALS);
    this.decals.frustumCulled = false; this.decals.receiveShadow = true; this.decals.renderOrder = 1;
    this.clear();

    this.boltGeo.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.boltGeo.setDrawRange(0, 0);
    const bm = new THREE.Mesh(this.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 6.5, 10), side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    bm.frustumCulled = false; bm.renderOrder = 8;

    for (let i = 0; i < 4; i++) this.trails.push({ p: Array.from({ length: 16 }, () => new THREE.Vector3()), on: 0, col: new THREE.Color(), w: 0.05 });
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 3).setUsage(THREE.DynamicDrawUsage));
    const ix: number[] = [];
    for (let k = 0; k < 4; k++) for (let i = 0; i < 15; i++) { const a = (k * 16 + i) * 3; for (const e of [0, 1]) ix.push(a + e, a + e + 1, a + e + 3, a + e + 1, a + e + 4, a + e + 3); }
    this.trailGeo.setIndex(ix);
    const tm = new THREE.Mesh(this.trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    tm.frustumCulled = false; tm.renderOrder = 6;
    this.flare.position.set(0, 1.5, 0);
    this.group.add(m, this.decals, bm, tm, this.flare);
  }

  private one(k: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: number, grav = 9.8, stretch = 0.02, drag = 0.4) {
    const i = this.i;
    this.i = (i + 1) % N;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.data.set([size, 0, KIND[k], stretch], i * 4);
    C.set(color); this.col.set([C.r, C.g, C.b], i * 3);
    this.life[i] = life; this.age[i] = 0; this.grav[i] = grav; this.drag[i] = drag;
  }

  /** A burst from a point, mostly along a direction. */
  burst(k: Kind, at: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, spread: number, size: number, life: number, color: number, grav = 9.8, stretch = 0.02) {
    n = Math.round(n * this.amount);
    for (let j = 0; j < n; j++) {
      const s = speed * (0.3 + Math.random() * 0.9), r = () => (Math.random() + Math.random() - 1) * spread * speed;
      this.one(k, at.x + r() * 0.01, at.y + r() * 0.01, at.z + r() * 0.01, dir.x * s + r(), dir.y * s + r(), dir.z * s + r(), size * (0.4 + Math.random() * Math.random() * 1.4), life * (0.5 + Math.random() * 0.8), color, grav, stretch);
    }
  }

  private eye = new THREE.Vector3(0, 9, 0);
  /** Flashes right in front of your eyes are kept small, or they'd hide the whole fight. */
  private close(at: THREE.Vector3) { return Math.min(1, Math.max(0.12, (at.distanceTo(this.eye) - 0.1) / 0.8)); }
  glow(at: THREE.Vector3, size: number, life: number, color: number) { this.one('glow', at.x, at.y, at.z, 0, 0, 0, size * this.close(at), life, color, 0, 0, 0); }
  ring(at: THREE.Vector3, size: number, life: number, color: number) { this.one('ring', at.x, at.y, at.z, 0, 0, 0, size * this.close(at), life, color, 0, 0, 0); }

  light(at: THREE.Vector3, color: number, k: number, life: number) {
    this.flare.position.copy(at); this.flare.color.set(color);
    this.flareT = life; this.flareK = (k * this.close(at)) / life;
  }

  strike(at: THREE.Vector3, dir: THREE.Vector3, heavy: boolean, head: boolean, hurt: number) {
    this.burst('sweat', at, dir, heavy ? 46 : 20, heavy ? 3.6 : 2.4, 0.45, heavy ? 0.0085 : 0.006, 0.7, 0xdfeaff);
    if (this.gore && (head || heavy) && Math.random() < 0.35 + hurt) {
      this.burst('blood', at, dir, heavy ? 26 : 9, heavy ? 3.2 : 2, 0.42, heavy ? 0.011 : 0.008, 0.9, 0x5a0503);
      for (let i = 0; i < (heavy ? 3 : 1); i++) this.splat(at.x + dir.x * (0.4 + Math.random() * 1.2) + (Math.random() - 0.5) * 0.7, at.z + dir.z * (0.4 + Math.random() * 1.2) + (Math.random() - 0.5) * 0.7, 0.12 + Math.random() * (heavy ? 0.4 : 0.18));
    }
    this.glow(at, heavy ? 0.3 : 0.17, heavy ? 0.1 : 0.07, 0xfff0d8);
    this.burst('dust', at, dir, heavy ? 4 : 1, 1.6, 0.6, 0.1, 0.4, 0x8c96a6, -0.2, 0);
    if (heavy) { this.ring(at, 0.34, 0.16, 0x51607a); this.light(A.copy(at).addScaledVector(dir, -0.45).setY(at.y + 0.18), 0xffe2c0, 9, 0.12); }
  }

  guard(at: THREE.Vector3, dir: THREE.Vector3, heavy: boolean) {
    this.burst('spark', at, dir, heavy ? 22 : 10, heavy ? 3.4 : 2.4, 0.8, 0.006, 0.28, 0xffb060, 6, 0.035);
    this.burst('sweat', at, dir, 10, 1.8, 0.7, 0.006, 0.5, 0xdfeaff);
    this.glow(at, heavy ? 0.24 : 0.15, 0.09, 0xffc080);
  }

  parry(at: THREE.Vector3, toward: THREE.Vector3) {
    this.burst('spark', at, toward, 60, 5, 0.9, 0.007, 0.45, 0xffe08a, 5, 0.045);
    this.ring(at, 0.75, 0.3, 0xffd070); this.glow(at, 0.7, 0.2, 0xffe6b0); this.light(at, 0xffd890, 40, 0.22);
  }

  splash(x: number, z: number, k: number) {
    A.set(x, 0.02, z);
    const n = Math.round(10 * k);
    for (let i = 0; i < n * this.amount; i++) { const a = Math.random() * 6.283, s = (0.4 + Math.random()) * k * 1.1; this.one('water', x, 0.03, z, Math.cos(a) * s, 0.7 + Math.random() * 1.4 * k, Math.sin(a) * s, 0.004 + Math.random() * 0.006, 0.45, 0xd2e4ff, 9.8, 0.015); }
    if (k > 1.2) this.burst('dust', A, UP, 14, 0.9, 1.4, 0.4, 0.9, 0xaebccc, -0.1, 0);
  }

  spray(at: THREE.Vector3, dir: THREE.Vector3, n: number, color = 0xffb060) { this.burst('spark', at, dir, n, 3.4, 0.7, 0.006, 0.4, color, 7, 0.04); }

  bolt(from: () => THREE.Vector3, to: () => THREE.Vector3, life: number, w = 0.012) {
    if (this.bolts.length < 6) this.bolts.push({ from, to, t: 0, life, w });
  }

  /** Follow a hand or foot this frame; strength 0 lets the streak die. */
  trail(k: number, at: THREE.Vector3, on: number, color: number, w: number) {
    const t = this.trails[k];
    if (t.on <= 0.01 && on > 0) t.p.forEach((p) => p.copy(at));
    t.on = on > 0 ? on : t.on * 0.8;
    t.col.set(color); t.w = w;
    for (let i = 15; i > 0; i--) t.p[i].copy(t.p[i - 1]);
    t.p[0].copy(at);
  }

  splat(x: number, z: number, size: number) {
    if (Math.abs(x) > 4.4 || Math.abs(z) > 4.4) return;
    M.makeRotationY(Math.random() * 6.283).scale(A.set(size, 1, size * (0.6 + Math.random() * 0.6))).setPosition(x, 0.004, z);
    this.decals.setMatrixAt(this.di, M);
    this.di = (this.di + 1) % DECALS;
    this.decals.instanceMatrix.needsUpdate = true;
  }

  clear() {
    M.makeScale(0, 0, 0);
    for (let i = 0; i < DECALS; i++) this.decals.setMatrixAt(i, M);
    this.decals.instanceMatrix.needsUpdate = true;
    this.age.fill(9);
  }

  update(dt: number, cam: THREE.Camera) {
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= this.life[i]) { this.data[i * 4 + 1] = 1; continue; }
      this.age[i] += dt;
      const j = i * 3, k = this.data[i * 4 + 2], d = Math.exp(-this.drag[i] * dt);
      this.vel[j] *= d; this.vel[j + 2] *= d; this.vel[j + 1] = this.vel[j + 1] * d - this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.006 && k < 2.5) { if (k > 1.5) { this.pos[j + 1] = 0.006; this.vel[j + 1] *= -0.4; } else this.age[i] = this.life[i]; }
      this.data[i * 4 + 1] = Math.min(1, this.age[i] / this.life[i]);
    }
    for (const a of ['at', 'vel', 'dat', 'col']) this.geo.attributes[a].needsUpdate = true;
    this.eye.setFromMatrixPosition(cam.matrixWorld);
    this.flareT = Math.max(0, this.flareT - dt);
    this.flare.intensity = this.flareT * this.flareK;
    this.drawBolts(dt, cam);
    this.drawTrails(cam);
  }

  private drawBolts(dt: number, cam: THREE.Camera) {
    let n = 0;
    const P = this.boltPos, eye = E.setFromMatrixPosition(cam.matrixWorld);
    this.bolts = this.bolts.filter((b) => (b.t += dt) < b.life);
    for (const b of this.bolts) {
      const a = A.copy(b.from()), z = B.copy(b.to()), len = a.distanceTo(z), side = S.copy(z).sub(a).cross(D.copy(eye).sub(a)).normalize(), up = U.copy(side).cross(D.copy(z).sub(a)).normalize(), k = 1 - b.t / b.life;
      for (let s = 0; s < 1; s++) {
        let px = a.x, py = a.y, pz = a.z;
        for (let i = 1; i <= 22; i++) {
          const t = i / 22, j = Math.sin(t * Math.PI) * Math.min(0.16, len * 0.09), u = (Math.random() - 0.5) * 2 * j, v = (Math.random() - 0.5) * 2 * j;
          const x = a.x + (z.x - a.x) * t + side.x * u + up.x * v, y = a.y + (z.y - a.y) * t + side.y * u + up.y * v, q = a.z + (z.z - a.z) * t + side.z * u + up.z * v, w = b.w * k * (0.6 + Math.random() * 0.8);
          const sx = side.x * w, sy = side.y * w, sz = side.z * w;
          P.set([px - sx, py - sy, pz - sz, px + sx, py + sy, pz + sz, x + sx, y + sy, q + sz, px - sx, py - sy, pz - sz, x + sx, y + sy, q + sz, x - sx, y - sy, q - sz], n); n += 18;
          px = x; py = y; pz = q;
        }
      }
    }
    this.boltGeo.setDrawRange(0, n / 3);
    if (n) this.boltGeo.attributes.position.needsUpdate = true;
  }

  private drawTrails(cam: THREE.Camera) {
    const eye = E.setFromMatrixPosition(cam.matrixWorld);
    this.trails.forEach((t, k) => {
      for (let i = 0; i < 16; i++) {
        const o = (k * 16 + i) * 9, a = t.p[i], b = t.p[Math.min(15, i + 1)];
        S.copy(a).sub(b).cross(D.copy(eye).sub(a));
        if (S.lengthSq() > 1e-10) S.normalize(); else S.set(0, 0, 0);
        const w = t.w * Math.min(1, 0.25 + i / 5) * (1 - i / 16) * Math.min(1, t.on * 2), c = t.on * (1 - i / 16) ** 1.8 * Math.min(1, i / 4); // soft where it leaves the hand
        this.trailPos.set([a.x - S.x * w, a.y - S.y * w, a.z - S.z * w, a.x, a.y, a.z, a.x + S.x * w, a.y + S.y * w, a.z + S.z * w], o);
        this.trailCol.set([0, 0, 0, t.col.r * c, t.col.g * c, t.col.b * c, 0, 0, 0], o);
      }
    });
    this.trailGeo.attributes.position.needsUpdate = true; this.trailGeo.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const m = o.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose(); } });
    this.decals.dispose();
  }
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), C = new THREE.Color();

function splat(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  for (let i = 0; i < 60; i++) { const a = Math.random() * 6.283, d = Math.random() ** 1.6 * 54, r = Math.max(0.8, (1 - d / 60) * 15 * Math.random()); g.beginPath(); g.ellipse(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r * (1 + d / 40), r, a, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  return t;
}
