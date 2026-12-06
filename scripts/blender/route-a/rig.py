"""Route A: rig the Hunyuan3D Cora (A-pose, palms forward) to our skeleton.
Fit a copy of the MPFB child skeleton to the mesh's A-pose by rotating whole arm subtrees (frames included),
bind with bone-heat weights from a voxel proxy. Bone-local offsets stay the mannequin's, so its clips play."""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion
HY, SKEL, TEX, OUT = sys.argv[1:5]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SKEL)
src = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    bpy.data.objects.remove(o)
src.name = 'Armature'
bpy.ops.import_scene.gltf(filepath=HY)
body = [o for o in bpy.data.objects if o.type == 'MESH'][0]
body.name = 'CoraA'
_mw = body.matrix_world.copy(); body.parent = None; body.matrix_world = _mw
for o in list(bpy.data.objects):
    if o.type == 'EMPTY':
        bpy.data.objects.remove(o)
def activate(o):
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o
activate(body); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
body.parent = None
# texture
img = bpy.data.images.load(os.path.abspath(TEX)); img.pack()
m = bpy.data.materials.new('CoraA'); m.use_nodes = True
b = m.node_tree.nodes['Principled BSDF']
b.inputs['Roughness'].default_value = 0.72; b.inputs['Metallic'].default_value = 0.0
t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
body.data.materials.clear(); body.data.materials.append(m)

V = np.array([tuple(v.co) for v in body.data.vertices])
H = V[:, 2].max()
# per-vertex albedo (for hair detection)
A = np.asarray(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)
uvl = body.data.uv_layers.active.data
vuv = np.zeros((len(V), 2))
for l in body.data.loops: vuv[l.vertex_index] = uvl[l.index].uv
px = A[np.clip((vuv[:, 1] * img.size[1]).astype(int), 0, img.size[1] - 1), np.clip((vuv[:, 0] * img.size[0]).astype(int), 0, img.size[0] - 1), :3]
mx, mn = px.max(1), px.min(1)
sat = (mx - mn) / (mx + 1e-6)
hair = (sat > 0.62) & (px[:, 0] > px[:, 1] * 1.65) & (mx > 0.12)
if os.environ.get('DUMP'): np.savez(os.environ['DUMP'], V=V, px=px); raise SystemExit
# smooth the hair mask over the mesh (majority of neighbours, two passes)
_e = np.array([tuple(e.vertices) for e in body.data.edges])
for _ in range(3):
    cnt = np.zeros(len(V)); hs = np.zeros(len(V))
    np.add.at(cnt, _e[:, 0], 1); np.add.at(cnt, _e[:, 1], 1)
    np.add.at(hs, _e[:, 0], hair[_e[:, 1]]); np.add.at(hs, _e[:, 1], hair[_e[:, 0]])
    hair = np.where(cnt > 0, (hs + hair) / (cnt + 1) > 0.5, hair)
# vertices duplicated along UV seams must agree, or the seams tear when she moves
_key = np.round(V / 1e-4).astype(np.int64)
_, _inv = np.unique(_key, axis=0, return_inverse=True); _inv = _inv.ravel()
_hsum = np.zeros(_inv.max() + 1); _hcnt = np.zeros(_inv.max() + 1)
np.add.at(_hsum, _inv, hair); np.add.at(_hcnt, _inv, 1)
hair = (_hsum / _hcnt)[_inv] >= 0.5
if os.environ.get('BRAID_ONLY'):  # hair is up: below the jaw the only hair is the braid down her front
    hair &= (V[:, 2] > H * 0.74) | ((V[:, 1] < 0.0) & (np.abs(V[:, 0]) < 0.14))
# her hair never reaches below the waist (tanned legs can read as red)
hair &= V[:, 2] > H * 0.55
# long hair hangs inside the shoulder column, never on the arms themselves
hair &= ~((np.abs(V[:, 0]) > 0.34) & (V[:, 2] < 0.95))

# --- face clean-up: image-to-3D leaves strand-like ridges across the forehead and cheeks. Smooth the skin of
# the face a little, and shade it with normals from a much smoother copy so it reads as one clean surface.
_hz = V[:, 2] > H * 0.80
_FC = float(os.environ.get('FACE_C', '1.10')); _FS = float(os.environ.get('FACE_ES', '1'))  # face ellipse centre height and size
_hc = V[_hz].mean(0)
# (painted brows and lips are hair-coloured: the inner face oval counts as face whatever its colour)
_inface = ((V[:, 0] - 0.004) / 0.066) ** 2 + ((V[:, 2] - 1.09 * H / 1.3) / 0.088) ** 2 < 1
facev = ((~hair) | _inface) & (V[:, 2] > H * 0.745) & (V[:, 1] < _hc[1] + 0.01) & (np.abs(V[:, 0]) < 0.105 * _FS)
hair &= ~(_inface & (V[:, 1] < _hc[1]))
# the face stops at the hairline and jaw: never the headband or neck
facev &= ((V[:, 0] - 0.004) / (0.100 * _FS)) ** 2 + ((V[:, 2] - _FC * H / 1.3) / (0.118 * _FS)) ** 2 < 1
# the scan has stray inner surfaces behind the face; only the front skin counts (within 2 cm of the front-most
# point nearby), or smoothing drags inner triangles up through the cheeks
from mathutils.kdtree import KDTree as _KD0
_fi = np.where(facev)[0]
_k0 = _KD0(len(_fi))
for j, i in enumerate(_fi): _k0.insert((V[i, 0], 0.0, V[i, 2]), j)
_k0.balance()
_SLK = float(os.environ.get('FACE_SIDE_SLACK', '0'))  # wide faces: the cheeks fall away steeply at the sides, allow for it
_KZ = float(os.environ.get('FACE_KEEP_Z', '0')) * H / 1.3  # open-mouthed scans: below this height keep every layer and
_deep = np.zeros(len(V), bool)                             # flatten them together (the mouth cavity collapses onto the face)
for i in _fi:
    nb = _k0.find_range((V[i, 0], 0.0, V[i, 2]), 0.012)
    _d = V[i, 1] - min(V[_fi[j], 1] for _, j, _ in nb) - _SLK * max(0.0, abs(V[i, 0]) - 0.045)
    if _d > 0.02 and not (V[i, 2] < _KZ and _d < 0.05): facev[i] = False
    _deep[i] = _d > 0.008
