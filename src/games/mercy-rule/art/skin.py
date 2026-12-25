"""Skin: takes a fighter's body, lays out three textures (head, arms, body) and paints them."""
import numpy as np, cv2, scipy.sparse as sp, scipy.sparse.csgraph as cg
from human import *; from paint import *

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'
R = np.random.default_rng


def islands(FT):
    n = FT.max() + 1; r = np.repeat(FT[:, 0], 3); c = FT[:, 1:].ravel()
    return cg.connected_components(sp.csr_matrix((np.ones(len(r)), (r, c)), (n, n)), directed=False)[1][FT[:, 0]]


class Body:
    """The subdivided body with joints, weights, regions and texture layout."""
    def __init__(s, base, V, eyes=True):
        s.base = base; f = base.faces('body'); s.F = base.F[f]; FT = base.FT[f]
        s.V0 = V; s.S, s.Q = subdivide(s.F, len(V)); s.P = np.asarray(s.S @ V) / 10
        s.uv = subdivide_uv(FT, base.VT); s.nf = len(s.F)
        s.W = np.asarray(s.S @ base.W); s.N = normals(s.P, s.Q)
        s.J = {k: (a / 10, b / 10) for k, (a, b) in base.joints(V).items()}
        s.reg = {}
        def reg(name, *paths, t=.3):
            d = sum(np.linalg.norm(base.target(p), axis=1) for p in paths); d = d / d[:13380].max()
            s.reg[name] = np.asarray(s.S @ smooth(t * .25, t * 1.6, d))
        u = 'expression/units/caucasian/'
        reg('lipu', 'mouth/mouth-upperlip-volume-incr'); reg('lipl', 'mouth/mouth-lowerlip-volume-incr')
        reg('ear', 'ears/l-ear-scale-incr', 'ears/r-ear-scale-incr'); reg('cheek', 'cheek/l-cheek-volume-incr', 'cheek/r-cheek-volume-incr')
        reg('lid', u + 'eye-left-closure', u + 'eye-right-closure'); reg('nose', 'nose/nose-nostrils-width-incr', 'nose/nose-point-width-incr'); reg('nip', 'breast/nipple-size-incr')
        cen = lambda p: (lambda d: V[:13380][d > d.max() * .5].mean(0) / 10)(np.linalg.norm(base.target(p), axis=1)[:13380])
        s.mouth = (cen('mouth/mouth-upperlip-volume-incr') + cen('mouth/mouth-lowerlip-volume-incr')) / 2; s.mouth[0] = 0
        s.nosetip = cen('nose/nose-point-width-incr'); s.nosetip[0] = 0
        s.eyeL = V[np.unique(base.F[base.faces('helper-l-eye')])].mean(0) / 10; s.eyeR = V[np.unique(base.F[base.faces('helper-r-eye')])].mean(0) / 10
        s.eye_r = np.linalg.norm(V[np.unique(base.F[base.faces('helper-l-eye')])] / 10 - s.eyeL, axis=1).max()
        s.earL = cen('ears/l-ear-scale-incr'); s.browL = cen(u + 'eyebrows-left-up')
        # the ear itself, for keeping hair off it ('ear' is far wider: it fades out over half the side of the head)
        s.reg['pinna'] = smooth(1.25, 1., np.hypot((s.P[:, 1] - s.earL[1] + .004) / .031, (s.P[:, 2] - s.earL[2] + .007) / .019)) * (np.abs(s.P[:, 0]) > .045)
        head = s.W[:, base.bones.index('head')] > .5; s.top = s.P[head][:, 1].max()
        # which texture each quad goes to
        isl = islands(FT); c = np.array([base.VT[FT[isl == i]].reshape(-1, 2).mean(0) for i in range(isl.max() + 1)]); n = np.bincount(isl)
        kind = np.empty(len(FT), object)
        bi = {b: i for i, b in enumerate(base.bones)}; wf = base.W[s.F].mean(1)
        arm = {k: wf[:, bi['upperarm_' + k]] + wf[:, bi['lowerarm_' + k]] > .5 for k in 'lr'}
        side = V[s.F].mean(1)[:, 0] > 0
        for i in range(len(n)):
            m = isl == i; x, y = c[i]
            if n[i] > 3500: kind[m] = 'body'
            elif x > .63 and y > .3: kind[m] = 'head'
            elif x > .74: kind[m] = 'mouth'
            elif y > .4: kind[m] = 'sock' + ('l' if x > .08 else 'r')
            elif x > .36: kind[m] = np.where(side[m], 'handl', 'handr')
            else: kind[m] = 'foot'
        for k in 'lr': kind[(kind == 'body') & arm[k]] = 'arm' + k
        s.kind = np.tile(kind, 4); s.atlas = np.array([{'h': 'head', 'm': 'head', 's': 'head', 'b': 'body', 'f': 'body'}.get(k[0], '') if not k.startswith(('arm', 'hand')) else 'arms' for k in s.kind])
        uv = s.uv.copy()
        def box(k, x0, y0, x1, y1, src=None):
            m = s.kind == k; q = s.uv[m]; a, b = (q.reshape(-1, 2).min(0), q.reshape(-1, 2).max(0)) if src is None else src
            uv[m] = (q - a) / (b - a) * [x1 - x0, y1 - y0] + [x0, y0]
        box('head', .004, .004, .996, .996); box('mouth', .01, .01, .2, .1); box('sockl', .01, .9, .08, .99); box('sockr', .1, .9, .17, .99)
        box('handl', .505, .005, .995, .36); box('handr', .005, .005, .495, .36)
        for k in ('body', 'foot'): box(k, 0, 0, 1, 1, (np.array([.02, 0]), np.array([.68, 1.])))
        for k, x0 in (('l', .505), ('r', .005)):
            m = s.kind == 'arm' + k; sh, el, wr = s.J['upperarm_' + k][0], s.J['lowerarm_' + k][0], s.J['hand_' + k][0]
            ax = (wr - sh) / np.linalg.norm(wr - sh); L = np.linalg.norm(wr - sh)
            back = np.array([0, 0, -1.]); e2 = back - ax * (back @ ax); e2 /= np.linalg.norm(e2); e1 = np.cross(ax, e2)
            p = s.P[s.Q[m]]; t = (p - sh) @ ax
            mid = sh + np.clip((el - sh) @ ax * 0 + t, 0, L)[..., None] * ax
            bend = np.interp(t, [0, (el - sh) @ ax, L], [0, 1, 0])[..., None] * ((el - sh) - ax * ((el - sh) @ ax)); d = p - mid - bend
            th = np.arctan2(d @ e1, -(d @ e2)) / (2 * np.pi) + .5  # seam at the back of the arm
            c0 = th.mean(1, keepdims=True); wide = th.max(1) - th.min(1) > .5; th[wide] = np.where(th[wide] < .5, th[wide] + 1, th[wide])
            t0, t1 = t.min(), t.max(); th = np.clip(th, 0, 1.06) / 1.06
            uv[m] = np.stack([x0 + th * .49, .372 + (1 - (t - t0) / (t1 - t0)) * .622], -1)
        s.tuv = uv

    def canvas(s, atlas, N):
        m = s.atlas == atlas; names = list(s.reg); c = Canvas(N, s.P, s.N, s.Q[m], s.tuv[m], np.concatenate([np.stack([s.reg[k] for k in names] + [s.ao, s.mh], 1), s.P0, s.N0], 1), names + ['ao', 'mh', 'px', 'py', 'pz', 'nx', 'ny', 'nz'])
        c.kind = None; return c

    def sculpt(s, who):
        """Puts the muscles on. The big shapes move the model; muscled() draws the rest into the texture."""
        from muscle import Muscles
        s.mus = Muscles(s, who); s.P0, s.N0 = s.P.copy(), s.N.copy(); s.mh = s.mus(s.P, s.N); s.P = s.P + s.N * s.mh[:, None]; s.N = normals(s.P, s.Q)

    def bake_ao(s, extra=None):
        import bpy
        from mathutils.bvhtree import BVHTree
        from mathutils import Vector
        P = s.S.dot(s.V0)[: len(s.V0)] / 10; F = s.F; used = np.unique(F); n = normals(P, F)
        ex = s.base.F[s.base.faces('helper-l-eye', 'helper-r-eye')]
        T = BVHTree.FromPolygons([tuple(p) for p in P], np.concatenate([F, ex]).tolist()); g = R(1); ao = np.ones(len(s.V0))
        D = g.normal(size=(40, 3)); D /= np.linalg.norm(D, axis=1, keepdims=True)
        for i in used:
            o = Vector(P[i] + n[i] * .0006); k = 0
            for d in D:
                v = d + n[i]; v = v / np.linalg.norm(v); h = T.ray_cast(o, Vector(v), .12)[3]
                if h is not None: k += 1 - h / .12 * .7
            ao[i] = 1 - k / 40
        s.ao = np.asarray(s.S @ ao); return ao


