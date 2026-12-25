"""Clothes, boots, wraps, hair and kit. Garments start as the body's own surface, get smoothed and pushed out, then
hang and fold in Blender's cloth simulator. Hard pieces are lofted. One "gear" texture per fighter: garments use the
lower three quarters of it, everything else gets a slot along the top."""
import numpy as np, cv2
from human import *; from paint import *; from glb import tris, split

GV = (.14, .97)  # the part of the body's texture layout garments use
R = np.random.default_rng


def limbs(B, k):
    J = B.J; return J['upperarm_' + k][0], J['lowerarm_' + k][0], J['hand_' + k][0]


class Kit:
    def __init__(s, B, who, g):
        from scipy.spatial import cKDTree
        s.B, s.who, s.g, s.parts, s.slot = B, who, g, [], 0
        s.used = np.unique(B.Q); s.tree = cKDTree(B.P[s.used]); s.bvh = None; s.y = {n: B.J[n][0][1] for n in B.J}

    def nearest(s, P): return s.used[s.tree.query(P)[1]]

    def bv(s):
        if s.bvh is None:
            import bpy
            from mathutils.bvhtree import BVHTree
            s.bvh = BVHTree.FromPolygons([tuple(p) for p in s.B.P], s.B.Q.tolist())
        return s.bvh

    def cast(s, o, d, far=.4):
        """Distance from inside the body out to its surface."""
        from mathutils import Vector
        r = s.bv().ray_cast(Vector(o), Vector(d), far); return r[3] if r[0] is not None else None

    def push(s, P, gap):
        """Moves points out until they're at least gap away from the body."""
        from mathutils import Vector
        P = P.copy()
        for i, p in enumerate(P):
            c, n, _, d = s.bv().find_nearest(Vector(p)); c, n = np.array(c), np.array(n); h = (p - c) @ n; g = gap[i] if np.ndim(gap) else gap
            if h < g: P[i] = p + n * (g - h)
        return P

    def garment(s, mask, gap=.004, smoothing=0, flare=None, pin=None, grow=.0, frames=0, name='cloth', mat='cloth', cover=True, stiff=8., hem=.006, wsmooth=6, tidy=4, taut=0):
        """mask(P, N, kind) picks body quads (all four corners). flare(P) adds extra looseness, pin(P) 0..1 holds it."""
        B = s.B; ok = mask(B.P, B.N); q = ok[B.Q].all(1) & np.isin(B.kind, ['body', 'arml', 'armr'] + (['foot'] if s.who in ('cormac', 'blackout', 'anvil') else [])); Q = B.Q[q]
        ids, inv = np.unique(Q, return_inverse=True); Q = inv.reshape(-1, 4); P = B.P[ids].copy(); W = B.SW[ids].copy(); kind = B.kind[q]
        E = np.unique(np.sort(np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]), 1), axis=0, return_counts=True); border = np.zeros(len(P), bool); be = E[0][E[1] == 1]; border[be.ravel()] = True
        import scipy.sparse as sp
        A = sp.csr_matrix((np.ones(len(E[0]) * 2), (np.r_[E[0][:, 0], E[0][:, 1]], np.r_[E[0][:, 1], E[0][:, 0]])), (len(P),) * 2); L = sp.diags(1 / np.asarray(A.sum(1)).ravel()) @ A
        Ab = sp.csr_matrix((np.ones(len(be) * 2), (np.r_[be[:, 0], be[:, 1]], np.r_[be[:, 1], be[:, 0]])), (len(P),) * 2); Lb = sp.diags(1 / np.maximum(np.asarray(Ab.sum(1)).ravel(), 1)) @ Ab
        for _ in range(tidy): P[border] = (P * .5 + (Lb @ P) * .5)[border]    # tidy the hem line
        for _ in range(smoothing): P = np.where(border[:, None], P, P * .5 + (L @ P) * .5)
        for _ in range(wsmooth): W = W * .5 + (L @ W) * .5
        P = P + normals(P, Q) * gap
        if flare is not None: P = P + normals(P, Q) * flare(P)[:, None]
        P = s.push(P, gap)
        if frames: P = s.sim(P, Q, pin(B.P[ids]), grow, frames, stiff); P = s.push(P, .003)
        for _ in range(taut): P = np.where(border[:, None], P, P * .5 + (L @ P) * .5)    # stretched cloth bridges small shapes
        if taut: P = P + normals(P, Q) * .003
        N = normals(P, Q)
        if cover: s.hide |= q & (np.isin(B.Q, ids[border]).sum(1) == 0)
        uv = B.uv[q].copy(); uv = (uv - [.02, GV[0]]) / [.66, GV[1] - GV[0]] * [1, .745]
        if hem:   # turn the edge under, so it has thickness
            bi = np.flatnonzero(border); m = {b: len(P) + i for i, b in enumerate(bi)}; inn = P[bi] - N[bi] * hem; c = (L @ P)[bi] - P[bi]; inn += c / np.maximum(np.linalg.norm(c, axis=1, keepdims=True), 1e-6) * hem * 1.2
            have = {tuple(e) for e in be}; nq, nu = [], []
            for a in range(4):
                e = np.stack([Q[:, a], Q[:, (a + 1) % 4]], 1)
                for f in np.flatnonzero(border[e].all(1)):
                    i, j = e[f]
                    if (min(i, j), max(i, j)) in have: nq.append([j, i, m[i], m[j]]); u, v = uv[f, a], uv[f, (a + 1) % 4]; nu.append([v, u, u, v])
            P = np.concatenate([P, inn]); W = np.concatenate([W, W[bi]]); Q = np.concatenate([Q, nq]); uv = np.concatenate([uv, nu]); N = np.concatenate([N, -N[bi] * .3 + N[bi]])
        s.parts.append(dict(name=name, P=P, Q=Q, uv=uv, W=W, mat=mat, st=None, border=np.r_[border, np.ones(len(P) - len(border), bool)])); return s.parts[-1]

    def sim(s, P, Q, pin, grow, frames, stiff):
        import bpy
        bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.gravity = (0, -9.81, 0); sc.frame_end = frames
        def ob(n, P, Q):
            m = bpy.data.meshes.new(n); m.from_pydata(P.tolist(), [], Q.tolist()); o = bpy.data.objects.new(n, m); sc.collection.objects.link(o); return o
        b = ob('body', s.B.P, s.B.Q); b.modifiers.new('c', 'COLLISION'); b.collision.thickness_outer = .003; b.collision.cloth_friction = 12
        o = ob('cloth', P, Q); vg = o.vertex_groups.new(name='pin')
        for i, w in enumerate(pin):
            if w > 0: vg.add([i], float(w), 'REPLACE')
        c = o.modifiers.new('cl', 'CLOTH'); st = c.settings; st.quality = 7; st.mass = .25; st.vertex_group_mass = 'pin'; st.pin_stiffness = 1; st.tension_stiffness = st.compression_stiffness = 18; st.shear_stiffness = 6; st.bending_stiffness = stiff * .06; st.shrink_min = -grow; st.air_damping = 2
        c.collision_settings.distance_min = .003; c.collision_settings.collision_quality = 3; c.collision_settings.use_self_collision = False; c.point_cache.frame_end = frames
        for f in range(1, frames + 1): sc.frame_set(f)
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); X = np.empty(len(P) * 3); e.data.vertices.foreach_get('co', X); return X.reshape(-1, 3)

    def rect(s, w=1):
        """A free slot along the top of the texture."""
        x = s.slot; s.slot += w; assert s.slot <= 12, 'out of slots'; return x / 12 + .003, .755, (x + w) / 12 - .003, .997

    def loft(s, rings, mat, name, rect=None, caps=True, W=None, close=True, flip=False):
        """rings [n][m][3]: a skin through n loops of m points."""
        X = np.asarray(rings, float); n, m = X.shape[:2]; r = rect or s.rect(); j = np.arange(m + 1 if close else m); jj = j % m
        P = X[:, jj].reshape(-1, 3); k = len(j); a = np.arange(n - 1)[:, None] * k + np.arange(k - 1)[None]; Q = np.stack([a, a + 1, a + k + 1, a + k], -1).reshape(-1, 4)
        t, u = np.meshgrid(np.linspace(0, 1, n), j / (k - 1), indexing='ij'); st = np.stack([t, u], -1).reshape(-1, 2)
        if caps:
            for row, fl in ((0, True), (n - 1, False)):
                c = len(P); P = np.concatenate([P, X[row].mean(0)[None]]); st = np.concatenate([st, [[row / (n - 1), .5]]]); b = row * k + np.arange(0, k - 1, 1)
                q = np.stack([b, b + 1, np.full(len(b), c), np.full(len(b), c)], 1); Q = np.concatenate([Q, q[:, ::-1] if fl else q])
        if flip: Q = Q[:, ::-1]
        uv = np.stack([r[0] + st[:, 1] * (r[2] - r[0]), r[1] + st[:, 0] * (r[3] - r[1])], 1)[Q]
        s.parts.append(dict(name=name, P=P, Q=Q, uv=uv, W=s.B.SW[s.nearest(P)] if W is None else np.tile(W, (len(P), 1)) if W.ndim == 1 else W, mat=mat, st=st, border=np.zeros(len(P), bool))); return s.parts[-1]

    def bone(s, *bw):
        w = np.zeros(len(s.B.names))
        for b, x in bw: w[s.B.names.index(b)] = x
        return w

    def tube(s, path, r, name, mat, sides=8, W=None, tile=None, up=None):
        """A round cord along a path, with its own material (tiling texture along it)."""
        p = np.asarray(path, float); d = np.gradient(p, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9); u = np.cross(d, [0.01, .1, 1.] if up is None else up); u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-9); v = np.cross(d, u); a = np.linspace(0, 2 * np.pi, sides + 1)
        r = np.broadcast_to(r, len(p))[:, None, None]; n = u[:, None] * np.cos(a)[None, :, None] + v[:, None] * np.sin(a)[None, :, None]; X = (p[:, None] + n * r).reshape(-1, 3); k = sides + 1
        q = np.arange(len(p) - 1)[:, None] * k + np.arange(sides)[None]; Q = np.stack([q, q + k, q + k + 1, q + 1], -1).reshape(-1, 4); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        uv = np.stack([np.tile(a / (2 * np.pi), len(p)), np.repeat(L / (tile or .05), k)], 1); w = s.B.SW[s.nearest(X)] if W is None else np.tile(W, (len(X), 1)) if np.ndim(W) == 1 else np.repeat(W, k, 0)
        s.g.mesh(name, X, n.reshape(-1, 3), tris(Q), uv, w, mat)

    def solid(s, name, mat, pieces):
        """Small rigid pieces (P, Q, W) merged into one mesh with a plain material."""
        o = 0; Ps, Qs, Ws = [], [], []
        for P, Q, W in pieces: Ps.append(P); Qs.append(np.asarray(Q) + o); Ws.append(np.tile(W, (len(P), 1)) if W.ndim == 1 else W); o += len(P)
        P, Q = np.concatenate(Ps), np.concatenate(Qs); s.g.mesh(name, P, normals(P, Q), tris(Q), np.zeros((len(P), 2)), np.concatenate(Ws), mat)


