"""
Builds a seamless, stylized family character on our Quaternius rig with MPFB 2 (MakeHuman for Blender).
Free and offline: Blender as a Python module (bpy) plus MPFB 2's CC0 body, targets and rig.

  npm run models:characters      (runs scripts/build-characters.sh, which sets everything up)

Today the look (LOOK, TARGETS, macro sliders) is Cora's; the next family member turns these into
per-character settings.

Steps
 1. MPFB child body (CC0) with its game_engine rig and weights (same bone names as ours).
 2. Pose that rig so every bone points the way our rig's bones point in its T-pose; bake that into the mesh.
 3. Stylize: bigger head, hands and feet.
 4. Copy our rig (from mannequin.glb) and move its joints onto the body; keep our bone orientations,
    so our animation clips mean the same thing on this skeleton.
 5. Clothes, hair, eyes, face, all skinned through the body's vertex groups.
 6. Export a GLB with the mesh and the skeleton only.
"""
import math
import os
import sys

import bpy  # noqa: I001  (bpy first: it sets up addon_utils and mathutils)
import addon_utils
import bmesh
from mathutils import Matrix, Vector, kdtree

OUT = sys.argv[-1] if sys.argv[-1].endswith('.glb') else 'cora.glb'
# The mannequin, decompressed (Blender can't read meshopt): see scripts/build-characters.sh.
MANNEQUIN = os.environ['MANNEQUIN_PLAIN']

addon_utils.enable('io_scene_gltf2', default_set=True)
addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------------------------------------------------------- 1. body
macro = TargetService.get_default_macro_info_dict()
macro.update(gender=0.0, age=0.19, muscle=0.3, weight=0.34, proportions=0.7, height=0.55)
macro['race'] = {'asian': 0.0, 'caucasian': 1.0, 'african': 0.0}
body = HumanService.create_human(macro_detail_dict=macro, scale=0.1)
mrig = HumanService.add_builtin_rig(body, 'game_engine')
body.name = 'Cora'


def activate(o):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    for x in bpy.context.selected_objects:
        x.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)


# Stylized face and body: big eyes, small nose, a smile, flat tummy.
TDIR = os.path.join(os.path.dirname(sys.modules['bl_ext.user_default.mpfb'].__file__), 'data', 'targets')
TARGETS = {
    'eyes/l-eye-scale-incr': 1.6, 'eyes/r-eye-scale-incr': 1.6,
    'eyes/l-eye-height2-incr': 0.5, 'eyes/r-eye-height2-incr': 0.5,
    'nose/nose-scale-horiz-decr': 0.8, 'nose/nose-scale-vert-decr': 0.7, 'nose/nose-point-up': 0.5, 'nose/nose-volume-decr': 0.4,
    'mouth/mouth-angles-up': 0.6, 'mouth/mouth-lowerlip-volume-decr': 0.6, 'mouth/mouth-upperlip-volume-decr': 0.5,
    'stomach/stomach-pregnant-decr': 2.0, 'torso/torso-scale-depth-decr': 0.3,
    'head/head-round': 0.5,
}
for t, w in TARGETS.items():
    k = TargetService.load_target(body, os.path.join(TDIR, t + '.target.gz'), weight=min(w, 1.0))
    k.slider_max = max(1.0, w)
    k.value = w

# Bake shape keys (the age/gender targets) into the mesh.
activate(body)
if body.data.shape_keys:
    bpy.ops.object.shape_key_remove(all=True, apply_mix=True)

# ---------------------------------------------------------------- our rig
bpy.ops.import_scene.gltf(filepath=MANNEQUIN)
ual = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o is not mrig)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.parent is ual:
        bpy.data.objects.remove(o)
ual.name = 'Armature'
ual.animation_data_clear()
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
UAL = {b.name: b for b in ual.data.bones}
name_map = {'Head': 'head', 'root': 'Root'}  # ours -> MPFB


def mname(n):
    return name_map.get(n, n)


# ---------------------------------------------------------------- 2. T-pose the MPFB rig
activate(mrig)
bpy.ops.object.mode_set(mode='POSE')
order = []


def walk(b):
    order.append(b.name)
    for c in b.children:
        walk(c)


walk(ual.data.bones['root'])
for n in order:
    pb = mrig.pose.bones.get(mname(n))
    if pb is None or n in ('root',):
        continue
    want = (ual.matrix_world.to_3x3() @ UAL[n].matrix_local.to_3x3()).col[1].normalized()
    bpy.context.view_layer.update()
    cur = pb.matrix.to_3x3().col[1].normalized()
    swing = cur.rotation_difference(want).to_matrix()
    m = pb.matrix.copy()
    rot = swing @ m.to_3x3()
    nm = rot.to_4x4()
    nm.translation = m.translation
    pb.matrix = nm
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')

# Bake the pose into the mesh, drop the helper mask for now (we use helpers below).
activate(body)
for m in list(body.modifiers):
    if m.type == 'ARMATURE':
        bpy.ops.object.modifier_apply(modifier=m.name)
    elif m.type == 'MASK':
        body.modifiers.remove(m)