_behind = np.zeros(len(V), bool); _behind[_fi] = True; _behind &= ~facev
_bm = bmesh.new(); _bm.from_mesh(body.data); _bm.verts.ensure_lookup_table()
_del = [f for f in _bm.faces if all(_behind[v.index] for v in f.verts)]
if os.environ.get('FACE_MASK'): _del = []  # the mask covers the face; deleting risks holes at the jaw
bmesh.ops.delete(_bm, geom=_del, context='FACES_ONLY')
# triangles on the front of the head wound the wrong way are culled in the game and show as dark holes: turn them
_nfl = 0
for f in _bm.faces:
    c = f.calc_center_median()
    if abs(c.x) < 0.13 and c.z > H * 0.76 and c.y < _hc[1] - 0.02:
        f.normal_update()
        if f.normal.dot((c - Vector(_hc)).normalized()) < -0.15: f.normal_flip(); _nfl += 1
print('front head faces turned outward', _nfl, flush=True)
_bm.to_mesh(_b_me := body.data); _bm.free(); body.data.update()
print('inner faces behind the face removed', len(_del), flush=True)
_e = np.array([tuple(e.vertices) for e in body.data.edges])
print('face verts on the front surface', int(facev.sum()), 'of', len(_fi), flush=True)
if os.environ.get('FDBG'):
    _r = np.sqrt(((V[:, 0] - 0.004) / 0.092) ** 2 + ((V[:, 2] - 1.10) / 0.112) ** 2)
    _in = (_r < 0.8) & (V[:, 1] < _hc[1] + 0.01)
    print('FDBG in', int(_in.sum()), 'facev', int((_in & facev).sum()), 'hair', int((_in & hair).sum()), 'x', int((_in & (np.abs(V[:, 0]) >= 0.105)).sum()), 'hc', _hc.round(3), 'y range of in', V[_in][:, 1].min().round(3), V[_in][:, 1].max().round(3), flush=True)
    _in2 = (_r < 0.8) & ~_in; print('FDBG behind', int(_in2.sum()), 'y pct', np.percentile(V[_in2][:, 1], [0, 10, 50]).round(3), flush=True)
_nb0 = np.concatenate([_e[:, 0], _e[:, 1]]); _nb1 = np.concatenate([_e[:, 1], _e[:, 0]])
# smooth in welded space: UV-seam duplicates are one point, or the seams open into holes
_we = np.unique(np.sort(_inv[_e], axis=1), axis=0); _we = _we[_we[:, 0] != _we[:, 1]]
_w0 = np.concatenate([_we[:, 0], _we[:, 1]]); _w1 = np.concatenate([_we[:, 1], _we[:, 0]])
_NW = int(_inv.max()) + 1
def lap(Pp, mask, iters, lam):
    Q = np.zeros((_NW, 3)); Q[_inv] = Pp
    mk = np.zeros(_NW, bool); np.logical_or.at(mk, _inv, mask)
    deg = np.zeros(_NW); np.add.at(deg, _w0, 1); deg = np.maximum(deg, 1)
    for _ in range(iters):
        acc = np.zeros_like(Q); np.add.at(acc, _w0, Q[_w1]); avg = acc / deg[:, None]
        # depth only: sliding vertices sideways would drag the painted face with them
        Q[mk, 1] += lam * (avg[mk, 1] - Q[mk, 1])
    return Q[_inv]
