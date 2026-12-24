"""Puts movement on a fighter's skeleton: recorded motion (retarget) or key poses solved with IK (Author)."""
import numpy as np
from mocap import *

BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']
PAR = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20]
I = {b: i for i, b in enumerate(BONES)}
SRC = ['Hips', 'LowerBack', 'Spine', 'Spine1', 'Neck1', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']
ID = np.array([1., 0, 0, 0])
MIR = [I[b[:-2] + ('_r' if b.endswith('_l') else '_l')] if b[-2:] in ('_l', '_r') else i for i, b in enumerate(BONES)]


class Rig:
    def __init__(s, joints, floor):
        """joints: rest world positions (metres); floor: the height of the soles."""
        s.J = np.array([joints[b] for b in BONES]) - [0, floor, 0]; s.off = np.array([s.J[i] - (s.J[p] if p >= 0 else 0) for i, p in enumerate(PAR)]); L = lambda a, b: np.linalg.norm(s.J[I[a]] - s.J[I[b]])
        s.leg = L('thigh_l', 'calf_l') + L('calf_l', 'foot_l'); s.arm = L('upperarm_l', 'lowerarm_l') + L('lowerarm_l', 'hand_l'); s.hip = s.J[0][1]; s.ank = s.J[I['foot_l']][1]; s.ball = s.J[I['ball_l']][1]; s.k = s.leg / .82
        s.hand = {k: (np.asarray(joints['middle_01_' + k]) - joints['hand_' + k]) for k in 'lr'}; s.across = {k: (np.asarray(joints['index_01_' + k]) - joints['pinky_01_' + k]) for k in 'lr'}

    def fk(s, W, root):
        """World rotations + pelvis position -> joint positions."""
        P = np.zeros(W.shape[:-1] + (3,)); P[..., 0, :] = root
        for i, p in enumerate(PAR):
            if p >= 0: P[..., i, :] = P[..., p, :] + qrot(W[..., p, :], np.broadcast_to(s.off[i], P[..., i, :].shape))
        return P

    def ground(s, W, root, air=False):
        """Lifts or lowers the body so the lowest foot is on the floor (or just never below it, if it leaves the ground)."""
        P = s.fk(W, root); toe = lambda k: P[:, I['ball_' + k], 1] - s.ball; heel = lambda k: P[:, I['foot_' + k], 1] - s.ank - .0; low = np.minimum.reduce([toe('l'), toe('r'), heel('l'), heel('r')]); root = root.copy()
        if air: root[:, 1] -= np.minimum(low, 0)
        else:
            from scipy.ndimage import gaussian_filter1d
            root[:, 1] -= gaussian_filter1d(low, 1.5) if len(low) > 6 else low
        return root

    def ik(s, W, P, a, b, c, target, pole, k=1.):
        """Two-bone IK in place on world rotations: joints a-b-c reach for target, b bends towards pole (a direction)."""
        A = P[I[a]]; l1 = np.linalg.norm(s.off[I[b]]); l2 = np.linalg.norm(s.off[I[c]]); d = target - A; L = np.linalg.norm(d); L2 = np.clip(L, .05, (l1 + l2) * .999); d = d / max(L, 1e-6); pole = pole - d * (pole @ d); pole /= max(np.linalg.norm(pole), 1e-6); x = (l1 * l1 - l2 * l2 + L2 * L2) / (2 * L2); h = np.sqrt(max(l1 * l1 - x * x, 0)); B = A + d * x + pole * h; C = A + d * L2
        for bone, child, to in ((a, b, B - A), (b, c, C - B)):
            cur = qrot(W[I[bone]], s.off[I[child]]); W[I[bone]] = qmul(qfrom(cur, to), W[I[bone]])
        P[I[b]] = B; P[I[c]] = C


def retarget(rig, name, a, b, mirror=False, yaw=0., keep=0., air=False, fps=30, speed=1., smooth=.6):
    """Frames a..b (60 a second) of a recording on this body, facing +Z at the start, travelling removed (keep = how
    much of it to keep). Returns local rotations [n, bones, 4] and the pelvis path."""
    names, par, Q, P = bvh(name); J = [names.index(n) for n in SRC]; q, p = Q[:, J], P[:, J]; t = np.arange(a, b + .001, 60 / fps * speed).clip(0, len(q) - 1.001); f = np.floor(t).astype(int); u = t - f; q = np.where(((q * np.roll(q, 1, 0)).sum(-1, keepdims=True) < 0), q, q); qt = slerp(q[f], q[f + 1], u[:, None] * np.ones((1, len(J)))); pt = p[f] * (1 - u)[:, None, None] + p[f + 1] * u[:, None, None]
    D = qmul(qt, qinv(q[0])[None]); W = np.empty_like(D); rest = lambda i, c: rig.J[I[c]] - rig.J[i]; ch = {'clavicle': 'upperarm', 'upperarm': 'lowerarm', 'lowerarm': 'hand', 'thigh': 'calf', 'calf': 'foot'}
    for i, bn in enumerate(BONES):
        root = bn[:-2]; al = ID
        if root in ('upperarm', 'lowerarm', 'thigh', 'calf'): c = I[ch[root] + bn[-2:]]; al = qfrom(rest(i, BONES[c]), p[0, c] - p[0, i])
        elif root == 'hand': al = qfrom(rig.hand[bn[-1]], (p[0, i] - p[0, I['lowerarm' + bn[-2:]]]))
        W[:, i] = qmul(D[:, i], np.broadcast_to(al, D[:, i].shape))
    if mirror: W = W[:, MIR] * [1, 1, -1, -1]; pt = pt[:, MIR] * [-1, 1, 1]
    fw = qrot(W[0, 0], np.array([0, 0, 1.])) * [1, 0, 1]; y = np.arctan2(fw[0], fw[2]); r = qaxis([0, 1, 0], np.full(len(W), -y + np.radians(yaw))); W = qmul(r[:, None], W); k = rig.leg / (np.linalg.norm(p[0, I['calf_l']] - p[0, I['thigh_l']]) + np.linalg.norm(p[0, I['foot_l']] - p[0, I['calf_l']])); pt = qrot(r[:, None] * np.ones((1, len(J), 1)), pt) * k
    from scipy.ndimage import gaussian_filter1d
    root = pt[:, 0].copy(); feet = (pt[:, I['foot_l']] + pt[:, I['foot_r']]) / 2; root[:, [0, 2]] = (root - root[0] * (1 - 0))[:, [0, 2]] * keep + (root - gaussian_filter1d(feet, 9, axis=0))[:, [0, 2]] * (1 - keep)
    if smooth: W = qnorm(gaussian_filter1d(cont(W), smooth, axis=0))
    root = rig.ground(W, root, air); return local(W), root


def cont(q):
    """Flips signs so rotations change smoothly from frame to frame."""
    q = q.copy()
    for i in range(1, len(q)): q[i] = np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -q[i], q[i])
    return q