# Joint positions of the posed MPFB rig, in world space.
joint = {}
for n in order:
    pb = mrig.pose.bones.get(mname(n))
    if pb is not None:
        joint[n] = (mrig.matrix_world @ pb.head, mrig.matrix_world @ pb.tail)
body.parent = None
body.matrix_world = Matrix.Identity(4)

print('pelvis', joint['pelvis'][0], 'head', joint['Head'][0])

# ---------------------------------------------------------------- 3. stylize proportions
# Flatter tummy: pull the front of the belly back toward the spine (tights helper included).
_z0, _z1 = joint['pelvis'][0].z - 0.03, joint['spine_02'][0].z + 0.02
_sy = joint['spine_01'][0].y
for v in body.data.vertices:
    if _z0 < v.co.z < _z1 and v.co.y < _sy and abs(v.co.x) < 0.16:
        t = (v.co.z - _z0) / (_z1 - _z0)
        bell = math.sin(math.pi * t)
        v.co.y = _sy + (v.co.y - _sy) * (1 - 0.3 * bell)

STYLE = {'head': 1.14, 'hand': 1.12, 'foot': 1.12}


def group_weights(obj, gname):
    gi = obj.vertex_groups[gname].index
    out = {}
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group == gi and g.weight > 0:
                out[v.index] = g.weight
    return out


def grow(obj, gnames, pivot, s):
    w = {}
    for g in gnames:
        for i, x in group_weights(obj, g).items():
            w[i] = w.get(i, 0) + x
    for i, x in w.items():
        v = obj.data.vertices[i]
        v.co = pivot + (v.co - pivot) * (1 + (s - 1) * min(1, x))


head_pivot = joint['neck_01'][0].lerp(joint['Head'][0], 0.7)
grow(body, ['head'], head_pivot, STYLE['head'])
for side in 'lr':
    fingers = [g.name for g in body.vertex_groups if g.name.endswith('_' + side) and g.name.split('_')[0] in ('index', 'middle', 'ring', 'pinky', 'thumb')]
    grow(body, ['hand_' + side] + fingers, joint['hand_' + side][0], STYLE['hand'])
    grow(body, ['foot_' + side, 'ball_' + side], joint['foot_' + side][0], STYLE['foot'])
# The head grew: move the head joint's tail with it.
joint['Head'] = (joint['Head'][0], head_pivot + (joint['Head'][1] - head_pivot) * STYLE['head'])

# ---------------------------------------------------------------- 4. our skeleton on this body
activate(ual)
bpy.ops.object.mode_set(mode='EDIT')
eb = ual.data.edit_bones
old = {b.name: (b.head.copy(), b.tail.copy(), b.z_axis.copy()) for b in eb}
offset = {}
for n in order:
    b = eb[n]
    h0, t0, z0 = old[n]
    if n in joint and n != 'root':
        h = joint[n][0]
        length = (joint[n][1] - joint[n][0]).length
        d = (t0 - h0).normalized()
        b.head = h
        b.tail = h + d * max(length, 0.01)
        b.align_roll(z0)
    elif n != 'root':
        # Leaf and extra bones: keep their offset from the parent's head.
        p = b.parent
        ph0 = old[p.name][0]
        shift = p.head - ph0
        scale = (p.tail - p.head).length / max((old[p.name][1] - ph0).length, 1e-6)
        b.head = p.head + (h0 - ph0) * scale
        b.tail = b.head + (t0 - h0) * scale
        b.align_roll(z0)
bpy.ops.object.mode_set(mode='OBJECT')

# Bind: the body's vertex groups already carry these bone names (two differ in case).
for src, dst in (('head', 'Head'), ('Root', 'root')):
    if src in body.vertex_groups:
        body.vertex_groups[src].name = dst
bpy.data.objects.remove(mrig)
body.parent = ual
mod = body.modifiers.new('Armature', 'ARMATURE')
mod.object = ual

# Helper geometry (tights, skirt, hair, eyes...) out of the body for now; parts are cut from it below.
activate(body)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
helper_names = [g.name for g in body.vertex_groups if g.name.startswith('helper-') or g.name == 'JointCubes']


def verts_in(obj, gnames, thr=0.5):
    idx = {obj.vertex_groups[g].index for g in gnames if g in obj.vertex_groups}
    return {v.index for v in obj.data.vertices if any(g.group in idx and g.weight >= thr for g in v.groups)}


def split_off(obj, vidx, name):
    """Duplicates the faces whose vertices are all in vidx into a new object (keeps groups and UVs)."""
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    for f in bm.faces:
        f.select = all(v.index in vidx for v in f.verts)
    bmesh.update_edit_mesh(obj.data)
    bpy.ops.mesh.duplicate()
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    new = [o for o in bpy.context.selected_objects if o is not obj][0]
    new.name = name
    return new


def delete_verts(obj, vidx):
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in vidx], context='VERTS')
    bmesh.update_edit_mesh(obj.data)
    bpy.ops.object.mode_set(mode='OBJECT')


