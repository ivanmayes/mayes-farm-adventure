"""Haw's drone field kit, modelled in Blender: the landing pad, the Easy/Pro sign and the boost orb
(src/games/drone/DroneKit.tsx and DroneVisuals.tsx BoostOrbs).

Contract (glTF axes, metres; vertex colours carry the colour):
  pad           rubber landing mat, radius 2.5 (the landing check), 4 cm thick, origin at the
                ground centre; orange with a cream ring and a big cream H
  assist_sign   post sign 1.25 m tall, origin at the post foot, the board faces +z.
                Children: sign_frame (post, board, "DRONE" header), sign_easy and sign_pro
                (two plates the game lights up: whichever level is on)
  boost_core    faceted orb, radius 0.45, centred (the game keeps its glowing material)
  boost_chevron double chevron arrow 0.7 wide in the x-y plane, facing +z, centred

usage: python scripts/blender/props/dronekit.py public/models/props/dronekit.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

ORANGE = hexc('#e8792b')
CREAM = hexc('#f6f1e4')
DARK = hexc('#2b2b2b')
WOOD = hexc('#8a6a45')
GREEN = hexc('#4caf50')
RED = hexc('#d0452f')


def pad():
    root = empty('pad')
    R, H, segs, rings = 2.5, 0.04, 72, 26
    # a disc with concentric rings (so the markings can be painted crisply per face) and a soft edge
    profile = [(r, H) for r in [R * i / rings for i in range(1, rings)]] + [(R - 0.03, H), (R, H - 0.015), (R, 0.0)]
    bm = bmesh.new()
    centre = bm.verts.new(P(0, H, 0))
    prev = None
    for r, y in profile:
        ring = [bm.verts.new(P(r * math.cos(k * 2 * math.pi / segs), y, r * math.sin(k * 2 * math.pi / segs))) for k in range(segs)]
        if prev is None:
            for k in range(segs):
                bm.faces.new((centre, ring[(k + 1) % segs], ring[k]))
        else:
            for k in range(segs):
                bm.faces.new((prev[k], prev[(k + 1) % segs], ring[(k + 1) % segs], ring[k]))
        prev = ring
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = new_obj('pad_mesh', bm, material('pad_rubber', 0.85), smooth=False, parent=root)

    def col(p, n):
        r = math.hypot(p.x, p.z)
        if p.y < 0.03:
            return mix(DARK, ORANGE, 0.3)
        c = ORANGE
        if 1.95 < r < 2.2:  # the ring
            c = CREAM
        return mix(c, mix(c, DARK, 0.25), 0.3 * vnoise(p.x * 6, 0, p.z * 6))
    me = o.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    ca = me.color_attributes['Col']
    for poly in me.polygons:
        v = poly.center
        cc = col(Vector((v.x, v.z, -v.y)), None)
        for li in poly.loop_indices:
            ca.data[li].color = (*cc, 1.0)
    # the H: painted inlays standing 3 mm proud of the mat, crisp edges
    marks = []
    for x, z, hx, hz in ((-0.54, 0, 0.12, 0.75), (0.54, 0, 0.12, 0.75), (0, 0, 0.42, 0.11)):
        marks.append(new_obj('h', plank((x, H + 0.0015, z), (hx, 0.0015, hz), 0.001), material('pad_mark', 0.7), smooth=False, parent=root))
    m = join(marks, 'pad_marks')
    m.parent = root
    paint(m, lambda p, n: CREAM)
    return root


def _unused():
    pass


def text_mesh(body, size, depth, name):
    """Extruded block letters, centred, in the glTF x-y plane facing +z."""
    c = bpy.data.curves.new(name, 'FONT')
    c.body = body
    c.size = size
    c.extrude = depth / 2
    c.align_x = 'CENTER'
    c.align_y = 'CENTER'
    o = bpy.data.objects.new(name, c)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = (math.pi / 2, 0, 0)  # Blender XY plane -> facing -y (glTF +z)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    m = bpy.data.objects.new(name + '_m', me)
    bpy.context.scene.collection.objects.link(m)
    m.matrix_world = o.matrix_world
    bpy.data.objects.remove(o)
    return m


def plank(c, half, bevel=0.01):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    for v in bm.verts:
        v.co = P(c[0] + v.co.x * half[0], c[1] + v.co.z * half[1], c[2] - v.co.y * half[2])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect='EDGES')
    return bm


def assist_sign():
    root = empty('assist_sign')
    wood = material('sign_wood', 0.85)
    paintm = material('sign_paint', 0.6)
    parts = [new_obj('post', plank((0, 0.6, -0.04), (0.045, 0.6, 0.045)), wood, smooth=False, parent=root),
             new_obj('board', plank((0, 1.0, 0.0), (0.42, 0.2, 0.02)), wood, smooth=False, parent=root)]
    for o in parts:
        paint(o, lambda p, n: mix(hexc('#5e4630'), WOOD, 0.4 + 0.6 * vnoise(p.x * 5, p.y * 40, p.z * 5)))
    head = text_mesh('DRONE', 0.13, 0.012, 'head')
    head.location = P(0, 1.1, 0.025)
    head.data.materials.append(paintm)
    bpy.context.view_layer.update()
    paint(head, lambda p, n: CREAM)
    parts.append(head)
    frame = join(parts, 'sign_frame')
    frame.parent = root
    for name, label, x, c in (('sign_easy', 'EASY', -0.2, GREEN), ('sign_pro', 'PRO', 0.2, RED)):
        plate = new_obj(name, plank((x, 0.94, 0.03), (0.17, 0.085, 0.012), 0.008), paintm, smooth=False, parent=root)
        paint(plate, lambda p, n, c=c: c)
        t = text_mesh(label, 0.085, 0.008, name + '_t')
        t.location = P(x, 0.935, 0.045)
        t.data.materials.append(paintm)
        bpy.context.view_layer.update()
        paint(t, lambda p, n: CREAM)
        o = join([plate, t], name)
        o.parent = root
    return root


def boost_core():
    root = empty('boost_core')
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.45)
    # facets pushed in and out a little: a cut gem rather than a ball
    for v in bm.verts:
        k = 1 + 0.06 * math.sin(v.co.x * 17 + v.co.y * 11 + v.co.z * 7)
        v.co *= k
    o = new_obj('boost_core_mesh', bm, material('boost', 0.2), smooth=False, parent=root)
    paint(o, lambda p, n: hexc('#6fd0ff'))
    return root


def boost_chevron():
    root = empty('boost_chevron')
    parts = []
    for dy in (0.0, 0.22):
        pts = [(-0.35, -0.2), (0, 0.12), (0.35, -0.2), (0.35, -0.02), (0, 0.3), (-0.35, -0.02)]
        bm = bmesh.new()
        top = [bm.verts.new(P(x, y + dy - 0.1, 0.03)) for x, y in pts]
        bot = [bm.verts.new(P(x, y + dy - 0.1, -0.03)) for x, y in pts]
        bm.faces.new(top)
        bm.faces.new(list(reversed(bot)))
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((top[i], bot[i], bot[j], top[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.012, segments=1, affect='EDGES')
        parts.append(new_obj('chev', bm, material('boost', 0.2), smooth=False, parent=root))
    o = join(parts, 'boost_chevron_mesh')
    o.parent = root
    paint(o, lambda p, n: hexc('#e8f8ff'))
    return root


def main():
    reset('props_dronekit')
    roots = [pad(), assist_sign(), boost_core(), boost_chevron()]
    for r in roots:
        for c in r.children:
            if c.type == 'MESH':
                print(r.name, c.name, tri_count(c))
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('pad_rubber', 'rubber', 0.4, 0.5), ('sign_wood', 'wood', 0.5, 0.6)]))
    export(OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=420, cam_dir=(0.6, 0.7, 1.0), fit=1.0)


main()
