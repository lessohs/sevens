// The arc behind a fast hand, foot or weapon, painted: white at the edge, the fighter's colours behind it, ragged where
// the brush leaves. A weapon's arc is the surface it really swept, from partway up the blade to the tip. It's kept by the
// clock of the fight, not by frames, so it's the same length on any screen and hangs in the air while a blow lands.

import * as THREE from 'three';
import { NOISE, PAINT } from './ink.ts';
import type { FighterId } from './roster.ts';

const KEEP = 28, CUTS = 30;
interface Arc { tip: THREE.Vector3[]; root: THREE.Vector3[]; age: Float32Array; n: number; on: boolean; blade: boolean; wide: number; long: number; mesh: THREE.Mesh; pos: Float32Array; at: Float32Array; u: Record<string, THREE.IUniform>; seed: number }
const V = () => new THREE.Vector3();
const A = V(), B = V(), C = V(), D = V(), E = V();
const curve = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number, out: THREE.Vector3) => {
  const t2 = t * t, t3 = t2 * t, w = [-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2];
  return out.set(0, 0, 0).addScaledVector(a, w[0]).addScaledVector(b, w[1]).addScaledVector(c, w[2]).addScaledVector(d, w[3]);
};

export class Arcs {
  readonly group = new THREE.Group();
  private arcs: Arc[] = [];

