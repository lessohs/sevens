"""python3 stage.py <out dir> [draft|final] : the Drydock. Models the place, paints its surfaces and bakes its lighting.
Game space: Y up, the cage floor is y=0, the ship's bow looms at -Z. Metres."""
import sys, os, time, json
import numpy as np, bpy, cv2
from PIL import Image
from glb import Glb
out = sys.argv[1]; FINAL = len(sys.argv) > 2 and sys.argv[2] == 'final'; T0 = time.time(); os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(5); DOCK = -1.3; R = 5.0; oct_ = [np.array([np.cos(a), 0, np.sin(a)]) for a in np.radians(22.5 + 45 * np.arange(8))]
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ------------------------------------------------------------------ geometry
class Geo:
    def __init__(s): s.V, s.F, s.U, s.M, s.S = [], [], [], [], []; s.n = 0
    def add(s, V, F, mat, uv=None, smooth=False):
        V = np.asarray(V, float); F = np.asarray(F)
        if uv is None:
            P = V[F]; n = np.abs(np.cross(P[:, 2] - P[:, 0], P[:, 3 if F.shape[1] > 3 else 1] - P[:, 1 if F.shape[1] > 3 else 0])); a = n.argmax(1); uv = np.empty(P.shape[:2] + (2,)); 
            for k, (i, j) in enumerate(((2, 1), (0, 2), (0, 1))): m = a == k; uv[m] = P[m][:, :, [i, j]]
        s.V.append(V); s.F += [tuple(f + s.n) for f in F]; s.U.append(np.asarray(uv, float).reshape(-1, 2)); s.M += [mat] * len(F); s.S += [smooth] * len(F); s.n += len(V)
    def box(s, c, size, mat, ry=0., rx=0., rz=0.):
        x = np.array([[i, j, k] for i in (-.5, .5) for j in (-.5, .5) for k in (-.5, .5)]) * size; F = np.array([[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]); P = x[F]; uv = np.stack([P[:2][..., [2, 1]], P[2:4][..., [0, 2]], P[4:][..., [0, 1]]]).reshape(6, 4, 2) + rng.random(2) * 3
        for ax, a in ((2, rz), (0, rx), (1, ry)):
            if a: ca, sa = np.cos(a), np.sin(a); i, j = [(1, 2), (2, 0), (0, 1)][ax]; x = x.copy(); x[:, i], x[:, j] = x[:, i] * ca - x[:, j] * sa, x[:, i] * sa + x[:, j] * ca
        s.add(x + c, F, mat, uv)
    def cyl(s, a, b, r, mat, n=8, r2=None, cap=False, smooth=True):
        a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; L = np.linalg.norm(d); d /= L; u = np.cross(d, [0, 1, 0] if abs(d[1]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u); t = np.arange(n + 1) / n * 2 * np.pi; c = np.cos(t)[:, None] * u + np.sin(t)[:, None] * v; V = np.concatenate([a + c * r, b + c * (r if r2 is None else r2)]); i = np.arange(n); F = np.stack([i, i + 1, i + n + 2, i + n + 1], 1); w = max(r * 6.28, .1); uv = np.stack([np.stack([i / n * w, 0 * i], 1), np.stack([(i + 1) / n * w, 0 * i], 1), np.stack([(i + 1) / n * w, 0 * i + L], 1), np.stack([i / n * w, 0 * i + L], 1)], 1); s.add(V, F, mat, uv, smooth)
        if cap:
            for o, cc, rr, fl in ((0, a, r, 1), (1, b, r if r2 is None else r2, -1)): V = np.concatenate([[cc], cc + c * rr]); F = np.stack([0 * i, 0 * i, i + 1, i + 2][::1], 1)[:, [0, 2, 3]][:, ::fl]; s.add(V, F, mat)
    def grid(s, P, mat, uv, smooth=True, flip=False, face=None):
        if face is not None: flip = np.cross(P[0, 1] - P[0, 0], P[1, 1] - P[0, 1]) @ np.asarray(face) < 0 if np.abs(P[0, 1] - P[0, 0]).sum() > 1e-6 else np.cross(P[-1, 1] - P[-1, 0], P[-1, 1] - P[-2, 1]) @ np.asarray(face) < 0
        n, m = P.shape[:2]; i = (np.arange(n - 1)[:, None] * m + np.arange(m - 1)[None]).ravel(); F = np.stack([i, i + 1, i + m + 1, i + m], 1); F = F[:, ::-1] if flip else F; s.add(P.reshape(-1, 3), F, mat, uv.reshape(-1, 2)[F], smooth)
    def truss(s, a, b, w, mat, r=.03, step=.6, up=(0, 1, 0)):
        a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; L = np.linalg.norm(d); d /= L; u = np.cross(d, up); u /= np.linalg.norm(u); v = np.cross(u, d); C = [(-1, -1), (1, -1), (1, 1), (-1, 1)]; at = lambda t, k: a + d * t + (u * C[k % 4][0] + v * C[k % 4][1]) * w / 2; n = max(2, int(round(L / step)))
        for k in range(4): s.cyl(at(0, k), at(L, k), r, mat, 6)
        for i in range(n):
            for k in range(4): t0, t1 = L * i / n, L * (i + 1) / n; s.cyl(at(t0, k + (i % 2)), at(t1, k + 1 - (i % 2)), r * .55, mat, 4)
near, far = Geo(), Geo(); G = near
# -- cage floor: one octagon, its own painted texture
ring = np.array([o * (R + .0) for o in oct_]); n = 12; rad = np.linspace(0, 1, n); P = np.array([[ring[k % 8] * (1 - t) + ring[(k + 1) % 8] * t for t in np.linspace(0, 1, 9)] for k in range(8)])
for k in range(8): pts = P[k][None] * rad[:, None, None]; G.grid(pts, 'floor', pts[..., [0, 2]] * [1, -1] / 10.4 + .5, face=(0, 1, 0))
# -- apron, skirt, lip, underglow
for k in range(8):
    a, b = oct_[k], oct_[(k + 1) % 8]; o = lambda r, y: (a * r + [0, y, 0], b * r + [0, y, 0]); A0, B0 = o(R, 0); A1, B1 = o(5.95, 0); A2, B2 = o(5.95, -.16); A3, B3 = o(5.8, -.16); A4, B4 = o(5.8, DOCK)
    for (p, q, r_, t), m in (((A0, B0, B1, A1), 'deck'), ((A1, B1, B2, A2), 'yellow'), ((A2, B2, B3, A3), 'dark'), ((A3, B3, B4, A4), 'corr')): L = np.linalg.norm(np.subtract(q, p)); H = np.linalg.norm(np.subtract(t, p)); G.add([p, q, r_, t], [[3, 2, 1, 0]], m, np.array([[[0, H], [L, H], [L, 0], [0, 0]]])[:, :, :] + k * 1.7)
    G.cyl(a * 5.86 + [0, -.2, 0], b * 5.86 + [0, -.2, 0], .018, 'led', 6)
# -- posts, pads, rails
for k in range(8):
    a, b = oct_[k] * R, oct_[(k + 1) % 8] * R; G.cyl(a, a + [0, 5.4, 0], .062, 'pipe', 14); G.cyl(a + [0, .12, 0], a + [0, 2.0, 0], .125, 'padr' if k % 2 else 'padk', 18, cap=True)
    for y in (.45, 1.1, 1.7): G.cyl(a + [0, y - .025, 0], a + [0, y + .025, 0], .129, 'dark', 18)
    G.cyl(a + [0, 2.52, 0], a + [0, 2.60, 0], .08, 'pipe', 12, cap=True); G.box(a + [0, .02, 0], (.34, .04, .34), 'steel', ry=-np.arctan2(a[2], a[0]))
    for y, r in ((.07, .034), (2.5, .04)): G.cyl(a + [0, y, 0], b + [0, y, 0], r, 'pipe', 10)
    G.cyl(a + [0, 2.5, 0], a + [0, 2.5, 0] + (b - a) * .001 + [0, .001, 0], .01, 'pipe', 4)
    c, d = (a + b) / 2, (b - a) / np.linalg.norm(b - a); 
    if k == 1:   # the gate
        for t in (-.62, .62): G.cyl(c + d * t + [0, .07, 0], c + d * t + [0, 2.5, 0], .032, 'pipe', 10)
        G.box(c + d * .62 + [0, 1.15, 0], (.12, .2, .12), 'steel', ry=-np.arctan2(d[2], d[0])); G.box(c + d * .68 + [0, 1.05, 0], (.05, .1, .14), 'padr', ry=-np.arctan2(d[2], d[0]))
        for y in (.5, 2.0): G.cyl(c - d * .62 + [0, y - .07, 0], c - d * .62 + [0, y + .07, 0], .05, 'steel', 8)
    # lighting ring overhead: box truss, chains, lamps
    A, B = oct_[k] * 5.0 + [0, 5.55, 0], oct_[(k + 1) % 8] * 5.0 + [0, 5.55, 0]; G.truss(A, B, .34, 'steel', .026, .5); G.cyl(A * [.985, 1, .985] - [0, .2, 0], B * [.985, 1, .985] - [0, .2, 0], .02, 'led', 6)
    if k % 2 == 0: G.cyl(A + [0, .2, 0], np.array([0, 11.5, 0]) + oct_[k] * .5, .022, 'dark', 5)
    m = (A + B) / 2 * [.97, 1, .97]; inn = -oct_[k] - oct_[(k + 1) % 8]; inn /= np.linalg.norm(inn); dirn = inn * .62 + [0, -.8, 0]; dirn /= np.linalg.norm(dirn); base = m + [0, -.42, 0]; G.cyl(base - dirn * .16, base + dirn * .14, .17, 'dark', 14, r2=.23); 
    ux = np.cross(dirn, [0, 1, 0]); ux /= np.linalg.norm(ux); t = np.arange(14) / 14 * 2 * np.pi; vx = np.cross(dirn, ux); q = base + dirn * .13 + (np.cos(t)[:, None] * ux + np.sin(t)[:, None] * vx) * .20; G.add(np.concatenate([[base + dirn * .13], q]), [[0, i + 1, (i + 1) % 14 + 1] for i in range(14)], 'lamp')
# crane block over the ring
G.box((0, 11.9, 0), (.9, .9, .5), 'yellow'); G.cyl((-.3, 12.3, 0), (-.3, 40, 0), .02, 'dark', 5); G.cyl((.3, 12.3, 0), (.3, 40, 0), .02, 'dark', 5)
# steps up to the gate
gc = (oct_[1] + oct_[2]) / 2; ga = np.arctan2(gc[2], gc[0]); gd = gc / np.linalg.norm(gc)
for i in range(5): G.box(gd * (6.0 + .28 * i) + [0, -.15 - i * .23, 0], (.3, .05, 1.5), 'deck', ry=-ga)
for sgn in (-1, 1):
    sd = np.cross(gd, [0, 1, 0]) * sgn * .78; G.cyl(gd * 5.7 + sd + [0, .95, 0], gd * 7.2 + sd + [0, -.25, 0], .024, 'pipe', 8)
    for i in range(3): p = gd * (5.8 + .65 * i) + sd; G.cyl(p + [0, -.2 - i * .5, 0], p + [0, .85 - i * .5, 0], .02, 'pipe', 8)
# clutter around the platform: burning drums, crates, bottles, cases, tyres
DR = [(-6.9, 4.4), (7.1, 3.9), (-6.6, -5.3), (6.8, -5.0)]
def drum(x, z, m='drum', y=DOCK):
    for a, b, r in ((0, .88, .29), (.28, .31, .303), (.57, .60, .303), (.86, .89, .30)): G.cyl((x, y + a, z), (x, y + b, z), r, m, 20)
for x, z in DR: G.box((x, DOCK + .22, z), (.95, .44, .95), 'wood', ry=rng.random()); drum(x, z, 'drum', DOCK + .44)
for x, z in ((8.6, 1.2), (8.9, .4), (-8.8, -.8), (-9.4, 1.4), (9.2, -7.0)): drum(x, z)
for x, z, s_, m in ((-8.4, 6.4, 1.1, 'wood'), (-7.6, 7.3, .8, 'wood'), (8.2, 6.6, 1.2, 'wood'), (8.9, 7.8, .9, 'dark'), (-9.3, -4.0, 1.3, 'yellow'), (9.4, -2.6, 1.2, 'wood')): G.box((x, DOCK + s_ / 2, z), (s_ * 1.2, s_, s_), m, ry=rng.random() * 3)
for i in range(5): G.cyl((-9.8 + i * .26, DOCK, -2.2), (-9.8 + i * .26, DOCK + 1.35, -2.2), .11, 'padr' if i % 2 else 'pipe', 12, cap=True)

G = far
def plane(x0, x1, z0, z1, y, mat, step=2.5):
    X = np.linspace(x0, x1, max(2, int(abs(x1 - x0) / step) + 1)); Z = np.linspace(z0, z1, max(2, int(abs(z1 - z0) / step) + 1)); P = np.stack(np.broadcast_arrays(X[:, None], y, Z[None]), -1); G.grid(P, mat, P[..., [0, 2]], False, face=(0, 1, 0))
def wall(p0, p1, y0, y1, mat, face, step=3):
    p0, p1 = np.array(p0, float), np.array(p1, float); L = np.linalg.norm(p1 - p0); u = np.linspace(0, 1, max(2, int(L / step) + 1)); v = np.linspace(y0, y1, max(2, int((y1 - y0) / step) + 2)); P = np.zeros((len(u), len(v), 3)); P[..., 0] = (p0[0] + (p1[0] - p0[0]) * u)[:, None]; P[..., 2] = (p0[1] + (p1[1] - p0[1]) * u)[:, None]; P[..., 1] = v[None]; G.grid(P, mat, np.stack([np.broadcast_to((u * L)[:, None], P.shape[:2]), P[..., 1]], -1), False, face=face)
Z0, Z1 = -62, 21; plane(-12, 12, Z0, Z1, DOCK, 'wetcon'); ST, SD, SR = 8, 1.2, .95
for sx in (-1, 1):
    for i in range(ST):
        x = 12 + i * SD; wall((sx * x, Z0), (sx * x, Z1), DOCK + i * SR, DOCK + (i + 1) * SR, 'concrete', (-sx, 0, 0)); a, b = sorted((sx * x, sx * (x + SD))); plane(a, b, Z0, Z1, DOCK + (i + 1) * SR, 'concrete')
    top = DOCK + ST * SR; X = 12 + ST * SD; a, b = sorted((sx * X, sx * 60)); plane(a, b, Z0, 60, top, 'wetcon', 8)
    for z in np.arange(-40, 20, 2.4): G.cyl((sx * (X + .3), top, z), (sx * (X + .3), top + 1.1, z), .03, 'yellow', 6)
    for y in (.55, 1.1): G.cyl((sx * (X + .3), top + y, -40), (sx * (X + .3), top + y, 20), .028, 'yellow', 6)
    for z in (-9.5, 9.5):    # floodlight masts
        x = sx * (X + 1.4); G.truss((x, top, z), (x, top + 9, z), .7, 'steel', .045, 1.0, up=(0, 0, 1)); G.box((x - sx * .4, top + 9.2, z), (.3, 1.5, 3.4), 'dark')
        for i in range(4):
            for j in range(2): c = np.array([x - sx * .57, top + 8.85 + j * .7, z - 1.2 + i * .8]); G.box(c, (.02, .5, .6), 'lamp')
    # sheds, containers
    for z, w, h, m in ((-30, 14, 7, 'corr'), (-12, 9, 5, 'corr'), (6, 12, 8, 'corr'), (26, 14, 6, 'corr')): G.box((sx * 38, top + h / 2, z), (10, h, w), m)
    for i, (z, l) in enumerate(((-18, 1), (-15.2, 2), (1, 2), (4, 1), (13.5, 2))):
        for j in range(l): G.box((sx * 27, top + 1.3 + j * 2.6, z), (6.1, 2.6, 2.44), ['contr', 'contb', 'contr', 'contb', 'conto'][(i + j) % 5])
    for z in (-14, -2, 10): G.cyl((sx * (X + .8), top, z), (sx * (X + .8), top + 4.6, z), .06, 'dark', 8); G.box((sx * (X + .4), top + 4.6, z), (.9, .12, .3), 'dark'); G.box((sx * (X + .3), top + 4.52, z), (.6, .05, .22), 'lampo')
# the gate that holds the sea back
wall((-22, Z1), (22, Z1), DOCK, 7.6, 'rust', (0, 0, -1))
for x in np.arange(-20, 21, 2.5): G.box((x, 3, Z1 - .2), (.22, 9, .5), 'rust')
for y in (1.2, 3.6, 6.0): G.box((0, y, Z1 - .25), (43, .25, .6), 'rust')
G.box((0, 7.7, Z1), (44, .2, 1.8), 'deck')
# scaffold stands in front of the gate, two decks
for lv, (z, y) in enumerate(((13.2, .4), (15.4, 2.4), (17.6, 4.4))):
    G.box((0, y, z), (18, .08, 2.1), 'wood')
    for x in np.arange(-9, 9.1, 2.25): G.cyl((x, DOCK, z - 1), (x, y + 1.15, z - 1), .03, 'pipe', 6); G.cyl((x, DOCK, z + 1), (x, y + 1.15, z + 1), .03, 'pipe', 6)
    for x in np.arange(-9, 8.9, 2.25): G.cyl((x, DOCK, z - 1), (x + 2.25, y, z - 1), .022, 'pipe', 5)
    for h in (.6, 1.12): G.cyl((-9, y + h, z - 1), (9, y + h, z - 1), .028, 'pipe', 6)
# the ship: MV MERCY
BH, HT = 8.2, 13.5
def half(s, h):
    t = h / HT; L = 24 - 13.5 * t ** 1.2; b = BH * (1 - np.exp(-(np.maximum(s, 0) / L) * 2.3)) ** (.95 - .15 * t); return np.maximum(b * np.sqrt(np.clip(1 - (1 - np.clip(h / 2.6, 0, 1)) ** 2, .0, 1)) , 0) + .05
stem = lambda h: -11.2 + 3.0 * (h / HT) ** 1.7
hh = np.concatenate([np.linspace(0, 2.6, 9) , np.linspace(3.2, HT, 22)]); ss = 46 * np.linspace(0, 1, 70) ** 1.8
S_, H_ = np.meshgrid(ss, hh, indexing='ij'); KY = DOCK + 1.15
for sx in (-1, 1):
    P = np.stack([sx * half(S_, H_), KY + H_, stem(H_) - S_], -1); u = np.linspace(0, 1, 70)[:, None] * np.ones_like(S_); u = (S_ / 46) ** (1 / 1.8); G.grid(P, 'hull', np.stack([u, (.5 if sx > 0 else 0) + (H_ / HT) * .498 + .001], -1), True, flip=sx > 0)
    b = half(ss, HT); P = np.stack([np.stack([sx * b, 0 * b + KY + HT, stem(HT) - ss], -1), np.stack([sx * b, 0 * b + KY + HT + 1.1, stem(HT) - ss + .25], -1)], 1); G.grid(P, 'hullw', np.stack([np.stack([ss, 0 * ss], -1), np.stack([ss, 0 * ss + 1.1], -1)], 1), True, flip=sx > 0)
    # the stem bar, and an anchor in its pipe
    if sx > 0:
        for a, b in zip(hh[:-1], hh[1:]): G.cyl((0, KY + a, stem(a) + .02), (0, KY + b, stem(b) + .02), .13, 'bulb' if b < 5 else 'dark', 10)
    s0, h0 = 3.6, 9.2; c = np.array([sx * (half(np.array(s0), h0) + .12), KY + h0, stem(h0) - s0]); G.cyl(c, c + [sx * .25, -.1, .1], .55, 'dark', 16, cap=True); G.box(c + [sx * .28, -.75, .12], (.22, 1.7, .22), 'rust', rz=sx * .2); G.box(c + [sx * .25, -1.5, .12], (.28, .3, 1.7), 'rust')
    for e in (-1, 1): G.box(c + [sx * .3, -1.2, .12 + e * .78], (.24, .75, .3), 'rust', rx=e * -.35)
th, ph = np.meshgrid(np.linspace(0, np.pi, 26), np.linspace(0, 2 * np.pi, 33), indexing='ij'); P = np.stack([1.45 * np.sin(th) * np.cos(ph), 2.15 + KY + 1.75 * np.sin(th) * np.sin(ph), -13.4 + 4.6 * np.cos(th)], -1); G.grid(P, 'bulb', np.stack([ph * 1.2, th * 2], -1), True, flip=True)
for z in np.arange(-13.5, -50, -2.2): G.box((0, DOCK + .55, z), (1.7, 1.1, .9), 'wood')
for z in np.arange(-22, -50, -4.4):
    for sx in (-1, 1): G.box((sx * 4.6, DOCK + .8, z), (1.4, 1.6, 1.0), 'wood')
# staging on the hull and shores bracing it
for sx in (-1, 1):
    for i, z in enumerate((-17, -22, -27)): b = half(np.array(stem(6.) - z), 6.); G.cyl((sx * (b + .1), KY + 6, z), (sx * 12.6, DOCK + 1.9, z + .8), .16, 'wood', 10)
    for y in (2.6, 4.8): G.box((sx * 6.9, y, -20), (1.1, .06, 9), 'wood'); G.cyl((sx * 7.4, y + 1.0, -24.5), (sx * 7.4, y + 1.0, -15.5), .025, 'pipe', 5)
    for z in np.arange(-24.4, -15, 2.2): G.cyl((sx * 7.4, DOCK, z), (sx * 7.4, 5.9, z), .03, 'pipe', 6)
# tower crane
top = DOCK + ST * SR; G.truss((30, top, -24), (30, top + 36, -24), 1.8, 'yellow', .10, 2.2, up=(0, 0, 1)); G.truss((41, top + 36.8, -30), (-8, top + 36.8, -3), 1.3, 'yellow', .08, 1.8); G.box((38, top + 35.8, -28.4), (2.5, 2, 2.5), 'concrete'); G.box((30.8, top + 34.6, -24.5), (1.8, 2, 1.8), 'dark'); G.truss((30, top + 36, -24), (30, top + 43, -24), 1.0, 'yellow', .07, 1.8, up=(0, 0, 1))
print('geometry', near.n, far.n, round(time.time() - T0, 1), flush=True)

# ------------------------------------------------------------------ painted surfaces
def noise(n, beta, seed, lo=0, sx=1., sy=1., m=None):
    m = m or n; r = np.random.default_rng(seed); f = np.fft.rfft2(r.standard_normal((n, m))); fy = np.fft.fftfreq(n)[:, None] * n * sy; fx = np.fft.rfftfreq(m)[None] * m * sx; k = np.hypot(fx, fy); k[0, 0] = 1; f *= k ** (-beta) * (k > lo); a = np.fft.irfft2(f, (n, m)); a -= a.mean(); return a / (a.std() + 1e-9)
def cells(n, count, seed):
    """Tiling cell noise: distance to the nearest and second-nearest point, and which one."""
    from scipy.spatial import cKDTree
    p = np.random.default_rng(seed).random((count, 2)) * n; P = np.concatenate([p + [i * n, j * n] for i in (-1, 0, 1) for j in (-1, 0, 1)]); y, x = np.mgrid[:n, :n]; d, i = cKDTree(P).query(np.stack([x.ravel(), y.ravel()], 1), 2, workers=-1); return d[:, 0].reshape(n, n), d[:, 1].reshape(n, n), (i[:, 0] % count).reshape(n, n)
mix = lambda a, b, t: a * (1 - t[..., None]) + b * t[..., None]; hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255.
def save(name, c, h, r, m=0., ns=2., wrap=True, wet=None, size=None):
    d = lambda ax: (np.roll(h, -1, ax) - np.roll(h, 1, ax)) * ns; nx, ny = -d(1), d(0); z = np.ones_like(nx); L = np.sqrt(nx * nx + ny * ny + 1); N = np.stack([nx / L, ny / L, z / L], -1) * .5 + .5; o = lambda a, q, s: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{out}/{name}_{s}.webp', quality=q, method=5)
    o(c, 84, 'c'); o(N, 88, 'n'); M = np.stack([np.zeros_like(h) if wet is None else wet, np.broadcast_to(r, h.shape), np.broadcast_to(m, h.shape)], -1); o(M, 84, 'm')
RUST = [hexc(x) for x in ('#1c0e08', '#3a1c0f', '#5e3218', '#85522a')]
def rusty(n1, n2): c = mix(np.broadcast_to(RUST[0], n1.shape + (3,)), RUST[1], sm(-1.2, .2, n1)); c = mix(c, RUST[2], sm(.1, 1.5, n1 * .6 + n2 * .7)); return mix(c, RUST[3], sm(1.3, 2.6, n2 + n1 * .4))
N = 1024
def surfaces():
    a, b, c_, d = noise(N, 1.6, 1), noise(N, 1.0, 2), noise(N, .5, 3), noise(N, 1.9, 4, sx=6)
    pits = sm(1.9, 2.8, noise(N, .8, 5, 20)); cr0, cr1, _ = cells(N, 26, 6); warpd = cr1 - cr0 + 10 * noise(N, 1.4, 8); crack = sm(2.2, .3, np.abs(warpd)) * sm(.2, 1., a)
    y, x = np.mgrid[:N, :N] / N; form = np.minimum(np.abs(((y * 2) % 1) - .5) * 2, 1); joint = sm(.985, 1., 1 - np.abs(((y * 2) % 1) - .5) * 2 + .0) 
    base = mix(np.broadcast_to(hexc('#6d6a64'), (N, N, 3)), hexc('#8d8981'), sm(-1.5, 1.5, a + b * .5)); base = mix(base, hexc('#3b3833'), sm(.3, 2.2, d + a * .4) * .8); base = mix(base, hexc('#5a3a22'), sm(1.2, 2.6, noise(N, 1.7, 9, sx=9)) * .6); base *= (1 - .6 * pits - .6 * crack)[..., None] * (.93 + .05 * c_)[..., None]
    save('concrete', base, b * .12 + c_ * .05 - pits * .9 - crack * 1.0, np.clip(.86 - .25 * sm(.3, 2.2, d), .3, 1), ns=1.3)
    pud = sm(.15, .7, noise(N, 2.1, 10) + .15 * b); w = mix(base * .62, base * .30, pud); save('wetcon', w, (b * .12 + c_ * .05 - pits * .7) * (1 - pud), .72 - .66 * pud, ns=1.2, wet=pud)
    save('rust', rusty(a, b) * (.8 + .1 * c_)[..., None], b * .3 + c_ * .15, .78 + .06 * b, .15, 1.2)
    def paint(name, col, amt, seed, extra=None, met=0., rough=.42):
        n1, n2 = noise(N, 1.5, seed), noise(N, .9, seed + 1); chip = sm(amt, amt + .25, n1 + n2 * .55); run = sm(.9, 2.4, noise(N, 1.6, seed + 2, sx=10) + .4 * n1); h = (1 - chip) * .8 + n2 * .06 * (1 + chip * 3); c = np.broadcast_to(hexc(col), (N, N, 3)) * (.88 + .07 * n2 + .05 * a)[..., None]; c = mix(c, RUST[1] * .9, run * .65); c = mix(c, rusty(n1, n2), chip)
        if extra is not None: h = h + extra
        save(name, c, h, np.clip(rough + .12 * n2 * .5 + chip * .35 + run * .2, .1, 1), met * (1 - chip), ns=1.6)
    cor = np.sin(x * 2 * np.pi * 10) * 6; paint('corr', '#3c4a4c', 1.0, 20, cor); paint('contr', '#7a1f16', 1.3, 24, cor); paint('contb', '#1c3a5a', 1.3, 27, cor); paint('conto', '#a34f12', 1.2, 30, cor); paint('yellow', '#b98a14', 1.05, 33); paint('hullw', '#a9a498', .6, 36); paint('drum', '#2b3a44', .35, 39); paint('bulb', '#6a1a12', .9, 42)
    # tread plate
    k = 16; u, v = x * k, y * k; ci = (np.floor(u) + np.floor(v)) % 2; fu, fv = u % 1 - .5, v % 1 - .5; p, q = np.where(ci > 0, fu + fv, fu - fv), np.where(ci > 0, fu - fv, fu + fv); bar = sm(1.0, .75, np.hypot(p / .62, q / .15)); wear = sm(.2, 1.6, a + b * .4); c = mix(np.broadcast_to(hexc('#3a3b3d'), (N, N, 3)), RUST[1], sm(.5, 2, b + a * .3) * .8); c = mix(c, hexc('#8a8a88'), bar * wear * .8); save('deck', c, bar * 2.6 + c_ * .05, .5 - .2 * bar * wear + .1 * sm(.5, 2, b), .75, 1.5)
    # planks
    pl = np.floor(y * 8); g = np.minimum(y * 8 % 1, 1 - y * 8 % 1); gr = noise(N, 1.1, 50, sy=.09) ; tint = np.random.default_rng(3).random(8)[pl.astype(int)]; c = mix(np.broadcast_to(hexc('#4a3a2a'), (N, N, 3)), hexc('#7c6a52'), np.clip(.35 + .25 * gr + (tint - .5) * .5, 0, 1)) * (.35 + .65 * sm(0, .05, g))[..., None]; c = mix(c, hexc('#1c1713'), sm(.6, 2, a) * .6); save('wood', c, gr * .25 + sm(0, .04, g) * 3, .8 - .2 * sm(.6, 2, a), 0, 1.1)
    # galvanised pipe and grey steel, padding, rubber
    d0, d1, ci = cells(N, 900, 60); sp = np.random.default_rng(4).random(900)[ci]; c = np.broadcast_to(hexc('#8b9094'), (N, N, 3)) * (.78 + .28 * sp + .04 * c_)[..., None]; c = mix(c, RUST[1], sm(1.5, 2.6, a + b * .5)); save('pipe', c, sp * .3 + c_ * .05, .34 + .14 * sp + .3 * sm(1.5, 2.6, a + b * .5), .9, .8); save('steel', c * .45, sp * .2 + b * .1, .5 + .1 * sp, .8, .8)
    vin = noise(N, .7, 61, 30) * .25; crease = -sm(3, .5, np.abs(cr1 - cr0)) * 1.2
    for nm, col in (('padr', '#7e0f0f'), ('padk', '#17181a')): save(nm, mix(np.broadcast_to(hexc(col), (N, N, 3)) * (1 + .08 * b)[..., None], hexc('#5a5048') * .7, sm(1.1, 2.4, b + a * .5) * .5), vin + crease, .42 + .06 * b, 0, 1.)
    save('dark', np.broadcast_to(hexc('#141516'), (N, N, 3)) * (1 + .2 * b)[..., None], b * .15, .55 + .08 * b, .2, 1.)
from paint import text_img
def text(s, h, font): 
    return text_img(s, dict(black='/usr/share/fonts/opentype/inter/Inter-Black.otf', bold='/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf')[font], h, 8)
def stamp(img, t, cx, cy, w, angle=0., flip=False):
    """Paints mask t, w pixels wide, onto mask img."""
    H, W = img.shape; t = t[:, ::-1] if flip else t; k = w / t.shape[1]; c, s = np.cos(angle) * k, np.sin(angle) * k; M = np.array([[c, -s, cx - c * t.shape[1] / 2 + s * t.shape[0] / 2], [s, c, cy - s * t.shape[1] / 2 - c * t.shape[0] / 2]]); return np.maximum(img, cv2.warpAffine(t.astype(np.float32), M, (W, H), flags=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR))
def floor_tex(n):
    y, x = np.mgrid[:n, :n]; X, Z = (x / n - .5) * 10.4, (y / n - .5) * 10.4   # texture row 0 = +Z in uv flipped space; checked in the viewer
    r_ = np.maximum.reduce([X * np.cos(a) + Z * np.sin(a) for a in np.radians(45 * np.arange(8))]); rc = np.hypot(X, Z); a, b, c_ = noise(n, 1.6, 70), noise(n, 1.0, 71), noise(n, .45, 72)
    px = np.floor(X / 1.6 + 50); fx, fz = np.abs((X / 1.6 + 50) % 1 - .5) * 1.6, np.abs((Z / 2.4 + 50 + .5 * (px % 2)) % 1 - .5) * 2.4; seam = np.minimum(.8 - fx, 1.2 - fz); weld = sm(.030, .012, seam); per = np.where(.8 - fx < 1.2 - fz, Z, X); riv = np.zeros((n, n)); s1 = np.abs(seam - .075); along = np.abs((per / .16) % 1 - .5) * .16; riv = sm(.020, .013, np.hypot(s1, along))
    pr = np.random.default_rng(9).random((60, 60)); pt = pr[(px % 60).astype(int), (np.floor(Z / 2.4 + 50 + .5 * (px % 2)) % 60).astype(int)]
    scr = np.zeros((n, n), np.float32); rr = np.random.default_rng(11)
    for _ in range(900): p = rr.random(2) * n; an = rr.random() * 7; L = rr.exponential(.022) * n; q = p + np.array([np.cos(an), np.sin(an)]) * L; cv2.line(scr, tuple(p.astype(int).tolist()), tuple(q.astype(int).tolist()), float(rr.random() * .8 + .2), 1 + int(rr.random() < .12), cv2.LINE_AA)
    c = np.broadcast_to(hexc('#34383b'), (n, n, 3)) * (.8 + .35 * pt + .05 * b)[..., None]; wear = sm(.1, 1.5, a + .5 * b + .9 * np.exp(-(rc / 2.6) ** 2)); c = mix(c, hexc('#6f7376'), wear * .5)
    M = np.zeros((n, n), np.float32); ringm = sm(.03, .015, np.abs(rc - 1.62)) + sm(.012, .006, np.abs(rc - 1.76)); M = np.maximum(M, ringm); u = n / 10.4
    M = stamp(M, text('MERCY', 300, 'black'), n / 2, n / 2 - .36 * u, 2.35 * u); M = stamp(M, text('RULE', 300, 'black'), n / 2, n / 2 + .42 * u, 1.75 * u)
    for k in range(8): an = np.radians(45 * k + 90); t = text(['THE DRYDOCK', 'NO MERCY', 'BERTH 9', 'NO MERCY'][k % 4], 160, 'bold'); M = stamp(M, t, n / 2 + np.cos(an) * 3.85 * u, n / 2 + np.sin(an) * 3.85 * u, [1.9, 1.5, 1.2, 1.5][k % 4] * u, an - np.pi / 2)
    haz = sm(4.16, 4.19, r_) * sm(4.50, 4.47, r_); ang = np.arctan2(Z, X); tang = np.zeros((n, n)); 
    for k in range(8): m = np.abs((ang - np.radians(45 * k) + np.pi) % (2 * np.pi) - np.pi) <= np.radians(22.6); tang[m] = (-X * np.sin(np.radians(45 * k)) + Z * np.cos(np.radians(45 * k)))[m]
    st = ((tang + r_) / .32) % 1 < .5; keep = 1 - sm(.55, 1.15, a * .5 + b * .75 + scr * .6 + .5 * np.exp(-(rc / 1.9) ** 2)); c = mix(c, np.where(st[..., None], hexc('#b8860f'), hexc('#121212')) * 1., haz * keep * .92); c = mix(c, hexc('#c9c4b8'), M * keep * .82)
    ru = sm(.9, 2.2, noise(n, 1.5, 74) + .5 * sm(.12, .0, seam)); c = mix(c, rusty(a, b), ru * .85); c *= (1 - .55 * weld * .6 - .35 * sm(.10, 0, seam) * .5)[..., None]
    bl = np.zeros((n, n), np.float32)   # old blood nobody mopped up
    for _ in range(46):
        p = rr.normal(0, .17, 2) * n + n / 2; s_ = rr.exponential(.010) * n
        for _ in range(int(6 + rr.random() * 22)): q = p + rr.normal(0, 1, 2) * s_ * 2.2; cv2.circle(bl, tuple(q.astype(int).tolist()), max(1, int(rr.exponential(.10) * s_ + n * .0006)), float(.35 + rr.random() * .5), -1, cv2.LINE_AA)
    bl = cv2.GaussianBlur(bl, (0, 0), n / 1500) * (.75 + .2 * b); c = mix(c, hexc('#2c0605'), np.clip(bl, 0, .9)); pud = sm(.35, .95, noise(n, 2.2, 77) + .10 * b - .5 * riv + .35 * sm(.25, .0, seam))
    c *= (1 - .45 * pud)[..., None]; h = (pt * .8 + riv * 5 + weld * 2.2 - scr * .5 + c_ * .10 + b * .10) * (1 - .85 * pud) * n / 2048; save('floor', c, h, np.clip(.46 + .10 * b - .12 * wear + ru * .3 + .12 * M * keep, .12, 1) * (1 - pud) + .035 * pud, np.clip(.85 - ru - haz * keep * .8 - M * keep * .7 - bl, 0, 1), 1.0, wet=pud)
def hull_tex(n):
    o = []
    for side in (0, 1):
        H = n // 2; v, u = np.mgrid[:H, :n]; h = (1 - v / H) * HT; s = (u / n) ** 1.8 * 46; a, b, c_ = [noise(H, q, 80 + 7 * side + i, m=n) for i, q in enumerate((1.6, 1.0, .5))]; run = noise(H, 1.5, 90 + side, sx=.55, sy=.06, m=n) if 0 else cv2.GaussianBlur(noise(H, .7, 91 + side, 6, m=n).astype(np.float32), (0, 0), sigmaX=1.2, sigmaY=H / 14); run = run / run.std()
        c = np.broadcast_to(hexc('#15191d'), (H, n, 3)) * (.9 + .12 * a)[..., None]; wl = 5.0 + .02 * a; red = np.broadcast_to(hexc('#5e1710'), (H, n, 3)) * (.85 + .12 * a + .06 * b)[..., None]; c = mix(c, red, sm(wl + .02, wl - .02, h)); c = mix(c, hexc('#b7b2a6') * .8, sm(.02, 0, np.abs(h - 5.08) - .06)); c = mix(c, hexc('#30402a') * .7, sm(5.0, 4.2, h) * sm(.2, 1.5, b + a * .3) * sm(2.2, 4.4, h) * .7)
        M = np.zeros((H, n), np.float32); px = lambda s_: (s_ / 46) ** (1 / 1.8) * n; py = lambda h_: (1 - h_ / HT) * H; t = text('MERCY', 300, 'black')
        # lettering follows the uneven texture scale along the bow
        hs, s0, s1 = 1.7, 5.4, 12.6; U = (s - s0) / (s1 - s0); Vv = (9.9 + hs / 2 - h) / hs; U = U if side else 1 - U; mx = (np.clip(U, -.1, 1.1) * t.shape[1]).astype(np.float32); my = (np.clip(Vv, -.1, 1.1) * t.shape[0]).astype(np.float32); M = cv2.remap(t.astype(np.float32), mx, my, cv2.INTER_LINEAR, borderValue=0)
        for i in range(2, 9):
            t = text(str(i), 80, 'bold'); hc, sc = i * .95, 1.5; U = (s - sc) / .42 + .5; Vv = (hc + .22 - h) / .44; U = U if side else 1 - U; M = np.maximum(M, cv2.remap(t.astype(np.float32), (np.clip(U, -.1, 1.1) * t.shape[1]).astype(np.float32), (np.clip(Vv, -.1, 1.1) * t.shape[0]).astype(np.float32), cv2.INTER_LINEAR))
        c = mix(c, hexc('#cfcabd'), M * (1 - sm(.7, 1.5, a * .6 + b * .7)) * .9); chip = sm(1.75, 2.1, a * .8 + .8 * b + .3 * sm(5.6, 4.6, h)); st = sm(.7, 2.4, run + .35 * a) ; anch = sm(1.0, 0., np.abs(s - 3.6) - .1) * sm(9.0, 8.4, h) * sm(3.0, 8.0, h); st = np.clip(st + anch * (.8 + .3 * run), 0, 1); c = mix(c, RUST[1], st * .72); c = mix(c, RUST[2], st * sm(.3, 1.8, b + run * .3) * .55); c = mix(c, rusty(a, b), chip)
        ply = np.minimum(np.abs((h / 2.25) % 1 - .5) * 2.25, 9); seam = sm(.03, .0, 1.125 - np.abs((h / 2.25) % 1 - .5) * 2.25) + sm(.03, 0, (.5 - np.abs((s / 6 + .5 * (np.floor(h / 2.25) % 2)) % 1 - .5)) * 6); hh_ = noise(H, 2.2, 95, m=n) * 3.2 + seam * 1.2 - chip * .8 + b * .1; c *= (1 - .3 * np.clip(seam, 0, 1))[..., None]; o.append((c, hh_, np.clip(.44 + .08 * b + chip * .35 + st * .25, .1, 1)))
    # v grows upwards: port half (v 0-.5) is the lower half of the picture
    save('hull', *(np.concatenate([o[1][i], o[0][i]]) for i in range(3)), 0., 1.0)
if 'notex' not in sys.argv: surfaces(); floor_tex(4096 if FINAL else 2048); hull_tex(2048); print('surfaces', round(time.time() - T0, 1), flush=True)
if 'texonly' in sys.argv: sys.exit()

# ------------------------------------------------------------------ baking
ALB = dict(floor='#3c3c3a', deck='#46403a', yellow='#8a6a18', dark='#141516', corr='#3c4040', led='#000000', pipe='#75787a', padr='#5a1010', padk='#17181a', steel='#3c3e40', lamp='#000000', lampo='#000000', wood='#5a4a38', drum='#4a3428', concrete='#6a665f', wetcon='#3a3834', rust='#54301c', hull='#2a2422', hullw='#8a8478', bulb='#4a1810', contr='#5a2018', contb='#22384c', conto='#7a4218')
KEYS = [dict(p=(2.6, 6.2, 4.4), t=(0, .9, 0), c=(1, .90, .76), i=230, a=36, s=1), dict(p=(-4.2, 5.6, -3.6), t=(0, 1.1, 0), c=(.52, .72, 1), i=210, a=36, s=1), dict(p=(4.4, 5.4, -3.8), t=(0, 1.1, 0), c=(1, .55, .22), i=150, a=36, s=0)]
if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.threads_mode = 'AUTO'; Zup = lambda p: (p[0], -p[2], p[1])
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.10, .15, .26, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .16
    mats = {}
    def mat(n):
        if n in mats: return mats[n]
        m = bpy.data.materials.new(n); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfDiffuse'); b.inputs[0].default_value = (*(hexc(ALB[n]) ** 2.2), 1); nt.links.new(b.outputs[0], o.inputs[0])
        if n in ('lamp', 'lampo', 'led'): e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = dict(lamp=(1, .92, .8, 1), lampo=(1, .5, .14, 1), led=(.35, .75, 1, 1))[n]; e.inputs[1].default_value = dict(lamp=2., lampo=6., led=9.)[n]; nt.links.new(e.outputs[0], o.inputs[0])
        mats[n] = m; return m
    obs = {}
    for nm, g in (('near', near), ('far', far)):
        V = np.concatenate(g.V); me = bpy.data.meshes.new(nm); me.from_pydata([Zup(v) for v in V], [], [list(map(int, f)) for f in g.F]); names = sorted(set(g.M)); [me.materials.append(mat(x)) for x in names]; me.polygons.foreach_set('material_index', [names.index(x) for x in g.M]); me.polygons.foreach_set('use_smooth', g.S); uv = me.uv_layers.new(name='UV'); uv.data.foreach_set('uv', np.concatenate(g.U).astype(np.float32).ravel()); lm = me.uv_layers.new(name='LM'); me.uv_layers.active = lm; ob = bpy.data.objects.new(nm, me); sc.collection.objects.link(ob); obs[nm] = ob
        for o in bpy.data.objects: o.select_set(o is ob)
        bpy.context.view_layer.objects.active = ob; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.2, island_margin=.0012 if nm == 'near' else .0008, area_weight=0, scale_to_bounds=False, correct_aspect=False)
        if nm == 'near':   # the floor gets more than its share
            bpy.ops.object.mode_set(mode='OBJECT'); a = np.zeros(len(me.loops) * 2, np.float32); me.uv_layers['LM'].data.foreach_get('uv', a); a = a.reshape(-1, 2); fm = np.zeros(len(me.polygons), np.int32); me.polygons.foreach_get('material_index', fm); lt = np.zeros(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', lt); isf = np.repeat(fm == names.index('floor'), lt); vi = np.zeros(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi)
            a *= .72; rest = a[~isf]; hi = V[vi[isf]][:, [0, 2]] / 10.2 + .5; keep = a.copy(); s_ = .5; keep[~isf] = rest / .72 * [1, .5]; keep[isf] = hi * [.5, .5] + [.0, .5]; me.uv_layers['LM'].data.foreach_set('uv', keep.ravel()); 
        else: bpy.ops.object.mode_set(mode='OBJECT')
    print('unwrap', round(time.time() - T0, 1), flush=True)
    from mathutils import Vector
    def light(kind, p, c, power, t=None, size=1., spot=None, key=False):
        l = bpy.data.lights.new('l', kind); l.color = c; l.energy = power
        if kind == 'AREA': l.size = size
        else: l.shadow_soft_size = size
        if spot: l.spot_size = np.radians(spot * 2); l.spot_blend = .6
        o = bpy.data.objects.new('key' if key else 'fill', l); o.location = Zup(p); sc.collection.objects.link(o)
        if t is not None: o.rotation_euler = (Vector(Zup(t)) - Vector(Zup(p))).to_track_quat('-Z', 'Y').to_euler()
        return o
    keys = [light('SPOT', k['p'], k['c'], k['i'] * 4 * np.pi ** 2, k['t'], .15, k['a'], True) for k in KEYS]; F = []; X = 12 + ST * SD
    for sx in (-1, 1):
        for z, c, e in ((-9.5, (.72, .84, 1), 9000), (9.5, (1, .80, .55), 6000)): F.append(light('SPOT', (sx * (X + .7), 15.4, z), c, e * 3, (0, 1, -14 if z < 0 else 2), .8, 34))
        for z in (-14, -2, 10): F.append(light('POINT', (sx * (X + .3), 10.7, z), (1, .52, .16), 900, size=.3))
        F.append(light('SPOT', (sx * 10.5, DOCK + .5, -8), (.55, .75, 1), 9000, (sx * 3.5, 9, -17), .5, 40))
    for x, z in DR: F.append(light('POINT', (x, DOCK + 1.75, z), (1, .42, .10), 320, size=.25))
    F.append(light('AREA', (0, 5.2, 0), (.75, .86, 1), 420, (0, 0, 0), 6)); F.append(light('SPOT', (0, 10, 19), (1, .75, .45), 9000, (0, 1, 12), .6, 50)); F.append(light('POINT', (5.5, 2.5, -19), (.5, .7, 1), 500, size=.2))
    if 'view' in sys.argv:
        cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.angle = np.radians(95); sc.render.resolution_x, sc.render.resolution_y = 800, 450; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = 1.0
        for i, (p, t) in enumerate((((0, 1.65, 3.2), (0, 2.0, -5)), ((0, 1.65, -3.2), (0, 1.6, 5)), ((-9, 5, 12), (0, 1.5, -4)))): co.location = Zup(p); co.rotation_euler = (Vector(Zup(t)) - Vector(Zup(p))).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{out}/../_view{i}.png'; bpy.ops.render.render(write_still=True)
        print('view', round(time.time() - T0, 1)); sys.exit()
    SZ, SP = ((2048, 160) if FINAL else (1024, 40)); sc.cycles.max_bounces = 5; sc.cycles.diffuse_bounces = 5; sc.cycles.sample_clamp_indirect = 8; sc.render.bake.margin = 6; sc.render.bake.use_clear = True; RANGE = 8.
    for nm, ob in obs.items():
        if any(a.startswith('only=') and a != 'only=' + nm for a in sys.argv): continue
        for o in bpy.data.objects: o.select_set(o is ob)
        bpy.context.view_layer.objects.active = ob; tot = 0; img = bpy.data.images.new('b' + nm, SZ, SZ, float_buffer=True, alpha=False)
        for m in ob.data.materials: n = m.node_tree.nodes.get('bk') or m.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'bk'; n.image = img; m.node_tree.nodes.active = n; uvn = m.node_tree.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'LM'; m.node_tree.links.new(uvn.outputs[0], n.inputs[0])
        for ps, kon in (('DIRECT', False), ('INDIRECT', True)):
            for k in keys: k.hide_render = not kon
            sc.cycles.samples = SP if ps == 'INDIRECT' else SP // 2; bpy.ops.object.bake(type='DIFFUSE', pass_filter={ps}, use_clear=True, margin=6); a = np.empty(SZ * SZ * 4, np.float32); img.pixels.foreach_get(a); tot = tot + a.reshape(SZ, SZ, 4)[::-1, :, :3]; print(nm, ps, round(time.time() - T0, 1), flush=True)
        L = np.log(np.maximum(tot, 0).astype(np.float32) + .003); L = cv2.bilateralFilter(L, 7, .55, 2.2); L = np.exp(L) - .003; print(nm, 'light p50/p99', np.percentile(L, [50, 99]).round(3)); enc = np.clip(L / RANGE, 0, 1) ** (1 / 2.2); Image.fromarray((enc * 255 + np.random.default_rng(0).random(enc.shape)).clip(0, 255).astype(np.uint8)).save(f'{out}/lm_{nm}.webp', quality=92, method=5)
    # ---- geometry out
    g = Glb()
    for nm, ob in obs.items():
        me = ob.data; me.calc_loop_triangles(); nl = len(me.loops); g3 = lambda A, a, d: (lambda b: (A.foreach_get(a, b), b.reshape(-1, d))[1])(np.zeros(len(A) * d, np.float32)); co = g3(me.vertices, 'co', 3); vi = np.zeros(nl, np.int32); me.loops.foreach_get('vertex_index', vi); nn = g3(me.corner_normals, 'vector', 3); u1, u2 = g3(me.uv_layers['UV'].data, 'uv', 2), g3(me.uv_layers['LM'].data, 'uv', 2); tr = np.zeros(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('loops', tr); tr = tr.reshape(-1, 3); mi = np.zeros(len(me.loop_triangles), np.int32); me.loop_triangles.foreach_get('material_index', mi)
        for k, m in enumerate(me.materials):
            t = tr[mi == k]
            if not len(t): continue
            l = t.ravel(); key = np.concatenate([co[vi[l]] * 2000, nn[l] * 100, u1[l] * 4000, u2[l] * 20000], 1).round().astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); l0 = l[first]; f = lambda a: a[:, [0, 2, 1]] * [1, 1, -1]; uv2 = u2[l0].copy(); uv2[:, 1] = 1 - uv2[:, 1]; g.mesh(f'{nm}_{m.name}', f(co[vi[l0]]), f(nn[l0]), inv.reshape(-1, 3), u1[l0], None, m.name, uv2=uv2)
    g.save(f'{out}/stage.glb'); open(f'{out}/../../stagedata.ts', 'w').write('// Written by art/stage.py. Lamps over the cage (they cast the live shadows), the burning drums, and the scale of the baked light.\nexport const KEYS = ' + json.dumps(KEYS) + ';\nexport const FIRES = ' + json.dumps([[x, DOCK + 1.32, z] for x, z in DR]) + ';\nexport const LIGHT_RANGE = ' + str(RANGE) + ';\n'); print('done', round(time.time() - T0, 1), os.path.getsize(f'{out}/stage.glb'))