# ------------------------------------------------------------------ painting

TONE = {  # linear base, blood tint, depth tint
 'anvil': ((.105, .050, .028), (1.25, .72, .62), (.62, .52, .48)),
 'nightjar': ((.36, .185, .100), (1.22, .70, .62), (.72, .58, .50)),
 'cormac': ((.44, .255, .180), (1.18, .60, .54), (.78, .60, .55)),
 'blackout': ((.39, .220, .135), (1.18, .66, .60), (.75, .60, .55)),
}


def base_skin(c, B, who, old=0.):
    base, blood, deep = TONE[who]; P = c.P
    c.rgb[:] = base
    big, mid, fine = fbm(P, 22, 4, 1), fbm(P, 130, 3, 2), fbm(P, 700, 2, 3)
    c.rgb *= (1 + big * .16 + mid * .13 + fine * .09)[:, None]
    c.tint(blood, .30 * smooth(-.1, .6, fbm(P, 60, 3, 5)) + .15 * smooth(.1, .7, fbm(P, 340, 2, 6)))
    c.tint((.93, 1.0, .82), .35 * smooth(0, .6, fbm(P, 35, 3, 9)))
    cl = cells(P, 950, 4); pore = smooth(.42, .1, cl[:, 0]); c.h -= pore * .00013
    cr = cells(P, 620, 8); crease = smooth(.16, .0, cr[:, 1] - cr[:, 0]); c.h -= crease * .00008; c.h += fine * .00008 + mid * .00016
    c.rgb *= (1 - pore * .10 - crease * .05)[:, None]
    c.rough[:] = .50 + mid * .07 + fine * .07 + pore * .08
    c.b[:] = 1
    c.ao[:] = np.clip(c.a['ao'] * 1.15, 0, 1); c.tint(deep, (1 - c.ao) * .9)
    # moles and freckles
    m = cells(P, 38, 21); c.mix(np.array(base) * [.35, .28, .25], smooth(.050, .030, m[:, 0]) * (m[:, 2] > .72) * .8)
    if old:
        a = cells(P, 75, 31); c.mix(np.array(base) * [.66, .5, .4], smooth(.32, .16, a[:, 0] + fine * .1) * (a[:, 2] > .55) * .5 * old)


def muscled(c, B, fine=1.):
    """What the model is too coarse for: sharp valleys between muscles, fibres under thin skin, shade in the creases."""
    a = c.a; P, N = np.stack([a['px'], a['py'], a['pz']], 1), np.stack([a['nx'], a['ny'], a['nz']], 1); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)
    h, v, f, top = B.mus.raw(P, N); val = smooth(.70, 1., v) * smooth(.002, .007, top); h = h - val * np.minimum(.0026 * B.mus.U, np.maximum(h, 0) * .4); c.h += np.clip(h - a['mh'], -.006, .006)
    q = P - f * (P * f).sum(1, keepdims=True) * .955; big = smooth(.006, .015, top) * (1 - val); fib = vnoise(q, 300, 201) * .65 + vnoise(q, 620, 202) * .45
    c.h += fib * big * .00034 * fine; deep = np.maximum(val, smooth(-.0015, -.0065, h)); c.ao *= 1 - .50 * deep; c.tint((.66, .50, .46), deep * .55); c.tint((1.10, 1.03, .98), smooth(.55, 1., top / max(top.max(), 1e-6)) * .35); return val, top


def scar(c, pts, r, col, depth=.0009, raised=False):
    t = c.tube(pts, r, .35); m = smooth(0, .55, t); c.mix(col, m * .75); c.h += (1 if raised else -1) * depth * smooth(0, .8, t) + (-1 if raised else 1) * 0
    if not raised: c.h += depth * .7 * smooth(0, .25, t) * smooth(.55, .25, t)
    st = np.clip(vnoise(c.P, 1.1 / r, 77), 0, 1); c.h += st * m * depth * .3; c.rough -= m * .12


