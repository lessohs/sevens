# Builds every model in the game (kit.bin) by script. Needs Blender's Python module (5.x) and numpy:
#   python3 -m venv bl && bl/bin/pip install bpy && bl/bin/python build.py            (about a minute)
#   bl/bin/python build.py path hands   rebuilds just those groups and keeps the rest
# See lib.py for what's stored. Sizes are metres in the game's axes.
import math, os, pickle, random, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lib import *
import lib

TAU = math.tau
R_ = math.radians
STONE, GOLD, LEAF, OWN = 1.0, 0.5, 0.25, 0.0
WOOD, WOOD2, DARK = '#a88860', '#7d5c3e', '#4a3320'
HALF, DEEP = 3.5, 1.4


def shift(p, x=0, y=0, z=0):
    q = Part(p.v + [x, y, z], p.f)
    return q


# ------------------------------------------------------------------------------------------------ the path

def prism(poly, y0, y1, seed=0, bevel=0.045, inset=0.1, col=None, slot=STONE, jig=0.0):
    """A flat stone of any outline (poly: [(x, z), ...] going round)."""
    R = random.Random(seed)
    bm = bmesh.new()
    top = [bm.verts.new((x + R.uniform(-jig, jig), y1, z + R.uniform(-jig, jig))) for x, z in poly]
    bot = [bm.verts.new((v.co.x, y0, v.co.z)) for v in top]
    bm.faces.new(top)
    bm.faces.new(bot[::-1])
    n = len(poly)
    for i in range(n):
        bm.faces.new((top[(i + 1) % n], top[i], bot[i], bot[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, profile=0.6, affect='EDGES', clamp_overlap=True)
    lay = bm.verts.layers.float.new('inner')
    old = set(bm.verts)
    big = [f for f in bm.faces if f.calc_area() > (bevel * 5) ** 2 and abs(f.normal.y) > 0.5]
    if inset:
        bmesh.ops.inset_individual(bm, faces=big, thickness=inset, depth=0, use_even_offset=True)
        for v in bm.verts:
            if v not in old:
                v[lay] = 1.0
    bm.normal_update()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -0.85], context='FACES')
    return from_bm(bm, edge='inset', col=col, slot=slot, rand=R.random())


def paving(seed, x0=-HALF, x1=HALF, depth=DEEP, thick=(0.55, 0.85), rag0=0.16, rag1=0.16, sink=0.03, small=0.3, chip=0.45):
    R = random.Random(seed)
    a, b = x0 - R.uniform(0, rag0), x1 + R.uniform(0, rag1)
    n = max(1, round((b - a) / R.uniform(1.35, 1.9)))
    w = [R.uniform(0.7, 1.3) for _ in range(n)]
    k = (b - a) / sum(w)
    out, x = [], a
    for i, q in enumerate(w):
        q *= k
        th = R.uniform(*thick)
        y = R.uniform(-sink, sink * 0.6)
        if R.random() < small and q > 0.9:
            c = R.uniform(0.4, 0.6) * depth
            out.append(stone((q - 0.05, th, c - 0.05), (x + q / 2, y - th / 2, -depth / 2 + c / 2), chip, R.random()))
            out.append(stone((q - 0.05, th, depth - c - 0.05), (x + q / 2, y - th / 2 + R.uniform(-0.03, 0.02), depth / 2 - (depth - c) / 2), chip, R.random()))
        else:
            out.append(stone((q - 0.05, th, depth - 0.05), (x + q / 2, y - th / 2, R.uniform(-0.02, 0.02)), chip, R.random()))
        x += q
    return out


def planks(seed, x0=-HALF, x1=HALF, depth=DEEP, broken=0.12):
    R = random.Random(seed)
    out, n = [], 4
    d = depth / n
    for i in range(n):
        a, b = x0 - R.uniform(0, 0.28), x1 + R.uniform(0, 0.28)
        c = [0.93, 1.07, 0.85, 1.0][R.randrange(4)]
        col = [q * c for q in hexc(R.choice(['#b07c44', '#9d6b38', '#a8743f', '#8f6034']))]
        y = R.uniform(-0.03, 0.02)
        if R.random() < broken and b - a > 5:
            m = R.uniform(a + 1.2, b - 1.2)
            spans = [(a, m - 0.1), (m + 0.12, b)]
        else:
            spans = [(a, b)]
        for p, q in spans:
            s = stone((q - p, 0.1, d - 0.05), ((p + q) / 2, y - 0.05, -depth / 2 + d * (i + 0.5)), 0.35, R.random(), bevel=0.018, inset=0.05, col=col, slot=OWN, jitter=0.02)
            s.turn(rz=R.uniform(-0.008, 0.008), ry=R.uniform(-0.02, 0.02), about=((p + q) / 2, 0, s.v[:, 2].mean()))
            out.append(s)
    return out


