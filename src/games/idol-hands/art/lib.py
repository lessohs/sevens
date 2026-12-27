# Helpers for building the kit: every model is a pile of parts, each part a small mesh with its own colours. All of it is
# in the game's own axes (x right, y up, -z forward, metres), so nothing needs turning round on the way out.
#
# Every corner of every mesh carries: its colour and how much it glows (`col`, four bytes), and `bake`, four bytes the
# game's paint shader reads: how open to the sky it is (ambient occlusion, traced here), how much of an edge it is, a
# random number per stone, and whether to use the place's own stone colours (255) or the colour given (0).
import json, math, random, struct
import bpy  # first: it brings bmesh and mathutils with it
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree


def hexc(h):
    h = h.lstrip('#')
    # sRGB in, linear out (the game treats vertex colours as linear).
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


class Part:
    def __init__(self, v, f, col=None, glow=0.0, edge=None, rand=None, slot=0.0, flat=False):
        self.v = np.asarray(v, float).reshape(-1, 3)
        self.f = [list(q) for q in f]
        n = len(self.v)
        self.col = np.tile(np.asarray(col if col is not None else [1, 1, 1], float), (n, 1)) if np.ndim(col) != 2 else np.asarray(col, float)
        self.glow = np.full(n, float(glow)) if np.ndim(glow) == 0 else np.asarray(glow, float)
        self.edge = np.zeros(n) if edge is None else np.asarray(edge, float)
        self.rand = np.full(n, random.random() if rand is None else rand)
        self.slot = np.full(n, float(slot))
        self.flat = flat
        self.nn = None  # normals set by hand (leaves)

    def move(self, x=0, y=0, z=0):
        self.v = self.v + [x, y, z]
        return self

    def turn(self, rx=0, ry=0, rz=0, about=(0, 0, 0)):
        m = np.array((Matrix.Rotation(ry, 3, 'Y') @ Matrix.Rotation(rx, 3, 'X') @ Matrix.Rotation(rz, 3, 'Z')))
        self.v = (self.v - about) @ m.T + about
        if self.nn is not None:
            self.nn = self.nn @ m.T
        return self

    def scale(self, x, y=None, z=None):
        self.v = self.v * [x, y if y is not None else x, z if z is not None else x]
        return self

    def paint(self, fn):
        """fn(x, y, z) -> colour, per corner."""
        self.col = np.array([fn(*p) for p in self.v], float)
        return self


def from_bm(bm, **k):
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    v = [tuple(p.co) for p in bm.verts]
    f = [[q.index for q in g.verts] for g in bm.faces]
    e = k.pop('edge', None)
    if e == 'inset':
        lay = bm.verts.layers.float.get('inner')
        e = [1 - p[lay] for p in bm.verts] if lay else None
    p = Part(v, f, edge=e, **k)
    bm.free()
    return p


def cut(bm, co, no):
    """Slices off everything past a plane and closes the wound."""
    g = bm.verts[:] + bm.edges[:] + bm.faces[:]
    r = bmesh.ops.bisect_plane(bm, geom=g, plane_co=co, plane_no=no, clear_outer=True, dist=1e-5)
    edges = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    if edges:
        bmesh.ops.edgeloop_fill(bm, edges=edges)


def stone(size, at=(0, 0, 0), chip=0.5, seed=None, bevel=0.045, inset=0.1, skip=('bottom',), jitter=0.03, col=None, slot=1.0, rot=0.0, segs=1):
    """A cut block of stone: slightly out of true, corners knocked off, edges worn."""
    R = random.Random(seed if seed is not None else random.random())
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    j = jitter
    for v in bm.verts:
        v.co = Vector((v.co.x * sx * (1 + R.uniform(-j, j)), v.co.y * sy * (1 + R.uniform(-j, j) * 0.6), v.co.z * sz * (1 + R.uniform(-j, j))))
    m = min(size)
    for c in range(4 if chip > 0.8 else 3):
        if R.random() > chip:
            continue
        # A corner or an edge, up top where it shows.
        d = Vector((R.choice((-1, 1)), R.choice((1, 1, 1, -1)), R.choice((-1, 1, 0, 0))))
        if R.random() < 0.3:
            d.x = 0
            d.z = d.z or 1
        corner = Vector((d.x * sx / 2, d.y * sy / 2, d.z * sz / 2))
        n = Vector((d.x * R.uniform(0.5, 1.4), d.y * R.uniform(0.5, 1.6), d.z * R.uniform(0.5, 1.4))).normalized()
        cut(bm, corner - n * R.uniform(0.12, 0.3) * m, n)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.012)
    b = min(bevel, m * 0.2)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=segs, profile=0.6, affect='EDGES', clamp_overlap=True)
    lay = bm.verts.layers.float.new('inner')
    big = [f for f in bm.faces if f.calc_area() > (b * 5) ** 2]
    if inset:
        old = set(bm.verts)
        bmesh.ops.inset_individual(bm, faces=big, thickness=min(inset, m * 0.22), depth=0, use_even_offset=True)
        for v in bm.verts:
            if v not in old:
                v[lay] = 1.0
    bm.normal_update()
    if 'bottom' in skip:
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -0.85], context='FACES')
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts[:], cent=(0, 0, 0), matrix=Matrix.Rotation(rot, 3, 'Y'))
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=at)
    return from_bm(bm, edge='inset', col=col, slot=slot, rand=R.random())