  constructor() {
    const ix: number[] = [];
    for (let i = 0; i < CUTS - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    for (let k = 0; k < 4; k++) {
      const pos = new Float32Array(CUTS * 6), at = new Float32Array(CUTS * 8), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('at', new THREE.BufferAttribute(at, 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix);
      const u = { cA: { value: new THREE.Color() }, cB: { value: new THREE.Color() }, blade: { value: 0 }, seed: { value: 0 } };
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, blending: THREE.NoBlending, uniforms: u,
        vertexShader: 'attribute vec4 at; varying vec4 vA; void main() { vA = at; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1. ); }',
        // vA: how old (0 to 1), across (0 at the root, 1 at the edge), how much of it there's room for near the eye, and how far from an end
        fragmentShader: `uniform vec3 cA, cB; uniform float blade, seed; varying vec4 vA; ${NOISE}
          void main() { float t = vA.x, v = vA.y, hair = vn( vec3( v * 15., t * 2.2 + seed, seed ) ) * .6 + vn( vec3( v * 44., t * 3.5 + seed, 4. ) ) * .4, d, e;
            if ( blade > .5 ) { e = 1. - v; d = min( v - mix( .30, .97, pow( t, .75 ) ) - ( hair - .5 ) * ( .10 + .45 * t ), e * 1.6 + .012 ); }
            else { e = abs( v - .5 ) * 2.; d = ( .92 - .75 * t - e ) * .5 - ( hair - .5 ) * ( .08 + .55 * t ); }
            d -= ( 1. - vA.z ) * .8 + smoothstep( .55, 1., t ) * hair * .5; d = min( d, vA.w * .55 - abs( v - .62 ) * .5 * ( 1. - min( 1., vA.w * 1.6 ) ) + .02 ); // it comes to a point at both ends
            float w = max( fwidth( d ), .002 ) * 1.1, al = smoothstep( -w, w, d ); if ( al < .02 ) discard;
            vec3 c = blade > .5 ? ( e < .13 + .12 * hair * ( 1. - t ) ? vec3( 1.9, 1.8, 1.6 ) : hair + v * .5 > .80 ? cA : cB ) : e < .22 + ( hair - .5 ) * .5 ? vec3( 1.9, 1.8, 1.6 ) : hair > .42 ? cA : cB;
            float line = .022 * ( 1. - smoothstep( .5, .9, t ) );
            gl_FragColor = vec4( mix( vec3( .012, .008, .016 ), c, line < .001 ? 1. : smoothstep( line - w, line + w, d ) ), al > .97 ? 4. : al ); }` }));
      mesh.frustumCulled = false; mesh.visible = false;
      this.group.add(mesh);
      this.arcs.push({ tip: Array.from({ length: KEEP }, V), root: Array.from({ length: KEEP }, V), age: new Float32Array(KEEP), n: 0, on: false, blade: false, wide: 0, long: 0.1, mesh, pos, at, u, seed: 0 });
    }
  }

  /** Follow something this frame. `root`: where along a weapon its edge begins; without one it's a hand or a foot, `wide` across. */
  follow(k: number, on: boolean, tip: THREE.Vector3, root: THREE.Vector3 | null, wide: number, long: number, id: FighterId, dt: number) {
    const a = this.arcs[k];
    const old = on ? dt : dt * 1.8; // once the blow's done it goes quicker, or a kick coming back down leaves a curl in the air
    for (let i = 0; i < a.n; i++) a.age[i] += old;
    while (a.n && a.age[a.n - 1] > a.long * 1.6) a.n--;
    if (on && (!a.on || a.blade !== !!root)) { a.n = 0; a.blade = !!root; a.seed = Math.random() * 50; }
    a.on = on;
    if (!on || (dt <= 0 && a.n)) return;
    a.wide = wide; a.long = long;
    const [x, y] = PAINT[id]; (a.u.cA.value as THREE.Color).setHex(x).multiplyScalar(1.35); (a.u.cB.value as THREE.Color).setHex(y).multiplyScalar(1.35);
    // A new sample; the oldest falls off the end.
    const t = a.tip.pop()!, r = a.root.pop()!;
    a.tip.unshift(t.copy(tip)); a.root.unshift(r.copy(root ?? tip));
    a.age.copyWithin(1, 0, KEEP - 1); a.age[0] = 0; a.n = Math.min(KEEP, a.n + 1);
  }

  update(eye: THREE.Vector3) {
    for (const a of this.arcs) {
      const from = a.n ? a.age[0] : 1, to = a.n ? Math.min(a.long, a.age[a.n - 1]) : 0;
      a.mesh.visible = a.n > 2 && to - from > 0.008;
      if (!a.mesh.visible) continue;
      a.u.blade.value = a.blade ? 1 : 0; a.u.seed.value = a.seed;
      // One that has hardly gone anywhere, as the eye sees it, isn't an arc: a straight punch away from you leaves nothing.
      let went = 0, was = 0;
      for (let i = 1; i < a.n && a.age[i] < a.long; i++) { D.copy(a.tip[i]).sub(eye); const far = Math.max(0.35, D.length()); D.normalize(); C.copy(a.tip[i]).sub(a.tip[i - 1]); went += C.addScaledVector(D, -C.dot(D)).length() / far; }
      const full = Math.min(1, Math.max(0, (went - 0.12) / 0.2));
      if (!full) { a.mesh.visible = false; continue; }
      for (let i = 0; i < CUTS; i++) {
        const t = from + ((to - from) * i) / (CUTS - 1);
        while (was < a.n - 2 && a.age[was + 1] < t) was++;
        const f = Math.min(1, Math.max(0, (t - a.age[was]) / Math.max(1e-5, a.age[was + 1] - a.age[was]))), p = Math.max(0, was - 1), q = was + 1, r = Math.min(a.n - 1, was + 2);
        curve(a.tip[p], a.tip[was], a.tip[q], a.tip[r], f, A);
        if (a.blade) curve(a.root[p], a.root[was], a.root[q], a.root[r], f, B);
        else {
          // Flat to the eye, as wide as a brush.
          C.copy(a.tip[q]).sub(a.tip[was]).cross(D.copy(eye).sub(A));
          const flat = C.length() / Math.max(1e-6, a.tip[q].distanceTo(a.tip[was]) * D.length()), w = a.wide * Math.min(1, flat * 1.8);
          if (C.lengthSq() > 1e-9) C.normalize(); else C.set(0, 1, 0);
          B.copy(A).addScaledVector(C, -w); A.addScaledVector(C, w);
        }
        const near = full * Math.min(1, Math.max(0, (E.copy(A).add(B).multiplyScalar(0.5).distanceTo(eye) - 0.24) / 0.3)), o = i * 6;
        a.pos[o] = B.x; a.pos[o + 1] = B.y; a.pos[o + 2] = B.z; a.pos[o + 3] = A.x; a.pos[o + 4] = A.y; a.pos[o + 5] = A.z;
        const end = Math.min(a.on ? 1 : i / 9, (CUTS - 1 - i) / 9, 1), u = i * 8;
        a.at[u] = a.at[u + 4] = t / a.long; a.at[u + 1] = 0; a.at[u + 5] = 1; a.at[u + 2] = a.at[u + 6] = near; a.at[u + 3] = a.at[u + 7] = end;
      }
      a.mesh.geometry.attributes.position.needsUpdate = a.mesh.geometry.attributes.at.needsUpdate = true;
    }
  }

  clear() { for (const a of this.arcs) { a.n = 0; a.on = false; a.mesh.visible = false; } }
  /** All of it, for the warm-up before a fight. */
  get meshes() { return this.arcs.map((a) => a.mesh); }
  dispose() { this.group.removeFromParent(); for (const a of this.arcs) { a.mesh.geometry.dispose(); (a.mesh.material as THREE.Material).dispose(); } }
}
