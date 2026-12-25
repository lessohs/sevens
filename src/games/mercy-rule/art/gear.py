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

    def nearest_front(s, x, y):
        from mathutils import Vector
        r = s.bv().ray_cast(Vector((x, y, 1.)), Vector((0, 0, -1.)), 2.); return np.array(r[0]) + np.array([0, 0, .010])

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

    def garment(s, mask, gap=.004, smoothing=0, flare=None, pin=None, grow=.0, frames=0, name='cloth', mat='cloth', cover=True, stiff=8., hem=.006, wsmooth=6, tidy=4, taut=0, bridge=0):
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
        if bridge: B.sunk = np.zeros(len(B.P)); B.sunk[ids] = np.where(border, .001, .007); P = s.bridge(P, normals(P, Q), border, bridge)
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

    def bridge(s, P, N, border, r):
        """Tight cloth over the chest: one firm surface from side to side, not a second skin. r: how far in from the hem it takes hold."""
        from scipy.spatial import cKDTree
        from scipy.ndimage import gaussian_filter as blur, map_coordinates as at
        g = .004; f = N[:, 2] > .05; lo = P.min(0)[:2] - .1; nx, ny = ((P.max(0)[:2] + .1 - lo) / g).astype(int) + 1; gx, gy = np.meshgrid(lo[0] + np.arange(nx) * g, lo[1] + np.arange(ny) * g, indexing='ij')
        d, i = cKDTree(P[f][:, :2]).query(np.stack([gx, gy], -1)); z0 = P[f][:, 2][i] - np.maximum(d - g, 0) * 1.2; z = z0
        for _ in range(60): z = np.maximum(z0, blur(z, 5))
        z = blur(z, 7); w = smooth(0, r, cKDTree(P[border]).query(P)[0]) * smooth(.05, .45, N[:, 2])
        P = P.copy(); P[:, 2] += np.maximum(at(z, ((P[:, :2] - lo) / g).T, order=3) - P[:, 2], -.03 * w ** 2) * w; return P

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

    def space(s, w, h):
        """An empty patch of the texture, w by h (shares of its edge), below the slots. Ask for these after the garments."""
        if not hasattr(s, 'busy'):
            s.busy = np.zeros((256, 256), np.uint8)
            for p in s.parts:
                for q in (p['uv'] * 256).astype(np.int32): cv2.fillConvexPoly(s.busy, q, 1)
            s.busy = cv2.dilate(s.busy, np.ones((5, 5), np.uint8)); s.busy[int(.75 * 256):] = 1
        I = cv2.integral(s.busy)
        for k in np.arange(1., .3, -.04):   # smaller if it has to be
            W_, H_ = w * k, h * k
            a, b = int(np.ceil(W_ * 256)) + 1, int(np.ceil(H_ * 256)) + 1; full = I[b:, a:] - I[:-b, a:] - I[b:, :-a] + I[:-b, :-a]; free = np.argwhere(full == 0)
            if len(free): y, x = free[0]; s.busy[y:y + b, x:x + a] = 1; print('patch', round(k, 2)); return (x + 1) / 256, (y + 1) / 256, (x + 1) / 256 + W_, (y + 1) / 256 + H_
        raise AssertionError('no room in the texture')

    def tail(s, name, mat, part, half, rect, cols=1, thick=.003, pleat=0., ends=None, head=None, waves=5, taper=None, lining=None, lrect=None):
        """Cloth hanging on the chains B.tails[name]. One chain: a strip 'half' wide each way. Several: a sheet across them all.
        head: extra points [n, 3] before the chain starts, that lie on the body. ends: cuts the hem, metres for each column."""
        T = s.B.tails[name]; m, k = T.shape[0], T.shape[1] - 1; id = np.array([[s.B.names.index(f'tail_{name}{i}_{j}') for j in range(k)] for i in range(m)]); sub = 5; v = np.linspace(0, k, k * sub + 1); u = np.linspace(0, m - 1, max(2, (m - 1) * cols + 1)) if m > 1 else np.linspace(-1, 1, 7)
        def at(i, q): j = min(int(q), k - 1); return T[i, j] * (1 - q + j) + T[i, j + 1] * (q - j)
        def wt(i, q):   # smooth between neighbouring joints
            w = np.zeros(len(s.B.names)); j = min(int(q), k - 1); f = q - j; a = np.clip((f - .5) * 1., -.5, .5); w[id[i, j]] += 1 - abs(a); w[id[i, np.clip(j + (1 if a > 0 else -1), 0, k - 1)]] += abs(a); return w
        P = np.zeros((len(v), len(u), 3)); W = np.zeros((len(v), len(u), len(s.B.names)))
        for a, q in enumerate(v):
            for b, x in enumerate(u):
                if m > 1:
                    i = min(int(x), m - 2); f = x - i; P[a, b] = at(i, q) * (1 - f) + at(i + 1, q) * f; W[a, b] = wt(i, q) * (1 - f) + wt(i + 1, q) * f
                else:
                    d = T[0, -1] - T[0, 0]; d /= np.linalg.norm(d); o = np.array([0, 0, 1.]) if T[0, 0, 2] > s.B.J['spine_01'][0][2] else np.array([0, 0, -1.]); e = np.cross(d, o); e /= np.linalg.norm(e); h = half * (1 if taper is None else np.interp(q / k, *taper)); P[a, b] = at(0, q) + e * x * h; W[a, b] = wt(0, q)
        if m > 1:   # round, not a polygon; then folds that open towards the hem
            c = s.B.J['spine_01'][0]; R0 = np.hypot(P[..., 0] - c[0], P[..., 2] - c[2]); ch = np.stack([np.hypot(P[:, np.searchsorted(u, i), 0] - c[0], P[:, np.searchsorted(u, i), 2] - c[2]) for i in range(m)], 1)
            for a in range(len(v)): want = np.interp(u, np.arange(m), ch[a]); f = want / np.maximum(R0[a], 1e-6); P[a, :, 0] = c[0] + (P[a, :, 0] - c[0]) * f; P[a, :, 2] = c[2] + (P[a, :, 2] - c[2]) * f
        N_ = np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)); N_ /= np.maximum(np.linalg.norm(N_, axis=2, keepdims=True), 1e-9)
        if m > 1:
            out = P - s.B.J['spine_01'][0]; out[..., 1] = 0; N_ *= np.sign((N_ * out).sum(2, keepdims=True)); g = R(4); ph = u / (m - 1) * waves * 2 * np.pi; fold = np.sin(ph + .6 * np.sin(ph * .53 + 1)) * .7 + np.sin(ph * 2.1 + 2) * .3; P += N_ * (pleat * fold[None] * (np.linspace(0, 1, len(v)) ** .8)[:, None])[..., None]
            if ends is not None: P[-sub:, :, 1] += (np.interp(u, np.linspace(0, m - 1, len(ends)), ends)[None] * np.linspace(.2, 1, sub)[:, None])
        elif T[0, 0, 2] > s.B.J['spine_01'][0][2]: N_ *= np.sign(N_[..., 2:3].mean() + 1e-9)
        else: N_ *= np.sign(-N_[..., 2:3].mean() + 1e-9)
        if head is not None:
            H, Hn = head; hw = np.stack([s.B.SW[s.nearest(h)] for h in H]); f = np.linspace(0, 1, len(u))[None, :, None]; P = np.concatenate([H, P]); N_ = np.concatenate([Hn, N_]); W = np.concatenate([hw, W]); q = len(H); W[q - 3:q] = W[q - 3:q] * np.array([.8, .55, .25])[:, None, None] + W[q][None] * np.array([.2, .45, .75])[:, None, None]
        edge = np.ones(P.shape[:2]); edge[0] = edge[-1] = 0; edge[:, 0] = edge[:, -1] = 0; X = P + N_ * (thick * (.35 + .65 * edge))[..., None]; Y = P - N_ * (thick * (.35 + .65 * edge) * .5)[..., None]; front = np.cross(P[1, 1] - P[0, 1], P[0, 2] - P[0, 1]) @ N_[0, 1] > 0
        a = s.loft(X, mat, part, rect, caps=False, W=W.reshape(-1, W.shape[2]), close=False, flip=front); b = s.loft(Y, lining or mat, part + '_in', lrect or rect, caps=False, W=W.reshape(-1, W.shape[2]), close=False, flip=not front); return a, b

    def strip(s, name, i, mat, part, half, rect, taper):
        """One ribbon out of a set of chains that each carry their own."""
        B = s.B; T = B.tails[name]; k = T.shape[1] - 1; sub = 5; v = np.linspace(0, k, k * sub + 1); id = [B.names.index(f'tail_{name}{i}_{j}') for j in range(k)]; d = T[i, -1] - T[i, 0]; d /= np.linalg.norm(d); o = T[i, 0] - B.J['spine_01'][0]; o[1] = 0; o -= d * (o @ d); o /= np.linalg.norm(o); e = np.cross(d, o); u = np.linspace(-1, 1, 7); X = []; W = []
        for q in v:
            j = min(int(q), k - 1); c = T[i, j] * (1 - q + j) + T[i, j + 1] * (q - j); f = np.clip(q - j - .5, -.5, .5); w = np.zeros(len(B.names)); w[id[j]] += 1 - abs(f); w[id[np.clip(j + (1 if f > 0 else -1), 0, k - 1)]] += abs(f); h = half * np.interp(q / k, *taper); X.append([c + e * x * h + o * (.006 * np.sin(x * 2.2 + q * 1.1) * min(1, q)) for x in u]); W += [w] * 7
        X = np.array(X); W = np.array(W); ok = np.cross(X[1, 1] - X[0, 1], X[0, 2] - X[0, 1]) @ o > 0; s.loft(X + o * .0012, mat, part, rect, caps=False, W=W, close=False, flip=ok); s.loft(X - o * .0012, mat, part + '_in', rect, caps=False, W=W, close=False, flip=not ok)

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