def torus(c, R_, r, ax, bx, n=14, m=7, sx=1.):
    a, b = np.meshgrid(np.linspace(0, 2 * np.pi, n, endpoint=False), np.linspace(0, 2 * np.pi, m, endpoint=False), indexing='ij'); cz = np.cross(ax, bx); d = np.cos(a)[..., None] * ax * sx + np.sin(a)[..., None] * bx
    P = c + d * R_ + (d / np.linalg.norm(d, axis=-1, keepdims=True)) * (np.cos(b) * r)[..., None] + cz * (np.sin(b) * r)[..., None]; i, j = np.meshgrid(np.arange(n), np.arange(m), indexing='ij'); f = lambda i, j: (i % n) * m + j % m
    return P.reshape(-1, 3), np.stack([f(i, j), f(i + 1, j), f(i + 1, j + 1), f(i, j + 1)], -1).reshape(-1, 4)


def ball(c, r, n=8, m=6):
    t, p = np.meshgrid(np.linspace(0.02, np.pi - .02, m), np.linspace(0, 2 * np.pi, n, endpoint=False), indexing='ij'); P = c + r * np.stack([np.sin(t) * np.cos(p), np.cos(t), np.sin(t) * np.sin(p)], -1).reshape(-1, 3); i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing='ij')
    return P, np.stack([i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j], -1).reshape(-1, 4)


def box(c, ax, ay, az, bevel=.25):
    """A bevelled block with half-sizes baked into its axes."""
    s = 1 - bevel; P, Q = [], []
    for sx, sy, sz in ((1, s, s), (s, 1, s), (s, s, 1)): P += [c + ax * sx * i + ay * sy * j + az * sz * k for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    P = np.array(P); from_ = lambda o, a: [o + x for x in a]
    from scipy.spatial import ConvexHull
    h = ConvexHull(P); c0 = P.mean(0); T = [(t if np.cross(P[t[1]] - P[t[0]], P[t[2]] - P[t[0]]) @ (P[t].mean(0) - c0) > 0 else t[::-1]) for t in h.simplices]; T = np.array(T); X = P[T].reshape(-1, 3); q = np.arange(len(X)).reshape(-1, 3)
    return X, np.c_[q, q[:, 2]]


def around(K, A, D, t, n, gap, u0=None, clampr=.09):
    """A loop round the axis A + t*D, following the body's surface."""
    c = A + D * t; e = np.cross(D, [0, 0, 1.] if abs(D[2]) < .9 else [1., 0, 0]) if u0 is None else u0; e = e - D * (e @ D); e /= np.linalg.norm(e); f = np.cross(D, e); a = np.linspace(0, 2 * np.pi, n, endpoint=False); r = []
    for x in a:
        h = K.cast(c, e * np.cos(x) + f * np.sin(x)); r.append(np.nan if h is None else min(h, clampr))
    r = np.array(r); r = np.where(np.isnan(r), np.nanmean(r) if np.isfinite(r).any() else .04, r)
    for _ in range(2): r = (np.roll(r, 1) + r * 2 + np.roll(r, -1)) / 4
    return c + (e * np.cos(a)[:, None] + f * np.sin(a)[:, None]) * (r + gap)[:, None]


# ------------------------------------------------------------------ hair

def strands(K, roots, nrm, flow, length, width, lift, segs=6, seed=1, stiff=.35, name='hair', cols=(0, 1, 2), faces=False, droop=0., shade=(.55, 1.), W=None, wav=0.):
    from mathutils import Vector
    g = R(seed); n = len(roots); p = roots + nrm * .0005; d = nrm.copy(); L = length * g.uniform(.75, 1.15, n) if np.ndim(length) == 0 else length * g.uniform(.8, 1.12, n); pts, nn = [p.copy()], [nrm.copy()]; ph = g.uniform(0, 6.28, n)
    for k in range(1, segs + 1):
        f = flow(p, k / segs); f = f / np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-9); w = min(1, stiff + (1 - stiff) * k / segs * 1.6); d = d * (1 - w) + f * w + g.normal(size=(n, 3)) * .06; d[:, 1] -= droop * k / segs
        if wav: d += np.cross(nn[-1], f) * (np.sin(ph + k * 1.5) * wav)[:, None]
        d /= np.linalg.norm(d, axis=1, keepdims=True); p = p + d * (L / segs)[:, None]; m = np.empty((n, 3)); lf = lift * np.sin(np.pi * min(1, .25 + .75 * k / segs)) if lift > 0 else -lift
        for i in range(n):
            c, no, _, dist = K.bv().find_nearest(Vector(p[i])); c, no = np.array(c), np.array(no); h = (p[i] - c) @ no; m[i] = no; lo = lf * (.55 + .75 * ((i * 7919) % 101) / 101)
            if h < lo: p[i] = p[i] + no * (lo - h)
        pts.append(p.copy()); nn.append(m)
    X = np.stack(pts, 1); M = np.stack(nn, 1); T = np.gradient(X, axis=1); T /= np.maximum(np.linalg.norm(T, axis=2, keepdims=True), 1e-9); tilt = g.normal(size=(n, 1, 1)) * .45
    S = np.cross(T, M); S /= np.maximum(np.linalg.norm(S, axis=2, keepdims=True), 1e-9); S = S * np.cos(tilt) + np.cross(T, S) * np.sin(tilt); t = np.linspace(0, 1, segs + 1); wd = width * g.uniform(.7, 1.3, n)[:, None, None] * (1 - .45 * t ** 2)[None, :, None]
    P = np.stack([X - S * wd / 2, X + S * wd / 2], 2).reshape(-1, 3); N = np.cross(S, T); N = np.where((N * M).sum(2, keepdims=True) < 0, -N, N) * .5 + M * .5; N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9); N = np.repeat(N[:, :, None], 2, 2).reshape(-1, 3)
    c = g.choice(cols, n) / 4; uv = np.zeros((n, segs + 1, 2, 2)); uv[..., 0, 0] = c[:, None] + .01; uv[..., 1, 0] = c[:, None] + .24; uv[..., 1] = 1 - t[None, :, None]
    k = segs + 1; a = np.arange(n)[:, None] * k * 2 + np.arange(segs)[None] * 2; Q = np.stack([a, a + 1, a + 3, a + 2], -1).reshape(-1, 4); sh = (shade[0] + (shade[1] - shade[0]) * t[None, :]) * g.uniform(.72, 1.15, n)[:, None]; col = np.ones((n, k, 2, 4)); col[..., :3] = np.clip(sh, 0, 1)[:, :, None, None]
    ri = K.nearest(roots); w = K.B.SW[ri] if W is None else np.tile(W, (n, 1)); w = np.repeat(w, k * 2, 0)
    mo = {f: np.repeat(np.asarray(K.B.S @ dd)[ri] / 10, k * 2, 0) for f, dd in K.B.FACE.items()} if faces else None
    K.g.mesh(name, P, N, tris(Q), uv.reshape(-1, 2), w, 'hair', mo, col.reshape(-1, 4))


