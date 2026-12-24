"""Painting tools: 3D noise, drawing a mesh into its texture (so every pixel knows its 3D position), decals, scars,
normal maps from height. All sizes in metres."""
import numpy as np, cv2
from numba import njit, prange


@njit(fastmath=True)
def _h(x, y, z, s):
    n = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffffff) / 16777215.0


@njit(parallel=True, fastmath=True)
def vnoise(P, f, seed=0):
    """Smooth value noise, -1..1."""
    o = np.empty(len(P), np.float32)
    for i in prange(len(P)):
        x, y, z = P[i, 0] * f + 100, P[i, 1] * f + 100, P[i, 2] * f + 100
        a, b, c = int(np.floor(x)), int(np.floor(y)), int(np.floor(z)); u, v, w = x - a, y - b, z - c
        u = u * u * u * (u * (u * 6 - 15) + 10); v = v * v * v * (v * (v * 6 - 15) + 10); w = w * w * w * (w * (w * 6 - 15) + 10)
        r = 0.0
        for k in range(2):
            for j in range(2):
                p = _h(a, b + j, c + k, seed); q = _h(a + 1, b + j, c + k, seed)
                r += (p + (q - p) * u) * (v if j else 1 - v) * (w if k else 1 - w)
        o[i] = r * 2 - 1
    return o


def fbm(P, f, n=4, seed=0, gain=.5):
    r = np.zeros(len(P), np.float32); a = 1.; t = 0
    for i in range(n): r += a * vnoise(P, f * 2.03 ** i, seed + i * 7); t += a; a *= gain
    return r / t


def ridge(P, f, seed=0, w=.12):
    """Thin winding lines (veins, cracks): 1 on the line, 0 away."""
    return np.clip(1 - np.abs(vnoise(P, f, seed)) / w, 0, 1)


@njit(parallel=True, fastmath=True)
def cells(P, f, seed=0):
    """Voronoi: distance to the nearest and second nearest point, and that cell's random number."""
    o = np.empty((len(P), 3), np.float32)
    for i in prange(len(P)):
        x, y, z = P[i, 0] * f + 100, P[i, 1] * f + 100, P[i, 2] * f + 100
        a, b, c = int(np.floor(x)), int(np.floor(y)), int(np.floor(z)); d1 = 9.0; d2 = 9.0; id = 0.0
        for k in range(-1, 2):
            for j in range(-1, 2):
                for l in range(-1, 2):
                    A, B, C = a + l, b + j, c + k
                    dx = A + _h(A, B, C, seed) - x; dy = B + _h(A, B, C, seed + 1) - y; dz = C + _h(A, B, C, seed + 2) - z
                    d = dx * dx + dy * dy + dz * dz
                    if d < d1: d2 = d1; d1 = d; id = _h(A, B, C, seed + 3)
                    elif d < d2: d2 = d
        o[i, 0] = np.sqrt(d1); o[i, 1] = np.sqrt(d2); o[i, 2] = id
    return o


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


@njit(fastmath=True)
def _raster(uv, at, N, out, hit):
    for t in range(len(uv)):
        a, b, c = uv[t, 0], uv[t, 1], uv[t, 2]
        d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9: continue
        x0 = max(int(min(a[0], b[0], c[0])) - 1, 0); x1 = min(int(max(a[0], b[0], c[0])) + 2, N)
        y0 = max(int(min(a[1], b[1], c[1])) - 1, 0); y1 = min(int(max(a[1], b[1], c[1])) + 2, N)
        for y in range(y0, y1):
            for x in range(x0, x1):
                px, py = x + .5, y + .5
                w1 = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / d
                w2 = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / d
                w0 = 1 - w1 - w2
                m = min(w0, w1, w2)
                if m < -.02: continue
                if hit[y, x] and m < 0: continue
                hit[y, x] = 1
                for k in range(at.shape[2]): out[y, x, k] = w0 * at[t, 0, k] + w1 * at[t, 1, k] + w2 * at[t, 2, k]


