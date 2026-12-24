"""python3 crowd.py <out dir>: photographs a crowd. Twelve people in five poses, drawn into one picture (crowd.webp)."""
import sys, os, numpy as np, bpy
from human import *; from rig import *
from PIL import Image
out = sys.argv[1]; rng = np.random.default_rng(3); base = Base(); BF = base.faces('body'); F0 = base.F[BF]; CW, CH = 160, 304
STAND = dict(hip=(0, -.015, 0), hy=0, hp=0, hr=0, cy=0, cp=4, cr=0, ny=0, np=6, nr=0, lh=(.24, -.42, .10), rh=(-.24, -.42, .10), le=(.5, -.5, -1), re=(-.5, -.5, -1), lp=(0, 0, 0), rp=(0, 0, 0), lf=(.12, 0, .03), rf=(-.12, 0, 0), ly=12, ry=-12, lt=0, rt=0, sh=(0, 0))
POSES = [dict(lh=(.05, -.12, .24), rh=(-.05, -.09, .26), le=(1, -.6, .1), re=(-1, -.6, .1), cy=8), dict(lh=(.30, .62, .10), rh=(-.28, .66, .06), le=(1, 0, 0), re=(-1, 0, 0), np=-8, cp=-8, sh=(20, 20)), dict(rh=(-.20, .66, .14), re=(-1, 0, .1), lh=(.20, -.02, .24), le=(1, -.8, 0), cy=18, sh=(0, 22), np=-4), dict(rh=(-.08, .42, .34), re=(-1, -.6, 0), lh=(.10, .30, .32), le=(1, -.7, 0), np=-4), dict(lh=(.13, .20, .24), rh=(-.13, .22, .24), le=(1, -.7, 0), re=(-1, -.7, 0), hip=(0, -.05, .05), cp=16, np=-6)]
COAT = ['#20262c', '#5a1a14', '#2e3a2a', '#6a5a3c', '#1a2a44', '#3a3a3e', '#7a6e60', '#4a2a1a', '#16181a', '#8a4a10', '#2a4a4a', '#5a5048']; hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255.
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = True; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = CW, CH; sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.color_mode = 'RGBA'; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.10, .13, .2, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .5
Z = lambda p: (p[0], -p[2], p[1]); from mathutils import Vector
def look(o, p, t): o.location = Z(p); o.rotation_euler = (Vector(Z(t)) - Vector(Z(p))).to_track_quat('-Z', 'Y').to_euler()
for p, c, e, s in (((0, 4.0, 5), (1, .9, .78), 260, 1.2), ((-3, 3.5, -2.2), (.45, .65, 1), 260, .6), ((3, 2.5, -2.4), (1, .5, .18), 200, .6)): l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.color = c; l.size = s; o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); look(o, p, (0, 1.2, 0))
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 2.42; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; look(co, (0, 1.75, 6), (0, 1.17, 0))
m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .6; a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'C'; m.node_tree.links.new(a.outputs[0], b.inputs['Base Color'])
pm = bpy.data.materials.new('p'); pm.use_nodes = True; pm.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (.7, .85, 1, 1); pm.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 3.
S, Q = subdivide(F0, len(base.V)); used = np.unique(Q); re = np.zeros(S.shape[0], int); re[used] = np.arange(len(used)); Q = re[Q]; W = np.asarray(S @ base.W)[used]
sheet = Image.new('RGBA', (CW * 12, CH * 5)); fmap = np.array([BONES.index(b) if b in BONES else -1 for b in base.bones])
for i, b in enumerate(base.bones):
    if fmap[i] < 0: k = b; 
    while fmap[i] < 0:
        k = base.rig[k]['parent']; 
        if not k: fmap[i] = 0; break
        fmap[i] = BONES.index(k) if k in BONES else -1