def fringe(K, near, flow, length, n, seed, lo=-.007, hi=.009, **more):
    """Single fine hairs along an edge, some of them early, so that hair grows out of skin instead of stopping at a line. near: height above the edge."""
    B = K.B; p, m = scatter(B, smooth(lo, lo * .2, near) * smooth(hi, hi * .3, near) * (B.reg['pinna'] < .5), n, seed); strands(K, p, m, flow, length, .0034, .0012, 4, seed, .55, cols=(3, 3, 2), **{'shade': (.55, 1.05), 'wav': .12, 'name': 'hair_edge', **more})


def beard_mask(B, side=1.):
    x, y, z = B.P.T; ax = np.abs(x); m, nt = B.mouth, B.nosetip; chin = B.P[(z > m[2] - .03) & (ax < .02) & (y > m[1] - .08)][:, 1].min(); lip = np.clip(B.reg['lipu'] + B.reg['lipl'], 0, 1)
    jaw = smooth(m[1] + .030, m[1] + .010, y - np.clip(ax - .035, 0, 1) * 1.15 * side) * smooth(chin - .034, chin - .012, y) * smooth(B.earL[2] - .012, B.earL[2] + .008, z) * (1 - smooth(.12, .3, lip))
    must = smooth(nt[1] - .008, nt[1] - .013, y) * smooth(.033, .026, ax) * (z > m[2] - .035) * (y > m[1]) * (1 - smooth(.12, .3, lip)); return np.clip(jaw, 0, 1), np.clip(must, 0, 1), chin


def pauldron(K, k, mat, name, sets, rects, U=1., bolts=True):
    """Overlapping shoulder plates. sets: (from, to along the upper arm; angle back, front; gap; how far the lower edge kicks out)."""
    B = K.B; sg = 1 if k == 'l' else -1; sh, el, _ = limbs(B, k); L = np.linalg.norm(el - sh); ua = (el - sh) / L; la = np.array([.7 * sg, .7, 0]); la -= ua * (la @ ua); la /= np.linalg.norm(la); fr = np.cross(la, ua); fr = fr if fr[2] > 0 else -fr
    rr_ = K.space(.10, .02)
    for j, (t0, t1, f0, f1, gap, out_) in enumerate(sets):
        bw = K.bone((f'upperarm_{k}', .55), (f'clavicle_{k}', .45)) if j == 0 else K.bone((f'upperarm_{k}', .85), (f'clavicle_{k}', .15)); rows = []
        for t in np.linspace(t0, t1, 9):
            row = []; e_ = (t - t0) / (t1 - t0)
            for f_ in np.linspace(f0, f1, 23): a_ = np.radians(f_ * (1 - .10 * e_)); d = la * np.cos(a_) + fr * np.sin(a_); o = sh + ua * L * t; h = min(K.cast(sh + ua * L * max(t, .05), d) or .07, .115 * U); rr = max(h, .072 * U) + gap + out_ * e_ ** 2 * .7; row.append(o + d * rr * (1 - .10 * max(0, .1 - t)))
            rows.append(row)
        X = np.array(rows)
        for _ in range(5): X[1:-1, 1:-1] = (X[:-2, 1:-1] + X[2:, 1:-1] + X[1:-1, :-2] + X[1:-1, 2:]) / 4
        n0 = np.cross(np.gradient(X, axis=0), np.gradient(X, axis=1)); n0 /= np.linalg.norm(n0, axis=2, keepdims=True); n0 *= np.sign((n0 * (X - sh)).sum(2).mean()); W_ = np.tile(bw, (X.shape[0] * X.shape[1], 1)); ok = np.cross(X[1, 1] - X[0, 1], X[0, 2] - X[0, 1]) @ n0[0, 1] > 0; w2 = lambda n: np.tile(bw, (2 * n, 1)); nm = f'{name}_{j}'
        K.loft(X + n0 * .0035, mat, nm, rects[j], caps=False, W=W_, close=False, flip=ok); K.loft(X - n0 * .0035, mat, nm + '_in', rects[j], caps=False, W=W_, close=False, flip=not ok)
        for row in (0, -1): K.loft(np.stack([X[row] - n0[row] * .0035, X[row] + n0[row] * .0035]), mat, f'{nm}_rim{row}', rr_, caps=False, W=w2(X.shape[1]), close=False)
        for col in (0, -1): K.loft(np.stack([X[:, col] - n0[:, col] * .0035, X[:, col] + n0[:, col] * .0035]), mat, f'{nm}_side{col}', rr_, caps=False, W=w2(X.shape[0]), close=False)
        if bolts: K.solid(f'bolts_{k}{j}', 'iron', [ball(X[a_, b_] + n0[a_, b_] * .004, .0068 if j == 0 else .0055, 8, 6) + (bw,) for a_ in (1, -2) for b_ in (2, 7, 11, 15, 20)])


# ------------------------------------------------------------------ per fighter

BRAID = 6
def hair_bones(B, who):
    if who != 'nightjar': return []
    e = B.eyeL; b = np.array([0, e[1] + .062, B.earL[2] - .098]); return [(f'braid_{i}', 'head' if i == 0 else f'braid_{i - 1}', b + np.array([0, -.075 * i, -.012 * min(i, 2)])) for i in range(BRAID)]


# Loose cloth hangs on chains of joints that the game lets swing. Each set: the joint it hangs from, and for every chain the
# angle round the waist (0 = her left, 90 = behind, 270 = in front), or a fixed spot.
def waistline(B): J = B.J; return J['pelvis'][0][1] + (J['spine_03'][0][1] - J['pelvis'][0][1]) * .30