class Canvas:
    """A mesh drawn into its texture. quads: vertex ids; uv: per corner 0..1 (v up); attrs: per vertex columns."""
    def __init__(self, N, P, Nrm, quads, uv, attrs=None, names=()):
        self.N = N
        at = np.concatenate([P, Nrm] + ([attrs] if attrs is not None else []), 1).astype(np.float32)
        T = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]); U = np.concatenate([uv[:, [0, 1, 2]], uv[:, [0, 2, 3]]]).astype(np.float64)
        U = U * [N, -N] + [0, N]
        buf = np.zeros((N, N, at.shape[1]), np.float32); hit = np.zeros((N, N), np.uint8)
        _raster(U, at[T], N, buf, hit)
        self.hit = hit.astype(bool)
        # spread edge pixels outwards so there are no seams when the texture is scaled down
        _, lab = cv2.distanceTransformWithLabels((~self.hit).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        ys, xs = np.nonzero(self.hit); lut = np.zeros(lab.max() + 1, np.int64); lut[lab[ys, xs]] = ys * N + xs
        self.near = lut[lab]
        self.idx = np.flatnonzero(self.hit.ravel()); f = buf.reshape(-1, buf.shape[2])[self.idx]
        self.P = f[:, :3].copy(); n = f[:, 3:6]; self.Nr = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        self.a = {k: f[:, 6 + i].copy() for i, k in enumerate(names)}
        self.h = np.zeros(len(self.idx), np.float32)          # height, metres
        self.rgb = np.zeros((len(self.idx), 3), np.float32)   # linear colour
        self.rough = np.full(len(self.idx), .5, np.float32); self.ao = np.ones(len(self.idx), np.float32); self.b = np.zeros(len(self.idx), np.float32)

    def full(self, x):
        o = np.zeros((self.N * self.N,) + x.shape[1:], np.float32); o[self.idx] = x
        return o[self.near.ravel()].reshape((self.N, self.N) + x.shape[1:])

    def mix(self, col, m):
        m = np.clip(m, 0, 1)[:, None]; self.rgb = self.rgb * (1 - m) + np.asarray(col, np.float32) * m

    def tint(self, col, m):
        m = np.clip(m, 0, 1)[:, None]; self.rgb = self.rgb * (1 - m + np.asarray(col, np.float32) * m)

    def tube(self, pts, r, wob=0., seed=3):
        """Closeness to a polyline in 3D: 1 on it, 0 at distance r. wob makes the edge ragged."""
        best = np.full(len(self.P), 9., np.float32)
        for a, b in zip(pts[:-1], pts[1:]):
            a, b = np.asarray(a), np.asarray(b); d = b - a; t = np.clip(((self.P - a) @ d) / (d @ d), 0, 1)
            best = np.minimum(best, np.linalg.norm(self.P - a - t[:, None] * d, axis=1))
        if wob: best = best + vnoise(self.P, .4 / r, seed) * wob * r
        return np.clip(1 - best / r, 0, 1)

    def decal(self, img, c, x, y, w, face=.15, depth=.05):
        """Projects a grey image (0..1, rows top-down) onto the skin: centre c, right x, up y, width w."""
        x = np.asarray(x, float); x /= np.linalg.norm(x); y = np.asarray(y, float); y -= x * (x @ y); y /= np.linalg.norm(y); z = np.cross(x, y)
        q = self.P - np.asarray(c); H, W = img.shape[:2]
        u = (q @ x) / w + .5; v = .5 - (q @ y) / w * W / H
        ok = (u > 0) & (u < 1) & (v > 0) & (v < 1) & (self.Nr @ z > face) & (np.abs(q @ z) < depth)
        m = np.zeros(len(self.P), np.float32)
        X, Y = np.clip(u[ok] * W - .5, 0, W - 1.001), np.clip(v[ok] * H - .5, 0, H - 1.001); i, j = X.astype(int), Y.astype(int); a, b = X - i, Y - j
        i2, j2 = np.minimum(i + 1, W - 1), np.minimum(j + 1, H - 1)
        m[ok] = (img[j, i] * (1 - a) + img[j, i2] * a) * (1 - b) + (img[j2, i] * (1 - a) + img[j2, i2] * a) * b
        return m

    def normal_map(self, strength=1., limit=1.4):
        h, P = self.full(self.h), self.full(self.P)
        gx = lambda a: (np.roll(a, -1, 1) - np.roll(a, 1, 1)); gy = lambda a: (np.roll(a, 1, 0) - np.roll(a, -1, 0))
        lx = np.linalg.norm(gx(P), axis=2); ly = np.linalg.norm(gy(P), axis=2)
        med = lambda l: np.maximum(l, 1e-5)
        far = (lx > .02) | (ly > .02)
        nx = np.clip(-gx(h) / med(lx) * strength, -limit, limit); ny = np.clip(-gy(h) / med(ly) * strength, -limit, limit)
        nx[far] = 0; ny[far] = 0
        edge = cv2.erode(self.hit.astype(np.uint8), np.ones((3, 3), np.uint8)) == 0; nx[edge & self.hit] *= .3; ny[edge & self.hit] *= .3
        l = np.sqrt(nx * nx + ny * ny + 1)
        return np.stack([nx / l, ny / l, 1 / l], 2) * .5 + .5

    def save(self, base, sizes=None, q=(88, 90, 82)):
        from PIL import Image
        s = np.clip(self.full(self.rgb), 0, 1); s = np.where(s < .0031308, s * 12.92, 1.055 * np.power(np.maximum(s, 1e-8), 1 / 2.4) - .055)
        o = self.full(np.stack([self.ao, self.rough, self.b], 1))
        for k, a, qq in (('c', s, q[0]), ('n', self.normal_map(), q[1]), ('m', o, q[2])):
            im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
            n = (sizes or {}).get(k, self.N)
            if n != self.N: im = im.resize((n, n), Image.LANCZOS)
            im.save(f'{base}_{k}.webp', quality=qq, method=4)


def text_img(txt, font, px=200, pad=20):
    from PIL import Image, ImageDraw, ImageFont
    f = ImageFont.truetype(font, px); b = f.getbbox(txt)
    im = Image.new('L', (b[2] - b[0] + pad * 2, b[3] - b[1] + pad * 2), 0); ImageDraw.Draw(im).text((pad - b[0], pad - b[1]), txt, 255, f)
    return np.asarray(im, np.float32) / 255
