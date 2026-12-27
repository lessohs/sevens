// Everything built on the island: the carrier, the bridges and windmills and other things in your way, the gates you
// fly through and the targets you shoot. The shapes match the solids in map.ts, which is what you actually hit.

import * as THREE from 'three';
import { SKY, type Air } from './air.ts';
import { blob, merge, rockMaterial, tint } from './land.ts';
import { BALL, ballAngle, CARRIER, millAngle, Noise, trainAt, type Island, type Prop } from './map.ts';
import { targetAt, alive, type Target } from './targets.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Bits of painted wood and iron, gathered into one shape. */
export class Kit {
  private bits: THREE.BufferGeometry[] = [];
  put(g: THREE.BufferGeometry, low: string, high = low) {
    this.bits.push(tint(g, low, high));
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, low: string, high = low) {
    return this.put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), low, high);
  }
  can(r0: number, r1: number, h: number, x: number, y: number, z: number, low: string, high = low, sides = 14) {
    return this.put(new THREE.CylinderGeometry(r1, r0, h, sides).translate(x, y, z), low, high);
  }
  /** A bar from one point to another. */
  bar(a: THREE.Vector3, b: THREE.Vector3, w: number, low: string, high = low, d = w) {
    const len = a.distanceTo(b), g = new THREE.BoxGeometry(w, len, d);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    return this.put(g, low, high);
  }
  done() {
    return merge(...this.bits);
  }
}

