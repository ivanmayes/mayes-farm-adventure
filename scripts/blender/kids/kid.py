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

# ---- per-character look: recolour the atlas by body region, optional long hair
import json, os, math
import numpy as np
CFG = json.loads(os.environ.get('KID_CFG', '{}'))
img = bpy.data.images.get('atlas_col.png')
img.filepath = SRC.rsplit('/source/', 1)[0] + '/textures/atlas_col.png'
img.reload()
W, Hh = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(Hh, W, 4)[:, :, :3].copy()  # linear-ish as stored (sRGB values)
me = body.data
REG = {'Head': 1, 'neck_01': 1, 'spine_01': 2, 'spine_02': 2, 'spine_03': 2, 'clavicle': 2, 'upperarm': 3, 'lowerarm': 3,
       'hand': 4, 'thumb': 4, 'index': 4, 'middle': 4, 'ring': 4, 'pinky': 4, 'pelvis': 5, 'thigh': 6, 'calf': 6, 'foot': 7, 'ball': 7}
gname = {g.index: g.name for g in body.vertex_groups}


def reg_of(n):
    if n in REG:
        return REG[n]
    return REG.get(n.rsplit('_', 1)[0].split('_0')[0], 2)


vreg = np.zeros((len(me.vertices), 8), dtype=np.float32)
for v in me.vertices:
    for g in v.groups:
        vreg[v.index, reg_of(gname[g.group])] += g.weight
me.calc_loop_triangles()
uvl = me.uv_layers.active.data
# UV islands (by shared uv coordinates), so the hair pieces can be told from the face
key = {}
par = list(range(len(me.loops)))


def find(a):
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


for poly in me.polygons:
    ls = list(poly.loop_indices)
    for l in ls:
        k = (me.loops[l].vertex_index, round(uvl[l].uv.x, 4), round(uvl[l].uv.y, 4))
        if k in key:
            par[find(l)] = find(key[k])
        else:
            key[k] = l
        par[find(l)] = find(ls[0])
