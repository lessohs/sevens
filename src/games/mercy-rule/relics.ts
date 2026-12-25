// What abilities look like: weapons that appear in the fists, and the things that are thrown, dropped and lit in the
// cage. Everything is built once and kept, so the first anchor of a match doesn't make the picture stutter.

import * as THREE from 'three';
import type { Actor } from './actor.ts';
import { FORGE, HANDS, HEAT, join, type Loose, rimOf, stuff, TIP } from './forge.ts';
import type { Fx } from './fx.ts';
import { LIGHT, PAINT } from './ink.ts';
import { marked } from './looks.ts';
import { POWERS } from './powers.ts';
import type { FighterId } from './roster.ts';
import { armed, moveOf, type Prop, type State } from './sim.ts';
import { Ghost, Spirits } from './spirits.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const A = V(), B = V(), C = V(), D = V(), E = V(), S = V(), UP = V(0, 1, 0), Q = new THREE.Quaternion(), QH = new THREE.Quaternion(), QI = new THREE.Quaternion(), M = new THREE.Matrix4();
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const ease = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

const iron = new THREE.MeshStandardMaterial({ color: 0x4d4a47, metalness: 0.9, roughness: 0.56 });

/** Pieces of one material, joined so they draw together. */
function mesh(mat: THREE.Material, ...parts: [THREE.BufferGeometry, number[]?, number[]?][]): THREE.Mesh {
  const m = new THREE.Mesh(join(...parts), mat);
  m.castShadow = true;
  return m;
}
const rod = (r: number, l: number, r2 = r, n = 12) => new THREE.CylinderGeometry(r2, r, l, n);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

interface Kit { arms: { root: THREE.Group; tip: THREE.Object3D; base: THREE.Quaternion; side: string; lean: number; up: number; room: number; loose: Loose; was: THREE.Vector3 }[]; plate: THREE.Object3D | null; on: number; shut: number;
  /** Two pale copies of them: a soul on its way out, or what's left behind by moving too fast. */
  ghosts: Ghost[]; pull: number; lag: THREE.Vector3[] }

function plate(): THREE.Object3D {
  const g = new THREE.CylinderGeometry(0.42, 0.42, 0.44, 9, 1, true, -0.38, 0.76), inner = g.clone(), rim: [THREE.BufferGeometry, number[], number[]?][] = [];
  for (const y of [-0.2, 0.2]) for (let i = -4; i <= 4; i++) rim.push([new THREE.SphereGeometry(0.008, 6, 5), [Math.sin(i * 0.088) * 0.422, y, Math.cos(i * 0.088) * 0.422]]);
  // Two ribs, and the edge where a torch went through it.
  for (const a of [-0.36, 0, 0.36]) rim.push([box(0.016, 0.43, 0.012), [Math.sin(a) * 0.424, 0, Math.cos(a) * 0.424], [0, a, 0]]);
  const p = mesh(stuff('hull', 'anvil'), [g], [inner.scale(-0.985, 1, 0.985).rotateY(0)]), r = mesh(iron, ...rim);
  p.position.z = r.position.z = -0.36;
  const out = new THREE.Group();
  out.add(p, r);
  return out;
}

/** Light on the floor, in one shader: 0 a wave rolling out, 1 a church window, 2 fire, 3 stand clear. */
const FLOOR = `uniform float kind, k, t; uniform vec3 tint; varying vec2 vUv;
  float h1( float n ) { return fract( sin( n * 91.7 ) * 4375.5 ); }
  float n2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); float n = i.x + i.y * 57.; return mix( mix( h1( n ), h1( n + 1. ), f.x ), mix( h1( n + 57. ), h1( n + 58. ), f.x ), f.y ); }
  void main() { vec2 p = vUv * 2. - 1.; float r = length( p ), a = atan( p.y, p.x ), v = 0.;
    if ( kind < .5 ) { v = smoothstep( .74, .97, r ) * smoothstep( 1., .975, r ) * 1.5 + smoothstep( .3, 1., r ) * step( r, 1. ) * .10; }
    else if ( kind < 1.5 ) { float ring = smoothstep( .025, 0., abs( r - .96 ) ) + smoothstep( .015, 0., abs( r - .62 ) ) * .7, petal = smoothstep( .05, 0., abs( r - .62 - .3 * abs( cos( a * 4. ) ) ) ), cr = smoothstep( .035, .015, min( abs( p.x ), abs( p.y ) ) ) * step( r, .62 );
      v = ( ring + petal * .5 + cr * .8 + .16 * ( 1. - r ) ) * step( r, 1. ) * ( .85 + .15 * sin( t * 3. ) ); }
    else if ( kind < 2.5 ) { float e = r + ( n2( p * 5. + t * .8 ) - .5 ) * .35; v = smoothstep( 1., .55, e ) * ( .25 + .95 * pow( n2( p * 7. + vec2( t * 1.3, -t * 1.7 ) ), 2. ) ); }
    else { float w = 1. - t; v = smoothstep( .05, 0., abs( r - .95 ) ) + smoothstep( .07, 0., abs( r - .95 * w ) ) * 1.4 + step( r, .95 ) * .10 + smoothstep( .03, .01, abs( abs( p.x ) - abs( p.y ) ) ) * step( r, .3 ) * .8; }
    gl_FragColor = vec4( tint * v * k, 0. ); }`;