eyes_l = split_off(body, verts_in(body, ['helper-l-eye']), 'EyeL')
eyes_r = split_off(body, verts_in(body, ['helper-r-eye']), 'EyeR')
tights = split_off(body, verts_in(body, ['helper-tights']), 'Tights')
hairhelper = split_off(body, verts_in(body, ['helper-hair']), 'HairHelper')
delete_verts(body, verts_in(body, helper_names, 0.01) | verts_in(body, ['genitals'], 0.01))
print('body verts', len(body.data.vertices), 'tights', len(tights.data.vertices), 'eyes', len(eyes_l.data.vertices), 'hairhelper', len(hairhelper.data.vertices))



# ---------------------------------------------------------------- 5. look: colours, clothes, hair, face
def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


LOOK = {
    'skin': '#f4cbb2', 'lips': '#d9837f', 'blush': '#f2a49a', 'freckle': '#d08a62',
    'hair': '#c4542a', 'hair_dark': '#7a2b12', 'hair_light': '#e98a4f', 'brows': '#b2603a',
    'iris': '#6c8aa0', 'pupil': '#1d2328',
    'shirt': '#f6f3ea', 'shirt_print': '#8fa7d6', 'shorts': '#a9d2b0', 'fringe': '#d7ead6',
    'socks': '#fbfbf7', 'shoes': '#efeee8', 'sole': '#cfcac0', 'tie': '#f3c6cb',
    'band_base': '#c99a5c', 'band_spot': '#6b4220', 'band_ring': '#1f150e',
}


def material(name, hexcol, rough=0.75, vcol=False, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = srgb(hexcol)
    bsdf.inputs['Roughness'].default_value = rough
    if vcol:
        n = m.node_tree.nodes.new('ShaderNodeVertexColor')
        n.layer_name = 'Col'
        m.node_tree.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])
    if image is not None:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = image
        m.node_tree.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    return m


