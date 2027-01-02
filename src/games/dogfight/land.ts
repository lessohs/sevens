// The island as you see it: banded red rock with green tops and pale beaches, its own shadows worked out ahead of
// time (so a whole canyon can lie in shade), and trees and white houses scattered over it.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Air } from './air.ts';
import { LAND, Noise, smooth, type Island } from './map.ts';
import { rng } from './rules.ts';

const CHUNK = 50;

/** The rock shader: layers of colour by height, grass where it's flat, sand by the water. */
export function rockMaterial(air: Air, land: boolean): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  return air.airy(mat, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vNorW; varying float vAo; ${land ? 'attribute float aAo;' : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n vNorW = normalize(mat3(modelMatrix) * objectNormal); vAo = ${land ? 'aAo' : '1.0'};`);
    s.fragmentShader = s.fragmentShader
      .replace('vec3 hazeAt(', `varying vec3 vNorW; varying float vAo; uniform vec3 uRock[4], uGrass[3], uSand; uniform vec4 uCover; uniform float uLava;
        vec4 tri(vec3 p, vec3 b, vec2 k) { return texture2D(uNoise, p.zy * k) * b.x + texture2D(uNoise, p.xz * k.xx) * b.y + texture2D(uNoise, p.xy * k) * b.z; }
        vec4 fineN;
        vec3 hazeAt(`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 W = vAirW, N = normalize(vNorW), B = pow(abs(N), vec3(3.0));
        B /= B.x + B.y + B.z;
        vec4 big = tri(W, B, vec2(0.0052, 0.011)), fine = tri(W, B, vec2(0.031, 0.075));
        fineN = fine;
        vec4 top = texture2D(uNoise, W.xz * 0.0085), wide = texture2D(uNoise, W.xz * 0.0013);
        // Layers laid down one on another, each its own colour, a little tilted.
        float lay = W.y * 0.052 + (big.r - 0.5) * 0.75 + (wide.g - 0.5) * 3.2;
        float a = texture2D(uNoise, vec2(lay * 0.31, 0.13)).r, b = texture2D(uNoise, vec2(lay * 0.83, 0.71)).g;
        vec3 rock = mix(uRock[0], uRock[1], smoothstep(0.36, 0.62, a));
        rock = mix(rock, uRock[2], smoothstep(0.56, 0.68, b) * 0.85);
        rock = mix(rock, uRock[3], smoothstep(0.4, 0.3, b) * 0.7);
        // Upright cracks and fluting, thin dark ledges, and grit up close.
        vec4 flute = tri(W, B, vec2(0.043, 0.006)), grit = tri(W, B, vec2(0.17, 0.21));
        float ledge = smoothstep(0.0, 0.09, abs(fract(lay * 2.6 + fine.r * 0.35) - 0.5)) ;
        rock *= 0.62 + 0.5 * fine.g + 0.32 * grit.r;
        rock *= mix(0.55, 1.08, smoothstep(0.3, 0.5, flute.b)) * mix(0.62, 1.0, ledge);
        rock *= mix(0.6, 1.0, smoothstep(0.27, 0.42, fine.b));
        fineN = fine * 0.62 + flute * 0.55 + grit * 0.4 - 0.285 + vec4(0.0, (ledge - 0.6) * 0.16, 0.0, 0.0);
        vec3 c = rock;
        ${land ? `
        float flatness = N.y + (fine.r - 0.5) * 0.22 + (top.g - 0.5) * 0.12;
        float green = smoothstep(uCover.x, uCover.y, flatness) * smoothstep(uCover.z, uCover.w, W.y + (top.b - 0.5) * 9.0);
        vec3 grass = mix(uGrass[0], uGrass[1], smoothstep(0.34, 0.7, top.r * 0.65 + fine.a * 0.35));
        grass = mix(grass, uGrass[2], smoothstep(0.57, 0.72, wide.b * 0.5 + top.a * 0.5) * 0.75);
        grass *= 0.8 + 0.42 * fine.r;
        c = mix(c, grass, green);
        float sand = smoothstep(8.0, 3.0, W.y + (top.b - 0.5) * 7.0) * smoothstep(0.5, 0.78, N.y);
        c = mix(c, uSand * (0.88 + 0.2 * fine.g), sand);` : `
        // Moss on top of the built-out rocks.
        c = mix(c, mix(uGrass[0], uGrass[1], 0.4) * (0.75 + 0.5 * fine.r), smoothstep(0.62, 0.86, N.y + (fine.r - 0.5) * 0.3) * smoothstep(14.0, 22.0, W.y));`}
        // Wet at the waterline.
        c *= mix(0.42, 1.0, smoothstep(0.1, 2.4, W.y + (fine.g - 0.5) * 1.6));
        diffuseColor.rgb = c * vAo;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${land ? `
        // Old Smokey: fire in the cracks round the crater, and a pool of it at the bottom.
        if (uLava > 0.0) {
          float R = length(vAirW.xz), slow = uTime * 0.012;
          float vein = abs(texture2D(uNoise, vAirW.xz * 0.011 + vAirW.y * vec2(0.009, -0.007)).r - 0.5) + abs(texture2D(uNoise, vAirW.xz * 0.027 + vAirW.y * vec2(-0.013, 0.019) - slow * 0.3).g - 0.5) * 0.35;
          float cracks = smoothstep(0.05, 0.012, vein) * smoothstep(175.0, 70.0, R);
          float pool = smoothstep(47.0, 34.0, R + (texture2D(uNoise, vAirW.xz * 0.02 + slow).b - 0.5) * 26.0);
          float crust = smoothstep(0.42, 0.6, texture2D(uNoise, vAirW.xz * 0.019 + vec2(slow, -slow * 0.7)).a);
          totalEmissiveRadiance += uLava * (vec3(2.6, 0.62, 0.09) * cracks * (1.0 - pool) + mix(vec3(3.4, 1.05, 0.16), vec3(0.5, 0.06, 0.015), crust) * pool);
        }` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4((fineN.rgb - 0.5) * vec3(1.9, 1.1, 1.9), 0.0)).xyz);`);
  }, land ? 'land' : 'rock');
}