interface Slot { q: Prop | null; key: string; disc: THREE.Mesh; mat: THREE.ShaderMaterial; beam: THREE.Mesh; anchor: THREE.Object3D; /** Something thrown: where it is, where its trail begins, what's left of that once it's gone, and what it was. */ at: THREE.Vector3; lag: THREE.Vector3; left: number; ball: boolean; id: FighterId; spin: number }

export class Relics {
  readonly group = new THREE.Group();
  private kits = new WeakMap<Actor, Kit>();
  private slots: Slot[] = [];
  private soul: THREE.Mesh;
  private soulAt = 0;
  private flock: THREE.Mesh;
  private flown = 9;
  private nest = V();
  private clock = 0;
  private owed = 0;
  private spirits = new Spirits();
  /** For each fighter: their bell (t: seconds since it struck, 9 for never), wings, window, and the count against them. */
  private calls = [0, 1].map(() => ({ bell: 9, at: V(), face: 0, wing: 0, rose: 0, door: 0, arms: 0, n: 0, since: 0, tally: 0 }));

  constructor(private fx: Fx) {
    const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), tube = new THREE.CylinderGeometry(1, 1, 2.6, 48, 8, true).translate(0, 1.3, 0), col: number[] = [];
    for (let i = 0; i < tube.attributes.position.count; i++) { const v = (1 - tube.attributes.position.getY(i) / 2.6) ** 3; col.push(v, v, v); }
    tube.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const glow = () => new THREE.MeshBasicMaterial({ vertexColors: true, ...LIGHT, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const anchor = mesh(iron, [rod(0.05, 1.35, 0.045), [0, 0.8, 0]], [box(0.62, 0.075, 0.075), [0, 1.25, 0]], [new THREE.TorusGeometry(0.11, 0.028, 8, 18), [0, 1.58, 0]], [new THREE.TorusGeometry(0.5, 0.062, 8, 20, Math.PI), [0, 0.62, 0], [0, 0, Math.PI]], [new THREE.ConeGeometry(0.13, 0.26, 4), [0.5, 0.68, 0]], [new THREE.ConeGeometry(0.13, 0.26, 4), [-0.5, 0.68, 0]]);
    const links: [THREE.BufferGeometry, number[], number[]][] = [];
    for (let i = 0; i < 16; i++) links.push([new THREE.TorusGeometry(0.06, 0.018, 6, 10), [0, 1.74 + i * 0.105, 0], [0, i % 2 ? Math.PI / 2 : 0, 0]]);
    const chain = mesh(iron, ...links);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { kind: { value: 0 }, k: { value: 0 }, t: { value: 0 }, tint: { value: new THREE.Color() } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: FLOOR });
      const disc = new THREE.Mesh(flat, mat), beam = new THREE.Mesh(tube, glow()), a = new THREE.Group();
      const a1 = new THREE.Mesh(anchor.geometry, stuff('rust', 'anvil')), a2 = new THREE.Mesh(chain.geometry, stuff('rust', 'anvil')); a1.castShadow = true; a.scale.setScalar(1.75);
      a.add(a1, a2);
      disc.position.y = 0.012; disc.renderOrder = 2; beam.renderOrder = 5;
      const s: Slot = { q: null, key: '', disc, mat, beam, anchor: a, at: V(), lag: V(), left: 0, ball: false, id: 'cormac', spin: 0 };
      this.hide(s);
      this.group.add(disc, beam, a);
      this.slots.push(s);
    }
    // Three strands of someone's soul.
    const g = new THREE.BufferGeometry(), ix: number[] = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STRANDS * 25 * 9), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(STRANDS * 25 * 9), 3).setUsage(THREE.DynamicDrawUsage));
    for (let s = 0; s < STRANDS; s++) for (let i = 0; i < 24; i++) { const o = (s * 25 + i) * 3; for (const e of [0, 1]) ix.push(o + e, o + e + 1, o + e + 3, o + e + 1, o + e + 4, o + e + 3); }
    g.setIndex(ix);
    this.soul = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, ...LIGHT, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.soul.frustumCulled = false; this.soul.visible = false; this.soul.renderOrder = 7;
    this.group.add(this.soul);
    // A flock: each bird is two wings that beat.
    const f = new THREE.BufferGeometry();
    f.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BIRDS * 18), 3).setUsage(THREE.DynamicDrawUsage));
    const coat: number[] = [], one = new THREE.Color();
    for (let i = 0; i < BIRDS; i++) for (let j = 0; j < 6; j++) { one.setHex(PAINT.nightjar[i % 3]).multiplyScalar(i % 3 === 2 ? 1 : j % 3 ? 1.3 : 0.7); coat.push(one.r, one.g, one.b); }
    f.setAttribute('color', new THREE.Float32BufferAttribute(coat, 3));
    this.flock = new THREE.Mesh(f, marked(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    this.flock.frustumCulled = false; this.flock.visible = false;
    this.group.add(this.flock, this.spirits.group);
  }

  private hide(s: Slot) { s.q = null; s.key = ''; s.disc.visible = s.beam.visible = s.anchor.visible = false; }
  /** Birds, all at once, from where someone was standing. */
  scatter(x: number, z: number) { this.nest.set(x, 0, z); this.flown = 0; }
  private fly(dt: number, eye: THREE.Vector3) {
    this.flown += dt;
    const t = this.flown, P = this.flock.geometry.attributes.position as THREE.BufferAttribute;
    this.flock.visible = t < 1.5;
    if (t >= 1.5) return;
    for (let n = 0; n < BIRDS; n++) {
      const h = (n * 0.618) % 1, g = (n * 0.377 + 0.13) % 1, late = h * 0.22, u = Math.max(0, t - late), w = n * 2.4 + u * (3 + g * 3) * (n % 2 ? 1 : -1), r = 0.25 + u * (0.9 + g * 1.7), y = 0.15 + g * 1.3 + u * (1.6 + h * 2.4), x = this.nest.x + Math.cos(w) * r, z = this.nest.z + Math.sin(w) * r;
      const s = (0.17 + 0.13 * h) * Math.min(1, u * 9) * clamp((1.5 - t) * 4, 0, 1) * clamp((Math.hypot(x - eye.x, y - eye.y, z - eye.z) - 0.7) / 0.9, 0, 1), dx = -Math.sin(w) * (n % 2 ? 1 : -1), dz = Math.cos(w) * (n % 2 ? 1 : -1), beat = Math.sin(t * (26 + g * 9) + n * 1.7), up = s * 0.75 * beat, sx = dz * s, sz = -dx * s, o = n * 6;
      for (const [k, q] of [[0, 1], [3, -1]] as const) { P.setXYZ(o + k, x + dx * s * 0.75, y + s * 0.1, z + dz * s * 0.75); P.setXYZ(o + k + 1, x + sx * q - dx * s * 0.2, y + up, z + sz * q - dz * s * 0.2); P.setXYZ(o + k + 2, x - dx * s * 0.45, y, z - dz * s * 0.45); }
    }
    P.needsUpdate = true;
  }
  clear() { this.spirits.begin(); this.spirits.end(); for (const c of this.calls) { c.bell = 9; c.wing = c.rose = c.door = c.arms = c.n = c.tally = 0; } this.flown = 9; this.flock.visible = false; this.slots.forEach((s) => { this.hide(s); s.left = 0; }); this.soul.visible = false; this.soulAt = 0; }

  /** Puts a fighter's weapons in their hands, out of sight until they're called for. */
  equip(ac: Actor) {
    if (this.kits.has(ac)) return;
    const id = ac.model.id, { bones, rest: R } = ac.model, kit: Kit = { arms: [], plate: null, on: 0, shut: 0, ghosts: [new Ghost(ac.model.twin()), new Ghost(ac.model.twin())], pull: 0, lag: [ac.chest.clone(), ac.chest.clone()] };
    const frame = (k: string) => {
      const al = R['middle_01_' + k].clone().sub(R['hand_' + k]).normalize(), up = R['index_01_' + k].clone().sub(R['pinky_01_' + k]);
      up.addScaledVector(al, -up.dot(al)).normalize();
      return { al, up, back: V().crossVectors(al, up).multiplyScalar(k === 'l' ? -1 : 1) };
    };
    for (const k of HANDS[id]) {
      const { al, up, back } = frame(k), root = new THREE.Group(), tip = new THREE.Object3D(), loose: Loose = { sway: V(), seed: 0 };
      root.add(...FORGE[id](k === 'l', loose), tip);
      tip.position.y = TIP[id];
      // Through the closed fingers.
      const base = new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(V().crossVectors(up, al), up, al));
      root.position.copy(al).multiplyScalar(0.075 * ac.scale).addScaledVector(back, -0.03);
      bones['hand_' + k].add(root);
      root.visible = false;
      kit.arms.push({ root, tip, base, side: k, lean: LEAN, up: 1, room: 1, loose, was: V() });
    }
    if (POWERS[id].some((w) => w.kind === 'steel')) {
      const p = plate(), fd = R.hand_l.clone().sub(R.lowerarm_l), l = fd.length(), { back } = frame('l');
      fd.normalize(); back.addScaledVector(fd, -back.dot(fd)).normalize();
      p.quaternion.setFromRotationMatrix(M.makeBasis(V().crossVectors(fd, back), fd, back));
      p.position.copy(fd).multiplyScalar(l * 0.6).addScaledVector(back, 0.07);
      bones.lowerarm_l.add(p);
      p.visible = false;
      kit.plate = p;
    }
    this.kits.set(ac, kit);
  }

  /** Puts everything there is on show, and hands back a way to undo it. */
  show(actors: Actor[]): () => void {
    const was: [THREE.Object3D, boolean, boolean][] = [], on = (o: THREE.Object3D) => { was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.traverse((c) => { if (c !== o) was.push([c, c.visible, c.frustumCulled]); c.frustumCulled = false; }); };
    for (const a of actors) { const k = this.kits.get(a)!; for (const h of k.arms) on(h.root); if (k.plate) on(k.plate); for (const g of k.ghosts) g.meshes.forEach(on); }
    this.spirits.group.children.forEach(on);
    for (const s of this.slots) for (const o of [s.disc, s.beam, s.anchor]) on(o);
    on(this.soul); on(this.flock);
    return () => { for (const [o, v, f] of was) { o.visible = v; o.frustumCulled = f; } };
  }

  /** Where weapon `n` ends and where it's held, if it's out. */
  tip(ac: Actor, n: number, out: THREE.Vector3, root: THREE.Vector3): boolean {
    const a = this.kits.get(ac)?.arms[n];
    if (!a?.root.visible) return false;
    a.tip.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(a.tip.matrixWorld); root.setFromMatrixPosition(a.root.matrixWorld);
    return true;
  }

  /** Turns a weapon in the hand just enough that it doesn't point back past its owner's neck or pass through their head. */
  private miss(ac: Actor, root: THREE.Object3D, long: number, much: number) {
    const hand = root.parent!, room = 0.21 * ac.scale;
    hand.getWorldQuaternion(QH);
    const from = A.copy(root.position).applyMatrix4(hand.matrixWorld), was = B.set(0, 1, 0).applyQuaternion(root.quaternion).applyQuaternion(QH), way = was.clone();
    const front = V().copy(ac.eye).sub(ac.headAt), head = C.copy(ac.headAt).addScaledVector(front, 0.55).sub(from);
    front.setY(0).normalize();
    // A hammer may rest on a shoulder; blades and candlesticks stand up and forward.
    const back = ac.model.id === 'anvil' ? 0 : Math.max(0, 0.1 - way.dot(front));
    if (back) way.addScaledVector(front, back * 1.15).addScaledVector(UP, back * 1.1).normalize();
    const along = clamp(head.dot(way), -0.3, long), off = V().copy(way).multiplyScalar(along).sub(head), gap = off.length();
    // Straight through the middle there's no nearest side, so lean towards the front of them.
    if (gap < room && Math.abs(along) > 0.05) way.copy(head).addScaledVector(off.normalize().addScaledVector(front, (1 - gap / room) * 0.8).normalize(), room).normalize().multiplyScalar(Math.sign(along));
    Q.setFromUnitVectors(was, way);
    if (much < 1) Q.slerp(QI, 1 - much);
    root.quaternion.premultiply(QH).premultiply(Q).premultiply(QH.invert());
  }

  /** `own`: whose eyes we're looking out of, so nothing goes off right in front of them (-1 for nobody). */
  update(prev: State, s: State, a: number, actors: Actor[], cam: THREE.Camera, own: number, dt: number) {
    const fx = this.fx, some = (n: number) => Math.random() < n * dt * fx.amount;
    this.clock += dt; HEAT.uTime.value = this.clock % 600;
    if (this.flown < 1.6) this.fly(dt, cam.position);
    this.spirits.begin();
    actors.forEach((ac, i) => {
      const p = s.p[i], kit = this.kits.get(ac), o = actors[1 - i];
      if (!kit || s.phase === 'over' && actors.length < 2) return;
      const on = p.arm > 0, was = kit.on;
      kit.on = clamp(kit.on + (on ? dt * 6 : -dt * 7), 0, 1); kit.shut = clamp(kit.shut + (p.steel ? dt * 9 : -dt * 7), 0, 1);
      if (i !== own) { const r = rimOf(p.id), m = ac.model.state; r.uRim.value.copy(m.uRim.value); r.uPower.value = m.uPower.value; }
      for (const [n, h] of kit.arms.entries()) {
        h.root.visible = kit.on > 0;
        if (!kit.on) continue;
        // Flickers before it goes, so nobody's caught mid-swing without it.
        h.root.scale.setScalar(Math.max(0.001, ease(kit.on)) * (p.arm < 60 && p.arm % 12 < 5 && on ? 0.96 : 1));
        // A grip leans forward a little; a swing cocks it back, then whips it through ahead of the hand.
        const m = p.st === 'atk' && p.mv ? moveOf(p.id, p.mv) : null, mine = m && armed(p, m) && (m.hits || m.limb[0] === h.side), at = m?.hits ? Math.max(m.hits[0], ...m.hits.filter((x) => x <= p.t + 6)) : m?.s ?? 0;
        h.lean += ((mine ? (p.t < at - 6 ? -0.35 : p.t < at + m.a + 5 ? 1.3 : LEAN) : LEAN) - h.lean) * (1 - Math.exp(-(mine ? 26 : 12) * dt));
        h.root.quaternion.copy(h.base).multiply(Q.setFromAxisAngle(A.set(1, 0, 0), h.lean));
        h.up += ((mine ? 0 : 1) - h.up) * (1 - Math.exp(-(mine ? 20 : 9) * dt));
        if (i !== own) this.miss(ac, h.root, TIP[ac.model.id], h.up);
        else {
          // A swing right past your own eyes would hide everything: the closer it comes, the smaller it is.
          const from = A.setFromMatrixPosition(h.root.matrixWorld), way = B.setFromMatrixPosition(h.tip.matrixWorld).sub(from).divideScalar(h.room), eye = C.copy(cam.position).sub(from), t = clamp(eye.dot(way) / Math.max(way.lengthSq(), 1e-5), 0, 1);
          const want = 0.4 + 0.6 * clamp((eye.addScaledVector(way, -t).length() - 0.16) / 0.3, 0, 1);
          h.room += (want - h.room) * (1 - Math.exp(-(want < h.room ? 45 : 14) * dt));
          h.root.scale.multiplyScalar(h.room);
        }
        A.setFromMatrixPosition(h.tip.matrixWorld);
        // How the end of it is moving: flames and silk lie back from that.
        if (dt > 0) { B.copy(A).sub(h.was).divideScalar(Math.max(dt, 0.004)).multiplyScalar(was ? 0.22 : 0).clampLength(0, 1.7); h.loose.sway.lerp(B, 1 - Math.exp(-13 * dt)); h.was.copy(A); }
        if (!was || (!on && kit.on < 0.2 && some(60))) fx.burst('spark', A, UP, 14, 2, 1, 0.006, 0.4, p.id === 'blackout' ? 0x60d0ff : 0xffb060, 3, 0.03);
        if (p.id === 'cormac') { if (some(9)) fx.burst('spark', A, UP, 1, 0.9, 0.9, 0.003, 0.7, 0xff9a40, -0.6, 0.02); } else if (p.id === 'blackout' && some(6)) { const b = B.copy(A).add(C.set(Math.random() - 0.5, Math.random() - 0.7, Math.random() - 0.5).multiplyScalar(0.5)).clone(), t = h.tip; fx.bolt(() => V().setFromMatrixPosition(t.matrixWorld), () => b, 0.07, 0.005); if (n) fx.burst('spark', A, UP, 3, 1.6, 1, 0.005, 0.3, 0x60d0ff, 5, 0.03); }
      }
      if (kit.plate) { kit.plate.visible = kit.shut > 0; if (kit.shut) kit.plate.scale.setScalar(Math.max(0.001, ease(kit.shut))); if (p.steel && kit.shut < 0.2) fx.spray(ac.chest, UP, 16); }
      this.call(s, i, ac, o, kit, cam, own, dt);
      // What's been done to them.
      if (p.burn > 0) for (const at of i === own ? [ac.tip.lf, ac.tip.rf] : [ac.chest, ac.tip.lf, ac.tip.rf]) if (some(34)) fx.burst('glow', A.copy(at).add(B.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.4) * 0.5, (Math.random() - 0.5) * 0.3)), UP, 1, 1.1, 0.3, 0.1, 0.4, 0xff6a18, -2, 0);
      if (p.fast) for (const at of [ac.tip.lf, ac.tip.rf]) if (some(26)) fx.burst('spark', at, UP, 2, 1.2, 1.2, 0.005, 0.35, 0x60d0ff, 5, 0.03);
      if (p.dark && i !== own && some(24)) fx.burst('spark', ac.headAt, UP, 3, 1.4, 1.6, 0.008, 0.2, 0x9fb4c0, 0, 0);
      if (p.mark && i !== own) for (let n = 0; n < Math.max(1, p.cuts); n++) { const w = this.clock * 2.4 + (n / Math.max(1, p.cuts)) * 6.283; A.set(ac.chest.x + Math.cos(w) * 0.42, ac.chest.y + 0.12 * Math.sin(w * 2), ac.chest.z + Math.sin(w) * 0.42); if (A.distanceTo(cam.position) > 1 && some(50)) fx.burst('glow', A, UP, 1, 0, 0, 0.032, 0.09, 0xd02028, 0, 0); }
      if (i === 0 || !this.pulling(s, 0)) this.stream(this.pulling(s, i) && o ? [ac, o] : null, cam, dt, i);
    });

    // Match things in the cage with the pictures of them.
    const keys = s.props.map((q) => `${s.f - q.t}:${q.from}${q.n}`);
    for (const x of this.slots) if (x.q && !keys.includes(x.key)) this.hide(x);
    s.props.forEach((q, n) => {
      let x = this.slots.find((y) => y.key === keys[n]);
      if (!x) { x = this.slots.find((y) => !y.q); if (!x) return; x.key = keys[n]; x.lag.set(q.x, 1.32, q.z); x.left = 0; x.spin = Math.random() * 6; }
      x.q = q;
      const w = POWERS[s.p[q.from].id][q.n - 1], back = prev.props.find((y) => y.from === q.from && y.n === q.n && y.t === q.t - 1), px = back ? back.x + (q.x - back.x) * a : q.x, pz = back ? back.z + (q.z - back.z) * a : q.z, t = q.t - 1 + a, U = x.mat.uniforms, end = clamp((w.n - t) / 24, 0, 1), born = clamp(t / 14, 0, 1);
      const floor = (kind: number, size: number, k: number, r: number, g: number, b: number, time = this.clock) => { x.disc.visible = true; x.disc.position.set(px, 0.012, pz); x.disc.scale.setScalar(size); U.kind.value = kind; U.k.value = k; U.t.value = time; U.tint.value.setRGB(r, g, b); };
      if (w.kind === 'ring') {
        const r = 0.4 + (t / 60) * w.v!;
        const k = clamp((w.n - t) / 14, 0, 1);
        floor(0, r + 0.22, 2 * k, 2.6, 1.6, 0.5);
        x.beam.visible = true; x.beam.position.set(px, 0, pz); x.beam.scale.set(r, 0.52, r); (x.beam.material as THREE.MeshBasicMaterial).color.setRGB(1.5, 0.85, 0.26).multiplyScalar(k);
        if (!s.stop) for (let j = 0; j < 3; j++) { const u = Math.random() * 6.283; if (some(60)) fx.burst('water', A.set(px + Math.cos(u) * r, 0.05, pz + Math.sin(u) * r), B.set(Math.cos(u) * 0.5, 1, Math.sin(u) * 0.5), 2, 1.7, 0.3, 0.009, 0.4, 0xffe0b0); }
      } else if (w.kind === 'light') {
        floor(1, w.size, 0.9 * Math.min(end, born), 1.9, 1.35, 0.55);
        x.beam.visible = true; x.beam.position.set(px, 0, pz); x.beam.scale.set(w.size * 0.97, 0.35 + 0.65 * Math.min(end, born), w.size * 0.97); (x.beam.material as THREE.MeshBasicMaterial).color.setRGB(0.2, 0.135, 0.05).multiplyScalar(end);
        this.spirits.lay('arch', q.from, s.p[q.from].id, A.set(px, 0, pz), w.size, 1.25, Math.min(end, born), this.clock);
        if (some(18)) { const u = Math.random() * 6.283, r = Math.sqrt(Math.random()) * w.size; fx.burst('glow', A.set(px + Math.cos(u) * r, 0.1, pz + Math.sin(u) * r), UP, 1, 0.8, 0.1, 0.03, 1.3, 0xffd080, -0.3, 0); }
      } else if (w.kind === 'fire') {
        floor(2, w.size * 1.12, 2.2 * Math.min(end, born), 3.4, 1.05, 0.18);
        this.spirits.burn(q.from, s.p[q.from].id, A.set(px, 0, pz).clone(), w.size, 0.95, Math.min(end, born), this.clock, cam.position);
        for (let j = 0; j < 2; j++) if (some(20 * end)) { const u = Math.random() * 6.283, r = Math.sqrt(Math.random()) * w.size * 0.9; fx.burst('glow', A.set(px + Math.cos(u) * r, 0.06, pz + Math.sin(u) * r), UP, 1, 1.5, 0.12, 0.17, 0.5, j ? 0xff6a18 : 0xffa040, -1.6, 0); }
        if (some(12)) fx.burst('spark', A.set(px, 0.2, pz), UP, 2, 2.4, 0.6, 0.005, 0.7, 0xffa040, 1, 0.03);
      } else if (w.kind === 'drop') {
        if (t < w.n) floor(3, w.size, 0.8 * born, 3.2, 0.45, 0.3, clamp(t / w.n, 0, 1));
        else x.disc.visible = false;
        const left = w.n - t, y = left > 0 ? left * 0.36 : t - w.n > 26 ? (t - w.n - 26) * -0.035 : 0;
        x.anchor.visible = left < 26;
        x.anchor.position.set(px, y - 0.12, pz); x.anchor.rotation.set(0.07, x.spin, 0.12);
        if (left < 26) this.spirits.lay('streak', q.from, s.p[q.from].id, A.set(px, 0, pz).sub(cam.position).setY(0).normalize().multiplyScalar(0.4).add(B.set(px, Math.max(0, y) + 0.4, pz)), 0.7, 5.2, 1 - clamp(-left / 9, 0, 1), this.clock);
      } else if (w.kind === 'shot') {
        A.set(px, 1.32, pz);
        x.at.copy(A); x.left = 1; x.ball = !!w.home; x.id = s.p[q.from].id;
        if (w.home) {
          if (some(24)) { const b = V(px + (Math.random() - 0.5) * 1.3, Math.random() < 0.6 ? 0.02 : 1.32 + (Math.random() - 0.5), pz + (Math.random() - 0.5) * 1.3), at = x.at; fx.bolt(() => at, () => b, 0.1, 0.007); }
          if (some(30)) fx.burst('spark', A, UP, 1, 1.8, 1.3, 0.005, 0.3, 0x60d0ff, 3, 0.03);
        }
      }
    });
    // Things thrown, and the paint they leave in the air for a moment after they've landed.
    this.slots.forEach((x, n) => {
      if (!x.left) return;
      if (!x.q) x.left = Math.max(0, x.left - dt * 5);
      const near = clamp((x.at.distanceTo(cam.position) - 0.25) / 1.1, 0.25, 1);
      x.lag.lerp(x.at, 1 - Math.exp(-(x.ball ? 3.2 : 8) * dt));
      // (it stops short of the thing itself, or from behind it would be drawn across it)
      if (x.lag.distanceTo(cam.position) > x.at.distanceTo(cam.position)) this.spirits.lay('tail', n, x.id, x.q ? A.copy(x.at).lerp(x.lag, x.ball ? 0.45 : 0.3) : x.at, x.ball ? 0.24 : 0.13, 1, x.left, this.clock + n, 0, 1, x.lag);
      if (!x.q) return;
      if (x.ball) this.spirits.lay('ball', n, x.id, x.at, 0.54 * near, 0.54 * near, 1, this.clock);
      else this.spirits.lay('plume', n, x.id, x.at, 0.19 * near, 0.4 * near, 1, this.clock, 0, x.spin - this.clock * 15);
    });
    this.spirits.end();
  }

  /** What they've called up, and what's been called up against them. */
  private call(s: State, i: number, ac: Actor, o: Actor | undefined, kit: Kit, cam: THREE.Camera, own: number, dt: number) {
    const p = s.p[i], c = this.calls[i], sp = this.spirits, w = p.st === 'cast' ? POWERS[p.id][p.pw - 1] : null, k = w ? clamp(p.t / w.s, 0, 1) : 0, t = this.clock;
    // Whoever the watcher has in front of them, and the way past them.
    const seen = i !== own ? ac : o ?? ac, past = (from: Actor, d: number) => { const v = V().copy(from.chest).sub(cam.position).setY(0).normalize(); return v.multiplyScalar(d).add(from.chest); };
    if (w?.kind === 'ring' && p.t <= w.s) {
      if (c.bell > 0) { c.at.copy(past(seen, 3.2)).setY(3.5); c.face = Math.atan2(cam.position.x - c.at.x, cam.position.z - c.at.z); }
      c.bell = Math.min(0, (p.t - w.s) / 60);
    } else if (c.bell < 0 && !w) c.bell = 9; else if (c.bell < 2) c.bell += dt;
    if (c.bell < 1.7) { const b = Math.max(0, c.bell), a = c.bell < 0 ? -0.9 * ease(k) : -0.9 * Math.cos(b * 7) * Math.exp(-1.1 * b); sp.bell(i, p.id, c.at, 1.75, c.face, a, -a * 0.9 - 0.5 * Math.sin(b * 7) * Math.exp(-b), c.bell < 0 ? ease(k * 1.6) : 1 - ease((b - 0.75) / 0.8), t); }
    c.rose = w?.kind === 'light' ? 1.5 * Math.max(k, c.rose / 1.5) : Math.max(0, c.rose - dt);
    if (c.rose) { const mine = i === own, r = mine ? 2 : 1.3; sp.lay('rose', i, p.id, past(seen, mine ? 2.8 : 0.5).setY((mine ? 2.15 : 1.72) - r), r, r * 2, w ? k : ease(c.rose / 0.6), t); }
    // A ship's door slams shut behind them, and holds for a breath.
    c.door = w?.kind === 'steel' && p.t <= w.s ? 1.15 : Math.max(0, c.door - dt);
    if (c.door) { const big = i === own ? 1.75 : 1.4; sp.lay('door', i, p.id, past(seen, i === own ? 2.2 : 0.55).setY(i === own ? -0.35 : -0.3), big, big * 1.85, w && p.t <= w.s ? 1 : ease(c.door / 0.4), t, 0, w && p.t <= w.s ? k ** 2.4 : 1); }
    // What they've drawn comes up behind whoever's in front of you, crossed.
    c.arms = w?.kind === 'arm' && p.t <= w.s ? 0.8 : Math.max(0, c.arms - dt);
    if (c.arms) { const on = !!w && p.t <= w.s, r = i === own ? 1.55 : 1.25; sp.lay('arms', i, p.id, past(seen, i === own ? 1.7 : 0.6).setY(seen.chest.y + (i === own ? 0.1 : 0.12) - r), r, r * 2, on ? 1 : ease(c.arms / 0.3), t, WEAPON[p.id], on ? 1 - (1 - k) ** 3 : 1); }
    c.wing = w?.kind === 'rise' ? 0.75 : Math.max(0, c.wing - dt);
    if (c.wing && i !== own) { const at = past(ac, 0.32); at.y -= 0.72; sp.lay('wings', i, p.id, at, 1.75, 1.9, ease(c.wing / 0.35), t, 0, w ? ease(p.t / 9) : 1); }
    // The count hangs behind whoever's in front of you, whichever of you is being counted.
    if (p.cuts > c.n) c.since = 0;
    c.n = p.mark ? p.cuts : c.n; c.since += dt; c.tally = p.mark ? 1 : Math.max(0, c.tally - dt * 2.6);
    if (c.tally && c.n) sp.lay('tally', i, s.p[1 - i]?.id ?? p.id, past(seen, 0.5).setY(seen.headAt.y - 0.22), 1.45, 0.98, c.tally, t, c.n, ease(c.since / 0.11)); else if (!c.tally) c.n = 0;
    if (i === own) {
      for (const g of kit.ghosts) g.set(A.set(0, 0, 0), 0, 0, 0, 0);
      // On fire yourself: it comes up from the bottom corners.
      if (p.burn > 0) { const f = cam.getWorldDirection(V()).setY(0).normalize(), at = (x: number, y: number, z: number) => V().copy(cam.position).addScaledVector(f, z).add(A.set(-f.z * x, y, f.x * x)); sp.burn(2 + i, s.p[1 - i]?.id ?? p.id, A, 0, 0.62, Math.min(1, p.burn / 12), t, cam.position, [at(-0.95, -0.95, 1.15), at(0.95, -0.95, 1.15), at(-0.62, -1.08, 1.2), at(0.62, -1.08, 1.2), at(0, -1.2, 1.25)]); }
      return;
    }
    if (p.burn > 0) { const b = past(ac, 0.42), l = b.clone(), h = b.clone(); l.y -= 0.42; h.y += 0.18; sp.burn(2 + i, s.p[1 - i]?.id ?? p.id, b, 0, 0.74, Math.min(1, p.burn / 12), t, cam.position, [b, l, h]); } // behind them, so their face stays clear
    if (p.dark) { const at = V().copy(cam.position).sub(ac.headAt).setY(0).normalize().multiplyScalar(0.2).add(ac.headAt); at.y -= 0.21; sp.lay('static', i, s.p[1 - i]?.id ?? p.id, at, 0.36, 0.46, Math.min(1, p.dark / 8), t); }
    // Their soul, coming away; or where a very quick man was a moment ago.
    kit.pull = clamp(kit.pull + (o && this.pulling(s, 1 - i) ? dt * 3 : -dt * 7), 0, 1);
    if (kit.pull && o) {
      const way = V().copy(o.chest).sub(ac.chest).setY(0), l = Math.min(0.95, way.length() * 0.45);
      way.normalize();
      kit.ghosts.forEach((g, n) => g.set(A.copy(way).multiplyScalar(l * ease(kit.pull) * (n ? 0.5 : 1) * (0.92 + 0.08 * Math.sin(t * 9))).setY(0.1 * kit.pull), kit.pull * (n ? 0.5 : 1.25), 0.035, 0x8fffc8, t));
    } else kit.ghosts.forEach((g, n) => { if (!p.fast) { g.set(A.set(0, 0, 0), 0, 0, 0, 0); kit.lag[n].copy(ac.chest); return; } kit.lag[n].lerp(ac.chest, 1 - Math.exp(-(n ? 6 : 13) * dt)); const f = Math.floor(t * 20 + n * 3); A.copy(kit.lag[n]).sub(ac.chest).clampLength(0, 0.9); A.x += Math.sin(f * 12.9) * 0.07; A.z += Math.sin(f * 78.2) * 0.07; g.set(A, (n ? 0.8 : 1.1) * Math.min(1, p.fast / 20), 0.008, PAINT[p.id][n ? 1 : 0], t); });
  }

  private pulling(s: State, i: number) { const p = s.p[i], w = p.st === 'cast' ? POWERS[p.id][p.pw - 1] : null; return w?.kind === 'drain' && p.touch === 1 && p.t >= w.s && p.t <= w.s + w.n; }

  /** The soul leaving them: strands from their chest and mouth to his open hand. */
  private stream(who: [Actor, Actor] | null, cam: THREE.Camera, dt: number, i: number) {
    if (!who) { if (this.owed === i || !this.soul.visible) { this.soulAt = Math.max(0, this.soulAt - dt * 6); this.soul.visible = false; } return; }
    this.owed = i;
    this.soulAt = Math.min(1, this.soulAt + dt * 5);
    this.soul.visible = true;
    const [me, them] = who, P = this.soul.geometry.attributes.position as THREE.BufferAttribute, K = this.soul.geometry.attributes.color as THREE.BufferAttribute, eye = E.setFromMatrixPosition(cam.matrixWorld), to = me.tip.rh, t = this.clock;
    for (let s = 0; s < STRANDS; s++) {
      const from = s % 2 ? them.chest : them.headAt, len = from.distanceTo(to), side = S.copy(to).sub(from).cross(UP).normalize().clone();
      const spot = (u: number, out: THREE.Vector3) => { const f = Math.sin(u * Math.PI), w = u * 7 + s * 2.1 + t * (5 + s); return out.copy(from).lerp(to, u).addScaledVector(side, Math.sin(w) * 0.11 * f * Math.min(1.4, len)).setY(from.y + (to.y - from.y) * u + Math.cos(w * 0.8) * 0.09 * f + f * 0.08); };
      for (let n = 0; n < 25; n++) {
        const u = n / 24, a = spot(u, A), b = spot(Math.min(1, u + 0.03), B), o = s * 25 + n, w = 0.026 * Math.min(1, a.distanceTo(eye) / 0.8) * (1 - u * 0.55) * (0.6 + 0.4 * Math.sin(u * 19 - t * 21 + s));
        C.copy(b).sub(a); if (n === 24) C.copy(to).sub(from);
        C.cross(D.copy(eye).sub(a)).normalize();
        P.setXYZ(o * 3, a.x - C.x * w, a.y - C.y * w, a.z - C.z * w); P.setXYZ(o * 3 + 1, a.x, a.y, a.z); P.setXYZ(o * 3 + 2, a.x + C.x * w, a.y + C.y * w, a.z + C.z * w);
        const k = this.soulAt * Math.min(1, u * 6 + 0.2) * (1.3 + 1.5 * Math.max(0, Math.sin(u * 15 - t * 24 + s * 2)));
        K.setXYZ(o * 3, 0, 0, 0); K.setXYZ(o * 3 + 1, 1.5 * k, 1.9 * k, 1.35 * k); K.setXYZ(o * 3 + 2, 0, 0, 0);
      }
    }
    P.needsUpdate = K.needsUpdate = true;
    if (Math.random() < 30 * dt) this.fx.burst('glow', to, UP, 1, 0.1, 0.4, 0.05, 0.14, 0x7fb894, 0, 0);
  }

  /** Lets go of a fighter's weapons. */
  drop(ac: Actor) {
    const k = this.kits.get(ac);
    if (!k) return;
    this.kits.delete(ac);
    for (const g of k.ghosts) g.dispose();
    for (const o of [...k.arms.map((h) => h.root), k.plate]) { o?.removeFromParent(); o?.traverse((c) => { if (c instanceof THREE.Mesh) c.geometry.dispose(); }); }
  }
  dispose() {
    this.group.removeFromParent();
    this.spirits.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const s of this.slots) { s.mat.dispose(); (s.beam.material as THREE.Material).dispose(); }
  }
}
const STRANDS = 6, LEAN = 0.35, BIRDS = 34;
/** Which weapon is painted behind whoever draws one (the order they're in, in spirits.ts). */
const WEAPON: Record<FighterId, number> = { cormac: 0, nightjar: 1, anvil: 2, blackout: 3 };
