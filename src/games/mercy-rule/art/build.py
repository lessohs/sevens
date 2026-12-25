"""python3 build.py <fighter> <out dir> [texture size]: makes one fighter's model and textures."""
import sys, time
from skin import *; from bodies import BODIES; from glb import *; import gear

who, out = sys.argv[1], sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 2048; T = time.time(); only = sys.argv[4] if len(sys.argv) > 4 else ''
base = Base(); spec = dict(BODIES[who]); spec['extra'] = [e for e in spec['extra'] if e[1] and 'BREAST' not in e[0]]
B = Body(base, base.shape(**spec)); B.bake_ao(); B.who = who; B.sculpt(who)

# ---- skeleton: the mesh's own joints, plus twist joints (so wrists and shoulders don't pinch) and eyes
names = list(base.bones); par = [names.index(base.rig[b]['parent']) if base.rig[b]['parent'] else -1 for b in names]; pos = [B.J[b][0] for b in names]
pos[0] = np.array([0, B.P[np.unique(B.Q)][:, 1].min(), 0.])
W = B.W.copy(); W0 = base.W.copy()
def bone(n, p, q): names.append(n); par.append(names.index(p)); pos.append(np.asarray(q)); return len(names) - 1
def twist(W, P):
    W = np.concatenate([W, np.zeros((len(W), 4))], 1)
    for i, (k, seg, a, b) in enumerate([(k, seg, a, b) for k in 'lr' for seg, a, b in (('lowerarm', 'lowerarm', 'hand'), ('upperarm', 'upperarm', 'lowerarm'))]):
        A, E = B.J[f'{a}_{k}'][0], B.J[f'{b}_{k}'][0]; t = np.clip(((P - A) @ (E - A)) / ((E - A) @ (E - A)), 0, 1); j = names.index(f'{seg}_{k}'); w = W[:, j].copy()
        s = smooth(.1, .95, t) if seg == 'lowerarm' else smooth(.85, .15, t); W[:, j] = w * (1 - s); W[:, len(base.bones) + i] = w * s
    return W
for k in 'lr':
    for seg, e in (('lowerarm', 'hand'), ('upperarm', 'lowerarm')): bone(f'{seg}_twist_{k}', f'{seg}_{k}', B.J[f'{seg}_{k}'][0] if seg == 'upperarm' else (B.J[f'{seg}_{k}'][0] + B.J[f'{e}_{k}'][0]) / 2)
B.twist = lambda P, w: twist(w, P)
bone('eye_l', 'head', B.eyeL); bone('eye_r', 'head', B.eyeR); hairbones = gear.hair_bones(B, who) + gear.tail_bones(B, who)
for n, p, q in hairbones: bone(n, p, q)
nb = len(names); wide = lambda w: np.concatenate([w, np.zeros((len(w), nb - w.shape[1]))], 1)
B.names, B.pos = names, np.array(pos); B.wide = wide; W = wide(twist(W, B.P)); B.SW = W