def veins(c, mask, col, amt=.0007, f=26, seed=60):
    v = np.maximum(ridge(c.P, f, seed, .10), .7 * ridge(c.P + .5, f * 1.7, seed + 1, .10)); v = smooth(0, 1, v) * mask; c.h += v * amt; c.tint(col, v * .35)


def streak(px, py, a, b, r0, r1):
    """How deep inside a tapering stroke from a to b each point is, seen from the front: 1 on the line, 0 at its edge."""
    ab = np.subtract(b, a); t = np.clip(((px - a[0]) * ab[0] + (py - a[1]) * ab[1]) / (ab @ ab), 0, 1)
    return np.clip(1 - np.hypot(px - a[0] - ab[0] * t, py - a[1] - ab[1] * t) / (r0 + (r1 - r0) * t), 0, 1)


def sculpted(c, ax, y, z, eye, m, nt, de, face, who):
    """What stage paint does for a face seen across a ring: eyes ringed dark, brows that hang over them, cheeks cut in."""
    k = {'cormac': 1.15, 'nightjar': .8, 'blackout': 1.}[who]; ey = y - eye[1]; ex = ax - eye[0]; front = face
    # the socket, deepest at the inner corner under the brow
    c.tint((.42, .27, .24), smooth(.034, .015, de) * smooth(-.004, .012, ey) * .62 * k); c.tint((.45, .30, .27), np.clip(1 - np.hypot(ax - .0155, ey - .006) / .013, 0, 1) * front * .75 * k)
    c.tint((.60, .42, .40), smooth(.027, .016, de) * smooth(.002, -.008, ey) * .45 * k)
    # lash lines
    c.mix((.012, .008, .008), smooth(.0205, .0150, de) * smooth(-.002, .004, ey + ex * .15) * {'nightjar': .95, 'cormac': .62, 'blackout': .85}[who])
    c.mix((.018, .010, .010), smooth(.0185, .0155, de) * smooth(.000, -.005, ey) * {'nightjar': .7, 'cormac': .32, 'blackout': .55}[who])
    # cut in under the cheekbone, with the bone itself catching light
    ho = streak(ax, y, (.066, eye[1] - .034), (.036, m[1] + .010), .019, .012) * smooth(.028, .038, ax); ho = smooth(0, .95, ho); c.h -= ho * .0016 * k; c.tint((.60, .42, .38), ho * .62 * k)
    bo = streak(ax, y, (.063, eye[1] - .017), (.034, eye[1] - .031), .013, .011); bo = smooth(0, 1, bo); c.h += bo * .0011 * k; c.tint((1.16, 1.08, 1.02), bo * .7)
    # nose: a hard ridge, dark either side
    side = smooth(.0045, .0085, ax) * smooth(.020, .012, ax) * smooth(nt[1] - .002, nt[1] + .012, y) * smooth(eye[1] + .016, eye[1] - .002, y) * front; c.tint((.62, .46, .42), side * .5 * k)
    c.tint((1.14, 1.09, 1.04), smooth(.0045, .0015, ax) * smooth(nt[1] - .004, nt[1] + .004, y) * smooth(eye[1] + .014, eye[1], y) * front * .6)
    # from the nostril down past the mouth, between the brows, and under the lip
    fo = streak(ax, y, (.0165, nt[1] + .003), (.0300, m[1] - .003), .0060, .0040) * front; fo = smooth(0, 1, fo); c.h -= fo * .0009 * {'cormac': 1.5, 'nightjar': .35, 'blackout': .7}[who]; c.tint((.60, .42, .38), fo * .6 * {'cormac': 1.2, 'nightjar': .35, 'blackout': .7}[who])
    fr = streak(ax, y, (.0062, eye[1] + .013), (.0088, eye[1] + .034), .0040, .0020) * front; fr = smooth(0, 1, fr); c.h -= fr * .00045 * k; c.tint((.55, .38, .34), fr * .7 * k)
    c.tint((.55, .40, .37), np.clip(1 - np.hypot(ax / .017, (y - m[1] + .0165) / .0055), 0, 1) * front * .7 * k)
    c.tint((.70, .54, .50), smooth(.054, .068, ax) * smooth(eye[1] + .012, eye[1] + .028, y) * smooth(eye[1] + .075, eye[1] + .05, y) * .55 * k)