def set_material(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def dominant(obj, v):
    best, bw = None, 0
    for g in v.groups:
        if g.weight > bw:
            best, bw = obj.vertex_groups[g.group].name, g.weight
    return best


def wsum(obj, v, names):
    return sum(g.weight for g in v.groups if obj.vertex_groups[g.group].name in names)


def push_along_normals(obj, fn):
    me = obj.data
    me.update()
    for v in me.vertices:
        v.co = v.co + v.normal * fn(v)


def keep_faces(obj, keep_vert):
    """Deletes faces that have any vertex failing keep_vert(v), then loose verts."""
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    me = obj.data
    ok = [keep_vert(me.vertices[i]) for i in range(len(me.vertices))]
    bad = [f for f in bm.faces if not all(ok[v.index] for v in f.verts)]
    bmesh.ops.delete(bm, geom=bad, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bmesh.update_edit_mesh(me)
    bpy.ops.object.mode_set(mode='OBJECT')


def solidify(obj, thickness, offset=1.0):
    m = obj.modifiers.new('Solidify', 'SOLIDIFY')
    m.thickness = thickness
    m.offset = offset
    m.use_rim = True
    m.use_even_offset = False
    m.thickness_clamp = 1.0
    activate(obj)
    bpy.ops.object.modifier_apply(modifier=m.name)


def subdivide(obj, levels=1):
    m = obj.modifiers.new('Subsurf', 'SUBSURF')
    m.levels = levels
    activate(obj)
    bpy.ops.object.modifier_apply(modifier=m.name)


_body_kd = None


def weights_from_body(obj, k=4):
    """Skins obj like the nearest body surface: blends the bone weights of the k nearest body vertices."""
    global _body_kd
    bones = {b.name for b in ual.data.bones}
    if _body_kd is None:
        bw = []
        kd = kdtree.KDTree(len(body.data.vertices))
        for v in body.data.vertices:
            kd.insert(v.co, v.index)
            bw.append({body.vertex_groups[g.group].name: g.weight for g in v.groups if body.vertex_groups[g.group].name in bones and g.weight > 0})
        kd.balance()
        _body_kd = (kd, bw)
    kd, bw = _body_kd
    for m in list(obj.modifiers):
        obj.modifiers.remove(m)
    for g in list(obj.vertex_groups):
        obj.vertex_groups.remove(g)
    groups = {}
    for v in obj.data.vertices:
        acc = {}
        for co, idx, dist in kd.find_n(v.co, k):
            w = 1.0 / max(dist, 1e-4)
            for name, x in bw[idx].items():
                acc[name] = acc.get(name, 0) + x * w
        top = sorted(acc.items(), key=lambda e: -e[1])[:4]
        tot = sum(x for _, x in top) or 1
        for name, x in top:
            g = groups.get(name) or obj.vertex_groups.new(name=name)
            groups[name] = g
            g.add([v.index], x / tot, 'REPLACE')


def rigid_to(obj, bone, w=1.0):
    for g in list(obj.vertex_groups):
        obj.vertex_groups.remove(g)
    g = obj.vertex_groups.new(name=bone)
    g.add(list(range(len(obj.data.vertices))), w, 'REPLACE')


# Reference heights and points.
J = {n: joint[n][0] for n in joint}
knee_z = J['calf_l'].z
hip_z = J['pelvis'].z
ankle_z = J['foot_l'].z
shoulder_x = J['upperarm_l'].x
elbow_x = J['lowerarm_l'].x
neck_z = J['neck_01'].z
head_pts = [body.data.vertices[i].co.copy() for i, w in group_weights(body, 'Head').items() if w > 0.9]
C = sum(head_pts, Vector()) / len(head_pts)
HR = max((p - C).length for p in head_pts)

# --- Body colours (vertex colours): skin, lips, blush, freckles, socks.
me = body.data
col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
lips = group_weights(body, 'lips')
skin = Vector(srgb(LOOK['skin'])[:3])
eye_c = {}
for side, eo in (('l', eyes_l), ('r', eyes_r)):
    eye_c[side] = sum((v.co for v in eo.data.vertices), Vector()) / len(eo.data.vertices)
eye_r = max((v.co - eye_c['l']).length for v in eyes_l.data.vertices)
import random
rnd = random.Random(4)
freckles = []
for _ in range(26):
    side = rnd.choice('lr')
    e = eye_c[side]
    freckles.append(Vector((e.x * rnd.uniform(0.0, 1.25), e.y - 0.004, e.z - eye_r * rnd.uniform(1.4, 2.6))))
for v in me.vertices:
    c = skin.copy()
    if v.index in lips:
        c = c.lerp(Vector(srgb(LOOK['lips'])[:3]), 0.6 * min(1, lips[v.index]))
    for side in 'lr':
        e = eye_c[side]
        cheek = Vector((e.x * 1.15, e.y + 0.004, e.z - eye_r * 2.1))
        d = (v.co - cheek).length / (eye_r * 1.4)
        if d < 1 and v.co.y < e.y + 0.02:
            c = c.lerp(Vector(srgb(LOOK['blush'])[:3]), 0.55 * (1 - d * d))
    for f in freckles:
        if (v.co - f).length < eye_r * 0.22 and v.co.y < f.y + 0.01:
            c = c.lerp(Vector(srgb(LOOK['freckle'])[:3]), 0.75)
    if ankle_z + 0.015 < v.co.z < ankle_z + 0.075 and dominant(body, v) in ('calf_l', 'calf_r', 'foot_l', 'foot_r'):
        c = Vector(srgb(LOOK['socks'])[:3])
    col.data[v.index].color = (c.x, c.y, c.z, 1.0)
set_material(body, material('Skin', '#ffffff', 0.6, vcol=True))

parts = []

# --- T-shirt from the tights helper.
TORSO = {'pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'upperarm_l', 'upperarm_r'}
sleeve_x = shoulder_x + (elbow_x - shoulder_x) * 0.42
shirt_hem = hip_z - 0.075


def shirt_vert(v):
    if v.co.z < shirt_hem or abs(v.co.x) > sleeve_x:
        return False
    if v.co.z > neck_z - 0.012 and abs(v.co.x) < 0.065:
        return False
    if v.co.z > neck_z - 0.03 and abs(v.co.x) < 0.045 and v.co.y < 0:  # crew neck dips at the front
        return False
    return wsum(tights, v, TORSO) > 0.5


shirt = tights.copy()
shirt.data = tights.data.copy()
bpy.context.collection.objects.link(shirt)
shirt.name = 'Shirt'
keep_faces(shirt, shirt_vert)
push_along_normals(shirt, lambda v: 0.008 + 0.004 * max(0.0, 1 - (v.co.z - shirt_hem) / 0.08))
subdivide(shirt, 1)
solidify(shirt, 0.004)
weights_from_body(shirt)
set_material(shirt, material('Shirt', LOOK['shirt'], 0.85))
parts.append(shirt)

# --- Cut-off shorts.
shorts_hem = knee_z + (hip_z - knee_z) * 0.55
LEGS = {'pelvis', 'thigh_l', 'thigh_r', 'spine_01'}


def shorts_vert(v):
    return shorts_hem < v.co.z < hip_z + 0.045 and wsum(tights, v, LEGS) > 0.5


shorts = tights.copy()
shorts.data = tights.data.copy()
bpy.context.collection.objects.link(shorts)
shorts.name = 'Shorts'
keep_faces(shorts, shorts_vert)
# Looser toward the hem, like denim cut-offs.
push_along_normals(shorts, lambda v: 0.004 + 0.012 * max(0, 1 - (v.co.z - shorts_hem) / 0.12))
subdivide(shorts, 1)
solidify(shorts, 0.005)
weights_from_body(shorts)
sc = shorts.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
for v in shorts.data.vertices:
    fr = v.co.z < shorts_hem + 0.014
    c = srgb(LOOK['fringe'] if fr else LOOK['shorts'])
    sc.data[v.index].color = c
set_material(shorts, material('Shorts', '#ffffff', 0.9, vcol=True))
parts.append(shorts)

# --- Sneakers from the feet.
shoe_top = ankle_z + 0.02
shoes = body.copy()
shoes.data = body.data.copy()
bpy.context.collection.objects.link(shoes)
shoes.name = 'Shoes'
for m in list(shoes.modifiers):
    shoes.modifiers.remove(m)
keep_faces(shoes, lambda v: v.co.z < shoe_top)
# A sneaker is roughly the convex hull of the foot: no toes, a rounded toe box, a flat sole.
activate(shoes)
bpy.ops.object.mode_set(mode='EDIT')
bm = bmesh.from_edit_mesh(shoes.data)
old_faces = list(bm.faces)
keep = set()
for side in (1, -1):
    pts = [v for v in bm.verts if v.co.x * side > 0]
    hull = bmesh.ops.convex_hull(bm, input=pts, use_existing_faces=False)
    keep |= set(v for g in hull['geom'] if isinstance(g, bmesh.types.BMFace) for v in g.verts)
bmesh.ops.delete(bm, geom=old_faces, context='FACES_ONLY')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
bmesh.update_edit_mesh(shoes.data)
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
# Even, rounded topology (the hull's long thin triangles shade in streaks).
rm = shoes.modifiers.new('Remesh', 'REMESH')
rm.mode = 'VOXEL'
rm.voxel_size = 0.005
activate(shoes)
bpy.ops.object.modifier_apply(modifier=rm.name)
sm = shoes.modifiers.new('Smooth', 'SMOOTH')
sm.factor = 0.8
sm.iterations = 6
bpy.ops.object.modifier_apply(modifier=sm.name)
push_along_normals(shoes, lambda v: 0.006)
for v in shoes.data.vertices:
    if v.co.z < 0.01:
        v.co.z = -0.006  # flat sole
bpy.ops.object.shade_smooth()
if not shoes.data.color_attributes.get('Col'):
    shoes.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
shc = shoes.data.color_attributes.get('Col')
for v in shoes.data.vertices:
    shc.data[v.index].color = srgb(LOOK['sole'] if v.co.z < 0.018 else LOOK['shoes'])
set_material(shoes, material('Shoes', '#ffffff', 0.8, vcol=True))
weights_from_body(shoes)
parts.append(shoes)
# The feet are inside the sneakers now; drop them so no toes poke through.
delete_verts(body, {v.index for v in body.data.vertices if v.co.z < shoe_top - 0.012})
_body_kd = None

# --- Hair: a grid over the head from the hairline to the crown, fitted to the head by ray casts.
from mathutils.bvhtree import BVHTree
head_vi = {i for i, w in group_weights(body, 'Head').items() if w > 0.6}
_bm = bmesh.new()
_bm.from_mesh(body.data)
_bm.verts.ensure_lookup_table()
bmesh.ops.delete(_bm, geom=[f for f in _bm.faces if not all(v.index in head_vi for v in f.verts)], context='FACES')
body_bvh = BVHTree.FromBMesh(_bm)
HAIRLINE, TEMPLE, NAPE = 0.88, 0.22, -0.6


def to_world(d):
    """(x left, y forward, z up) -> Blender (x, -y, z)."""
    return Vector((d.x, -d.y, d.z))


def head_surface(d):
    """Outer surface of the head in direction d (x left, y forward, z up)."""
    w = to_world(d).normalized()
    hit = body_bvh.ray_cast(C + w * 0.4, -w)
    if hit[0] is None:
        return C + w * HR
    return hit[0]


def hair_dir(co):
    d = (co - C).normalized()
    return Vector((d.x, -d.y, d.z))


def lowest(phi):
    c = math.cos(phi)
    y = TEMPLE + (HAIRLINE - TEMPLE) * c ** 1.5 if c >= 0 else TEMPLE + (NAPE - TEMPLE) * (-c) ** 0.7
    return math.asin(max(-0.99, min(0.99, y)))


NP, NE = 192, 30
CLUMPS = 26
grid = []
for i in range(NP):
    phi = -math.pi + 2 * math.pi * i / NP
    e0 = lowest(phi)
    row = []
    for r in range(NE + 1):
        e = e0 + (math.pi / 2 - e0) * (r / NE) ** 0.85
        d = Vector((math.sin(phi) * math.cos(e), math.cos(phi) * math.cos(e), math.sin(e)))
        edge = min(1.0, r / 3)
        # Chunky clumps: rounded lobes with sharp creases between them, fading out at the crown
        # (where they converge) and toward the hairline edge.
        crown = 1 - (r / NE) ** 3
        ridge = 0.0055 * (abs(math.sin(phi * CLUMPS / 2)) ** 0.5 - 0.7) * edge * crown
        off = (0.003 + 0.007 * edge) + (0.009 * max(0.0, d.z) + 0.01 * max(0.0, -d.y)) * edge + ridge
        p = head_surface(d)
        row.append(p + (p - C).normalized() * off)
    grid.append(row)
hm = bpy.data.meshes.new('Hair')
verts = [p for row in grid for p in row]
faces = []
for i in range(NP):
    j = (i + 1) % NP
    for r in range(NE):
        a, b, c2, d2 = i * (NE + 1) + r, j * (NE + 1) + r, j * (NE + 1) + r + 1, i * (NE + 1) + r + 1
        faces.append((a, b, c2, d2))
hm.from_pydata([tuple(v) for v in verts], [], faces)
hm.update()
hair = bpy.data.objects.new('Hair', hm)
bpy.context.collection.objects.link(hair)
activate(hair)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.0005)
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
solidify(hair, 0.005, offset=-1)
hc = hair.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
for v in hair.data.vertices:
    d = hair_dir(v.co)
    phi = math.atan2(d.x, d.y)
    crease = 1 - abs(math.sin(phi * CLUMPS / 2)) ** 0.5  # 1 in the creases between clumps
    tip = max(0.0, min(1.0, (d.z - 0.3) / 0.6))  # lighter on top, where the light catches it
    cc = Vector(srgb(LOOK['hair'])[:3]).lerp(Vector(srgb(LOOK['hair_dark'])[:3]), 0.7 * crease)
    cc = cc.lerp(Vector(srgb(LOOK['hair_light'])[:3]), 0.35 * tip * (1 - crease))
    hc.data[v.index].color = (cc.x, cc.y, cc.z, 1)
set_material(hair, material('Hair', '#ffffff', 0.55, vcol=True))
rigid_to(hair, 'Head')
parts.append(hair)

# --- Braid over her left shoulder (+x), ending on her chest.
sh = J['clavicle_l'].lerp(J['upperarm_l'], 0.25)
chest_y = min(v.co.y for v in body.data.vertices if abs(v.co.z - J['spine_03'].z) < 0.02 and abs(v.co.x - 0.05) < 0.02)
start = C + Vector((HR * 0.7, HR * 0.35, -HR * 0.55))
nx = 0.085
path = [start, Vector((nx * 0.95, J['neck_01'].y - 0.01, neck_z - 0.01)),
        Vector((nx, chest_y - 0.03, sh.z - 0.0)), Vector((nx * 0.98, chest_y - 0.035, sh.z - 0.09)),
        Vector((nx * 0.9, chest_y - 0.03, sh.z - 0.2))]
from mathutils import geometry
pts = geometry.interpolate_bezier(path[0], path[1], path[1], path[2], 12)[:-1] + geometry.interpolate_bezier(path[2], path[3], path[3], path[4], 12)
length = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
lobe = 0.036
n = int(length / (lobe * 0.62))
braid_objs = []


def point_at(t):
    target = t * length
    acc = 0
    for i in range(len(pts) - 1):
        seg = (pts[i + 1] - pts[i]).length
        if acc + seg >= target:
            a = (target - acc) / seg
            return pts[i].lerp(pts[i + 1], a), (pts[i + 1] - pts[i]).normalized()
        acc += seg
    return pts[-1], (pts[-1] - pts[-2]).normalized()


for i in range(n):
    t = (i + 0.5) / n
    p, tan = point_at(t)
    taper = 1 - 0.35 * t
    alt = 1 if i % 2 else -1
    side = tan.cross(Vector((0, -1, 0))).normalized()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1)
    o = bpy.context.object
    o.scale = (0.024 * taper, 0.019 * taper, lobe * 0.55)
    q = Vector((0, 0, 1)).rotation_difference(tan)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = q @ Matrix.Rotation(alt * 0.5, 4, 'Y').to_quaternion()
    o.location = p + side * alt * 0.006 * taper
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    braid_objs.append(o)
end_p, end_t = point_at(1.0)
bpy.ops.mesh.primitive_torus_add(major_radius=0.012, minor_radius=0.004, major_segments=12, minor_segments=6)
tie = bpy.context.object
tie.rotation_mode = 'QUATERNION'
tie.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(end_t)
tie.location = end_p
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=0.013, radius2=0.004, depth=0.045)
tuft = bpy.context.object
tuft.rotation_mode = 'QUATERNION'
tuft.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(end_t)
tuft.location = end_p + end_t * 0.026
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in braid_objs + [tuft]:
    c = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in o.data.vertices:
        c.data[v.index].color = srgb(LOOK['hair'])
