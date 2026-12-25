// node lod.mjs <folder with the packed .glb files>: lighter copies of each fighter, as lists of the triangles to keep.
// Run it again whenever a .glb changes. Needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer.
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
// How much of each part to keep: [close up on a phone, in the shadows].
const KEEP = { head: [0.4, 0.12], arms: [0.4, 0.12], body: [0.45, 0.14], gear: [0.5, 0.22] };
for (const id of ['cormac', 'nightjar', 'anvil', 'blackout']) {
  const doc = await io.readBinary(new Uint8Array(readFileSync(`${process.argv[2]}/${id}.glb`))), parts = [], data = [];
  let at = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const mat = p.getMaterial()?.getName() ?? '', keep = KEEP[mat];
    if (!keep) continue;
    const idx = new Uint32Array(p.getIndices().getArray()), pos = p.getAttribute('POSITION'), n = pos.getCount(), xyz = new Float32Array(n * 3), v = [0, 0, 0];
    for (let i = 0; i < n; i++) { pos.getElement(i, v); xyz.set(v, i * 3); }
    // Leave alone whatever moves when the face changes (the inside of the mouth looks flat until it opens), and the edges of clothes.
    const lock = new Uint8Array(n);
    for (const t of p.listTargets()) { const d = t.getAttribute('POSITION'); if (d) for (let i = 0; i < n; i++) { d.getElement(i, v); if (Math.hypot(...v) > 0.0018) lock[i] = 1; } }
    const lods = keep.map((k, shade) => MeshoptSimplifier.simplifyWithAttributes(idx, xyz, 3, new Float32Array(n), 1, [0], shade ? null : lock, Math.floor((idx.length * k) / 3) * 3, 0.02, !shade && mat === 'gear' ? ['Prune', 'LockBorder'] : ['Prune'])[0]);
    parts.push([mat, idx.length, ...lods.flatMap((l) => { const r = [at, l.length]; data.push(l); at += l.length; return r; })]);
  }
  const head = Buffer.from(JSON.stringify(parts)), pad = (4 - ((head.length + 4) % 4)) % 4, len = Buffer.alloc(4);
  len.writeUInt32LE(head.length + pad);
  const small = data.every((d) => d.every((x) => x < 65536)), body = Buffer.concat(data.map((d) => Buffer.from((small ? new Uint16Array(d) : d).buffer)));
  writeFileSync(`${process.argv[2]}/${id}.lod`, Buffer.concat([len, head, Buffer.alloc(pad, 32), body]));
  console.log(id, small ? 'u16' : 'u32', parts.map((p) => `${p[0]} ${p[1] / 3}>${p[3] / 3}>${p[5] / 3}`).join('  '), `${Math.round((4 + head.length + body.length) / 1024)} KB`);
}