def tail_bones(B, who):
    from scipy.spatial import cKDTree
    K = Kit(B, who, None); J = B.J; w = waistline(B); c = J['spine_01'][0]; out = []; B.tails = {}; nk = J['neck_01'][0]; cl = J['clavicle_l'][0]; pel = J['pelvis'][0]; Hh = cl[1] - pel[1]; top = B.top; ln = top - B.P[np.unique(B.Q)][:, 1].min()
    def ring(y, angs, gap): l = around(K, np.array([0, y, c[2]]), np.array([0, 1., 0]), 0, 72, gap, u0=np.array([1., 0, 0]), clampr=.4); return [l[int(round(a / 5)) % 72] for a in angs]
    def chain(name, parent, roots, links, length, dirs, drop=0.):
        X = []
        for i, (p, d) in enumerate(zip(roots, dirs)):
            L = length[i] if np.ndim(length) else length; q = [np.array(p) + np.array(d) * L * k / links - np.array([0, drop * (k / links) ** 2, 0]) for k in range(links + 1)]; X.append(q)
            for k in range(links): out.append((f'tail_{name}{i}_{k}', parent if k == 0 else f'tail_{name}{i}_{k - 1}', q[k]))
        B.tails[name] = np.array(X)
    away = lambda ps, f: [np.array([p[0], 0, p[2] - c[2]]) / np.hypot(p[0], p[2] - c[2]) * f + np.array([0, -1., 0]) for p in ps]
    if who == 'cormac':
        a = np.linspace(-32, 212, 7); p = ring(w - .045, a, .028); chain('coat', 'pelvis', p, 4, [.33 * ln, .39 * ln, .42 * ln, .43 * ln, .42 * ln, .39 * ln, .33 * ln], away(p, .22))
        y = pel[1] + Hh * .60; f = lambda x: K.nearest_front(x, y)
        for n, sx in (('stolel', 1), ('stoler', -1)): chain(n, 'spine_03', [f(sx * .088)], 5, .30 * ln, [np.array([0, -1., .02])])
    if who == 'nightjar':
        p = ring(w - .036, (15, 165), .016); chain('sash', 'pelvis', [p[0], p[0] + [-.006, 0, -.045], p[1], p[1] + [.006, 0, -.045]], 5, [.42 * ln, .36 * ln, .36 * ln, .42 * ln], away(p[:1] * 2 + p[1:] * 2, .12))
        e = B.eyeL; q = np.array([0, e[1] + .040, B.earL[2] - .088]); chain('band', 'head', [q + [.012, 0, 0], q - [.012, 0, 0]], 4, [.21 * ln, .18 * ln], [np.array([.10, -1, -.06]), np.array([-.10, -1, -.06])])
    if who == 'anvil':
        a = np.linspace(38, 142, 4); p = ring(w - .07, a, .022); chain('apron', 'pelvis', p, 3, [.29 * ln, .35 * ln, .33 * ln, .27 * ln], away(p, .14))
    if who == 'blackout':
        q = np.array([0, nk[1] + .030, nk[2] - .075]); chain('scarf', 'spine_03', [q + [.040, 0, 0], q - [.040, 0, 0]], 6, [.52 * ln, .46 * ln], [np.array([.10, -1, -.18]), np.array([-.10, -1, -.18])])
    return out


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
    return p - getattr(B, 'sunk', 0)    # skin under tight cloth sits a little lower, so it can't show through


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
        K.garment(lambda P, n: (P[:, 1] > lo) & (P[:, 1] < nk[1] + .012) & (arm < .35) & (np.linalg.norm((P - nk - [0, .0, .012]) * [1, 1.1, 1], axis=1) > .075) & (np.abs(P[:, 0]) < J['upperarm_l'][0][0] - .040 + .03 * smooth(cl[1] - .05, cl[1] - .14, P[:, 1])), .0035, 9, name='top', mat='rib', hem=.003, tidy=40, taut=26, bridge=.045)
        for k in 'lr':  # armbands
            sh, el, _ = limbs(B, k); D = (el - sh) / np.linalg.norm(el - sh); path = [around(K, sh, D, .105 + .0 * i, 40, .0045)[i % 40] + D * (.012 * i / 40) for i in range(81)]; K.tube(np.array(path), .0055, 'armband_' + k, 'cord', 7, tile=.03)
            tail = [path[0] + np.array([0, -.012 * i, .002 * i]) for i in range(8)]; K.tube(np.array(tail), .004, 'armband_tail_' + k, 'cord', 6, W=B.SW[K.nearest(path[0][None])[0]], tile=.03)
        # sash ends, and the headband every fighter's teacher ties on them
        rc = K.space(.085, .36)
        for i in range(4): K.strip('sash', i, 'silk', f'sash_{i}', .034 if i in (0, 3) else .027, rc, ([0, .12, 1], [.55, 1, 1.18]))
        rc = K.space(.05, .20)
        for i in range(2): K.strip('band', i, 'silk', f'bandtail_{i}', .013, rc, ([0, .2, 1], [.7, 1, 1.25]))
        e = B.eyeL; A = np.array([0, e[1] + .050, B.earL[2] - .012]); D = np.array([0, .94, -.34]); D /= np.linalg.norm(D); W_ = K.bone(('head', 1)); r_ = K.space(.50, .05); K.loft([around(K, A, D, t, 48, g_, u0=np.array([1., 0, 0]), clampr=.13) for t, g_ in ((-.0105, .006), (-.0100, .0115), (-.004, .0150), (.004, .0150), (.0100, .0115), (.0105, .006))], 'silk', 'mongkhon', r_, caps=False, flip=False, W=W_)
        # hair: pulled back hard into a braid
        hl = hairline(B, .060, .016); knot = B.pos[B.names.index('braid_0')]; p, n = scatter(B, smooth(-.002, .003, hl) * (B.reg['pinna'] < .5), 3400, 2)
        K_flow = lambda q, t: (knot - q) - (lambda m: m * ((knot - q) * m).sum(1, keepdims=True))((q - [0, B.eyeL[1] + .03, B.earL[2]]) / np.linalg.norm(q - [0, B.eyeL[1] + .03, B.earL[2]], axis=1, keepdims=True)) * .75
        L = np.linalg.norm(p - knot, axis=1); strands(K, p, n, K_flow, np.clip(L * 1.12, .01, .24), .0062, .0040, 7, 3, .85, cols=(0, 0, 1, 1), shade=(.45, 1.1)); fringe(K, hl, K_flow, .030, 800, 31)
        fl = (np.abs(p[:, 0]) > .045) & (p[:, 2] > B.earL[2] + .02); strands(K, p[fl][:70], n[fl][:70], lambda q, t: np.array([[0, -1., .15]]) + np.stack([np.sign(q[:, 0]) * .25, q[:, 0] * 0, q[:, 0] * 0], 1), .09, .0018, .003, 8, 5, .4, name='hair_loose', cols=(3,), wav=.25)
        bn = [B.names.index(f'braid_{i}') for i in range(BRAID)]; T = np.linspace(0, 1, 90); s_ = T * (BRAID - 1); bp = np.stack([np.interp(s_, np.arange(BRAID), B.pos[bn][:, i]) for i in range(3)], 1); bp = np.concatenate([bp, bp[-1:] + [[0, -.03, 0]]]); T = np.linspace(0, 1, 91); wb = np.zeros((91, len(B.names))); s_ = np.clip(T * BRAID, 0, BRAID - 1); lo_ = np.floor(s_).astype(int)
        for i in range(91): f = s_[i] - lo_[i]; wb[i, bn[lo_[i]]] += 1 - f; wb[i, bn[min(lo_[i] + 1, BRAID - 1)]] += f
        env = np.interp(T, [0, .04, .5, .93, 1], [.55, 1, .92, .55, .32])
        for i in range(3):
            a = T * 2 * np.pi * 6.5 + i * 2 * np.pi / 3; q = bp + np.stack([np.sin(a) * .0135 * env, a * 0, np.sin(2 * a) * .0075 * env - .012], 1); K.tube(q, .0125 * env, f'braid_strand_{i}', 'braid', 9, W=wb, tile=.05)
        for tt in (2, 86): K.tube(np.array([bp[tt] + [.021 * env[tt] * np.cos(a), np.sin(a * 2) * .001 + dy, .018 * env[tt] * np.sin(a) - .012] for dy in (0, .004, .008) for a in np.linspace(0, 6.28, 16)]), .0028, f'tie_{tt}', 'cord', 6, W=wb[tt], tile=.03)
    if who == 'cormac':
        fl = B.P[np.unique(B.Q)][:, 1].min(); K.garment(lambda P, n: (P[:, 1] < waist + .02) & (P[:, 1] > fl + .055) & (arm < .3), .008, 22, lambda P: .010 + .014 * smooth(knee[1], fl, P[:, 1]), lambda P: np.maximum(smooth(waist - .05, waist - .01, P[:, 1]), .0), .05, 26, 'trousers', 'wool', stiff=9)
        r = K.rect(1)
        A = nk + [0, .030, .010]; D = np.array([0, .955, .295]); u0 = np.array([1., 0, 0]); rg = [around(K, A, D, t, 40, g_, u0=u0, clampr=.075) for t, g_ in ((-.020, .006), (-.012, .008), (.012, .0065), (.017, .005), (.016, .002), (-.01, .002))]; K.loft(rg, 'cotton', 'collar', r, caps=False)
        q = [np.roll(l, 6, 0)[2:11] if False else l[[i % 40 for i in range(-14, -5)]] for l in rg[1:4]]; q = [(l - A) * 1.025 + A for l in q]; K.loft(np.stack([q[0], (q[0] + q[1]) / 2, q[1], q[2]]), 'white', 'tab', close=False, caps=False)
        belt(K, waist - .050, .092, .0135, 'sash', 'sash'); boots(K, .155, 1.0, .92, .020)
        # the cassock, tied round his waist: skirts behind, sleeves knotted in front
        K.tail('coat', 'wool', 'coat', 0, K.space(.50, .23), cols=5, thick=.004, pleat=.020, waves=6, ends=(.02, -.01, .012, -.02, .015, -.008, .02), lining='lining', lrect=K.space(.24, .11))
        f = K.nearest_front(.035, waist - .05) + [0, 0, .022]; rs = K.space(.10, .20); bw = K.bone(('pelvis', .8), ('spine_01', .2))
        for sx, ln_ in ((1, .30), (-1, .25)):
            q = np.array([f * [0, 1, 1] + [sx * .004, .012, .004], f * [0, 1, 1] + [sx * .030, .004, .014], f * [0, 1, 1] + [sx * .046, -.05, .006], f * [0, 1, 1] + [sx * .052, -.13, .010], f * [0, 1, 1] + [sx * .060, -ln_, .012]]); t = np.linspace(0, 4, 17); q = np.stack([np.interp(t, np.arange(5), q[:, i]) for i in range(3)], 1)
            for _ in range(3): q[1:-1] = (q[:-2] + q[1:-1] * 2 + q[2:]) / 4
            a_ = np.linspace(0, 2 * np.pi, 14, endpoint=False); K.loft([c_ + np.stack([np.cos(a_) * (.020 + .012 * smooth(4, 16, i) + .003 * np.sin(i * 1.7)), a_ * 0, np.sin(a_) * (.013 + .002 * np.sin(i * 2.3))], 1) for i, c_ in enumerate(q)], 'wool', 'sleeve_%d' % sx, rs, W=bw)
        # the stole: purple and gold, round the neck and down the chest
        rs = [K.space(.115, .40), K.space(.115, .40)]
        for n, sx, rc in (('stolel', 1, rs[0]), ('stoler', -1, rs[1])):
            t0 = B.tails[n][0, 0]; pts = [np.array([sx * a_, y_, z_]) for a_, y_, z_ in ((.000, cl[1] + .045, -.13), (.045, cl[1] + .062, -.10), (.082, cl[1] + .075, -.035), (.094, cl[1] + .055, .035), (.092, cl[1] - .01, .12), (.090, cl[1] - .10, .19))] + [t0 + [0, .055, .02], t0]; t = np.linspace(0, 7, 27)[:-1]; q = np.stack([np.interp(t, np.arange(8), np.array(pts)[:, i]) for i in range(3)], 1)
            from mathutils import Vector
            C, M = [], []
            for x_ in q: c_, n_, _, _ = K.bv().find_nearest(Vector(x_)); C.append(np.array(c_)); M.append(np.array(n_))
            C, M = np.array(C), np.array(M)
            for _ in range(4): C[1:-1] = (C[:-2] + C[1:-1] * 2 + C[2:]) / 4; M[1:-1] = (M[:-2] + M[1:-1] * 2 + M[2:]) / 4
            M /= np.linalg.norm(M, axis=1, keepdims=True); d = np.gradient(C, axis=0); S_ = np.cross(M, d); S_ /= np.linalg.norm(S_, axis=1, keepdims=True); S_ *= np.sign(S_[-1, 0]) if abs(S_[-1, 0]) > .2 else 1; hw = np.interp(np.arange(len(C)), [0, 8, 26], [.030, .038, .043]); H = C[:, None] + S_[:, None] * (np.linspace(-1, 1, 7)[None] * hw[:, None])[..., None]
            H = K.push(H.reshape(-1, 3), .007).reshape(H.shape); e_ = np.array([0, -1., .02]); K.tail(n, 'stole', n, .043, rc, thick=.0022, head=(H, np.repeat(M[:, None], 7, 1)), taper=([0, 1], [1, 1.22]))
        # rosary wound round the left fist
        k = 'l'; wr = J['hand_l'][0]; m1 = J['middle_01_l'][0]; al = (m1 - wr); L = np.linalg.norm(al); al /= L; path = []
        for i in range(150): t = i / 149; path.append(around(K, wr + al * L * (.98 - .62 * t), al, 0, 50, .0035, clampr=.055)[int(t * 3 * 50) % 50] if i % 1 == 0 else None)
        path = np.array(path); s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]; bs = np.arange(0, s_[-1], .0082); bp = np.stack([np.interp(bs, s_, path[:, i]) for i in range(3)], 1); HW = K.bone(('hand_l', 1)); K.solid('beads', 'bead', [ball(p, .0040 if i % 11 else .0056) + (HW,) for i, p in enumerate(bp)]); K.tube(bp, .0009, 'bead_cord', 'cord', 4, W=HW)
        ac = J['index_01_l'][0] - J['pinky_01_l'][0]; ac -= al * (ac @ al); ac /= np.linalg.norm(ac); up = np.cross(al, ac); c = wr + al * L * .30 + up * ((K.cast(wr + al * L * .30, up) or .02) + .004); K.solid('cross', 'steel', [box(c, al * .021, ac * .0030, up * .0019) + (HW,), box(c + al * .006, ac * .0125, al * .0030, up * .0019) + (HW,)])
        # swept back grey hair and a full beard
        hl = hairline(B, .064, .018, .006); p, n = scatter(B, smooth(.0, .012, hl) * (B.reg['pinna'] < .5), 5200, 4); strands(K, p, n, lambda q, t: np.stack([q[:, 0] * 1.5, -.25 - .55 * smooth(B.earL[2] + .02, B.earL[2] - .08, q[:, 2]) - .5 * smooth(.05, .075, np.abs(q[:, 0])), -1 + 0 * q[:, 0]], 1), .070, .0048, .012, 6, 5, .30, cols=(0, 1, 1, 2), droop=.12, shade=(.38, 1.1), wav=.10); fringe(K, hl, lambda q, t: np.stack([q[:, 0] * 1.5, .25 - .5 * t + 0 * q[:, 0], -1 + 0 * q[:, 0]], 1), .034, 1100, 32)
        jw, mu, ch = beard_mask(B); p, n = scatter(B, jw, 5600, 6); le = .013 + .034 * smooth(.055, .0, np.linalg.norm((p - [0, ch, B.mouth[2]]) * [1, 1, .6], axis=1)); strands(K, p, n, lambda q, t: np.stack([-q[:, 0] * 2.2, -1 + 0 * q[:, 0], .30 - .2 * t + 0 * q[:, 0]], 1), le, .0030, -.0028, 4, 7, .30, 'beard', (1, 2, 2), True, shade=(.40, 1.15), wav=.16); fringe(K, (jw - .30) * .045, lambda q, t: np.stack([-q[:, 0] * 2.2, -1 + 0 * q[:, 0], .30 + 0 * q[:, 0]], 1), .010, 1000, 33, name='beard_edge', faces=True)
        p, n = scatter(B, mu, 1100, 8); strands(K, p, n, lambda q, t: np.stack([np.sign(q[:, 0]) * (.5 + np.abs(q[:, 0]) * 30), -1 + 0 * q[:, 0], .25 + 0 * q[:, 0]], 1), .018, .0025, -.002, 4, 9, .4, 'moustache', (1, 2), True, shade=(.6, 1.05))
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
        # a length of anchor chain across the chest, shoulder to hip
        U = (cl[1] - pel[1]) / .55; loop = []
        A0 = np.array([.0, (cl[1] + waist) / 2 + .02, J['spine_02'][0][2] + .03]); tl = np.array([-.235, waist + .04, 0]) - np.array([.150, cl[1] + .060, 0]); tl /= np.linalg.norm(tl); D = np.cross(tl, [0, 0, 1.]); D /= np.linalg.norm(D)
        from mathutils import Vector
        o_ = around(K, A0, D, 0, 160, .012, u0=np.array([0, 0, 1.]), clampr=.5)
        for _ in range(6): o_ = (np.roll(o_, 1, 0) + o_ * 2 + np.roll(o_, -1, 0)) / 4
        o_ = K.push(o_, .010); s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[o_, o_[:1]], axis=0), axis=1))]; o2 = np.r_[o_, o_[:1]]; n_ = int(s_[-1] / (.0395 * U)); n_ += n_ % 2; links = []
        for i in range(n_):
            d = (i + .5) * s_[-1] / n_; c = np.array([np.interp(d, s_, o2[:, j]) for j in range(3)]); c2 = np.array([np.interp((d + .01) % s_[-1], s_, o2[:, j]) for j in range(3)]); tn = c2 - c; tn /= np.linalg.norm(tn); q, no, _, _ = K.bv().find_nearest(Vector(c)); no = np.array(no); no -= tn * (no @ tn); no /= np.linalg.norm(no); sd = np.cross(tn, no)
            links.append(torus(c + no * (.002 if i % 2 else .006), .0200 * U, .0062 * U, tn, sd if i % 2 == 0 else (sd * .62 + no * .78), 16, 8, 1.5) + (B.SW[K.nearest(c[None])[0]],))
        K.solid('bandolier', 'iron', links)
        # a piece of the ship on his left shoulder: three plates, bolted together
        pauldron(K, 'l', 'hull', 'plate', ((-.30, .34, -92, 96, .030, .030), (.26, .52, -78, 80, .022, .016), (.45, .70, -66, 66, .014, .010)), [K.space(.30, .16), K.space(.24, .09), K.space(.24, .09)], U)
        # welder's leathers hanging behind
        K.tail('apron', 'leather', 'apron', 0, K.space(.36, .20), cols=6, thick=.005, pleat=.012, waves=3, ends=(.03, -.02, .05, -.03, .02, -.05, .04, -.01, .03, .0))
        boots(K, .235, 1.14, 1.12, .030); jw, mu, chn = beard_mask(B, 1.0); p, n = scatter(B, np.clip(jw, 0, 1), 6400, 6); strands(K, p, n, lambda q, t: np.stack([-q[:, 0] * 1., -1 + 0 * q[:, 0], .5 + 0 * q[:, 0]], 1), .0170, .0026, -.0024, 4, 7, .25, 'beard', (1, 2), True, shade=(.35, 1.25), wav=.55); fringe(K, (jw - .30) * .045, lambda q, t: np.stack([-q[:, 0], -1 + 0 * q[:, 0], .5 + 0 * q[:, 0]], 1), .009, 900, 34, name='beard_edge', faces=True, wav=.5)
        p, n = scatter(B, mu, 1100, 8); strands(K, p, n, lambda q, t: np.stack([np.sign(q[:, 0]) * .6, -1 + 0 * q[:, 0], .3 + 0 * q[:, 0]], 1), .010, .0022, -.0015, 3, 9, .4, 'moustache', (1, 2), True, shade=(.6, 1.1))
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
        # the scarf: wound twice, with two long ends
        A = nk + [0, .012, .002]; D = np.array([0, .955, .295]); r_ = K.space(.46, .07); a_ = np.linspace(0, 2 * np.pi, 52, endpoint=False); X = []
        for t, g_ in ((-.034, .012), (-.040, .028), (-.030, .040), (-.012, .044), (.002, .038), (.006, .040), (.018, .043), (.032, .034), (.036, .020), (.030, .012)): l = around(K, A, D, t, 52, g_, u0=u0, clampr=.090); X.append(l + D * (.007 * np.sin(a_ * 3 + t * 60) + .004 * np.sin(a_ * 7 + t * 130))[:, None])
        K.loft(X, 'scarf', 'scarf', r_, caps=False); rc = K.space(.10, .42)
        for i in range(2): K.strip('scarf', i, 'scarf', f'scarf_{i}', .052, rc, ([0, .10, .7, 1], [.55, .9, 1.1, 1.25]))
        # the core: what he runs on, strapped to his breastbone
        c = K.nearest_front(0, cl[1] - .150); W_ = K.bone(('spine_03', 1)); no = np.array([0, .10, 1.]); no /= np.linalg.norm(no); rc = K.space(.13, .13); a_ = np.linspace(0, 2 * np.pi, 49)[:-1]; up = np.cross([1., 0, 0], no) * -1; hx = np.cos(np.pi / 6) / np.cos((a_ % (np.pi / 3)) - np.pi / 6)
        K.loft([c + no * z_ + (np.array([1., 0, 0])[None] * np.cos(a_)[:, None] + up[None] * np.sin(a_)[:, None]) * (q_ * (hx * b_ + 1 - b_))[:, None] for q_, z_, b_ in ((.062, .002, 1), (.062, .014, 1), (.056, .021, 1), (.040, .021, .5), (.036, .026, 0), (.030, .026, 0), (.028, .017, 0), (.001, .019, 0))], 'carbon', 'core', rc, caps=False, W=W_)
        # half mask: the lower face, stiffened, with a light bar
        e, nt, m = B.eyeL, B.nosetip, B.mouth; ax = np.abs(x); top = np.interp(ax, [0, .012, .03, .062, .08], [nt[1] + .018, nt[1] + .014, e[1] - .022, e[1] - .020, B.earL[1] - .012]); chin = B.P[(z > m[2] - .03) & (ax < .02) & (y > m[1] - .08)][:, 1].min()
        ok = (y < top) & (y > chin - .006) & (z > B.earL[2] + .012) & (B.W[:, B.base.bones.index('head')] > .5); q = ok[B.Q].all(1) & (B.kind == 'head'); ids, inv = np.unique(B.Q[q], return_inverse=True); Q = inv.reshape(-1, 4); P = B.P[ids].copy(); E_ = np.sort(np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]), 1); E_, cn = np.unique(E_, axis=0, return_counts=True); bd = np.zeros(len(P), bool); bd[E_[cn == 1].ravel()] = True
        import scipy.sparse as sp
        A_ = sp.csr_matrix((np.ones(len(E_) * 2), (np.r_[E_[:, 0], E_[:, 1]], np.r_[E_[:, 1], E_[:, 0]])), (len(P),) * 2); A_ = sp.diags(1 / np.asarray(A_.sum(1)).ravel()) @ A_; eb = E_[cn == 1]; Ab = sp.csr_matrix((np.ones(len(eb) * 2), (np.r_[eb[:, 0], eb[:, 1]], np.r_[eb[:, 1], eb[:, 0]])), (len(P),) * 2); Ab = sp.diags(1 / np.maximum(np.asarray(Ab.sum(1)).ravel(), 1)) @ Ab
        for _ in range(8): P[bd] = (P * .5 + (Ab @ P) * .5)[bd]
        for _ in range(70): P = np.where(bd[:, None], P, P * .5 + (A_ @ P) * .5)
        P = K.push(P + normals(P, Q) * .003, .0035); P += normals(P, Q) * (.0045 * smooth(.030, .022, np.abs(P[:, 0])) * smooth(chin, chin + .012, P[:, 1]) * smooth(nt[1] + .008, nt[1] - .004, P[:, 1]))[:, None]; r = K.rect(2); th = np.arctan2(P[:, 0], P[:, 2] - B.earL[2] + .02); st = np.stack([(P[:, 1] - P[:, 1].min()) / np.ptp(P[:, 1]), (th - th.min()) / np.ptp(th)], 1); uv = np.stack([r[0] + st[:, 1] * (r[2] - r[0]), r[1] + st[:, 0] * (r[3] - r[1])], 1)[Q]
        K.parts.append(dict(name='mask', P=P, Q=Q, uv=uv, W=np.tile(K.bone(('head', 1)), (len(P), 1)), mat='mask', st=st, border=bd))
        hl = hairline(B, .058, .050, .012); p, n = scatter(B, smooth(.0, .006, hl) * (B.reg['pinna'] < .5), 3400, 4); strands(K, p, n, lambda q, t: np.stack([-.8 + 0 * q[:, 0] - q[:, 0] * 3, .15 - .9 * t + 0 * q[:, 0], .55 + (q[:, 2] - B.earL[2]) * 4], 1), .098, .0056, .024, 7, 5, .22, cols=(0, 1, 1, 2), droop=.26, shade=(.24, 1.15), wav=.10); fringe(K, hl, lambda q, t: np.stack([-.8 + 0 * q[:, 0] - q[:, 0] * 3, .15 - .9 * t + 0 * q[:, 0], .55 + (q[:, 2] - B.earL[2]) * 4], 1), .040, 900, 35)
    finish(K, who, g, out, N); B.hide = K.hide