tc = tie.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
for v in tie.data.vertices:
    tc.data[v.index].color = srgb(LOOK['tie'])
for x in bpy.context.selected_objects:
    x.select_set(False)
for o in braid_objs + [tie, tuft]:
    o.select_set(True)
bpy.context.view_layer.objects.active = braid_objs[0]
bpy.ops.object.join()
braid = bpy.context.object
braid.name = 'Braid'
bpy.ops.object.shade_smooth()
set_material(braid, hair.data.materials[0])
weights_from_body(braid)
# The top of the braid follows the head, blending into the neck and chest lower down.
head_z0, head_z1 = neck_z - 0.01, neck_z + 0.05
hg = braid.vertex_groups.get('Head') or braid.vertex_groups.new(name='Head')
for v in braid.data.vertices:
    t = max(0.0, min(1.0, (v.co.z - head_z0) / (head_z1 - head_z0)))
    if t <= 0:
        continue
    for g in list(v.groups):
        gname = braid.vertex_groups[g.group].name
        if gname != 'Head':
            braid.vertex_groups[g.group].add([v.index], g.weight * (1 - t), 'REPLACE')
    hg.add([v.index], t, 'ADD')
parts.append(braid)

# --- Leopard headband: a strip of the hair, raised a little, with a generated print.
W, H = 256, 64
img = bpy.data.images.new('Leopard', W, H)
spots = [(rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(7, 12), rnd.uniform(0.8, 1.3)) for _ in range(16)]
px = []
base, spot, ring = srgb(LOOK['band_base']), srgb(LOOK['band_spot']), srgb(LOOK['band_ring'])
for y in range(H):
    for x in range(W):
        cc = base
        for sx, sy, r, k in spots:
            dx = x - sx
            if dx > W / 2:
                dx -= W
            if dx < -W / 2:
                dx += W
            dy = y - sy
            dd = math.hypot(dx / k, dy) + math.sin(math.atan2(dy, dx) * 5) * 1.3
            if dd < r * 0.55:
                cc = spot
            elif dd < r:
                cc = ring
        px.extend(cc)