def box(col, size, at=(0, 0, 0), bevel=0.03, rot=(0, 0, 0), inset=0.0, glow=0.0, segs=2, slot=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts[:])
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=segs, profile=0.6, affect='EDGES', clamp_overlap=True)
    p = from_bm(bm, col=hexc(col) if isinstance(col, str) else col, glow=glow, slot=slot)
    p.edge[:] = 0.35
    return p.turn(*rot).move(*at)


def ball(col, size, at=(0, 0, 0), sub=3, rot=(0, 0, 0), glow=0.0, slot=0.0, rough=0.0, freq=1.0, seed=0.0, sharp=0.0):
    """A round thing; `rough` makes it a boulder."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=0.5)
    e = []
    for v in bm.verts:
        n = noise.fractal(v.co * 3 * freq + Vector((seed, seed * 1.7, 0)), 0.8, 2.1, 3) if rough else 0
        v.co *= 1 + rough * n
        e.append(max(0, min(1, 0.4 + n * 1.2)) if rough else 0.3)
    bmesh.ops.scale(bm, vec=size if hasattr(size, '__len__') else (size,) * 3, verts=bm.verts[:])
    p = from_bm(bm, col=hexc(col) if isinstance(col, str) else col, glow=glow, slot=slot)
    p.edge = np.array(e)
    return p.turn(*rot).move(*at)


def boulder(size, seed, cuts=9, sub=3, col=None, slot=1.0, at=(0, 0, 0), rough=0.16, bevel=0.05, tall=1.0, inset=0.16):
    """A rock hewn out of a ball by planes, like a sculptor would block it in."""
    R = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.12)
    for v in bm.verts:
        v.co *= 1 + rough * noise.noise(v.co * 1.3 + Vector((seed * 3.1, 0, seed)))
    for _ in range(cuts):
        a = R.uniform(0, math.tau)
        y = R.uniform(-0.25, 0.9)
        n = Vector((math.cos(a), y, math.sin(a))).normalized()
        cut(bm, n * R.uniform(0.62, 0.9), n)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(24), verts=bm.verts[:], edges=bm.edges[:])
    bmesh.ops.scale(bm, vec=size, verts=bm.verts[:])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=min(size) * 0.05)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel * min(size), segments=1, profile=0.6, affect='EDGES', clamp_overlap=True)
    lay = bm.verts.layers.float.new('inner')
    old = set(bm.verts)
    big = [f for f in bm.faces if f.calc_area() > (min(size) * 0.3) ** 2]
    if inset and big:
        bmesh.ops.inset_individual(bm, faces=big, thickness=inset * min(size) * 0.5, depth=0, use_even_offset=True)
        for v in bm.verts:
            if v not in old:
                v[lay] = 1.0
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=at)
    return from_bm(bm, edge='inset', col=col, slot=slot, rand=R.random())


def tube(path, radii, seg=10, col='#8a6a48', knob=0.0, freq=1.0, seed=0.0, ribs=0, rib=0.0, cap=True, slot=0.0, twist=0.0, squash=1.0, glow=0.0, steps=None):
    """A branch, root, horn or rope: rings along a path. `knob` makes it gnarled, `ribs` gives it bark ridges."""
    P = [Vector(p) for p in path]
    # Smooth the path (Catmull-Rom) to `steps` rings.
    n = steps or max(4, (len(P) - 1) * 4)
    pts, rad = [], []
    for i in range(n + 1):
        t = i / n * (len(P) - 1)
        k = min(int(t), len(P) - 2)
        u = t - k
        a, b, c, d = P[max(0, k - 1)], P[k], P[k + 1], P[min(len(P) - 1, k + 2)]
        pts.append(0.5 * ((2 * b) + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
        rad.append(radii[k] + (radii[k + 1] - radii[k]) * (u * u * (3 - 2 * u)))
    up = Vector((0, 1, 0)) if abs((pts[1] - pts[0]).normalized().y) < 0.9 else Vector((1, 0, 0))
    v, e = [], []
    side = None
    for i, p in enumerate(pts):
        d = (pts[min(n, i + 1)] - pts[max(0, i - 1)]).normalized()
        side = (up.cross(d) if side is None else side - d * side.dot(d)).normalized()
        o = d.cross(side)
        for k in range(seg):
            a = k / seg * math.tau + twist * i / n
            q = side * math.cos(a) + o * math.sin(a) * squash
            m = 1 + rib * math.cos(a * ribs) if ribs else 1
            nn = noise.noise((p + q * rad[i]) * freq + Vector((seed, 0, seed))) if knob else 0
            r = rad[i] * m * (1 + knob * nn)
            v.append(p + q * r)
            e.append(max(0, min(1, 0.35 + (0.6 * math.cos(a * ribs) if ribs else 0) + nn * 0.8)))
    f = []
    for i in range(n):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            f.append([a, b, b + seg, a + seg])
    if cap:
        for i, back in ((0, False), (n, True)):
            c = len(v)
            v.append(pts[i])
            e.append(0.2)
            ring = [i * seg + k for k in range(seg)]
            for k in range(seg):
                a, b = ring[k], ring[(k + 1) % seg]
                f.append([a, b, c] if back else [b, a, c])
    c = hexc(col) if isinstance(col, str) else col
    return Part(v, f, col=c, edge=e, slot=slot, glow=glow)


def lathe(prof, seg=20, col='#ffffff', slot=0.0, glow=0.0, smooth=True, wob=0.0, seed=0, under=False):
    """Spins a profile [(radius, y), ...] round the up axis. Faces point out of what it encloses (or down, for `under`)."""
    v, f = [], []
    for r, y in prof:
        for k in range(seg):
            a = k / seg * math.tau
            m = 1 + wob * noise.noise(Vector((math.cos(a) * 1.5 + seed, y, math.sin(a) * 1.5)))
            v.append((math.cos(a) * r * m, y, math.sin(a) * r * m))
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            f.append([a, a + seg, b + seg, b])
    if under or sum(((q[0] + p[0]) / 2) ** 2 * (q[1] - p[1]) for p, q in zip(prof, prof[1:])) < 0:
        f = [q[::-1] for q in f]
    p = Part(v, f, col=hexc(col) if isinstance(col, str) else col, slot=slot, glow=glow, flat=not smooth)
    p.edge[:] = 0.3
    return p


def melt(parts, voxel=0.06, faces=1500, smooth=4, col=None, slot=0.0):
    """Parts melted into one smooth skin, like clay (voxel remesh), then thinned to about `faces` triangles."""
    V, F, o = [], [], 0
    for p in parts:
        V += [tuple(x) for x in p.v]
        F += [[i + o for i in q] for q in p.f]
        o += len(p.v)
    me = bpy.data.meshes.new('melt')
    me.from_pydata(V, [], F)
    ob = bpy.data.objects.new('melt', me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('r', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    s = ob.modifiers.new('s', 'SMOOTH')
    s.factor, s.iterations = 0.5, smooth
    dg = bpy.context.evaluated_depsgraph_get()
    n = sum(max(0, len(q.vertices) - 2) for q in ob.evaluated_get(dg).data.polygons)
    if n > faces:
        d = ob.modifiers.new('d', 'DECIMATE')
        d.ratio = faces / n
    dg = bpy.context.evaluated_depsgraph_get()
    e = ob.evaluated_get(dg).data
    v = np.array([tuple(q.co) for q in e.vertices])
    f = [list(q.vertices) for q in e.polygons]
    bpy.data.objects.remove(ob)
    out = Part(v, f, slot=slot)
    # Colour comes from whichever part was nearest.
    if col is not None:
        out.col[:] = hexc(col) if isinstance(col, str) else col
    else:
        pv = np.concatenate([p.v for p in parts])
        pc = np.concatenate([p.col for p in parts])
        for i, q in enumerate(v):
            out.col[i] = pc[np.argmin(((pv - q) ** 2).sum(1))]
    out.edge = curve(out)
    return out


def curve(p):
    """How much each corner sticks out (0 in a crease, 1 on a ridge)."""
    n = normals(p)
    s = np.zeros(len(p.v))
    c = np.zeros(len(p.v))
    for q in p.f:
        for a, b in zip(q, q[1:] + q[:1]):
            d = p.v[b] - p.v[a]
            l = np.linalg.norm(d) or 1
            k = np.dot(n[b] - n[a], d / l)
            s[a] += k
            s[b] += k
            c[a] += 1
            c[b] += 1
    return np.clip(0.35 + s / np.maximum(c, 1) * 1.1, 0, 1)


def normals(p):
    n = np.zeros_like(p.v)
    for q in p.f:
        a = p.v[q[0]]
        t = np.zeros(3)
        for i in range(1, len(q) - 1):
            t += np.cross(p.v[q[i]] - a, p.v[q[i + 1]] - a)
        # Weighted by area, and then some: big flat faces keep their flatness and the worn edges do the rounding.
        t *= np.linalg.norm(t) ** 0.5
        n[q] += t
    l = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.maximum(l, 1e-9)


KIT = {}


def model(name, parts, occ=(), rays=40, reach=1.6, ground=False, ao=1.0, lift=0.02):
    """Finishes a model: shading normals, traced ambient occlusion (with `occ`, neighbours that only cast shade), kept by name."""
    parts = [p for p in parts if p is not None]
    # Sharp-edged parts get their own corners per face.
    ready = []
    for p in parts:
        if p.flat:
            v, f, src = [], [], []
            for q in p.f:
                f.append(list(range(len(v), len(v) + len(q))))
                v += [p.v[i] for i in q]
                src += q
            q = Part(v, f)
            q.col, q.glow, q.edge, q.rand, q.slot = p.col[src], p.glow[src], p.edge[src], p.rand[src], p.slot[src]
            ready.append(q)
        else:
            ready.append(p)
    N = np.concatenate([p.nn if p.nn is not None else normals(p) for p in ready])
    V = np.concatenate([p.v for p in ready])
    T, o = [], 0
    for p in ready:
        for q in p.f:
            for i in range(1, len(q) - 1):
                T.append((q[0] + o, q[i] + o, q[i + 1] + o))
        o += len(p.v)
    ov, of = [tuple(v) for v in V], [tuple(t) for t in T]
    for p in occ:
        b = len(ov)
        ov += [tuple(v) for v in p.v]
        of += [tuple(i + b for i in q) for q in p.f]
    if ground:
        b = len(ov)
        ov += [(-50, -0.01, -50), (50, -0.01, -50), (50, -0.01, 50), (-50, -0.01, 50)]
        of += [(b, b + 1, b + 2, b + 3)]
    tree = BVHTree.FromPolygons(ov, of)
    R = random.Random(9)
    dirs = []
    for i in range(rays):
        # Evenly over the half-sphere, weighted to straight out.
        u, w = (i + 0.5) / rays, i * 0.618034 % 1
        r = math.sqrt(u)
        dirs.append((r * math.cos(w * math.tau), r * math.sin(w * math.tau), math.sqrt(1 - u)))
    A = np.ones(len(V))
    for i in range(len(V)):
        n = Vector(N[i])
        t = n.orthogonal().normalized()
        b = n.cross(t)
        p = Vector(V[i]) + n * lift
        hit = 0.0
        for x, y, z in dirs:
            h = tree.ray_cast(p, t * x + b * y + n * z, reach)
            if h[3] is not None:
                hit += 1 - (h[3] / reach) * 0.6
        A[i] = 1 - ao * hit / rays
    cat = lambda k: np.concatenate([getattr(p, k) for p in ready])
    col = np.clip(cat('col'), 0, 1)
    KIT[name] = dict(
        v=V, n=N, t=np.array(T, int),
        c=np.concatenate([np.sqrt(col), np.clip(cat('glow'), 0, 1)[:, None]], 1),
        b=np.stack([np.clip(A, 0, 1), np.clip(cat('edge'), 0, 1), cat('rand'), cat('slot')], 1))
    print(f'{name:14s} {len(T):6d} tris  {len(V):6d} corners', flush=True)


def save(path):
    """One file: a JSON table of contents, then each model's bytes (positions squeezed to 16 bits, everything else to 8)."""
    toc, blob = {}, bytearray()
    for name, m in KIT.items():
        lo, hi = m['v'].min(0), m['v'].max(0)
        size = np.maximum(hi - lo, 1e-6)
        pos = np.round((m['v'] - lo) / size * 65535).astype('<u2')
        nor = np.round(np.clip(m['n'], -1, 1) * 127).astype('i1')
        nv = len(pos)
        wide = nv > 65535
        idx = m['t'].reshape(-1).astype('<u4' if wide else '<u2')
        while len(blob) % 4:
            blob.append(0)
        at = len(blob)
        blob += np.concatenate([pos, np.zeros((nv, 1), '<u2')], 1).astype('<u2').tobytes()
        blob += np.concatenate([nor, np.zeros((nv, 1), 'i1')], 1).astype('i1').tobytes()
        blob += np.round(m['c'] * 255).astype('u1').tobytes()
        blob += np.round(m['b'] * 255).astype('u1').tobytes()
        blob += idx.tobytes()
        toc[name] = dict(at=at, nv=nv, ni=len(idx), lo=[round(float(x), 5) for x in lo], size=[round(float(x), 5) for x in size], **({'wide': 1} if wide else {}))
    head = json.dumps(toc, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sI', b'KIT1', len(head)) + head + bytes(blob))
    print('saved', path, (len(head) + len(blob)) // 1024, 'KB')