# keep the eyes, nose tip and mouth crisp: smooth less in the central band
_cx = np.abs(V[:, 0]) < 0.045
_soft = facev & ~_cx; _mid = facev & _cx
V2 = lap(V, _soft, int(os.environ.get('FACE_IT', '14')), 0.5)
V2 = lap(V2, _mid, int(os.environ.get('FACE_IT_MID', '4')), 0.5)
# cartoon face: replace the face's depth with a blurred copy of itself (gaussian in the x/z plane), so brow ridges,
# the sculpted mouth and scan lumps melt into one smooth surface; the nose and cheeks survive as soft shapes
_SIG = float(os.environ.get('FACE_SIG', '0.007'))
if _SIG > 0:
    from mathutils.kdtree import KDTree as _KD
    _vn0 = np.array([tuple(v.normal) for v in body.data.vertices])
    _srcv = np.where(facev & (_vn0[:, 1] < -0.2) & ~((V[:, 2] < _KZ) & _deep))[0]
    _k2 = _KD(len(_srcv))
    for j, i in enumerate(_srcv): _k2.insert((V2[i, 0], 0.0, V2[i, 2]), j)
    _k2.balance()
    _er = np.sqrt(((V[:, 0] - 0.004) / (0.092 * _FS)) ** 2 + ((V[:, 2] - _FC * H / 1.3) / (0.112 * _FS)) ** 2)
    _fw = 1 - np.clip((_er - 0.72) / 0.28, 0, 1); _fw = _fw * _fw * (3 - 2 * _fw)
    _ynew = V2[:, 1].copy()
    for i in np.where(facev & (_fw > 0))[0]:
        nb = _k2.find_range((V2[i, 0], 0.0, V2[i, 2]), 2.5 * _SIG)
        if len(nb) < 4: continue
        ww = np.array([math.exp(-0.5 * (d_ / _SIG) ** 2) for _, _, d_ in nb]); yy = np.array([V2[_srcv[j], 1] for _, j, _ in nb])
        _ynew[i] = V2[i, 1] + _fw[i] * ((ww * yy).sum() / ww.sum() - V2[i, 1])
    # seam duplicates must land together
    _ys = np.zeros(_NW); _yc = np.zeros(_NW); np.add.at(_ys, _inv, _ynew); np.add.at(_yc, _inv, 1)
    V2[:, 1] = (_ys / _yc)[_inv]
Vn = lap(V2, facev, 40, 0.5)
for i in np.where(facev)[0]: body.data.vertices[int(i)].co = V2[i]
body.data.update()
# custom normals for the face from the smoother copy
_tmp = body.data.copy()
for i in np.where(facev)[0]: _tmp.vertices[int(i)].co = Vn[i]
_tmp.update()
_cn = np.array([tuple(v.normal) for v in _tmp.vertices]); _on = np.array([tuple(v.normal) for v in body.data.vertices])
# The scan's triangles on the face are not consistently wound, so normals taken from the mesh shade it in patches.
# Take them from the smooth depth field instead: always a clean, outward-facing cartoon surface.
if _SIG > 0:
    _k3 = _KD(len(_srcv))
    for j, i in enumerate(_srcv): _k3.insert((V2[i, 0], 0.0, V2[i, 2]), j)
    _k3.balance()
    _NS = max(_SIG, 0.010)
    def _ysm(px_, pz_):
        nb = _k3.find_range((px_, 0.0, pz_), 2.5 * _NS)
        if len(nb) < 3: return None
        ww = np.array([math.exp(-0.5 * (d_ / _NS) ** 2) for _, _, d_ in nb]); yy = np.array([V2[_srcv[j], 1] for _, j, _ in nb])
        return (ww * yy).sum() / ww.sum()
    for i in np.where(facev)[0]:
        a_ = _ysm(V2[i, 0] - 0.003, V2[i, 2]); b_ = _ysm(V2[i, 0] + 0.003, V2[i, 2]); c_ = _ysm(V2[i, 0], V2[i, 2] - 0.003); d_ = _ysm(V2[i, 0], V2[i, 2] + 0.003)
        if None in (a_, b_, c_, d_): continue
        n_ = np.array([(b_ - a_) / 0.006, -1.0, (d_ - c_) / 0.006]); _cn[i] = n_ / np.linalg.norm(n_)
_w = facev.astype(float)
for _ in range(3):  # feather the edge of the face region
    a2 = np.zeros(len(V)); c2 = np.zeros(len(V)); np.add.at(a2, _nb0, _w[_nb1]); np.add.at(c2, _nb0, 1); _w = np.minimum(_w, a2 / np.maximum(c2, 1))
def _wavg(A):
    S = np.zeros((_NW, A.shape[1])); np.add.at(S, _inv, A); return S[_inv]
_cn = _wavg(_cn); _w = np.maximum(_w, 0); _wm = np.zeros(_NW); np.maximum.at(_wm, _inv, _w); _w = _wm[_inv]
_nn = _on * (1 - _w[:, None]) + _cn * _w[:, None]; _nn /= np.linalg.norm(_nn, axis=1, keepdims=True) + 1e-9
body.data.normals_split_custom_set_from_vertices([tuple(x) for x in _nn])
bpy.data.meshes.remove(_tmp)
V = V2
print('face verts smoothed', int(facev.sum()), flush=True)

# --- where is her neck? Walk up the front centre line: the throat is the most recessed point under the chin.
_zs = np.arange(H * 0.66, H * 0.80, 0.004); _fy = []
for z0 in _zs:
    m_ = (np.abs(V[:, 2] - z0) < 0.006) & (np.abs(V[:, 0]) < 0.03)
    _fy.append(V[m_][:, 1].min() if m_.sum() > 3 else -9)
ZC = float(_zs[int(np.argmax(_fy))])
NECK_Y = float(max(_fy)) + 0.055
print('neck at z', round(ZC, 3), 'front y', round(max(_fy), 3), 'y', round(NECK_Y, 3), flush=True)

# --- scale the skeleton to her height (skeleton built for an MPFB child of height ~1.37)
activate(src)
s = H / 1.369
print('src scale', tuple(src.scale), 'loc', tuple(src.location))
src.scale = (src.scale[0] * s, src.scale[1] * s, src.scale[2] * s)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

