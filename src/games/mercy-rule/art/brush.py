"""Brush marks for the menus and the fight display: white paint on nothing, used as masks. python3 brush.py <assets/art>"""
import sys, numpy as np, cv2
def vn(x, y, s):
    i, j = np.floor(x).astype(int), np.floor(y).astype(int); f, g = x - i, y - j; f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
    h = lambda a, b: np.modf(np.abs(np.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453))[0]
    return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g
sm = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
def save(n, a, w, h): cv2.imwrite(f'{sys.argv[1]}/{n}.webp', np.dstack([np.full(a.shape + (3,), 255, np.uint8), (np.clip(a, 0, 1) * 255).astype(np.uint8)]), [cv2.IMWRITE_WEBP_QUALITY, 60]) if (a := cv2.resize(a.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)) is not None else 0
def stroke(seed, W=900, H=220, rag=1.):
    x, y = np.meshgrid(np.linspace(-1, 1, W * 2), np.linspace(-1, 1, H * 2)); y = y + .10 * (x * x - .4); hair = vn(x * 1.6 + 50, y * 11 + 50, seed) * .55 + vn(x * 4 + 50, y * 34 + 50, seed + 1) * .45
    w = .74 * sm(-1.02, -.9, x) * (1 - .12 * sm(.3, 1, x)); d = w - np.abs(y) - (hair - .45) * (.10 + .30 * sm(.2, 1, x)) * rag; d = np.minimum(d, (.93 - x - (hair - .5) * .75 * rag) * .8); d = np.minimum(d, (x + .97 - (hair - .5) * .16) * 1.2); d = np.where((hair < .20 + .22 * sm(.3, 1, x)) & (x > .1), -1, d); return sm(0, .012, d)
def splat(seed, N=520):
    x, y = np.meshgrid(np.linspace(-1, 1, N * 2), np.linspace(-1, 1, N * 2)); r = np.hypot(x, y); u, v = x / np.maximum(r, 1e-6), y / np.maximum(r, 1e-6); n, m = vn(u * 2.3 + 9, v * 2.3 + 9, seed), vn(u * 8 + 20, v * 8 + 20, seed + 3); d = .24 + .30 * n + .85 * m ** 3 - r; g = np.random.default_rng(seed)
    for _ in range(16): a, q, z = g.uniform(0, 6.28), g.uniform(.5, .95), g.uniform(.012, .06); d = np.maximum(d, z - np.hypot(x - np.cos(a) * q, y - np.sin(a) * q))
    return sm(0, .012, d)
save('stroke', stroke(3), 720, 180); save('slash', stroke(11, 900, 120, 1.5), 900, 110); save('splat', splat(5), 420, 420)