def path():
    for i in range(8):
        p = paving(100 + i)
        model(f'row{i}', p, [shift(q, z=s * DEEP) for q in p for s in (-1, 1)])
    for i in range(4):
        p = paving(200 + i, x0=-0.25, rag0=0.35, chip=0.8)
        model(f'half{i}', p, [shift(q, z=s * DEEP) for q in p for s in (-1, 1)])
    for i in range(3):
        p = paving(300 + i, x0=-1.2, x1=1.2, rag0=0.2, rag1=0.2, chip=0.8, thick=(0.5, 0.8))
        model(f'beam{i}', p, [shift(q, z=s * DEEP) for q in p for s in (-1, 1)])
    # Ragged ends, where the path breaks off (they poke out toward -z).
    for i in range(3):
        R = random.Random(400 + i)
        p, x = [], -HALF - 0.1
        while x < HALF - 0.2:
            w = R.uniform(0.5, 1.3)
            d = R.uniform(0.15, 0.62)
            if R.random() < 0.85:
                s = stone((w - 0.05, R.uniform(0.35, 0.7), d), (0, 0, 0), 0.9, R.random())
                s.turn(rx=R.uniform(-0.16, 0.02), rz=R.uniform(-0.05, 0.05)).move(x + w / 2, -0.36 - R.uniform(0, 0.12), -d / 2 + 0.04)
                p.append(s)
            x += w
        for _ in range(4):
            p.append(tube([(R.uniform(-3.2, 3.2), -0.5, 0)] + [(0, 0, 0)] * 0 + [(R.uniform(-3.2, 3.2), -1.2, -0.3), (R.uniform(-3.2, 3.2), -2 - R.random(), -0.25)], [0.07, 0.05, 0.015], 5, '#6b5334', knob=0.4, freq=4, steps=5))
        model(f'end{i}', p)
    for i in range(5):
        p = planks(500 + i)
        for x in (-2.5, 2.5):
            p.append(tube([(x, -0.24, -DEEP / 2), (x, -0.27, 0), (x, -0.24, DEEP / 2)], [0.15, 0.16, 0.15], 7, WOOD2, cap=False, steps=3))
        model(f'plank{i}', p, [shift(q, z=s * DEEP) for q in p for s in (-1, 1)])
    for i in range(2):
        p = planks(520 + i, x0=-0.25)
        for x in (0.3, 2.7):
            p.append(tube([(x, -0.24, -DEEP / 2), (x, -0.24, DEEP / 2)], [0.14, 0.14], 7, WOOD2, cap=False, steps=2))
        model(f'plankhalf{i}', p, [shift(q, z=s * DEEP) for q in p for s in (-1, 1)])
    for i in range(2):
        p = planks(530 + i, x0=-1.15, x1=1.15, broken=0)
        for x in (-0.7, 0.7):
            p.append(tube([(x, -0.24, -DEEP / 2), (x, -0.24, DEEP / 2)], [0.13, 0.13], 7, WOOD2, cap=False, steps=2))
        model(f'plankbeam{i}', p, [shift(q, z=s * DEEP) for q in p for s in (-1, 1)])
    for i in range(3):
        p = paving(600 + i, depth=1.0, thick=(0.9, 1.0), sink=0.0, small=0.0, chip=0.35)
        model(f'step{i}', p, [shift(q, y=s * 0.3, z=s) for q in p for s in (-1, 1)])
    # A long post for the plank bridges to stand on.
    model('stilt', [tube([(x, -0.3, 0), (x * 1.04, -6, 0.1), (x * 1.12, -26, 0)], [0.2, 0.24, 0.3], 7, WOOD2, knob=0.15, freq=0.6, steps=8, cap=False) for x in (-2.6, 2.6)]
          + [tube([(-3.3, -0.36, 0), (3.3, -0.36, 0)], [0.15, 0.15], 7, WOOD, steps=2), tube([(-2.7, -1.2, 0.12), (2.8, -4.2, 0.12)], [0.09, 0.09], 6, WOOD, steps=2), tube([(2.7, -1.2, -0.12), (-2.8, -4.2, -0.12)], [0.09, 0.09], 6, WOOD, steps=2)])

    # Where two pieces meet: a square with a carved wheel in it.
    for v in range(2):
        R = random.Random(700 + v)
        p = [prism([(math.cos(a / 12 * TAU) * 0.62, math.sin(a / 12 * TAU) * 0.62) for a in range(12)], -0.5, 0.05, 1)]
        for r0, r1, n, y in ((0.68, 1.62, 8, 0.0), (1.68, 2.72, 14, 0.02)):
            for k in range(n):
                a0, a1 = (k + 0.03) / n * TAU, (k + 0.97) / n * TAU
                m = (a0 + a1) / 2
                pts = [(math.cos(a) * r, math.sin(a) * r) for r, a in ((r0, a0), (r0, m), (r0, a1), (r1, a1), (r1, m), (r1, a0))]
                p.append(prism(pts, -0.5, y + R.uniform(-0.03, 0.02), R.random()))
        # The four corners and the bits between.
        for sx in (-1, 1):
            for sz in (-1, 1):
                pts = [(3.55, 3.55), (3.55, 0.03), (2.8, 0.03)] + [(math.cos(t) * 2.8, math.sin(t) * 2.8) for t in (R_(15), R_(30), R_(45))]
                q = [(x * sx, z * sz) for x, z in pts + [(3.55, 3.55)]][:-1]
                pts2 = [(3.5, 3.55)] + [(math.cos(t) * 2.8, math.sin(t) * 2.8) for t in (R_(46), R_(60), R_(75))] + [(0.03, 2.8), (0.03, 3.55)]
                q2 = [(x * sx, z * sz) for x, z in pts2]
                p.append(prism(q, -0.7, R.uniform(-0.03, 0.02), R.random(), jig=0.01))
                p.append(prism(q2, -0.7, R.uniform(-0.03, 0.02), R.random(), jig=0.01))
        model(f'corner{v}', p)

    # Under it all: piers and arches going down into the mist.
    def pier(z, w=2.3, x=5.9, top=-0.75, seed=0):
        R = random.Random(seed)
        p, y, k = [], top, 0
        while y > -9:
            h = R.uniform(0.85, 1.2)
            for s in (-1, 1):
                p.append(stone((1.1, h - 0.04, w * (0.96 if k % 2 else 1.02)), (s * (x / 2 - 0.5), y - h / 2, z), 0.3, R.random(), skip=(), inset=0, bevel=0.06))
            for s in (-1, 1):
                p.append(stone((x - 2.2, h - 0.04, 0.6), (0, y - h / 2, z + s * (w / 2 - 0.34)), 0.0, R.random(), skip=(), inset=0, bevel=0.06))
            y -= h
            k += 1
        p.append(box('#ffffff', (x * 0.94, 20, w * 0.92), (0, y - 10, z), 0.1, slot=STONE, segs=1))
        return p

    def voussoirs(L, x=5.7, r=None, seed=0):
        R = random.Random(seed)
        r = r or (L - 2.2) / 2
        p, n = [], 11
        cy = -1.55 - r * 0.86
        for k in range(n):
            a = (k + 0.5) / n * math.pi
            for s in (-1, 1):
                q = stone((0.9, 0.86, math.pi * r / n * 1.12), (0, 0, 0), 0.3, R.random(), skip=(), bevel=0.05, inset=0)
                q.turn(rx=a - math.pi / 2).move(s * (x / 2 - 0.4), cy + math.sin(a) * (r + 0.36) * 0.86, -math.cos(a) * (r + 0.3))
                p.append(q)
        # Soffit, so you can't see through the crown from below or the side.
        for k in range(n):
            a = (k + 0.5) / n * math.pi
            q = box('#ffffff', (x * 0.8, 0.5, math.pi * r / n * 1.2), (0, 0, 0), 0.04, slot=STONE, segs=1)
            q.turn(rx=a - math.pi / 2).move(0, cy + math.sin(a) * (r + 0.4) * 0.86, -math.cos(a) * (r + 0.4))
            p.append(q)
        # Fill between the arch and the deck.
        for z in np.arange(-L / 2 + 1.7, L / 2 - 1.5, 1.45):
            t = max(-1, min(1, z / (r + 0.75)))
            y = cy + math.sqrt(max(0, 1 - t * t)) * (r + 0.75) * 0.86
            h = -0.7 - y
            if h > 0.25:
                for s in (-1, 1):
                    p.append(stone((0.8, h, 1.4), (s * (x / 2 - 0.42), -0.7 - h / 2, z), 0.2, R.random(), skip=(), bevel=0.05, inset=0))
        return p

    L = 11.2
    model('arch', pier(L / 2, seed=1)[: 200] + voussoirs(L, seed=2), [shift(q, z=-L) for q in pier(L / 2, seed=1)], reach=2.4)
    model('pier', pier(0, seed=3), reach=2.4)

    # Low stones along the edges.
    R = random.Random(8)
    model('curb0', [stone((0.5, 0.5, 1.34), (0, 0.18, 0), 0.7, 1)])
    model('curb1', [stone((0.5, 0.42, 0.66), (0.02, 0.12, -0.33), 0.9, 2), stone((0.46, 0.3, 0.6), (-0.03, 0.06, 0.34), 0.95, 3)])
    model('curb2', [stone((0.66, 0.5, 0.7), (0, 0.18, 0), 0.5, 4), stone((0.52, 0.62, 0.56), (0, 0.72, 0), 0.6, 5), stone((0.6, 0.2, 0.62), (0.02, 1.12, 0), 0.8, 6)])
    model('curb3', [stone((0.5, 0.36, 0.5), (0, 0.1, 0.35), 0.95, 7), ball('#ffffff', (0.3, 0.22, 0.34), (0.1, 0.06, -0.3), 2, slot=STONE, rough=0.3)])

    # Walls at the corners, with a hand carved in the middle one's face.
    def wall(seed, broken=False, L=7.3, H=3.5):
        R = random.Random(seed)
        p, y, k = [], -0.6, 0
        while y < H:
            h = R.uniform(0.6, 0.8)
            x = -L / 2 + (0 if k % 2 else -0.3)
            while x < L / 2:
                w = R.uniform(0.9, 1.7)
                w = min(w, L / 2 - x + 0.2)
                if w > 0.35 and not (broken and y > H * 0.35 + R.uniform(-0.5, 1.2) + abs(x) * 0.25):
                    p.append(stone((w - 0.04, h - 0.04, R.uniform(0.82, 1.0)), (x + w / 2, y + h / 2, 0), 0.4, R.random(), skip=(), bevel=0.05))
                x += w
            y += h
            k += 1
        return p

    def handsign(s=1.0, z=0.5, y=1.75, glow=0.0, slot=STONE, col='#ffffff'):
        p = [box(col, (0.8 * s, 0.8 * s, 0.16), (0, y - 0.1 * s, z), 0.06, slot=slot, glow=glow)]
        for i, (x, h, t) in enumerate(((-0.3, 0.62, 0.1), (-0.1, 0.78, 0.03), (0.1, 0.74, -0.03), (0.3, 0.56, -0.1))):
            p.append(box(col, (0.165 * s, h * s, 0.16), (x * s - math.sin(t) * h / 2 * s, y + (0.3 + h / 2) * s, z), 0.06, rot=(0, 0, t), slot=slot, glow=glow))
        p.append(box(col, (0.17 * s, 0.5 * s, 0.16), (0.56 * s, y + 0.02 * s, z), 0.06, rot=(0, 0, -0.75), slot=slot, glow=glow))
        return p

    model('wall0', wall(801) + handsign(1.25))
    model('wall1', wall(802, True))
    # The edge of a drop: a painted warning along the last stones (one metre wide, stretched to fit), and the dark below.
    R = random.Random(31)
    p = []
    for k in range(8):
        col = [c * R.uniform(0.88, 1.08) for c in hexc('#ff4326' if k % 2 else '#fff0cf')]
        s_ = stone((0.83, 0.16, 0.62), (-3.06 + k * 0.875, 0.0, 0), 0.5, 900 + k, skip=(), bevel=0.03, inset=0.05, col=col, slot=OWN, jitter=0.02)
        p.append(s_)
    model('lip', p, ground=True)
    model('drop', [box('#120d14', (7.0, 6.0, 0.05), (0, -3.32, 0), 0.0)])
    post = [stone((0.5, 0.9, 0.5), (0, 0.4, 0), 0.6, 911, skip=()), stone((0.62, 0.2, 0.62), (0, 0.92, 0), 0.6, 912, skip=(), col=hexc('#ff4326'), slot=OWN)]
    model('gatepost', post, ground=True)
    model('handsign', handsign(1.0, z=0, y=0, slot=OWN, col='#fff1c9', glow=0.35))
    model('sign', [
        tube([(0, -0.6, 0), (0.03, 1.3, 0), (0, 2.5, 0)], [0.1, 0.09, 0.08], 7, WOOD2, knob=0.2, freq=3, steps=5),
        stone((1.7, 0.62, 0.1), (0.1, 1.95, 0.1), 0.6, 5, bevel=0.03, inset=0.06, col=hexc('#b98a4e'), slot=OWN, skip=()),
        box('#fff4d2', (0.78, 0.15, 0.04), (0, 1.95, 0.17), 0.02, glow=0.3),
        box('#fff4d2', (0.42, 0.14, 0.04), (0.45, 2.06, 0.17), 0.02, rot=(0, 0, -0.75), glow=0.3),
        box('#fff4d2', (0.42, 0.14, 0.04), (0.45, 1.84, 0.17), 0.02, rot=(0, 0, 0.75), glow=0.3),
    ])


