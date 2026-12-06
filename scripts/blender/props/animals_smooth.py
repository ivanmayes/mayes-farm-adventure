"""Smooth and detail the rigged farm and playable animals (Quaternius CC0 meshes) in Blender.

The pack's animals are faceted low-poly. This keeps each rig, its clips and its colours,
and: subdivides the mesh once (weights follow) and thins it back to a budget; shades it
smooth with crisp hooves and ears; adds fur/hide variation and darker legs to the vertex
colours; and sets real eyes (dark iris, catchlight) into the head, weighted to the head.

usage: python scripts/blender/props/animals_smooth.py <in.glb> <out.glb> [preview.png]
Run it on the GLBs scripts/build-animals.ts makes (not on its own output), then
gltf-transform optimize with meshopt and --join/--flatten/--instance/--palette false.
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import mix, hexc, smoothstep, fbm, vnoise, preview  # noqa: E402

args = [a for a in sys.argv if a.endswith('.glb') or a.endswith('.png')]
SRC, OUT = args[0], args[1]
PREVIEW = args[2] if len(args) > 2 else None
NAME = os.path.splitext(os.path.basename(SRC))[0]
HOOVES = NAME not in ('Fox', 'Bear')
# Animals.tsx angus() recolours cows and bulls by their exact pack colours (horns, muzzle),
# so those keep their colours untouched apart from the new eyes.
KEEP_COLOURS = NAME in ('Cow', 'Bull')

# per animal: where along the Head bone the eyes sit (0 = its root, 1 = its tip), how far
# above the bone line (in head lengths), eye size (head lengths), tris budget
EYE = {
    'Fox': (0.42, 0.18, 0.085, 3800),
    'Horse': (0.22, 0.2, 0.075, 4400),
    'Horse_White': (0.22, 0.2, 0.075, 4400),
    'Donkey': (0.25, 0.2, 0.08, 4000),
    'Bull': (0.3, 0.22, 0.075, 3600),
    'Cow': (0.3, 0.22, 0.075, 3200),  # ~75 in the pastures
    'Deer': (0.35, 0.18, 0.09, 4800),
    'Stag': (0.35, 0.18, 0.09, 6400),
}


def sphere(name, c, r, segs=14, rings=9):
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for v in bm.verts:
        v.co += c
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    for p in me.polygons:
        p.use_smooth = True
    return o


def active(o):
    for x in bpy.context.scene.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def main():
    t_along, t_up, t_r, budget = EYE.get(NAME, (0.35, 0.2, 0.08, 5000))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    body = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.parent == arm)
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and o is not body:
            bpy.data.objects.remove(o)
    src = body.copy(); src.data = body.data.copy()
    bpy.context.scene.collection.objects.link(src)
    for m in list(src.modifiers):
        src.modifiers.remove(m)
    before = len(body.data.polygons)

    # subdivide once with the armature off (weights and colours are interpolated), then thin
    active(body)
    for m in list(body.modifiers):
        body.modifiers.remove(m)
    # the pack splits every face for flat shading: weld it back into one surface first
    import bmesh
    bm = bmesh.new(); bm.from_mesh(body.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(body.data); bm.free()
    ss = body.modifiers.new('ss', 'SUBSURF'); ss.levels = 1; ss.quality = 3
    bpy.ops.object.modifier_apply(modifier='ss')
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    if tris > budget:
        dec = body.modifiers.new('dec', 'DECIMATE'); dec.ratio = budget / tris
        bpy.ops.object.modifier_apply(modifier='dec')
    me = body.data
    for p in me.polygons:
        p.use_smooth = True

    # eyes, from the Head bone (rest pose): set into the surface on each side
    mw = arm.matrix_world
    hb = arm.data.bones.get('Head')
    eyes = []
    muzzle = None
    if hb:
        h0, h1 = mw @ hb.head_local, mw @ hb.tail_local
        L = (h1 - h0).length
        fwd = (h1 - h0).normalized()
        up = Vector((0, 0, 1))
        side = fwd.cross(up).normalized()
        base = h0 + (h1 - h0) * t_along + up * L * t_up
        muzzle = (h1 + (h1 - h0) * 0.15, L * 0.45)
        for s in (-1, 1):
            out = (side * s * 0.85 + fwd * 0.45).normalized()
            hit, loc, nrm, _ = body.ray_cast(base + out * L * 3, -out)
            if not hit:
                continue
            r = L * t_r
            c = loc - out * r * 0.45
            eyes.append((c, out, r))
            eyes_obj = sphere('eye', c, r)
            eyes_obj.vertex_groups.new(name='Head')
            eyes_obj.vertex_groups['Head'].add(list(range(len(eyes_obj.data.vertices))), 1.0, 'REPLACE')
            shine = sphere('shine', c + out * r * 0.9 + up * r * 0.35, r * 0.22, 8, 5)
            shine.vertex_groups.new(name='Head')
            shine.vertex_groups['Head'].add(list(range(len(shine.data.vertices))), 1.0, 'REPLACE')
            active(body)
            eyes_obj.select_set(True); shine.select_set(True)
            bpy.ops.object.join()

    # colours: keep the pack's colour, add hide/fur variation, darker lower legs, the eyes
    col = me.color_attributes.active_color or me.color_attributes[0]
    zs = [v.co.z for v in me.vertices]
    z0, z1 = min(zs), max(zs)
    per_point = col.domain == 'POINT'
    done = set()
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            idx = vi if per_point else li
            if idx in done:
                continue
            done.add(idx)
            v = me.vertices[vi]
            p = v.co
            c = col.data[idx].color
            base = (c[0], c[1], c[2])
            h = (p.z - z0) / max(1e-6, z1 - z0)
            k = 0.84 + 0.3 * fbm(p.x * 5, p.y * 5, p.z * 5) + 0.1 * (vnoise(p.x * 40, p.y * 9, p.z * 40) - 0.5)
            k *= 1 - 0.3 * smoothstep(0.28, 0.06, h)  # dusty, darker lower legs
            k *= 1 + 0.12 * smoothstep(0.75, 0.95, h)  # sun on the topline
            if muzzle is not None:
                k *= 1 - 0.4 * smoothstep(muzzle[1], 0.0, (p - muzzle[0]).length)  # darker soft nose
            rgb = base if KEEP_COLOURS else tuple(min(1.0, x * k) for x in base)
            if HOOVES and h < 0.035 and not KEEP_COLOURS:
                rgb = mix(rgb, hexc('#2b2622'), 0.85)
            for ec, eo, er in eyes:
                d = p - ec
                if d.length < er * 1.1:
                    look = d.normalized().dot(eo)
                    rgb = hexc('#3a2414') if look < 0.82 else hexc('#050403')
                    if look < 0.3:
                        rgb = hexc('#141010')
                ss_c = ec + eo * er * 0.9 + Vector((0, 0, er * 0.35))
                if (p - ss_c).length < er * 0.26:
                    rgb = hexc('#f4f1ea')
            col.data[idx].color = (*rgb, 1.0)

    # every new vertex already carries the subdivided weights; the eyes ride the Head bone
    am = body.modifiers.new('Armature', 'ARMATURE'); am.object = arm
    bpy.data.objects.remove(src)
    print(NAME, 'polys', before, '->', len(me.polygons), 'tris', sum(len(p.vertices) - 2 for p in me.polygons), 'eyes', len(eyes))
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
                              export_animations=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    if PREVIEW:
        preview(PREVIEW, [arm], cols=1, size=520, cam_dir=(0.9, 0.3, -0.8), fit=0.62, samples=24)


main()
