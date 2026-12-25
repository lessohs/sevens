"""Anatomy: every muscle you'd see on a trained body, laid on the surface as bundles of strokes. Where two muscles meet
there's a real valley. The result is a height in metres: the big shapes move the model, the rest becomes surface detail.

Strokes are drawn on the left half only and mirrored. Each is a line on the skin with a width and a height; strokes in one
group melt together (fibres of one muscle), different groups don't."""
import numpy as np
from numba import njit, prange
from human import normals

E = {  # how strongly each fighter's muscles show: chest and belly, back, arms, legs, neck
 'anvil': dict(torso=1.25, back=1.2, arm=1.25, leg=1.05, neck=1.2, wide=1.06),
 'cormac': dict(torso=.95, back=.95, arm=.95, leg=.8, neck=1.05, wide=.96),
 'blackout': dict(torso=.85, back=.85, arm=.88, leg=.8, neck=.8, wide=.98),
 'nightjar': dict(torso=.62, back=.62, arm=.60, leg=.78, neck=.45, wide=.94),
}


@njit(parallel=True, fastmath=True)
def _field(P, N, A, Bp, Wa, Wb, Ha, Hb, Na, Nb, st, ex, grp, ng, ns, out, fib):
    for i in prange(len(P)):
        x, y, z = abs(P[i, 0]), P[i, 1], P[i, 2]; nx = N[i, 0] if P[i, 0] >= 0 else -N[i, 0]; ny, nz = N[i, 1], N[i, 2]
        g = np.zeros(ng); low = 0.0; best = 0.0; s = 0; nseg = len(A)
        while s < nseg:
            k = st[s]; q0 = 9.0; h0 = 0.0; f0 = 0.0; tx = 0.0; ty = 0.0; tz = 0.0; e = ex[s]; gr = grp[s]
            while s < nseg and st[s] == k:
                dx, dy, dz = Bp[s, 0] - A[s, 0], Bp[s, 1] - A[s, 1], Bp[s, 2] - A[s, 2]; L = dx * dx + dy * dy + dz * dz + 1e-12
                t = ((x - A[s, 0]) * dx + (y - A[s, 1]) * dy + (z - A[s, 2]) * dz) / L; t = min(1.0, max(0.0, t))
                a, b, c = x - A[s, 0] - t * dx, y - A[s, 1] - t * dy, z - A[s, 2] - t * dz
                q = np.sqrt(a * a + b * b + c * c) / (Wa[s] + (Wb[s] - Wa[s]) * t)
                if q < q0:
                    q0 = q; h0 = Ha[s] + (Hb[s] - Ha[s]) * t; f0 = nx * (Na[s, 0] + (Nb[s, 0] - Na[s, 0]) * t) + ny * (Na[s, 1] + (Nb[s, 1] - Na[s, 1]) * t) + nz * (Na[s, 2] + (Nb[s, 2] - Na[s, 2]) * t); l = np.sqrt(L); tx = dx / l; ty = dy / l; tz = dz / l
                s += 1
            if q0 >= 1: continue
            f = min(1.0, max(0.0, (f0 + .05) / .5)); v = h0 * (1 - q0 ** e) ** (1.45 if h0 > 0 else 2.) * f * f * (3 - 2 * f)
            if v < 0: low = min(low, v)
            else:
                g[gr] += v ** 4
                if v > best: best = v; fib[i, 0] = tx if P[i, 0] >= 0 else -tx; fib[i, 1] = ty; fib[i, 2] = tz
        m1 = 0.0; m2 = 0.0; tot = 0.0
        for j in range(ng):
            v = g[j] ** .25; tot += v ** 7
            if v > m1: m2 = m1; m1 = v
            elif v > m2: m2 = v
        out[i, 0] = tot ** (1 / 7.) + low; out[i, 1] = m2 / m1 if m1 > 1e-4 else 0.0; out[i, 2] = m1