img.pixels = px
img.pack()

A = Vector((0, 0.2, 0.98)).normalized()  # top of the forehead (x left, y forward, z up)
B = Vector((1, -0.3, -0.25)).normalized()  # behind the left ear
NRM = A.cross(B).normalized()
SIDE = A.cross(NRM).normalized()
ARC, WID, SEG, ROWS = 1.25, 0.2, 56, 4
bv, bf, buv = [], [], []
for i in range(SEG + 1):
    th = -ARC + 2 * ARC * i / SEG
    along = (A * math.cos(th) + SIDE * math.sin(th)).normalized()
    across = along.cross(NRM).normalized()
    end_t = min(1.0, (ARC - abs(th)) / 0.25)
    for r in range(ROWS + 1):
        vv = r / ROWS - 0.5
        d = (along * math.cos(vv * WID * (0.7 + 0.3 * end_t)) + NRM * math.sin(vv * WID * (0.7 + 0.3 * end_t))).normalized()
        p = head_surface(d)
        e = math.asin(max(-1, min(1, d.z)))
        # Above the hair surface in the middle, tucked under it at the ends.
        off = 0.003 + 0.007 + 0.009 * max(0.0, d.z) + 0.01 * max(0.0, -d.y) + 0.004 * end_t * (1 - (2 * vv) ** 2 * 0.4)
        bv.append(p + (p - C).normalized() * off)
        buv.append((i / SEG * 5.0, r / ROWS))
