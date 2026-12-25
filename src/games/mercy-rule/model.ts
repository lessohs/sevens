// Loads a fighter: the mesh, its skeleton and all its textures, wired to the right materials.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { type Maps, type SkinState, cordMaterial, eyeMaterial, gearMaterial, hairMaterial, lashMaterial, marked, skinMaterial, skinState } from './looks.ts';
import { file, retry } from './retry.ts';
import type { FighterId } from './roster.ts';

const files = import.meta.glob<string>('./assets/fighters/*', { query: '?url', import: 'default', eager: true });
const url = (n: string) => files[`./assets/fighters/${n}`];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const images = new THREE.TextureLoader();

/** Largest texture edge; phones get half size. */
let limit = 4096;
export const textureLimit = (n: number) => { limit = n; };

function tex(name: string, srgb: boolean): Promise<THREE.Texture | undefined> {
  const u = url(name);
  if (!u) return Promise.resolve(undefined);
  return retry(() => images.loadAsync(u)).then((t) => {
    const im = t.image as HTMLImageElement, k = limit / Math.max(im.width, im.height);
    if (k < 1) {
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
      t.image = c as unknown as HTMLImageElement;
    }
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  });
}
async function maps(base: string): Promise<Maps | null> {
  const [c, n, m, e] = await Promise.all([tex(`${base}_c.webp`, true), tex(`${base}_n.webp`, false), tex(`${base}_m.webp`, false), tex(`${base}_e.webp`, false)]);
  return c ? { c, n, m, e } : null;
}

const HAIR: Record<FighterId, [number, number]> = { anvil: [0x0b0806, 0.6], nightjar: [0x0d0a09, 0.36], cormac: [0x8c8278, 0.5], blackout: [0xb9c6c9, 0.4] };

export interface Model {
  id: FighterId;
  root: THREE.Group;
  bones: Record<string, THREE.Bone>;
  /** Rest position of each joint in the body's own space. */
  rest: Record<string, THREE.Vector3>;
  meshes: Record<string, THREE.SkinnedMesh>;
  state: SkinState;
  /** Fewer triangles for slow devices; and whether hair throws its own shadow. */
  detail(full: boolean): void;
  face(shape: string, v: number): void;
  /** Another, much simpler, body that moves exactly with this one (somebody else sees to its material). */
  twin(): THREE.SkinnedMesh[];
  dispose(): void;
}

/** The lighter copies made by art/lod.mjs: for each part, the triangles worth keeping. */
interface Lod { mat: string; count: number; low: THREE.BufferAttribute; shade: THREE.BufferAttribute }
async function lods(id: FighterId): Promise<Lod[]> {
  const u = url(`${id}.lod`);
  if (!u) return [];
  try {
    const b = await file(u), n = new DataView(b).getUint32(0, true);
    const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as [string, number, number, number, number, number][];
    const list = (at: number, len: number) => new THREE.BufferAttribute(new Uint16Array(b, 4 + n + at * 2, len), 1);
    return parts.map(([mat, count, a, an, s, sn]) => ({ mat, count, low: list(a, an), shade: list(s, sn) }));
  } catch { return []; }
}
/** Teeth: yellower at the gum, paler at the edge, darker towards the back of the mouth. */
function enamel(): THREE.DataTexture {
  const n = 16, px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const e = x / (n - 1), k = (0.5 + 0.38 * Math.min(1, e * 1.8)) * (1 - 0.72 * (y / (n - 1))); px.set([232 * k, (208 + 14 * e) * k, (164 + 36 * e) * k, 255], (y * n + x) * 4); }
  const t = new THREE.DataTexture(px, n, n);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
/** The triangles of one strand of hair in every `n`, spread evenly over the head. A strand is whatever hangs together. */
function thin(g: THREE.BufferGeometry, n: number): THREE.BufferAttribute {
  const idx = g.index!.array, count = g.attributes.position.count, up = new Uint32Array(count).map((_, i) => i);
  const top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < idx.length; i += 3) { const a = top(idx[i]); up[top(idx[i + 1])] = a; up[top(idx[i + 2])] = a; }
  const seen = new Int32Array(count).fill(-1), keep: number[] = [];
  let strands = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = top(idx[i]);
    if (seen[a] < 0) seen[a] = strands++;
    // Scattered rather than every nth, so no comb lines show.
    if (((seen[a] * 2654435761) >>> 16) % n === 0) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  return new THREE.BufferAttribute(count > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1);
}
/** 1 for whatever is worn on a forearm or hand (you should always see your own sleeves), 0 for the rest. */
function limbs(o: THREE.SkinnedMesh): THREE.BufferAttribute {
  const j = o.geometry.attributes.skinIndex, w = o.geometry.attributes.skinWeight, on = o.skeleton.bones.map((b) => +/^(lowerarm|hand|thumb|index|middle|ring|pinky)_/.test(b.name));
  return new THREE.BufferAttribute(new Float32Array(j.count).map((_, i) => { let s = 0; for (let k = 0; k < 4; k++) s += on[j.getComponent(i, k)] * w.getComponent(i, k); return s > 0.5 ? 1 : 0; }), 1);
}
const SMALL = /^(eye_|teeth|tongue|lash|bead)|_edge$/;