def local(W): return np.stack([W[..., i, :] if p < 0 else qmul(qinv(W[..., p, :]), W[..., i, :]) for i, p in enumerate(PAR)], -2)
def world(L):
    W = np.empty_like(L)
    for i, p in enumerate(PAR): W[..., i, :] = L[..., i, :] if p < 0 else qmul(W[..., p, :], L[..., i, :])
    return W


def euler(yaw=0., pitch=0., roll=0.):
    """Degrees. yaw turns left (+), pitch bows forward (+), roll leans to the body's left (+)... applied yaw, then pitch, then roll."""
    f = lambda ax, d: qaxis(ax, np.radians(d)); return qmul(qmul(f([0, 1, 0], yaw), f([1, 0, 0], pitch)), f([0, 0, 1], -roll))


class Author:
    """Key poses. Channels (units: metres on an average body, degrees), all in the fighter's own space, facing +Z:
    hip (x,y,z offset from standing), hy/hp/hr pelvis yaw/pitch/roll, cy/cp/cr chest, ny/np head (relative to facing),
    lh/rh hand position from the chest's centre in facing space, le/re elbow direction, lp/rp hand turn (pitch, yaw, roll),
    lf/rf foot position on the floor (x, lift, z), ly/ry foot yaw, lt/rt foot pitch (toe down +), sh shoulder shrug."""
    def __init__(s, rig, base): s.rig = rig; s.base = {k: np.atleast_1d(np.asarray(v, float)) for k, v in base.items()}

    def clip(s, keys, fps=30, lag=True, loop=False, base=None):
        """keys: list of (time in seconds, {channel: value}, optional ease). Channels hold their last value."""
        from scipy.interpolate import PchipInterpolator
        base = {**s.base, **{k: np.atleast_1d(np.asarray(v, float)) for k, v in (base or {}).items()}}; T = [k[0] for k in keys]; n = int(round(T[-1] * fps)) + 1; tt = np.arange(n) / fps; ch = {}
        LAG = dict(cy=.018, cp=.018, cr=.018, ny=-.02, lh=.030, rh=.030, lp=.05, rp=.05, le=.03, re=.03)
        for c, b in base.items():
            t_, v_ = [], []
            for k in keys:
                if c in k[1]: x = k[1][c]; t_.append(k[0]); v_.append(b if x is None else np.atleast_1d(np.asarray(x, float)))
            if not t_: ch[c] = np.tile(b, (n, 1)); continue
            if t_[0] > T[0]: t_.insert(0, T[0]); v_.insert(0, b)
            if t_[-1] < T[-1]: t_.append(T[-1]); v_.append(v_[-1])
            q = tt - (LAG.get(c, 0) if lag else 0) * np.clip(np.minimum(tt, T[-1] - tt) * 8, 0, 1); ch[c] = PchipInterpolator(t_, np.array(v_))(q.clip(T[0], T[-1])) if len(t_) > 1 else np.tile(v_[0], (n, 1))
        return s.solve(ch, n)

    def solve(s, ch, n):
        r = s.rig; k = r.k; out = np.zeros((n, len(BONES), 4)); roots = np.zeros((n, 3)); g = lambda c, i: ch[c][i]
        for i in range(n):
            W = np.tile(ID, (len(BONES), 1)); H = euler(g('hy', i)[0], g('hp', i)[0], g('hr', i)[0]); C = euler(g('cy', i)[0], g('cp', i)[0], g('cr', i)[0]); N = euler(g('ny', i)[0], g('np', i)[0], g('nr', i)[0] if 'nr' in ch else 0)
            W[0] = H
            for b, t in (('spine_01', .30), ('spine_02', .65), ('spine_03', 1.)): W[I[b]] = slerp(H, C, t)
            W[I['neck_01']] = slerp(C, N, .5); W[I['head']] = N; root = np.array([0, r.hip, 0]) + g('hip', i) * k; sh = g('sh', i)
            for j, kk in enumerate('lr'): W[I['clavicle_' + kk]] = qmul(C, qaxis([0, 0, 1], np.radians(sh[min(j, len(sh) - 1)] * (1 if kk == 'l' else -1)))); 
            for kk in 'lr':
                for b in ('upperarm_', 'lowerarm_', 'hand_'): W[I[b + kk]] = W[I['clavicle_' + kk]]
                for b in ('thigh_', 'calf_'): W[I[b + kk]] = H
            P = r.fk(W, root); cen = P[I['spine_03']] + qrot(C, np.array([0, .12, 0.]) * k); fy = C if False else None
            for kk, h, e, hp in (('l', 'lh', 'le', 'lp'), ('r', 'rh', 're', 'rp')):
                tgt = cen + g(h, i) * k; r.ik(W, P, 'upperarm_' + kk, 'lowerarm_' + kk, 'hand_' + kk, tgt, g(e, i).copy())
                # the hand: straight on from the forearm, then turned. "Roll" 0 = back of the hand up/outwards
                fd = qrot(W[I['lowerarm_' + kk]], r.off[I['hand_' + kk]]); fd /= np.linalg.norm(fd); p_, y_, ro = g(hp, i); a0 = r.hand[kk] / np.linalg.norm(r.hand[kk]); c0 = r.across[kk] - a0 * (r.across[kk] @ a0); c0 /= np.linalg.norm(c0); R0 = np.stack([a0, c0, np.cross(a0, c0)], 1)
                inn = np.array([-1. if kk == 'l' else 1., 0, 0]); inn = inn - fd * (inn @ fd); inn = inn if np.linalg.norm(inn) > .2 else np.array([0, 0, 1.]) - fd * fd[2]; inn /= np.linalg.norm(inn); R1 = np.stack([fd, inn, np.cross(fd, inn)], 1); q0 = mat2q(R1 @ R0.T); sg = 1 if kk == 'l' else -1
                q1 = qmul(qaxis(fd, np.radians(ro * sg)), q0); ax = qrot(q1, c0); q1 = qmul(qaxis(ax, np.radians(p_ * sg)), q1); W[I['hand_' + kk]] = qmul(qaxis(np.cross(fd, ax), np.radians(y_ * sg)), q1)
                # share the wrist's twist with the forearm
                tw = qmul(W[I['hand_' + kk]], qinv(W[I['lowerarm_' + kk]])); d = tw[1:] @ fd; tq = np.r_[tw[0], fd * d]; nrm = np.linalg.norm(tq)
                if nrm > 1e-6: tq = tq / nrm; tq = tq if tq[0] >= 0 else -tq; W[I['lowerarm_' + kk]] = qmul(slerp(ID, tq, .55), W[I['lowerarm_' + kk]])
            for kk, f, y, t in (('l', 'lf', 'ly', 'lt'), ('r', 'rf', 'ry', 'rt')):
                fp = g(f, i); Fq = euler(g(y, i)[0], g(t, i)[0], 0); ball = np.array([fp[0] * k, r.ball + fp[1] * k, fp[2] * k]); ank = ball - qrot(Fq, r.off[I['ball_' + kk]]); kn = qrot(euler(g(y, i)[0] * .75 + g('hy', i)[0] * .25, 0, 0), np.array([0, .12, 1.])); kn = kn + (g(f[0] + 'k', i) if f[0] + 'k' in ch else 0); r.ik(W, P, 'thigh_' + kk, 'calf_' + kk, 'foot_' + kk, ank, kn); W[I['foot_' + kk]] = Fq; W[I['ball_' + kk]] = euler(g(y, i)[0], min(g(t, i)[0], 0) if fp[1] < .04 else g(t, i)[0], 0)
            out[i] = W; roots[i] = root
        return local(cont(out)), roots