def scatter(B, dens, n, seed=1):
    """n random spots on the head, more of them where dens (per vertex) is high."""
    g = R(seed); q = B.Q[np.isin(B.kind, ['head'])]; a = np.linalg.norm(np.cross(B.P[q[:, 2]] - B.P[q[:, 0]], B.P[q[:, 3]] - B.P[q[:, 1]]), axis=1) * dens[q].mean(1); i = g.choice(len(q), n, p=a / a.sum()); u, v = g.random(n), g.random(n); w = np.stack([(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v], 1)
    p = (B.P[q[i]] * w[..., None]).sum(1); m = (B.N[q[i]] * w[..., None]).sum(1); return p, m / np.linalg.norm(m, axis=1, keepdims=True)


def hairline(B, front=.058, side=.012, temple=.0):
    """How far each head vertex is above the hairline."""
    x, y, z = B.P.T; e = B.eyeL; s = np.interp(z, [B.earL[2] - .09, B.earL[2] - .01, B.earL[2] + .045, B.mouth[2]], [B.earL[1] - .045, B.earL[1] + side, e[1] + .012 + temple, e[1] + front]); return y - s


def beard_mask(B, side=1.):
    x, y, z = B.P.T; ax = np.abs(x); m, nt = B.mouth, B.nosetip; chin = B.P[(z > m[2] - .03) & (ax < .02) & (y > m[1] - .08)][:, 1].min(); lip = np.clip(B.reg['lipu'] + B.reg['lipl'], 0, 1)
    jaw = smooth(m[1] + .030, m[1] + .010, y - np.clip(ax - .035, 0, 1) * 1.15 * side) * smooth(chin - .034, chin - .012, y) * smooth(B.earL[2] - .012, B.earL[2] + .008, z) * (1 - smooth(.12, .3, lip))
    must = smooth(nt[1] - .008, nt[1] - .013, y) * smooth(.033, .026, ax) * (z > m[2] - .035) * (y > m[1]) * (1 - smooth(.12, .3, lip)); return np.clip(jaw, 0, 1), np.clip(must, 0, 1), chin


# ------------------------------------------------------------------ per fighter

BRAID = 6
def hair_bones(B, who):
    if who != 'nightjar': return []
    e = B.eyeL; b = np.array([0, e[1] + .062, B.earL[2] - .098]); return [(f'braid_{i}', 'head' if i == 0 else f'braid_{i - 1}', b + np.array([0, -.075 * i, -.012 * min(i, 2)])) for i in range(BRAID)]


def hidden(B, who): return B.hide
def puff(B, who):
    p = np.zeros(len(B.P)); J = B.J
    for k in 'lr':
        sh, el, wr = J['upperarm_' + k][0], J['lowerarm_' + k][0], J['hand_' + k][0]; sg = B.P[:, 0] > 0 if k == 'l' else B.P[:, 0] < 0; fa = (wr - el); t = (B.P - el) @ fa / (fa @ fa); al = J['middle_01_' + k][0] - wr; al /= np.linalg.norm(al); h = (B.P - wr) @ al
        if who == 'nightjar': p += .0022 * smooth(.42, .50, t) * smooth(.105, .092, h) * sg
        if who == 'blackout': p += .0014 * smooth(.6, .7, t) * smooth(.112, .104, h) * sg
    if who == 'nightjar':
        for k in 'lr':
            an, kn = J['foot_' + k][0], J['calf_' + k][0]; D = (kn - an) / np.linalg.norm(kn - an); sg = B.P[:, 0] > 0 if k == 'l' else B.P[:, 0] < 0; p += .002 * smooth(-.045, -.03, B.P[:, 1] - an[1]) * smooth(.13, .115, (B.P - an) @ D) * smooth(an[2] + .085, an[2] + .06, B.P[:, 2]) * sg
    return p


def boots(K, shaft, wide=1., toe=1., sole=.022, name='boot', mats=('leather', 'rubber')):
    B = K.B; r1, r2 = K.rect(2), K.rect(1); fl = B.P[np.unique(B.Q)][:, 1].min()
    for k, sx in (('l', 1), ('r', -1)):
        an, ba = B.J['foot_' + k][0], B.J['ball_' + k]; q = B.kind == 'foot'; F = B.P[np.unique(B.Q[q])]; F = F[(F[:, 0] > 0) == (sx > 0)]; F = F[F[:, 1] < an[1] + .02]; z0, z1 = F[:, 2].min() - .006, F[:, 2].max() + .010
        cx = lambda z: np.interp(z, [z0, an[2], ba[0][2], z1], [F[F[:, 2] < z0 + .05][:, 0].mean(), F[np.abs(F[:, 2] - an[2]) < .03][:, 0].mean(), F[np.abs(F[:, 2] - ba[0][2]) < .03][:, 0].mean(), F[F[:, 2] > z1 - .05][:, 0].mean() - sx * .004]); wf = np.ptp(F[np.abs(F[:, 2] - ba[0][2]) < .03][:, 0]) / 2 + .007
        rings, a = [], np.linspace(0, 2 * np.pi, 28, endpoint=False); H = an[1] - fl
        # the upper: starts at the toe, sweeps back and turns up into the shaft
        for t in np.linspace(0, 1, 13):
            z = z1 + (an[2] + .034 - z1) * t; w = wf * wide * np.interp(t, [0, .06, .2, .5, 1], [.18, .52, .86, 1., .80]) * (1 if t > 0 else 1); h = np.interp(t, [0, .06, .2, .5, .8, 1], [.012, .040 * toe, .056 * toe, .074, .100, H + .050]); lean = np.interp(t, [.7, 1], [0, .45])
            c, s = np.cos(a), np.sin(a); pw = lambda v, e: np.sign(v) * np.abs(v) ** e; yy = h / 2 * (1 + pw(s, .72)); rings.append(np.stack([cx(z) + pw(c, .82) * w * (1 - .16 * np.clip(s, 0, 1)), fl + sole * .7 + yy * (1 - sole / h * .4), z - (yy - h * .5) * lean], 1))
        hz = an[2] - .012; shaftR = lambda y: around(K, np.array([an[0], fl + y, hz]), np.array([0, 1., 0]), 0, 28, .009, u0=np.array([1., 0, 0]))
        heel = []
        for y in np.linspace(H + .012, shaft, 7): L = shaftR(y); heel.append(L)
        # the heel cup joins the upper to the shaft: blend a full foot-shaped loop into the shaft loop
        foot = []
        for y in np.linspace(sole * .7, H + .01, 6):
            f = (y - sole * .7) / (H + .01 - sole * .7); zf = np.interp(f, [0, .5, 1], [ba[0][2] - .015, an[2] + .06, an[2] + .042]); zb = z0 - .004 + .006 * f; c0 = (zf + zb) / 2; foot.append(np.stack([cx(c0) + np.cos(a) * np.interp(f, [0, 1], [wf * .80, .040]) * wide, np.full(28, fl + y), c0 - np.sin(a) * (zf - zb) / 2], 1) )
        heel0 = heel[0]; order = np.array([np.argmin(np.abs(np.angle(np.exp(1j * (np.arctan2(-(heel0[:, 2] - hz), heel0[:, 0] - an[0]) - x))))) for x in a]); heel = [h[order] for h in heel]
        W = lambda X: (lambda P: (lambda f, c: K.bone(('foot_' + k, 1))[None] * (1 - np.clip(f + c, 0, 1))[:, None] + K.bone(('ball_' + k, 1))[None] * f[:, None] + K.bone(('calf_' + k, 1))[None] * c[:, None])(smooth(ba[0][2] - .02, ba[0][2] + .02, P[:, 2]) * (P[:, 1] < an[1] + .03), smooth(an[1], an[1] + .05, P[:, 1])))(X)
        for rg, nm in ((rings, 'toe'), (foot + heel, 'shaft')):
            p = K.loft(rg, mats[0], f'{name}_{nm}_{k}', (r1[0] + (r1[2] - r1[0]) * (.5 if nm == 'toe' else 0), r1[1], r1[2] - (0 if nm == 'toe' else (r1[2] - r1[0]) * .5), r1[3]), caps=nm == 'toe', flip=nm == 'toe'); p['W'] = W(p['P'])
        out = []; zz = np.linspace(0, 1, 40, endpoint=False)
        for y, gr in ((0, .002), (sole * .5, .006), (sole, .006), (sole * 1.25, .0)):
            ang = zz * 2 * np.pi; z = (z0 + z1) / 2 + np.cos(ang) * ((z1 - z0) / 2 + gr); w = np.array([np.interp((z1 - v) / (z1 - z0), [0, .05, .15, .33, .6, .85, .96, 1], [.02, .5, .84, 1., .74, .80, .5, .02]) for v in z]) * wf * wide; out.append(np.stack([cx(z) + np.sign(np.sin(ang)) * (w + gr), np.full(40, fl + y - .001), z], 1))
        p = K.loft(out, mats[1], f'{name}_sole_{k}', r2); p['W'] = W(p['P'])
        K.hide |= (B.kind == 'foot') & (B.P[B.Q].mean(1)[:, 0] * sx > 0); K.hide |= (B.kind == 'body') & (B.P[B.Q].mean(1)[:, 1] < fl + shaft - .012) & (B.P[B.Q].mean(1)[:, 0] * sx > 0)


def belt(K, y, h, gap, mat, name, buckle=None, tilt=0.):
    c = K.B.J['spine_01'][0]; A = np.array([0, y, c[2]]); L = []
    for dy, g in ((-h / 2, gap - .003), (-h / 2, gap), (-h / 4, gap + .0015), (h / 4, gap + .0015), (h / 2, gap), (h / 2, gap - .003)):
        l = around(K, A + [0, dy, 0], np.array([0, 1., 0]), 0, 48, g, u0=np.array([1., 0, 0]), clampr=.3); l[:, 1] += tilt * l[:, 2]; L.append(l)
    p = K.loft(L, mat, name, caps=False, flip=True); p['W'] = K.B.SW[K.nearest(p['P'])]; w = p['W'].mean(0); p['W'] = p['W'] * .3 + w * .7
    return p


def ribbon(K, path, width, gap, mat, name, thick=.003, rect=None, side=None):
    """A strap lying on the body along a path of points."""
    from mathutils import Vector
    p, n = [], []
    for q in path: c, no, _, _ = K.bv().find_nearest(Vector(q)); p.append(np.array(c)); n.append(np.array(no))
    p, n = np.array(p), np.array(n)
    for _ in range(3): n[1:-1] = (n[:-2] + n[1:-1] * 2 + n[2:]) / 4; p[1:-1] = (p[:-2] + p[1:-1] * 2 + p[2:]) / 4
    n /= np.linalg.norm(n, axis=1, keepdims=True); d = np.gradient(p, axis=0); s = np.cross(d, n); s /= np.linalg.norm(s, axis=1, keepdims=True); o = p + n * gap; w = width / 2
    rings = np.stack([o - s * w, o - s * w * .92 + n * thick, o + s * w * .92 + n * thick, o + s * w], 1); return K.loft(rings, mat, name, rect, caps=False)


def build(B, who, g, out, N):
    B.hide = np.zeros(len(B.Q), bool); K = Kit(B, who, g); K.hide = B.hide; J = B.J; x, y, z = B.P.T; pel, sp1, sp3 = J['pelvis'][0], J['spine_01'][0], J['spine_03'][0]; knee, ank = J['calf_l'][0], J['foot_l'][0]; hipY = J['thigh_l'][0][1]; waist = pel[1] + (sp3[1] - pel[1]) * .30; nk = J['neck_01'][0]; cl = J['clavicle_l'][0]
    arm = B.SW[:, [B.names.index(b + '_' + k) for k in 'lr' for b in ('upperarm', 'lowerarm', 'hand', 'upperarm_twist', 'lowerarm_twist')]].sum(1); G = R(3)
    if who == 'nightjar':
        hem = hipY - .20
        K.garment(lambda P, n: (P[:, 1] < waist - .028) & (P[:, 1] > hem + .035 * smooth(.09, .18, np.abs(P[:, 0]))) & (arm < .3), .005, 14, lambda P: .034 * smooth(hipY + .03, hem, P[:, 1]), lambda P: smooth(waist - .065, waist - .045, P[:, 1]), .05, 26, 'shorts', 'satin', stiff=3, tidy=16)
        lo = J['spine_02'][0][1] + .062; belt(K, waist - .036, .046, .0125, 'satin', 'band')
        K.garment(lambda P, n: (P[:, 1] > lo) & (P[:, 1] < nk[1] + .012) & (arm < .35) & (np.linalg.norm((P - nk - [0, .0, .012]) * [1, 1.1, 1], axis=1) > .075) & (np.abs(P[:, 0]) < J['upperarm_l'][0][0] - .040 + .03 * smooth(cl[1] - .05, cl[1] - .14, P[:, 1])), .0035, 9, name='top', mat='rib', hem=.003, tidy=40, taut=26)
        for k in 'lr':  # armbands
            sh, el, _ = limbs(B, k); D = (el - sh) / np.linalg.norm(el - sh); path = [around(K, sh, D, .105 + .0 * i, 40, .0045)[i % 40] + D * (.012 * i / 40) for i in range(81)]; K.tube(np.array(path), .0055, 'armband_' + k, 'cord', 7, tile=.03)
            tail = [path[0] + np.array([0, -.012 * i, .002 * i]) for i in range(8)]; K.tube(np.array(tail), .004, 'armband_tail_' + k, 'cord', 6, W=B.SW[K.nearest(path[0][None])[0]], tile=.03)
        # hair: pulled back hard into a braid
        hl = hairline(B, .060, .016); knot = B.pos[B.names.index('braid_0')]; p, n = scatter(B, smooth(-.002, .003, hl) * (B.reg['pinna'] < .5), 1500, 2)
        K_flow = lambda q, t: (knot - q) - (lambda m: m * ((knot - q) * m).sum(1, keepdims=True))((q - [0, B.eyeL[1] + .03, B.earL[2]]) / np.linalg.norm(q - [0, B.eyeL[1] + .03, B.earL[2]], axis=1, keepdims=True)) * .75
        L = np.linalg.norm(p - knot, axis=1); strands(K, p, n, K_flow, np.clip(L * 1.12, .01, .24), .015, .0045, 8, 3, .85, cols=(0, 0, 1)); 
        fl = (np.abs(p[:, 0]) > .045) & (p[:, 2] > B.earL[2] + .02); strands(K, p[fl][:26], n[fl][:26], lambda q, t: np.array([[0, -1., .15]]) + np.stack([np.sign(q[:, 0]) * .25, q[:, 0] * 0, q[:, 0] * 0], 1), .09, .004, .003, 8, 5, .4, name='hair_loose', cols=(3,), wav=.25)
        bn = [B.names.index(f'braid_{i}') for i in range(BRAID)]; T = np.linspace(0, 1, 90); s_ = T * (BRAID - 1); bp = np.stack([np.interp(s_, np.arange(BRAID), B.pos[bn][:, i]) for i in range(3)], 1); bp = np.concatenate([bp, bp[-1:] + [[0, -.03, 0]]]); T = np.linspace(0, 1, 91); wb = np.zeros((91, len(B.names))); s_ = np.clip(T * BRAID, 0, BRAID - 1); lo_ = np.floor(s_).astype(int)
        for i in range(91): f = s_[i] - lo_[i]; wb[i, bn[lo_[i]]] += 1 - f; wb[i, bn[min(lo_[i] + 1, BRAID - 1)]] += f
        env = np.interp(T, [0, .04, .5, .93, 1], [.55, 1, .92, .55, .32])
        for i in range(3):
            a = T * 2 * np.pi * 6.5 + i * 2 * np.pi / 3; q = bp + np.stack([np.sin(a) * .0135 * env, a * 0, np.sin(2 * a) * .0075 * env - .012], 1); K.tube(q, .0125 * env, f'braid_strand_{i}', 'braid', 9, W=wb, tile=.05)
        for tt in (2, 86): K.tube(np.array([bp[tt] + [.021 * env[tt] * np.cos(a), np.sin(a * 2) * .001 + dy, .018 * env[tt] * np.sin(a) - .012] for dy in (0, .004, .008) for a in np.linspace(0, 6.28, 16)]), .0028, f'tie_{tt}', 'cord', 6, W=wb[tt], tile=.03)
    if who == 'cormac':
        fl = B.P[np.unique(B.Q)][:, 1].min(); K.garment(lambda P, n: (P[:, 1] < waist + .02) & (P[:, 1] > fl + .055) & (arm < .3), .008, 22, lambda P: .010 + .014 * smooth(knee[1], fl, P[:, 1]), lambda P: np.maximum(smooth(waist - .05, waist - .01, P[:, 1]), .0), .05, 26, 'trousers', 'wool', stiff=9)
        el = limbs(B, 'l')[1]; sh = limbs(B, 'l')[0]; ua = (el - sh) / np.linalg.norm(el - sh); cut = np.linalg.norm(el - sh) * .86
        def shirt(P, n):
            t = (np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], 1) - sh) @ ua; rr = np.linalg.norm((P - nk - [0, .028, .012]) * [1, 1.35, 1], axis=1); return (P[:, 1] > waist - .03) & (t < cut) & (rr > .072) & (P[:, 1] < nk[1] + .045)
        K.garment(shirt, .006, 10, lambda P: .010 * smooth(waist, waist + .1, P[:, 1]) * smooth(cl[1], cl[1] - .12, P[:, 1]) + .005, lambda P: np.maximum(smooth(waist + .005, waist - .02, P[:, 1]), smooth(.085, .070, np.linalg.norm((P - nk - [0, .028, .012]) * [1, 1.35, 1], axis=1))), .055, 26, 'shirt', 'cotton', stiff=5)
        r = K.rect(1)
        for k in 'lr':  # rolled cuffs
            sh, el, wr = limbs(B, k); D = (el - sh) / np.linalg.norm(el - sh); L = np.linalg.norm(el - sh); rg = [around(K, sh, D, L * .86 + d, 32, g_) for d, g_ in ((-.030, .006), (-.034, .014), (-.020, .019), (-.004, .019), (.010, .017), (.012, .010), (.004, .006))]; K.loft(rg, 'cotton', 'cuff_' + k, r, caps=False)
        A = nk + [0, .030, .010]; D = np.array([0, .955, .295]); u0 = np.array([1., 0, 0]); rg = [around(K, A, D, t, 40, g_, u0=u0, clampr=.075) for t, g_ in ((-.020, .006), (-.012, .008), (.012, .0065), (.017, .005), (.016, .002), (-.01, .002))]; K.loft(rg, 'cotton', 'collar', r, caps=False)
        q = [np.roll(l, 6, 0)[2:11] if False else l[[i % 40 for i in range(-14, -5)]] for l in rg[1:4]]; q = [(l - A) * 1.025 + A for l in q]; K.loft(np.stack([q[0], (q[0] + q[1]) / 2, q[1], q[2]]), 'white', 'tab', close=False, caps=False)
        rr = K.rect(1)
        for sx in (1, -1):
            pts = [np.array([sx * a, b, c]) for a, b, c in ((.075, waist, .16), (.080, waist + .10, .17), (.086, sp3[1] + .04, .18), (.082, cl[1] - .05, .15), (.074, cl[1] + .02, .06), (.066, cl[1] + .015, -.03), (.055, cl[1] - .08, -.13), (.032, sp3[1], -.16), (.012 * 1, sp3[1] - .10, -.16), (.0, waist, -.14))]; t = np.linspace(0, 9, 46); P_ = np.stack([np.interp(t, np.arange(10), np.array(pts)[:, i]) for i in range(3)], 1); ribbon(K, P_, .030, .021, 'strap', 'brace_%d' % sx, .002, rr)
        belt(K, waist - .022, .034, .017, 'leather', 'belt'); K.solid('buckle', 'steel', [torus(np.array([0, waist - .022, max(B.P[(np.abs(x) < .02) & (np.abs(y - waist) < .03)][:, 2]) + .024]), .021, .0032, np.array([1., 0, 0]), np.array([0, .85, 0]), 16, 7, 1.15) + (K.bone(('pelvis', .6), ('spine_01', .4)),)]); boots(K, .155, 1.0, .92, .020)
        # rosary wound round the left fist
        k = 'l'; wr = J['hand_l'][0]; m1 = J['middle_01_l'][0]; al = (m1 - wr); L = np.linalg.norm(al); al /= L; path = []
        for i in range(150): t = i / 149; path.append(around(K, wr + al * L * (.98 - .62 * t), al, 0, 50, .0035, clampr=.055)[int(t * 3 * 50) % 50] if i % 1 == 0 else None)
        path = np.array(path); s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]; bs = np.arange(0, s_[-1], .0082); bp = np.stack([np.interp(bs, s_, path[:, i]) for i in range(3)], 1); HW = K.bone(('hand_l', 1)); K.solid('beads', 'bead', [ball(p, .0040 if i % 11 else .0056) + (HW,) for i, p in enumerate(bp)]); K.tube(bp, .0009, 'bead_cord', 'cord', 4, W=HW)
        ac = J['index_01_l'][0] - J['pinky_01_l'][0]; ac -= al * (ac @ al); ac /= np.linalg.norm(ac); up = np.cross(al, ac); c = wr + al * L * .30 + up * ((K.cast(wr + al * L * .30, up) or .02) + .004); K.solid('cross', 'steel', [box(c, al * .021, ac * .0030, up * .0019) + (HW,), box(c + al * .006, ac * .0125, al * .0030, up * .0019) + (HW,)])
        # swept back grey hair and a full beard
        hl = hairline(B, .064, .018, .006); p, n = scatter(B, smooth(.0, .012, hl) * (B.reg['pinna'] < .5), 2300, 4); strands(K, p, n, lambda q, t: np.stack([q[:, 0] * 1.5, -.25 - .55 * smooth(B.earL[2] + .02, B.earL[2] - .08, q[:, 2]) - .5 * smooth(.05, .075, np.abs(q[:, 0])), -1 + 0 * q[:, 0]], 1), .062, .010, .011, 7, 5, .30, cols=(0, 1, 1, 2), droop=.10, shade=(.5, 1.))
        jw, mu, ch = beard_mask(B); p, n = scatter(B, jw, 1900, 6); le = .012 + .030 * smooth(.055, .0, np.linalg.norm((p - [0, ch, B.mouth[2]]) * [1, 1, .6], axis=1)); strands(K, p, n, lambda q, t: np.stack([-q[:, 0] * 2.2, -1 + 0 * q[:, 0], .30 - .2 * t + 0 * q[:, 0]], 1), le, .0075, -.0025, 5, 7, .30, 'beard', (1, 2, 2), True, shade=(.55, 1.05), wav=.18)
        p, n = scatter(B, mu, 420, 8); strands(K, p, n, lambda q, t: np.stack([np.sign(q[:, 0]) * (.5 + np.abs(q[:, 0]) * 30), -1 + 0 * q[:, 0], .25 + 0 * q[:, 0]], 1), .017, .0055, -.002, 4, 9, .4, 'moustache', (1, 2), True, shade=(.6, 1.05))
    if who == 'anvil':
        cut = knee[1] - .13; K.garment(lambda P, n: (P[:, 1] < waist - .03) & (P[:, 1] > cut + vnoise(P, 45, 5) * .012) & (arm < .3), .009, 20, lambda P: .014 + .016 * smooth(hipY, cut, P[:, 1]), lambda P: smooth(waist - .09, waist - .05, P[:, 1]), .05, 26, 'trousers', 'canvas', stiff=12)
        belt(K, waist - .055, .085, .014, 'leather', 'belt'); belt(K, waist - .020, .014, .018, 'leather', 'belt_top'); f = max(B.P[(np.abs(x) < .02) & (np.abs(y - waist + .055) < .03)][:, 2]); bw = K.bone(('pelvis', .6), ('spine_01', .4))
        K.solid('buckle', 'steel', [box(np.array([0, waist - .055, f + .019]), np.array([.052, 0, 0]), np.array([0, .034, 0]), np.array([0, 0, .006]), .2) + (bw,), torus(np.array([0, waist - .055, f + .025]), .020, .004, np.array([1., 0, 0]), np.array([0, 1., 0])) + (bw,)])
        # the spear arm: rope from knuckles to elbow, then chain
        sh, el, wr = limbs(B, 'r'); m1 = J['middle_01_r'][0]; al = (m1 - wr) / np.linalg.norm(m1 - wr); fa = (wr - el) / np.linalg.norm(wr - el); Lh, Lf = np.linalg.norm(m1 - wr), np.linalg.norm(wr - el); dia = .0165; path = []; n_ = 30
        for A, D, L0, L1, cr in ((wr, al, Lh * 1.02, Lh * .12, .066), (el, fa, Lf * .97, Lf * .24, .085)):
            turns = abs(L0 - L1) / (dia * .93); m = int(turns * n_)
            for i in range(m + 1): t = L0 + (L1 - L0) * i / m; path.append(around(K, A, D, t, n_, dia * .42, u0=np.array([0, 0, 1.]), clampr=cr)[i % n_])
        path = np.array(path)
        for _ in range(3): path[1:-1] = (path[:-2] + path[1:-1] * 2 + path[2:]) / 4
        K.tube(path, dia / 2, 'rope', 'rope', 9, tile=.045); links = []; ch = []
        for i in range(210): t = i / 209; ch.append(around(K, el, fa, Lf * (.88 - .58 * t), 60, dia + .006, u0=np.array([0, 0, 1.]), clampr=.085)[int(t * 3.5 * 60) % 60])
        ch = np.array(ch); s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(ch, axis=0), axis=1))]
        for i, d in enumerate(np.arange(.01, s_[-1] - .01, .0185)):
            c = np.array([np.interp(d, s_, ch[:, j]) for j in range(3)]); c2 = np.array([np.interp(d + .005, s_, ch[:, j]) for j in range(3)]); tn = (c2 - c) / np.linalg.norm(c2 - c); o = c - (el + fa * ((c - el) @ fa)); o /= np.linalg.norm(o); sd = np.cross(tn, o); links.append(torus(c, .0085, .0025, tn, sd if i % 2 else (sd * .5 + o * .85), 12, 6, 1.45) + (B.SW[K.nearest(c[None])[0]],))
        K.solid('chain', 'steel', links); sh, el, wr = limbs(B, 'l'); D = (wr - el) / np.linalg.norm(wr - el); L = np.linalg.norm(wr - el); r = K.rect(1); K.loft([around(K, el, D, L * a, 36, g_) for a, g_ in ((.70, .001), (.70, .005), (.72, .006), (.95, .006), (.97, .005), (.97, .001))], 'leather', 'cuff', r, caps=False)
        for a in (.76, .85, .93): K.loft([around(K, el, D, L * a + d, 36, g_) for d, g_ in ((-.007, .006), (-.006, .009), (.006, .009), (.007, .006))], 'leather', 'cuffstrap', r, caps=False)
        boots(K, .235, 1.14, 1.12, .030); jw, mu, chn = beard_mask(B, 1.0); p, n = scatter(B, np.clip(jw, 0, 1), 2300, 6); strands(K, p, n, lambda q, t: np.stack([-q[:, 0] * 1., -1 + 0 * q[:, 0], .5 + 0 * q[:, 0]], 1), .0125, .0065, -.002, 4, 7, .25, 'beard', (1, 2), True, shade=(.6, 1.1), wav=.5)
        p, n = scatter(B, mu, 380, 8); strands(K, p, n, lambda q, t: np.stack([np.sign(q[:, 0]) * .6, -1 + 0 * q[:, 0], .3 + 0 * q[:, 0]], 1), .009, .0045, -.0015, 3, 9, .4, 'moustache', (1, 2), True, shade=(.6, 1.1))
    if who == 'blackout':
        fl = B.P[np.unique(B.Q)][:, 1].min(); K.garment(lambda P, n: (P[:, 1] < waist + .0) & (P[:, 1] > fl + .095) & (arm < .3), .007, 18, lambda P: .012 + .018 * smooth(hipY, knee[1], P[:, 1]) * smooth(fl + .13, fl + .24, P[:, 1]), lambda P: np.maximum(smooth(waist - .05, waist - .03, P[:, 1]), smooth(fl + .13, fl + .11, P[:, 1])), .07, 26, 'joggers', 'tech', stiff=6)
        shj = J['upperarm_l'][0]
        K.garment(lambda P, n: (P[:, 1] > waist - .055) & (arm < .42) & (np.abs(P[:, 0]) < shj[0] - .012) & (P[:, 1] < nk[1] + .055), .009, 34, lambda P: .010 * smooth(waist, waist + .12, P[:, 1]) * smooth(cl[1] + .02, cl[1] - .10, P[:, 1]), lambda P: np.maximum(smooth(cl[1] - .01, cl[1] + .02, P[:, 1]), .0), .05, 22, 'vest', 'shell', stiff=9)
        A = nk + [0, .030, .006]; D = np.array([0, .955, .295]); u0 = np.array([1., 0, 0]); r = K.rect(1); K.loft([around(K, A, D, t, 44, g_, u0=u0, clampr=.085) for t, g_ in ((-.026, .010), (-.01, .014), (.014, .015), (.034, .017), (.038, .014), (.030, .010), (-.01, .007))], 'shell', 'collar', r, caps=False)
        boots(K, .115, .94, .92, .026, 'shoe', ('knit', 'rubberglow')); r = K.rect(2); r2 = K.rect(1)
        for k in 'lr':  # shock gauntlets
            sh, el, wr = limbs(B, k); D = (wr - el) / np.linalg.norm(wr - el); L = np.linalg.norm(wr - el); prof = [(.28, .002), (.28, .008), (.31, .010), (.40, .0105), (.405, .0145), (.47, .0150), (.475, .0105), (.52, .0105), (.525, .0145), (.59, .0145), (.595, .0105), (.64, .0105), (.645, .0140), (.71, .0135), (.715, .010), (.80, .0095), (.90, .010), (.93, .009), (.93, .002)]
            K.loft([around(K, el, D, L * t, 40, g_) for t, g_ in prof], 'carbon', 'gauntlet_' + k, r, caps=False); m1 = J['middle_01_' + k][0]; al = (m1 - wr) / np.linalg.norm(m1 - wr); ac = J['index_01_' + k][0] - J['pinky_01_' + k][0]; ac -= al * (ac @ al); wd = np.linalg.norm(ac); ac /= wd; up = np.cross(al, ac) * (1 if k == 'l' else -1); HW = K.bone(('hand_' + k, 1)); Lh = np.linalg.norm(m1 - wr); rg = []
            for t, h, w in ((.18, .001, .30), (.20, .008, .34), (.34, .010, .44), (.60, .010, .52), (.78, .010, .56), (.82, .007, .56), (.82, .001, .55)):
                row = []
                for u in np.linspace(-1, 1, 13): c = wr + al * Lh * t + ac * wd * w * u; hit = K.cast(c - up * .0, up) or .014; row.append(c + up * (hit + h * (1 - .55 * abs(u) ** 5)))
                rg.append(row)
            rg = np.array(rg); rg[:, :, :] = rg; p = K.loft(rg, 'carbon', 'handplate_' + k, r2, close=False, caps=False, flip=k == 'l'); p['W'] = np.tile(HW, (len(p['P']), 1)); st = []
            for f in ('index', 'middle', 'ring', 'pinky'): q = J[f'{f}_01_{k}'][0]; h = K.cast(q, up) or .012; st.append(box(q + up * (h + .004) - al * .004, al * .010, ac * .0085, up * .0050, .35) + (K.bone(('hand_' + k, .75), (f'{f}_01_{k}', .25)),))
            K.solid('studs_' + k, 'steel', st)
        # half mask: the lower face, stiffened, with a light bar
        e, nt, m = B.eyeL, B.nosetip, B.mouth; ax = np.abs(x); top = np.interp(ax, [0, .012, .03, .062, .08], [nt[1] + .018, nt[1] + .014, e[1] - .022, e[1] - .020, B.earL[1] - .012]); chin = B.P[(z > m[2] - .03) & (ax < .02) & (y > m[1] - .08)][:, 1].min()
        ok = (y < top) & (y > chin - .006) & (z > B.earL[2] + .012) & (B.W[:, B.base.bones.index('head')] > .5); q = ok[B.Q].all(1) & (B.kind == 'head'); ids, inv = np.unique(B.Q[q], return_inverse=True); Q = inv.reshape(-1, 4); P = B.P[ids].copy(); E_ = np.sort(np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]), 1); E_, cn = np.unique(E_, axis=0, return_counts=True); bd = np.zeros(len(P), bool); bd[E_[cn == 1].ravel()] = True
        import scipy.sparse as sp
        A_ = sp.csr_matrix((np.ones(len(E_) * 2), (np.r_[E_[:, 0], E_[:, 1]], np.r_[E_[:, 1], E_[:, 0]])), (len(P),) * 2); A_ = sp.diags(1 / np.asarray(A_.sum(1)).ravel()) @ A_; eb = E_[cn == 1]; Ab = sp.csr_matrix((np.ones(len(eb) * 2), (np.r_[eb[:, 0], eb[:, 1]], np.r_[eb[:, 1], eb[:, 0]])), (len(P),) * 2); Ab = sp.diags(1 / np.maximum(np.asarray(Ab.sum(1)).ravel(), 1)) @ Ab
        for _ in range(8): P[bd] = (P * .5 + (Ab @ P) * .5)[bd]
        for _ in range(70): P = np.where(bd[:, None], P, P * .5 + (A_ @ P) * .5)
        P = K.push(P + normals(P, Q) * .003, .0035); P += normals(P, Q) * (.0045 * smooth(.030, .022, np.abs(P[:, 0])) * smooth(chin, chin + .012, P[:, 1]) * smooth(nt[1] + .008, nt[1] - .004, P[:, 1]))[:, None]; r = K.rect(2); th = np.arctan2(P[:, 0], P[:, 2] - B.earL[2] + .02); st = np.stack([(P[:, 1] - P[:, 1].min()) / np.ptp(P[:, 1]), (th - th.min()) / np.ptp(th)], 1); uv = np.stack([r[0] + st[:, 1] * (r[2] - r[0]), r[1] + st[:, 0] * (r[3] - r[1])], 1)[Q]
        K.parts.append(dict(name='mask', P=P, Q=Q, uv=uv, W=np.tile(K.bone(('head', 1)), (len(P), 1)), mat='mask', st=st, border=bd))
        hl = hairline(B, .058, .050, .012); p, n = scatter(B, smooth(.0, .006, hl) * (B.reg['pinna'] < .5), 1500, 4); strands(K, p, n, lambda q, t: np.stack([-.8 + 0 * q[:, 0] - q[:, 0] * 3, .15 - .9 * t + 0 * q[:, 0], .55 + (q[:, 2] - B.earL[2]) * 4], 1), .085, .012, .020, 7, 5, .22, cols=(0, 1, 1, 2), droop=.28, shade=(.32, 1.05), wav=.12)
    finish(K, who, g, out, N); B.hide = K.hide


