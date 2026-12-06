"""The playable bear's body, modelled in Blender on the existing skeleton.

Bear.glb (scripts/build-animals.ts) is the Quaternius Wolf rig and clips under a bulked
wolf mesh. This keeps that armature and its eight clips, and swaps the mesh for a
modelled black bear: a metaball body with a shoulder hump, heavy plantigrade paws,
round ears, a tan muzzle, claws and a stub tail. Weights are copied from the old mesh
(nearest surface), so every clip moves the new body the way it moved the old one.

usage: python scripts/blender/props/bear.py <in Bear.glb> <out Bear.glb> [preview.png]
(the input can be the bulked wolf from build-animals.ts or this script's own output;
then gltf-transform optimize with meshopt and --join/--flatten/--instance/--palette false)
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import mix, hexc, smoothstep, fbm, vnoise, preview  # noqa: E402

args = [a for a in sys.argv if a.endswith('.glb') or a.endswith('.png')]
SRC, OUT = args[0], args[1]
PREVIEW = args[2] if len(args) > 2 else None

FUR = hexc('#1f1813')
FUR_TIP = hexc('#3d2e22')
MUZZLE = hexc('#a8865e')
PAD = hexc('#141110')

# Skin-modifier skeleton in the rig's own space (forward is -y, up is +z, ground z = 0).
# name: (x, y, z, radius across, radius up)
SPINE = [
    ('tail', 0, 1.12, 1.82, 0.13, 0.11),
    ('rump', 0, 0.82, 1.78, 0.5, 0.48),
    ('hips', 0, 0.45, 1.8, 0.66, 0.62),
    ('belly', 0, -0.15, 1.62, 0.72, 0.78),
    ('chest', 0, -0.72, 1.58, 0.64, 0.72),
    ('hump', 0, -1.0, 1.82, 0.54, 0.56),
    ('neck', 0, -1.45, 1.9, 0.42, 0.42),
    ('skull', 0, -1.86, 2.06, 0.36, 0.34),
    ('brow', 0, -2.08, 2.03, 0.3, 0.27),
    ('muzzle', 0, -2.3, 1.94, 0.18, 0.15),
    ('nose', 0, -2.44, 1.91, 0.11, 0.09),
]
FRONT = [  # from the chest out and down; mirrored
    ('fshoulder', 0.3, -0.88, 1.42, 0.36, 0.36),
    ('felbow', 0.33, -0.84, 1.08, 0.27, 0.27),
    ('fwrist', 0.33, -0.92, 0.5, 0.2, 0.2),
    ('fpaw', 0.33, -1.02, 0.13, 0.21, 0.13),
    ('ftoes', 0.33, -1.22, 0.09, 0.19, 0.09),
]
BACK = [
    ('hip', 0.32, 0.55, 1.4, 0.46, 0.46),
    ('knee', 0.34, 1.0, 0.86, 0.32, 0.32),
    ('hock', 0.34, 0.98, 0.32, 0.2, 0.2),
    ('bpaw', 0.34, 0.86, 0.12, 0.21, 0.12),
    ('btoes', 0.34, 0.64, 0.09, 0.19, 0.09),
]


def body_mesh():
    """Metaballs along the spine and legs, meshed and thinned: one smooth, organic body."""
    mb = bpy.data.metaballs.new('bear_mb')
    mb.resolution = 0.045
    mb.render_resolution = 0.045
    mb.threshold = 0.6
    o = bpy.data.objects.new('bear_mb', mb)
    bpy.context.scene.collection.objects.link(o)

    def ball(c, rx, rz, ry=None, kind='ELLIPSOID'):
        e = mb.elements.new()
        e.type = kind
        e.co = c
        e.radius = 1.0
        e.stiffness = 2.0
        k = 1.18  # metaballs shrink to the threshold surface
        e.size_x, e.size_y, e.size_z = rx * k, (ry if ry is not None else max(rx, rz)) * k, rz * k
        return e

    def chain(pts):
        for (n0, x0, y0, z0, rx0, rz0), (n1, x1, y1, z1, rx1, rz1) in zip(pts, pts[1:]):
            a, b = Vector((x0, y0, z0)), Vector((x1, y1, z1))
            steps = max(2, int((b - a).length / 0.12))
            for k in range(steps):
                t = k / steps
                ball(a.lerp(b, t), rx0 + (rx1 - rx0) * t, rz0 + (rz1 - rz0) * t)
        n, x, y, z, rx, rz = pts[-1]
        ball(Vector((x, y, z)), rx, rz)

    chain(SPINE)
    byname = {n: (n, x, y, z, rx, rz) for n, x, y, z, rx, rz in SPINE}
    for legs, attach in ((FRONT, 'chest'), (BACK, 'hips')):
        for s in (-1, 1):
            pts = [byname[attach][:1] + (s * 0.15,) + byname[attach][2:4] + (0.3, 0.3)] + [(n, s * x, y, z, rx, rz) for n, x, y, z, rx, rz in legs]
            chain(pts)
    bpy.context.view_layer.update()
    for x in bpy.context.scene.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target='MESH')
    body = bpy.context.view_layer.objects.active
    body.name = 'Bear'
    me = body.data
    dec = body.modifiers.new('dec', 'DECIMATE')
    dec.ratio = min(1.0, 3400 / max(1, len(me.polygons)))
    bpy.ops.object.modifier_apply(modifier='dec')
    me = body.data
    # shaggy: push the surface out a little with noise, more on the ruff behind the head
    me.update()
    for v in me.vertices:
        p = v.co
        n = v.normal
        shag = 0.03 * (fbm(p.x * 3, p.y * 3, p.z * 3) - 0.5) + 0.012 * (vnoise(p.x * 14, p.y * 14, p.z * 14) - 0.5)
        ruff = 0.05 * math.exp(-((p.y + 1.4) / 0.35) ** 2) * smoothstep(1.5, 2.0, p.z)
        v.co = p + n * (shag + ruff)
    for poly in me.polygons:
        poly.use_smooth = True
    return body


def sphere(name, c, r, s=(1, 1, 1), segs=16, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1)
    for v in bm.verts:
        v.co = Vector((c[0] + v.co.x * r * s[0], c[1] + v.co.y * r * s[1], c[2] + v.co.z * r * s[2]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    for p in me.polygons:
        p.use_smooth = True
    return o


def cone(name, a, b, r):
    a, b = Vector(a), Vector(b)
    d = (b - a)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=r, radius2=0.002, depth=d.length)
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=rot, verts=bm.verts)
    for v in bm.verts:
        v.co += (a + b) / 2
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


EYES = []  # (centre, outward direction, radius): coloured by colour()


def extras(body):
    parts = []
    for s in (-1, 1):
        parts.append(sphere('ear', (s * 0.24, -1.84, 2.27), 0.095, (1, 0.5, 0.95)))
        # eyes sit in the fur: find the head's surface along the eye's line of sight
        out = Vector((s * 0.62, -0.76, 0.18)).normalized()
        guess = Vector((s * 0.14, -2.1, 2.12))
        hit, loc, nrm, _ = body.ray_cast(guess + out * 1.0, -out)
        c = (loc if hit else guess) - out * 0.022
        r = 0.042
        EYES.append((c, out, r))
        parts.append(sphere('eye', tuple(c), r))
        parts.append(sphere('eyeshine', tuple(c + out * r * 0.92 + Vector((0, 0, r * 0.35))), 0.011))
        for y0, z0, side in ((-1.26, 0.08, 'f'), (0.64, 0.08, 'b')):
            for k in (-1, 0, 1):
                x = s * 0.34 + k * 0.075
                parts.append(cone('claw', (x, y0 - 0.06, z0), (x, y0 - 0.17, z0 - 0.04), 0.025))
    parts.append(sphere('nosetip', (0, -2.5, 1.92), 0.068, (1.2, 0.8, 0.85)))
    return parts


def colour(o):
    me = o.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    me.color_attributes.active_color = col
    me.color_attributes.render_color_index = 0
    cache = {}
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            if vi not in cache:
                p = me.vertices[vi].co
                n = me.vertices[vi].normal
                streak = vnoise(p.x * 22, p.y * 5, p.z * 22)
                c = mix(FUR, FUR_TIP, smoothstep(0.6, 0.95, streak) * 0.45 + 0.2 * smoothstep(0.3, 0.9, n.z))
                c = mix(c, hexc('#120e0b'), smoothstep(0.8, 0.2, p.z) * 0.6)  # darker legs and belly
                muz = smoothstep(-2.2, -2.32, p.y) * smoothstep(2.12, 1.98, p.z)
                c = mix(c, mix(MUZZLE, hexc('#8a6a48'), vnoise(p.x * 40, p.y * 40, p.z * 40)), muz)
                for ec, eo, er in EYES:
                    d = p - ec
                    if (p - (ec + eo * er * 0.92 + Vector((0, 0, er * 0.35)))).length < 0.0125:
                        c = hexc('#f4f1ea')  # catchlight
                    elif d.length < er * 1.12:
                        look = d.normalized().dot(eo)
                        c = hexc('#4a2a14') if look < 0.86 else hexc('#050403')  # brown iris, black pupil
                        if look < 0.35:
                            c = hexc('#0b0806')  # dark lid rim
                if p.y < -2.46 and p.z > 1.84:
                    c = PAD
                if p.z < 0.1 and n.z < -0.3:
                    c = PAD  # paw pads
                cache[vi] = (*c, 1.0)
            col.data[li].color = cache[vi]


def smooth_weights(o, repeat=4, factor=0.5, keep=4):
    """Average each vertex's bone weights with its neighbours', then keep the 4 largest, normalised."""
    me = o.data
    n = len(me.vertices)
    nb = [[] for _ in range(n)]
    for e in me.edges:
        a, b = e.vertices
        nb[a].append(b); nb[b].append(a)
    w = [{g.group: g.weight for g in v.groups} for v in me.vertices]
    for _ in range(repeat):
        nw = []
        for i in range(n):
            acc = {}
            for j in nb[i]:
                for g, x in w[j].items():
                    acc[g] = acc.get(g, 0.0) + x / len(nb[i])
            mixd = {g: (1 - factor) * w[i].get(g, 0.0) + factor * acc.get(g, 0.0) for g in set(w[i]) | set(acc)}
            nw.append(mixd)
        w = nw
    for vg in o.vertex_groups:
        vg.remove(list(range(n)))
    for i, d in enumerate(w):
        top = sorted(d.items(), key=lambda kv: -kv[1])[:keep]
        tot = sum(x for _, x in top) or 1.0
        for g, x in top:
            if x > 1e-4:
                o.vertex_groups[g].add([i], x / tot, 'REPLACE')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    old = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.parent == arm)
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and o is not old:
            bpy.data.objects.remove(o)
    mat = old.data.materials[0]
    body = body_mesh()
    parts = extras(body)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for p in parts:
        p.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    colour(body)
    body.data.materials.append(mat)
    # weights from the old mesh, nearest surface point
    for g in old.vertex_groups:
        body.vertex_groups.new(name=g.name)
    dt = body.modifiers.new('dt', 'DATA_TRANSFER')
    dt.object = old
    dt.use_vert_data = True
    dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'
    dt.layers_vgroup_select_dst = 'NAME'
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier='dt')
    # soften the copied weights so the armpits and hips bend without creasing
    smooth_weights(body, repeat=4, factor=0.5)
    am = body.modifiers.new('Armature', 'ARMATURE')
    am.object = arm
    body.parent = arm
    bpy.data.objects.remove(old)
    print('bear tris', sum(len(p.vertices) - 2 for p in body.data.polygons))
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
                              export_animations=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    print('wrote', OUT)
    if PREVIEW:
        root = arm
        preview(PREVIEW, [root], cols=1, size=640, cam_dir=(0.9, 0.35, 0.8), fit=0.62)
        preview(PREVIEW.replace('.png', '-front.png'), [root], cols=1, size=640, cam_dir=(0.35, 0.2, 1), fit=0.62)


main()