for i in range(SEG):
    for r in range(ROWS):
        a = i * (ROWS + 1) + r
        bf.append((a, a + ROWS + 1, a + ROWS + 2, a + 1))
bme = bpy.data.meshes.new('Headband')
bme.from_pydata([tuple(v) for v in bv], [], bf)
bme.update()
uvl = bme.uv_layers.new(name='UVMap')
for poly in bme.polygons:
    for li in poly.loop_indices:
        uvl.data[li].uv = buv[bme.loops[li].vertex_index]
band = bpy.data.objects.new('Headband', bme)
bpy.context.collection.objects.link(band)
activate(band)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
solidify(band, 0.003, offset=-1)
set_material(band, material('Headband', '#ffffff', 0.8, image=img))
rigid_to(band, 'Head')
parts.append(band)

# --- Eyes: white eyeball, big blue-grey iris, pupil, a highlight. Brows above.
eye_parts = []
for side in 'lr':
    e = eye_c[side]
    fwd = Vector((0, -1, 0))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=eye_r * 0.98, location=e)
    ball = bpy.context.object
    c = ball.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in ball.data.vertices:
        d = v.co.normalized()
        k = d.dot(fwd)
        cc = srgb('#fbfbf8')
        if k > 0.86:
            cc = srgb(LOOK['pupil'])
        elif k > 0.62:
            cc = srgb(LOOK['iris'])
        c.data[v.index].color = cc
    bpy.ops.object.shade_smooth()
    eye_parts.append(ball)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=eye_r * 0.16, location=e + Vector((eye_r * 0.3, -eye_r * 0.95, eye_r * 0.3)))
    glint = bpy.context.object
    gc = glint.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in glint.data.vertices:
        gc.data[v.index].color = (1, 1, 1, 1)
    eye_parts.append(glint)
    # Brow: a short tapered tube following the brow ridge.
    sgn = 1 if e.x > 0 else -1
    bp = [e + Vector((sgn * x * eye_r, 0, eye_r * (1.75 + 0.25 * math.sin(math.pi * (x + 0.6) / 2.0)))) for x in (-0.6, 0.0, 0.7, 1.3)]
    bp2 = []
    for p in bp:
        hit, loc, nrm, _ = body.closest_point_on_mesh(p + Vector((0, -0.05, 0)))
        bp2.append(loc + nrm * 0.0015)
    cu = bpy.data.curves.new('brow', 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('POLY')
    sp.points.add(len(bp2) - 1)
    for i, p in enumerate(bp2):
        sp.points[i].co = (p.x, p.y, p.z, 1)
        sp.points[i].radius = 1.0 - 0.45 * i / (len(bp2) - 1)
    cu.bevel_depth = eye_r * 0.17
    cu.bevel_resolution = 2
    bo = bpy.data.objects.new('Brow' + side, cu)
    bpy.context.collection.objects.link(bo)
    bo.scale = (1, 1, 1)
    activate(bo)
    bpy.ops.object.convert(target='MESH')
    bo = bpy.context.object
    bo.scale = (1, 1, 1)
    bc = bo.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in bo.data.vertices:
        bc.data[v.index].color = srgb(LOOK['brows'])
    eye_parts.append(bo)
for x in bpy.context.selected_objects:
    x.select_set(False)
for o in eye_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = eye_parts[0]
bpy.ops.object.join()
face = bpy.context.object
face.name = 'Face'
set_material(face, material('Face', '#ffffff', 0.35, vcol=True))
rigid_to(face, 'Head')
parts.append(face)

for o in (eyes_l, eyes_r, tights, hairhelper):
    bpy.data.objects.remove(o)


# ---------------------------------------------------------------- 5b. painted finish
# Stylized game characters have soft shadow painted into their colours: crevices, under the hair,
# where the shirt meets the arms. Bake ambient occlusion into each part's vertex colours, plus a
# gentle top-to-bottom gradient on the clothes.
def ensure_col(obj):
    c = obj.data.color_attributes.get('Col')
    if c:
        return c
    m = obj.data.materials[0]
    bsdf = m.node_tree.nodes['Principled BSDF']
    base = tuple(bsdf.inputs['Base Color'].default_value)
    c = obj.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i in range(len(obj.data.vertices)):
        c.data[i].color = base
    n = m.node_tree.nodes.new('ShaderNodeVertexColor')
    n.layer_name = 'Col'
    m.node_tree.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])
    return c


