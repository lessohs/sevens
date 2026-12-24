"""Bodies for MERCY RULE, built from the MakeHuman base mesh and shape targets (CC0).

Everything is plain numpy: load the base mesh, mix shape targets, smooth it one level (Catmull-Clark, as a sparse
matrix so positions, skin weights and face shapes all go through the same operator), and work out joints and weights.
Y is up, the front is +Z, the character's left is +X, metres.
"""
import gzip, json, os
import numpy as np
import scipy.sparse as sp

DL = os.environ.get('MR_DL', '/tmp/claude-0/s/043071442716/scratchpad/dl')
DATA = DL + '/mpfb/src/mpfb/data'


class Base:
    def __init__(self):
        V, VT, F, FT, G = [], [], [], [], []
        groups, g = [], -1
        for line in open(DATA + '/3dobjs/base.obj'):
            p = line.split()
            if not p: continue
            if p[0] == 'v': V.append([float(x) for x in p[1:4]])
            elif p[0] == 'vt': VT.append([float(x) for x in p[1:3]])
            elif p[0] == 'g':
                if p[1] not in groups: groups.append(p[1])
                g = groups.index(p[1])
            elif p[0] == 'f':
                a = [x.split('/') for x in p[1:]]
                if len(a) == 3: a.append(a[2])
                F.append([int(x[0]) - 1 for x in a]); FT.append([int(x[1]) - 1 for x in a]); G.append(g)
        self.V = np.array(V); self.VT = np.array(VT); self.F = np.array(F); self.FT = np.array(FT)
        self.G = np.array(G); self.groups = groups
        w = json.load(open(DATA + '/rigs/standard/weights.game_engine.json'))['weights']
        rig = json.load(open(DATA + '/rigs/standard/rig.game_engine.json'))
        self.rig = rig.get('bones', rig)
        # parents before children
        order, todo = [], list(self.rig)
        while todo:
            for b in list(todo):
                p = self.rig[b]['parent']
                if not p or p in order: order.append(b); todo.remove(b)
        self.bones = order
        self.W = np.zeros((len(V), len(order)))
        for b, l in w.items():
            if b in order:
                for i, x in l: self.W[int(i), order.index(b)] = x
        self._t = {}

    def faces(self, *names):
        ids = [i for i, g in enumerate(self.groups) if g in names or any(n.endswith('*') and g.startswith(n[:-1]) for n in names)]
        return np.where(np.isin(self.G, ids))[0]

    def target(self, path):
        if path not in self._t:
            d = np.zeros_like(self.V)
            for line in gzip.open(f'{DATA}/targets/{path}.target.gz', 'rt'):
                p = line.split()
                if len(p) == 4 and p[0] != '#': d[int(p[0])] = [float(x) for x in p[1:]]
            self._t[path] = d
        return self._t[path]

    def shape(self, gender, race, old=0.0, muscle=0.5, weight=0.5, height=0.5, ideal=0.5, extra=()):
        """race: dict of caucasian/asian/african weights. muscle/weight/height/ideal 0..1 with .5 the average."""
        V = self.V.copy()
        tri = lambda x: {'min': max(0, 1 - 2 * x), 'average': 1 - abs(2 * x - 1), 'max': max(0, 2 * x - 1)}
        for age, aw in (('young', 1 - old), ('old', old)):
            if aw <= 0: continue
            for r, rw in race.items(): V += self.target(f'macrodetails/{r}-{gender}-{age}') * aw * rw
            for m, mw in tri(muscle).items():
                for k, kw in tri(weight).items():
                    c = aw * mw * kw
                    if c <= 0: continue
                    n = f'{gender}-{age}-{m}muscle-{k}weight'
                    V += self.target(f'macrodetails/universal-{n}') * c
                    if height != .5: V += self.target(f'macrodetails/height/{n}-{"max" if height > .5 else "min"}height') * c * abs(2 * height - 1)
                    if ideal != .5: V += self.target(f'macrodetails/proportions/{n}-{"ideal" if ideal > .5 else "uncommon"}proportions') * c * abs(2 * ideal - 1)
        for path, w in extra:
            for p in ([path.replace('LR/', 'l-'), path.replace('LR/', 'r-')] if 'LR/' in path else
                      [path, path.replace('-left', '-right')] if '-left' in path else [path]):
                V += self.target(p) * w
        return V

    def joints(self, V):
        """Joint positions (decimetres) for this body, from the base mesh's little joint cubes."""
        cache = {}
        def cube(n):
            if n not in cache: cache[n] = V[np.unique(self.F[self.faces(n)])].mean(0)
            return cache[n]
        def at(d):
            if d.get('strategy') == 'CUBE': return cube(d['cube_name'])
            if d.get('strategy') == 'VERTEX': return V[d['vertex_index']]
            if d.get('strategy') == 'MEAN': return V[d['vertex_indices']].mean(0)
            raise KeyError(d)
        return {b: (at(self.rig[b]['head']), at(self.rig[b]['tail'])) for b in self.bones}


