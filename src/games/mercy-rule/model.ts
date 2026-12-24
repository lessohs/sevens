// Loads a fighter: the mesh, its skeleton and all its textures, wired to the right materials.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { type Maps, type SkinState, cordMaterial, eyeMaterial, gearMaterial, hairMaterial, lashMaterial, skinMaterial, skinState } from './looks.ts';
import type { FighterId } from './roster.ts';

const files = import.meta.glob<string>('./assets/fighters/*', { query: '?url', import: 'default', eager: true });
const url = (n: string) => files[`./assets/fighters/${n}`];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const images = new THREE.TextureLoader();

function tex(name: string, srgb: boolean): Promise<THREE.Texture | undefined> {
  const u = url(name);
  if (!u) return Promise.resolve(undefined);
  return images.loadAsync(u).then((t) => {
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
  face(shape: string, v: number): void;
  dispose(): void;
}

export async function loadModel(id: FighterId): Promise<Model> {
  const state = skinState();
  const [gltf, head, arms, body, gear, dmg] = await Promise.all([loader.loadAsync(url(`${id}.glb`)), maps(`${id}_head`), maps(`${id}_arms`), maps(`${id}_body`), maps(`${id}_gear`), tex(`${id}_dmg.webp`, false)]);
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
    if (n === 'teeth') return new THREE.MeshPhysicalMaterial({ color: 0xcfc4b0, roughness: 0.3, specularIntensity: 0.8 });
    if (n === 'tongue') return new THREE.MeshPhysicalMaterial({ color: 0x8c3a38, roughness: 0.4 });
    if (n === 'lashes') return lashMaterial();
    if (n === 'hair') return hairMaterial(...HAIR[id]);
    if (n === 'rope') return cordMaterial('rope', 0x9a7c52);
    if (n === 'cord') return cordMaterial('cord', id === 'nightjar' ? 0x8c1216 : 0x1a1512);
    if (n === 'braid') return cordMaterial('braid', 0x1a1412);
    if (n === 'steel') return new THREE.MeshStandardMaterial({ color: 0x8a8782, metalness: 1, roughness: 0.38 });
    if (n === 'gold') return new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 1, roughness: 0.34 });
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
      o.material = mats[n] ??= make(n);
      o.castShadow = n !== 'lashes';
      o.receiveShadow = true;
      o.frustumCulled = false;
      meshes[o.name] = o;
    }
  });
  return {
    id, root, bones, rest, meshes, state,
    face(shape, v) {
      for (const m of Object.values(meshes)) {
        const i = m.morphTargetDictionary?.[shape];
        if (i !== undefined) m.morphTargetInfluences![i] = v;
      }
    },
    dispose() {
      for (const m of Object.values(meshes)) m.geometry.dispose();
      for (const m of Object.values(mats)) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
        m.dispose();
      }
    },
  };
}
