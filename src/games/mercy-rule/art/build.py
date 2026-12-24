"""python3 build.py <fighter> <out dir> [texture size]: makes one fighter's model and textures."""
import sys, time
from skin import *; from bodies import BODIES; from glb import *; import gear

who, out = sys.argv[1], sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 2048; T = time.time(); only = sys.argv[4] if len(sys.argv) > 4 else ''
base = Base(); spec = dict(BODIES[who]); spec['extra'] = [e for e in spec['extra'] if e[1] and 'BREAST' not in e[0]]
B = Body(base, base.shape(**spec)); B.bake_ao(); B.who = who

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
bone('eye_l', 'head', B.eyeL); bone('eye_r', 'head', B.eyeR); hairbones = gear.hair_bones(B, who)
for n, p, q in hairbones: bone(n, p, q)
nb = len(names); wide = lambda w: np.concatenate([w, np.zeros((len(w), nb - w.shape[1]))], 1)
B.names, B.pos = names, np.array(pos); B.wide = wide; W = wide(twist(W, B.P)); B.SW = W

# ---- face shapes
u = 'expression/units/caucasian/'; T_ = base.target
lr = lambda n: T_(u + n.replace('*', 'left')) + T_(u + n.replace('*', 'right'))
FACE = {
 'blink': lr('eye-*-closure') * 1.0,
 'pain': lr('eye-*-slit') * .9 + lr('eyebrows-*-down') * .8 + T_(u + 'mouth-upward-retraction') * .6 + T_(u + 'mouth-retraction') * .6 + T_(u + 'nose-compression') * .6 + T_(u + 'mouth-open') * .25 + T_(u + 'neck-platysma') * .5,
 'rage': lr('eyebrows-*-down') * 1.0 + T_(u + 'mouth-open') * .55 + T_(u + 'mouth-upward-retraction') * .75 + T_(u + 'mouth-depression-retraction') * .5 + lr('nose-*-elevation') * .7 + T_(u + 'neck-platysma') * .8 + lr('eye-*-opened-up') * .3,
 'open': T_(u + 'mouth-open') * 1.1 + lr('eyebrows-*-inner-up') * .4,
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
helper('teeth', 'helper-upper-teeth', 'helper-lower-teeth', mat='teeth'); helper('tongue', 'helper-tongue', mat='tongue')
helper('lashes', 'helper-l-eyelashes-1', 'helper-l-eyelashes-2', 'helper-r-eyelashes-1', 'helper-r-eyelashes-2', mat='lashes')
for k, c in (('l', B.eyeL), ('r', B.eyeR)):
    r = B.eye_r * .985; th = np.concatenate([np.linspace(0, .62, 14), np.linspace(.7, 1.9, 9)]); ph = np.linspace(0, 2 * np.pi, 33)
    t, f = np.meshgrid(th, ph, indexing='ij'); rr = r * (1 + .062 * smooth(.56, .30, t)); X = np.stack([np.sin(t) * np.cos(f), np.sin(t) * np.sin(f), np.cos(t)], -1); p = (X * rr[..., None]).reshape(-1, 3) + c
    uv = np.stack([.5 + t / 1.9 * .5 * np.cos(f), .5 + t / 1.9 * .5 * np.sin(f)], -1).reshape(-1, 2); a = np.arange(22)[:, None] * 33 + np.arange(32)[None]; Q = np.stack([a, a + 33, a + 34, a + 1], -1).reshape(-1, 4)
    w = np.zeros((len(p), nb)); w[:, names.index('eye_' + k)] = 1; n = X.reshape(-1, 3); g.mesh('eye_' + k, p, n, tris(Q), uv, w, 'eye_' + k)
g.save(f'{out}/{who}.glb'); print('model', time.time() - T)
if only != 'geo':
    sz = dict(head=N, arms=N, body=N if who in ('anvil', 'nightjar') else N // 2)
    for n, f in (('head', head), ('arms', arms), ('body', body)):
        if not ((B.atlas == n) & ~hide).any(): continue
        c = f(B, who, sz[n]); c.save(f'{out}/{who}_{n}', dict(m=sz[n] // 2))
        if hasattr(c, 'dmg'):
            from PIL import Image; Image.fromarray((np.clip(c.full(c.dmg), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024)).save(f'{out}/{who}_dmg.webp', quality=88)
        if who == 'blackout' and hasattr(c, 'emit') and c.emit.any():
            from PIL import Image; Image.fromarray((np.clip(c.full(c.emit), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024)).save(f'{out}/{who}_{n}_e.webp', quality=80)
print('done', time.time() - T)