def slice_center(z, side, dz=0.02):
    sel = (np.abs(V[:, 2] - z) < dz) & (V[:, 0] * side > 0.01) & (V[:, 0] * side < 0.15) & ~hair
    return V[sel].mean(0) if sel.sum() > 10 else None

bpy.ops.object.mode_set(mode='EDIT')
eb = src.data.edit_bones
def frame(bn):
    e = eb[bn]; return e.head.copy(), e.tail.copy(), e.z_axis.copy()
def move_bone(bn, head=None, tail=None):
    e = eb[bn]; z = e.z_axis.copy()
    if head is not None: e.head = head
    if tail is not None: e.tail = tail
    e.align_roll(z)
# legs: knee and ankle centres from mesh slices (x, y), keep heights
for side, sfx in ((1, 'l'), (-1, 'r')):
    hip = eb['thigh_' + sfx].head.copy(); knee = eb['calf_' + sfx].head.copy(); ank = eb['foot_' + sfx].head.copy()
    for name, p in (('knee', knee), ('ank', ank)):
        c = slice_center(p.z, side)
        if c is not None:
            p.x, p.y = c[0], c[1] + (0.0 if name == 'knee' else 0.01)
    c = slice_center(hip.z - 0.08, side)
    if c is not None: hip.x = c[0]
    dfoot = ank - eb['foot_' + sfx].head
    move_bone('thigh_' + sfx, head=hip, tail=knee)
    move_bone('calf_' + sfx, head=knee, tail=ank)
    for bn in ('foot_' + sfx, 'ball_' + sfx, 'ball_leaf_' + sfx):
        if bn in eb:
            e = eb[bn]; z = e.z_axis.copy(); e.head += dfoot; e.tail += dfoot; e.align_roll(z)
def translate_bone(bn, new_head):
    e = eb[bn]; dlt = Vector(new_head) - e.head; z = e.z_axis.copy(); e.use_connect = False
    for c in e.children: c.use_connect = False
    e.head += dlt; e.tail += dlt; e.align_roll(z)
translate_bone('neck_01', (0, NECK_Y + 0.005, ZC - 0.04))
_hd = Vector((0, NECK_Y, ZC + 0.005)) - eb['Head'].head
for bn in [b for b in [e.name for e in eb] if b == 'Head' or (eb[b].parent and eb[b].parent.name == 'Head')]:
    e = eb[bn]; z = e.z_axis.copy(); e.use_connect = False; e.head += _hd; e.tail += _hd; e.align_roll(z)
eb_names = [e.name for e in eb]
def subtree(bn):
    out = [bn]
    for c in eb[bn].children: out += subtree(c.name)
    return out
def rotate_subtree(root, piv, R):
    for bn in subtree(root):
        e = eb[bn]; z = R @ e.z_axis
        h = piv + R @ (e.head - piv); tl = piv + R @ (e.tail - piv)
        e.use_connect = False
        e.head, e.tail = h, tl; e.align_roll(z)
def scale_subtree(root, piv, k):
    for bn in subtree(root):
        e = eb[bn]; z = e.z_axis.copy(); e.use_connect = False
        e.head = piv + (e.head - piv) * k; e.tail = piv + (e.tail - piv) * k; e.align_roll(z)
ARM = {}
for side, sfx in ((1, 'l'), (-1, 'r')):
    sh = eb['upperarm_' + sfx].head.copy()
    ext = (V[~hair][:, 0] * side).max()
    far = (V[:, 0] * side > abs(sh.x) + 0.35 * (ext - abs(sh.x))) & (V[:, 0] * side < abs(sh.x) + 0.8 * (ext - abs(sh.x))) & ~hair & (V[:, 2] > 0.4)
    c = V[far].mean(0); _, _, vt = np.linalg.svd(V[far] - c); d = Vector(vt[0])
    if d.x * side < 0: d = -d
    d.normalize()
    # put the shoulder on the arm's axis
    t0 = (sh.x - c[0]) / d.x
    sh_new = Vector(c) + d * t0
    delta = sh_new - sh
    for bn in subtree('upperarm_' + sfx):
        e = eb[bn]; z = e.z_axis.copy(); e.use_connect = False; e.head += delta; e.tail += delta; e.align_roll(z)
    e = eb['clavicle_' + sfx]; z = e.z_axis.copy(); e.tail = sh_new; e.align_roll(z)
    sh = sh_new
    sel = ((V - np.array(sh)) @ np.array(d) > 0.03) & (V[:, 0] * side > abs(sh.x)) & ~hair & (V[:, 2] > 0.4)
    P = V[sel]
    # project farthest point along d to get the fingertip distance from the shoulder
    proj = (P - np.array(sh)) @ np.array(d)
    D = float(proj.max())
    tdir = Vector((side, 0, 0))
    R = tdir.rotation_difference(d).to_matrix()
    tip_old = eb['middle_03_' + sfx].tail if ('middle_03_' + sfx) in eb else eb['hand_' + sfx].tail
    D0 = (tip_old - sh).length
    k = D / D0
    scale_subtree('upperarm_' + sfx, sh, k)
    rotate_subtree('upperarm_' + sfx, sh, R)
    # palm: hand verts beyond the wrist; palm normal = least-variance axis, pointing forward (-Y)
    wr = eb['hand_' + sfx].head.copy()
    hsel = ((V - np.array(wr)) @ np.array(d)) > 0.01
    HP = V[hsel & (np.linalg.norm(V - np.array(wr), axis=1) < 0.16)]
    hc = HP.mean(0); _, _, hv = np.linalg.svd(HP - hc); n = Vector(hv[2])
    nr = R @ Vector((0, 0, -1))
    if n.dot(nr) < 0: n = -n
    def perp(a): return (a - d * a.dot(d)).normalized()
    a1, a2 = perp(nr), perp(n)
    th = math.atan2(a1.cross(a2).dot(d), a1.dot(a2))
    Rt = Matrix.Rotation(th, 3, d)
    el = eb['lowerarm_' + sfx].head.copy()
    rotate_subtree('lowerarm_' + sfx, el, Rt)
    ARM[sfx] = (R, Rt, d, k, sh)
    print('arm', sfx, 'k', round(k, 3), 'angle', round(math.degrees(tdir.angle(d)), 1), 'palm twist', round(math.degrees(th), 1), flush=True)
