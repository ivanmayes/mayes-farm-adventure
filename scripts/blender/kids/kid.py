"""Splits one kid out of TiZeta's "Kids (avatars)" .blend (CC BY) and puts it on our Quaternius rig.
usage: python kid.py <kids.blend> <mannequin-plain.glb> <prefix A|B|C|D> <height m> <out.glb>"""
import sys
import bpy
import addon_utils
from mathutils import Matrix, Vector

SRC, MANN, P, HEIGHT, OUT = sys.argv[-5], sys.argv[-4], sys.argv[-3], float(sys.argv[-2]), sys.argv[-1]
addon_utils.enable('io_scene_gltf2', default_set=True)
bpy.ops.wm.open_mainfile(filepath=SRC, use_scripts=False)


def activate(o):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for x in bpy.context.selected_objects:
        x.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)


rig = bpy.data.objects['ARMATURE_D']
mesh = bpy.data.objects['KID_D']
rig.animation_data_clear()
for pb in rig.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
    for c in list(pb.constraints):
        pb.constraints.remove(c)
bpy.context.view_layer.update()

FING = {'pollice': 'thumb', 'indice': 'index', 'medio': 'middle', 'anul': 'ring', 'mignolo': 'pinky'}
MAP = {'radice': 'root', 'bacino': 'pelvis', 'pancia': 'spine_01', 'petto': 'spine_02', 'petto.001': 'spine_03',
       'collo': 'neck_01', 'testa': 'Head'}
for s in 'LR':
    t = s.lower()
    MAP.update({f'coscia_{s}': f'thigh_{t}', f'polpaccio_{s}': f'calf_{t}', f'piede1_{s}': f'foot_{t}', f'piede2_{s}': f'ball_{t}',
                f'clavicola_{s}': f'clavicle_{t}', f'braccio_{s}': f'upperarm_{t}', f'avambraccio_{s}': f'lowerarm_{t}', f'mano_{s}': f'hand_{t}'})
    for it, en in FING.items():
        for i in (1, 2, 3):
            MAP[f'{it}{i}_{s}'] = f'{en}_0{i}_{t}'
INV = {v: k for k, v in MAP.items()}

# ---- split this kid's vertices out
gi = {g.index: g.name for g in mesh.vertex_groups}
mine = set()
for v in mesh.data.vertices:
    w = {}
    for g in v.groups:
        pre = gi[g.group].split('_')[0]
        w[pre] = w.get(pre, 0) + g.weight
    if w and max(w, key=w.get) == P:
        mine.add(v.index)
activate(mesh)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
for v in mesh.data.vertices:
    v.select = v.index in mine
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_linked()
bpy.ops.mesh.separate(type='SELECTED')
bpy.ops.object.mode_set(mode='OBJECT')
body = next(o for o in bpy.context.selected_objects if o is not mesh)
body.name = 'Kid'
print('kid verts', len(body.data.vertices), 'of', len(mesh.data.vertices) + len(body.data.vertices))

# ---- our rig
bpy.ops.import_scene.gltf(filepath=MANN)
ual = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o is not rig)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.parent is ual:
        bpy.data.objects.remove(o)
ual.name = 'Armature'
ual.animation_data_clear()
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
UAL = {b.name: b for b in ual.data.bones}
order = []


def walk(b):
    order.append(b.name)
    for c in b.children:
        walk(c)


walk(ual.data.bones['root'])


def src(n):
    return rig.pose.bones.get(P + '_' + INV[n]) if n in INV else None