def head(B, who, N):
    c = B.canvas('head', N); P = c.P; old = {'cormac': 1.}.get(who, 0); base_skin(c, B, who, old); base = np.array(TONE[who][0]); blood = TONE[who][1]
    x, y, z = P.T; ax = np.abs(x); eye = (B.eyeL + B.eyeR * [-1, 1, 1]) / 2; m = B.mouth; nt = B.nosetip; chin_y = P[(z > m[2] - .03) & (ax < .02)][:, 1].min()
    face = smooth(m[2] - .10, m[2] - .055, z)
    lip = np.clip(c.a['lipu'] + c.a['lipl'], 0, 1)
    # blood under the skin: cheeks, nose, ears, chin, eyelids
    red = c.a['cheek'] * .8 + c.a['nose'] * .7 + c.a['ear'] * .7 + c.a['lid'] * .4 + smooth(.03, .0, np.linalg.norm(P - [0, chin_y + .012, m[2]], axis=1)) * .3
    c.tint(blood, red * {'cormac': .55, 'anvil': .3}.get(who, .38) * (1 + fbm(P, 90, 3, 12) * .5))
    c.rough -= .10 * smooth(.028, .0, ax) * smooth(m[1] + .02, eye[1], y) * face   # oily nose and forehead
    # lips
    lipc = {'anvil': (.105, .045, .034), 'nightjar': (.30, .095, .072), 'cormac': (.34, .16, .125), 'blackout': (.32, .145, .105)}[who]
    c.mix(lipc, smooth(.35, .8, lip) * .85); w = vnoise(P * [1, .12, .3], 1500, 14); c.h -= np.clip(w, 0, 1) * lip * .00018; c.rough -= smooth(.3, .8, lip) * .13
    inside = smooth(.012, .0, np.abs(y - m[1])) * smooth(m[2] - .006, m[2] - .014, z) * smooth(.021, .017, ax) * face; c.mix((.10, .02, .018), inside)
    # eyelids: darker, with a lash line
    de = np.linalg.norm((np.stack([ax, y, z], 1) - eye) * [1, 1.35, .6], axis=1); c.tint((.68, .5, .47), smooth(.030, .012, de) * (.75 if who != 'nightjar' else .9))
    if who != 'anvil': sculpted(c, ax, y, z, eye, m, nt, de, face, who)
    # brows: fine strands along an arch
    bx = (ax - eye[0]) / .023; arch = {'anvil': (.0205, .0045, .0062), 'nightjar': (.0205, .0066, .0056), 'cormac': (.0190, .0038, .0088), 'blackout': (.0185, .0058, .0074)}[who]
    by = eye[1] + arch[0] + arch[1] * (1 - (bx - .35) ** 2) - .003 * np.clip(bx, 0, 2); t = (y - by) / (arch[2] * (1.05 - .45 * np.clip(bx + .2, 0, 1)))
    env = smooth(-1.12, -.85, bx) * smooth(1.35, .85, bx) * smooth(1.05, .45, np.abs(t)) * (z > eye[2] - .02)
    ang = np.radians(np.interp(bx, [-1, -.5, .3, 1.2], [70, 35, 10, -18])); a, b = ax * np.cos(ang) + y * np.sin(ang), -ax * np.sin(ang) + y * np.cos(ang)
    st = smooth(-.45, .45, vnoise(np.stack([a * .07, b, z * .0], 1), 850, 15)) * .45 + .25 * smooth(-.3, .6, vnoise(np.stack([a * .09, b, z * 0], 1), 1400, 16)) + (.34 if who == 'anvil' else .70 * smooth(1.05, .55, np.abs(t)))
    hc = {'anvil': (.008, .006, .005), 'nightjar': (.010, .007, .006), 'cormac': (.062, .044, .032), 'blackout': (.012, .009, .008)}[who]
    c.mix(hc, env * np.clip(st, 0, 1) * .97); c.h += env * st * .00035; c.rough += env * .15
    # stubble and shaved scalp
    jaw = smooth(m[1] + .028, m[1] + .006, y - np.clip(ax - .035, 0, 1) * 1.15) * smooth(chin_y - .045, chin_y - .012, y) * smooth(B.earL[2] - .022, B.earL[2] + .006, z) * (1 - smooth(.15, .4, lip))
    must = smooth(nt[1] - .006, nt[1] - .013, y) * smooth(.034, .026, ax) * face * (y > m[1]) * (1 - smooth(.15, .4, lip)); beard = np.clip(jaw + must, 0, 1)
    side_y = np.interp(z, [B.earL[2] - .09, B.earL[2], B.earL[2] + .045, m[2]], [B.earL[1] - .035, B.earL[1] + .01, eye[1] + .012, eye[1] + .058])
    scalp = smooth(0, .010, y - side_y + fbm(P, 160, 2, 40) * .006) * (1 - c.a['pinna']); dots = cells(P, 1100, 41)[:, 0]
    if who == 'anvil':
        k = np.clip(beard * 1.0, 0, 1); c.mix((.010, .007, .006), k * .82 * (.75 + .25 * smooth(.6, .2, dots))); c.h += k * vnoise(P, 1800, 43) * .0004; c.rough += k * .2
        c.mix(base * .55, scalp * .55 * smooth(.45, .15, dots)); c.rough -= smooth(eye[1] + .05, B.top, y) * .10
        c.b -= k * .7
    if who == 'cormac':
        c.mix((.24, .20, .175), beard * (.35 + .35 * smooth(.5, .15, dots))); c.mix((.15, .125, .108), scalp * (.8 + .12 * smooth(.5, .2, dots)))
        # brow lines, crow's feet, broken veins
        fh = smooth(eye[1] + .030, eye[1] + .040, y) * smooth(eye[1] + .078, eye[1] + .060, y) * smooth(.058, .035, ax) * face
        ln = np.sin((y + fbm(P, 24, 3, 44) * .011 + ax * ax * 1.4) * 2 * np.pi / .0105); c.h -= smooth(.62, 1, ln) * fh * .00055 * (.6 + .5 * fbm(P, 45, 2, 48)); c.tint((.8, .62, .56), smooth(.6, 1, ln) * fh * .4)
        q = np.stack([ax - eye[0] - .010, y - eye[1]], 1); r = np.linalg.norm(q, axis=1); th = np.arctan2(q[:, 1], q[:, 0])
        cf = smooth(.008, .013, r) * smooth(.026, .016, r) * smooth(1.0, .6, np.abs(th)); c.h -= smooth(.5, 1, np.sin(th * 13 + vnoise(P, 90, 45))) * cf * .0004
        c.mix((.42, .10, .08), ridge(P, 240, 46, .10) * (c.a['nose'] + c.a['cheek']) * .28)
        ub = smooth(-.012, -.017, y - eye[1]) * smooth(-.028, -.021, y - eye[1]) * smooth(.024, .015, np.abs(ax - eye[0])); c.tint((.72, .5, .52), ub * .6); c.h -= smooth(.6, 1, np.sin(y * 2 * np.pi / .0042 + ax * 90)) * ub * .00025
        scar(c, [(.055, eye[1] + .035, eye[2] + .0), (.030, eye[1] + .046, eye[2] + .02)], .0032, (.62, .42, .35), .0008)
    if who == 'cormac':
        # ash, thumbed on in a hurry: he does his own
        ash = lambda t: smooth(.0, .55, t) * (.45 + .75 * np.clip(vnoise(P * [1, .35, 1], 620, 91) + .35, 0, 1)); q = fbm(P, 210, 3, 92) * .0035
        cx = np.maximum(ash(streak(x + q, y, (.001, eye[1] + .066), (-.002, eye[1] + .029), .0068, .0052)), ash(streak(x, y + q, (-.0165, eye[1] + .0535), (.0160, eye[1] + .0515), .0054, .0062)))
        run = ash(streak(x + q, y, (.0135, eye[1] + .050), (.0165, eye[1] + .034), .0034, .0012)) * .5
        c.mix((.030, .027, .027), np.clip(np.maximum(cx, run), 0, 1) * face * .86); c.rough += cx * face * .18
    if who == 'nightjar':
        # a wing off each eye, and three feathers of red under it
        front = z > eye[2] - .045; w = np.maximum(streak(ax, y, (eye[0] + .010, eye[1] + .0035), (eye[0] + .0345, eye[1] + .0145), .0050, .0006), streak(ax, y, (eye[0] + .013, eye[1] - .003), (eye[0] + .029, eye[1] + .001), .0026, .0005)); c.mix((.012, .008, .009), smooth(.0, .30, w) * .93 * front)
        for i in range(3):
            a0 = eye[0] - .004 + i * .0100; f1 = streak(ax, y, (a0, eye[1] - .0175 + i * .0022), (a0 + .0050, eye[1] - .0375 + i * .0045), .0036, .0009); e1 = np.clip(vnoise(P * [1, .3, 1], 800, 93 + i) + .5, 0, 1); c.mix((.50, .012, .016), smooth(.0, .28, f1) * (.72 + .28 * e1) * .95 * front); c.rough -= smooth(0, .3, f1) * .08
        c.mix((.020, .014, .012), scalp * .96); c.b -= scalp * .6
        scar(c, [(-.012, nt[1] + .016, nt[2]), (.013, nt[1] + .020, nt[2] - .004)], .0028, (.58, .33, .25), .0006)
        scar(c, [(.046, m[1] + .008, m[2] - .02), (.030, m[1] - .010, m[2])], .0024, (.60, .36, .27), .0006)
        f = cells(P, 260, 47); c.mix(base * [.6, .48, .4], smooth(.30, .12, f[:, 0]) * (f[:, 2] > .6) * np.clip(c.a['cheek'] + c.a['nose'], 0, 1) * .5)
    if who == 'blackout':
        c.mix((.10, .098, .096), scalp * (.8 + .12 * smooth(.5, .15, dots))); c.mix(base * .5, beard * .30 * smooth(.42, .15, dots))
    if who == 'anvil':
        e = B.eyeL; kel = (.21, .115, .08)
        scar(c, [(e[0] - .010, e[1] + .052, e[2] + .02), (e[0] - .002, e[1] + .022, e[2] + .02), (e[0] + .002, e[1] - .020, e[2] + .015), (e[0] + .012, e[1] - .052, e[2])], .0055, kel, .0014)
        scar(c, [(-.050, m[1] + .03, m[2] - .03), (-.030, m[1] + .012, m[2] - .01)], .0036, kel, .001)
        fh = smooth(eye[1] + .034, eye[1] + .042, y) * smooth(eye[1] + .070, eye[1] + .056, y) * smooth(.05, .03, ax) * face; c.h -= smooth(.7, 1, np.sin((y + fbm(P, 30, 2, 44) * .005) * 2 * np.pi / .012)) * fh * .0008
    if who == 'anvil': scald(c, B.J['clavicle_l'][0][1])
    c.scalp, c.beard = scalp, beard
    # damage: r says how early blood shows there (cuts first, then running down), g where it bruises
    cuts = [(B.browL[0] + .004, B.browL[1] + .004, .012), (-B.browL[0] - .010, B.browL[1] + .002, .009), (.004, nt[1] + .012, .008), (-.006, nt[1] - .010, .010), (.008, nt[1] - .010, .009), (.016, m[1] - .006, .010), (-.052, eye[1] - .028, .011), (.020, eye[1] + .058, .009)]
    bl = np.zeros(len(P)); wob = fbm(P, 90, 3, 80) * .004
    for i, (cx, cy, r) in enumerate(cuts):
        d = np.hypot(x - cx + wob, y - cy); bl = np.maximum(bl, (1.02 - i * .07) * smooth(r, r * .1, d))
        run = cy - y; L = (.05, .035, .012, .05, .045, .055, .05, .02)[i]; sway = fbm(np.stack([y * 0 + cx, y, y * 0], 1), 40, 2, 81 + i) * .008
        w = np.interp(run, [0, L], [r * .42, r * .16]); bl = np.maximum(bl, (.96 - i * .07 - np.clip(run / L, 0, 1) * .30) * smooth(w, w * .5, np.abs(x - cx - sway)) * (run > 0) * smooth(L, L * .8, run))
    sp = cells(P, 150, 82); bl = np.maximum(bl, smooth(.22, .1, sp[:, 0]) * (sp[:, 2] > .62) * (.35 + .4 * sp[:, 2]))
    br = np.zeros(len(P))
    for cx, cy, r, a in ((B.eyeL[0] + .004, eye[1] - .010, .034, 1.), (-B.eyeL[0], eye[1] - .012, .028, .7), (-.050, m[1] + .02, .030, .75), (.045, m[1] - .02, .028, .6), (0, nt[1] + .015, .018, .7)): br = np.maximum(br, a * smooth(r, r * .25, np.hypot(x - cx, (y - cy) * 1.15) + fbm(P, 60, 3, 83) * .012))
    c.dmg = np.stack([bl * face, br * face, bl * 0], 1)
    # mouth interior and eye sockets
    return c