bpy.ops.object.mode_set(mode='OBJECT')

# --- weights: borrow the hand-tuned MPFB body weights. Load the MPFB Cora again, pose her skeleton onto the
# fitted A-pose skeleton, and copy the posed body's weights to the scan by nearest surface.
DEFORM = [b.name for b in src.data.bones if not b.name.endswith('_leaf') and 'leaf' not in b.name and b.name != 'root']
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SKEL)
new_objs = [o for o in bpy.data.objects if o not in before]
ref = [o for o in new_objs if o.type == 'ARMATURE'][0]
refbody = [o for o in new_objs if o.type == 'MESH' and o.name.startswith('Cora')][0]
for o in new_objs:
    if o not in (ref, refbody): bpy.data.objects.remove(o)
ref.scale = (s, s, s)
bpy.context.view_layer.update()
activate(ref); bpy.ops.object.mode_set(mode='POSE')
def order(b):
    yield b
    for c in b.children: yield from order(c)
for bb in order(ref.data.bones['root'] if 'root' in ref.data.bones else ref.data.bones[0]):
    if bb.name not in src.data.bones: continue
    pb = ref.pose.bones[bb.name]
    target = src.matrix_world @ src.data.bones[bb.name].matrix_local
    pb.matrix = ref.matrix_world.inverted() @ target
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
dg = bpy.context.evaluated_depsgraph_get()
ev = refbody.evaluated_get(dg)
rm_ = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
rm_.transform(refbody.matrix_world)
refo = bpy.data.objects.new('RefPosed', rm_); bpy.context.collection.objects.link(refo)
for g in refbody.vertex_groups:
    if g.name not in [x.name for x in refo.vertex_groups]: refo.vertex_groups.new(name=g.name)
_R = np.array([tuple(v.co) for v in rm_.vertices])
print('ref posed verts', len(rm_.vertices), 'groups', len(refo.vertex_groups), 'ref bbox', _R.min(0).round(3), _R.max(0).round(3), 'scan bbox', V.min(0).round(3), V.max(0).round(3), flush=True)
# anything standing well off her back is the hair mass, whatever colour the texture gave it
from mathutils.bvhtree import BVHTree
_bvh = BVHTree.FromPolygons([tuple(v.co) for v in rm_.vertices], [tuple(p.vertices) for p in rm_.polygons])
_offb = np.zeros(len(V), bool)
for i in np.where((V[:, 1] > 0.03) & (np.abs(V[:, 0]) < 0.24) & (V[:, 2] > H * 0.42))[0]:
    hit = _bvh.find_nearest(Vector(V[i]))
    _offb[i] = hit[3] is not None and hit[3] > float(os.environ.get('HAIR_OFF', '0.045'))
print('hair by distance from the back', int((_offb & ~hair).sum()), flush=True)
hair = hair | _offb
activate(body)
for g in refo.vertex_groups:
    if g.name in DEFORM and g.name not in [x.name for x in body.vertex_groups]: body.vertex_groups.new(name=g.name)
dt = body.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = refo
dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
bpy.ops.object.modifier_apply(modifier=dt.name)
bpy.data.objects.remove(refo); bpy.data.objects.remove(refbody); bpy.data.objects.remove(ref)
for b in src.data.bones: b.use_deform = b.name in DEFORM
# --- head and hair. Everything above the neck is the head. Hair hanging below follows the body under it and
# blends into the head over 12 cm so it never tears.
G = {g.name: g for g in body.vertex_groups}
def grp(nm):
    if nm not in G: G[nm] = body.vertex_groups.new(name=nm)
    return G[nm]
_gn = {g.index: g.name for g in body.vertex_groups}
def get_w(i): return {_gn.get(g.group, body.vertex_groups[g.group].name): g.weight for g in body.data.vertices[i].groups}
def set_w(i, wd):
    for g in list(body.data.vertices[i].groups): body.vertex_groups[g.group].remove([i])
    tot = sum(wd.values()) or 1
    for nm, w in wd.items():
        if w > 1e-4: grp(nm).add([i], w / tot, 'REPLACE')