KEEP = {'root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'foot_l', 'foot_r', 'ball_l', 'ball_r'}
# ---- T-pose: swing each source bone to point the way ours does
activate(rig)
bpy.ops.object.mode_set(mode='POSE')
for n in order:
    pb = src(n)
    # Torso, head and feet keep their modelled shape: only arms, legs and fingers are swung.
    if pb is None or n in KEEP:
        continue
    want = (ual.matrix_world.to_3x3() @ UAL[n].matrix_local.to_3x3()).col[1].normalized()
    bpy.context.view_layer.update()
    rw = rig.matrix_world.to_3x3().normalized()
    cur = (rw @ pb.matrix.to_3x3()).col[1].normalized()
    swing = rw.inverted() @ cur.rotation_difference(want).to_matrix() @ rw
    m = pb.matrix.copy()
    nm = (swing @ m.to_3x3()).to_4x4()
    nm.translation = m.translation
    pb.matrix = nm
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
activate(body)
for m in list(body.modifiers):
    if m.type == 'ARMATURE':
        bpy.ops.object.modifier_apply(modifier=m.name)
    else:
        body.modifiers.remove(m)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
joint = {}
for n in order:
    pb = src(n)
    if pb is not None:
        joint[n] = (rig.matrix_world @ pb.head, rig.matrix_world @ pb.tail)

# ---- life size, feet on the ground, centred
zs = [v.co.z for v in body.data.vertices]
s = HEIGHT / (max(zs) - min(zs))
c = Vector((joint['pelvis'][0].x, joint['pelvis'][0].y, min(zs)))
for v in body.data.vertices:
    v.co = (v.co - c) * s
joint = {n: ((h - c) * s, (t - c) * s) for n, (h, t) in joint.items()}
print('scale', s, 'pelvis', joint['pelvis'][0], 'hand_l', joint['hand_l'][0], 'head', joint['Head'][0])

# ---- our skeleton on this body (same as build_character.py step 4)
activate(ual)
bpy.ops.object.mode_set(mode='EDIT')
eb = ual.data.edit_bones
old = {b.name: (b.head.copy(), b.tail.copy(), b.z_axis.copy()) for b in eb}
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
        p = b.parent
        ph0 = old[p.name][0]
        scale = (p.tail - p.head).length / max((old[p.name][1] - ph0).length, 1e-6)
        b.head = p.head + (h0 - ph0) * scale
        b.tail = b.head + (t0 - h0) * scale
        b.align_roll(z0)
bpy.ops.object.mode_set(mode='OBJECT')

# ---- weights: rename to our bones, everything on the face goes to Head
names = {b.name for b in ual.data.bones}
for g in list(body.vertex_groups):
    pre, _, rest = g.name.partition('_')
    if pre != P:
        body.vertex_groups.remove(g)
for g in list(body.vertex_groups):
    rest = g.name.partition('_')[2]
    g.name = 'tmp_' + rest
head_extra = [g for g in body.vertex_groups if g.name[4:] not in MAP]
for g in body.vertex_groups:
    if g.name[4:] in MAP:
        g.name = MAP[g.name[4:]]
hg = body.vertex_groups['Head']
ex = {g.index for g in head_extra}
for v in body.data.vertices:
    add = sum(g.weight for g in v.groups if g.group in ex)
    if add > 0:
        hg.add([v.index], add, 'ADD')
for g in head_extra:
    body.vertex_groups.remove(g)
activate(body)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
bpy.ops.object.shade_smooth()

# ---- plain material with the colour atlas
img = bpy.data.images.get('atlas_col.png')
img.filepath = SRC.rsplit('/source/', 1)[0] + '/textures/atlas_col.png'
img.reload()
mat = bpy.data.materials.new('Kid')
mat.use_nodes = True
bsdf = mat.node_tree.nodes['Principled BSDF']
tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = img
mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.8
body.data.materials.clear()
body.data.materials.append(mat)

body.parent = ual
body.matrix_parent_inverse = ual.matrix_world.inverted()
mod = body.modifiers.new('Armature', 'ARMATURE')
mod.object = ual
for x in bpy.context.selected_objects:
    x.select_set(False)
ual.select_set(True)
body.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_animations=False, export_skins=True,
                          export_def_bones=False, export_yup=True, export_apply=False, export_materials='EXPORT')
print('exported', OUT)