def mat2q(m):
    t = np.trace(m)
    if t > 0: s = np.sqrt(t + 1) * 2; return np.array([s / 4, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s])
    i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3; s = np.sqrt(max(1 + m[i, i] - m[j, j] - m[k, k], 1e-9)) * 2; q = np.zeros(4); q[0] = (m[k, j] - m[j, k]) / s; q[i + 1] = s / 4; q[j + 1] = (m[j, i] + m[i, j]) / s; q[k + 1] = (m[k, i] + m[i, k]) / s; return q


def blend(A, B, w):
    """Mix two clips of the same length; w is per frame or [frames, bones]."""
    w = np.asarray(w, float); w = w if w.ndim == 2 else np.repeat(w[:, None], len(BONES), 1); return slerp(A[0], B[0], w), A[1] * (1 - w[:, :1]) + B[1] * w[:, :1]
def warp(clip, src, dst, fps=30):
    """Re-times a clip: moments src (seconds) land on dst."""
    from scipy.interpolate import PchipInterpolator
    q, r = clip; n = int(round(dst[-1] * fps)) + 1; t = PchipInterpolator(dst, src)(np.arange(n) / fps) * fps; t = t.clip(0, len(q) - 1.0001); f = np.floor(t).astype(int); g = np.minimum(f + 1, len(q) - 1); u = t - f; return slerp(q[f], q[g], u[:, None] * np.ones((1, len(BONES)))), r[f] * (1 - u)[:, None] + r[g] * u[:, None]