ARMB = ('upperarm', 'lowerarm', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky')
skin_idx = np.where(~hair)[0]
from mathutils.kdtree import KDTree
# body weights for hanging hair come from the torso skin beside it
_torso = np.where(~hair & (np.abs(V[:, 0]) < 0.2) & (V[:, 2] < ZC) & (V[:, 2] > H * 0.4))[0]
_kd = KDTree(len(_torso))
for j, i in enumerate(_torso): _kd.insert(Vector(V[i]), j)
_kd.balance()
_tw = {int(i): get_w(int(i)) for i in _torso}
hv = np.where(hair)[0]
# hanging hair follows the spine only, by height: no shoulders, hips or legs, so it sways as one sheet
def _ss(a_, b_, x): t = min(1.0, max(0.0, (x - a_) / (b_ - a_))); return t * t * (3 - 2 * t)
_z3 = src.data.bones['spine_03'].head_local.z; _z2 = src.data.bones['spine_02'].head_local.z
for i in hv:
    i = int(i); t = _ss(_z2, _z3, V[i, 2])
    set_w(i, {'spine_03': t, 'spine_02': 1 - t})
# the head is one rigid piece: skin from the throat up, hair from a little lower so the braid bends smoothly
for i in range(len(V)):
    z = V[i, 2]
    if abs(V[i, 0]) > 0.2 and z < ZC + 0.02: continue
    lo, hi = (ZC - 0.10, ZC + 0.02) if hair[i] else (ZC - 0.02, ZC + 0.015)
    if z <= lo: continue
    t = min(1.0, (z - lo) / (hi - lo)); t = t * t * (3 - 2 * t)
    wd = {k: w * (1 - t) for k, w in get_w(i).items() if k != 'Head'}
    if t < 1 and not wd: wd = {'neck_01': 1 - t}
    wd['Head'] = t
    set_w(i, wd)
# seam duplicates share one set of weights
_first = {}
for i in range(len(V)):
    k = int(_inv[i])
    if k in _first: set_w(i, get_w(_first[k]))
    else: _first[k] = i
print('head/hair weights: skin', len(skin_idx), 'hair', len(hv), flush=True)
# only what is really inside an arm may follow it: the hair mass on her back sits near the T-posed arms and
# picks up their weights by proximity
def _segd(P_, a_, b_):
    ab = b_ - a_; t_ = np.clip((P_ - a_) @ ab / (ab @ ab), 0, 1)
    return np.linalg.norm(P_ - (a_ + np.outer(t_, ab)), axis=1)
_inarm = np.zeros(len(V), bool)
for sfx in ('l', 'r'):
    p0, p1, p2 = (np.array(src.data.bones[n + sfx].head_local) for n in ('upperarm_', 'lowerarm_', 'hand_'))
    p3 = p2 + (p2 - p1) / np.linalg.norm(p2 - p1) * 0.16
    _inarm |= (_segd(V, p0, p1) < 0.085) | (_segd(V, p1, p2) < 0.07) | (_segd(V, p2, p3) < 0.10)
_nstrip = 0
for i in range(len(V)):
    if _inarm[i]: continue
    wd = get_w(i)
    if not any(k.startswith(ARMB) for k in wd): continue
    wd = {k: w for k, w in wd.items() if not k.startswith(ARMB)}
    if sum(wd.values()) < 0.2:
        wd = {}
        for co, j, dist in _kd.find_n(Vector(V[i]), 4):
            for nm, w in _tw[int(_torso[j])].items():
                if not nm.startswith(ARMB): wd[nm] = wd.get(nm, 0) + w
    set_w(i, wd or {'spine_03': 1.0}); _nstrip += 1
print('arm weights stripped outside the arms', _nstrip, flush=True)
# the scan fuses hanging hair to the shoulders and sleeves. Cut those bridges, or they stretch into shards
# when the arms come down from the T-pose.
_armw = np.zeros(len(V))
for i in range(len(V)):
    _armw[i] = sum(w for k, w in get_w(i).items() if k.startswith(ARMB))
_bm = bmesh.new(); _bm.from_mesh(body.data); _bm.verts.ensure_lookup_table()
_cut = [f for f in _bm.faces if any(hair[v.index] for v in f.verts) and any((not hair[v.index]) and _armw[v.index] > 0.3 for v in f.verts)]
# Don't leave holes: each bridge face becomes two. One stays with the hair (its arm corners get copies that move
# with the hair), one stays with the arm (its hair corners get copies that move with the arm, painted flat with the
# arm's own colour). They coincide in the T-pose and part cleanly when the arm comes down.
_uvL = _bm.loops.layers.uv.active
_dA = {}; _dB = {}
for f in _cut:
    vs = list(f.verts); uvs = [l[_uvL].uv.copy() for l in f.loops]
    isarm = [(not hair[v.index]) and _armw[v.index] > 0.3 if v.index >= 0 and v.index < len(hair) else False for v in vs]
    ish = [hair[v.index] for v in vs]
    hv_ = [v for v, h in zip(vs, ish) if h][0]; ai = [k for k, a_ in enumerate(isarm) if a_][0]; av_ = vs[ai]
    va = []; vb = []
    for v, a_, h in zip(vs, isarm, ish):
        if a_:
            if v not in _dA: _dA[v] = _bm.verts.new(v.co, hv_)
            va.append(_dA[v])
        else: va.append(v)
        if h:
            if v not in _dB: _dB[v] = _bm.verts.new(v.co, av_)
            vb.append(_dB[v])
        else: vb.append(v)
    try:
        fa = _bm.faces.new(va, f)
        for l, uv in zip(fa.loops, uvs): l[_uvL].uv = uv
    except ValueError: pass
    try:
        # paint it with the least hair-coloured arm corner; if even that is hair-coloured, leave it out
        _ci = min((k for k, a_ in enumerate(isarm) if a_), key=lambda k: sat[vs[k].index] * px[vs[k].index, 0] / (px[vs[k].index, 1] + 1e-6))
        _vi = vs[_ci].index
        if sat[_vi] > 0.55 and px[_vi, 0] > px[_vi, 1] * 1.5: raise ValueError
        fb = _bm.faces.new(vb, f)
        for l in fb.loops: l[_uvL].uv = uvs[_ci]
    except ValueError: pass
bmesh.ops.delete(_bm, geom=_cut, context='FACES_ONLY')
_bm.to_mesh(body.data); _bm.free()
print('hair/arm bridge faces cut', len(_cut), flush=True)
if os.environ.get('SKINDUMP'):
    # small non-skin islands on bare arms and legs are projection mistakes (white or hair-coloured blotches)
    _reg = (_inarm | ((V[:, 2] < 0.6) & (np.abs(V[:, 0]) < 0.25))) & ~hair & ~_offb
    _ns = ((sat < 0.27) | ((sat > 0.62) & (px[:, 0] > px[:, 1] * 1.65)) | (mx < 0.35)) & _reg
    _nsw = np.zeros(_NW, bool); np.logical_or.at(_nsw, _inv, _ns)
    _adj = [[] for _ in range(_NW)]
    for a_, b_ in _we:
        if _nsw[a_] and _nsw[b_]: _adj[a_].append(b_); _adj[b_].append(a_)
    _seen = np.zeros(_NW, bool); _bl = np.zeros(_NW, bool)
    for s0 in np.where(_nsw)[0]:
        if _seen[s0]: continue
        st = [int(s0)]; _seen[s0] = True; comp = []
        while st:
            x = st.pop(); comp.append(x)
            for y in _adj[x]:
                if not _seen[y]: _seen[y] = True; st.append(int(y))
        if len(comp) < int(os.environ.get('BLOTCH', '120')): _bl[comp] = True
    _blv = _bl[_inv]
    _uvl = body.data.uv_layers.active.data; _tu = []
    for p in body.data.polygons:
        if max(p.vertices) < len(V) and any(_blv[v] for v in p.vertices) and all(_reg[v] for v in p.vertices): _tu.append([tuple(_uvl[l].uv) for l in list(p.loop_indices)[:3]])
    np.save(os.environ['SKINDUMP'], np.array(_tu)); print('skin blotch tris dumped', len(_tu), flush=True)
if os.environ.get('SDBG'):
    _q = (np.abs(V[:, 0]) > 0.15) & (np.abs(V[:, 0]) < 0.3) & (V[:, 2] > 0.84) & (V[:, 2] < 0.96)
    _hc2 = (sat > 0.5) & (px[:, 0] > px[:, 1] * 1.4)
    print('SDBG region', int(_q.sum()), 'haircol', int((_q & _hc2).sum()), 'hair flag', int((_q & hair).sum()), 'ZC', ZC, 'z of haircol', np.percentile(V[_q & _hc2][:, 2], [0, 50, 100]).round(3) if (_q & _hc2).any() else None, flush=True)
if os.environ.get('BACKDUMP'):
    # nothing but shirt on her back (hair is up): hair-coloured texels there are fill mistakes
    _bk = (((V[:, 1] > 0.02) & (np.abs(V[:, 0]) < 0.2)) | ((np.abs(V[:, 0]) > 0.13) & (np.abs(V[:, 0]) < 0.34))) & (V[:, 2] > H * 0.50) & (V[:, 2] < ZC - 0.03) & ~hair
    _uvl = body.data.uv_layers.active.data; _tu = []
    for p in body.data.polygons:
        if max(p.vertices) < len(V) and any(_bk[v] for v in p.vertices) and not any(hair[v] for v in p.vertices): _tu.append([tuple(_uvl[l].uv) for l in list(p.loop_indices)[:3]])
    np.save(os.environ['BACKDUMP'], np.array(_tu)); print('back tris dumped', len(_tu), flush=True)
if os.environ.get('HAIRDUMP'):
    _hm = _offb | (hair & ((V[:, 2] < ZC - 0.03) | (V[:, 1] > 0.0)))
    _uvl = body.data.uv_layers.active.data
    _tu = []; 
    for p in body.data.polygons:
        if max(p.vertices) < len(V) and all(_hm[v] for v in p.vertices): _tu.append([tuple(_uvl[l].uv) for l in list(p.loop_indices)[:3]])
    np.save(os.environ['HAIRDUMP'], np.array(_tu)); print('hair tris dumped', len(_tu), flush=True)
# limit to 4 influences, normalize
activate(body)
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)