/** Words on a board. */
export function sign(lines: string[], bg: string, fg: string, w = 512, h = 256, font = 'Bowlby One'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 10;
  g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((t, i) => {
    let size = (h / lines.length) * 0.72;
    do g.font = `${size}px "${font}", Impact, sans-serif`;
    while (g.measureText(t).width > w - 70 && (size -= 4) > 10);
    g.fillText(t, w / 2, (h * (i + 0.5)) / lines.length + 4);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Rock that somebody (or the sea) shaped: a tube along points, thick and lumpy. */
function rockTube(points: THREE.Vector3[], radii: number[], seed: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points), L = 56, S = 18, n = new Noise(seed), pos: number[] = [], idx: number[] = [];
  const t = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i <= L; i++) {
    const k = i / L;
    curve.getPoint(k, p);
    curve.getTangent(k, t);
    side.set(0, 0, 1).addScaledVector(t, -t.z).normalize();
    up.crossVectors(t, side);
    const f = k * (radii.length - 1), a = Math.floor(f), r = radii[a] + ((radii[a + 1] ?? radii[a]) - radii[a]) * (f - a);
    for (let j = 0; j < S; j++) {
      const w = (j / S) * Math.PI * 2, c = Math.cos(w), s = Math.sin(w);
      // Squarish, with ledges and dents.
      const sq = 1 / Math.pow(Math.pow(Math.abs(c), 3) + Math.pow(Math.abs(s), 3), 1 / 3);
      const rr = r * (0.55 + 0.45 * sq) * (1 + n.fbm(p.x * 0.05 + c * 1.3, p.y * 0.09 + s * 1.3, 3) * 0.34);
      pos.push(p.x + side.x * c * rr + up.x * s * rr, p.y + side.y * c * rr + up.y * s * rr, p.z + side.z * c * rr + up.z * s * rr);
      if (i < L) {
        const q = i * S + j, e = i * S + ((j + 1) % S);
        idx.push(q, e, q + S, e, e + S, q + S);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A standing blade of rock: a box, weathered. The `inner` face stays flat so the gap is as wide as it looks. */
function rockFin(w: number, h: number, d: number, inner: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 6, 26, 8), p = g.attributes.position as THREE.BufferAttribute, n = new Noise(seed);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = Math.max(0, (y + h / 2) / h), narrow = 1 - Math.pow(up, 2.2) * 0.5;
    const lump = n.fbm(y * 0.11 + 3, z * 0.12 + x * 0.1, 3), face = Math.sign(x) === Math.sign(inner);
    const corner = 1 - 0.22 * Math.pow(Math.abs(z) / (d / 2), 4);
    p.setXYZ(i, face ? x + Math.abs(lump) * -inner * 0.9 * (1 - corner * 0.6) : x * narrow * corner * (1 + 1.6 * Math.max(0, 0.22 - up)) + lump * 1.7 * Math.sign(x), y + lump * 1.4, z * (0.72 + 0.28 * narrow) + n.fbm(y * 0.09, x * 0.2 + z, 3) * 1.5);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

const STONE = '#e6cfa8', STONE_LOW = '#a67f56', IRON = '#5b3230', IRON_HI = '#8d4a3c', NAVY = '#46586b';

function carrierShape(): THREE.BufferGeometry {
  const { length: L, width: W, deck } = CARRIER, k = new Kit(), l = L / 2, w = W / 2;
  // The hull: slices from bow to stern, narrow and raked in front.
  const rings: [number, number, number][] = [[-l - 5, 0.5, 0.2], [-l + 4, w * 0.42, 1.2], [-l + 20, w * 0.72, 4], [-l + 48, w * 0.88, 7], [l - 26, w * 0.88, 8], [l - 3, w * 0.76, 5]];
  const pos: number[] = [], idx: number[] = [], top = deck - 2.4, N = 6;
  for (const [z, half, keel] of rings) for (let j = 0; j < N; j++) {
    const f = [-1, -0.92, -0.6, 0.6, 0.92, 1][j], y = [top, 3, -4, -4, 3, top][j];
    pos.push(f * half * (y < top && y > 0 ? 0.86 : 1) * (y < 0 ? 0.6 : 1), y, z + (y < top ? keel * 0.35 : 0));
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < N - 1; j++) {
    const a = i * N + j;
    idx.push(a, a + 1, a + N, a + 1, a + N + 1, a + N);
  }
  const e = (rings.length - 1) * N;
  for (let j = 1; j < N - 1; j++) idx.push(e, e + j, e + j + 1);
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.setIndex(idx);
  const flatHull = hull.toNonIndexed();
  flatHull.computeVertexNormals();
  k.put(flatHull, '#7a2f2a', NAVY);
  k.box(W * 0.94, 2.4, L * 0.93, 0, top - 1, 2, '#34424f', '#4d6072');
  // Galleries and gun tubs along both sides.
  for (const s of [-1, 1]) {
    for (let z = -l + 26; z < l - 12; z += 15.5) {
      k.box(3.4, 0.5, 11, s * (w + 0.8), deck - 2.4, z, '#5a6b7a');
      for (let q = -5; q <= 5; q += 2.5) k.box(0.14, 1.2, 0.14, s * (w + 2.4), deck - 1.6, z + q, '#c8d2da');
      k.box(0.12, 0.12, 11, s * (w + 2.4), deck - 1.05, z, '#c8d2da');
    }
    for (const z of [-l + 34, l - 40]) {
      k.can(2.1, 2.4, 1.7, s * (w + 2.4), deck - 1.6, z, '#3c4a57', '#5a6b7a', 12);
      for (const q of [-0.5, 0.5]) k.bar(V(s * (w + 2.6), deck - 0.8, z + q), V(s * (w + 5.6), deck + 1.6, z + q), 0.26, '#22292f');
    }
  }
  // The island: bridge, funnel, mast.
  const x = w + 4, z = 14;
  k.box(8, 9, 30, x, deck + 4.5, z, '#52657a', '#6d8296');
  k.box(7, 5, 17, x, deck + 11.5, z - 3, '#5a6d82', '#7b91a5');
  k.box(8.6, 0.6, 19, x, deck + 14.2, z - 3, '#3c4a57');
  k.box(6, 3.6, 10, x, deck + 16.2, z - 5, '#6d8296', '#8ba0b3');
  k.box(6.3, 1.3, 10.3, x, deck + 16.6, z - 5, '#1d3547', '#3d7fa6');
  k.box(7.2, 1.2, 15, x, deck + 12.4, z - 3, '#1d3547', '#3d7fa6');
  k.can(2.6, 2.3, 9, x, deck + 16, z + 9.5, '#52657a', '#6d8296', 16);
  k.can(2.36, 2.36, 1.8, x, deck + 20.4, z + 9.5, '#1b2026', '#1b2026', 16);
  k.can(0.6, 0.3, 20, x, deck + 26, z - 2, '#8ba0b3', '#c8d2da', 8);
  for (const [y, half] of [[25, 4], [29, 3], [32.6, 2]]) k.box(0.24, 0.24, half * 2, x, deck + y, z - 2, '#c8d2da');
  k.box(0.3, 2, 4.6, x, deck + 34, z - 2, '#aab8c4');
  // Deck furniture: a tractor, crates, bombs nobody should be sitting on.
  k.box(2, 1.3, 3.2, w - 3, deck + 0.95, 34, '#e0a51c', '#ffd23f').box(1.4, 0.9, 1.2, w - 3, deck + 1.9, 34.6, '#22292f');
  for (const [a, b, c] of [[w - 3.4, 0, 44], [w - 5, 0, 45], [w - 4.2, 1.6, 44.6]]) k.box(1.5, 1.5, 1.5, a, deck + 0.95 + b, c, '#7a5330', '#b98a55');
  return k.done();
}

function deckTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 512, H = 2048;
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8c6a4c';
  g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 9) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,24,16' : '255,220,170'},${0.05 + Math.random() * 0.12})`;
    g.fillRect(0, y, W, 8);
    g.fillStyle = 'rgba(25,14,10,.4)';
    g.fillRect(0, y + 8, W, 1);
    for (let k = 0; k < 3; k++) g.fillRect(Math.random() * W, y, 1.5, 9);
  }
  for (let k = 0; k < 60; k++) {
    const x = Math.random() * W, y = Math.random() * H, r = 20 + Math.random() * 90, m = g.createRadialGradient(x, y, 0, x, y, r);
    m.addColorStop(0, 'rgba(20,14,14,.2)');
    m.addColorStop(1, 'rgba(20,14,14,0)');
    g.fillStyle = m;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Tyre marks down the middle, the painted lines, and a big round target at the back.
  g.strokeStyle = 'rgba(15,12,14,.18)';
  g.lineWidth = 9;
  for (let k = 0; k < 14; k++) {
    g.beginPath();
    const x = W / 2 + (Math.random() - 0.5) * 260;
    g.moveTo(x, H * (0.5 + Math.random() * 0.4));
    g.lineTo(x + (Math.random() - 0.5) * 30, H * Math.random() * 0.4);
    g.stroke();
  }
  g.fillStyle = '#f6ead2';
  for (let y = 60; y < H - 420; y += 120) g.fillRect(W / 2 - 6, y, 12, 70);
  g.fillRect(26, 30, 10, H - 60);
  g.fillRect(W - 36, 30, 10, H - 60);
  g.fillStyle = '#ffc21a';
  for (let x = 40; x < W - 40; x += 44) {
    g.beginPath();
    g.moveTo(x, 8);
    g.lineTo(x + 22, 8);
    g.lineTo(x + 34, 30);
    g.lineTo(x + 12, 30);
    g.fill();
  }
  for (const [r, col] of [[96, '#f6ead2'], [74, '#e8352b'], [50, '#f6ead2'], [26, '#e8352b']] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(W / 2, H - 230, r, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function trainShape(): THREE.BufferGeometry {
  // The engine leads (it runs toward +x), then four coaches: 13.5 m apart, like the solids.
  const k = new Kit();
  k.box(12, 1.2, 4, 0, 1.2, 0, '#221c22').put(new THREE.CylinderGeometry(1.75, 1.75, 8, 16).rotateZ(Math.PI / 2).translate(1.6, 3.6, 0), '#173b2f', '#2c6b52');
  k.box(3.6, 4.6, 4.2, -4, 4, 0, '#173b2f', '#2c6b52').box(4.4, 0.5, 5, -4, 6.5, 0, '#a82a22').can(0.7, 1, 2, 4.2, 6, 0, '#221c22', '#a82a22', 12).can(0.6, 0.6, 1, 1.2, 5.7, 0, '#d8a531', '#ffd76a', 10);
  k.put(new THREE.ConeGeometry(2, 2.4, 4).rotateZ(-Math.PI / 2).translate(6.6, 1.4, 0), '#a82a22');
  for (const x of [-4, -1.2, 1.6, 4.4]) for (const s of [-1, 1]) k.put(new THREE.CylinderGeometry(1.15, 1.15, 0.4, 14).rotateX(Math.PI / 2).translate(x, 1.2, s * 2), '#a82a22', '#d8493a');
  for (let c = 1; c < 5; c++) {
    const x = -13.5 * c, col = ['', '#b8372c', '#2f6f9a', '#d8a531', '#b8372c'][c];
    k.box(12, 0.8, 4, x, 1.2, 0, '#221c22').box(11.8, 4, 4.4, x, 3.7, 0, col).box(12.2, 0.6, 4.9, x, 5.9, 0, '#4a3a3a', '#6a5555').box(10.6, 1.3, 4.5, x, 4.3, 0, '#ffe7ac', '#fff3cf');
    for (let q = -4; q <= 4; q += 2.7) k.box(0.4, 1.4, 4.56, x + q, 4.3, 0, col);
    for (const w of [-4, 4]) for (const s of [-1, 1]) k.put(new THREE.CylinderGeometry(0.8, 0.8, 0.3, 12).rotateX(Math.PI / 2).translate(x + w, 0.8, s * 1.9), '#221c22');
  }
  return k.done();
}

function gooseShape() {
  const gold = '#d9911a', lit = '#ffdc6b';
  const body = merge(
    tint(blob(1.8, 2, 0.05, 4).scale(0.8, 0.75, 1.45), gold, lit),
    tint(new THREE.CylinderGeometry(0.34, 0.6, 2.6, 8).rotateX(-0.9).translate(0, 0.85, -2.9), gold, lit),
    tint(new THREE.SphereGeometry(0.66, 12, 10).translate(0, 1.75, -4), gold, lit),
    tint(new THREE.ConeGeometry(0.34, 1.1, 8).rotateX(-Math.PI / 2).translate(0, 1.6, -4.95), '#e8521f', '#ff8a3a'),
    tint(new THREE.ConeGeometry(0.9, 1.8, 6).rotateX(Math.PI / 2).scale(1, 0.4, 1).translate(0, 0.5, 2.9), gold, lit),
    ...[-1, 1].flatMap((s) => [tint(new THREE.SphereGeometry(0.24, 8, 8).translate(s * 0.5, 1.95, -4.25), '#ffffff'), tint(new THREE.SphereGeometry(0.12, 8, 8).translate(s * 0.66, 1.97, -4.36), '#151515')]),
  );
  const wing = tint(new THREE.SphereGeometry(1, 12, 6).scale(2.9, 0.16, 1.15).translate(2.9, 0, 0), gold, '#fff0a6');
  return { body, wing };
}

const BALLOONS = ['#ff4b3e', '#ffb62e', '#3aa0ff', '#ff6fb5', '#5bd36a', '#a66bff'];

export class Props {
  readonly group = new THREE.Group();
  private junk: { dispose(): void }[] = [];
  private mills: { o: THREE.Object3D; salt: number }[] = [];
  private balls: { o: THREE.Object3D; salt: number }[] = [];
  private trains: { o: THREE.Object3D; salt: number }[] = [];
  private lamp: THREE.Object3D | null = null;
  private blimps: { o: THREE.Object3D; salt: number; y: number }[] = [];
  readonly rings: THREE.InstancedMesh;
  private ringTone: THREE.InstancedBufferAttribute;
  private halo: THREE.Mesh;
  private balloons: THREE.InstancedMesh;
  private strings: THREE.InstancedMesh;
  private eyes: THREE.InstancedMesh;
  private geese: THREE.Group[] = [];
  /** Places the train is puffing from, for the smoke. */
  readonly puffs: THREE.Vector3[] = [];

  constructor(private air: Air, private isle: Island) {
    const paint = air.airy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), (s) => {
      // Weather: everything's a bit streaky and faded.
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.8 + 0.4 * texture2D(uNoise, vec2(vAirW.x + vAirW.z, vAirW.y * 0.35) * 0.045).r;');
    }, 'paint');
    const rock = rockMaterial(air, false);
    this.junk.push(paint, rock);
    const add = (p: Prop, g: THREE.BufferGeometry, m: THREE.Material = paint) => {
      const o = new THREE.Mesh(g, m);
      o.position.copy(p.p);
      o.rotation.y = p.yaw;
      o.castShadow = o.receiveShadow = true;
      this.group.add(o);
      this.junk.push(g);
      return o;
    };
    const at = <O extends THREE.Object3D>(o: O, p: Prop, x = 0, y = 0, z = 0) => {
      const g = new THREE.Group();
      g.position.copy(p.p);
      g.rotation.y = p.yaw;
      o.position.set(x, y, z);
      g.add(o);
      this.group.add(g);
      return o;
    };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material = paint) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = o.receiveShadow = true;
      this.junk.push(g);
      return o;
    };
    const board = (lines: string[], bg: string, fg: string, w: number, h: number) => {
      const t = sign(lines, bg, fg, 512, Math.round((512 * h) / w)), m = air.airy(new THREE.MeshLambertMaterial({ map: t, color: '#d2ccc2' }), undefined, 'board');
      this.junk.push(t, m);
      return mesh(new THREE.PlaneGeometry(w, h), m);
    };

    for (const p of isle.props) {
      const seed = Math.floor(p.salt * 1e6);
      if (p.kind === 'carrier') {
        add(p, carrierShape());
        const t = deckTexture(), m = air.airy(new THREE.MeshLambertMaterial({ map: t }), undefined, 'deck'), w = CARRIER.width / 2, l = CARRIER.length / 2;
        const s = new THREE.Shape([[-w, -l], [w, -l], [w, l - 14], [w - 5, l], [-w + 5, l], [-w, l - 14]].map(([x, y]) => new THREE.Vector2(x, y)));
        const g = new THREE.ExtrudeGeometry(s, { depth: 1.1, bevelEnabled: false }).rotateX(-Math.PI / 2), uv = g.attributes.uv, q = g.attributes.position;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, q.getX(i) / (w * 2) + 0.5, -q.getZ(i) / (l * 2) + 0.5);
        this.junk.push(t, m);
        at(mesh(g, m), p, 0, CARRIER.deck - 1.1, 0);
      } else if (p.kind === 'arch') {
        // The solids are in world space; bring them home.
        const pts: THREE.Vector3[] = [], fat: number[] = [];
        for (const s of p.solids) if (s.k === 'cap') {
          if (!pts.length) pts.push(s.a.clone());
          pts.push(s.b.clone());
          if (!fat.length) fat.push(s.r);
          fat.push(s.r);
        }
        const o = mesh(rockTube(pts, fat, seed), rock);
        this.group.add(o);
      } else if (p.kind === 'needle') {
        for (const s of [-1, 1]) at(mesh(rockFin(10.4, p.size + 10, 18, -s, seed + s), rock), p, s * 9.9, p.size / 2 - 5, 0);
      } else if (p.kind === 'aqueduct') {
        const top = p.size, wall = new THREE.Shape([new THREE.Vector2(-136, -14), new THREE.Vector2(136, -14), new THREE.Vector2(136, top + 18), new THREE.Vector2(-136, top + 18)]);
        for (let k = -4; k <= 3; k++) {
          const x = k * 38 + 19 - 19, hole = new THREE.Path(), r = 15.4;
          hole.moveTo(x - r, -13);
          hole.lineTo(x - r, top - 15);
          hole.absarc(x, top - 15, r, Math.PI, 0, true);
          hole.lineTo(x + r, -13);
          if (Math.abs(x) + r < 135) wall.holes.push(hole);
        }
        for (let x = -130; x <= 130; x += 12.4) {
          const hole = new THREE.Path();
          hole.moveTo(x - 4, top + 5);
          hole.lineTo(x - 4, top + 9.4);
          hole.absarc(x, top + 9.4, 4, Math.PI, 0, true);
          hole.lineTo(x + 4, top + 5);
          wall.holes.push(hole);
        }
        const g = new THREE.ExtrudeGeometry(wall, { depth: 8, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -4);
        const k = new Kit().put(g, STONE_LOW, STONE).box(274, 1.6, 10, 0, top + 2, 0, STONE_LOW, '#f3e2c2').box(274, 1.8, 10.4, 0, top + 18.4, 0, STONE, '#fff1d6');
        for (let q = -3; q < 3; q++) k.box(9, 3, 10.5, (q + 0.5) * 38, top - 15.5, 0, STONE_LOW, STONE);
        add(p, k.done());
      } else if (p.kind === 'bridge') {
        const top = p.size, k = new Kit();
        k.box(262, 1, 8, 0, top + 2, 0, '#5a3b2a', '#7a5238').box(262, 0.9, 0.7, 0, top - 2, -3.8, IRON).box(262, 0.9, 0.7, 0, top - 2, 3.8, IRON);
        for (const z of [-1.2, 1.2]) k.box(262, 0.35, 0.3, 0, top + 2.7, z, '#a9b2ba');
        for (let x = -130; x < 130; x += 6.5) {
          for (const z of [-3.8, 3.8]) k.bar(V(x, top - 2, z), V(x + 3.25, top + 1.6, z), 0.4, IRON, IRON_HI).bar(V(x + 3.25, top + 1.6, z), V(x + 6.5, top - 2, z), 0.4, IRON, IRON_HI);
          k.box(0.6, 0.3, 5, x, top + 2.6, 0, '#3a271c');
        }
        for (const x of [-96, -64, -30, 30, 64, 96]) {
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(V(x + sx * 3.4, -14, sz * 7), V(x + sx * 2, top - 2, sz * 3.6), 1, IRON, IRON_HI);
          for (let y = -12; y < top - 8; y += 9) {
            const f = (y + 14) / (top + 12), a = 3.4 - 1.4 * f, b = 7 - 3.4 * f;
            for (const s of [-1, 1]) k.bar(V(x - a, y, s * b), V(x + a, y + 9, s * b), 0.45, IRON, IRON_HI).bar(V(x + a, y, s * b), V(x - a, y + 9, s * b), 0.45, IRON, IRON_HI).bar(V(x + s * a, y, -b), V(x + s * a, y + 9, b), 0.45, IRON, IRON_HI);
            k.box(a * 2, 0.6, b * 2, x, y + 9, 0, IRON, IRON_HI);
          }
          k.box(9, 5, 16, x, -3, 0, STONE_LOW, STONE);
        }
        add(p, k.done());
        this.trains.push({ o: at(mesh(trainShape()), p, 0, top + 2.2, 0), salt: p.salt });
        this.puffs.push(new THREE.Vector3());
      } else if (p.kind === 'mill') {
        const h = p.size, k = new Kit();
        k.can(6.6, 4.6, h + 2, 0, h / 2 - 1, 0, '#cdb898', '#fffaf0', 20).put(new THREE.ConeGeometry(5.9, 6.4, 20).translate(0, h + 4, 0), '#7a4526', '#c98a4a');
        k.box(2, 3.4, 0.6, 0, 3.2, 6, '#2f6f9a').box(1.5, 1.9, 0.6, 0, h * 0.6, 5.3, '#2f6f9a').put(new THREE.CylinderGeometry(0.7, 0.7, 6, 10).rotateX(Math.PI / 2).translate(0, h, 6), '#4a2c1e', '#7a5238');
        add(p, k.done());
        const s = new Kit();
        s.put(new THREE.SphereGeometry(1.4, 12, 10), '#a82a22', '#d8493a');
        for (let b = 0; b < 4; b++) {
          const a = (b / 4) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
          s.bar(V(0, 0, 0), V(c * 21, n * 21, 0), 0.7, '#7a5238');
          const sail = new THREE.BufferGeometry();
          // A strip of canvas with a belly in it.
          const pts: number[] = [], M = 8;
          for (let i = 0; i < M; i++) for (const q of [[i, 0], [i + 1, 0], [i, 1], [i + 1, 0], [i + 1, 1], [i, 1]]) {
            const u = 4 + (q[0] / M) * 16.6, v = q[1] * (4.6 - (q[0] / M) * 1.4), belly = Math.sin((q[0] / M) * Math.PI) * q[1] * 1.1;
            pts.push(c * u - n * v, n * u + c * v, belly);
          }
          sail.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
          sail.computeVertexNormals();
          s.put(sail, b % 2 ? '#e8493a' : '#fff6e4', b % 2 ? '#ff6a55' : '#ffffff');
        }
        this.mills.push({ o: at(mesh(s.done()), p, 0, h, 8.5), salt: p.salt });
      } else if (p.kind === 'hangar') {
        // A great half-barrel of a shed, open at both ends.
        const shape = new THREE.Shape(), hole = new THREE.Path(), N = 20;
        shape.moveTo(-19.4, -3);
        for (let i = 0; i <= N; i++) {
          const a = Math.PI - (i / N) * Math.PI;
          shape.lineTo(Math.cos(a) * 19.4, Math.pow(Math.max(0, Math.sin(a)), 0.72) * 32 - 1.4);
        }
        shape.lineTo(19.4, -3);
        hole.moveTo(-16, -2.9);
        for (let i = 0; i <= N; i++) {
          const a = Math.PI - (i / N) * Math.PI;
          hole.lineTo(Math.cos(a) * 16, Math.pow(Math.max(0, Math.sin(a)), 0.6) * 24.5 - 1);
        }
        hole.lineTo(16, -2.9);
        shape.holes.push(hole);
        const k = new Kit();
        for (let s = 0; s < 8; s++) k.put(new THREE.ExtrudeGeometry(shape, { depth: 6, bevelEnabled: false }).translate(0, 0, -24 + s * 6), s % 2 ? '#b8342a' : '#dcc9a8', s % 2 ? '#ee5a48' : '#fff7e6');
        for (const z of [-24.3, 24.3]) for (const s of [-1, 1]) k.box(3.6, 22, 0.8, s * 17.6, 9, z, '#8a3b26', '#c4502e');
        k.can(0.3, 0.2, 14, 0, 37, 0, '#8ba0b3', '#ffffff', 6);
        add(p, k.done());
        const b = board(['BARN', 'DO NOT FLY THROUGH'], '#f8ecd0', '#a82a22', 21, 8);
        at(b, p, 0, 34, 24.8);
      } else if (p.kind === 'blimp') {
        const g = new Group3();
        const prof = [[0, -15], [2.6, -14.2], [4.9, -11.2], [6.3, -6.6], [6.7, -1], [6.2, 5], [4.8, 10], [2.6, 13.6], [0, 15]].map(([x, y]) => new THREE.Vector2(x, y));
        const k = new Kit().put(new THREE.LatheGeometry(prof, 20).rotateX(Math.PI / 2), '#8e9aa6', '#e9eef2');
        for (const a of [0.5, 2.64, 4.71]) k.put(blob(3.1, 2, 0.05, 3).scale(0.45, 1, 1.5).translate(0, 6.6, 11.5).rotateZ(a - Math.PI / 2), '#b8342a', '#ee5a48');
        k.put(new THREE.TorusGeometry(6.72, 0.24, 6, 24).translate(0, 0, -1), '#b8342a').put(new THREE.TorusGeometry(6.1, 0.24, 6, 24).translate(0, 0, 5.4), '#b8342a');
        const body = mesh(k.done());
        body.position.y = 6;
        g.add(body);
        const len = p.p.y + 6, rope = new Kit().can(0.16, 0.16, len, 0, -len / 2, 0, '#2a2227', '#3d3238', 5);
        // Little flags all the way up, so you've no excuse.
        for (let y = 10, i = 0; y < len - 4; y += 7, i++) rope.box(0.1, 1.5, 2.6, 0, -y, 1.5, i % 2 ? '#ffc21a' : '#e8352b');
        g.add(mesh(rope.done()));
        g.position.copy(p.p);
        g.rotation.y = p.yaw;
        this.group.add(g);
        this.blimps.push({ o: body, salt: p.salt, y: 6 });
      } else if (p.kind === 'ball') {
        const k = new Kit().can(0.42, 0.42, BALL.rope, 0, -BALL.rope / 2, 0, '#22252b', '#454b55', 6);
        for (let y = 1; y < BALL.rope - 5; y += 2.1) k.put(new THREE.TorusGeometry(0.75, 0.24, 5, 8).rotateY((y * 10) % 3).translate(0, -y, 0), '#3a4049', '#6c7682');
        k.put(new THREE.SphereGeometry(BALL.r, 28, 20).translate(0, -BALL.rope, 0), '#1c2026', '#59626e');
        // It has a face. It's pleased to see you.
        for (const f of [1, -1]) {
          for (const s of [-1, 1]) k.put(new THREE.SphereGeometry(1.5, 14, 12).scale(1, 1.25, 0.5).translate(s * 2.3, -BALL.rope + 1.6, f * 5.7), '#ffffff').put(new THREE.SphereGeometry(0.62, 10, 8).scale(1, 1.2, 0.5).translate(s * 2.1, -BALL.rope + 1.3, f * 6.35), '#111111');
          k.put(new THREE.TorusGeometry(2.3, 0.42, 6, 16, Math.PI).rotateZ(Math.PI).translate(0, -BALL.rope - 1.5, f * 5.95), '#e8352b');
        }
        const o = at(mesh(k.done()), p);
        this.balls.push({ o, salt: p.salt });
      } else if (p.kind === 'lighthouse') {
        const k = new Kit();
        for (let i = 0; i < 6; i++) k.can(5.4 - i * 0.42, 5 - i * 0.42, 6, 0, 3 + i * 6, 0, i % 2 ? '#fff6e6' : '#d8392c', i % 2 ? '#ffffff' : '#ee5a48', 20);
        k.can(4, 4, 0.8, 0, 36.4, 0, '#34424f', '#34424f', 20).can(2.3, 2.3, 4, 0, 38.8, 0, '#ffe08a', '#fff3c4', 12).put(new THREE.ConeGeometry(3.3, 3, 16).translate(0, 42.2, 0), '#a82a22', '#ee5a48');
        k.can(13, 9, 5, 0, -0.6, 0, '#8a5a40', '#c98a5a', 10);
        add(p, k.done());
        const beam = new THREE.Mesh(new THREE.ConeGeometry(16, 200, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, -100), new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          vertexShader: 'varying float vK; void main() { vK = -position.z / 200.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'varying float vK; void main() { gl_FragColor = vec4(vec3(1.0, 0.86, 0.55) * 0.2 * pow(1.0 - vK, 2.0), 1.0); }',
        }));
        this.junk.push(beam.geometry, beam.material);
        beam.position.copy(p.p).y += 39;
        this.group.add((this.lamp = beam));
      }
    }

    // --- Gates: fat striped rings, like something off a fairground.
    const ring = new THREE.TorusGeometry(21.6, 1.35, 12, 64), G = isle.gates.length;
    this.ringTone = new THREE.InstancedBufferAttribute(new Float32Array(G), 1);
    ring.setAttribute('aTone', this.ringTone);
    const rm = air.airy(new THREE.MeshLambertMaterial({ transparent: true }), (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTone; varying float vTone; varying float vAng;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = aTone; vAng = atan(position.y, position.x);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTone; varying float vAng;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float stripe = step(0.5, fract(vAng / 6.2832 * 16.0));
          diffuseColor.rgb = mix(vec3(0.95, 0.9, 0.82), vec3(0.85, 0.07, 0.04), stripe);
          diffuseColor.a = mix(0.34, 1.0, step(0.5, vTone));
          if (vTone > 1.5) diffuseColor.rgb = mix(vec3(1.0, 0.95, 0.8), vec3(1.0, 0.5, 0.02), stripe);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n if (vTone > 1.5) totalEmissiveRadiance += diffuseColor.rgb * (0.75 + 0.35 * sin(uTime * 7.0 - vAng * 2.0));');
    }, 'ring');
    this.rings = new THREE.InstancedMesh(ring, rm, G);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    isle.gates.forEach((g, i) => this.rings.setMatrixAt(i, m4.compose(g.p, q.setFromUnitVectors(V(0, 0, 1), g.dir), V(1, 1, 1))));
    this.rings.frustumCulled = false;
    this.group.add(this.rings);
    this.junk.push(ring, rm);
    // The next one also has a soft curtain of light across it.
    this.halo = new THREE.Mesh(new THREE.CircleGeometry(20.6, 48), new THREE.ShaderMaterial({
      uniforms: air.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy / 20.6; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${SKY} varying vec2 vP; void main() { float r = length(vP); float w = sin(r * 16.0 + uTime * 6.0) * 0.5 + 0.5; gl_FragColor = vec4(vec3(1.0, 0.62, 0.16) * (pow(r, 5.0) * 0.55 + w * pow(r, 2.0) * 0.07), 1.0); }`,
    }));
    this.group.add(this.halo);
    this.junk.push(this.halo.geometry, this.halo.material as THREE.Material);

    // --- Targets.
    const skin = new Kit().put(new THREE.LatheGeometry([[0, -1.22], [0.16, -1.2], [0.1, -1.08], [0.42, -0.86], [0.82, -0.36], [1, 0.16], [0.9, 0.62], [0.52, 0.94], [0, 1.04]].map(([x, y]) => new THREE.Vector2(x, y)), 20), '#b9b9b9', '#ffffff').done();
    const rubber = air.airy(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: '#8a8a8a' }), undefined, 'rubber');
    this.balloons = new THREE.InstancedMesh(skin, rubber, 130);
    const string = new Kit().can(0.05, 0.05, 9, 0, -9.4, 0, '#ffffff', '#ffffff', 4).done();
    this.strings = new THREE.InstancedMesh(string, paint, 130);
    const bull = new Kit();
    for (const [r, z, c] of [[5.2, 0, '#f8f1e2'], [4.1, 0.1, '#e8352b'], [3, 0.2, '#f8f1e2'], [1.9, 0.3, '#e8352b'], [0.8, 0.4, '#ffd23f']] as const) bull.put(new THREE.CylinderGeometry(r, r, 0.5 + z * 2, 32).rotateX(Math.PI / 2), c);
    bull.put(new THREE.SphereGeometry(7.4, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2.3).scale(1, 0.8, 1).translate(0, 9, 0), '#e8352b', '#fff6e6');
    for (let a = 0; a < 6; a++) bull.bar(V(0, 4.8, 0), V(Math.cos(a * 1.047) * 7.1, 10.4, Math.sin(a * 1.047) * 7.1), 0.08, '#ffffff');
    this.eyes = new THREE.InstancedMesh(bull.done(), paint, 16);
    for (const m of [this.balloons, this.strings, this.eyes]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      this.group.add(m);
      this.junk.push(m.geometry);
    }
    this.junk.push(rubber);
    const gs = gooseShape(), goldM = air.airy(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 120, specular: '#ffe9a0', emissive: '#5a3500' }), undefined, 'gold');
    this.junk.push(goldM, gs.body, gs.wing);
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group(), l = new THREE.Mesh(gs.wing, goldM), r = new THREE.Mesh(gs.wing, goldM);
      l.scale.x = -1;
      g.add(new THREE.Mesh(gs.body, goldM), l, r);
      g.scale.setScalar(1.35);
      g.visible = false;
      this.geese.push(g);
      this.group.add(g);
    }
  }

  /** `next`: the gate you want (-1: not racing). `racing` shows the rings at all. */
  update(t: number, next: number, racing: boolean) {
    for (const m of this.mills) m.o.rotation.z = millAngle(m.salt, t);
    for (const b of this.balls) b.o.rotation.z = ballAngle(b.salt, t);
    this.trains.forEach((k, i) => {
      const x = trainAt(k.salt, t) * 200;
      k.o.position.x = x;
      k.o.visible = Math.abs(x) < 230;
      k.o.getWorldPosition(this.puffs[i]).y += 7;
      if (Math.abs(x) > 150) this.puffs[i].y = -99;
    });
    if (this.lamp) this.lamp.rotation.y = t * 0.7;
    for (const b of this.blimps) {
      b.o.position.y = b.y + Math.sin(t * 0.7 + b.salt * 9) * 0.7;
      b.o.rotation.z = Math.sin(t * 0.5 + b.salt * 20) * 0.05;
    }
    this.rings.visible = racing;
    this.halo.visible = racing && next >= 0;
    if (!racing) return;
    const n = this.isle.gates.length, a = this.ringTone.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const ahead = next < 0 ? 0 : (i - (next % n) + n) % n;
      a[i] = next < 0 ? 1 : ahead === 0 ? 2 : ahead < 5 ? 1 : 0;
    }
    this.ringTone.needsUpdate = true;
    if (next >= 0) {
      const g = this.isle.gates[next % n];
      this.halo.position.copy(g.p);
      this.halo.quaternion.setFromUnitVectors(V(0, 0, 1), g.dir);
    }
  }

  /** Puts the targets where they are now. */
  targets(list: readonly Target[], popped: ReadonlySet<number>, t: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), next = new THREE.Vector3(), Y = V(0, 1, 0);
    let b = 0, e = 0, g = 0;
    for (const k of this.geese) k.visible = false;
    for (const k of list) {
      if (!alive(k, t) || popped.has(k.id)) continue;
      targetAt(k, t, p);
      const grow = Math.min(1, (t - k.born) * 1.6, (k.dies - t) * 2);
      if (k.kind === 'balloon' && b < 130) {
        q.setFromAxisAngle(V(0, 0, 1), Math.sin(t * 1.3 + k.salt * 9) * 0.12);
        s.setScalar(k.r * grow);
        this.balloons.setMatrixAt(b, m.compose(p, q, s));
        this.balloons.setColorAt(b, c.set(BALLOONS[Math.floor(k.salt * BALLOONS.length)]));
        this.strings.setMatrixAt(b++, m.compose(p, q, s.setScalar(grow)));
      } else if (k.kind === 'bullseye' && e < 16) {
        this.eyes.setMatrixAt(e++, m.compose(p, q.setFromAxisAngle(Y, t * 0.5 + k.salt * 9), s.setScalar(grow)));
      } else if (k.kind === 'goose' && g < this.geese.length) {
        const o = this.geese[g++];
        o.visible = true;
        o.position.copy(p);
        o.lookAt(targetAt(k, t - 0.1, next));
        const flap = Math.sin(t * 13) * 0.75;
        o.children[1].rotation.z = -flap;
        o.children[2].rotation.z = flap;
      }
    }
    this.balloons.count = this.strings.count = b;
    this.eyes.count = e;
    for (const x of [this.balloons, this.strings, this.eyes]) x.instanceMatrix.needsUpdate = true;
    if (this.balloons.instanceColor) this.balloons.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const j of this.junk) j.dispose();
    this.group.traverse((o) => o instanceof THREE.InstancedMesh && o.dispose());
    void this.air;
  }
}

class Group3 extends THREE.Group {}