def subdivide(F, n):
    """One Catmull-Clark step for quads F over n verts. Returns (S sparse [m x n], new quads, corner uv combos)."""
    E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]]), 1)
    U, inv = np.unique(E, axis=0, return_inverse=True); inv = inv.reshape(4, -1).T
    nf, ne = len(F), len(U)
    A = lambda r, c, v, s: sp.csr_matrix((v, (r, c)), shape=s)
    fp = A(np.repeat(np.arange(nf), 4), F.ravel(), np.full(nf * 4, .25), (nf, n))
    cnt = np.bincount(inv.ravel(), minlength=ne)
    ef = A(inv.ravel(), np.repeat(np.arange(nf), 4), np.ones(nf * 4), (ne, nf))
    mid = A(np.repeat(np.arange(ne), 2), U.ravel(), np.full(ne * 2, .5), (ne, n))
    inner = cnt == 2
    ep = sp.diags(np.where(inner, .5, 1.)) @ mid + sp.diags(np.where(inner, .25, 0.)) @ ef @ fp
    val = np.bincount(U.ravel(), minlength=n)  # edges per vertex
    vf = A(F.ravel(), np.repeat(np.arange(nf), 4), np.ones(nf * 4), (n, nf)); nfv = np.asarray(vf.sum(1)).ravel()
    ve = A(U.ravel(), np.repeat(np.arange(ne), 2), np.ones(ne * 2), (n, ne))
    border = np.zeros(n, bool); border[U[~inner].ravel()] = True
    k = np.maximum(val, 1).astype(float); q = np.maximum(nfv, 1)
    vin = sp.diags(1 / k) @ (sp.diags(1 / q) @ vf @ fp) + sp.diags(2 / k) @ (sp.diags(1 / k) @ ve @ mid) + sp.diags((k - 3) / k)
    be = sp.diags(np.where(~inner, 1., 0.)); bmid = ve @ be @ mid; bn = np.maximum(np.asarray((ve @ be).sum(1)).ravel(), 1)
    vb = sp.diags(.5 / bn) @ bmid + sp.identity(n) * .5
    vp = sp.diags(np.where(border, 0., 1.)) @ vin + sp.diags(np.where(border, 1., 0.)) @ vb
    S = sp.vstack([vp, ep, fp]).tocsr()
    fi = n + ne + np.arange(nf); e = n + inv
    Q = np.concatenate([np.stack([F[:, i], e[:, i], fi, e[:, (i + 3) % 4]], 1) for i in range(4)])
    return S, Q


def subdivide_uv(FT, VT):
    """The matching corner uvs (linear) for subdivide()'s quads: returns [4*nf, 4, 2]."""
    c = VT[FT]; m = (c + np.roll(c, -1, 1)) / 2; f = c.mean(1)
    return np.concatenate([np.stack([c[:, i], m[:, i], f, m[:, (i + 3) % 4]], 1) for i in range(4)])


def normals(V, F):
    n = np.cross(V[F[:, 2]] - V[F[:, 0]], V[F[:, 3]] - V[F[:, 1]])
    N = np.zeros_like(V)
    for i in range(4): np.add.at(N, F[:, i], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