if os.environ.get('WEBFIX') == '1':
    # Everything inside the arm's capsule belongs to the arm (bone heat leaks torso weights into the fused inner arm).
    for sfx, (R, Rt, d, k, sh) in ARM.items():
        ua = src.data.bones['upperarm_' + sfx]; la = src.data.bones['lowerarm_' + sfx]
        a0, a1, a2 = np.array(ua.head_local), np.array(la.head_local), np.array(src.data.bones['hand_' + sfx].head_local)
        for bn0, bn1, p0, p1, tmin in (('upperarm_' + sfx, 'lowerarm_' + sfx, a0, a1, 0.3), ('lowerarm_' + sfx, 'hand_' + sfx, a1, a2, 0.0)):
            seg = p1 - p0; L = np.linalg.norm(seg); dirv = seg / L
            t = (V - p0) @ dirv / L
            dist = np.linalg.norm((V - p0) - np.outer(t * L, dirv), axis=1)
            inside = (t > tmin) & (t < 1.0) & (dist < (0.065 if tmin > 0 else 0.05)) & ~hair
            for nm in (bn0, bn1):
                if nm not in G: G[nm] = body.vertex_groups.new(name=nm)
            for i in np.where(inside)[0]:
                i = int(i)
                for g in list(body.data.vertices[i].groups):
                    body.vertex_groups[g.group].remove([i])
                bl = max(0.0, (t[i] - 0.8) / 0.2)
                sh_bl = max(0.0, (0.3 - t[i]) / 0.2) if tmin > 0 else 0.0  # near the shoulder, share with the clavicle
                G[bn0].add([i], (1 - 0.5 * bl) * (1 - 0.5 * sh_bl), 'REPLACE')
                if bl > 0: G[bn1].add([i], 0.5 * bl, 'REPLACE')
                if sh_bl > 0:
                    cn = 'clavicle_' + sfx
                    if cn not in G: G[cn] = body.vertex_groups.new(name=cn)
                    G[cn].add([i], 0.5 * sh_bl, 'REPLACE')
            print('arm capsule', bn0, int(inside.sum()), flush=True)
    # Image-to-3D fuses the inner arm to the torso. Find those web faces by swinging the arms down and up and
    # looking for edges that stretch or collapse; delete them (they're inside the armpit either way).
    def posed_coords(angle):
        activate(src); bpy.ops.object.mode_set(mode='POSE')
        for sfx, (R, Rt, d, k, sh) in ARM.items():
            pb = src.pose.bones['upperarm_' + sfx]
            ax = Vector((0, 1 if sfx == 'l' else -1, 0))
            M = pb.matrix.copy()
            pb.matrix = Matrix.Translation(M.to_translation()) @ (Matrix.Rotation(angle, 3, ax).to_4x4() @ M.to_3x3().to_4x4())
            bpy.context.view_layer.update()
        bpy.ops.object.mode_set(mode='OBJECT')
        tmp = body.copy(); tmp.data = body.data.copy(); bpy.context.collection.objects.link(tmp)
        m2 = tmp.modifiers.new('a', 'ARMATURE'); m2.object = src
        activate(tmp); bpy.ops.object.modifier_apply(modifier=m2.name)
        C = np.array([tuple(v.co) for v in tmp.data.vertices]); bpy.data.objects.remove(tmp)
        activate(src); bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.transforms_clear(); bpy.ops.object.mode_set(mode='OBJECT')
        return C
    E = np.array([tuple(e.vertices) for e in body.data.edges])
    L0 = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1) + 1e-7
    badE = np.zeros(len(E), bool)
    for ang in (math.radians(25), math.radians(-45)):
        C = posed_coords(ang)
        r = np.linalg.norm(C[E[:, 0]] - C[E[:, 1]], axis=1) / L0
        badE |= (r > 2.0) | (r < 0.4)
    bv = set(E[badE].ravel().tolist())
    _bm = bmesh.new(); _bm.from_mesh(body.data); _bm.verts.ensure_lookup_table(); _bm.edges.ensure_lookup_table()
    _ef = set()
    for ei in np.where(badE)[0]:
        _ef.update(_bm.edges[int(ei)].link_faces)
    bmesh.ops.delete(_bm, geom=list(_ef), context='FACES')
    _bm.to_mesh(body.data); _bm.free()
    print('web faces removed', len(_ef), flush=True)