/** A blob of leaves or stone: a ball knocked about by noise. */
export function blob(r: number, detail: number, rough: number, seed: number, squash = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position as THREE.BufferAttribute, n = new Noise(seed);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r, k = 1 + (n.get(x * 1.7 + 5, y * 1.7 + z * 1.3) + n.get(z * 2.9, x * 2.9 - y * 2.1) * 0.5) * rough;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * squash, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Paints a whole piece one colour, shaded from `low` at its foot to `high` at its top. */
export function tint(g: THREE.BufferGeometry, low: string, high = low): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g, p = out.attributes.position, c = new Float32Array(p.count * 3), a = new THREE.Color(low), b = new THREE.Color(high), m = new THREE.Color();
  let y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < p.count; i++) {
    y0 = Math.min(y0, p.getY(i));
    y1 = Math.max(y1, p.getY(i));
  }
  for (let i = 0; i < p.count; i++) m.copy(a).lerp(b, (p.getY(i) - y0) / (y1 - y0 || 1)).toArray(c, i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  out.deleteAttribute('uv');
  return out;
}
export const merge = (...g: THREE.BufferGeometry[]) => mergeGeometries(g.map((x) => (x.index ? x.toNonIndexed() : x)))!;

function treeShapes([trunk, low, high]: Island['style']['paint']['tree']): THREE.BufferGeometry[] {
  const mixed = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
  // An umbrella pine, a cypress and a bush.
  const pine = merge(
    tint(new THREE.CylinderGeometry(0.22, 0.42, 5.4, 6).translate(0, 2.4, 0), trunk, mixed(trunk, '#c98a60', 0.35)),
    tint(blob(2.9, 1, 0.16, 3, 0.42).translate(0.2, 5.7, 0), low, high),
    tint(blob(1.9, 1, 0.2, 9, 0.5).translate(-1.6, 5.1, 0.8), low, mixed(low, high, 0.8)),
  );
  const cypress = merge(
    tint(new THREE.CylinderGeometry(0.16, 0.2, 1, 5).translate(0, 0.4, 0), trunk),
    tint(new THREE.LatheGeometry([[0, 0.5], [0.95, 1.2], [1.15, 2.8], [0.85, 5.2], [0.4, 7.2], [0, 8.4]].map(([x, y]) => new THREE.Vector2(x, y)), 8), mixed(low, '#000000', 0.25), mixed(low, high, 0.7)),
  );
  const bush = tint(blob(1.25, 1, 0.22, 21, 0.7).translate(0, 0.45, 0), mixed(low, high, 0.12), mixed(high, '#ffffff', 0.08));
  return [pine, cypress, bush];
}