def bridge(clip, pose, a, b):
    """Eases the first a and last b frames of a clip from and to a resting pose (rotations, root)."""
    q, r = clip; n = len(q); w = np.ones(n); s = lambda x: x * x * (3 - 2 * x)
    if a: w[:a] = s(np.arange(a) / a)
    if b: w[n - b:] = np.minimum(w[n - b:], s(np.arange(b)[::-1] / b))
    P = np.broadcast_to(pose[0], q.shape); return slerp(P, q, w[:, None] * np.ones((1, len(BONES)))), pose[1] * (1 - w[:, None]) + r * w[:, None]


def save(path, clips):
    """[{name, n, off}] as JSON + 16-bit numbers: per frame, pelvis xyz (mm) then each bone's rotation."""
    import json, struct
    meta, data, o = {}, [], 0
    for name, (q, r) in clips.items():
        q = cont(qnorm(q)); d = np.concatenate([np.clip(r * 8000, -32767, 32767), (q.reshape(len(q), -1) * 32767)], 1).round().astype('<i2'); meta[name] = [o, len(q)]; o += len(q); data.append(d)
    h = json.dumps(dict(bones=BONES, clips=meta), separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4); open(path, 'wb').write(struct.pack('<I', len(h)) + h + np.concatenate(data).tobytes())