WB = np.zeros((len(W), len(BONES))); [np.add.at(WB, (slice(None), fmap[i]), W[:, i]) for i in range(len(base.bones))]; WB /= WB.sum(1, keepdims=True)
for who in range(12):
    fem = who % 3 == 1; r = rng.random(6); V = base.shape('female' if fem else 'male', {['caucasian', 'african', 'asian'][who % 4 % 3]: 1.}, old=r[0] * .7, muscle=.4 + r[1] * .4, weight=.35 + r[2] * .5, height=.4 + r[3] * .3); J = {k: v[0] / 10 for k, v in base.joints(V).items()}; P = np.asarray(S @ V)[used] / 10; fl = P[:, 1].min(); rig = Rig(J, fl); P = P - [0, fl, 0]; Nn = normals(P, Q); hd = WB[:, 5] > .5; H = P[hd][:, 1].max(); jy = rig.J[5][1]; ch = J['head'] - [0, fl, 0]
    skin = [hexc('#a8785c'), hexc('#4a2c1c'), hexc('#a8805a')][who % 4 % 3]; C = np.tile(skin ** 2.2, (len(P), 1)); coat = hexc(COAT[who]) ** 2.2; hand = WB[:, [9, 13]].sum(1); head = WB[:, [4, 5]].sum(1); y = P[:, 1]; hip = rig.hip; clo = (head < .45) & (hand < .45); puff = np.zeros(len(P)); n = np.sin(P @ [41, 13, 23]) * np.sin(P @ [17, 37, -29]); top = clo & (y > hip * .86); leg = clo & ~top; puff[top] = .030 + .010 * n[top] + .012 * r[4]; puff[leg] = .014 + .006 * n[leg]; C[top] = coat * (1 + .12 * n[top])[:, None]; C[leg] = hexc(['#1c2028', '#2a2622', '#16181c'][who % 3]) ** 2.2; C[leg & (y < .09)] = .01
    f = (P - ch) / (H - jy); style = who % 4   # hair, beanie, hood or cap
    cap = hd & ((f[:, 1] > .62) | (f[:, 2] < -.02) & (f[:, 1] > .1)); hood = hd & ((f[:, 2] < .32) | (f[:, 1] > .82)); hc = hexc(['#120c08', '#3a2412', '#0c0a0a', '#6a5a48'][who % 4]) ** 2.2
    if style == 2: puff[hood] = .035 + .01 * n[hood]; C[hood] = coat; nk = (head > .3) & (y < jy + .03); puff[nk] = .05; C[nk] = coat
    else: puff[cap] = [.016, .022, 0, .02][style] + (.008 * n[cap] if style != 1 else 0); C[cap] = hc if style != 1 else hexc(COAT[(who + 5) % 12]) ** 2.2
    P = P + Nn * puff[:, None]; A = Author(rig, STAND)
    for j, ps in enumerate(POSES):
        ps = {k: tuple(np.atleast_1d(np.asarray(v, float)) + rng.normal(0, .02 if k in ('lh', 'rh') else 0, np.atleast_1d(v).shape)) for k, v in ps.items()}; q, root = A.clip([(0, ps), (.1, ps)], lag=False); Wd = world(q)[0]; Jp = rig.fk(Wd, root[0]); X = sum(WB[:, [b]] * (qrot(np.broadcast_to(Wd[b], (len(P), 4)), P - rig.J[b]) + Jp[b]) for b in range(len(BONES)))
        me = bpy.data.meshes.new('b'); me.from_pydata([Z(v) for v in X], [], Q.tolist()); me.materials.append(m); me.shade_smooth(); ca = me.color_attributes.new('C', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel()); ob = bpy.data.objects.new('b', me); sc.collection.objects.link(ob); extra = []
        if j == 3: bpy.ops.mesh.primitive_cube_add(size=1); po = bpy.context.object; po.scale = (.075, .012, .15); po.location = Z((Jp[13] + Jp[9]) / 2 + [0, .10, .05]); po.data.materials.append(pm); extra.append(po)
        ob.rotation_euler[2] = rng.normal(0, .15); sc.render.filepath = f'/tmp/claude-0/s/043071442716/scratchpad/work/st/_c{os.getpid()}.png'; bpy.ops.render.render(write_still=True); sheet.paste(Image.open(sc.render.filepath), (who * CW, j * CH)); [bpy.data.objects.remove(o) for o in [ob] + extra]
os.unlink(sc.render.filepath); a = np.asarray(sheet).astype(float); al = a[..., 3:] / 255
# bleed colour into the clear parts so edges don't go dark
import cv2; c = a[..., :3] * al; w_ = al.copy()
for s_ in (2, 6): cb, wb = cv2.GaussianBlur(c, (0, 0), s_), cv2.GaussianBlur(w_, (0, 0), s_)[..., None]; c = np.where(al > .02, c, cb); w_ = np.where(al > .02, w_, wb)
rgb = c / np.maximum(w_, 1e-3); Image.fromarray(np.concatenate([np.clip(rgb, 0, 255), a[..., 3:]], 2).astype(np.uint8)).save(f'{out}/crowd.webp', quality=84, alpha_quality=80, method=6, exact=True); print('crowd', sheet.size, os.path.getsize(f'{out}/crowd.webp'))