# ---- face shapes
u = 'expression/units/caucasian/'; T_ = lambda p: base.target(p) * (.15 if who == 'blackout' and '/mouth-' in p else 1)    # a mouth behind a mask stays behind it
lr = lambda n: T_(u + n.replace('*', 'left')) + T_(u + n.replace('*', 'right'))
FACE = {
 'blink': lr('eye-*-closure') * 1.0,
 'pain': lr('eye-*-slit') * .75 + lr('eye-*-closure') * .3 + lr('eyebrows-*-down') * 1.25 + lr('eyebrows-*-inner-up') * .35 + T_(u + 'mouth-upward-retraction') * .62 + T_(u + 'mouth-retraction') * .85 + T_(u + 'mouth-depression-retraction') * .35 + T_(u + 'nose-compression') * .7 + lr('nose-*-elevation') * .3 + T_(u + 'mouth-open') * .3 + T_(u + 'neck-platysma') * .9,
 'rage': lr('eyebrows-*-down') * 1.4 + T_(u + 'mouth-open') * .8 + T_(u + 'mouth-upward-retraction') * .6 + T_(u + 'mouth-depression-retraction') * .6 + T_(u + 'mouth-retraction') * .3 + lr('nose-*-elevation') * .5 + lr('nose-*-dilatation') * .7 + T_(u + 'neck-platysma') * 1.1 + lr('eye-*-opened-up') * .5,
 'open': T_(u + 'mouth-open') * 1.1 + lr('eyebrows-*-inner-up') * .4,
 'glare': lr('eyebrows-*-down') * (.95 if who == 'anvil' else 1.25) + lr('eye-*-slit') * {'anvil': .18, 'cormac': .06, 'nightjar': .10, 'blackout': .08}[who] + T_(u + 'mouth-compression') * .55 + T_(u + 'mouth-depression') * .35 + lr('nose-*-elevation') * .35 + lr('nose-*-dilatation') * .4 + T_(u + 'neck-platysma') * .35 - T_(u + 'mouth-parling') * .4,
 'smirk': T_(u + 'mouth-corner-puller') * .55 + lr('eye-*-slit') * .35 + lr('eyebrows-*-extern-up') * .4,
}
B.FACE = FACE
g = Glb(); g.skeleton(names, par, pos)

# ---- body surface: hide what the clothes cover, puff out what is wrapped
gear.build(B, who, g, out, N); P = B.P.copy(); hide = gear.hidden(B, who); P += B.N * gear.puff(B, who)[:, None]
for at in ('head', 'arms', 'body'):
    m = (B.atlas == at) & ~hide
    if not m.any(): continue
    vi, uv, Q = split(B.Q[m], B.tuv[m])
    mo = {k: np.asarray(B.S @ d)[vi] / 10 for k, d in FACE.items()} if at == 'head' else None
    g.mesh(at, P[vi], B.N[vi], tris(Q), uv, W[vi], at, mo)
print('body', time.time() - T)

# ---- teeth, tongue, lashes, eyes
def helper(name, *groups, mat, morph=True):
    f = base.faces(*groups); F = base.F[f]; vi, uv, Q = split(F, base.VT[base.FT[f]]); V = B.V0 / 10; n = normals(V, F); w = np.zeros((len(vi), nb)); w[:, names.index('head')] = 1
    g.mesh(name, V[vi], n[vi], tris(Q), uv, w, mat, {k: d[vi] / 10 for k, d in FACE.items()} if morph else None)
