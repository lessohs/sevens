"""Reads CMU motion capture (BVH, free to use) and turns it into world-space joint positions and rotations."""
import numpy as np, os
from human import DL
from functools import lru_cache


def qmul(a, b):
    w, x, y, z = np.moveaxis(a, -1, 0); W, X, Y, Z = np.moveaxis(b, -1, 0)
    return np.stack([w * W - x * X - y * Y - z * Z, w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W], -1)
def qinv(a): return a * np.array([1, -1, -1, -1.])
def qrot(q, v):
    u = q[..., 1:]; t = 2 * np.cross(u, v); return v + q[..., :1] * t + np.cross(u, t)
def qaxis(ax, a):
    ax = np.asarray(ax, float); ax = ax / np.linalg.norm(ax, axis=-1, keepdims=True); a = np.asarray(a)[..., None]; return np.concatenate([np.cos(a / 2), np.sin(a / 2) * ax], -1)
def qfrom(a, b):
    """Shortest rotation taking direction a to b."""
    a = a / np.linalg.norm(a, axis=-1, keepdims=True); b = b / np.linalg.norm(b, axis=-1, keepdims=True); w = 1 + (a * b).sum(-1, keepdims=True); q = np.concatenate([w, np.cross(a, b)], -1); return q / np.maximum(np.linalg.norm(q, axis=-1, keepdims=True), 1e-9)
def qnorm(q): return q / np.linalg.norm(q, axis=-1, keepdims=True)
def slerp(a, b, t):
    t = np.asarray(t)[..., None]; d = (a * b).sum(-1, keepdims=True); b = np.where(d < 0, -b, b); d = np.abs(d).clip(0, 1); th = np.arccos(d); s = np.sin(th); near = s < 1e-4; s = np.where(near, 1, s); return qnorm(np.where(near, a * (1 - t) + b * t, a * np.sin((1 - t) * th) / s + b * np.sin(t * th) / s))


@lru_cache(None)
def bvh(name):
    """name like '14_01'. Frames at 60 a second; frame 0 is the T-pose. Returns joints, parents, world rot, world pos (m)."""
    s = name.split('_')[0]; f = open(f'{DL}/cmu/data/{int(s):03d}/{name}.bvh').read().split('MOTION'); names, par, off, ch, st = [], [], [], [], [-1]; end = False
    for l in f[0].split('\n'):
        p = l.split()
        if not p: continue
        if p[0] in ('ROOT', 'JOINT'): names.append(p[1]); par.append(st[-1]); cur = len(names) - 1; end = False
        elif p[0] == 'End': end = True
        elif p[0] == '{': st.append(-2 if end else cur)
        elif p[0] == '}': 
            if st.pop() == -2: end = False
        elif p[0] == 'OFFSET' and not end: off.append([float(x) for x in p[1:4]])
        elif p[0] == 'CHANNELS': ch.append(p[2:])
    par = [p for p in par]; L = f[1].strip().split('\n'); dt = float(L[1].split()[2]); D = np.array([x.split() for x in L[2:]], float); step = max(1, round(1 / 60 / dt)); D = np.concatenate([D[:1], D[1::step]]); n = len(D); SC = .0254 / .45 * 1.0
    WQ, WP = np.zeros((n, len(names), 4)), np.zeros((n, len(names), 3)); c = 0; AX = dict(X=[1, 0, 0], Y=[0, 1, 0], Z=[0, 0, 1])
    for j, nm in enumerate(names):
        q = np.tile([1., 0, 0, 0], (n, 1)); t = np.tile(np.array(off[j]), (n, 1))
        for k in ch[j]:
            v = D[:, c]; c += 1
            if k.endswith('position'): t[:, 'XYZ'.index(k[0])] = v if par[j] < 0 else t[:, 'XYZ'.index(k[0])]
            else: q = qmul(q, qaxis(AX[k[0]], np.radians(v)))
        if par[j] < 0: WQ[:, j] = q; WP[:, j] = t
        else: p = par[j]; WQ[:, j] = qmul(WQ[:, p], q); WP[:, j] = WP[:, p] + qrot(WQ[:, p], t)
    return names, par, WQ, WP * SC