regmap = np.zeros((Hh, W), dtype=np.uint8)
islmap = np.zeros((Hh, W), dtype=np.int32)
zmap = np.zeros((Hh, W), dtype=np.float32)
for t in me.loop_triangles:
    uv = np.array([[uvl[l].uv.x * W, uvl[l].uv.y * Hh] for l in t.loops])
    r = int(np.argmax(vreg[list(t.vertices)].sum(0)))
    isl = find(t.loops[0]) + 1
    zz = [me.vertices[i].co.z for i in t.vertices]
    x0, y0 = np.floor(uv.min(0) - 1).astype(int); x1, y1 = np.ceil(uv.max(0) + 1).astype(int)
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W - 1), min(y1, Hh - 1)
    if x1 < x0 or y1 < y0:
        continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    d = (uv[1, 1] - uv[2, 1]) * (uv[0, 0] - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (uv[0, 1] - uv[2, 1])
    if abs(d) < 1e-9:
        continue
    a_ = ((uv[1, 1] - uv[2, 1]) * (gx - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (gy - uv[2, 1])) / d
    b_ = ((uv[2, 1] - uv[0, 1]) * (gx - uv[2, 0]) + (uv[0, 0] - uv[2, 0]) * (gy - uv[2, 1])) / d
    c_ = 1 - a_ - b_
    m = (a_ >= -0.6 / max(1, x1 - x0)) & (b_ >= -0.6 / max(1, x1 - x0)) & (c_ >= -0.6 / max(1, x1 - x0))
    m = (a_ > -0.08) & (b_ > -0.08) & (c_ > -0.08)
    sub = (slice(y0, y1 + 1), slice(x0, x1 + 1))
    regmap[sub][m] = r
    islmap[sub][m] = isl
    zmap[sub][m] = (a_ * zz[0] + b_ * zz[1] + c_ * zz[2])[m]
mx = px.max(2); mn = px.min(2)
val = mx; sat = np.where(mx > 1e-5, (mx - mn) / np.maximum(mx, 1e-5), 0)
rc, gc, bc = px[:, :, 0], px[:, :, 1], px[:, :, 2]
dlt = np.maximum(mx - mn, 1e-5)
hue = np.where(mx == rc, ((gc - bc) / dlt) % 6, np.where(mx == gc, (bc - rc) / dlt + 2, (rc - gc) / dlt + 4)) / 6.0


def hdist(h):
    d_ = np.abs(hue - h)
    return np.minimum(d_, 1 - d_)


def dom_hue(mask):
    hs = hue[mask]
    if hs.size == 0:
        return 0.0
    hist = np.bincount((hs * 36).astype(int) % 36, minlength=36)
    return (np.argmax(hist) + 0.5) / 36


# KID_MASK=<png>: also write which texels are shirt (R), pants (G) and shoes (B), each holding the cloth's
# shading (0.75 = the plain colour), so the game can recolour the clothes for outfits (characters/outfit.ts).
OUTFIT = np.zeros((Hh, W, 3), dtype=np.float32)


def paint(mask, rgb, keep=1.0, part=None):
    if not mask.any():
        return
    ref = np.median(val[mask])
    sh = 1 + keep * (val[mask] / max(ref, 1e-4) - 1)
    if part is not None:
        OUTFIT[:, :, part][mask] = np.clip(sh * 0.75, 0.04, 1)
    px[mask] = np.clip(np.array(rgb, dtype=np.float32)[None, :] * sh[:, None], 0, 1)


def col(v):
    return [float(x) for x in v.split(',')] if isinstance(v, str) else v


SATM = sat > 0.45
skin = lambda m: m & (sat > 0.08) & (sat <= 0.45) & (val > 0.25)
# hair: the saturated (or, for dark/white hair, the non-face) islands of the head
head = regmap == 1
isl_ids = np.unique(islmap[head])
face_isl = max((i for i in isl_ids if i), key=lambda i: ((islmap == i) & head & ~SATM).sum())
eyes = np.zeros_like(head)
hairm = np.zeros_like(head)
for i in isl_ids:
    if i == 0 or i == face_isl:
        continue
    m = (islmap == i) & head
    if m.sum() < 200:
        continue
    # eye islands are mostly white; hair islands are not
    if (sat[m] < 0.12).mean() > 0.35 and (val[m] > 0.8).mean() > 0.35 and m.sum() < 12000:
        eyes |= m
    else:
        hairm |= m
hh = dom_hue(hairm & SATM)
print('regions', [int((regmap == i).sum()) for i in range(8)], 'hair px', int(hairm.sum()), 'hair hue', round(hh, 2), 'eyes px', int(eyes.sum()))
head_top = max(v.co.z for v in me.vertices); head_z = joint['Head'][0].z
if CFG.get('hair'):
    paint(hairm, col(CFG['hair']), 1.0)
    # brows and any hair-coloured strokes on the upper face (the lips are lower down and stay)
    brow = (islmap == face_isl) & head & (sat > 0.38) & (hdist(hh) < 0.12) & (zmap > head_z + 0.45 * (head_top - head_z))
    # texels just outside the face triangles (the bleed around UV edges) show up as stray red ticks
    near = brow.copy()
    for _ in range(14):
        near = near | np.roll(near, 1, 0) | np.roll(near, -1, 0) | np.roll(near, 1, 1) | np.roll(near, -1, 1)
    brow = brow | (near & ~eyes & (sat > 0.38) & (hdist(hh) < 0.12))
    paint(brow, [c * 0.7 for c in col(CFG['hair'])], 0.35)
if CFG.get('iris'):
    paint(eyes & (sat > 0.35) & (val > 0.3), col(CFG['iris']), 1.0)
torso = (regmap == 2) | (regmap == 3)
sh_h = dom_hue(torso & SATM)
if CFG.get('shirt'):
    paint((regmap >= 2) & (regmap <= 6) & SATM & (hdist(sh_h) < 0.1), col(CFG['shirt']), 0.9, 0)
    if CFG.get('heart'):
        paint(torso & SATM & (hdist(sh_h) >= 0.1), col(CFG['heart']), 0.8)
    if CFG.get('long_sleeves'):
        paint(skin(regmap == 3), col(CFG['shirt']), 0.9, 0)
legs = (regmap == 5) | (regmap == 6)
pa_h = dom_hue(legs & SATM & (hdist(sh_h) >= 0.1)) if (legs & SATM & (hdist(sh_h) >= 0.1)).any() else dom_hue(legs & SATM)
if CFG.get('pants'):
    paint(legs & SATM & (hdist(pa_h) < 0.1), col(CFG['pants']), 0.9, 1)
    if CFG.get('trousers'):
        paint(skin(regmap == 6) & (zmap > float(CFG.get('trouser_z', 0.13))), col(CFG['pants']), 0.9, 1)
if CFG.get('shoes'):
    paint((regmap == 7) & SATM, col(CFG['shoes']), 0.9, 2)
if CFG.get('skin'):
    k = np.array(col(CFG['skin']), dtype=np.float32)
    # only skin-hued pixels, so white socks, collars and teeth stay white
    sk_h = dom_hue(skin(islmap == face_isl) & head)
    sk = skin(regmap > 0) & ~hairm & ~eyes & (hdist(sk_h) < 0.07) & (regmap != 7) & (sat > 0.16)
    px[sk] = np.clip(px[sk] * k[None, :], 0, 1)
if os.environ.get('KID_MASK'):
    mimg = bpy.data.images.new('OutfitMask', W, Hh, alpha=False, is_data=True)
    mimg.pixels = np.concatenate([OUTFIT, np.ones((Hh, W, 1), dtype=np.float32)], 2).ravel()
    mimg.filepath_raw = os.environ['KID_MASK']
    mimg.file_format = 'PNG'
    mimg.save()
    print('outfit mask', os.environ['KID_MASK'], [int((OUTFIT[:, :, i] > 0).sum()) for i in range(3)])
out_img = bpy.data.images.new('KidTex', W, Hh, alpha=False)
out_img.pixels = np.concatenate([px, np.ones((Hh, W, 1), dtype=np.float32)], 2).ravel()
out_img.pack()
mat = bpy.data.materials.new('Kid')
mat.use_nodes = True
bsdf = mat.node_tree.nodes['Principled BSDF']
tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = out_img
mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.8
body.data.materials.clear()
body.data.materials.append(mat)
EXTRA = []
if CFG.get('long_hair'):
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kidhair.py')).read())

body.parent = ual
body.matrix_parent_inverse = ual.matrix_world.inverted()
mod = body.modifiers.new('Armature', 'ARMATURE')
mod.object = ual
for x in bpy.context.selected_objects:
    x.select_set(False)
ual.select_set(True)
body.select_set(True)
for e in EXTRA:
    e.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_animations=False, export_skins=True,
                          export_def_bones=False, export_yup=True, export_apply=False, export_materials='EXPORT')
print('exported', OUT)