export function houseShape(): THREE.BufferGeometry {
  const wall = '#f6ecdc', roof = '#c4502e';
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, a: string, b = a) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), a, b);
  const gable = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
    return tint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(x, y, z - d / 2), '#a53c22', roof);
  };
  const parts = [box(7, 9, 7, 0, 2.5, 0, '#d9c3a6', wall), gable(8.2, 2.8, 8, 0, 7, 0), box(5, 6, 5, 4.4, 1, 1.2, '#d9c3a6', wall), gable(6, 2, 5.8, 4.4, 4, 1.2), box(1, 2.4, 1, -2, 9, 1.6, wall)];
  for (const [x, y, z] of [[-1.8, 4.6, 3.52], [1.6, 4.6, 3.52], [-1.8, 1.8, 3.52], [1.6, 4.6, -3.52], [-1.6, 4.6, -3.52], [-1.6, 1.6, -3.52]]) parts.push(box(1.1, 1.5, 0.12, x, y, z, '#2f6f9a'));
  for (const z of [-1.6, 1.6]) parts.push(box(0.12, 1.5, 1.1, -3.52, 4.4, z, '#2f6f9a'));
  return merge(...parts);
}

export class Land {
  readonly group = new THREE.Group();
  private geos: THREE.BufferGeometry[] = [];
  private shade: THREE.DataTexture;
  private rock: THREE.Material;
  private leaf: THREE.Material;
  private static readonly S = 326;

  constructor(private air: Air, private isle: Island) {
    const S = Land.S;
    this.shade = new THREE.DataTexture(new Uint16Array(S * S), S, S, THREE.RedFormat, THREE.HalfFloatType);
    this.shade.minFilter = this.shade.magFilter = THREE.LinearFilter;
    air.u.uShade.value = this.shade;
    this.rock = rockMaterial(air, true);
    this.leaf = air.airy(new THREE.MeshLambertMaterial({ vertexColors: true }), undefined, 'leaf');
    this.ground();
    this.plant();
  }