# ------------------------------------------------------------------------------------------------ things in the way

def face(size=1.0, mouth=0.34, brow=0.0, teeth=True, eyes=0.0, seed=1):
    """A squat carved face, looking down -z."""
    s = size
    st = dict(slot=STONE)
    p = [
        stone((1.5 * s, 1.7 * s, 1.1 * s), (0, 0.85 * s, 0), 0.75, seed, bevel=0.12 * s, inset=0.12, skip=()),
        # brow, nose, cheeks, lip, chin
        box('#ffffff', (1.44 * s, 0.26 * s, 0.3 * s), (0, 1.32 * s, -0.55 * s), 0.09 * s, rot=(0.12, 0, 0), **st),
        box('#ffffff', (0.36 * s, 0.56 * s, 0.4 * s), (0, 1.02 * s, -0.6 * s), 0.12 * s, rot=(-0.2, 0, 0), **st),
        box('#ffffff', (1.2 * s, 0.17 * s, 0.24 * s), (0, 0.73 * s, -0.58 * s), 0.07 * s, **st),
        box('#ffffff', (1.0 * s, 0.2 * s, 0.24 * s), (0, 0.17 * s, -0.57 * s), 0.07 * s, **st),
        box('#1a0c08', (0.96 * s, mouth * s, 0.1 * s), (0, 0.45 * s, -0.54 * s), 0.03 * s, glow=0.0),
    ]
    for x in (-1, 1):
        p.append(ball('#ffffff', (0.4 * s, 0.34 * s, 0.24 * s), (x * 0.36 * s, 1.08 * s, -0.52 * s), 2, **st))
        p.append(ball('#ffcf5a' if eyes else '#20120c', (0.2 * s, 0.2 * s, 0.14 * s), (x * 0.34 * s, 1.07 * s, -0.62 * s), 2, glow=eyes))
        p.append(box('#ffffff', (0.24 * s, 0.7 * s, 0.34 * s), (x * 0.8 * s, 0.98 * s, 0), 0.09 * s, **st))
        p.append(lathe([(0.001, 0.05), (0.13 * s, 0.05), (0.16 * s, 0), (0.13 * s, -0.05), (0.001, -0.05)], 12, '#ffffff', slot=GOLD).turn(rz=math.pi / 2).move(x * 0.86 * s, 0.66 * s, 0))
    if teeth:
        for i in range(5):
            p.append(box('#f2e6c8', (0.13 * s, 0.13 * s, 0.12 * s), ((i - 2) * 0.18 * s, 0.6 * s, -0.58 * s), 0.03 * s))
    return p