scn = bpy.context.scene
scn.render.engine = 'CYCLES'
scn.cycles.device = 'CPU'
scn.cycles.samples = int(os.environ.get('AO_SAMPLES', '48'))
if scn.world is None:
    scn.world = bpy.data.worlds.new('World')
scn.world.light_settings.distance = 0.06
scn.render.bake.target = 'VERTEX_COLORS'
GRADIENT = {'Shirt': 0.12, 'Shorts': 0.14, 'Shoes': 0.08}
AO_STRENGTH = {'Body': 0.65, 'Shirt': 0.7, 'Shorts': 0.7, 'Shoes': 0.6, 'Hair': 0.8, 'Braid': 0.7}
for obj in [body] + parts:
    if obj.name not in AO_STRENGTH:
        continue
    col = ensure_col(obj)
    ao = obj.data.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
    obj.data.color_attributes.active_color = ao
    for x in bpy.context.selected_objects:
        x.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    k = AO_STRENGTH[obj.name]
    g = GRADIENT.get(obj.name, 0.0)
    zs = [v.co.z for v in obj.data.vertices]
    z0, z1 = min(zs), max(zs)
    warm = obj.name == 'Body'
    for v in obj.data.vertices:
        a = ao.data[v.index].color[0]
        shade = 1 - k * (1 - a)
        t = (v.co.z - z0) / max(1e-6, z1 - z0)
        shade *= 1 - g + g * 1.4 * t
        r0, g0, b0, a0 = col.data[v.index].color
        if warm:  # skin in shadow turns warmer, not grey
            col.data[v.index].color = (r0 * (0.35 + 0.65 * shade), g0 * shade, b0 * shade * 0.95, a0)
        else:
            col.data[v.index].color = (r0 * shade, g0 * shade, b0 * shade, a0)
    obj.data.color_attributes.remove(ao)
    obj.data.color_attributes.active_color = obj.data.color_attributes.get('Col')
    print('baked AO', obj.name, len(obj.data.vertices), flush=True)


# ---------------------------------------------------------------- 6. export
def export(path, objs):
    for x in bpy.context.selected_objects:
        x.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=False,
                              export_skins=True, export_def_bones=False, export_yup=True, export_apply=False,
                              export_materials='EXPORT', export_vertex_color='ACTIVE')


for p in [body] + parts:
    for m in list(p.modifiers):
        if m.type == 'ARMATURE':
            p.modifiers.remove(m)
    p.parent = ual
    p.matrix_parent_inverse = ual.matrix_world.inverted()
    m = p.modifiers.new('Armature', 'ARMATURE')
    m.object = ual
bone_names = {b.name for b in ual.data.bones}
for p in [body] + parts:
    for g in list(p.vertex_groups):
        if g.name not in bone_names:
            p.vertex_groups.remove(g)
export(OUT, [ual, body] + parts)
if os.environ.get('SAVE_BLEND'):
    bpy.ops.wm.save_as_mainfile(filepath=os.environ['SAVE_BLEND'])
print('exported', OUT, [p.name for p in parts])
