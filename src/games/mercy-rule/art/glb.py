"""A tiny .glb writer: skinned meshes with face shapes, on a skeleton whose joints have no rest rotation (so a pose is
just one rotation per joint)."""
import json, struct
import numpy as np

CT = {np.dtype('float32'): 5126, np.dtype('uint16'): 5123, np.dtype('uint8'): 5121, np.dtype('uint32'): 5125}


class Glb:
    def __init__(s):
        s.b = bytearray(); s.j = dict(asset=dict(version='2.0', generator='mercy-rule'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[], materials=[], skins=[])

    def acc(s, a, type, target=None, norm=False, mm=False):
        while len(s.b) % 4: s.b.append(0)
        v = dict(buffer=0, byteOffset=len(s.b), byteLength=a.nbytes)
        if target: v['target'] = target
        s.b += a.tobytes(); s.j['bufferViews'].append(v)
        d = dict(bufferView=len(s.j['bufferViews']) - 1, componentType=CT[a.dtype], count=len(a), type=type)
        if norm: d['normalized'] = True
        if mm: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
        s.j['accessors'].append(d); return len(s.j['accessors']) - 1

    def skeleton(s, names, parents, pos):
        """pos: world rest positions."""
        first = len(s.j['nodes']); s.first = first
        for i, n in enumerate(names):
            p = parents[i]; t = pos[i] - (pos[p] if p >= 0 else 0); s.j['nodes'].append(dict(name=n, translation=[float(x) for x in t]))
        for i, p in enumerate(parents):
            if p >= 0: s.j['nodes'][first + p].setdefault('children', []).append(first + i)
            else: s.j['scenes'][0]['nodes'].append(first + i)
        ibm = np.tile(np.eye(4, dtype=np.float32), (len(names), 1, 1)); ibm[:, 3, :3] = -np.asarray(pos)
        s.j['skins'].append(dict(joints=[first + i for i in range(len(names))], inverseBindMatrices=s.acc(ibm.reshape(-1, 16).astype(np.float32), 'MAT4')))

    def material(s, name):
        for i, m in enumerate(s.j['materials']):
            if m['name'] == name: return i
        s.j['materials'].append(dict(name=name)); return len(s.j['materials']) - 1

    def mesh(s, name, P, N, idx, uv=None, W=None, mat='m', morphs=None, color=None, skin=True, uv2=None):
        at = dict(POSITION=s.acc(P.astype(np.float32), 'VEC3', 34962, mm=True), NORMAL=s.acc(N.astype(np.float32), 'VEC3', 34962))
        if uv is not None: u = uv.astype(np.float32).copy(); u[:, 1] = 1 - u[:, 1]; at['TEXCOORD_0'] = s.acc(u, 'VEC2', 34962)
        if uv2 is not None: at['TEXCOORD_1'] = s.acc(uv2.astype(np.float32), 'VEC2', 34962)
        if color is not None: at['COLOR_0'] = s.acc(np.clip(color * 255 + .5, 0, 255).astype(np.uint8), 'VEC4', 34962, norm=True)
        if W is not None:
            o = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, o, 1); w = w / np.maximum(w.sum(1, keepdims=True), 1e-9); q = np.floor(w * 255 + .5); q[:, 0] += 255 - q.sum(1)
            o = np.where(q > 0, o, 0); at['JOINTS_0'] = s.acc(o.astype(np.uint8), 'VEC4', 34962); at['WEIGHTS_0'] = s.acc(q.astype(np.uint8), 'VEC4', 34962, norm=True)
        ix = idx.astype(np.uint32 if len(P) > 65535 else np.uint16).ravel()
        prim = dict(attributes=at, indices=s.acc(ix, 'SCALAR', 34963), material=s.material(mat)); m = dict(name=name, primitives=[prim])
        if morphs:
            prim['targets'] = [dict(POSITION=s.acc(d.astype(np.float32), 'VEC3', 34962, mm=True)) for d in morphs.values()]; m['weights'] = [0.] * len(morphs); m['extras'] = dict(targetNames=list(morphs))
        s.j['meshes'].append(m); n = dict(name=name, mesh=len(s.j['meshes']) - 1)
        if skin and W is not None: n['skin'] = 0
        s.j['nodes'].append(n); s.j['scenes'][0]['nodes'].append(len(s.j['nodes']) - 1)

    def save(s, path):
        while len(s.b) % 4: s.b.append(0)
        if not s.j['skins']: del s.j['skins']
        s.j['buffers'] = [dict(byteLength=len(s.b))]; h = json.dumps(s.j, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
        open(path, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(h) + len(s.b)) + struct.pack('<I4s', len(h), b'JSON') + h + struct.pack('<I4s', len(s.b), b'BIN\0') + bytes(s.b))


def tris(Q): return np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])


def split(Q, uv):
    """Quads with per-corner uvs -> unique (vertex, uv) pairs. Returns (vertex ids, uvs, new quads)."""
    k = np.concatenate([Q.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 65536)], 1).astype(np.int64)
    u, inv = np.unique(k, axis=0, return_inverse=True); return u[:, 0], u[:, 1:] / 65536., inv.reshape(-1, 4)