# ------------------------------------------------------------------ the gear texture

def drape(B, X, who):
    """Folds: long soft ridges pulled towards the joints, crossing at knees, crotch, waist and armpits. About -1 to 1."""
    J = B.J; q = X + np.stack([vnoise(X, 7, 61 + i) for i in range(3)], 1) * .045; sg = np.sign(X[:, 0]); knee, hip, wst, arm = J['calf_l'][0][1], J['thigh_l'][0][1], waistline(B), J['clavicle_l'][0][1] - .10; o = np.zeros(len(X))
    near = lambda y, w: np.exp(-((X[:, 1] - y) / w) ** 2)
    for i, (dx, dy, dz, f, amp) in enumerate(((.78, .50, .35, 24, 1.1 * near(hip, .13) + .6 * near(arm, .10) + .2), (-.72, .55, -.30, 27, 1.1 * near(knee, .10) + .9 * near(wst, .06) + .15), (.12, .98, .1, 22, .40), (.85, .15, -.50, 40, .9 * near(knee, .06) + .5 * near(hip, .05) + .8 * near(J['foot_l'][0][1] + .11, .06)))):
        d = np.stack([dx * sg, np.full(len(X), dy), np.full(len(X), dz)], 1); d /= np.linalg.norm(d, axis=1, keepdims=True); p = q - d * (q * d).sum(1, keepdims=True) * .93; n = np.clip(vnoise(p, f, 71 + i) * 1.5, -1, 1); n = np.sign(n) * np.abs(n) ** .8; o += amp * np.where(n > 0, n, n * .75) * smooth(-.5, .5, vnoise(X, 7, 81 + i) + amp * .4)
    return np.clip(o * {'cormac': .9, 'nightjar': .8}.get(who, 1.), -1.2, 1.4)


