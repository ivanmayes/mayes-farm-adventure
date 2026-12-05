"""Route A: rig the Hunyuan3D Cora (A-pose, palms forward) to our skeleton.
Fit a copy of the MPFB child skeleton to the mesh's A-pose, bind with bone-heat weights from a voxel
proxy, pose the mesh into the mannequin's T-pose (palms down), then bind it to the T-pose skeleton
whose bone frames match the mannequin, so the mannequin clips play on it unchanged."""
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
hair = (sat > 0.5) & (px[:, 0] > px[:, 1] * 1.3) & (mx > 0.12)
# smooth the hair mask over the mesh (majority of neighbours, two passes)
_e = np.array([tuple(e.vertices) for e in body.data.edges])
for _ in range(3):
    cnt = np.zeros(len(V)); hs = np.zeros(len(V))
    np.add.at(cnt, _e[:, 0], 1); np.add.at(cnt, _e[:, 1], 1)
    np.add.at(hs, _e[:, 0], hair[_e[:, 1]]); np.add.at(hs, _e[:, 1], hair[_e[:, 0]])
    hair = np.where(cnt > 0, (hs + hair) / (cnt + 1) > 0.5, hair)
# long hair hangs inside the shoulder column, never on the arms themselves
hair &= ~((np.abs(V[:, 0]) > 0.2) & (V[:, 2] < 0.95))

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
    sel = (V[:, 0] * side > abs(sh.x) + 0.06) & (V[:, 2] > 0.45) & (V[:, 2] < sh.z + 0.05) & ~hair
    P = V[sel]
    tipi = np.argmax((P[:, 0] * side) * 1.0 - P[:, 2] * 0.3)
    # arm axis: PCA of the arm verts
    band = P[(P[:, 0] * side > 0.19) & (P[:, 0] * side < 0.27)]
    d = (Vector(band.mean(0)) - sh).normalized()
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
    if n.y > 0: n = -n
    nr = R @ Vector((0, 0, -1))
    def perp(a): return (a - d * a.dot(d)).normalized()
    a1, a2 = perp(nr), perp(n)
    th = math.atan2(a1.cross(a2).dot(d), a1.dot(a2))
    Rt = Matrix.Rotation(th, 3, d)
    el = eb['lowerarm_' + sfx].head.copy()
    rotate_subtree('lowerarm_' + sfx, el, Rt)
    ARM[sfx] = (R, Rt, d, k, sh)
    print('arm', sfx, 'k', round(k, 3), 'angle', round(math.degrees(tdir.angle(d)), 1), 'palm twist', round(math.degrees(th), 1), flush=True)
bpy.ops.object.mode_set(mode='OBJECT')

# --- weights from a voxel proxy (bone heat needs a clean manifold mesh)
proxy = body.copy(); proxy.data = body.data.copy(); bpy.context.collection.objects.link(proxy)
activate(proxy)
rm = proxy.modifiers.new('r', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = float(os.environ.get('VOXEL', '0.006'))
bpy.ops.object.modifier_apply(modifier=rm.name)
print('proxy verts', len(proxy.data.vertices), flush=True)
DEFORM = [b.name for b in src.data.bones if not b.name.endswith('_leaf') and 'leaf' not in b.name and b.name != 'root']
for b in src.data.bones: b.use_deform = b.name in DEFORM
for x in bpy.context.selected_objects: x.select_set(False)
proxy.select_set(True); src.select_set(True); bpy.context.view_layer.objects.active = src
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('proxy groups', len(proxy.vertex_groups), flush=True)
# transfer to the real mesh
activate(body)
for g in proxy.vertex_groups: body.vertex_groups.new(name=g.name)
dt = body.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = proxy
dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
bpy.ops.object.modifier_apply(modifier=dt.name)
bpy.data.objects.remove(proxy)
# hair follows the head and upper back, never the arms
neck_z = src.data.bones['neck_01'].head_local.z
sp3_z = src.data.bones['spine_03'].head_local.z
G = {g.name: g for g in body.vertex_groups}
for nm in ('Head', 'neck_01', 'spine_03', 'spine_02'):
    if nm not in G: G[nm] = body.vertex_groups.new(name=nm)
hv = np.where(hair & (V[:, 2] > sp3_z - 0.05))[0]
for i in hv:
    z = V[i, 2]
    for g in list(body.data.vertices[i].groups):
        body.vertex_groups[g.group].remove([int(i)])
    if z > neck_z + 0.02:
        G['Head'].add([int(i)], 1.0, 'REPLACE')
    elif z > neck_z - 0.08:
        t = (z - (neck_z - 0.08)) / 0.1
        G['Head'].add([int(i)], t, 'REPLACE'); G['neck_01'].add([int(i)], 1 - t, 'REPLACE')
    else:
        t = max(0.0, min(1.0, (z - sp3_z) / max(0.01, neck_z - 0.08 - sp3_z)))
        G['neck_01'].add([int(i)], 0.5 * t, 'REPLACE'); G['spine_03'].add([int(i)], 1 - 0.5 * t, 'REPLACE')
print('hair verts reweighted', len(hv), flush=True)
# limit to 4 influences, normalize
activate(body)
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)

# --- pose into the T-pose (undo the arm swing and the forearm twist), bake
for b in src.data.bones: b.use_deform = True
activate(src); bpy.ops.object.mode_set(mode='POSE')
for sfx, (R, Rt, d, k, sh) in ARM.items():
    pb = src.pose.bones['upperarm_' + sfx]
    M = pb.matrix.copy()
    pb.matrix = Matrix.Translation(M.to_translation()) @ (R.inverted().to_4x4() @ M.to_3x3().to_4x4())
    bpy.context.view_layer.update()
    pl = src.pose.bones['lowerarm_' + sfx]
    M = pl.matrix.copy()
    pl.matrix = Matrix.Translation(M.to_translation()) @ ((R.inverted() @ Rt.inverted() @ R).to_4x4() @ M.to_3x3().to_4x4())
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
am = body.modifiers.new('Armature', 'ARMATURE'); am.object = src
activate(body); bpy.ops.object.modifier_apply(modifier=am.name)
# --- apply the pose as the new rest: bone frames now match the mannequin's T-pose again
activate(src); bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
for b in src.data.bones: b.use_deform = b.name in DEFORM
body.parent = src
body.matrix_parent_inverse = src.matrix_world.inverted()
am = body.modifiers.new('Armature', 'ARMATURE'); am.object = src
bone_names = {b.name for b in src.data.bones}
for g in list(body.vertex_groups):
    if g.name not in bone_names: body.vertex_groups.remove(g)
for x in bpy.context.selected_objects: x.select_set(False)
src.select_set(True); body.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_animations=False,
                          export_skins=True, export_def_bones=False, export_yup=True, export_apply=False)
if os.environ.get('SAVE_BLEND'): bpy.ops.wm.save_as_mainfile(filepath=os.environ['SAVE_BLEND'])
print('exported', OUT)