  private ground() {
    const { n, cell, half } = LAND, H = this.isle.height, parts = (n - 1) / CHUNK, side = CHUNK + 1;
    // How shut-in each spot is: lower than its surroundings means darker.
    const blur = (r: number) => {
      const a = new Float32Array(n * n), b = new Float32Array(n * n), w = 2 * r + 1;
      for (let j = 0; j < n; j++) {
        let s = 0;
        for (let i = -r; i <= r; i++) s += Math.max(0, H[j * n + Math.min(n - 1, Math.max(0, i))]);
        for (let i = 0; i < n; i++) {
          a[j * n + i] = s / w;
          s += Math.max(0, H[j * n + Math.min(n - 1, i + r + 1)]) - Math.max(0, H[j * n + Math.max(0, i - r)]);
        }
      }
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = -r; j <= r; j++) s += a[Math.min(n - 1, Math.max(0, j)) * n + i];
        for (let j = 0; j < n; j++) {
          b[j * n + i] = s / w;
          s += a[Math.min(n - 1, j + r + 1) * n + i] - a[Math.max(0, j - r) * n + i];
        }
      }
      return b;
    };
    const near = blur(3), far = blur(12);
    const index = new Uint16Array(CHUNK * CHUNK * 6);
    let k = 0;
    for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
      const a = j * side + i;
      index.set([a, a + side, a + 1, a + side + 1, a + 1, a + side], k);
      k += 6;
    }
    const idx = new THREE.BufferAttribute(index, 1), up = new THREE.Vector3();
    for (let cj = 0; cj < parts; cj++) for (let ci = 0; ci < parts; ci++) {
      const pos = new Float32Array(side * side * 3), nor = new Float32Array(side * side * 3), ao = new Float32Array(side * side);
      let top = -99;
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
        const gi = ci * CHUNK + i, gj = cj * CHUNK + j, g = gj * n + gi, v = j * side + i, h = H[g];
        top = Math.max(top, h);
        const x = gi * cell - half, z = gj * cell - half;
        pos.set([x, h, z], v * 3);
        const l = H[g - (gi > 0 ? 1 : 0)], r = H[g + (gi < n - 1 ? 1 : 0)], u = H[g - (gj > 0 ? n : 0)], d = H[g + (gj < n - 1 ? n : 0)];
        up.set(l - r, 2 * cell, u - d).normalize().toArray(nor, v * 3);
        ao[v] = Math.min(1.12, Math.max(0.34, 1 + (h - near[g]) * 0.022 + (h - far[g]) * 0.0062));
      }
      if (top < -2) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('aAo', new THREE.BufferAttribute(ao, 1));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, this.rock);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
  }

  private plant() {
    const r = rng(this.isle.seed ^ 0x7ee5), isle = this.isle, noise = new Noise(isle.seed ^ 99), up = new THREE.Vector3();
    const shapes = treeShapes(isle.style.paint.tree);
    this.geos.push(...shapes);
    // Planted in square patches, so the ones out of view aren't drawn.
    const PATCH = 420, W = 6, patches = Array.from({ length: W * W }, () => shapes.map(() => [] as THREE.Matrix4[]));
    const patch = (v: number) => Math.min(W - 1, Math.max(0, Math.floor(v / PATCH + W / 2)));
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    let left = isle.style.paint.tree[3];
    for (let tries = 0; tries < 26000 && left > 0; tries++) {
      const a = r() * Math.PI * 2, d = 250 + r() * 900, x = Math.cos(a) * d, z = Math.sin(a) * d, y = isle.ground(x, z);
      if (y < 9 || isle.slope(x, z, up).y < 0.8) continue;
      const wood = noise.fbm(x / 90, z / 90, 3);
      if (wood + r() * 0.5 < 0.12) continue;
      if (isle.props.some((o) => o.kind !== 'carrier' && Math.hypot(o.p.x - x, o.p.z - z) < (o.kind === 'hangar' ? 52 : 15))) continue;
      if (isle.towns.some((o) => Math.hypot(o.x - x, o.z - z) < 9)) continue;
      const kind = r() < 0.4 ? 0 : r() < 0.45 ? 1 : 2, k = 0.75 + r() * 0.75;
      patches[patch(z) * W + patch(x)][kind].push(new THREE.Matrix4().compose(p.set(x, y - 0.3, z), q.setFromAxisAngle(Y, r() * 7), s.set(k, k * (0.85 + r() * 0.35), k)));
      left--;
    }
    for (const p of patches) p.forEach((list, kind) => {
      if (!list.length) return;
      const m = new THREE.InstancedMesh(shapes[kind], this.leaf, list.length);
      list.forEach((t, i) => m.setMatrixAt(i, t));
      m.computeBoundingSphere();
      m.castShadow = kind < 2;
      m.receiveShadow = true;
      this.group.add(m);
    });
    const house = houseShape(), homes = new THREE.InstancedMesh(house, this.leaf, isle.towns.length), tones = ['#ffffff', '#ffe9d2', '#ffd9c9', '#fff3c9', '#e9f0ff'].map((c) => new THREE.Color(c));
    this.geos.push(house);
    isle.towns.forEach((t, i) => {
      const k = 0.85 + r() * 0.4;
      homes.setMatrixAt(i, new THREE.Matrix4().compose(p.copy(t), q.setFromAxisAngle(Y, r() * 7), s.set(k, k * (0.9 + r() * 0.4), k)));
      homes.setColorAt(i, tones[Math.floor(r() * tones.length)]);
    });
    homes.castShadow = homes.receiveShadow = true;
    if (isle.towns.length) this.group.add(homes);
  }

  /** Works out which parts of the island the hills shade, for the sun as it is now. */
  shine() {
    const S = Land.S, { n, cell } = LAND, H = this.isle.height, sun = this.air.u.uSun.value, flat = Math.hypot(sun.x, sun.z);
    const dx = sun.x / flat, dz = sun.z / flat, rise = sun.y / flat, out = this.shade.image.data as unknown as Uint16Array;
    const step = 2, reach = Math.min(170, 260 / rise / (step * cell));
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      let top = -40, x = i * 2, y = j * 2;
      for (let k = 1; k <= reach; k++) {
        x += dx * step;
        y += dz * step;
        if (x < 0 || y < 0 || x > n - 1 || y > n - 1) break;
        const h = H[(y | 0) * n + (x | 0)] - k * step * cell * rise;
        if (h > top) top = h;
      }
      out[j * S + i] = THREE.DataUtils.toHalfFloat(top);
    }
    this.shade.needsUpdate = true;
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    this.shade.dispose();
    this.rock.dispose();
    this.leaf.dispose();
    this.group.traverse((o) => o instanceof THREE.InstancedMesh && o.dispose());
  }
}

export { smooth };