def teeth():
    """Two rows of separate teeth set in gums. The body model only has rough blocks there: they say where the rows sit and how the jaw carries them."""
    TP, TN, TQ, TU, GP, GN, GQ = [], [], [], [], [], [], []; TM = {k: [] for k in FACE}; GM = {k: [] for k in FACE}
    V = B.V0 / 10
    for up, grp, wid, hei in ((1, 'helper-upper-teeth', [8.4, 6.6, 7.6, 7, 6.8, 9.5], [10, 8.6, 9.8, 8, 7.4, 6.8, 6.4]), (-1, 'helper-lower-teeth', [5.4, 5.9, 6.8, 7, 7.2, 10], [8.4, 8.6, 9.6, 8, 7.4, 6.8, 6.4])):
        vi = np.unique(base.F[base.faces(grp)]); H = V[vi]; hw = np.abs(H[:, 0]).max() * (.74 if up > 0 else .62); zf = H[:, 2].max() - .0015; zb = H[np.abs(H[:, 0]) > hw * .9][:, 2].mean() if (np.abs(H[:, 0]) > hw * .9).any() else zf - .03
        zb = np.clip(zb, zf - .030, zf - .024); bite = np.percentile(H[:, 1], 12 if up > 0 else 88)
        # The row: a horseshoe, measured along its length.
        th = np.linspace(-np.pi / 2, np.pi / 2, 401); ax = hw * np.sin(th); az = zb + (zf - zb) * np.cos(th) ** .92; sl = np.concatenate([[0], np.cumsum(np.hypot(np.diff(ax), np.diff(az)))]); mid = sl[-1] / 2; k = mid * .97 / (sum(wid) / 1000)
        at = lambda q: np.stack([np.interp(q, sl, ax), 0 * q, np.interp(q, sl, az)], -1)
        A = np.c_[H, np.ones(len(H))]; fit = {n: np.linalg.lstsq(A, d[vi] / 10, rcond=None)[0] for n, d in FACE.items()}; move = lambda X, n: np.c_[X, np.ones(len(X))] @ fit[n]
        nu, nv = 12, 7; pu, pv = np.meshgrid(np.linspace(0, 2 * np.pi, nu + 1), np.linspace(-np.pi / 2, np.pi / 2, nv + 1), indexing='ij'); sp = lambda x, e: np.sign(x) * np.abs(x) ** e
        c0, s0, cv, sv = np.cos(pu), np.sin(pu), np.cos(pv), np.sin(pv); L = np.stack([sp(cv, .45) * sp(c0, .62), sp(sv, .6), sp(cv, .45) * sp(s0, .62)], -1).reshape(-1, 3); n0 = np.stack([cv * c0, sv, cv * s0], -1).reshape(-1, 3)
        grid = (np.arange(nu)[:, None] * (nv + 1) + np.arange(nv)[None])[..., None] + np.array([0, nv + 1, nv + 2, 1]); grid = grid.reshape(-1, 4)
        for side in (-1, 1):
            run = 0
            for i, (w, h) in enumerate(zip(wid, hei)):
                w, h = w * k / 1000, h * min(1.05, k) / 1000; q = np.array([mid + side * (run + w / 2)]); run += w; c = at(q)[0]; t = (at(q + 1e-4) - at(q - 1e-4))[0]; t /= np.linalg.norm(t); o = np.array([-t[2], 0, t[0]]); o *= np.sign(o[2] + 1e-6) if i < 3 else np.sign(o @ [np.sign(c[0]) or 1, 0, .2])
                e = (L[:, 1] + 1) / 2; e = 1 - e if up > 0 else e; back = i > 2; dep = (.0032 if i < 2 else .0038 if i == 2 else .0046) * (1 - (0 if back else .55) * e)
                X = c + t * (L[:, 0] * w * .485 * (.80 + .20 * smooth(0, .6, e)))[:, None] + o * (L[:, 2] * dep - .0012 * e)[:, None]; tip = .0012 * (i == 2) * (1 - np.abs(L[:, 0])) * smooth(.7, 1, e); lat = .0009 * (i == 1)
                X[:, 1] = bite - up * (.0006 if up < 0 else -.0002) + up * ((1 - e) * h + lat * e - tip); N_ = t * n0[:, :1] + o * n0[:, 2:3]; N_[:, 1] = n0[:, 1]
                TQ.append(grid + sum(map(len, TP))); TP.append(X); TN.append(N_); TU.append(np.stack([np.clip(e, .02, .98), np.full(len(e), max(.02, .94 - i / 6))], -1))
                for n in FACE: TM[n].append(move(X, n))
        # Gums: a soft ridge the teeth stand in, dipping between them.
        m = 72; q = np.linspace(mid * (.06 if up > 0 else .5), mid * (1.94 if up > 0 else 1.5), m); c = at(q); t = np.gradient(c, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; o = np.stack([-t[:, 2], 0 * q, t[:, 0]], 1); o *= np.where((o * (c - [0, 0, zb - .004])).sum(1) < 0, -1, 1)[:, None]; r = 10; a = np.linspace(0, 2 * np.pi, r, endpoint=False); ca, sa = np.cos(a), np.sin(a)
        X = c[:, None] + o[:, None] * (ca * .0046)[None, :, None]; X[..., 1] = bite + up * (.0128 * min(1.05, k) + sa * .0056)[None]; nn = o[:, None] * ca[None, :, None]; nn = nn + np.array([0, up, 0]) * sa[None, :, None]
        i, j = np.meshgrid(np.arange(m - 1), np.arange(r), indexing='ij'); Q = np.stack([i * r + j, (i + 1) * r + j, (i + 1) * r + (j + 1) % r, i * r + (j + 1) % r], -1).reshape(-1, 4); GQ.append(Q + sum(map(len, GP))); X = X.reshape(-1, 3); GP.append(X); GN.append(nn.reshape(-1, 3))
        for n in FACE: GM[n].append(move(X, n))
    for name, mat, P_, N_, Q_, U_, M_ in (('teeth', 'teeth', TP, TN, TQ, TU, TM), ('tongue_gums', 'tongue', GP, GN, GQ, None, GM)):
        P_ = np.concatenate(P_); N_ = np.concatenate(N_); N_ /= np.maximum(np.linalg.norm(N_, axis=1), 1e-9)[:, None]; Q_ = np.concatenate(Q_); w = np.zeros((len(P_), nb)); w[:, names.index('head')] = 1; T3 = tris(Q_)
        fn = np.cross(P_[T3[:, 1]] - P_[T3[:, 0]], P_[T3[:, 2]] - P_[T3[:, 0]]); flip = (fn * N_[T3].sum(1)).sum(1) < 0; T3 = np.where(flip[:, None], T3[:, ::-1], T3)
        g.mesh(name, P_, N_, T3, np.concatenate(U_) if U_ else np.zeros((len(P_), 2)), w, mat, {n: np.concatenate(v) for n, v in M_.items()})
teeth(); helper('tongue', 'helper-tongue', mat='tongue')
helper('lashes', 'helper-l-eyelashes-1', 'helper-l-eyelashes-2', 'helper-r-eyelashes-1', 'helper-r-eyelashes-2', mat='lashes')
for k, c in (('l', B.eyeL), ('r', B.eyeR)):
    r = B.eye_r * .985; th = np.concatenate([np.linspace(0, .62, 14), np.linspace(.7, 1.9, 9)]); ph = np.linspace(0, 2 * np.pi, 33)
    t, f = np.meshgrid(th, ph, indexing='ij'); rr = r * (1 + .062 * smooth(.56, .30, t)); X = np.stack([np.sin(t) * np.cos(f), np.sin(t) * np.sin(f), np.cos(t)], -1); p = (X * rr[..., None]).reshape(-1, 3) + c
    uv = np.stack([.5 + t / 1.9 * .5 * np.cos(f), .5 + t / 1.9 * .5 * np.sin(f)], -1).reshape(-1, 2); a = np.arange(22)[:, None] * 33 + np.arange(32)[None]; Q = np.stack([a, a + 33, a + 34, a + 1], -1).reshape(-1, 4)
    w = np.zeros((len(p), nb)); w[:, names.index('eye_' + k)] = 1; n = X.reshape(-1, 3); g.mesh('eye_' + k, p, n, tris(Q), uv, w, 'eye_' + k)
g.save(f'{out}/{who}.glb'); print('model', time.time() - T)
if only != 'geo':
    sz = dict(head=N, arms=N, body=N if who != 'blackout' else N // 2)
    for n, f in (('head', head), ('arms', arms), ('body', body)):
        if not ((B.atlas == n) & ~hide).any(): continue
        c = f(B, who, sz[n]); c.save(f'{out}/{who}_{n}', dict(m=sz[n] // 2))
        if hasattr(c, 'dmg'):
            from PIL import Image; Image.fromarray((np.clip(c.full(c.dmg), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024)).save(f'{out}/{who}_dmg.webp', quality=88)
        if who == 'blackout' and hasattr(c, 'emit') and c.emit.any():
            from PIL import Image; Image.fromarray((np.clip(c.full(c.emit), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024)).save(f'{out}/{who}_{n}_e.webp', quality=80)
print('done', time.time() - T)