def frames(B, k):
    """Useful axes for one hand: along the fingers, across the knuckles, and out of the back of the hand."""
    J = B.J; al = J['middle_01_' + k][0] - J['hand_' + k][0]; al = al / np.linalg.norm(al)
    ac = J['index_01_' + k][0] - J['pinky_01_' + k][0]; ac = ac - al * (ac @ al); ac /= np.linalg.norm(ac); up = np.cross(al, ac) * (1 if k == 'l' else -1)
    return al, ac, up


def wrap(c, A, D, mask, pitch, thick, col, dirt=.5, seed=90, weave=1600):
    """Cloth strips wound round the axis A + t*D."""
    q = c.P - A; t = q @ D; e = np.cross(D, [.3, .2, 1.]); e /= np.linalg.norm(e); f = np.cross(D, e); th = np.arctan2(q @ e, q @ f) / (2 * np.pi)
    k = t / pitch + th + fbm(c.P, 30, 2, seed) * .35; fr = k - np.floor(k); id = np.floor(k)
    edge = smooth(0, .10, fr) * smooth(1, .96, fr); m = smooth(.35, .6, mask)
    tone = 1 + .10 * np.sin(id * 12.9898) + fbm(c.P, 120, 3, seed + 1) * .22
    wv = np.sin((t / 1. + 0) * weave * 2 * np.pi / 1.6) * np.sin((th * .2 * 6.28 * .035 * 10) * weave * 2 * np.pi / 3.2)
    c.mix(np.asarray(col)[None, :] * (tone * (.62 + .38 * edge) * (1 + wv * .10))[:, None], m); c.h = c.h * (1 - m) + m * (edge * thick + wv * .00006 + fbm(c.P, 400, 2, seed + 2) * .00015)
    c.mix((.10, .072, .05), m * dirt * smooth(.0, .7, fbm(c.P, 40, 4, seed + 3))); c.rough = c.rough * (1 - m) + .93 * m; c.b *= 1 - m; c.ao *= 1 - m * (1 - edge) * .45
    return m