def bark(path_, radii, seed, seg=12, col='#7d5a3a', steps=None, knob=0.25, ribs=5):
    return tube(path_, radii, seg, col, knob=knob, freq=1.6, seed=seed, ribs=ribs, rib=0.09, twist=0.8, steps=steps)


def leaflet(L=0.8, W=0.3, bend=0.25, fold=0.12):
    """One chunky leaf along -z from the origin: a folded diamond, five corners a side."""
    v = [(0, 0, 0), (-W * 0.42, fold * 0.8, -L * 0.3), (0, 0, -L * 0.34), (W * 0.42, fold * 0.8, -L * 0.3), (-W * 0.4, fold * 0.6 - bend * 0.35 * L, -L * 0.64), (0, -bend * 0.42 * L, -L * 0.68), (W * 0.4, fold * 0.6 - bend * 0.35 * L, -L * 0.64), (0, -bend * L, -L)]
    f = [(0, 1, 2), (0, 2, 3), (1, 4, 5, 2), (2, 5, 6, 3), (4, 7, 5), (5, 7, 6)]
    return np.array(v), [list(q) for q in f]


def clump(n, r, L, W, seed, squash=0.8, core=0.72, droop=0.4, lo=-0.35, name=None):
    """Leaves all over a ball, lit as if they were the ball, round a dark middle."""
    R = random.Random(seed)
    V, F, E, G, o = [], [], [], [], 0
    N = []
    for i in range(n):
        y = 1 - (i + 0.5) / n * (1 - lo)
        a = i * 2.39996 + R.uniform(-0.3, 0.3)
        q = math.sqrt(max(0, 1 - y * y))
        d = Vector((math.cos(a) * q, y, math.sin(a) * q))
        k = R.uniform(0.75, 1.2)
        v, f = leaflet(L * k, W * k)
        out = Vector((d.x, d.y * 0.35 - droop, d.z)).normalized()
        side = out.cross(Vector((0, 1, 0))).normalized()
        up = side.cross(out)
        m = Matrix((side, up, -out)).transposed() @ Matrix.Rotation(R.uniform(-0.5, 0.5), 3, 'Z')
        at = Vector((d.x * r, d.y * r * squash, d.z * r)) * R.uniform(0.72, 1.0)
        tone = R.random()
        for w in v:
            p = m @ Vector(w) + at
            V.append(tuple(p))
            N.append(tuple((d * 1.0 + up * 0.35 + Vector((0, 0.25, 0))).normalized()))
            E.append(min(1, max(0, 0.25 + 0.5 * d.y + 0.35 * (-w[2] / L) + (tone - 0.5) * 0.5)))
        F += [[j + o for j in q] for q in f]
        o += len(v)
    p = Part(V, F, slot=LEAF, edge=E, rand=0.5)
    p.nn = np.array(N)
    parts = [p]
    if core:
        c = ball('#ffffff', (r * 2 * core, r * 2 * core * squash, r * 2 * core), (0, 0, 0), 2, slot=LEAF, rough=0.2, seed=seed)
        c.edge[:] = 0.0
        parts.append(c)
    return parts