# ------------------------------------------------------------------ the gear texture

def finish(K, who, g, out, N):
    if not K.parts: return
    MATS = ['satin', 'rib', 'wool', 'cotton', 'canvas', 'tech', 'shell', 'leather', 'rubber', 'rubberglow', 'white', 'strap', 'carbon', 'knit', 'mask']; Ps, Qs, Us, Ws, At, o = [], [], [], [], [], 0
    seen = {}
    for p in K.parts:
        n = len(p['P']); a = np.zeros((n, 5)); a[:, 0] = MATS.index(p['mat']); a[:, 1:3] = p['st'] if p['st'] is not None else -1; a[:, 3] = p['border']; a[:, 4] = len(seen) if p['name'] not in seen else seen[p['name']]; seen.setdefault(p['name'], len(seen))
        Ps.append(p['P']); Qs.append(p['Q'] + o); Us.append(p['uv']); Ws.append(p['W']); At.append(a); o += n
    P, Q, U, W, A = map(np.concatenate, (Ps, Qs, Us, Ws, At)); Nr = normals(P, Q); vi, uv, q2 = split(Q, U); g.mesh('gear', P[vi], Nr[vi], tris(q2), uv, W[vi], 'gear')
    c = Canvas(N, P, Nr, Q, U, A, ['mat', 's', 't', 'edge', 'part']); X = c.P; B = K.B; mid = np.round(c.a['mat']).astype(int); is_ = lambda *n: np.isin(mid, [MATS.index(m) for m in n]); s, t = c.a['s'], c.a['t']; em = np.zeros((len(X), 3), np.float32)
    big, fine = fbm(X, 18, 4, 1), fbm(X, 260, 3, 2); c.b[:] = 0; c.rough[:] = .85; x, y, z = X.T; ax = np.abs(x); names = {v: k for k, v in seen.items()}; part = np.round(c.a['part']).astype(int); isp = lambda *n: np.isin(part, [seen[m] for m in n if m in seen]); waist = B.J['pelvis'][0][1] + (B.J['spine_03'][0][1] - B.J['pelvis'][0][1]) * .30
    fold = fbm(X * [1, .35, 1], 34, 4, 5); weave = np.sin(x * 2 * np.pi / .0016 + z * 2 * np.pi / .0016) * np.sin(y * 2 * np.pi / .0016); c.h += fold * .0022 * ~is_('carbon', 'mask', 'rubber', 'rubberglow', 'white', 'leather') + weave * .00007
    def lay(m, col, rough, vary=.18): c.rgb[m] = (np.asarray(col)[None] * (1 + big * vary + fine * vary * .7)[:, None])[m]; c.rough[m] = rough + fine[m] * .06
    def stitch(m, d, col, gap=.0055):  # d: distance from the seam line
        c.h -= smooth(.0025, .0, np.abs(d)) * m * .0012; k = smooth(.0009, .0004, np.abs(np.abs(d) - .004)) * (np.sin((x + y * 1.3 + z) * 2 * np.pi / gap) > -.2) * m; c.mix(col, k * .9); c.h += k * .0004
    lay(is_('satin'), (.26, .012, .014), .36); lay(is_('rib'), (.014, .013, .015), .72); lay(is_('wool'), (.012, .012, .014), .92); lay(is_('cotton'), (.0125, .0125, .015), .80); lay(is_('canvas'), (.105, .080, .052), .94, .35); lay(is_('tech'), (.020, .022, .026), .62); lay(is_('shell'), (.030, .033, .038), .46); lay(is_('leather'), (.034, .019, .011) if who == 'anvil' else (.016, .012, .010), .62 if who == 'anvil' else .40, .4)
    lay(is_('rubber', 'rubberglow'), (.022, .021, .020), .82); lay(is_('white'), (.74, .72, .68), .55, .05); lay(is_('strap'), (.050, .012, .012), .75); lay(is_('carbon'), (.018, .019, .021), .32); lay(is_('knit'), (.022, .024, .027), .8); lay(is_('mask'), (.016, .017, .019), .34)
    m = is_('leather'); cr = cells(X, 420, 9); c.h -= (smooth(.12, 0, cr[:, 1] - cr[:, 0]) * .00016 + smooth(.05, 0, np.abs(vnoise(X, 60, 11))) * .0004) * m; scuff = smooth(.25, .75, fbm(X, 45, 4, 12)) * m; c.mix((.17, .10, .06) if who == 'anvil' else (.07, .055, .045), scuff * .5); c.rough += scuff * .22
    m = is_('carbon'); w = np.sin((s * 90 + np.floor(t * 60) * .5) * np.pi) * np.sin(t * 60 * np.pi); c.rgb[m] *= (1 + .45 * np.sign(w))[m, None]; c.h += w * .00004 * m
    if who == 'nightjar':
        m = isp('shorts'); gold = (.62, .36, .085); hemd = c.a['edge']; bd = isp('band'); c.mix((.012, .010, .011), bd); c.h += bd * np.sin(s * 2 * np.pi * 4.5) * .0010; c.mix(gold, bd * smooth(.09, .07, np.abs(np.abs(s - .5) - .33)))
        hemd = hemd * (y < waist - .1); c.mix(gold, m * smooth(.4, .6, hemd)); c.rough -= m * smooth(.4, .6, hemd) * .05; side = m * smooth(.010, .008, np.abs(np.abs(np.arctan2(z - B.J['thigh_l'][0][2], ax) * .16) - .0)) * (y < waist - .06); c.mix((.012, .010, .011), side)
        for dx in (.012, -.012): c.mix(gold, m * smooth(.0022, .0014, np.abs(np.arctan2(z - B.J['thigh_l'][0][2], ax) * .16 - dx)) * (y < waist - .06))
        for sx in (1, -1):   # a feather on each leg
            im = np.zeros((300, 120), np.float32); cv2.ellipse(im, (60, 130), (34, 122), 0, 0, 360, 1., -1, cv2.LINE_AA); cv2.line(im, (60, 6), (60, 296), 0., 4, cv2.LINE_AA); [cv2.line(im, (60, 60 + i * 24), (60 + d * 40, 30 + i * 24), 0., 4, cv2.LINE_AA) for i in range(9) for d in (-1, 1)]; cv2.line(im, (60, 236), (60, 296), 1., 5, cv2.LINE_AA); c.mix(gold, c.decal(im, (sx * .095, B.J['thigh_l'][0][1] - .105, .12), (1, 0, 0), (sx * .12, 1, 0), .046, .2, .14) * m)
        m = isp('top'); c.h += m * np.sin(np.arctan2(x, z) * 200) * .00025; c.mix((.26, .012, .014), m * smooth(.3, .55, c.a['edge'])); 
    if who == 'cormac':
        m = isp('trousers'); c.h += m * np.sin((x + y) * 2 * np.pi / .0028) * .00012; c.rgb[m] *= (1 + .35 * (np.abs((ax * 160) % 1 - .5) < .05))[m, None]; stitch(m, (z - B.J['thigh_l'][0][2]) * 1., (.03, .03, .034))
        m = isp('shirt'); pl = m * (z > 0); stitch(pl, ax - .017, (.03, .03, .036)); bt = pl * smooth(.0062, .0052, np.hypot(x, (y / .082 - np.round(y / .082)) * .082)); c.mix((.05, .048, .045), bt); c.h += bt * .0016; c.rough -= bt * .45; dust = smooth(.2, .8, fbm(X, 14, 4, 21)); c.mix((.06, .055, .05), dust * is_('cotton', 'wool') * .30)
    if who == 'anvil':
        m = isp('trousers'); stitch(m, (z - B.J['thigh_l'][0][2]), (.30, .24, .15)); stitch(m * (z > 0), ax - .055, (.30, .24, .15)); gr = smooth(-.1, .6, fbm(X, 16, 5, 22)); c.mix((.022, .017, .012), m * gr * .8); c.mix((.17, .055, .018), m * smooth(.25, .7, fbm(X, 22, 4, 23)) * .45); c.mix((.20, .17, .12), m * smooth(.5, .8, c.a['edge']) * .8)
        kn = m * (z > 0) * smooth(.075, .068, np.maximum(np.abs(ax - B.J['calf_l'][0][0]), np.abs(y - B.J['calf_l'][0][1] - .01) * .8)); c.mix((.045, .028, .018), kn * .85); c.h += kn * .0015; c.rough -= kn * .25
        burn = cells(X, 34, 24); c.mix((.008, .006, .005), m * smooth(.16, .09, burn[:, 0]) * (burn[:, 2] > .8)); m = isp('belt'); d = np.abs((t * 34) % 1 - .5) * .9 / 34; riv = m * smooth(.30, .22, np.hypot(((t * 34) % 1 - .5), (np.abs(s - .5) - .27) * 9)); c.mix((.35, .33, .30), riv); c.b = np.maximum(c.b, riv); c.h += riv * .002; c.rough = c.rough * (1 - riv) + .35 * riv
    if who == 'blackout':
        cy = np.array([.03, .62, 1.]); m = isp('joggers'); a = np.arctan2(z - B.J['thigh_l'][0][2], ax - B.J['calf_l'][0][0] * .6); pan = m * smooth(.052, .050, np.maximum(np.abs(y - B.J['calf_l'][0][1] - .01) * .8, np.abs(ax - B.J['calf_l'][0][0]))) * (z > B.J['calf_l'][0][2]); c.mix((.05, .055, .062), pan * .8); c.h += pan * .001; ln = m * smooth(.0030, .0016, np.abs((z - B.J['thigh_l'][0][2]) + .014)) * (y < waist - .06); c.mix((.2, .3, .32), ln); em += ln[:, None] * cy * .35
        m = isp('vest'); zip_ = m * (z > 0) * smooth(.0050, .0040, np.abs(x)); c.mix((.16, .17, .18), zip_); c.b = np.maximum(c.b, zip_ * .9); c.rough = c.rough * (1 - zip_) + .35 * zip_; c.h += zip_ * np.sign(np.sin(y * 2 * np.pi / .0035)) * .0006
        chest = B.J['clavicle_l'][0][1]; q = y - (chest - .10) - ax * .55
        for d, wd in ((0, .0022), (.018, .0010)): l = m * smooth(wd, wd * .5, np.abs(q + d)) * (ax > .02) * (z > 0); c.mix((.2, .35, .38), l); em += l[:, None] * cy
        pn = m * (np.abs(q - .030) < .028) * (z > 0); c.rgb[pn > 0] *= 1.7; c.h += pn * .0008; im = 1 - np.zeros((10, 10), np.float32)
        q2_ = y - (chest - .16) + ax * .5; bk = m * (z < 0) * smooth(.0024, .0012, np.abs(q2_)); c.mix((.2, .35, .38), bk); em += bk[:, None] * cy
        m = is_('carbon'); 
        for a_, b_ in ((.245, .29), (.395, .44), (.53, .575)): k = isp('gauntlet_l', 'gauntlet_r') * smooth(a_ - .004, a_ + .004, s) * smooth(b_ + .004, b_ - .004, s); em += k[:, None] * cy * (.75 + .25 * np.sign(np.sin(t * 2 * np.pi * 26)))[:, None]; c.mix((.05, .16, .18), k)
        wn = isp('gauntlet_l', 'gauntlet_r') * smooth(.80, .82, s) * (np.abs(t * 26 % 1 - .5) < .3); c.mix((.40, .22, .10), wn * .9); c.b = np.maximum(c.b, wn * .9); c.h += wn * .0006; hp = isp('handplate_l', 'handplate_r') * smooth(.03, .02, np.abs(t - .5)) * smooth(.2, .25, s) * smooth(.85, .8, s); em += hp[:, None] * cy
        m = is_('rubberglow'); g2 = m * smooth(.30, .36, s) * smooth(.60, .54, s); em += g2[:, None] * cy * .5; c.mix((.4, .5, .5), g2)
        m = is_('mask'); my = B.mouth[1]; bar = np.zeros(len(X)); 
        for i in range(9): u = -.027 + i * .00675; h = .0032 + .0050 * np.abs(np.sin(i * 1.9 + .6)); bar = np.maximum(bar, smooth(.0021, .0015, np.abs(x - u)) * smooth(h + .0008, h, np.abs(y - my + .002)))
        bar *= m * (z > B.mouth[2] - .03); em += bar[:, None] * cy * 1.3; c.mix((.05, .2, .22), bar); sm = m * smooth(.0014, .0004, np.abs(np.abs(x) - .036 - (y - my) * .25)); c.h -= sm * .0012; vt = m * (ax > .040) * (ax < .060) * (np.abs((y - my) * 150 % 1 - .5) < .22) * (np.abs(y - my + .004) < .014); c.h -= vt * .0016; c.rgb[vt > 0] *= .3; ed = m * smooth(.45, .8, c.a['edge']); c.mix((.09, .095, .10), ed); c.rough -= ed * .1
    # grime and wear for everybody
    c.ao[:] = np.clip(1 + np.clip(fold, -.6, 0) * .5, .3, 1); fl = B.P[np.unique(B.Q)][:, 1].min(); mud = smooth(.16, .0, y - fl + fbm(X, 40, 3, 30) * .05) * (s < 0) + is_('rubber', 'rubberglow') * smooth(0, .6, fbm(X, 50, 3, 31)) * .6; c.mix((.055, .045, .034), mud * .6)
    c.save(f'{out}/{who}_gear', dict(m=N // 2))
    if em.any():
        from PIL import Image; Image.fromarray((np.clip(c.full(em), 0, 1) ** .5 * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(f'{out}/{who}_gear_e.webp', quality=85)