# No T-pose bake: the arm bones' frames were rotated together with their whole subtree, so every bone's local
# offsets match the mannequin's and its clips (rotation tracks only) put the A-pose arms exactly where the
# mannequin's arms go. Nothing gets stretched out of the fused armpits.
for b in src.data.bones: b.use_deform = b.name in DEFORM
body.parent = src
body.matrix_parent_inverse = src.matrix_world.inverted()
am = body.modifiers.new('Armature', 'ARMATURE'); am.object = src
bone_names = {b.name for b in src.data.bones}
for g in list(body.vertex_groups):
    if g.name not in bone_names: body.vertex_groups.remove(g)
EXTRA = []
if os.environ.get('FACE_MASK'): exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'facemask.py')).read())
if os.environ.get('LONGHAIR'): exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'longhair.py')).read())
if os.environ.get('TEX_OUT'):  # masks above were computed on TEX; ship a recoloured copy (hair tint)
    _i2 = bpy.data.images.load(os.path.abspath(os.environ['TEX_OUT'])); _i2.pack()
    for _n in body.data.materials[0].node_tree.nodes:
        if _n.type == 'TEX_IMAGE': _n.image = _i2
for x in bpy.context.selected_objects: x.select_set(False)
src.select_set(True); body.select_set(True)
for x in EXTRA: x.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_animations=False,
                          export_skins=True, export_def_bones=False, export_yup=True, export_apply=False)
if os.environ.get('SAVE_BLEND'): bpy.ops.wm.save_as_mainfile(filepath=os.environ['SAVE_BLEND'])
print('exported', OUT)
