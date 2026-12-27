# Everything that isn't the path: trees, rocks, ruins and mushrooms for the five places, the camp, the relics and the hats.
from lib import *
import math, random
import numpy as np

TAU = math.tau
STONE, GOLD, LEAF, OWN = 1.0, 0.5, 0.25, 0.0


def main():
    import __main__ as m
    return m


def merge_at(parts, x=0, y=0, z=0, s=1.0, ry=0.0):
    out = []
    for p in parts:
        q = Part(p.v.copy(), p.f, slot=0)
        q.col, q.glow, q.edge, q.rand, q.slot, q.flat = p.col.copy(), p.glow, p.edge, p.rand.copy(), p.slot, p.flat
        q.nn = None if p.nn is None else p.nn.copy()
        q.scale(s).turn(ry=ry).move(x, y, z)
        out.append(q)
    return out


def trees():
    B = main()
    bark, clump, leaflet = B.bark, B.clump, B.leaflet
    # A giant of the jungle: it comes up out of the mist, so only its top half is ever seen.
    for i in range(2):
        R = random.Random(i + 3)
        lean = 1.4 if i else -0.9
        p = [bark([(0, -26, 0), (0.2, -14, 0), (lean * 0.3, -4, 0.3), (lean * 0.7, 4, 0), (lean, 10, -0.2)], [3.0, 1.9, 1.45, 1.15, 0.8], i, 12, '#7a5838', 26, 0.3, 5)]
        tips = []
        for k in range(5):
            a = k / 5 * TAU + R.uniform(-0.3, 0.3)
            y = R.uniform(5.5, 9.5)
            L = R.uniform(3.2, 5)
            x0 = lean * (0.5 + y / 20)
            e = (x0 + math.cos(a) * L, y + R.uniform(1.6, 3.2), math.sin(a) * L)
            p.append(bark([(x0, y, 0), (x0 + math.cos(a) * L * 0.5, y + 0.8, math.sin(a) * L * 0.5), e], [0.55, 0.36, 0.2], k + i * 7, 7, '#7a5838', 6, 0.25, 0))
            tips.append(e)
        # Vines wound round it.
        for k in range(2):
            p.append(tube([(math.cos(a) * 1.75 + lean * 0.35, -9 + t * 1.6, math.sin(a) * 1.75) for t, a in ((j, k * 3 + j * 0.8) for j in range(9))], [0.13] * 9, 5, '#5f7a35', knob=0.3, freq=2, steps=26))
        model(f'giant{i}', p, reach=2.5, rays=24)
        q = []
        for k, (x, y, z) in enumerate(tips + [(lean, 11.6, 0)]):
            r = R.uniform(2.1, 2.9) if k < 5 else 3.1
            q += merge_at(clump(54, r, 1.7, 0.95, k + i * 9, core=0.78), x, y, z)
        model(f'giant{i}_top', q, reach=2.0, rays=20)
    # A smaller tree with a round head, for island tops and corners.
    p = [bark([(0, -0.6, 0), (0.1, 1.0, 0), (-0.15, 2.4, 0.1), (0.1, 3.4, 0)], [0.42, 0.28, 0.23, 0.16], 1, 9, '#7a5838', 9, 0.3, 4)]
    for a in (0.4, 2.4, 4.4):
        p.append(bark([(0, 2.4, 0), (math.cos(a) * 0.7, 3.0, math.sin(a) * 0.7), (math.cos(a) * 1.1, 3.5, math.sin(a) * 1.1)], [0.15, 0.1, 0.06], a, 6, '#7a5838', 4, 0.2, 0))
    model('tree', p, ground=True)
    model('tree_top', merge_at(clump(46, 1.5, 0.95, 0.52, 3), 0, 4.2, 0) + merge_at(clump(30, 1.05, 0.85, 0.46, 4), 1.15, 3.6, 0.4) + merge_at(clump(30, 1.0, 0.85, 0.46, 5), -1.05, 3.7, -0.5), reach=1.4, rays=24)
    # Palm.
    p = [tube([(0, -1, 0), (0.25, 1.6, 0), (0.9, 3.8, 0), (1.9, 5.7, 0)], [0.34, 0.24, 0.2, 0.17], 9, '#a07a4e', ribs=0, knob=0.12, freq=3, steps=16)]
    p[0].v += np.random.RandomState(1).uniform(-0.02, 0.02, p[0].v.shape)
    for a in (0.3, 2.3, 4.4):
        p.append(ball('#6b4a26', (0.3, 0.34, 0.3), (1.9 + math.cos(a) * 0.24, 5.55, math.sin(a) * 0.24), 2))
    model('palm', p, ground=True)
    V, F, E, N, o = [], [], [], [], 0
    R = random.Random(2)
    for k in range(11):
        a = k / 11 * TAU + R.uniform(-0.15, 0.15)
        L = R.uniform(2.6, 3.3)
        rise = R.uniform(0.5, 1.2)
        d = Vector((math.cos(a), 0, math.sin(a)))
        s = Vector((-d.z, 0, d.x))
        spine = lambda t: Vector((1.9, 5.7, 0)) + d * L * t * (1 - 0.12 * t) + Vector((0, rise * t * 1.6 - (rise + 1.7) * t * t, 0))
        for j in range(11):
            t = 0.12 + j / 11 * 0.88
            w = 0.95 * math.sin(math.pi * min(1, t * 0.86 + 0.14)) + 0.12
            c, c2 = spine(t), spine(min(1.0, t + 0.085))
            for q in (-1, 1):
                tip = c + s * q * w + d * 0.42 * w - Vector((0, 0.32 * w, 0))
                v = [c, c2, tip]
                n = (Vector((0, 1, 0)) + s * q * 0.35 + d * 0.2).normalized()
                for u, h in zip(v, (0.2, 0.3, 0.85)):
                    V.append(tuple(u)); N.append(tuple(n)); E.append(h)
                F.append([o, o + 1, o + 2] if q > 0 else [o, o + 2, o + 1])
                o += 3
    q = Part(V, F, slot=LEAF, edge=E, rand=0.4)
    q.nn = np.array(N)
    model('palm_top', [q], reach=0.6, rays=16)

    # Ground plants.
    def fronds(n, L, W, seed, rise=0.7, segs=5):
        R = random.Random(seed)
        V, F, E, N, o = [], [], [], [], 0
        for k in range(n):
            a = k / n * TAU + R.uniform(-0.25, 0.25)
            l = L * R.uniform(0.75, 1.15)
            h = rise * R.uniform(0.7, 1.3)
            d = Vector((math.cos(a), 0, math.sin(a)))
            s = Vector((-d.z, 0, d.x))
            for j in range(segs + 1):
                t = j / segs
                c = d * l * t + Vector((0, h * 2.4 * t - h * 2.6 * t * t, 0))
                w = W * math.sin(math.pi * (0.12 + t * 0.86))
                for q, u in ((-1, 0.6), (0, 0.25), (1, 0.6)):
                    V.append(tuple(c + s * q * w + Vector((0, 0.18 * w if q else 0, 0))))
                    N.append(tuple((Vector((0, 1, 0)) + d * 0.35 * t + s * q * 0.3).normalized()))
                    E.append(u * (0.3 + 0.9 * t))
            for j in range(segs):
                b = o + j * 3
                F += [[b, b + 3, b + 4, b + 1], [b + 1, b + 4, b + 5, b + 2]]
            o += (segs + 1) * 3
        p = Part(V, F, slot=LEAF, edge=E, rand=R.random())
        p.f = [q[::-1] for q in p.f]
        p.nn = np.array(N)
        return p
    model('fern', [fronds(9, 1.1, 0.17, 1, 0.55), fronds(5, 0.7, 0.13, 2, 0.75)], ground=True, rays=20)
    model('bush', merge_at(clump(38, 0.75, 0.62, 0.36, 8, lo=-0.1), 0, 0.35, 0) + merge_at(clump(24, 0.5, 0.5, 0.3, 9, lo=-0.1), 0.75, 0.2, 0.2), ground=True, rays=20)
    R = random.Random(3)
    V, F, E, N, o = [], [], [], [], 0
    for k in range(16):
        a, r = R.uniform(0, TAU), R.uniform(0, 0.26)
        x, z, h = math.cos(a) * r, math.sin(a) * r, R.uniform(0.28, 0.62)
        b = R.uniform(0, TAU)
        lx, lz = math.cos(a) * h * 0.45, math.sin(a) * h * 0.45
        w = 0.045
        for u, e in (((x - math.cos(b) * w, -0.03, z - math.sin(b) * w), 0.05), ((x + math.cos(b) * w, -0.03, z + math.sin(b) * w), 0.05), ((x + lx * 0.4 + math.cos(b) * w * 0.8, h * 0.6, z + lz * 0.4 + math.sin(b) * w * 0.8), 0.5), ((x + lx * 0.4 - math.cos(b) * w * 0.8, h * 0.6, z + lz * 0.4 - math.sin(b) * w * 0.8), 0.5), ((x + lx, h, z + lz), 1.0)):
            V.append(u); E.append(e); N.append((0, 1, 0))
        F += [[o, o + 1, o + 2, o + 3], [o + 3, o + 2, o + 4]]
        o += 5
    g = Part(V, F, slot=LEAF, edge=E, rand=0.6)
    g.nn = np.array(N, float)
    model('grass', [g], rays=8)
    # Vines hanging off the edges.
    for i in range(2):
        R = random.Random(40 + i)
        L = 5.5 + i * 2.5
        pts = [(0, 0.12, 0.25), (0, 0.05, -0.12)] + [(math.sin(j * 1.3 + i) * 0.14, -L * j / 6, -0.2 + math.cos(j) * 0.06) for j in range(1, 7)]
        p = [tube(pts, [0.05] * 7 + [0.02], 5, '#5d7436', steps=16)]
        V, F, E, N, o = [], [], [], [], 0
        for j in range(int(L * 5)):
            t = j / (L * 5)
            y = -L * t
            a = R.uniform(-1.6, 1.6)
            v, f = leaflet(0.42 * R.uniform(0.7, 1.3), 0.32, 0.4)
            m = Matrix.Rotation(-a, 3, 'Y') @ Matrix.Rotation(-0.75, 3, 'X')
            for w in v:
                q = m @ Vector(w) + Vector((math.sin(t * 7.8 + i) * 0.12, y, -0.22))
                V.append(tuple(q)); N.append((-math.sin(a) * 0.6, 0.6, -math.cos(a) * 0.7)); E.append(min(1, 0.25 + abs(w[2]) * 1.5))
            F += [[q + o for q in u] for u in f]
            o += len(v)
        q = Part(V, F, slot=LEAF, edge=E, rand=0.3)
        q.nn = np.array(N)
        model(f'vine{i}', p + [q], reach=0.5, rays=14)

    # The Murk: dead, knotted trees with moss hanging off them.
    for i in range(2):
        R = random.Random(60 + i)
        col = '#6b5a5e'
        p = [bark([(0, -14, 0), (0.5, -7, 0.3), (-0.4, -1.5, -0.2), (0.7, 3.5, 0.2), (0.1, 7, 0)], [1.5, 1.0, 0.85, 0.6, 0.38], 60 + i, 10, col, 20, 0.45, 4)]
        ends = []
        for k in range(6):
            a = k * 1.15 + i
            y = R.uniform(3, 6.8)
            L = R.uniform(2.4, 4.4)
            b = [(0.4, y, 0.1), (0.4 + math.cos(a) * L * 0.4, y + 1.0, math.sin(a) * L * 0.4), (0.4 + math.cos(a + 0.3) * L * 0.8, y + 0.9, math.sin(a + 0.3) * L * 0.8), (0.4 + math.cos(a + 0.15) * L, y + 2.1, math.sin(a + 0.15) * L)]
            p.append(bark(b, [0.34, 0.2, 0.13, 0.04], k + 70, 7, col, 9, 0.4, 0))
            ends += b[1:3]
        for k in range(6):
            a = k / 6 * TAU
            p.append(bark([(0.1, -5.5, 0), (math.cos(a) * 1.6, -6.4, math.sin(a) * 1.6), (math.cos(a) * 2.9, -9.5, math.sin(a) * 2.9)], [0.5, 0.36, 0.2], k + 80, 7, col, 6, 0.3, 0))
        for x, y, z in ends:
            for _ in range(2):
                L = R.uniform(1.0, 2.6)
                dx, dz = R.uniform(-0.3, 0.3), R.uniform(-0.3, 0.3)
                s = Part([(x + dx - 0.16, y, z + dz), (x + dx + 0.16, y, z + dz + 0.06), (x + dx + 0.11, y - L * 0.6, z + dz + 0.1), (x + dx - 0.09, y - L * 0.65, z + dz - 0.03), (x + dx + 0.02, y - L, z + dz)], [(0, 1, 2, 3), (3, 2, 4)], slot=LEAF, edge=[0.1, 0.1, 0.4, 0.4, 0.8], rand=0.8)
                p.append(s)
        model(f'gnarl{i}', p, reach=2, rays=24)

    def cap_mushroom(h, r, col, spots, seed, glow=0.55):
        R = random.Random(seed)
        lean = R.uniform(-0.15, 0.15) * h
        p = [tube([(0, -0.5, 0), (lean * 0.2, h * 0.4, 0), (lean, h, 0)], [r * 0.26, r * 0.17, r * 0.2], 10, '#e9dcc4', knob=0.15, freq=1.2 / r, steps=8)]
        cap = lathe([(0.001, r * 0.62), (r * 0.35, r * 0.58), (r * 0.7, r * 0.38), (r * 0.94, r * 0.08), (r, -r * 0.1), (r * 0.93, -r * 0.16)], 22, col, wob=0.12, seed=seed)
        under = lathe([(r * 0.93, -r * 0.16), (r * 0.6, -r * 0.02), (r * 0.2, r * 0.04)], 22, '#7ff0e0', under=True, glow=glow, wob=0.12, seed=seed)
        p += [cap.move(lean, h, 0), under.move(lean, h, 0)]
        for k in range(spots):
            a, q = R.uniform(0, TAU), R.uniform(0.15, 0.78)
            y = r * (0.62 - 0.55 * q ** 2.2)
            p.append(ball('#fff3d8', (r * 0.2 * R.uniform(0.6, 1.2),) * 1 * 3 if False else (r * 0.22, r * 0.1, r * 0.22), (lean + math.cos(a) * r * q, h + y - r * 0.01, math.sin(a) * r * q), 2, glow=0.05))
        return p
    model('shroom_big', cap_mushroom(5.2, 2.7, '#c2455e', 11, 1), ground=False, reach=2.0)
    model('shroom_mid', cap_mushroom(2.3, 1.15, '#d9743f', 8, 2), ground=True)
    model('shroom_small', cap_mushroom(0.62, 0.34, '#c2455e', 5, 3) + merge_at(cap_mushroom(0.42, 0.26, '#d9743f', 4, 4), 0.42, 0, 0.18) + merge_at(cap_mushroom(0.3, 0.19, '#c2455e', 3, 5), -0.32, 0, 0.26), ground=True)
    p = []
    R = random.Random(9)
    for k in range(9):
        x, z, h = R.uniform(-0.6, 0.6), R.uniform(-0.6, 0.6), R.uniform(1.4, 2.7)
        t = R.uniform(-0.3, 0.3)
        p.append(tube([(x, -1.5, z), (x + t * 0.4, h * 0.5, z), (x + t, h, z)], [0.045, 0.04, 0.02], 5, '#6f8050', steps=4))
        if k % 2:
            p.append(tube([(x + t * 0.86, h * 0.86, z), (x + t * 1.02, h * 1.06, z)], [0.09, 0.085], 7, '#7a4a2a', steps=3))
    model('reeds', p, rays=12)
    # A crooked post with a lantern on it.
    p = [tube([(0, -0.8, 0), (0.08, 1.2, 0), (-0.05, 2.5, 0), (0.35, 3.0, 0), (0.85, 2.95, 0)], [0.11, 0.09, 0.08, 0.065, 0.05], 7, '#6a4c30', knob=0.25, freq=2, steps=14)]
    p += [box('#5a3b22', (0.4, 0.06, 0.4), (0.85, 2.62, 0), 0.02), box('#5a3b22', (0.34, 0.05, 0.34), (0.85, 2.08, 0), 0.02), tube([(0.85, 2.95, 0), (0.85, 2.62, 0)], [0.018, 0.018], 4, '#3a2a1a', steps=2), box('#ffc765', (0.27, 0.46, 0.27), (0.85, 2.35, 0), 0.05, glow=1.0)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.append(box('#5a3b22', (0.045, 0.54, 0.045), (0.85 + sx * 0.15, 2.35, sz * 0.15), 0.01))
    model('lantern', p, ground=True)

    # The Shivers: pines heavy with snow (the snow is the paint shader's: anything facing up gets some).
    for i in range(2):
        R = random.Random(30 + i)
        H = 8.5 + i * 2.5
        p = [tube([(0, -12, 0), (0, -2, 0), (0, H * 0.5, 0), (0, H, 0)], [0.75, 0.5, 0.3, 0.05], 8, '#5e4433', knob=0.2, freq=1, steps=10)]
        n = 7 + i
        for k in range(n):
            t = k / (n - 1)
            r = (2.7 + i * 0.4) * (1 - t) ** 0.85 + 0.28
            y = 0.6 + t * (H - 1.0)
            m = 13
            V, F, E, o = [], [], [], 0
            tilt = R.uniform(-0.05, 0.05)
            for j in range(m):
                a = (j + R.uniform(-0.2, 0.2)) / m * TAU
                w = TAU / m * 0.62
                l = r * R.uniform(0.86, 1.14)
                for (q, u, h, e) in ((0, 0.0, 1.35, 0.1), (-w, 0.55, 0.62, 0.35), (w, 0.55, 0.62, 0.35), (0, 0.62, 0.86, 0.5), (0, 1.0, -0.12, 0.9), (-w * 0.55, 0.84, 0.1, 0.8), (w * 0.55, 0.84, 0.1, 0.8)):
                    V.append((math.cos(a + q) * l * u, y + h * (0.5 + r * 0.36) + math.cos(a) * tilt * r, math.sin(a + q) * l * u))
                    E.append(e)
                F += [[o + z for z in q] for q in ((0, 1, 3), (0, 3, 2), (1, 5, 3), (2, 3, 6), (5, 4, 3), (3, 4, 6))]
                o += 7
            q = Part(V, [f[::-1] for f in F], slot=LEAF, edge=E, rand=R.random())
            nn = normals(q)
            c = q.v - [0, y - 0.5, 0]
            c /= np.linalg.norm(c, axis=1, keepdims=True) + 1e-6
            nn = nn * np.sign(nn[:, 1:2] + 1e-6) * 0.6 + c * 0.7
            q.nn = nn / np.linalg.norm(nn, axis=1, keepdims=True)
            p.append(q)
        model(f'pine{i}', p, reach=1.6, rays=24)
    # Flags on a rope, eight metres of them.
    p = [tube([(-4, 0, 0), (-2, -0.55, 0), (0, -0.75, 0), (2, -0.55, 0), (4, 0, 0)], [0.025] * 5, 4, '#e8dcc0', steps=14)]
    for k in range(11):
        x = -3.6 + k * 0.72
        y = -0.75 * (1 - (x / 4) ** 2) - 0.02
        c = ['#e5533d', '#f2b134', '#3fa7a0', '#f3ead3', '#5a7fd6'][k % 5]
        f = Part([(x - 0.24, y, 0), (x + 0.24, y, 0), (x + 0.22, y - 0.52, 0.05), (x - 0.22, y - 0.52, 0.07)], [(0, 1, 2, 3)], col=hexc(c), edge=[0.2, 0.2, 1, 1])
        p.append(f)
    model('flags', p, rays=8)


def rocks():
    B = main()
    for i in range(3):
        s = (1.0, 0.8, 0.9)
        model(f'rock{i}', [boulder((1.1 * s[i], 0.85, 1.0), 10 + i, 9, at=(0, 0.25, 0))] + ([boulder((0.5, 0.4, 0.5), 20 + i, 7, at=(0.95, 0.1, 0.35))] if i else []), ground=True)
    # Great pillars of rock standing in the mist, tops level with the path.
    for i in range(3):
        R = random.Random(70 + i)
        p, y = [], -34.0
        r = 5.4 + i * 0.6
        while y < -1:
            h = R.uniform(4.5, 7.5)
            k = 1 + 0.22 * math.sin(y * 0.2 + i)
            top = y + h * 0.5
            p.append(boulder((r * k * R.uniform(0.86, 1.1), h * 0.72, r * k * R.uniform(0.86, 1.1)), R.randrange(999), 13, at=(R.uniform(-0.9, 0.9), top, R.uniform(-0.9, 0.9)), bevel=0.035, inset=0.1))
            y += h * 0.82
        # Flat enough on top to grow things.
        m = max(q.v[:, 1].max() for q in p)
        for q in p:
            q.move(0, -m, 0)
            q.v[:, 1] = np.where(q.v[:, 1] > -0.9, -0.9 + (q.v[:, 1] + 0.9) * 0.35, q.v[:, 1])
        for k in range(4):
            a = R.uniform(0, TAU)
            p.append(boulder((R.uniform(1.0, 2.0), R.uniform(0.8, 1.6), R.uniform(1.0, 2.0)), R.randrange(999), 8, at=(math.cos(a) * r * 0.62, -0.8, math.sin(a) * r * 0.62)))
        model(f'spire{i}', p, reach=3.0, rays=32)
    # Jagged black teeth, and columns like organ pipes, for the Oven.
    for i in range(2):
        R = random.Random(50 + i)
        p = []
        for k in range(5 + i * 2):
            a, d = k * 2.4, R.uniform(0, 2.6)
            h = R.uniform(5, 13) * (1 - d * 0.16)
            q = lathe([(R.uniform(1.0, 1.5), -16), (R.uniform(0.9, 1.3), 0), (R.uniform(0.6, 0.8), h * 0.55), (0.06, h)], 5, '#ffffff', slot=STONE, smooth=False, wob=0.3, seed=k)
            q.rand[:] = R.random()
            q.edge[:] = [0.9 if j // 5 in (1, 2) else 0.4 for j in range(len(q.v))]
            p.append(q.turn(rx=R.uniform(-0.14, 0.14), rz=R.uniform(-0.14, 0.14)).move(math.cos(a) * d, -3, math.sin(a) * d))
        model(f'fang{i}', p, reach=2.5)
    p = []
    R = random.Random(12)
    for q in range(-3, 4):
        for r in range(-3, 4):
            if abs(q + r) > 3:
                continue
            x, z = (q + r / 2) * 1.14, r * 0.99
            h = 1.2 + R.uniform(-1.6, 1.4) - (x * x + z * z) * 0.22
            c = lathe([(0.5, -22), (0.56, h - 0.1), (0.48, h), (0.001, h)], 6, '#ffffff', slot=STONE, smooth=False)
            c.rand[:] = R.random()
            c.edge[:] = [0.9 if 5 < j < 18 else 0.15 for j in range(len(c.v))]
            p.append(c.move(x, 0, z))
    model('basalt', p, reach=2.0)
    # Ice, sharp and see-through looking.
    p = []
    R = random.Random(4)
    for k in range(8):
        a, d = k * 2.4, R.uniform(0.1, 0.9)
        h = R.uniform(0.9, 2.8) * (1.15 - d * 0.6)
        w = R.uniform(0.16, 0.34)
        c = lathe([(w * 0.8, -0.5), (w, h * 0.7), (0.02, h)], 6, '#a9e4f5', smooth=False, glow=0.1)
        c.edge[:] = [0.15] * 6 + [0.9] * 6 + [1.0] * 6
        p.append(c.turn(rx=math.sin(a) * 0.42 * d, rz=-math.cos(a) * 0.42 * d).move(math.cos(a) * d * 0.8, 0, math.sin(a) * d * 0.8))
    model('ice', p, ground=True)
    # An island in the sky.
    for i in range(2):
        R = random.Random(90 + i)
        r = 5.0 + i * 1.6
        p = [boulder((r, 2.0, r * 0.94), 91 + i, 10, at=(0, -1.6, 0), bevel=0.05)]
        y, q = -2.6, r * 0.84
        while q > 0.7:
            h = R.uniform(1.6, 2.6)
            p.append(boulder((q, h, q * 0.94), R.randrange(999), 10, at=(R.uniform(-0.5, 0.5), y - h * 0.4, R.uniform(-0.5, 0.5)), bevel=0.05))
            y -= h * 0.95
            q *= R.uniform(0.62, 0.76)
        for s in p[:1]:
            s.v[:, 1] = np.where(s.v[:, 1] > -0.35, -0.35 + (s.v[:, 1] + 0.35) * 0.18, s.v[:, 1])
        model(f'island{i}', p, reach=2.5)
    # Clouds you could sit on.
    for i in range(2):
        R = random.Random(33 + i)
        b = [ball('#ffffff', (R.uniform(2.2, 4.0), R.uniform(1.7, 2.7), R.uniform(2.0, 3.0)), ((k - 3) * 1.15 + R.uniform(-0.3, 0.3), R.uniform(-0.1, 0.8) * (1 - abs(k - 3) / 4), R.uniform(-0.8, 0.8)), 3) for k in range(7)]
        q = melt(b, 0.16, 900, 6, col='#ffffff')
        q.glow[:] = 0.16
        model(f'cloud{i}', [q], reach=2.4)


def ruins():
    B = main()
    stone_ = lambda s, at, seed, **k: stone(s, at, 0.55, seed, skip=(), **k)
    # A stepped temple, for the start and the skyline.
    p, y = [], 0
    for k in range(7):
        w = 26 - k * 3.4
        h = 2.6
        n = max(3, int(w / 3.2))
        for i in range(n):
            x = -w / 2 + w / n * (i + 0.5)
            for z in (-w / 2, w / 2):
                p.append(stone((w / n - 0.12, h - 0.1, 2.6), (x, y + h / 2, z + (1.3 if z < 0 else -1.3)), 0.3, k * 100 + i + int(z), bevel=0.14, inset=0))
                if 0 < i < n - 1:
                    p.append(stone((2.6, h - 0.1, w / n - 0.12), (z + (1.3 if z < 0 else -1.3), y + h / 2, x), 0.3, k * 100 + i + 50 + int(z), bevel=0.14, inset=0))
        p.append(box('#ffffff', (w - 1.5, h, w - 1.5), (0, y + h / 2 - 0.06, 0), 0.1, slot=STONE, segs=1))
        y += h
    p += [stone((6.5, 4.6, 6.5), (0, y + 2.2, 0), 0.4, 5, bevel=0.2, inset=0.4), stone((8, 1.0, 8), (0, y + 4.9, 0), 0.5, 6, bevel=0.2, inset=0.3), box('#120806', (2.2, 3.0, 0.3), (0, y + 1.5, -3.2), 0.05)]
    for i in range(18):
        p.append(stone((4.2, 0.5, 1.1), (0, i * 1.01 + 0.2, -13.9 + i * 0.66), 0.1, i, bevel=0.06, inset=0))
    for s in (-1, 1):
        for i in range(9):
            p.append(stone((0.9, 1.3, 1.9), (s * 2.6, i * 2.02 + 0.8, -14.0 + i * 1.32), 0.2, i + 50, bevel=0.1, inset=0))
    model('temple', p, reach=5, rays=24)
    # A great mossy head, mouth open.
    q = [z.scale(3.4) for z in B.face(1.0, 0.42, eyes=0.0, seed=12)]
    model('bighead', q + [stone((6.4, 1.6, 4.6), (0, 6.2, 0), 0.7, 13, bevel=0.2, inset=0.3, skip=()), stone((4.6, 1.4, 3.6), (0, 7.4, 0.2), 0.7, 14, bevel=0.2, inset=0.3, skip=())], reach=3)
    # Broken pillars and a brazier.
    for i, h in enumerate((5.5, 3.4)):
        p, y = [stone((1.5, 0.5, 1.5), (0, 0.15, 0), 0.6, 20, skip=())], 0.4
        k = 0
        while y < h:
            d = lathe([(0.42, 0), (0.5, 0.04), (0.52, 0.1), (0.5, 0.92), (0.48, 0.99), (0.4, 1.02), (0.001, 1.02)], 14, '#ffffff', slot=STONE)
            d.edge[:] = [0.9 if (j // 14) in (1, 5) else 0.3 + 0.25 * (j % 2) for j in range(len(d.v))]
            d.rand[:] = random.Random(k).random()
            p.append(d.turn(rz=0.02 * (-1) ** k, ry=k).move(0.03 * (k % 2), y, 0))
            y += 1.03
            k += 1
        if i == 0:
            p += [box('#ffffff', (1.2, 0.14, 1.2), (0, y + 0.05, 0), 0.05, slot=GOLD), stone((1.45, 0.45, 1.45), (0, y + 0.32, 0), 0.6, 21, skip=())]
        else:
            p.append(stone((0.7, 0.5, 0.8), (0.12, y + 0.1, 0), 1, 22, skip=()))
        model(f'pillar{i}', p, ground=True)
    p = [stone((0.8, 0.4, 0.8), (0, 0.1, 0), 0.5, 30, skip=()), stone((0.5, 0.9, 0.5), (0, 0.7, 0), 0.4, 31, skip=()), lathe([(0.2, 1.1), (0.5, 1.3), (0.56, 1.52), (0.5, 1.54), (0.42, 1.36), (0.001, 1.32)], 14, '#ffffff', slot=GOLD), ball('#ff8a2a', (0.7, 0.2, 0.7), (0, 1.44, 0), 2, glow=1.0, rough=0.3)]
    model('brazier', p, ground=True)
    # A tumbledown archway to run under.
    p = []
    for s in (-1, 1):
        for k in range(5):
            p.append(stone((1.3, 1.02, 1.4), (s * 4.5, 0.4 + k * 1.05, 0), 0.6, 40 + k + s * 7, skip=()))
    for k in range(9):
        a = (k + 0.5) / 9 * math.pi
        if k == 6:
            continue
        p.append(stone((1.1, 1.1, 1.5), (0, 0, 0), 0.6, 60 + k, skip=()).turn(rz=a - math.pi / 2).move(math.cos(a) * 4.5, 5.0 + math.sin(a) * 2.6, 0))
    model('archway', p, ground=True)


def camp():
    B = main()
    W, W2 = '#b98a4e', '#8b5a2e'
    # Two flaps, poles, a groundsheet and a sleeping bag sticking out.
    V, F = [], []
    p = []
    for s in (-1, 1):
        n = 6
        v, f, e = [], [], []
        for i in range(n + 1):
            for j in range(n + 1):
                u, w = i / n, j / n
                sag = 0.16 * math.sin(u * math.pi) * math.sin(w * math.pi)
                v.append((s * (0.04 + u * 1.35 - sag * 0.3), 1.75 * (1 - u) - sag + 0.02, -1.5 + w * 3.0))
                e.append(0.2 + 0.6 * (abs(w - 0.5) > 0.45))
        for i in range(n):
            for j in range(n):
                a = i * (n + 1) + j
                q = [a, a + 1, a + n + 2, a + n + 1]
                f.append(q if s > 0 else q[::-1])
        p.append(Part(v, f, col=hexc('#e2683c' if s > 0 else '#d85a30'), edge=e))
        p.append(tube([(s * 0.55, 1.05, -1.62), (0, 1.86, -1.5), (-s * 0.1, 2.0, -1.5)], [0.035] * 3, 5, W2, steps=3))
        p.append(tube([(s * 1.42, 0, -1.55), (0, 1.86, -1.5)], [0.035] * 2, 5, W2, steps=2))
        p.append(tube([(s * 1.42, 0, 1.55), (0, 1.86, 1.5)], [0.035] * 2, 5, W2, steps=2))
    p += [box('#3f7f86', (2.5, 0.06, 3.0), (0, 0.03, 0), 0.02), box('#f2c14e', (0.8, 0.22, 2.0), (0.35, 0.16, -0.7), 0.1, segs=3), box('#fff1d8', (0.6, 0.18, 0.34), (0.35, 0.22, -1.5), 0.08, segs=3)]
    model('tent', p, ground=True)
    R = random.Random(1)
    p = []
    for k in range(9):
        a = k / 9 * TAU
        p.append(boulder((0.19, 0.14, 0.16), k, 6, at=(math.cos(a) * 0.62, 0.06, math.sin(a) * 0.62)))
    for k in range(4):
        a = k / 4 * TAU + 0.3
        p.append(tube([(math.cos(a) * 0.48, 0.06, math.sin(a) * 0.48), (0, 0.42, 0)], [0.085, 0.06], 7, '#7d5530', knob=0.2, freq=4, steps=3))
    p.append(ball('#ff7a22', (0.62, 0.16, 0.62), (0, 0.06, 0), 2, glow=1.0, rough=0.4))
    model('campfire', p, ground=True)
    model('seat', [tube([(-0.95, 0.27, 0), (0, 0.28, 0.02), (0.95, 0.27, 0)], [0.27, 0.28, 0.26], 11, '#8a623c', knob=0.12, freq=2, ribs=5, rib=0.03, steps=8)], ground=True)
    p = [stone((1.0, 0.86, 0.9), (0, 0.44, 0), 0.2, 2, bevel=0.03, inset=0.05, col=hexc(W), slot=OWN, skip=())]
    for x in (-0.44, 0.44):
        for z in (-0.4, 0.4):
            p.append(box(W2, (0.13, 0.92, 0.13), (x, 0.45, z), 0.02))
    for y in (0.06, 0.84):
        for z in (-0.44, 0.44):
            p.append(box(W2, (1.02, 0.12, 0.07), (0, y, z), 0.02))
    p.append(box('#fff1c9', (0.4, 0.3, 0.02), (0, 0.46, -0.462), 0.01))
    model('crate', p, ground=True)
    # What the idol stands on: a stone hand, palm up, on a plinth.
    p = [stone((1.7, 0.4, 1.7), (0, 0.15, 0), 0.4, 3, skip=()), stone((1.2, 0.8, 1.2), (0, 0.72, 0), 0.4, 4, skip=()), stone((1.4, 0.22, 1.4), (0, 1.2, 0), 0.5, 5, skip=()), box('#ffffff', (1.26, 0.09, 1.26), (0, 1.02, 0), 0.03, slot=GOLD)]
    model('plinth', p, ground=True)


def relics():
    clay = dict()
    # Magnet.
    p = []
    pts = [(math.cos(a) * 0.3, 0.05 + math.sin(a) * 0.3, 0) for a in np.linspace(0, math.pi, 9)]
    p.append(tube([(0.3, -0.18, 0)] + pts + [(-0.3, -0.18, 0)], [0.12] * 11, 10, '#e2352f', steps=22))
    for x in (-0.3, 0.3):
        p.append(tube([(x, -0.18, 0), (x, -0.36, 0)], [0.125, 0.125], 10, '#f1efe8', steps=2))
    model('r_magnet', p, reach=0.4)
    # A bed sheet with eye holes.
    p = [lathe([(0.001, 0.42), (0.16, 0.4), (0.27, 0.28), (0.31, 0.08), (0.34, -0.15), (0.42, -0.4)], 22, '#f6f3ec')]
    v = p[0].v
    for i in range(len(v)):
        a = math.atan2(v[i][2], v[i][0])
        k = max(0, 0.1 - v[i][1]) * 0.22
        v[i][0] *= 1 + k * math.cos(a * 6)
        v[i][2] *= 1 + k * math.cos(a * 6)
        v[i][1] += k * 0.4 * math.cos(a * 6 + 1)
    p += [ball('#1a1420', (0.12, 0.16, 0.06), (x, 0.16, -0.285), 2) for x in (-0.1, 0.1)]
    model('r_sheet', p, reach=0.4)
    # Chicken.
    b = [ball('#fdf6e6', (0.42, 0.4, 0.56), (0, 0, 0.02), 3), ball('#fdf6e6', (0.24, 0.34, 0.24), (0, 0.24, -0.2), 3), ball('#fdf6e6', (0.2, 0.3, 0.2), (0, 0.18, 0.3), 3, rot=(0.7, 0, 0))]
    p = [melt(b, 0.026, 900, 3, col='#fdf6e6')]
    p += [box('#ffa62b', (0.09, 0.07, 0.14), (0, 0.3, -0.36), 0.03), ball('#e2352f', (0.06, 0.13, 0.08), (0, 0.44, -0.24), 2), ball('#e2352f', (0.06, 0.12, 0.08), (0, 0.45, -0.16), 2), ball('#e2352f', (0.05, 0.1, 0.05), (0, 0.22, -0.34), 2)]
    for x in (-1, 1):
        p += [ball('#ffffff', (0.05, 0.09, 0.09), (x * 0.1, 0.35, -0.27), 2), ball('#1a1420', (0.03, 0.04, 0.04), (x * 0.125, 0.35, -0.29), 2), ball('#f3e6c8', (0.1, 0.24, 0.36), (x * 0.21, 0.02, 0.06), 2, rot=(0.25, 0, 0)), tube([(x * 0.08, -0.16, 0), (x * 0.09, -0.34, 0.02), (x * 0.09, -0.36, -0.1)], [0.022] * 3, 5, '#ffa62b', steps=4)]
    model('r_chicken', p, reach=0.4)
    model('r_shroom', [tube([(0, -0.36, 0), (0, 0.02, 0)], [0.17, 0.13], 12, '#f6ead2', steps=4), lathe([(0.001, 0.4), (0.18, 0.37), (0.34, 0.22), (0.4, 0.02), (0.36, -0.05), (0.12, -0.02)], 22, '#38a05c')] + [ball('#fff7e2', (0.17, 0.1, 0.17), (math.cos(a) * 0.24, 0.24, math.sin(a) * 0.24), 2, rot=(math.sin(a) * 0.8, 0, -math.cos(a) * 0.8)) for a in (0.2, 1.8, 3.3, 4.8)] + [ball('#fff7e2', (0.2, 0.08, 0.2), (0, 0.38, 0), 2)], reach=0.4)
    pts = [(math.cos(a) * 0.42, 0.42 + math.sin(a) * 0.5, 0) for a in np.linspace(math.pi * 1.12, math.pi * 1.88, 7)]
    model('r_banana', [tube(pts, [0.05, 0.11, 0.13, 0.135, 0.13, 0.1, 0.04], 6, '#ffd23f', steps=14), ball('#6b4a1e', (0.08, 0.08, 0.08), pts[0], 2), tube([pts[-1], (0.42, 0.42, 0)], [0.04, 0.035], 5, '#a98a2a', steps=2)], reach=0.4)
    R = random.Random(3)
    p = []
    for k in range(13):
        c = lathe([(0.001, 0.03), (0.15, 0.03), (0.17, 0.015), (0.17, -0.015), (0.15, -0.03), (0.001, -0.03)], 14, '#ffffff', slot=GOLD)
        a, d = k * 2.4, 0.1 + 0.022 * k
        c.turn(rx=R.uniform(-0.6, 0.6), rz=R.uniform(-0.6, 0.6)).move(math.cos(a) * d, -0.22 + max(0, 0.4 - d) * R.uniform(0.4, 1.4), math.sin(a) * d)
        p.append(c)
    model('r_jackpot', p, reach=0.3)


def hats():
    # Origin: the crown of the head; the head is a ball about 0.33 in radius, its centre 0.3 below.
    def dome(col, r=0.345, y0=-0.2, top=0.05, **k):
        pr = [(r * math.cos(t), y0 + (top - y0) * math.sin(t)) for t in np.linspace(0, math.pi / 2, 7)]
        return lathe(pr, 22, col, **k)
    model('hat_pith', [dome('#e9d7ab', 0.35, -0.2, 0.1), lathe([(0.34, -0.17), (0.5, -0.25), (0.52, -0.27), (0.5, -0.275), (0.33, -0.21)], 24, '#dcc792'), lathe([(0.352, -0.2), (0.36, -0.17), (0.352, -0.13), (0.34, -0.12)], 22, '#8b5a2e'), ball('#dcc792', 0.07, (0, 0.11, 0), 2)], reach=0.3)
    bill = Part([(math.cos(a) * r, -0.17 - 0.05 * (r - 0.3) * 4 + 0.0, -math.sin(a) * r * (1.0 if r < 0.4 else 1.12)) for r in (0.31, 0.45, 0.56) for a in np.linspace(0.35, math.pi - 0.35, 9)], [[i * 9 + j + 9, i * 9 + j + 10, i * 9 + j + 1, i * 9 + j] for i in range(2) for j in range(8)], col=hexc('#2f5fc4'), edge=[0.3] * 18 + [1] * 9)
    under = Part(bill.v - [0, 0.025, 0], [q[::-1] for q in bill.f], col=hexc('#24489a'))
    model('hat_cap', [dome('#3b76e8', 0.348, -0.2, 0.07), bill, under, ball('#ffffff', 0.05, (0, 0.08, 0), 2), box('#fff1c9', (0.2, 0.13, 0.03), (0, -0.05, -0.335), 0.01, rot=(0.2, 0, 0))], reach=0.3)
    b = [dome('#d8433b', 0.352, -0.2, 0.12), tube([(math.cos(a) * 0.355, -0.18, math.sin(a) * 0.355) for a in np.linspace(0, TAU, 17)], [0.05] * 17, 7, '#f6ead2', steps=30), ball('#f6ead2', 0.17, (0, 0.18, 0), 3, rough=0.25, freq=3)]
    model('hat_beanie', b, reach=0.3)
    model('hat_cone', [lathe([(0.24, -0.12), (0.2, 0.02), (0.13, 0.28), (0.06, 0.52), (0.035, 0.53), (0.001, 0.53)], 18, '#ff6a1f'), lathe([(0.182, 0.09), (0.186, 0.1), (0.142, 0.24), (0.138, 0.25)], 18, '#fff6e6'), box('#ff6a1f', (0.62, 0.05, 0.62), (0, -0.13, 0), 0.02)], reach=0.3)
    model('hat_bucket', [lathe([(0.37, -0.24), (0.39, -0.23), (0.31, 0.16), (0.001, 0.17)], 20, '#8fa3ad'), lathe([(0.385, -0.24), (0.405, -0.22), (0.385, -0.2)], 20, '#c8d4da'), tube([(math.cos(a) * 0.39, -0.14 - math.sin(a) * 0.3, 0.02 + math.sin(a) * 0.12) for a in np.linspace(0, math.pi, 8)], [0.014] * 8, 5, '#5e6d74', steps=12)], reach=0.3)
    c = [lathe([(0.3, -0.14), (0.32, -0.13), (0.33, 0.02), (0.3, 0.02), (0.29, -0.13)], 24, '#ffffff', slot=GOLD)]
    for k in range(7):
        a = k / 7 * TAU
        c.append(tube([(math.cos(a) * 0.315, 0.0, math.sin(a) * 0.315), (math.cos(a) * 0.34, 0.17, math.sin(a) * 0.34)], [0.075, 0.012], 5, '#ffffff', slot=GOLD, steps=2))
        c.append(ball(['#e2352f', '#3b76e8', '#38a05c'][k % 3], 0.07, (math.cos(a) * 0.33, -0.05, math.sin(a) * 0.33), 2, glow=0.25))
    model('hat_crown', c, reach=0.3)
    model('hat_chef', [lathe([(0.31, -0.2), (0.315, 0.05), (0.3, 0.06)], 20, '#ffffff'), melt([ball('#ffffff', 0.34, (math.cos(a) * 0.17, 0.17, math.sin(a) * 0.17), 3) for a in np.linspace(0, TAU, 6)[:5]] + [ball('#ffffff', 0.38, (0, 0.24, 0), 3)], 0.03, 700, 3, col='#ffffff')], reach=0.35)
    p = [dome('#e8b92e', 0.35, -0.2, 0.06)]
    for k, q in enumerate(('#e2352f', '#3b76e8', '#38a05c', '#e2352f')):
        a = k / 4 * TAU
        p.append(ball(q, (0.18, 0.05, 0.36), (math.cos(a) * 0.24, 0.0, math.sin(a) * 0.24), 2, rot=(0.35, -a + math.pi / 2, 0)))
    p += [tube([(0, 0.04, 0), (0, 0.2, 0)], [0.02, 0.02], 6, '#555555', steps=2), ball('#e2352f', 0.07, (0, 0.21, 0), 2), box('#ff6a4a', (0.36, 0.02, 0.09), (0.18, 0.2, 0), 0.01, rot=(0.35, 0, 0)), box('#3b76e8', (0.36, 0.02, 0.09), (-0.18, 0.2, 0), 0.01, rot=(-0.35, 0, 0))]
    model('hat_propeller', p, reach=0.3)
    brim = lathe([(0.3, -0.16), (0.46, -0.19), (0.6, -0.14), (0.6, -0.155), (0.46, -0.205), (0.3, -0.18)], 28, '#8a5a30')
    for v in brim.v:
        v[1] += 0.55 * max(0, abs(v[0]) - 0.28) ** 1.3
    model('hat_cowboy', [lathe([(0.33, -0.2), (0.32, 0.0), (0.27, 0.16), (0.2, 0.17), (0.001, 0.11)], 22, '#9a673a').scale(1, 1, 1.05), brim, lathe([(0.332, -0.15), (0.335, -0.12), (0.327, -0.08)], 22, '#e8c95a')], reach=0.3)
    model('hat_duck', [melt([ball('#ffd23f', (0.34, 0.24, 0.42), (0, 0.06, 0.03), 3), ball('#ffd23f', 0.25, (0, 0.24, -0.12), 3), ball('#ffd23f', (0.12, 0.14, 0.16), (0, 0.13, 0.24), 3)], 0.024, 700, 2, col='#ffd23f'), ball('#ff8a2a', (0.13, 0.05, 0.14), (0, 0.22, -0.26), 2)] + [ball('#1a1420', 0.04, (x, 0.28, -0.215), 2) for x in (-0.07, 0.07)] + [ball('#f0b92a', (0.05, 0.13, 0.24), (x * 0.17, 0.07, 0.05), 2) for x in (-1, 1)], reach=0.3)
    model('hat_top', [lathe([(0.31, -0.18), (0.29, 0.1), (0.31, 0.34), (0.3, 0.36), (0.001, 0.36)], 22, '#2b2733'), lathe([(0.29, -0.16), (0.47, -0.17), (0.485, -0.185), (0.47, -0.2), (0.29, -0.19)], 26, '#2b2733'), lathe([(0.312, -0.15), (0.316, -0.12), (0.305, -0.05), (0.3, -0.04)], 22, '#c23b4b')], reach=0.3)
    p = []
    for k in range(9):
        a = (k - 4) * 0.34
        p.append(ball(['#e2352f', '#f2b134', '#3fa7a0'][k % 3], (0.09, 0.42 - abs(k - 4) * 0.035, 0.035), (math.sin(a) * 0.33, 0.1 - abs(a) * 0.12, -0.1), 2, rot=(0.1, 0, -a * 0.8)))
    p.append(lathe([(0.34, -0.17), (0.355, -0.15), (0.35, -0.08), (0.33, -0.07)], 22, '#7a4a26'))
    model('hat_feathers', p, reach=0.3)
    model('hat_pot', [lathe([(0.35, -0.22), (0.37, -0.2), (0.37, 0.06), (0.33, 0.1), (0.001, 0.11)], 22, '#3f454f'), lathe([(0.37, -0.22), (0.395, -0.21), (0.395, -0.18), (0.37, -0.17)], 22, '#6a7280'), box('#5a3b22', (0.09, 0.06, 0.5), (0, -0.1, 0.6), 0.02)], reach=0.3)
    # The rest of the kit everyone wears. Backpack: origin between the shoulder blades, +z is out from the back.
    p = [box('#b5653a', (0.42, 0.46, 0.24), (0, -0.02, 0.14), 0.09, segs=3), box('#8f4a28', (0.44, 0.17, 0.26), (0, 0.17, 0.145), 0.07, segs=3), box('#c97a4a', (0.26, 0.2, 0.08), (0, -0.1, 0.28), 0.035, segs=2), box('#f2d27a', (0.06, 0.07, 0.03), (0, 0.09, 0.285), 0.01)]
    p.append(tube([(-0.27, 0.32, 0.14), (0.27, 0.32, 0.14)], [0.1, 0.1], 12, '#4f8f7a', steps=3))
    p.append(lathe([(0.0, 0.0), (0.095, 0.0)], 12, '#e9e0c4').turn(rz=math.pi / 2).move(0.272, 0.32, 0.14))
    for x in (-0.14, 0.14):
        p.append(lathe([(0.105, -0.025), (0.108, 0), (0.105, 0.025)], 12, '#5a3b22').turn(rz=math.pi / 2).move(x, 0.32, 0.14))
    model('pack', p, reach=0.3)


GROUPS = dict(trees=trees, rocks=rocks, ruins=ruins, camp=camp, relics=relics, hats=hats)