def things():
    # Roots right across the path (jump), and a fallen column that does the same job where nothing grows.
    for i in range(2):
        R = random.Random(20 + i)
        p = []
        for k, (h, r) in enumerate(((0.3, 0.27), (0.16, 0.19), (0.34, 0.15))):
            pts = [(x, h + (0.12 * math.sin(x * 1.3 + k * 2 + i) if abs(x) < 3.6 else -0.9), 0.25 * math.sin(x * 0.9 + k * 1.9 + i) + (k - 1) * 0.16) for x in (-4.6, -3.7, -2.4, -1.1, 0.2, 1.5, 2.7, 3.7, 4.6)]
            p.append(tube(pts, [r * q for q in (0.8, 1, 1.1, 0.85, 1.05, 0.9, 1.1, 1, 0.7)], 8, ['#8a623c', '#7a5534', '#94703f'][k], knob=0.35, freq=1.8, seed=k + i * 5, ribs=3, rib=0.07, twist=2, steps=20))
        for k in range(5):
            x = R.uniform(-3, 3)
            a = R.uniform(-0.9, 0.9) + (math.pi if R.random() < 0.5 else 0)
            p.append(tube([(x, 0.22, 0), (x + math.sin(a) * 0.5, 0.15, math.cos(a) * 0.45), (x + math.sin(a) * 1.0, -0.08, math.cos(a) * 0.85)], [0.11, 0.08, 0.03], 6, '#805a36', knob=0.3, freq=3, steps=5))
        model(f'root{i}', p, ground=True)

    def drum(seed, r=0.33, L=1.7):
        p = lathe([(r * 0.8, -L / 2), (r * 0.98, -L / 2 + 0.05), (r, -L / 2 + 0.1), (r, L / 2 - 0.1), (r * 0.98, L / 2 - 0.05), (r * 0.8, L / 2), (0.001, L / 2)], 14, '#ffffff', slot=STONE)
        p.rand[:] = random.Random(seed).random()
        p.edge[:] = [1 if abs(abs(q[1]) - L / 2) < 0.08 else 0.35 + 0.3 * (k % 2) for k, q in enumerate(p.v)]
        return p
    p = []
    for k, x in enumerate((-2.75, -0.95, 0.9, 2.7)):
        p.append(drum(k, 0.34 - 0.01 * k).turn(rz=math.pi / 2).turn(ry=random.Random(k).uniform(-0.12, 0.12)).move(x, 0.3, random.Random(k + 9).uniform(-0.1, 0.1)))
        p.append(box('#ffffff', (0.16, 0.72, 0.72), (x + 0.9, 0.3, 0), 0.05, slot=GOLD if k % 2 else STONE))
    model('column', p, ground=True)

    # Fallen trunk to slide under: clear below 1.2 m.
    p = [bark([(-5.6, 2.35, 0.3), (-3.5, 2.0, 0.1), (0, 1.86, 0), (3.4, 1.98, -0.05), (5.8, 2.3, 0)], [0.8, 0.66, 0.6, 0.6, 0.66], 3, 14, '#86603a', steps=18)]
    for x, a, L in ((-2.2, 0.5, 0.9), (1.1, -0.7, 0.8), (2.6, 0.9, 0.6), (-0.4, -0.2, 0.5)):
        p.append(bark([(x, 2.2, 0), (x + 0.2, 2.2 + L * 0.8, math.sin(a) * L), (x + 0.3, 2.3 + L, math.sin(a) * L * 1.3)], [0.2, 0.13, 0.07], x, 7, '#7d5836', steps=4, ribs=0))
    for x, z in ((-1.5, -0.45), (-1.1, -0.52), (2.0, -0.5), (0.4, 0.5)):
        p.append(lathe([(0.001, 0.12), (0.16, 0.08), (0.24, 0), (0.2, -0.03), (0.001, -0.02)], 10, '#f08a4b').move(x, 2.05, z))
    # What it's leaning on, clear of the running line.
    for s in (-1, 1):
        p += [stone((1.0, 1.0, 1.1), (s * 3.95, 0.4, 0), 0.7, 30 + s, skip=()), stone((0.85, 0.7, 0.95), (s * 3.98, 1.2, 0.02), 0.8, 33 + s, skip=())]
    model('log0', p, ground=True, reach=1.3)
    p = []
    for k, x in enumerate((-3.6, -1.85, -0.1, 1.65, 3.4)):
        p.append(drum(k, 0.52).turn(rz=math.pi / 2).move(x, 1.82 + 0.02 * math.sin(k * 7), 0.03 * math.sin(k * 5)))
        if k:
            p.append(box('#ffffff', (0.18, 1.12, 1.12), (x - 0.875, 1.82, 0), 0.07, slot=GOLD if k % 2 else STONE))
    for s in (-1, 1):
        p += [stone((1.0, 0.95, 1.3), (s * 3.95, 0.4, 0), 0.6, 40 + s, skip=()), stone((0.9, 0.5, 1.2), (s * 3.95, 1.1, 0), 0.6, 43 + s, skip=())]
    model('log1', p, ground=True, reach=1.3)

    # The fire breathers, either side of the path, looking in. (Drawn facing -z.)
    p = [stone((1.9, 0.5, 1.6), (0, 0.2, 0), 0.6, 50, skip=())] + [q.move(0, 0.42, 0) for q in face(1.15, 0.42, eyes=1.0, seed=4)]
    p += [stone((1.3, 0.34, 1.0), (0, 2.5, 0), 0.7, 52, skip=()), stone((0.8, 0.4, 0.7), (0, 2.85, 0), 0.7, 53, skip=())]
    model('totem', p, ground=True)

    # A boarded-up doorway: the frame stays, the boards don't.
    p = []
    for s in (-1, 1):
        for k, y in enumerate((0.45, 1.4, 2.35)):
            p.append(stone((0.95, 0.96, 1.0), (s * 3.75, y, 0), 0.5, 60 + k + s, skip=()))
    for k, x in enumerate((-3.0, -1.0, 1.0, 3.0)):
        p.append(stone((1.98, 0.8, 1.05), (x, 3.25, 0), 0.6, 70 + k, skip=()))
    p.append(stone((2.4, 0.5, 0.8), (0, 3.85, 0), 0.8, 77, skip=()))
    p += [q.move(0, 2.05, -0.62) for q in handsign_(0.55)]
    model('frame', p, ground=True)
    R = random.Random(5)
    p = []
    for k in range(9):
        x = -2.95 + k * 0.74
        p.append(stone((0.68, R.uniform(2.5, 2.85), 0.12), (x, 1.36, R.uniform(-0.03, 0.03)), 0.5, R.random(), bevel=0.025, inset=0.06, col=[c * R.uniform(0.8, 1.15) for c in hexc('#b27b42')], slot=OWN, skip=()).turn(rz=R.uniform(-0.03, 0.03), about=(x, 1.3, 0)))
    for y, r in ((0.7, 0.04), (2.05, -0.05)):
        p.append(stone((6.5, 0.36, 0.13), (0, y, -0.14), 0.3, R.random(), bevel=0.03, inset=0.06, col=hexc('#8d5c30'), slot=OWN, skip=()).turn(rz=r, about=(0, y, 0)))
    # An X in red paint: this is the thing you hit.
    for r in (0.72, -0.72):
        p.append(box('#e8452c', (2.1, 0.26, 0.05), (0, 1.38, -0.23), 0.02, rot=(0, 0, r), glow=0.12))
    model('boards', p, ground=True)

    # Stone in part of the way: 3.5 wide, 2.4 high, 1.6 deep.
    p = [stone((1.75, 1.25, 1.6), (-0.85, 0.6, 0), 0.7, 80, skip=(), bevel=0.07), stone((1.6, 1.0, 1.5), (0.88, 0.48, 0.05), 0.8, 81, skip=(), bevel=0.07),
         stone((1.5, 1.1, 1.35), (-0.55, 1.72, 0.05), 0.8, 82, skip=(), bevel=0.07, rot=0.12), stone((1.1, 0.8, 1.1), (0.85, 1.36, 0.0), 0.9, 83, skip=(), bevel=0.07, rot=-0.2)]
    model('block0', p, ground=True)
    p = [stone((3.4, 0.5, 1.6), (0, 0.22, 0), 0.6, 85, skip=())] + [q.scale(1.02, 1.05, 1.0).move(-0.55, 0.45, 0.05) for q in face(1.1, 0.3, seed=6)] + [stone((1.1, 1.2, 1.2), (1.15, 1.0, 0.05), 0.9, 87, skip=(), rot=0.2)]
    model('block1', p, ground=True)
    p = []
    for k, (y, r) in enumerate(((0.42, 0.98), (1.24, 0.9), (2.04, 0.94))):
        d = lathe([(r * 0.86, -0.4), (r * 0.98, -0.34), (r, -0.26), (r, 0.26), (r * 0.98, 0.34), (r * 0.86, 0.4), (0.001, 0.4)], 16, '#ffffff', slot=STONE)
        d.edge[:] = [0.9 if abs(q[1]) > 0.3 else 0.3 for q in d.v]
        d.rand[:] = 0.2 + k * 0.3
        p.append(d.turn(rz=0.03 * (k - 1)).move(0.05 * (k % 2), y, 0))
    p.append(box('#ffffff', (2.0, 0.12, 2.0), (0, 0.84, 0), 0.05, slot=GOLD))
    model('block2', p, ground=True)
    for i in range(2):
        R = random.Random(90 + i)
        p = []
        for k in range(9):
            w = R.uniform(0.35, 0.95)
            p.append(stone((w, w * R.uniform(0.5, 0.8), w * R.uniform(0.7, 1.1)), (R.uniform(-1.45, 1.45), w * 0.24, R.uniform(-0.4, 0.4)), 0.95, R.random(), skip=(), rot=R.uniform(0, 3)))
        model(f'rubble{i}', p, ground=True)
    # Flying bits, for when something breaks.
    model('chunk0', [stone((0.42, 0.36, 0.4), chip=1, seed=1, skip=())])
    model('chunk1', [stone((0.3, 0.24, 0.5), chip=1, seed=2, skip=())])
    model('shard', [stone((0.24, 1.0, 0.1), chip=0.9, seed=3, bevel=0.02, inset=0.04, col=hexc('#b27b42'), slot=OWN, skip=())])