export async function loadModel(id: FighterId): Promise<Model> {
  const state = skinState();
  const [gltf, light, head, arms, body, gear, dmg] = await Promise.all([retry(() => loader.loadAsync(url(`${id}.glb`))), lods(id), maps(`${id}_head`), maps(`${id}_arms`), maps(`${id}_body`), maps(`${id}_gear`), tex(`${id}_dmg.webp`, false)]);
  const root = new THREE.Group();
  root.add(...gltf.scene.children);
  const bones: Model['bones'] = {}, rest: Model['rest'] = {}, meshes: Model['meshes'] = {};
  root.updateMatrixWorld(true);
  const mats: Record<string, THREE.Material> = {};
  const make = (n: string): THREE.Material => {
    if (n === 'head') return skinMaterial(head!, state, 5, dmg);
    if (n === 'arms') return skinMaterial(arms!, state, 5);
    if (n === 'body') return skinMaterial(body!, state, 9);
    if (n === 'gear') return gearMaterial(gear!, state);
    if (n === 'eye_l') return eyeMaterial(id, id === 'anvil');
    if (n === 'eye_r') return eyeMaterial(id);
    if (n === 'teeth') return new THREE.MeshPhysicalMaterial({ map: enamel(), roughness: 0.28, specularIntensity: 0.7, envMapIntensity: 0.45 });
    if (n === 'tongue') return new THREE.MeshPhysicalMaterial({ color: 0x742c2b, roughness: 0.34, envMapIntensity: 0.45 });
    if (n === 'lashes') return lashMaterial();
    if (n === 'hair') return hairMaterial(state, ...HAIR[id]);
    if (n === 'rope') return cordMaterial('rope', 0x9a7c52);
    if (n === 'cord') return cordMaterial('cord', id === 'nightjar' ? 0x8c1216 : 0x1a1512);
    if (n === 'braid') return cordMaterial('braid', 0x1a1412);
    if (n === 'steel') return new THREE.MeshStandardMaterial({ color: 0x8a8782, metalness: 1, roughness: 0.38 });
    if (n === 'gold') return new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 1, roughness: 0.34 });
    if (n === 'iron') return new THREE.MeshStandardMaterial({ color: 0x4a4642, metalness: 1, roughness: 0.46 });
    if (n === 'bead') return new THREE.MeshPhysicalMaterial({ color: 0x1c0c08, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
    return new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.8, side: THREE.DoubleSide });
  };
  root.traverse((o) => {
    if (o instanceof THREE.Bone) {
      bones[o.name] = o;
      rest[o.name] = o.getWorldPosition(new THREE.Vector3());
    }
    if (o instanceof THREE.SkinnedMesh) {
      const n = (o.material as THREE.Material).name;
      o.material = mats[n] ??= marked(make(n));
      if (n === 'gear') o.geometry.setAttribute('aLimb', limbs(o));
      o.castShadow = !SMALL.test(n) && !SMALL.test(o.name);
      o.receiveShadow = true;
      o.frustumCulled = false;
      meshes[o.name] = o;
    }
  });
  const swaps: { mesh: THREE.SkinnedMesh; full: THREE.BufferGeometry; low: THREE.BufferGeometry }[] = [], shades: THREE.SkinnedMesh[] = [], locks: THREE.SkinnedMesh[] = [], flat = new THREE.MeshBasicMaterial();
  for (const o of Object.values(meshes)) {
    const n = Object.keys(mats).find((k) => mats[k] === o.material)!, g = o.geometry, l = light.find((q) => q.mat === n && q.count === g.index?.count);
    if (!l && n !== 'hair') continue;
    const cut = (index: THREE.BufferAttribute, morphs: boolean) => {
      const c = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) if (morphs || k === 'position' || k === 'normal' || k.startsWith('skin')) c.setAttribute(k, a);
      if (morphs) { c.morphAttributes = g.morphAttributes; c.morphTargetsRelative = g.morphTargetsRelative; }
      c.boundingSphere = g.boundingSphere; c.boundingBox = g.boundingBox;
      return c.setIndex(index);
    };
    swaps.push({ mesh: o, full: g, low: cut(l ? l.low : thin(g, 2), true) });
    // Shadows come from a much simpler body that only the lamps see (layer 2).
    const s = new THREE.SkinnedMesh(cut(l ? l.shade : thin(g, 4), false), flat);
    s.bind(o.skeleton, o.bindMatrix);
    s.position.copy(o.position); s.quaternion.copy(o.quaternion); s.scale.copy(o.scale);
    s.castShadow = true; s.frustumCulled = false; s.layers.set(2);
    o.castShadow = false;
    o.parent!.add(s);
    shades.push(s);
    if (!l) locks.push(s);
  }
  return {
    id, root, bones, rest, meshes, state,
    face(shape, v) {
      for (const m of Object.values(meshes)) {
        const i = m.morphTargetDictionary?.[shape];
        if (i !== undefined) m.morphTargetInfluences![i] = v;
      }
    },
    twin: () => shades.map((s) => {
      const m = new THREE.SkinnedMesh(s.geometry, flat);
      m.bind(s.skeleton, s.bindMatrix); m.position.copy(s.position); m.quaternion.copy(s.quaternion); m.scale.copy(s.scale); m.frustumCulled = false;
      s.parent!.add(m);
      return m;
    }),
    detail(full) {
      for (const s of swaps) s.mesh.geometry = full ? s.full : s.low;
      for (const h of locks) h.castShadow = full;
    },
    dispose() {
      for (const s of swaps) { s.full.dispose(); s.low.dispose(); }
      flat.dispose();
      for (const m of [...Object.values(meshes), ...shades]) { m.geometry.dispose(); m.skeleton.dispose(); }
      // Some pictures are only known to the shaders (the glow, the bruises), so go through what was loaded too.
      for (const s of [head, arms, body, gear]) if (s) for (const t of Object.values(s) as (THREE.Texture | undefined)[]) t?.dispose();
      dmg?.dispose();
      for (const m of Object.values(mats)) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
        m.dispose();
      }
    },
  };
}