def finish(K, who, g, out, N):
    if not K.parts: return
    MATS = ['satin', 'rib', 'wool', 'cotton', 'canvas', 'tech', 'shell', 'leather', 'rubber', 'rubberglow', 'white', 'strap', 'carbon', 'knit', 'mask', 'sash', 'stole', 'lining', 'silk', 'scarf', 'hull']; Ps, Qs, Us, Ws, At, o = [], [], [], [], [], 0
    seen = {}
    for p in K.parts:
        n = len(p['P']); a = np.zeros((n, 5)); a[:, 0] = MATS.index(p['mat']); a[:, 1:3] = p['st'] if p['st'] is not None else -1; a[:, 3] = p['border']; a[:, 4] = len(seen) if p['name'] not in seen else seen[p['name']]; seen.setdefault(p['name'], len(seen))
        Ps.append(p['P']); Qs.append(p['Q'] + o); Us.append(p['uv']); Ws.append(p['W']); At.append(a); o += n
    P, Q, U, W, A = map(np.concatenate, (Ps, Qs, Us, Ws, At)); Nr = normals(P, Q); vi, uv, q2 = split(Q, U); g.mesh('gear', P[vi], Nr[vi], tris(q2), uv, W[vi], 'gear')
    c = Canvas(N, P, Nr, Q, U, A, ['mat', 's', 't', 'edge', 'part']); X = c.P; B = K.B; mid = np.round(c.a['mat']).astype(int); is_ = lambda *n: np.isin(mid, [MATS.index(m) for m in n]); s, t = c.a['s'], c.a['t']; em = np.zeros((len(X), 3), np.float32)
    big, fine = fbm(X, 18, 4, 1), fbm(X, 260, 3, 2); c.b[:] = 0; c.rough[:] = .85; x, y, z = X.T; ax = np.abs(x); names = {v: k for k, v in seen.items()}; part = np.round(c.a['part']).astype(int); isp = lambda *n: np.isin(part, [seen[m] for m in n if m in seen]); waist = B.J['pelvis'][0][1] + (B.J['spine_03'][0][1] - B.J['pelvis'][0][1]) * .30
    fold = drape(B, X, who); weave = np.sin(x * 2 * np.pi / .0016 + z * 2 * np.pi / .0016) * np.sin(y * 2 * np.pi / .0016); fold = fold * ~is_('rib', 'silk', 'sash'); c.h += fold * .0060 * ~is_('carbon', 'mask', 'rubber', 'rubberglow', 'white', 'leather', 'hull', 'stole') + weave * .00007
    def lay(m, col, rough, vary=.18): c.rgb[m] = (np.asarray(col)[None] * (1 + big * vary + fine * vary * .7)[:, None])[m]; c.rough[m] = rough + fine[m] * .06
    def stitch(m, d, col, gap=.0055):  # d: distance from the seam line
        c.h -= smooth(.0025, .0, np.abs(d)) * m * .0012; k = smooth(.0009, .0004, np.abs(np.abs(d) - .004)) * (np.sin((x + y * 1.3 + z) * 2 * np.pi / gap) > -.2) * m; c.mix(col, k * .9); c.h += k * .0004
    lay(is_('satin'), (.26, .012, .014), .36); lay(is_('rib'), (.014, .013, .015), .72); lay(is_('wool'), (.012, .012, .014), .92); lay(is_('cotton'), (.0125, .0125, .015), .80); lay(is_('canvas'), (.105, .080, .052), .94, .35); lay(is_('tech'), (.020, .022, .026), .62); lay(is_('shell'), (.030, .033, .038), .46); lay(is_('leather'), (.034, .019, .011) if who == 'anvil' else (.016, .012, .010), .62 if who == 'anvil' else .40, .4)
    lay(is_('rubber', 'rubberglow'), (.022, .021, .020), .82); lay(is_('white'), (.74, .72, .68), .55, .05); lay(is_('strap'), (.050, .012, .012), .75); lay(is_('carbon'), (.018, .019, .021), .32); lay(is_('knit'), (.022, .024, .027), .8); lay(is_('mask'), (.016, .017, .019), .34)
    lay(is_('sash'), (.055, .012, .095), .42); lay(is_('stole'), (.070, .012, .125), .46, .10); lay(is_('lining'), (.085, .014, .150), .38, .10); lay(is_('silk'), (.40, .016, .018), .34, .10); lay(is_('scarf'), (.020, .023, .029), .78); lay(is_('hull'), (.17, .012, .010), .46, .35)
    m = is_('leather'); cr = cells(X, 420, 9); c.h -= (smooth(.12, 0, cr[:, 1] - cr[:, 0]) * .00016 + smooth(.05, 0, np.abs(vnoise(X, 60, 11))) * .0004) * m; scuff = smooth(.25, .75, fbm(X, 45, 4, 12)) * m; c.mix((.17, .10, .06) if who == 'anvil' else (.07, .055, .045), scuff * .5); c.rough += scuff * .22
    m = is_('carbon'); w = np.sin((s * 90 + np.floor(t * 60) * .5) * np.pi) * np.sin(t * 60 * np.pi); c.rgb[m] *= (1 + .45 * np.sign(w))[m, None]; c.h += w * .00004 * m
    if who == 'nightjar':
        gold = np.array((.72, .44, .10)); m = is_('silk'); mk = isp('mongkhon'); S_ = s * 9; cv_ = np.abs(((t * 3 + .5) % 1) - .5); zig = np.abs(((S_ * 2.2) % 1) - .5) * 2; pat = np.maximum(smooth(.06, .04, np.abs(np.abs(t - .5) - .42)), smooth(.045, .02, np.abs(np.abs(t - .5) - .12 - .13 * zig)) * (S_ > 4.6)); pat = np.maximum(pat, smooth(.10, .07, np.abs(S_ - 8.3))); pat = np.maximum(pat, smooth(.045, .03, np.abs(S_ - 8.0))); fr = (S_ > 8.55) * (np.sin(t * 2 * np.pi * 20) > -.2); pat = np.maximum(pat, fr) * ~mk
        tw = (np.sin((t * 26 + s * 1.2) * 2 * np.pi) * .5 + .5); pat = np.where(mk, smooth(.45, .60, tw), pat); c.h += mk * np.abs(np.sin((t * 26 + s * 1.2) * np.pi)) * .0022; gm = np.clip(pat, 0, 1) * m; c.mix(gold, gm); c.b = np.maximum(c.b, gm * .8); c.rough = c.rough * (1 - gm) + .34 * gm; c.h += gm * .0006; c.rgb[m & ~mk & (S_ > 8.55) & (fr < .5)] *= .2
        m = isp('shorts'); gold = (.62, .36, .085); hemd = c.a['edge']; bd = isp('band'); c.mix((.012, .010, .011), bd); c.h += bd * np.sin(s * 2 * np.pi * 4.5) * .0010; c.mix(gold, bd * smooth(.09, .07, np.abs(np.abs(s - .5) - .33)))
        hemd = hemd * (y < waist - .1); c.mix(gold, m * smooth(.4, .6, hemd)); c.rough -= m * smooth(.4, .6, hemd) * .05; side = m * smooth(.010, .008, np.abs(np.abs(np.arctan2(z - B.J['thigh_l'][0][2], ax) * .16) - .0)) * (y < waist - .06); c.mix((.012, .010, .011), side)
        for dx in (.012, -.012): c.mix(gold, m * smooth(.0022, .0014, np.abs(np.arctan2(z - B.J['thigh_l'][0][2], ax) * .16 - dx)) * (y < waist - .06))
        for sx in (1, -1):   # a feather on each leg
            im = np.zeros((300, 120), np.float32); cv2.ellipse(im, (60, 130), (34, 122), 0, 0, 360, 1., -1, cv2.LINE_AA); cv2.line(im, (60, 6), (60, 296), 0., 4, cv2.LINE_AA); [cv2.line(im, (60, 60 + i * 24), (60 + d * 40, 30 + i * 24), 0., 4, cv2.LINE_AA) for i in range(9) for d in (-1, 1)]; cv2.line(im, (60, 236), (60, 296), 1., 5, cv2.LINE_AA); c.mix(gold, c.decal(im, (sx * .095, B.J['thigh_l'][0][1] - .105, .12), (1, 0, 0), (sx * .12, 1, 0), .046, .2, .14) * m)
        m = isp('top'); c.h += m * np.sin(np.arctan2(x, z) * 200) * .00025; c.mix((.26, .012, .014), m * smooth(.3, .55, c.a['edge'])); 
    if who == 'cormac':
        m = isp('trousers'); c.h += m * np.sin((x + y) * 2 * np.pi / .0028) * .00012; c.rgb[m] *= (1 + .35 * (np.abs((ax * 160) % 1 - .5) < .05))[m, None]; stitch(m, (z - B.J['thigh_l'][0][2]) * 1., (.03, .03, .034))
        gold = np.array((.70, .42, .10)); m = is_('stole'); L_ = np.zeros(len(X)); ed = smooth(.075, .055, np.abs(np.abs(t - .5) - .415)); S_ = s * 11.5; bars = smooth(.14, .10, np.abs(S_ - 10.35)) + smooth(.05, .03, np.abs(S_ - 10.62)) + smooth(.05, .03, np.abs(S_ - 10.08)); fr = smooth(10.95, 11.0, S_) * (np.sin(t * 2 * np.pi * 24) > -.35)
        for k0, sz in ((4.0, .30), (6.6, .30), (9.0, .42)):   # crosses
            u_, v_ = (t - .5), (S_ - k0) * .78; L_ = np.maximum(L_, smooth(.012, 0, np.maximum(np.abs(u_) - .055 - .05 * np.clip(np.abs(v_) - .2, 0, 1), np.abs(v_) - sz)) ); L_ = np.maximum(L_, smooth(.012, 0, np.maximum(np.abs(v_ + sz * .28) - .055 - .05 * np.clip(np.abs(u_) - .15, 0, 1), np.abs(u_) - sz * .72))); rr = np.hypot(u_, v_ + sz * .28); L_ = np.maximum(L_, smooth(.022, .010, np.abs(rr - sz * .40)))
        vine = smooth(.030, .016, np.abs(np.abs(t - .5) - .325 - .035 * np.sin(S_ * 9))) ; gm = np.clip(np.maximum.reduce([ed, L_, bars, vine * .85, fr]), 0, 1) * m; thr = np.sin((s * 900 + t * 60)) * .5 + .5; c.mix(gold * .9, gm); c.rgb *= (1 - gm * thr * .35)[:, None]; c.h += gm * (.0011 + thr * .0002); c.rough = c.rough * (1 - gm) + .33 * gm; c.b = np.maximum(c.b, gm * .85); c.rgb[(m > 0) & (S_ > 10.95) & (fr < .5)] *= .25
        m = is_('sash'); c.h += m * np.sin(s * 2 * np.pi * 5) * .0012; m = is_('lining'); c.h += m * np.sin((t * 40 + s * 40)) * .0001; m = isp('coat'); stitch(m, (s - .955) * .8, (.03, .03, .036)); stitch(m, (np.abs(t - .5) - .485) * 1.2, (.03, .03, .036)); bt = m * smooth(.010, .008, np.hypot((np.abs(t - .5) - .465) * 1.2, ((s * 9) % 1 - .5) * .085)); c.mix((.085, .014, .15), bt); c.h += bt * .002; c.rough -= bt * .45; dust = smooth(.2, .8, fbm(X, 14, 4, 21)); c.mix((.06, .055, .05), dust * is_('cotton', 'wool') * .30)
    if who == 'anvil':
        m = is_('hull'); pt = smooth(.60, .70, fbm(X, 22, 5, 41) * .5 + .5 + .08 * fbm(X, 140, 3, 42)); pl0 = isp('plate_0', 'plate_0_in'); c.mix((.52, .50, .46), pl0 * smooth(.012, .0, np.abs(np.abs(t - .5) - .40) - .035)); im = text_img('MERCY', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 200, 10); iu, iv = np.clip(1 - (t - .20) / .60, 0, .999), np.clip((s - .34) / .36, 0, .999); ins = (t > .20) * (t < .80) * (s > .34) * (s < .70); tx = im[(iv * im.shape[0]).astype(int), (iu * im.shape[1]).astype(int)] * ins; c.mix((.62, .60, .55), pl0 * tx); hz = isp('plate_2', 'plate_2_in'); c.mix((.50, .30, .012), hz); c.mix((.012, .011, .010), hz * (np.sin((t * 11 + s * 2.2) * 2 * np.pi) > 0))
        rs_ = m * pt; c.mix(np.array((.085, .030, .014))[None] * (1 + .7 * fbm(X, 90, 4, 43))[:, None], rs_); c.h -= rs_ * (.0007 + .0005 * fbm(X, 240, 3, 44)); c.rough = c.rough * (1 - m * .6) + m * .6 * (.42 + .45 * pt); sc_ = m * smooth(.05, .02, np.abs(vnoise(X, 90, 45))) * smooth(.45, .7, vnoise(X, 30, 46)); ew = np.clip(m * smooth(.035, .0, np.minimum(np.minimum(s, 1 - s), np.minimum(t, 1 - t)) + .012 * fbm(X, 120, 3, 47)) + sc_ * .7, 0, 1); c.mix((.46, .44, .41), ew); c.b = np.maximum(c.b, ew * .95); c.rough = c.rough * (1 - ew) + .30 * ew
        m = isp('apron', 'apron_in'); c.mix((.095, .052, .026), m * .8); burn_ = smooth(.45, .1, 1 - s + .10 * fbm(X, 40, 4, 48)); c.mix((.016, .011, .008), m * burn_ * .85); stitch(m, (np.abs(t - .5) - .46) * .8, (.30, .22, .12)); c.h += m * fbm(X, 60, 4, 49) * .0016
        m = isp('trousers'); stitch(m, (z - B.J['thigh_l'][0][2]), (.30, .24, .15)); stitch(m * (z > 0), ax - .055, (.30, .24, .15)); gr = smooth(-.1, .6, fbm(X, 16, 5, 22)); c.mix((.022, .017, .012), m * gr * .8); c.mix((.17, .055, .018), m * smooth(.25, .7, fbm(X, 22, 4, 23)) * .45); c.mix((.20, .17, .12), m * smooth(.5, .8, c.a['edge']) * .8)
        kn = m * (z > 0) * smooth(.075, .068, np.maximum(np.abs(ax - B.J['calf_l'][0][0]), np.abs(y - B.J['calf_l'][0][1] - .01) * .8)); c.mix((.045, .028, .018), kn * .85); c.h += kn * .0015; c.rough -= kn * .25
        burn = cells(X, 34, 24); c.mix((.008, .006, .005), m * smooth(.16, .09, burn[:, 0]) * (burn[:, 2] > .8)); m = isp('belt'); d = np.abs((t * 34) % 1 - .5) * .9 / 34; riv = m * smooth(.30, .22, np.hypot(((t * 34) % 1 - .5), (np.abs(s - .5) - .27) * 9)); c.mix((.35, .33, .30), riv); c.b = np.maximum(c.b, riv); c.h += riv * .002; c.rough = c.rough * (1 - riv) + .35 * riv
    if who == 'blackout':
        cy = np.array([.03, .62, 1.]); co = isp('core'); ln_ = co * (smooth(.62, .66, s) + smooth(.30, .33, s) * smooth(.42, .39, s) * (np.abs(((t * 6) % 1) - .5) < .30)); em += np.clip(ln_, 0, 1)[:, None] * cy * 1.0; c.mix((.15, .35, .4), np.clip(ln_, 0, 1)); m = is_('scarf'); c.h += m * (np.sin((x + y) * 2 * np.pi / .0045) * np.sin((x - y) * 2 * np.pi / .0045) * .0003); tl_ = isp('scarf_0', 'scarf_0_in', 'scarf_1', 'scarf_1_in'); ge = tl_ * smooth(.018, .008, np.abs(np.abs(t - .5) - .462)); ge = np.maximum(ge, tl_ * smooth(.007, .003, np.abs(s - .975))); cir = tl_ * smooth(.010, .004, np.abs(np.abs(t - .5) - np.interp((s * 14) % 1, [0, .35, .5, .85, 1], [.12, .12, .28, .28, .12]))) * smooth(.45, .75, s); em += (ge * 1.15 + cir * .8)[:, None] * cy; c.mix((.15, .35, .4), np.clip(ge + cir, 0, 1)); m = isp('joggers'); a = np.arctan2(z - B.J['thigh_l'][0][2], ax - B.J['calf_l'][0][0] * .6); pan = m * smooth(.052, .050, np.maximum(np.abs(y - B.J['calf_l'][0][1] - .01) * .8, np.abs(ax - B.J['calf_l'][0][0]))) * (z > B.J['calf_l'][0][2]); c.mix((.05, .055, .062), pan * .8); c.h += pan * .001; ln = m * smooth(.0030, .0016, np.abs((z - B.J['thigh_l'][0][2]) + .014)) * (y < waist - .06); c.mix((.2, .3, .32), ln); em += ln[:, None] * cy * .35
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
    c.ao[:] = np.clip(1 + np.clip(fold, -.8, 0) * .62 * ~is_('carbon', 'mask', 'rubber', 'rubberglow', 'white', 'hull', 'stole'), .3, 1); c.rgb *= (1 + np.clip(fold, 0, 1) * .22 * is_('tech', 'shell', 'wool', 'canvas', 'cotton', 'satin', 'scarf'))[:, None]; fl = B.P[np.unique(B.Q)][:, 1].min(); mud = smooth(.16, .0, y - fl + fbm(X, 40, 3, 30) * .05) * (s < 0) + is_('rubber', 'rubberglow') * smooth(0, .6, fbm(X, 50, 3, 31)) * .6; c.mix((.055, .045, .034), mud * .6)
    c.save(f'{out}/{who}_gear', dict(m=N // 2))
    if em.any():
        from PIL import Image; Image.fromarray((np.clip(c.full(em), 0, 1) ** .5 * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(f'{out}/{who}_gear_e.webp', quality=85)