def handsign_(s):
    p = [box('#ffffff', (0.8 * s, 0.8 * s, 0.16), (0, -0.1 * s, 0), 0.05, slot=GOLD)]
    for x, h, t in ((-0.3, 0.62, 0.1), (-0.1, 0.78, 0.03), (0.1, 0.74, -0.03), (0.3, 0.56, -0.1)):
        p.append(box('#ffffff', (0.165 * s, h * s, 0.16), (x * s - math.sin(t) * h / 2 * s, (0.3 + h / 2) * s, 0), 0.05, rot=(0, 0, t), slot=GOLD))
    p.append(box('#ffffff', (0.17 * s, 0.5 * s, 0.16), (0.56 * s, 0.02 * s, 0), 0.05, rot=(0, 0, -0.75), slot=GOLD))
    return p


# ------------------------------------------------------------------------------------------------ the hands, and what they want

HAND = ('#8f8a78', '#a29c86', '#7f7c6b')


def hands():
    # A stone hand, palm down, fingers toward -z; each piece's origin is the joint it turns on. Two metres of it.
    c = [hexc(q) for q in HAND]
    m = [stone((1.22, 0.46, 1.16), (0, 0, -0.55), 0.35, 3, bevel=0.13, inset=0.12, col=c[0], slot=OWN, skip=(), segs=2),
         stone((1.0, 0.3, 0.8), (0, 0.17, -0.5), 0.5, 4, bevel=0.1, inset=0.1, col=c[1], slot=OWN, skip=(), segs=2)]
    for i, x in enumerate((-0.44, -0.15, 0.15, 0.44)):
        m.append(ball(HAND[1], (0.32, 0.3, 0.34), (x, 0.1, -1.05), 2))
    # Heel of the thumb.
    m.append(ball(HAND[0], (0.5, 0.4, 0.75), (0.55, -0.05, -0.35), 3, rot=(0, -0.35, 0)))
    # A spiral cut into its back, glowing.
    pts = [(math.cos(a) * (0.05 + a * 0.026), 0.335, -0.5 + math.sin(a) * (0.05 + a * 0.026)) for a in np.linspace(0, 11, 34)]
    m.append(tube(pts, [0.034] * len(pts), 5, '#ffb03a', glow=1.0, steps=44))
    model('h_palm', m, reach=0.9)
    model('h_wrist', [
        stone((0.8, 0.46, 0.7), (0, 0, 0.3), 0.5, 9, bevel=0.12, col=c[2], slot=OWN, skip=(), segs=2),
        stone((0.72, 0.4, 0.4), (0.03, -0.02, 0.72), 1, 10, bevel=0.08, col=c[0], slot=OWN, skip=()),
        lathe([(0.42, -0.13), (0.5, -0.12), (0.53, 0), (0.5, 0.12), (0.42, 0.13)], 20, '#ffffff', slot=GOLD).scale(1.12, 1, 0.74).turn(rx=math.pi / 2).move(0, 0, 0.32),
    ] + [ball('#ff5a3c', (0.15, 0.15, 0.1), (x, 0.38 - abs(x) * 0.1, 0.32), 2, glow=0.7) for x in (-0.24, 0, 0.24)], reach=0.9)
    # One finger, three bones (scaled for each finger), then the thumb.
    for k, (w, L) in enumerate(((0.29, 0.62), (0.265, 0.46), (0.24, 0.4))):
        p = [stone((w, w * 0.98, L - 0.05), (0, 0, -L / 2), 0.25, 20 + k, bevel=0.075, inset=0.05, col=c[k % 2], slot=OWN, skip=(), segs=2),
             ball('#5a574a', (w * 0.82, w * 0.82, w * 0.82), (0, 0, 0), 2)]
        if k == 0:
            p.append(lathe([(0.15, -0.05), (0.19, -0.04), (0.19, 0.04), (0.15, 0.05)], 14, '#ffffff', slot=GOLD).turn(rx=math.pi / 2).move(0, 0, -0.42))
        if k == 2:
            p.append(box('#e2553f', (w * 0.72, 0.05, 0.24), (0, w * 0.46, -L * 0.72), 0.024))
        model(f'h_f{k}', p, reach=0.5)
    model('h_f0b', [stone((0.29, 0.284, 0.57), (0, 0, -0.31), 0.25, 20, bevel=0.075, inset=0.05, col=c[0], slot=OWN, skip=(), segs=2), ball('#5a574a', (0.24, 0.24, 0.24), (0, 0, 0), 2)], reach=0.5)
    for k, (w, L) in enumerate(((0.36, 0.56), (0.31, 0.46))):
        p = [stone((w, w * 0.95, L - 0.05), (0, 0, -L / 2), 0.25, 30 + k, bevel=0.09, inset=0.05, col=c[1 - k], slot=OWN, skip=(), segs=2), ball('#5a574a', (w * 0.8,) * 3, (0, 0, 0), 2)]
        if k == 1:
            p.append(box('#e2553f', (w * 0.72, 0.05, 0.28), (0, w * 0.44, -L * 0.7), 0.024))
        model(f'h_t{k}', p, reach=0.5)

    # The idol: a fat little gold god with its hands on its cheeks.
    g = dict(slot=GOLD)
    b = [ball('#ffffff', (0.52, 0.46, 0.46), (0, 0.22, 0), 3), ball('#ffffff', (0.66, 0.58, 0.56), (0, 0.62, 0), 3), ball('#ffffff', (0.2, 0.17, 0.17), (0, 0.6, -0.28), 2),
         ball('#ffffff', (0.2, 0.16, 0.26), (-0.17, 0.05, -0.16), 2), ball('#ffffff', (0.2, 0.16, 0.26), (0.17, 0.05, -0.16), 2),
         box('#ffffff', (0.5, 0.09, 0.12), (0, 0.76, -0.23), 0.04, rot=(0.2, 0, 0))]
    for x in (-1, 1):
        b += [tube([(x * 0.24, 0.32, 0), (x * 0.4, 0.36, -0.12), (x * 0.3, 0.5, -0.24)], [0.08, 0.075, 0.075], 8, steps=6), ball('#ffffff', (0.17, 0.17, 0.12), (x * 0.27, 0.53, -0.25), 2), ball('#ffffff', (0.16, 0.24, 0.12), (x * 0.35, 0.64, 0), 2)]
    body = melt(b, 0.024, 2200, 3, col='#ffffff', slot=GOLD)
    p = [body, lathe([(0.3, 0), (0.33, 0.03), (0.3, 0.08), (0.24, 0.1)], 18, **g, col='#ffffff').move(0, -0.06, 0)]
    for x in (-1, 1):
        p.append(ball('#ff3b2a', (0.13, 0.12, 0.06), (x * 0.135, 0.665, -0.262), 2, glow=1.0))
    p.append(box('#3a1206', (0.2, 0.055, 0.04), (0, 0.475, -0.272), 0.015))
    for k in range(5):
        a = (k - 2) * 0.42
        p.append(tube([(math.sin(a) * 0.24, 0.84, 0.02), (math.sin(a) * 0.36, 1.02 - abs(a) * 0.1, 0.03), (math.sin(a) * 0.38, 1.12 - abs(a) * 0.14, 0.03)], [0.07, 0.05, 0.012], 6, '#ffffff', slot=GOLD, steps=4))
    model('idol', p, reach=0.4)

    # Coins, with a hand on them.
    p = [lathe([(0.001, 0.055), (0.29, 0.055), (0.32, 0.085), (0.375, 0.085), (0.4, 0.05), (0.4, -0.05), (0.375, -0.085), (0.32, -0.085), (0.29, -0.055), (0.001, -0.055)], 16, '#ffffff', slot=GOLD)]
    p[0].edge[:] = [[0, 0.1, 0.9, 1, 0.7, 0.7, 1, 0.9, 0.1, 0][i // 16] for i in range(160)]
    for s in (-1, 1):
        for x, y, w, h, t in ((0, -0.05, 0.3, 0.26, 0), (-0.11, 0.14, 0.07, 0.2, 0.12), (-0.035, 0.18, 0.07, 0.25, 0.03), (0.04, 0.17, 0.07, 0.24, -0.03), (0.115, 0.13, 0.07, 0.18, -0.12), (0.2, -0.02, 0.07, 0.18, -0.75)):
            q = Part([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [(3, 2, 1, 0)], slot=GOLD, edge=[1] * 4)
            q.turn(rz=t).move(x - 0.02, y, -0.066)
            p.append(q.turn(rx=math.pi / 2).turn(rx=0 if s > 0 else math.pi))
    model('coin', [q.turn(rx=math.pi / 2) for q in p], reach=0.2)


if __name__ == '__main__':
    import scenery
    GROUPS = dict(path=path, things=things, hands=hands, **scenery.GROUPS)
    args = sys.argv[1:]
    if args and args[0] == '--one':
        random.seed(args[1])
        GROUPS[args[1]]()
        pickle.dump(lib.KIT, open(args[2], 'wb'))
        sys.exit()
    want = args or list(GROUPS)
    tmp = os.environ.get('KIT_TMP', '/tmp/idol-kit')
    os.makedirs(tmp, exist_ok=True)
    jobs = [subprocess.Popen([sys.executable, __file__, '--one', g, f'{tmp}/{g}.pkl']) for g in want]
    bad = [g for g, j in zip(want, jobs) if j.wait()]
    if bad:
        sys.exit('failed: ' + ', '.join(bad))
    for g in GROUPS:
        lib.KIT.update(pickle.load(open(f'{tmp}/{g}.pkl', 'rb')))
    save(os.path.join(HERE, 'kit.bin'))