def lichtenberg(n=512, seed=4, start=(256, 500), ang=-90, L=60):
    im = np.zeros((n, n), np.float32); g = R(seed); L = L * .75
    def go(p, a, l, w, d):
        if d > 6 or l < 6: return
        for _ in range(int(l // 9) + 1):
            a += g.normal() * 12; q = p + np.array([np.cos(np.radians(a)), np.sin(np.radians(a))]) * 15
            cv2.line(im, tuple(p.astype(int)), tuple(q.astype(int)), 1., max(1, int(w)), cv2.LINE_AA); p = q
            if g.random() < .30: go(p, a + g.choice([-1, 1]) * g.uniform(25, 65), l * g.uniform(.35, .6), w * .55, d + 1)
        go(p, a + g.normal() * 14, l * .72, w * .7, d + 1)
    for i in (-28, 0, 26): go(np.array(start, float), ang + i, L * 1.6, 3.4, 0)
    return im


def cross(n=1100):
    """A high Celtic cross, ring and knotwork, for a back."""
    im = np.zeros((n, n), np.float32); c = n // 2; cy = int(n * .36); L = cv2.LINE_AA; w, r = int(n * .075), int(n * .215)
    arm = lambda k, v: (cv2.fillPoly(im, [np.array([[c - k, 20 + w - k], [c - k * .8, cy], [c - k, n - 20 - w + k], [c + k, n - 20 - w + k], [c + k * .8, cy], [c + k, 20 + w - k]], np.int32)], v, L), cv2.fillPoly(im, [np.array([[c - n * .33 + w - k, cy - k], [c, cy - k * .8], [c + n * .33 - w + k, cy - k], [c + n * .33 - w + k, cy + k], [c, cy + k * .8], [c - n * .33 + w - k, cy + k]], np.int32)], v, L))
    cv2.circle(im, (c, cy), r + 26, 1., -1, L); cv2.circle(im, (c, cy), r - 26, 0., -1, L); cv2.circle(im, (c, cy), r + 12, 0., 5, L); cv2.circle(im, (c, cy), r - 12, 0., 5, L)
    arm(w + 14, 0.); arm(w, 1.); arm(w - 13, 0.); arm(w - 21, 1.)
    def braid(p, q, amp, turns, th=15):
        p, q = np.array(p, float), np.array(q, float); d = (q - p) / np.linalg.norm(q - p); s = np.array([-d[1], d[0]]); t = np.linspace(0, 1, 240)
        for ph in (0, 2.094, 4.189):
            X = (p + np.outer(t, q - p) + np.outer(np.sin(t * turns * 6.283 + ph) * amp, s)).astype(np.int32); cv2.polylines(im, [X], False, 0., th, L); cv2.polylines(im, [X], False, .92, th - 9, L)
    braid((c, 60), (c, cy - w), w * .5, 1.5); braid((c, cy + w), (c, n - 60), w * .5, 4); braid((c - n * .30, cy), (c - w, cy), w * .48, 1.5); braid((c + w, cy), (c + n * .30, cy), w * .48, 1.5)
    cv2.circle(im, (c, cy), int(w * .95), 1., -1, L); cv2.circle(im, (c, cy), int(w * .74), 0., 6, L); cv2.circle(im, (c, cy), int(w * .4), 0., 6, L)
    for i in range(24):   # light behind it
        a = i * np.pi / 12 + .13; a0, a1 = r + 60, r + (150 if i % 2 else 220); cv2.line(im, (int(c + np.cos(a) * a0), int(cy + np.sin(a) * a0)), (int(c + np.cos(a) * a1), int(cy + np.sin(a) * a1)), .8, 7, L)
    arm2 = im.copy(); return arm2


def wing(n=768):
    """A nightjar's spread wing, as solid feather shapes with fine barring."""
    im = np.zeros((n, n), np.float32); o = np.array([90., 200.])
    for row, (cnt, l0, w, a0, a1) in enumerate([(13, 600, 30, 8, 82), (11, 360, 26, 12, 84), (8, 190, 22, 18, 88)]):
        for i in range(cnt):
            a = np.radians(a0 + (a1 - a0) * i / (cnt - 1)); L = l0 * (1 - .42 * (i / cnt) ** 1.4); d = np.array([np.cos(a), np.sin(a)]); s = np.array([-d[1], d[0]])
            p = o + d * 30; k = np.linspace(0, 1, 24); half = w * .5 * np.sqrt(np.clip(np.sin(np.pi * np.clip(k * .93 + .07, 0, 1)), 0, 1))
            poly = np.concatenate([p + np.outer(k * L, d) + np.outer(half, s), (p + np.outer(k * L, d) - np.outer(half, s))[::-1]]).astype(np.int32)
            cv2.fillPoly(im, [poly], 0.); cv2.polylines(im, [poly], True, 1., 4, cv2.LINE_AA); cv2.line(im, tuple(p.astype(int)), tuple((p + d * L * .96).astype(int)), 1., 2, cv2.LINE_AA)
            for t in np.arange(.25, .95, .11 if row == 0 else .16):
                q = p + d * L * t; h = np.interp(t, k, half); cv2.line(im, tuple((q + s * h).astype(int)), tuple((q - d * 14).astype(int)), 1., 5, cv2.LINE_AA); cv2.line(im, tuple((q - s * h).astype(int)), tuple((q - d * 14).astype(int)), 1., 5, cv2.LINE_AA)
    return im


def arms(B, who, N):
    c = B.canvas('arms', N); P = c.P; base_skin(c, B, who, {'cormac': 1.}.get(who, 0)); base = np.array(TONE[who][0]); blood = TONE[who][1]; J = B.J; c.emit = np.zeros(len(P), np.float32)
    muscled(c, B, {'cormac': 1.5, 'anvil': 1.2}.get(who, .7)); vc = {'anvil': (.8, .8, .85)}.get(who, (.72, .88, .92))
    for k in 'lr':
        sg = P[:, 0] > 0 if k == 'l' else P[:, 0] < 0; al, ac, up = frames(B, k); wr, el, sh = J['hand_' + k][0], J['lowerarm_' + k][0], J['upperarm_' + k][0]
        fa = (wr - el) / np.linalg.norm(wr - el); t = (P - el) @ fa / np.linalg.norm(wr - el); hand = (P - wr) @ al; dorsal = smooth(-.1, .5, c.Nr @ up)
        veins(c, sg * smooth(-.6, .3, t) * smooth(.085, .06, hand) * (.45 + .55 * dorsal), vc, {'anvil': .0016, 'cormac': .0016, 'nightjar': .0006, 'blackout': .0010}[who], 24)
        for f in ('index', 'middle', 'ring', 'pinky', 'thumb'):
            for i, r in (('01', .012), ('02', .009), ('03', .007)):
                p = J[f'{f}_{i}_{k}'][0]; d = np.linalg.norm(P - p - up * .006, axis=1); s = smooth(r * 1.25, r * .3, d) * dorsal * sg
                c.tint(blood, s * (.75 if who == 'cormac' else .5)); wl = np.sin(((P - p) @ al) * 2 * np.pi / .0021 + vnoise(P, 300, 50) * 2.2); c.h -= smooth(.2, 1, wl) * s * .00035; c.tint((.75, .62, .58), smooth(.3, 1, wl) * s * .4)
            a, b = J[f'{f}_03_{k}']; ln = np.linalg.norm(b - a); d = (b - a) / ln; u = up if f != 'thumb' else None
            if u is None: u = np.cross(d, ac); u = u / np.linalg.norm(u); u = u if u @ up > 0 else -u; u = u + up * .2 + ac * .5; u /= np.linalg.norm(u)
            u = u - d * (u @ d); u /= np.linalg.norm(u); s = np.cross(d, u); tt = (P - a) @ d / ln; ss = np.abs((P - a) @ s); near = np.linalg.norm(P - (a + b) / 2, axis=1) < ln * 1.1; w = .0058 * (1.3 if f == 'thumb' else 1) * {'anvil': 1.25, 'cormac': 1.12, 'nightjar': .85}.get(who, 1)
            nail = smooth(w * 1.05, w * .86, ss) * smooth(.40, .47, tt - (ss / w) ** 2 * -.06) * smooth(1.3, 1.1, tt) * smooth(.25, .5, c.Nr @ u) * near * sg
            c.mix({'anvil': (.23, .135, .10), 'nightjar': (.05, .006, .008)}.get(who, (.52, .32, .27)), nail * .9); c.h = c.h * (1 - nail) + nail * .0003; c.rough = c.rough * (1 - nail) + nail * (.22 if who == 'nightjar' else .34)
            c.mix((.03, .02, .015), smooth(.0, .4, nail) * smooth(1, .5, nail) * .35)
        c.tint((.8, .65, .6), smooth(.25, -.4, c.Nr @ up) * smooth(0, .02, hand) * sg * .0)
        if who == 'anvil': c.mix((.215, .118, .080), smooth(.15, -.7, c.Nr @ up) * smooth(-.005, .02, hand) * sg * .75)   # pale palms
        e = J['lowerarm_' + k][0]; c.tint(blood, smooth(.045, .01, np.linalg.norm(P - e + np.array([0, 0, .03]), axis=1)) * .5)
        if who == 'cormac':
            for f, ch in zip(('index', 'middle', 'ring', 'pinky'), 'LAST' if k == 'r' else 'RITE'):
                a, b = J[f'{f}_01_{k}'][0], J[f'{f}_02_{k}'][0]; ink = c.decal(text_img(ch, FONT), (a * .42 + b * .58) + up * .008, ac * (1 if k == 'r' else 1), al * -1, .0125, .25, .014) * sg
                c.mix((.045, .07, .085), ink * (.80 + fbm(P, 700, 2, 52) * .3))
            if k == 'r':
                im = np.zeros((400, 260), np.float32); cv2.rectangle(im, (112, 10), (148, 390), 1., -1); cv2.rectangle(im, (20, 100), (240, 136), 1., -1); cv2.rectangle(im, (121, 19), (139, 381), .25, -1); cv2.rectangle(im, (29, 109), (231, 127), .25, -1)
                c.mix((.06, .09, .10), c.decal(im, el + (wr - el) * .5 + up * .03, ac, -fa, .05, .1, .06) * (.7 + fbm(P, 300, 3, 53) * .5))
            hair = smooth(.1, .6, vnoise(P * [1, 1, 1] + fa * ((P @ fa) * -.92)[:, None], 1900, 54)) * smooth(-.4, .1, t) * smooth(.03, -.01, hand) * (.4 + .6 * dorsal) * sg; c.mix((.30, .24, .19), hair * .45)
        if who == 'nightjar':
            m = smooth(.42, .50, t) * smooth(.105, .092, hand + .0) * sg; mm = wrap(c, wr, np.where(1, fa, fa), m, .024, .0011, (.36, .022, .020), .55, 91)
            kn = J['middle_01_' + k][0] + up * .012; kd = (P - kn); r = np.linalg.norm(kd - np.outer(kd @ ac, ac) * .82, axis=1); bl = smooth(.030, .004, r + fbm(P, 90, 3, 55) * .012); c.mix((.075, .004, .004), bl * mm * .8); c.mix((.40, .35, .28), smooth(.012, .002, r + fbm(P, 160, 3, 56) * .014) * mm * .5)
            ua = (el - sh) / np.linalg.norm(el - sh); q = (P - sh) @ ua / np.linalg.norm(el - sh)   # armband
            if k == 'l':
                w = sg * smooth(.0, .05, q) * smooth(.95, .85, q); D = np.cross(ua, [0, 0, 1.]); D /= np.linalg.norm(D)
                for i, qq in enumerate((.62, .66, .74, .78)): c.mix((.018, .022, .026), smooth(.012 if i in (1, 2) else .006, .008 if i in (1, 2) else .003, np.abs(q - qq) * np.linalg.norm(el - sh)) * sg * .88 * (.85 + fbm(P, 500, 2, 57) * .3))
                z = np.arctan2((P - sh) @ np.cross(ua, D), (P - sh) @ D) / (2 * np.pi) * 14; tri = np.abs(z - np.floor(z) - .5) * 2; c.mix((.018, .022, .026), smooth(.05, -.05, np.abs(q - .70) * 28 - tri + .15) * sg * .88)
        if who == 'blackout':
            im = lichtenberg(seed=4 if k == 'r' else 11, L=70); im = cv2.GaussianBlur(im, (3, 3), 0); w = np.zeros(len(P), np.float32)
            for (ctr, xx, yy, ww) in ((el + (wr - el) * .35, ac, -fa, .24), (sh + (el - sh) * .55, ac, -(el - sh), .26)):
                for zz in (up, -up, np.cross(fa, up), -np.cross(fa, up)):
                    xv = np.cross(yy / np.linalg.norm(yy), zz) * -1; q = c.decal(im, ctr + zz * .02, xv, yy, ww, .35, .09); w = np.maximum(w, q)
            w *= sg; c.mix((.60, .27, .20), w * .7); c.h += w * .0005; c.emit = np.maximum(c.emit, w)
        if who == 'anvil':
            g = R(8 if k == 'l' else 9)
            if k == 'l': scald(c, B.J['clavicle_l'][0][1])
            for i in range(9):   # old weld burns and cuts
                a = sh + (wr - sh) * g.uniform(.15, .95) + up * g.uniform(-.03, .06) + ac * g.uniform(-.05, .05); d = g.normal(size=3) * .022; scar(c, [a - d, a + d * .3 + g.normal(size=3) * .004, a + d], g.uniform(.0022, .005), (.20, .11, .078), .0009, g.random() < .5)
    return c


def scald(c, chest):
    """The Anvil's boiler burn, over the left chest and shoulder: one scar across two skins."""
    P = c.P
    bm = smooth(.17, .06, np.linalg.norm((P - [.17, chest - .05, .08]) * [1, 1, .6], axis=1) + fbm(P, 26, 4, 70) * .07); cl = cells(P, 120, 71)
    c.mix((.23, .125, .092), bm * .75); c.mix((.33, .19, .15), bm * smooth(.2, .7, fbm(P, 90, 3, 72)) * .6); c.h += bm * (smooth(.0, .3, cl[:, 1] - cl[:, 0]) * .0012 + fbm(P, 60, 3, 73) * .0015); c.rough -= bm * .14


def body(B, who, N):
    c = B.canvas('body', N); P = c.P; base_skin(c, B, who, {'cormac': 1.}.get(who, 0)); base = np.array(TONE[who][0]); J = B.J; x, y, z = P.T; ax = np.abs(x); c.emit = np.zeros(len(P), np.float32)
    front = smooth(.0, .5, c.Nr[:, 2]); sp3, pel = J['spine_03'][0], J['pelvis'][0]; navel = pel[1] + (sp3[1] - pel[1]) * .32; chest = J['clavicle_l'][0][1]
    c.mix({'anvil': (.045, .021, .013)}.get(who, base * [.62, .42, .36]), smooth(.3, .75, c.a['nip']) * .85)
    H = chest - navel; val, top = muscled(c, B, {'cormac': 1.5, 'anvil': 1.2}.get(who, .7)); veins(c, smooth(.55, .8, (y - navel) / (chest - navel)) * front * .5 + smooth(navel + .02, navel - .06, y) * smooth(.12, .06, ax) * front * .6, (.8, .86, .9) if who != 'anvil' else (.85, .85, .88), {'cormac': .0009, 'anvil': .0007}.get(who, .0002), 20, 64)
    if who == 'anvil':
        gg = R(5)
        for i in range(16):
            q = np.array([gg.uniform(-.2, .2), gg.uniform(navel - .02, chest + .02), .12 if gg.random() < .7 else -.1]); d = gg.normal(size=3) * [.03, .03, .004]; scar(c, [q - d + [0, 0, .02], q, q + d + [0, 0, .02]], gg.uniform(.003, .007), (.20, .11, .078), .0012, gg.random() < .4)
        scald(c, chest)
    if who == 'cormac':
        ink = (.030, .042, .050); wear = lambda m: np.clip(m * (.86 + fbm(P, 500, 2, 57) * .35 - .30 * smooth(.2, .8, fbm(P, 40, 3, 58))), 0, 1)
        c.mix(ink, wear(c.decal(cross(), (0, chest - .20 * H / .39, -.12), (-1, 0, 0), (0, 1, 0), .31 * H / .39, .05, .16)) * .93)
        for i, ch in enumerate('STAY DOWN'): X = (i - 4) * .0315 * H / .39; c.mix(ink, wear(c.decal(text_img(ch, FONT), (X, chest - .034 - .010 * np.cos(X * 9), .14), (1, 0, -X * 1.5), (0, 1, .25), .030 * H / .39, .02, .16)) * .92)
        for i, w_ in enumerate(('D. ROURKE', 'M. KEANE', 'P. DEVLIN', 'S. HARTE', 'J. QUIGLEY', 'T. BOYLE', 'C. MOLLOY')): c.mix(ink, wear(c.decal(text_img(w_, FONT, 120), (.150 * H / .39, navel + H * (.60 - i * .085), .055), (.42, 0, -.9), (0, 1, 0), .085, .1, .07)) * .80)
        hr = smooth(.15, .6, vnoise(P * [1, .25, 1], 1500, 59)) * front * np.exp(-(ax / .085) ** 2) * smooth(navel - .02, chest - .16, y) * smooth(chest - .02, chest - .07, y); c.mix((.42, .38, .34), hr * .42); c.h += hr * .0001
        g_ = R(12)
        for i in range(9): q = np.array([g_.uniform(-.16, .16), g_.uniform(navel - .03, chest), .12 if g_.random() < .6 else -.1]); d = g_.normal(size=3) * [.026, .026, .004]; scar(c, [q - d, q + g_.normal(size=3) * .004, q + d], g_.uniform(.002, .0045), (.60, .40, .33), .0009, g_.random() < .3)
    if who == 'nightjar':
        w = wing()
        for sgn in (1, -1):
            im = w if sgn > 0 else w[:, ::-1]; m = c.decal(im, (sgn * -.105, chest - .115, -.09), (-1, 0, 0), (0, 1, 0), .24, .1, .16); c.mix((.018, .022, .026), m * .9 * (.85 + fbm(P, 500, 2, 57) * .3))
        for k in 'lr':  # ankle wraps
            an, kn = J['foot_' + k][0], J['calf_' + k][0]; D = (kn - an) / np.linalg.norm(kn - an); sg = P[:, 0] > 0 if k == 'l' else P[:, 0] < 0; t = (P - an) @ D
            m = smooth(-.045, -.03, y - an[1] + .0) * smooth(.13, .115, t) * smooth(an[2] + .085, an[2] + .06, z) * sg; wrap(c, an, D, m, .026, .0011, (.36, .022, .020), .7, 95)
            to = smooth(.03, .0, y) * sg; c.mix((.16, .12, .09), to * .35 * smooth(0, .6, fbm(P, 60, 3, 58)))
    if who == 'blackout':
        im = cv2.GaussianBlur(lichtenberg(seed=21, L=80), (3, 3), 0); m = np.maximum(c.decal(im, (.10, chest - .02, .1), (1, 0, 0), (0, 1, 0), .30, .1, .15), c.decal(im, (-.10, chest - .02, -.1), (-1, 0, 0), (0, 1, 0), .30, .1, .15)); c.mix((.60, .27, .20), m * .7); c.h += m * .0005; c.emit = m
    return c
