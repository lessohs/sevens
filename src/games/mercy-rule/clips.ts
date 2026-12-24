// Reads a fighter's movement file (art/rig.py `save`): 30 frames a second, pelvis position + one rotation per bone.

export interface Clip {
  n: number;
  /** Per frame: pelvis x y z, then (x y z w) for each bone. */
  data: Float32Array;
}
export interface ClipSet {
  bones: string[];
  stride: number;
  clips: Record<string, Clip>;
}
export const CLIP_FPS = 30;

export function readClips(buf: ArrayBuffer): ClipSet {
  const len = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as { bones: string[]; clips: Record<string, [number, number]> };
  const stride = 3 + head.bones.length * 4;
  const raw = new Int16Array(buf, 4 + len);
  const clips: ClipSet['clips'] = {};
  for (const [name, [at, n]] of Object.entries(head.clips)) {
    const data = new Float32Array(n * stride);
    for (let f = 0; f < n; f++) {
      const s = (at + f) * stride, d = f * stride;
      for (let k = 0; k < 3; k++) data[d + k] = raw[s + k] / 8000;
      for (let b = 0; b < head.bones.length; b++) {
        const i = s + 3 + b * 4, o = d + 3 + b * 4;
        data[o] = raw[i + 1] / 32767; data[o + 1] = raw[i + 2] / 32767; data[o + 2] = raw[i + 3] / 32767; data[o + 3] = raw[i] / 32767;
      }
    }
    clips[name] = { n, data };
  }
  return { bones: head.bones, stride, clips };
}

/** A pose: pelvis position then a rotation per bone, as in a clip frame. */
export type Pose = Float32Array;

export function samplePose(set: ClipSet, name: string, t: number, out: Pose, loop = false): Pose {
  const c = set.clips[name], s = set.stride;
  if (!c) throw new Error(`no clip ${name}`);
  let f = t * CLIP_FPS;
  if (loop) f = ((f % (c.n - 1)) + (c.n - 1)) % (c.n - 1);
  f = Math.min(Math.max(f, 0), c.n - 1);
  const a = Math.floor(f), b = Math.min(a + 1, c.n - 1);
  out.set(c.data.subarray(a * s, a * s + s));
  if (b !== a) mixPose(out, c.data.subarray(b * s, b * s + s), f - a);
  return out;
}

/** out moves towards b by w (0..1). `mask` scales w per bone. */
export function mixPose(out: Pose, b: Float32Array, w: number, mask?: Float32Array) {
  if (w <= 0) return;
  const wr = mask ? w * mask[0] : w;
  for (let i = 0; i < 3; i++) out[i] += (b[i] - out[i]) * wr;
  for (let i = 3, k = 0; i < out.length; i += 4, k++) {
    const u = mask ? w * mask[k] : w;
    if (u <= 0) continue;
    const d = out[i] * b[i] + out[i + 1] * b[i + 1] + out[i + 2] * b[i + 2] + out[i + 3] * b[i + 3], s = d < 0 ? -u : u;
    let l = 0;
    for (let j = 0; j < 4; j++) { const v = out[i + j] * (1 - u) + b[i + j] * s; out[i + j] = v; l += v * v; }
    l = 1 / Math.sqrt(l || 1);
    for (let j = 0; j < 4; j++) out[i + j] *= l;
  }
}