class Muscles:
    def __init__(s, B, who):
        from mathutils.bvhtree import BVHTree
        s.B, s.who = B, who; e = E[who]; J = B.J; s.S = []; names = B.base.bones; W = B.base.W; W = np.asarray(B.S @ W); arm = W[:, [i for i, b in enumerate(names) if any(k in b for k in ('arm', 'hand', 'index', 'middle', 'ring', 'pinky', 'thumb'))]].sum(1)
        qa = arm[B.Q].mean(1); T = lambda m: BVHTree.FromPolygons([tuple(p) for p in B.P], B.Q[m].tolist()); every, trunk, arms = T(qa < 9), T((qa < .35)), T((qa > .25) & (B.P[B.Q].mean(1)[:, 0] > 0)); Ns = B.N
        from mathutils import Vector
        def ray(t, o, d, far=2.):
            r = t.ray_cast(Vector(o), Vector(d), far); return None if r[0] is None else (np.array(r[0]), np.array(r[1]))
        def cast(t, o, d, near):
            """Outwards from inside, or back to the nearest skin."""
            r = ray(t, o, d)
            if r is None: q = t.find_nearest(Vector(near)); r = (np.array(q[0]), np.array(q[1]))
            n = r[1]; return r[0], n if n @ np.asarray(d) > 0 or near is not None else -n
        pel, cl = J['pelvis'][0][1], J['clavicle_l'][0][1]; H = cl - pel; sx = J['upperarm_l'][0][0]; U = H / .55 * .5 + .5; s.U = U
        Y = lambda v: pel + v * H
        def F(x, v): p = ray(every, [x * sx, Y(v), 1.], [0, 0, -1.]); return p
        def K(x, v): p = ray(every, [x * sx, Y(v), -1.], [0, 0, 1.]); return p
        def mid(v):
            a, b = F(.3, v), K(.3, v); return (a[0][2] + b[0][2]) / 2
        def Sd(z, v): p = ray(trunk, [1., Y(v), mid(v) + z * U], [-1., 0, 0]); return p
        def Tp(x, z): p = ray(every, [x * sx, cl + .5, J['upperarm_l'][0][2] + z * U], [0, -1., 0]); return p
        sh, el, wr = J['upperarm_l'][0], J['lowerarm_l'][0], J['hand_l'][0]; ua = (el - sh) / np.linalg.norm(el - sh); fa = (wr - el) / np.linalg.norm(wr - el)
        bi = fa - ua * (fa @ ua); bi /= np.linalg.norm(bi); la = np.cross(ua, bi); la = la if la @ np.array([.7, .7, 0]) > 0 else -la
        al = J['middle_01_l'][0] - wr; ac = J['index_01_l'][0] - J['pinky_01_l'][0]; ac = ac - fa * (ac @ fa); ac /= np.linalg.norm(ac); up = np.cross(fa, ac); up = up if up @ np.cross(al, J['index_01_l'][0] - J['pinky_01_l'][0]) > 0 else -up
        c, n = np.cos, np.sin; rad = np.radians
        def Ar(t, f): o = sh + (el - sh) * t; d = bi * c(rad(f)) + la * n(rad(f)); return cast(arms if t > .15 else every, o, d, o + d * .06)
        def Fo(t, f): o = el + (wr - el) * t; d = up * c(rad(f)) + ac * n(rad(f)); return cast(arms, o, d, o + d * .04)
        def ax(a, b, tree):
            A, Z = J[a][0], J[b][0]; D = (Z - A) / np.linalg.norm(Z - A); f = np.array([0, 0, 1.]) - D * D[2]; f /= np.linalg.norm(f); o_ = np.cross(D, f); o_ = o_ if o_[0] > 0 else -o_
            def at(t, g): o = A + (Z - A) * t; d = f * c(rad(g)) + o_ * n(rad(g)); return cast(tree, o, d, o + d * .07)
            return at
        Th, Ca, Nk = ax('thigh_l', 'calf_l', trunk), ax('calf_l', 'foot_l', trunk), ax('neck_01', 'head', trunk)
        s.g = 0
        def put(pts, w, h, k='torso', e=2., same=False):
            """One stroke. w and h: a number, or one for each point."""
            pts = [p for p in pts if p is not None]
            if len(pts) < 2: return
            if not same: s.g += 1
            m = len(pts); w = np.interp(np.linspace(0, 1, m), np.linspace(0, 1, np.size(w)), np.atleast_1d(w)) * U * E[who]['wide'] * (1.34 if np.max(h) > 0 else 1.5); h = np.interp(np.linspace(0, 1, m), np.linspace(0, 1, np.size(h)), np.atleast_1d(h)) * U * E[who][k]
            # a smooth line through the points, dropped back onto the skin
            X = np.array([p[0] for p in pts]); M = np.array([p[1] for p in pts]); q = np.linspace(0, m - 1, (m - 1) * 5 + 1); i = np.clip(q.astype(int), 0, m - 2); f = (q - i)[:, None]; g = lambda j: X[np.clip(j, 0, m - 1)]
            C = .5 * (2 * g(i) + (g(i + 1) - g(i - 1)) * f + (2 * g(i - 1) - 5 * g(i) + 4 * g(i + 1) - g(i + 2)) * f ** 2 + (3 * g(i) - g(i - 1) - 3 * g(i + 1) + g(i + 2)) * f ** 3); D = []; tr = arms if k == 'arm' else every
            for a in range(len(C)): r = tr.find_nearest(Vector(C[a])); C[a] = r[0]; D.append(np.array(r[1]))
            s.S.append((C, np.interp(q, np.arange(m), w), np.interp(q, np.arange(m), h), np.array(D), e, s.g - 1))
        S = True
        woman = who == 'nightjar'
        # ---- chest
        ins = Ar(.16, 28)
        if not woman:
            put([F(.12, .95), F(.40, .935), F(.70, .895), ins], [.026, .036, .034, .018], [.005, .012, .013, .005])
            put([F(.10, .865), F(.36, .84), F(.66, .82), ins], [.034, .048, .044, .018], [.010, .016, .017, .005])
            put([F(.10, .78), F(.34, .765), F(.62, .765), F(.80, .80), ins], [.034, .050, .048, .030, .016], [.012, .019, .019, .011, .004], same=S)
            put([F(.13, .715), F(.36, .70), F(.60, .715), F(.78, .77), ins], [.026, .036, .036, .026, .014], [.010, .018, .018, .011, .004], same=S)
            put([F(0, .94), F(0, .80), F(0, .69)], .009, [-.001, -.0045, -.005])
        # ---- belly
        rows = ((.555, .028), (.435, .030), (.315, .030), (.185, .033))
        for i, (v, w) in enumerate(rows): put([F(.12, v), F(.25, v + .008 - i * .004)], [w * .98, w * .92], [.0125, .0100], e=3.2)
        put([F(.10, .07), F(.17, .06), F(.14, -.06)], [.028, .026, .018], [.008, .007, .003], e=2.4)
        put([F(0, .60), F(0, .40), F(0, .19), F(0, .02)], .010, [-.006, -.007, -.006, -.002])
        put([F(.40, .56), F(.41, .36), F(.40, .16), F(.36, .02)], .012, [-.002, -.0045, -.0045, -.001])        # beside the belly muscles
        # ribs, and the saw-teeth where they meet the side
        for i, v in enumerate((.60, .525, .45, .375)): put([Sd(-.005 - i * .004, v + .075), Sd(.045, v + .025), F(.72 - i * .05, v - .012)], [.013, .016, .009], [.006, .0115, .005])
        put([Sd(-.03, .33), Sd(.035, .265), F(.62, .235), F(.50, .16)], [.030, .038, .030, .014], [.004, .009, .007, .002])
        put([Sd(-.05, .165), Sd(.02, .135), F(.68, .10), F(.52, .06)], [.026, .040, .032, .014], [.006, .013, .010, .002])
        put([Sd(.05, .055), F(.60, -.005), F(.38, -.085), F(.18, -.16)], .012, [-.004, -.008, -.007, -.002])      # the V
        # ---- neck and collarbones
        put([F(.13, .985), F(.42, 1.005), F(.74, .995)], .010, [.005, .006, .004], 'neck')
        put([F(.20, .955), F(.45, .965), F(.68, .945)], .012, -.0035, 'neck')
        put([Nk(.92, 108), Nk(.5, 62), Nk(.02, 24), F(.08, 1.0)], [.016, .015, .012, .008], [.006, .008, .007, .004], 'neck')
        put([Nk(.35, 78), Nk(.0, 58), F(.33, 1.02)], [.012, .013, .010], -.004, 'neck')
        put([Nk(.75, 150), Nk(.1, 122), Tp(.50, -.012), Tp(.80, -.006)], [.024, .036, .034, .018], [.005, .012, .013, .004], 'neck')
        # ---- back
        put([K(.05, 1.06), K(.33, 1.0), K(.72, .985)], [.024, .034, .020], [.007, .010, .005], 'back')
        put([K(.05, .92), K(.32, .925), K(.66, .955)], [.024, .030, .018], [.009, .011, .005], 'back', same=S)
        put([K(.05, .78), K(.22, .82), K(.50, .915)], [.022, .026, .016], [.008, .009, .004], 'back', same=S)
        put([K(.05, .62), K(.12, .69), K(.32, .84)], [.016, .020, .014], [.005, .007, .004], 'back', same=S)
        put([K(.40, .80), K(.62, .835), K(.88, .87)], [.026, .030, .018], [.010, .013, .006], 'back')
        put([K(.44, .70), K(.68, .745), K(.90, .80)], [.022, .026, .018], [.010, .015, .007], 'back')
        put([K(.10, .53), K(.36, .60), K(.70, .655), Ar(.20, -128)], [.026, .038, .036, .020], [.006, .013, .016, .007], 'back')
        put([K(.12, .38), K(.40, .49), K(.76, .575), Ar(.22, -118)], [.024, .038, .038, .018], [.005, .012, .017, .007], 'back', same=S)
        put([K(.24, .20), K(.52, .35), Sd(-.05, .47), Sd(-.03, .60)], [.020, .034, .034, .024], [.003, .009, .014, .008], 'back', same=S)
        put([K(.12, -.02), K(.13, .16), K(.13, .34), K(.12, .48)], [.022, .026, .024, .014], [.007, .013, .011, .004], 'back')
        put([K(0, -.02), K(0, .25), K(0, .60), K(0, .95)], .012, [-.004, -.009, -.008, -.004], 'back')
        # ---- shoulder
        put([F(.72, .975), Ar(.06, 38), Ar(.24, 52), Ar(.44, 72)], [.020, .034, .030, .012], [.005, .016, .014, .004], 'arm')
        put([Tp(.93, .0), Ar(.05, 92), Ar(.24, 90), Ar(.47, 84)], [.022, .034, .032, .012], [.006, .018, .017, .005], 'arm')
        put([K(.76, .96), Ar(.07, 146), Ar(.25, 128), Ar(.45, 98)], [.020, .034, .030, .012], [.006, .016, .014, .004], 'arm')
        # ---- upper arm
        put([Ar(.26, 14), Ar(.55, 16), Ar(.80, 12), Ar(.97, 2)], [.016, .030, .026, .010], [.004, .017, .013, .003], 'arm')
        put([Ar(.26, -22), Ar(.55, -20), Ar(.80, -12), Ar(.97, -2)], [.016, .028, .024, .010], [.004, .016, .012, .003], 'arm', same=S)
        put([Ar(.50, 66), Ar(.72, 58), Ar(.94, 46)], [.012, .020, .014], [.003, .010, .005], 'arm')
        put([Ar(.18, 158), Ar(.38, 142), Ar(.60, 146), Ar(.74, 158)], [.014, .030, .024, .010], [.004, .016, .013, .003], 'arm')
        put([Ar(.10, -138), Ar(.36, -150), Ar(.62, -158), Ar(.80, -168)], [.016, .034, .028, .010], [.004, .016, .014, .003], 'arm')
        put([Ar(.68, -128), Ar(.84, -132), Ar(.96, -140)], [.012, .018, .010], [.003, .008, .003], 'arm')
        put([Ar(.40, 180), Ar(.62, 178), Ar(.86, 180)], [.010, .014, .012], [-.004, -.006, -.002], 'arm')
        put([Ar(.30, -82), Ar(.60, -80), Ar(.90, -70)], .011, [-.003, -.006, -.003], 'arm')
        # ---- forearm
        put([Ar(.76, 74), Fo(.02, 78), Fo(.22, 82), Fo(.46, 86), Fo(.72, 90)], [.013, .025, .027, .018, .008], [.004, .014, .015, .008, .003], 'arm')
        put([Fo(.04, 40), Fo(.24, 42), Fo(.48, 40), Fo(.78, 34)], [.012, .019, .016, .008], [.004, .012, .009, .003], 'arm')
        put([Fo(.06, 4), Fo(.28, 2), Fo(.55, 2), Fo(.86, 0)], [.012, .020, .016, .009], [.004, .012, .009, .003], 'arm')
        put([Fo(.08, -32), Fo(.30, -34), Fo(.58, -34), Fo(.84, -36)], [.010, .016, .013, .007], [.004, .009, .006, .002], 'arm')
        put([Fo(.06, -62), Fo(.45, -60), Fo(.85, -58)], .008, [-.004, -.005, -.003], 'arm')
        put([Fo(.03, -104), Fo(.26, -98), Fo(.55, -104), Fo(.84, -116)], [.014, .024, .018, .008], [.005, .013, .009, .003], 'arm')
        put([Fo(.03, -146), Fo(.26, -146), Fo(.54, -156), Fo(.86, -168)], [.014, .025, .018, .008], [.005, .013, .009, .003], 'arm')
        put([Fo(.05, 160), Fo(.27, 154), Fo(.54, 160), Fo(.88, 172)], [.013, .023, .017, .008], [.005, .012, .008, .003], 'arm')
        # ---- legs
        put([Th(.10, 8), Th(.40, 4), Th(.70, 2), Th(.90, 0)], [.022, .034, .028, .014], [.004, .013, .012, .004], 'leg')
        put([Th(.16, 60), Th(.46, 52), Th(.76, 44), Th(.95, 34)], [.024, .038, .032, .014], [.004, .014, .013, .005], 'leg')
        put([Th(.42, -42), Th(.70, -44), Th(.86, -42), Th(.98, -32)], [.014, .028, .032, .014], [.003, .013, .018, .005], 'leg')
        put([Th(.06, -52), Th(.32, -72), Th(.62, -88)], [.026, .036, .020], [.004, .010, .004], 'leg')
        put([Th(.10, 98), Th(.45, 92), Th(.88, 82)], .012, [-.003, -.007, -.004], 'leg')
        put([Th(.12, 164), Th(.45, 158), Th(.78, 146), Ca(.02, 122)], [.022, .034, .024, .010], [.004, .014, .010, .003], 'leg')
        put([Th(.12, -162), Th(.45, -158), Th(.78, -148), Ca(.02, -124)], [.022, .034, .024, .010], [.004, .014, .010, .003], 'leg')
        put([Ca(-.03, 0), Ca(.03, 0)], .026, .009, 'leg', e=2.6)
        put([Ca(.05, -148), Ca(.20, -140), Ca(.36, -142), Ca(.50, -152)], [.018, .034, .032, .012], [.005, .018, .016, .003], 'leg')
        put([Ca(.05, 154), Ca(.18, 142), Ca(.32, 142), Ca(.43, 152)], [.018, .032, .028, .012], [.005, .016, .013, .003], 'leg')
        put([Ca(.34, -104), Ca(.55, -118), Ca(.76, -150)], [.012, .018, .010], [.003, .009, .003], 'leg')
        put([Ca(.30, 102), Ca(.52, 118), Ca(.74, 150)], [.012, .018, .010], [.003, .009, .003], 'leg')
        put([Ca(.06, 26), Ca(.28, 32), Ca(.55, 24), Ca(.82, 4)], [.012, .020, .015, .007], [.004, .011, .007, .003], 'leg')
        put([Ca(.12, 66), Ca(.40, 72), Ca(.72, 88)], [.010, .015, .009], [.003, .008, .003], 'leg')
        put([Ca(.10, -12), Ca(.45, -14), Ca(.80, -14)], .009, .004, 'leg')
        # flat arrays for the fast part
        A, Z, wa, wb, ha, hb, na, nb, st, ex, gr = ([] for _ in range(11))
        for k, (C, w, h, D, e_, g_) in enumerate(s.S):
            m = len(C) - 1; A.append(C[:-1]); Z.append(C[1:]); wa.append(w[:-1]); wb.append(w[1:]); ha.append(h[:-1]); hb.append(h[1:]); na.append(D[:-1]); nb.append(D[1:]); st += [k] * m; ex += [e_] * m; gr += [g_] * m
        f = lambda x: np.concatenate(x).astype(np.float64); s.a = (f(A), f(Z), f(wa), f(wb), f(ha), f(hb), f(na), f(nb), np.array(st), np.array(ex, float), np.array(gr))

    def raw(s, P, N):
        """Height, how close to a valley between two muscles, and the direction of the fibres."""
        o = np.zeros((len(P), 3)); f = np.zeros((len(P), 3)); _field(np.asarray(P, np.float64), np.asarray(N, np.float64), *s.a, s.g, len(s.S), o, f); return o[:, 0], o[:, 1], f, o[:, 2]

    def __call__(s, P, N):
        h, v, _, _ = s.raw(P, N); t = np.clip((v - .72) / .28, 0, 1); return h - t * t * (3 - 2 * t) * np.minimum(.0022 * s.U, h * .35)
